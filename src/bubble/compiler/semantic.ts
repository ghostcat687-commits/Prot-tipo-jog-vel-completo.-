/**
 * ANÁLISE SEMÂNTICA da linguagem Bubble.
 *
 * Segunda passada sobre a AST, agora com o índice do projeto em mãos:
 *  - resolve `use` de verdade: funções, structs e constantes públicas dos
 *    módulos importados entram no escopo do módulo;
 *  - registra structs, funções, eventos e globais do módulo;
 *  - valida tipos declarados, nomes duplicados e nomes reservados;
 *  - resolve cada identificador usado no corpo para o símbolo declarado;
 *  - verifica regras estruturais (break/continue dentro de laço, return dentro
 *    de função, atribuição a constante, eventos conhecidos).
 *
 * A verificação de tipos é uma etapa separada (`typecheck.ts`), executada
 * depois que os nomes já foram resolvidos.
 */

import type * as AST from './ast';
import { makeDiagnostic, type Diagnostic, type Span } from './diagnostics';
import {
  Scope,
  collectDeclarations,
  findModule,
  type FunctionInfo,
  type ProjectIndex,
  type Reporter,
  type StructInfo,
  type SymbolInfo,
} from './symbols';
import { ANY, resolveTypeRef } from './types';

export type {
  FunctionInfo,
  FunctionOverload,
  ModuleExports,
  ProjectIndex,
  StructInfo,
  SymbolInfo,
  SymbolKind,
} from './symbols';

export interface ModuleModel {
  file: string;
  moduleName: string | null;
  uses: AST.UseDecl[];
  structs: Map<string, StructInfo>;
  functions: Map<string, FunctionInfo>;
  events: Map<string, AST.EventDecl>;
  globals: Map<string, SymbolInfo>;
  /** Identificador da AST → símbolo declarado. */
  resolutions: WeakMap<object, SymbolInfo>;
  /** Declaração (VarDecl/ForStmt) → símbolo criado para ela. */
  declarations: WeakMap<object, SymbolInfo>;
  /** Símbolos públicos trazidos por `use` (nome → módulo de origem). */
  imports: Map<string, string>;
  program: AST.Program;
}

export interface SemanticResult {
  model: ModuleModel;
  diagnostics: Diagnostic[];
}

/**
 * Analisa um módulo. `index` é o índice do projeto produzido por
 * `buildProjectIndex`; sem ele, todo `use` gera BUB309.
 */
