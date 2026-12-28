/**
 * PASSE 3 — eliminação de código morto.
 *
 * Roda sobre o PROGRAMA inteiro (todos os módulos juntos), porque um símbolo
 * pode estar morto no módulo onde foi declarado e vivo por causa de uma
 * chamada feita em outro arquivo.
 *
 * Regras:
 *  - evento (`on start` etc.) é raiz: nunca é removido;
 *  - função viva se algum módulo a chama (a chamada aparece como `call` na IR);
 *  - global vivo se algum módulo o referencia (aparece como `var` na IR);
 *  - struct não é removida nesta versão.
 */

import type { IrModule } from '../ir';

export interface DeadCodeResult {
  modules: IrModule[];
  deadFunctions: number;
  deadGlobals: number;
}

function collectNames(value: unknown, calls: Set<string>, vars: Set<string>): void {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectNames(item, calls, vars);
    return;
  }
  const record = value as Record<string, unknown>;
  if (record.op === 'call' && typeof record.name === 'string') calls.add(record.name);
  if (record.op === 'var' && typeof record.name === 'string') vars.add(record.name);
  for (const key of Object.keys(record)) collectNames(record[key], calls, vars);
}

export function eliminateDeadCode(modules: IrModule[]): DeadCodeResult {
  const calls = new Set<string>();
  const vars = new Set<string>();
  for (const module of modules) collectNames(module, calls, vars);

  let deadFunctions = 0;
  let deadGlobals = 0;

  const next = modules.map((module) => {
    const functions = module.functions.filter((fn) => {
      if (calls.has(fn.name)) return true;
      deadFunctions += 1;
      return false;
    });
    const globals = module.globals.filter((global) => {
      if (vars.has(global.name)) return true;
      deadGlobals += 1;
      return false;
    });
    if (functions.length === module.functions.length && globals.length === module.globals.length) {
      return module;
    }
    return { ...module, functions, globals };
  });

  return { modules: next, deadFunctions, deadGlobals };
}
