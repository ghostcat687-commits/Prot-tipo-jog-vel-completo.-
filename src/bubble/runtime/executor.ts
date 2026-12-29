/**
 * EXECUTOR BUBBLE — interpreta a IR produzida pelo compilador.
 *
 * Este é o "Bubble Executor" citado em `docs/LANGUAGE.md`: ele carrega os
 * módulos `bubble-ir`, inicializa os globais, resolve chamadas entre módulos
 * (usando o mapa `imports` que o compilador gravou na IR) e executa os eventos
 * `start`, `update`, `draw` e `stop`.
 *
 * Nada aqui inventa sintaxe: a IR só contém operações que o pipeline gerou, e
 * as funções nativas são exatamente as de `language/spec.ts`.
 *
 * Garantias:
 *  - determinismo: para a mesma IR e as mesmas entradas, o resultado é igual;
 *  - orçamento de instruções por evento, para que um laço infinito do usuário
 *    não trave a interface (o jogo é interrompido com erro explícito);
 *  - erro de execução nunca escapa como exceção para a interface.
 */

import type { IrExpr, IrModule, IrStmt } from '../compiler/ir';
import { NATIVE_FUNCTIONS, readVec3Field, writeVec3Field, type NativeContext } from './natives';
import {
  defaultValueFor,
  isVec3,
  toBool,
  toNumber,
  toText,
  typeOfValue,
  type BubbleValue,
} from './values';

export interface EventRunResult {
  ok: boolean;
  event: string;
  instructions: number;
  prints: string[];
  error?: string;
}

export interface ExecutorOptions {
  /** Módulo de entrada (globais do host são lidas nele). */
  entry?: string;
  /** Instruções máximas por evento (padrão: 400 000). */
  budget?: number;
  /** Destino de `print`. */
  onPrint?: (text: string) => void;
  /** Quantas mensagens de `print` ficam retidas por evento. */
  printLimit?: number;
}

interface Cell {
  value: BubbleValue;
}

interface GlobalSlot {
  value: BubbleValue;
  mutable: boolean;
  type: string;
  initializer: IrExpr | null;
  initialized: boolean;
}

interface FunctionDef {
  module: string;
  params: { name: string; type: string }[];
  returns: string;
  body: IrStmt[];
}

interface Frame {
  vars: Map<string, Cell>;
}

interface Context {
  module: IrModule;
  frames: Frame[];
}

type Signal =
  | { kind: 'return'; value: BubbleValue }
  | { kind: 'break' }
  | { kind: 'continue' }
  | null;

const MAX_PRINT_LENGTH = 500;

class BudgetError extends Error {}
class ExecutionError extends Error {}

export class BubbleExecutor {
  private readonly modules: IrModule[];
  private readonly entry: IrModule;
  private readonly budget: number;
  private readonly printLimit: number;
  private readonly onPrint: (text: string) => void;

  private readonly globals = new Map<string, Map<string, GlobalSlot>>();
  private readonly functions = new Map<string, Map<string, FunctionDef>>();
  private readonly events = new Map<string, Map<string, IrStmt[]>>();
  private readonly initializing = new Set<string>();

  private instructions = 0;
  private prints: string[] = [];
  private printOverflow = 0;
  private lastError: string | null = null;

  constructor(modules: IrModule[], options: ExecutorOptions = {}) {
    if (modules.length === 0) throw new Error('executor: nenhum módulo Bubble carregado');
    const entryName = options.entry ?? modules[0].module;
    this.entry = modules.find((module) => module.module === entryName) ?? modules[0];
    // O módulo de entrada vem primeiro: a ordem dos eventos é determinística.
    this.modules = [this.entry, ...modules.filter((module) => module !== this.entry)];
    this.budget = options.budget ?? 400_000;
    this.printLimit = options.printLimit ?? 40;
    this.onPrint = options.onPrint ?? (() => undefined);

    for (const module of this.modules) {
      this.globals.set(
        module.module,
        new Map(
          module.globals.map((global) => [
            global.name,
            {
              value: defaultValueFor(global.type),
              mutable: global.mutable,
              type: global.type,
              initializer: global.value,
              initialized: false,
            },
          ]),
        ),
      );
      this.functions.set(
        module.module,
        new Map(
          module.functions.map((fn) => [
            fn.name,
            { module: module.module, params: fn.params, returns: fn.returns, body: fn.body },
          ]),
        ),
      );
      this.events.set(
        module.module,
        new Map(module.events.map((entry) => [entry.event, entry.body])),
      );
    }
  }

  get entryModule(): IrModule {
    return this.entry;
  }

  get loadedModules(): IrModule[] {
    return this.modules;
  }

  get error(): string | null {
    return this.lastError;
  }

