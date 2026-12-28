/**
 * TABELA DE SÍMBOLOS do projeto Bubble.
 *
 * Responsabilidade única deste arquivo: descrever o que cada módulo DECLARA e
 * permitir que um módulo enxergue o que os módulos que ele usa EXPORTAM.
 *
 * Antes desta etapa o compilador analisava cada arquivo isolado e `use` era
 * apenas decorativo. Agora existe um índice do projeto (`ProjectIndex`) que é
 * construído ANTES da análise dos corpos, de modo que uma chamada a uma função
 * pública de outro módulo seja resolvida de verdade.
 *
 * Regra de visibilidade do núcleo 0.1 (documentada em `docs/LANGUAGE.md`):
 *  - `fn`, `struct` e `const` de topo são públicos;
 *  - `let` de topo é privado do módulo (estado mutável não atravessa módulos);
 *  - funções, structs e tipos nativos continuam disponíveis em todo módulo.
 */

import type * as AST from './ast';
import { emptySpan, makeDiagnostic, type Diagnostic, type Span } from './diagnostics';
import { BUILTIN_FUNCTIONS, BUILTIN_STRUCTS, EVENT_NAMES } from '../language/spec';
import {
  type BubbleType,
  VOID,
  parseTypeString,
  resolveTypeRef,
} from './types';

export type SymbolKind =
  | 'variable'
  | 'const'
  | 'param'
  | 'loopItem'
  | 'function'
  | 'builtin'
  | 'struct';

export interface SymbolInfo {
  name: string;
  kind: SymbolKind;
  /** Tipo conhecido; `null` enquanto a inferência não rodou. */
  type: BubbleType | null;
  mutable: boolean;
  span: Span;
  /** Presente quando o símbolo é uma função/builtin. */
  functionInfo?: FunctionInfo;
  /** Módulo de origem quando o símbolo vem de um `use`. */
  module?: string;
}

export interface FunctionOverload {
  params: BubbleType[];
  returns: BubbleType;
  doc: string;
}

export interface FunctionInfo {
  name: string;
  params: { name: string; type: BubbleType; span: Span }[];
  returnType: BubbleType;
  span: Span;
  builtin: boolean;
  overloads?: FunctionOverload[];
  node?: AST.FunctionDecl;
  /** Módulo de origem quando a função vem de um `use`. */
  module?: string;
}

export interface StructInfo {
  name: string;
  fields: Map<string, { type: BubbleType; span: Span }>;
  span: Span;
  builtin: boolean;
  /** Módulo de origem quando a struct vem de um `use`. */
  module?: string;
}

/** Assinatura de relato de diagnóstico usada pelas etapas de coleta. */
export type Reporter = (
  code: string,
  span: Span,
  params?: Record<string, string | number>,
  severity?: 'error' | 'warning',
) => void;

/** Relator silencioso: usado quando só as assinaturas importam. */
export const silentReporter: Reporter = () => {};

/** Structs nativas do núcleo (`vec3`). */
export function builtinStructs(span: Span = emptySpan()): Map<string, StructInfo> {
  const structs = new Map<string, StructInfo>();
  for (const [name, definition] of Object.entries(BUILTIN_STRUCTS)) {
    const fields = new Map<string, { type: BubbleType; span: Span }>();
    for (const [field, fieldType] of Object.entries(definition.fields)) {
      fields.set(field, { type: parseTypeString(fieldType), span });
    }
    structs.set(name, { name, fields, span, builtin: true });
  }
  return structs;
}

/** Funções da biblioteca padrão provisória. */
export function builtinFunctions(span: Span = emptySpan()): Map<string, FunctionInfo> {
  const functions = new Map<string, FunctionInfo>();
  for (const builtin of BUILTIN_FUNCTIONS) {
    functions.set(builtin.name, {
      name: builtin.name,
      params: [],
      returnType: VOID,
      span,
      builtin: true,
      overloads: builtin.overloads.map((overload) => ({
        params: overload.params.map(parseTypeString),
        returns: parseTypeString(overload.returns),
        doc: overload.doc,
      })),
    });
  }
  return functions;
}

/** Escopo léxico: uma cadeia de mapas nome → símbolo. */
export class Scope {
  private readonly symbols = new Map<string, SymbolInfo>();

  constructor(readonly parent: Scope | null = null) {}

  declare(symbol: SymbolInfo): SymbolInfo | null {
    const existing = this.symbols.get(symbol.name);
    if (existing) return existing;
    this.symbols.set(symbol.name, symbol);
    return null;
  }

  lookup(name: string): SymbolInfo | null {
    const own = this.symbols.get(name);
    if (own) return own;
    return this.parent ? this.parent.lookup(name) : null;
  }
}