export function analyzeModule(
  program: AST.Program,
  file: string,
  index: ProjectIndex | null = null,
): SemanticResult {
  const diagnostics: Diagnostic[] = [];
  const resolutions = new WeakMap<object, SymbolInfo>();
  const declarations = new WeakMap<object, SymbolInfo>();

  const report: Reporter = (code, span, params, severity = 'error') => {
    diagnostics.push(makeDiagnostic(code, severity, span, params, file));
  };

  // ------------------------------------------------------------ módulo e uses
  if (!program.module) {
    report('BUB311', program.span, {}, 'warning');
  }

  const importedStructs = new Map<string, StructInfo>();
  const importedFunctions = new Map<string, FunctionInfo>();
  const importedConstants = new Map<string, SymbolInfo>();
  /** Nome exportado por mais de um módulo usado (nome → primeiro módulo). */
  const ambiguous = new Map<string, string>();
  /** `let` de topo de outro módulo: existe, mas não é público. */
  const privateNames = new Map<string, string>();
  const imports = new Map<string, string>();
  const importOrigin = new Map<string, string>();

  const claim = (name: string, module: string): boolean => {
    const previous = importOrigin.get(name);
    if (previous !== undefined && previous !== module) {
      ambiguous.set(name, previous);
      importedStructs.delete(name);
      importedFunctions.delete(name);
      importedConstants.delete(name);
      imports.delete(name);
      return false;
    }
    importOrigin.set(name, module);
    imports.set(name, module);
    return true;
  };

  for (const use of program.uses) {
    const used = findModule(index, use.path);
    if (!used) {
      report('BUB309', use.span, { module: use.path });
      continue;
    }
    for (const [name, struct] of used.structs) {
      if (claim(name, used.name)) importedStructs.set(name, struct);
    }
    for (const [name, fn] of used.functions) {
      if (claim(name, used.name)) importedFunctions.set(name, fn);
    }
    for (const [name, constant] of used.constants) {
      if (claim(name, used.name)) importedConstants.set(name, constant);
    }
    for (const name of used.privateGlobals.keys()) {
      if (!privateNames.has(name)) privateNames.set(name, used.name);
    }
  }

  // ------------------------------------------------------------ declarações
  const collected = collectDeclarations(program, importedStructs, report);
  const { structs, functions, events, globals } = collected;

  for (const item of program.items) {
    if (item.kind !== 'VarDecl') continue;
    const symbol = globals.get(item.name);
    if (symbol) declarations.set(item, symbol);
  }

  // Importados só preenchem o que o módulo não declarou: o local tem prioridade.
  for (const [name, info] of importedFunctions) {
    if (!functions.has(name)) functions.set(name, info);
  }
  for (const [name, symbol] of importedConstants) {
    if (!globals.has(name)) globals.set(name, symbol);
  }

  // ------------------------------------------------------------ escopo raiz
  const rootScope = new Scope(null);
  for (const symbol of globals.values()) rootScope.declare(symbol);
  for (const info of functions.values()) {
    rootScope.declare({
      name: info.name,
      kind: info.builtin ? 'builtin' : 'function',
      type: null,
      mutable: false,
      span: info.span,
      functionInfo: info,
      module: info.module,
    });
  }

  const unresolved = (name: string, span: Span): void => {
    const first = ambiguous.get(name);
    if (first !== undefined) {
      report('BUB314', span, {
        name,
        first,
        second: imports.get(name) ?? importOrigin.get(name) ?? first,
      });
      return;
    }
    const owner = privateNames.get(name);
    if (owner !== undefined) {
      report('BUB312', span, { name, module: owner });
      return;
    }
    report('BUB301', span, { name });
  };

  const state = { loopDepth: 0, functionDepth: 0 };

  const resolveIdentifier = (node: AST.Identifier, scope: Scope): void => {
    const symbol = scope.lookup(node.name);
    if (!symbol) {
      unresolved(node.name, node.span);
      return;
    }
    resolutions.set(node, symbol);
  };

  const resolveExpression = (expression: AST.Expression, scope: Scope): void => {
    switch (expression.kind) {
      case 'Identifier':
        resolveIdentifier(expression, scope);
        return;
      case 'ListLiteral':
        expression.elements.forEach((element) => resolveExpression(element, scope));
        return;
      case 'UnaryExpr':
        resolveExpression(expression.operand, scope);
        return;
      case 'BinaryExpr':
        resolveExpression(expression.left, scope);
        resolveExpression(expression.right, scope);
        return;
      case 'CallExpr':
        resolveExpression(expression.callee, scope);
        expression.args.forEach((arg) => resolveExpression(arg, scope));
        return;
      case 'MemberExpr':
        resolveExpression(expression.object, scope);
        return;
      case 'IndexExpr':
        resolveExpression(expression.object, scope);
        resolveExpression(expression.index, scope);
        return;
      default:
        return;
    }
  };

  const resolveBlock = (block: AST.BlockStmt, scope: Scope): void => {
    const inner = new Scope(scope);
    block.statements.forEach((statement) => resolveStatement(statement, inner));
  };

  const resolveStatement = (statement: AST.Statement, scope: Scope): void => {
    switch (statement.kind) {
      case 'VarDecl': {
        if (statement.initializer) resolveExpression(statement.initializer, scope);
        const symbol: SymbolInfo = {
          name: statement.name,
          kind: statement.declareKind === 'const' ? 'const' : 'variable',
          type: statement.type ? resolveTypeRef(statement.type, structs) : null,
          mutable: statement.declareKind !== 'const',
          span: statement.span,
        };
        if (statement.type && !symbol.type) {
          report('BUB410', statement.type.span, { name: statement.name });
        }
        declarations.set(statement, symbol);
        const duplicate = scope.declare(symbol);
        if (duplicate) {
          report('BUB302', statement.span, { name: statement.name, kind: 'variável' });
        }
        return;
      }
      case 'IfStmt':
        resolveExpression(statement.condition, scope);
        resolveBlock(statement.thenBranch, scope);
        if (statement.elseBranch) {
          if (statement.elseBranch.kind === 'IfStmt') resolveStatement(statement.elseBranch, scope);
          else resolveBlock(statement.elseBranch, scope);
        }
        return;
      case 'WhileStmt':
        resolveExpression(statement.condition, scope);
        state.loopDepth += 1;
        resolveBlock(statement.body, scope);
        state.loopDepth -= 1;
        return;
      case 'ForStmt': {
        resolveExpression(statement.iterable, scope);
        const inner = new Scope(scope);
        const itemSymbol: SymbolInfo = {
          name: statement.itemName,
          kind: 'loopItem',
          type: ANY, // preenchido pela verificação de tipos
          mutable: false,
          span: statement.itemNameSpan,
        };
        declarations.set(statement, itemSymbol);
        inner.declare(itemSymbol);
        state.loopDepth += 1;
        resolveBlock(statement.body, inner);
        state.loopDepth -= 1;
        return;
      }
      case 'ReturnStmt':
        if (state.functionDepth === 0) report('BUB306', statement.span);
        if (statement.value) resolveExpression(statement.value, scope);
        return;
      case 'BreakStmt':
        if (state.loopDepth === 0) report('BUB304', statement.span);
        return;
      case 'ContinueStmt':
        if (state.loopDepth === 0) report('BUB305', statement.span);
        return;
      case 'AssignStmt': {
        resolveExpression(statement.value, scope);
        if (statement.target.kind === 'Identifier') {
          const symbol = scope.lookup(statement.target.name);
          if (!symbol) {
            unresolved(statement.target.name, statement.target.span);
          } else {
            resolutions.set(statement.target, symbol);
            if (!symbol.mutable) report('BUB303', statement.target.span, { name: statement.target.name });
          }
        } else {
          resolveExpression(statement.target, scope);
        }
        return;
      }
      case 'ExprStmt':
        resolveExpression(statement.expression, scope);
        return;
      case 'BlockStmt':
        resolveBlock(statement, scope);
        return;
      default:
        return;
    }
  };

  for (const item of program.items) {
    if (item.kind === 'VarDecl') {
      if (item.initializer) resolveExpression(item.initializer, rootScope);
      continue;
    }
    if (item.kind === 'FunctionDecl') {
      const inner = new Scope(rootScope);
      item.params.forEach((param) => {
        const type = resolveTypeRef(param.type, structs) ?? ANY;
        inner.declare({
          name: param.name,
          kind: 'param',
          type,
          mutable: true,
          span: param.span,
        });
      });
      state.functionDepth += 1;
      resolveBlock(item.body, inner);
      state.functionDepth -= 1;
      continue;
    }
    if (item.kind === 'EventDecl') {
      state.functionDepth += 1;
      resolveBlock(item.body, new Scope(rootScope));
      state.functionDepth -= 1;
    }
  }

  const model: ModuleModel = {
    file,
    moduleName: program.module?.name ?? null,
    uses: program.uses,
    structs,
    functions,
    events,
    globals,
    resolutions,
    declarations,
    imports,
    program,
  };

  return { model, diagnostics };
}