  /** Reinicia os globais a partir da IR (equivale a recarregar o programa). */
  reset(): void {
    this.lastError = null;
    this.instructions = 0;
    this.prints = [];
    this.printOverflow = 0;
    for (const module of this.modules) {
      const slots = this.globals.get(module.module);
      if (!slots) continue;
      for (const slot of slots.values()) {
        slot.initialized = false;
        slot.value = defaultValueFor(slot.type);
      }
    }
    this.initializing.clear();
  }

  hasGlobal(name: string, moduleName?: string): boolean {
    const module = moduleName ?? this.entry.module;
    return this.globals.get(module)?.has(name) ?? false;
  }

  /** Lê um global do módulo de entrada (o host usa isto para desenhar). */
  readGlobal(name: string): BubbleValue | undefined {
    const slot = this.globals.get(this.entry.module)?.get(name);
    if (!slot) return undefined;
    return this.initialize(this.entry.module, name, slot);
  }

  /** Escreve um global do módulo de entrada (o host injeta a entrada). */
  writeGlobal(name: string, value: BubbleValue): boolean {
    const slot = this.globals.get(this.entry.module)?.get(name);
    if (!slot) return false;
    slot.value = value;
    slot.initialized = true;
    return true;
  }

  /** Executa um evento em todos os módulos, na ordem determinística. */
  runEvent(event: string): EventRunResult {
    this.instructions = 0;
    this.prints = [];
    this.printOverflow = 0;
    let ok = true;
    let error: string | undefined;

    for (const module of this.modules) {
      const body = this.events.get(module.module)?.get(event);
      if (!body) continue;
      const context: Context = { module, frames: [{ vars: new Map() }] };
      try {
        this.execStatements(body, context);
      } catch (thrown) {
        ok = false;
        const message =
          thrown instanceof BudgetError
            ? `orçamento de ${this.budget} instruções excedido em “on ${event}” (${module.module})`
            : thrown instanceof Error
              ? thrown.message
              : String(thrown);
        error = `${module.module}: ${message}`;
        break;
      }
    }

    if (!ok) this.lastError = error ?? 'erro de execução';
    if (this.printOverflow > 0) {
      this.prints.push(`… ${this.printOverflow} mensagem(ns) omitida(s)`);
    }
    return { ok, event, instructions: this.instructions, prints: this.prints, error };
  }

  // ------------------------------------------------------------- inicialização
  private initialize(moduleName: string, name: string, slot: GlobalSlot): BubbleValue {
    if (slot.initialized) return slot.value;
    const key = `${moduleName}.${name}`;
    if (this.initializing.has(key)) {
      throw new ExecutionError(`dependência circular ao inicializar “${name}”`);
    }
    if (!slot.initializer) {
      slot.initialized = true;
      return slot.value;
    }
    const module = this.modules.find((candidate) => candidate.module === moduleName);
    if (!module) throw new ExecutionError(`módulo “${moduleName}” não carregado`);
    this.initializing.add(key);
    try {
      slot.value = this.evalExpr(slot.initializer, { module, frames: [{ vars: new Map() }] });
      slot.initialized = true;
    } finally {
      this.initializing.delete(key);
    }
    return slot.value;
  }

  // ------------------------------------------------------------- variáveis
  private lookupFrameCell(name: string, context: Context): Cell | undefined {
    for (let index = context.frames.length - 1; index >= 0; index -= 1) {
      const cell = context.frames[index].vars.get(name);
      if (cell) return cell;
    }
    return undefined;
  }

  private globalSlot(name: string, context: Context): { moduleName: string; slot: GlobalSlot } | null {
    const own = this.globals.get(context.module.module)?.get(name);
    if (own) return { moduleName: context.module.module, slot: own };
    const importedModule = context.module.imports[name];
    if (importedModule) {
      const slot = this.globals.get(importedModule)?.get(name);
      if (slot) return { moduleName: importedModule, slot };
    }
    return null;
  }

  private readVar(name: string, context: Context): BubbleValue {
    const cell = this.lookupFrameCell(name, context);
    if (cell) return cell.value;
    const found = this.globalSlot(name, context);
    if (!found) {
      throw new ExecutionError(`variável “${name}” não existe em ${context.module.module}`);
    }
    return this.initialize(found.moduleName, name, found.slot);
  }

  private writeVar(name: string, value: BubbleValue, context: Context): void {
    const cell = this.lookupFrameCell(name, context);
    if (cell) {
      cell.value = value;
      return;
    }
    const found = this.globalSlot(name, context);
    if (!found) {
      throw new ExecutionError(`variável “${name}” não existe em ${context.module.module}`);
    }
    if (!found.slot.mutable) {
      throw new ExecutionError(`“${name}” é constante`);
    }
    found.slot.value = value;
    found.slot.initialized = true;
  }