export interface Declarations {
  /** Tabela resolvida: nativas + visíveis (importadas) + declaradas aqui. */
  structs: Map<string, StructInfo>;
  /** Apenas as structs declaradas neste módulo. */
  ownStructs: Map<string, StructInfo>;
  /** Funções nativas + declaradas neste módulo. */
  functions: Map<string, FunctionInfo>;
  /** Apenas as funções declaradas neste módulo. */
  ownFunctions: Map<string, FunctionInfo>;
  events: Map<string, AST.EventDecl>;
  globals: Map<string, SymbolInfo>;
}

/**
 * Coleta as DECLARAÇÕES de topo de um módulo, sem tocar em nenhum corpo.
 *
 * É a mesma rotina usada em dois momentos: silenciosamente para montar o
 * índice do projeto e com relato de diagnósticos para analisar o módulo.
 */
export function collectDeclarations(
  program: AST.Program,
  visibleStructs: Map<string, StructInfo> = new Map(),
  report: Reporter = silentReporter,
): Declarations {
  const nativeStructs = builtinStructs(program.span);
  const structs = new Map<string, StructInfo>([...nativeStructs, ...visibleStructs]);
  const ownStructs = new Map<string, StructInfo>();
  const functions = builtinFunctions(program.span);
  const ownFunctions = new Map<string, FunctionInfo>();
  const events = new Map<string, AST.EventDecl>();
  const globals = new Map<string, SymbolInfo>();

  // ------------------------------------------------------------ structs
  for (const item of program.items) {
    if (item.kind !== 'StructDecl') continue;
    if (ownStructs.has(item.name) || nativeStructs.has(item.name)) {
      report('BUB302', item.span, { name: item.name, kind: 'struct' });
      continue;
    }
    const fields = new Map<string, { type: BubbleType; span: Span }>();
    for (const field of item.fields) {
      if (fields.has(field.name)) {
        report('BUB313', field.span, { name: field.name, struct: item.name });
        continue;
      }
      const type = resolveTypeRef(field.type, structs);
      if (!type) {
        report('BUB410', field.type.span, { name: field.name });
        continue;
      }
      fields.set(field.name, { type, span: field.span });
    }
    const info: StructInfo = { name: item.name, fields, span: item.span, builtin: false };
    ownStructs.set(item.name, info);
    structs.set(item.name, info);
  }

  // ------------------------------------------------------------ assinaturas
  for (const item of program.items) {
    if (item.kind !== 'FunctionDecl') continue;
    const existing = functions.get(item.name);
    if (existing) {
      report(existing.builtin ? 'BUB316' : 'BUB302', item.span, {
        name: item.name,
        kind: existing.builtin ? 'biblioteca padrão' : 'função',
      });
      continue;
    }
    const params: FunctionInfo['params'] = [];
    const seen = new Set<string>();
    for (const param of item.params) {
      if (seen.has(param.name)) {
        report('BUB302', param.span, { name: param.name, kind: 'parâmetro' });
        continue;
      }
      seen.add(param.name);
      const type = resolveTypeRef(param.type, structs);
      if (!type) {
        report('BUB410', param.type.span, { name: param.name });
        continue;
      }
      params.push({ name: param.name, type, span: param.span });
    }
    let returnType: BubbleType = VOID;
    if (item.returnType) {
      const resolved = resolveTypeRef(item.returnType, structs);
      if (resolved) returnType = resolved;
      else report('BUB410', item.returnType.span, { name: 'retorno' });
    }
    const info: FunctionInfo = {
      name: item.name,
      params,
      returnType,
      span: item.span,
      builtin: false,
      node: item,
    };
    functions.set(item.name, info);
    ownFunctions.set(item.name, info);
  }

  // ------------------------------------------------------------ eventos
  for (const item of program.items) {
    if (item.kind !== 'EventDecl') continue;
    if (!EVENT_NAMES.includes(item.event)) {
      report('BUB307', item.span, { event: item.event });
      continue;
    }
    if (events.has(item.event)) {
      report('BUB308', item.span, { event: item.event });
      continue;
    }
    events.set(item.event, item);
  }

  // ------------------------------------------------------------ globais
  for (const item of program.items) {
    if (item.kind !== 'VarDecl') continue;
    if (globals.has(item.name)) {
      report('BUB302', item.span, { name: item.name, kind: 'variável global' });
      continue;
    }
    let type: BubbleType | null = null;
    if (item.type) {
      type = resolveTypeRef(item.type, structs);
      if (!type) report('BUB410', item.type.span, { name: item.name });
    }
    globals.set(item.name, {
      name: item.name,
      kind: item.declareKind === 'const' ? 'const' : 'variable',
      type,
      mutable: item.declareKind !== 'const',
      span: item.span,
    });
  }

  return { structs, ownStructs, functions, ownFunctions, events, globals };
}

