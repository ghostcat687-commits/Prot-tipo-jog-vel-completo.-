/**
 * PASSE 1 — dobramento de constantes.
 *
 * Substitui operações cujos dois lados já são literais pelo resultado literal.
 * Antes esta lógica vivia dentro de `ir.ts`, misturada com o rebaixamento;
 * agora é uma passada explícita que reporta quantas dobras fez.
 */

import type { IrExpr, IrModule, IrStmt } from '../ir';
import { transformExpr, transformStatement } from './ir-walk';

export interface PassResult {
  module: IrModule;
  changes: number;
}

function foldNumeric(operator: string, left: number, right: number): number | null {
  switch (operator) {
    case '+':
      return left + right;
    case '-':
      return left - right;
    case '*':
      return left * right;
    case '/':
      return right === 0 ? null : left / right;
    case '%':
      return right === 0 ? null : left % right;
    default:
      return null;
  }
}

function foldNode(node: IrExpr): IrExpr {
  if (node.op === 'unary') {
    const operand = node.operand as IrExpr;
    if (node.operator === '-' && operand.op === 'num') {
      return { op: 'num', type: node.type, value: -(operand.value as number) };
    }
    if (node.operator === 'not' && operand.op === 'bool') {
      return { op: 'bool', type: node.type, value: !(operand.value as boolean) };
    }
    return node;
  }

  if (node.op !== 'binary') return node;

  const left = node.left as IrExpr;
  const right = node.right as IrExpr;
  const operator = node.operator as string;

  if (left.op === 'num' && right.op === 'num') {
    const value = foldNumeric(operator, left.value as number, right.value as number);
    if (value !== null) return { op: 'num', type: node.type, value };
    return node;
  }

  if (left.op === 'text' && right.op === 'text' && operator === '+') {
    return { op: 'text', type: node.type, value: `${left.value}${right.value}` };
  }

  if (left.op === 'bool' && right.op === 'bool') {
    if (operator === 'and') return { op: 'bool', type: node.type, value: left.value === true && right.value === true };
    if (operator === 'or') return { op: 'bool', type: node.type, value: left.value === true || right.value === true };
    if (operator === '==') return { op: 'bool', type: node.type, value: left.value === right.value };
    if (operator === '!=') return { op: 'bool', type: node.type, value: left.value !== right.value };
  }

  return node;
}

export function foldConstants(module: IrModule): PassResult {
  let changes = 0;

  const expr = (node: IrExpr): IrExpr =>
    transformExpr(node, (inner) => {
      const folded = foldNode(inner);
      if (folded !== inner) changes += 1;
      return folded;
    });

  const stmt = (node: IrStmt): IrStmt => transformStatement(node, expr);

  const next: IrModule = {
    ...module,
    globals: module.globals.map((global) => ({
      ...global,
      value: global.value ? expr(global.value) : null,
    })),
    functions: module.functions.map((fn) => ({ ...fn, body: fn.body.map(stmt) })),
    events: module.events.map((event) => ({ ...event, body: event.body.map(stmt) })),
    stats: { ...module.stats, constantFolds: module.stats.constantFolds + changes },
  };

  return { module: next, changes };
}