  // ------------------------------------------------------------- expressões
  private tick(): void {
    this.instructions += 1;
    if (this.instructions > this.budget) throw new BudgetError();
  }

  private evalExpr(expr: IrExpr, context: Context): BubbleValue {
    this.tick();
    switch (expr.op) {
      case 'num':
      case 'text':
      case 'bool':
        return expr.value as BubbleValue;
      case 'list':
        return (expr.elements as IrExpr[]).map((element) => this.evalExpr(element, context));
      case 'var':
        return this.readVar(expr.name as string, context);
      case 'unary': {
        const operand = this.evalExpr(expr.operand as IrExpr, context);
        if (expr.operator === '-') return -toNumber(operand);
        return !toBool(operand);
      }
      case 'binary':
        return this.evalBinary(expr, context);
      case 'call':
        return this.evalCall(expr, context);
      case 'member': {
        const object = this.evalExpr(expr.object as IrExpr, context);
        return readVec3Field(object, expr.field as string);
      }
      case 'index': {
        const object = this.evalExpr(expr.object as IrExpr, context);
        const index = toNumber(this.evalExpr(expr.index as IrExpr, context));
        if (!Array.isArray(object)) {
          throw new ExecutionError(`indexação em valor ${typeOfValue(object)}`);
        }
        const position = Math.trunc(index);
        if (position < 0 || position >= object.length) {
          throw new ExecutionError(`índice ${position} fora da lista (${object.length} itens)`);
        }
        return object[position];
      }
      default:
        throw new ExecutionError(`operação de IR desconhecida: ${expr.op}`);
    }
  }

  private evalBinary(expr: IrExpr, context: Context): BubbleValue {
    const operator = expr.operator as string;
    if (operator === 'and') {
      const left = this.evalExpr(expr.left as IrExpr, context);
      if (!toBool(left)) return false;
      return toBool(this.evalExpr(expr.right as IrExpr, context));
    }
    if (operator === 'or') {
      const left = this.evalExpr(expr.left as IrExpr, context);
      if (toBool(left)) return true;
      return toBool(this.evalExpr(expr.right as IrExpr, context));
    }

    const left = this.evalExpr(expr.left as IrExpr, context);
    const right = this.evalExpr(expr.right as IrExpr, context);

    switch (operator) {
      case '+':
        if (typeof left === 'string' || typeof right === 'string') {
          return toText(left) + toText(right);
        }
        return toNumber(left) + toNumber(right);
      case '-':
        return toNumber(left) - toNumber(right);
      case '*':
        return toNumber(left) * toNumber(right);
      case '/':
        return toNumber(left) / toNumber(right);
      case '%':
        return toNumber(left) % toNumber(right);
      case '==':
        return this.looseEquals(left, right);
      case '!=':
        return !this.looseEquals(left, right);
      case '<':
        return this.compare(left, right) < 0;
      case '<=':
        return this.compare(left, right) <= 0;
      case '>':
        return this.compare(left, right) > 0;
      case '>=':
        return this.compare(left, right) >= 0;
      default:
        throw new ExecutionError(`operador desconhecido: ${operator}`);
    }
  }

  private looseEquals(left: BubbleValue, right: BubbleValue): boolean {
    if (Array.isArray(left) || Array.isArray(right)) return left === right;
    if (isVec3(left) || isVec3(right)) return left === right;
    if (typeof left === typeof right) return left === right;
    if (typeof left === 'string' || typeof right === 'string') {
      return toText(left) === toText(right);
    }
    return toNumber(left) === toNumber(right);
  }