/** Superfície pública de um módulo: o que outros módulos podem importar. */
export interface ModuleExports {
  /** Nome canônico (declaração `module` ou caminho do arquivo). */
  name: string;
  file: string;
  /** Outros nomes pelos quais o módulo pode ser referenciado. */
  aliases: string[];
  structs: Map<string, StructInfo>;
  functions: Map<string, FunctionInfo>;
  /** `const` de topo — públicos. */
  constants: Map<string, SymbolInfo>;
  /** `let` de topo — privados do módulo (geram BUB312 quando usados fora). */
  privateGlobals: Map<string, SymbolInfo>;
}

export interface ProjectIndex {
  /** Nome do módulo (declarado ou derivado do caminho) → exportações. */
  modules: Map<string, ModuleExports>;
  /** Arquivo → exportações. */
  byFile: Map<string, ModuleExports>;
}

export interface IndexedProgram {
  file: string;
  program: AST.Program;
}

/** `core/game/main.bubble` → `core.game.main`. */
export function pathToModuleName(path: string): string {
  return path.replace(/\.bubble$/, '').replace(/\//g, '.');
}

/** Nome canônico do módulo de um arquivo. */
export function moduleNameOf(file: string, program: AST.Program): string {
  return program.module?.name ?? pathToModuleName(file);
}

export function findModule(index: ProjectIndex | null, name: string): ModuleExports | null {
  if (!index) return null;
  return index.modules.get(name) ?? null;
}

export function emptyProjectIndex(): ProjectIndex {
  return { modules: new Map(), byFile: new Map() };
}

/**
 * Monta o índice do projeto: nomes de módulo, exportações e conflitos.
 *
 * Roda ANTES da análise dos corpos porque a resolução de `use` depende de
 * conhecer as assinaturas de todos os módulos, inclusive de structs usadas
 * como tipo de parâmetro em outro arquivo.
 */
export function buildProjectIndex(programs: IndexedProgram[]): {
  index: ProjectIndex;
  diagnostics: Diagnostic[];
} {
  const diagnostics: Diagnostic[] = [];
  const index = emptyProjectIndex();

  const entries = programs.map(({ file, program }) => ({
    file,
    program,
    name: moduleNameOf(file, program),
    declared: program.module?.name ?? null,
  }));

  // ------------------------------------------------------------ nomes repetidos
  const declaredBy = new Map<string, string>();
  for (const entry of entries) {
    if (!entry.declared) continue;
    const previous = declaredBy.get(entry.declared);
    if (previous && previous !== entry.file) {
      diagnostics.push(
        makeDiagnostic(
          'BUB315',
          'error',
          entry.program.module?.span ?? entry.program.span,
          { module: entry.declared, first: previous, second: entry.file },
          entry.file,
        ),
      );
      continue;
    }
    declaredBy.set(entry.declared, entry.file);
  }

  // ------------------------------------------------------------ structs do projeto
  // Primeiro só os NOMES: um campo pode usar uma struct declarada em outro módulo.
  const structNames = builtinStructs();
  for (const entry of entries) {
    for (const item of entry.program.items) {
      if (item.kind !== 'StructDecl' || structNames.has(item.name)) continue;
      structNames.set(item.name, {
        name: item.name,
        fields: new Map(),
        span: item.span,
        builtin: false,
      });
    }
  }

  // ------------------------------------------------------------ exportações
  for (const entry of entries) {
    const declarations = collectDeclarations(entry.program, structNames);
    const exports: ModuleExports = {
      name: entry.name,
      file: entry.file,
      aliases: [entry.name],
      structs: declarations.ownStructs,
      functions: declarations.ownFunctions,
      constants: new Map(
        [...declarations.globals].filter(([, symbol]) => symbol.kind === 'const'),
      ),
      privateGlobals: new Map(
        [...declarations.globals].filter(([, symbol]) => symbol.kind !== 'const'),
      ),
    };
    for (const struct of exports.structs.values()) struct.module = exports.name;
    for (const fn of exports.functions.values()) fn.module = exports.name;
    for (const constant of exports.constants.values()) constant.module = exports.name;
    for (const priv of exports.privateGlobals.values()) priv.module = exports.name;

    index.modules.set(entry.name, exports);
    index.byFile.set(entry.file, exports);
  }

  // O caminho do arquivo também identifica o módulo (`core/main.bubble` → `core.main`),
  // mas o nome declarado tem prioridade quando os dois existem.
  for (const exports of index.byFile.values()) {
    const derived = pathToModuleName(exports.file);
    if (derived === exports.name) continue;
    if (index.modules.has(derived)) continue;
    exports.aliases.push(derived);
    index.modules.set(derived, exports);
  }

  return { index, diagnostics };
}
