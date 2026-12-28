/**
 * IR — representação intermediária do Bubble.
 *
 * Responsabilidade única: REBAIXAR (lowering) uma AST já validada e tipada para
 * a representação que um futuro Bubble Executor poderá carregar. Nada de
 * otimização aqui — as passadas ficam em `optimize/`.
 *
 * Formato: `bubble-ir` versão 0.1 (estruturada e tipada). Operações:
 *  - constantes, variáveis, listas, chamadas, membros e índices;
 *  - controle de fluxo estruturado (if, while, for, return, break, continue);
 *  - ligação: `imports` registra de qual módulo veio cada símbolo público.
 */

import type * as AST from './ast';
import type { ModuleModel } from './semantic';
import { LANGUAGE_VERSION } from '../language/spec';
import { typeToString, type BubbleType } from './types';

export interface IrExpr {
  op: string;
  type: string;
  [key: string]: unknown;
}

export interface IrStmt {
  op: string;
  [key: string]: unknown;
}

export interface IrModule {
  format: 'bubble-ir';
  version: string;
  module: string;
  file: string;
  uses: string[];
  /** Ligação: símbolo público importado → módulo de origem. */
  imports: Record<string, string>;
  structs: { name: string; fields: { name: string; type: string }[] }[];
  globals: { name: string; type: string; mutable: boolean; value: IrExpr | null }[];
  functions: {
    name: string;
    params: { name: string; type: string }[];
    returns: string;
    body: IrStmt[];
  }[];
  events: { event: string; body: IrStmt[] }[];
  stats: { constantFolds: number };
}

function typeName(type: BubbleType | undefined): string {
  return type ? typeToString(type) : 'any';
}

export function buildIr(
  model: ModuleModel,
  expressionTypes: WeakMap<object, BubbleType>,
): IrModule {
  const expr = (node: AST.Expression): IrExpr => {
    const type = typeName(expressionTypes.get(node));
    switch (node.kind) {
      case 'NumberLiteral':
        return { op: 'num', type, value: node.value };
      case 'TextLiteral':
        return { op: 'text', type, value: node.value };
      case 'BoolLiteral':
        return { op: 'bool', type, value: node.value };
      case 'ListLiteral':
        return { op: 'list', type, elements: node.elements.map(expr) };
      case 'Identifier':
        return { op: 'var', type, name: node.name };
      case 'UnaryExpr':
        return { op: 'unary', type, operator: node.operator, operand: expr(node.operand) };
      case 'BinaryExpr':
        return {
          op: 'binary',
          type,
          operator: node.operator,
          left: expr(node.left),
          right: expr(node.right),
        };
      case 'CallExpr':
        return {
          op: 'call',
          type,
          name: node.callee.kind === 'Identifier' ? node.callee.name : '<dinâmico>',
          args: node.args.map(expr),
        };
      case 'MemberExpr':
        return { op: 'member', type, object: expr(node.object), field: node.member };
      case 'IndexExpr':
        return { op: 'index', type, object: expr(node.object), index: expr(node.index) };
      default:
        return { op: 'any', type: 'any' };
    }
  };

  const block = (node: AST.BlockStmt): IrStmt[] => node.statements.map(statement);

  const statement = (node: AST.Statement): IrStmt => {
    switch (node.kind) {
      case 'VarDecl':
        return {
          op: 'let',
          name: node.name,
          type: typeName(model.declarations.get(node)?.type ?? undefined),
          mutable: node.declareKind !== 'const',
          value: node.initializer ? expr(node.initializer) : null,
        };
      case 'AssignStmt':
        return { op: 'assign', target: expr(node.target), value: expr(node.value) };
      case 'IfStmt':
        return {
          op: 'if',
          condition: expr(node.condition),
          then: block(node.thenBranch),
          else:
            node.elseBranch === null
              ? null
              : node.elseBranch.kind === 'IfStmt'
                ? [statement(node.elseBranch)]
                : block(node.elseBranch),
        };
      case 'WhileStmt':
        return { op: 'while', condition: expr(node.condition), body: block(node.body) };
      case 'ForStmt':
        return {
          op: 'for',
          item: node.itemName,
          itemType: typeName(model.declarations.get(node)?.type ?? undefined),
          iterable: expr(node.iterable),
          body: block(node.body),
        };
      case 'ReturnStmt':
        return { op: 'return', value: node.value ? expr(node.value) : null };
      case 'BreakStmt':
        return { op: 'break' };
      case 'ContinueStmt':
        return { op: 'continue' };
      case 'ExprStmt':
        return { op: 'expr', value: expr(node.expression) };
      case 'BlockStmt':
        return { op: 'block', body: block(node) };
      default:
        return { op: 'nop' };
    }
  };

  const ir: IrModule = {
    format: 'bubble-ir',
    version: LANGUAGE_VERSION,
    module: model.moduleName ?? 'main',
    file: model.file,
    uses: model.uses.map((use) => use.path),
    imports: Object.fromEntries(model.imports),
    structs: model.program.items
      .filter((item): item is AST.StructDecl => item.kind === 'StructDecl')
      .map((item) => ({
        name: item.name,
        fields: item.fields.map((field) => ({
          name: field.name,
          type: typeToString(
            model.structs.get(item.name)?.fields.get(field.name)?.type ?? {
              kind: 'primitive',
              name: 'any',
            },
          ),
        })),
      })),
    globals: model.program.items
      .filter((item): item is AST.VarDecl => item.kind === 'VarDecl')
      .map((item) => {
        const symbol = model.declarations.get(item);
        return {
          name: item.name,
          type: typeName(symbol?.type ?? undefined),
          mutable: item.declareKind !== 'const',
          value: item.initializer ? expr(item.initializer) : null,
        };
      }),
    functions: model.program.items
      .filter((item): item is AST.FunctionDecl => item.kind === 'FunctionDecl')
      .map((item) => {
        const info = model.functions.get(item.name);
        return {
          name: item.name,
          params: (info?.params ?? []).map((param) => ({
            name: param.name,
            type: typeToString(param.type),
          })),
          returns: typeToString(info?.returnType ?? { kind: 'primitive', name: 'void' }),
          body: block(item.body),
        };
      }),
    events: model.program.items
      .filter((item): item is AST.EventDecl => item.kind === 'EventDecl')
      .map((item) => ({ event: item.event, body: block(item.body) })),
    stats: { constantFolds: 0 },
  };

  return ir;
}