  private compare(left: BubbleValue, right: BubbleValue): number {
    if (typeof left === 'string' && typeof right === 'string') {
      return left < right ? -1 : left > right ? 1 : 0;
    }
    const a = toNumber(left);
    const b = toNumber(right);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  private evalCall(expr: IrExpr, context: Context): BubbleValue {
    const name = expr.name as string;
    const args = (expr.args as IrExpr[]).map((arg) => this.evalExpr(arg, context));

    const local = this.functions.get(context.module.module)?.get(name);
    if (local) return this.invoke(local, args);

    const importedModule = context.module.imports[name];
    if (importedModule) {
      const imported = this.functions.get(importedModule)?.get(name);
      if (imported) return this.invoke(imported, args);
    }

    const native = NATIVE_FUNCTIONS[name];
    if (native) {
      const nativeContext: NativeContext = {
        print: (text) => this.capturePrint(text),
      };
      return native(args, nativeContext);
    }

    throw new ExecutionError(`função “${name}” não encontrada em ${context.module.module}`);
  }

  private invoke(fn: FunctionDef, args: BubbleValue[]): BubbleValue {
    const module = this.modules.find((candidate) => candidate.module === fn.module);
    if (!module) throw new ExecutionError(`módulo “${fn.module}” não carregado`);
    const vars = new Map<string, Cell>();
    fn.params.forEach((param, index) => {
      vars.set(param.name, { value: args[index] ?? defaultValueFor(param.type) });
    });
    const signal = this.execStatements(fn.body, { module, frames: [{ vars }] });
    if (signal && signal.kind === 'return') return signal.value;
    return defaultValueFor(fn.returns);
  }

  private capturePrint(text: string): void {
    const trimmed = text.length > MAX_PRINT_LENGTH ? `${text.slice(0, MAX_PRINT_LENGTH)}…` : text;
    this.onPrint(trimmed);
    if (this.prints.length < this.printLimit) this.prints.push(trimmed);
    else this.printOverflow += 1;
  }

  // ------------------------------------------------------------- instruções
  private execStatements(statements: IrStmt[], context: Context): Signal {
    for (const statement of statements) {
      const signal = this.execStatement(statement, context);
      if (signal) return signal;
    }
    return null;
  }

  private execBlock(statements: IrStmt[], context: Context): Signal {
    context.frames.push({ vars: new Map() });
    try {
      return this.execStatements(statements, context);
    } finally {
      context.frames.pop();
    }
  }

  private execStatement(statement: IrStmt, context: Context): Signal {
    this.tick();
    switch (statement.op) {
      case 'let': {
        const name = statement.name as string;
        const value = statement.value
          ? this.evalExpr(statement.value as IrExpr, context)
          : defaultValueFor(statement.type as string);
        context.frames[context.frames.length - 1].vars.set(name, { value });
        return null;
      }
      case 'assign': {
        const value = this.evalExpr(statement.value as IrExpr, context);
        this.assign(statement.target as IrExpr, value, context);
        return null;
      }
      case 'if': {
        const condition = toBool(this.evalExpr(statement.condition as IrExpr, context));
        if (condition) return this.execBlock(statement.then as IrStmt[], context);
        const otherwise = statement.else as IrStmt[] | null;
        if (otherwise) return this.execBlock(otherwise, context);
        return null;
      }
      case 'while': {
        while (toBool(this.evalExpr(statement.condition as IrExpr, context))) {
          const signal = this.execBlock(statement.body as IrStmt[], context);
          if (signal) {
            if (signal.kind === 'break') break;
            if (signal.kind === 'return') return signal;
          }
        }
        return null;
      }
      case 'for': {
        const iterable = this.evalExpr(statement.iterable as IrExpr, context);
        if (!Array.isArray(iterable)) {
          throw new ExecutionError(`“for” espera uma lista, recebeu ${typeOfValue(iterable)}`);
        }
        const name = statement.item as string;
        for (const item of [...iterable]) {
          context.frames.push({ vars: new Map([[name, { value: item }]]) });
          let signal: Signal = null;
          try {
            signal = this.execStatements(statement.body as IrStmt[], context);
          } finally {
            context.frames.pop();
          }
          if (signal) {
            if (signal.kind === 'break') break;
            if (signal.kind === 'return') return signal;
          }
        }
        return null;
      }
      case 'return':
        return {
          kind: 'return',
          value: statement.value ? this.evalExpr(statement.value as IrExpr, context) : null,
        };
      case 'break':
        return { kind: 'break' };
      case 'continue':
        return { kind: 'continue' };
      case 'expr':
        this.evalExpr(statement.value as IrExpr, context);
        return null;
      case 'block':
        return this.execBlock(statement.body as IrStmt[], context);
      default:
        return null;
    }
  }

  private assign(target: IrExpr, value: BubbleValue, context: Context): void {
    if (target.op === 'var') {
      this.writeVar(target.name as string, value, context);
      return;
    }
    if (target.op === 'member') {
      const object = this.evalExpr(target.object as IrExpr, context);
      writeVec3Field(object, target.field as string, value);
      return;
    }
    if (target.op === 'index') {
      const object = this.evalExpr(target.object as IrExpr, context);
      const index = Math.trunc(toNumber(this.evalExpr(target.index as IrExpr, context)));
      if (!Array.isArray(object)) {
        throw new ExecutionError(`atribuição em índice de valor ${typeOfValue(object)}`);
      }
      if (index < 0 || index >= object.length) {
        throw new ExecutionError(`índice ${index} fora da lista (${object.length} itens)`);
      }
      object[index] = value;
      return;
    }
    throw new ExecutionError('alvo de atribuição inválido em tempo de execução');
  }
}
