/**
 * PASSE 2 — simplificação algébrica (identidades seguras).
 *
 * Só troca padrões em que a transformação não muda o resultado nem descarta
 * efeitos colaterais:
 *   x + 0 / 0 + x  →  x        x - 0 → x
 *   x * 1 / 1 * x  →  x        x / 1 → x
 *   x * 0 / 0 * x  →  0        (apenas quando x não contém chamada)
 *   not not x      →  x
 */

import type { IrExpr, IrModule, IrStmt } from '../ir';
import { hasCall, transformExpr, transformStatement } from './ir-walk';
import type { PassResult } from './constant-fold';

function isNumber(expr: IrExpr, value: number): boolean {
  return expr.op === 'num' && expr.value === value;
}

function simplifyNode(node: IrExpr): IrExpr {
  if (node.op === 'unary') {
    if (node.operator !== 'not') return node;
    const operand = node.operand as IrExpr;
    if (operand.op === 'unary' && operand.operator === 'not') {
      return operand.operand as IrExpr;
    }
    return node;
  }

  if (node.op !== 'binary') return node;

  const left = node.left as IrExpr;
  const right = node.right as IrExpr;

  switch (node.operator) {
    case '+':
      if (isNumber(right, 0)) return left;
      if (isNumber(left, 0)) return right;
      return node;
    case '-':
      return isNumber(right, 0) ? left : node;
    case '*':
      if (isNumber(right, 1)) return left;
      if (isNumber(left, 1)) return right;
      if (isNumber(right, 0) && !hasCall(left)) return { op: 'num', type: node.type, value: 0 };
      if (isNumber(left, 0) && !hasCall(right)) return { op: 'num', type: node.type, value: 0 };
      return node;
    case '/':
      return isNumber(right, 1) ? left : node;
    default:
      return node;
  }
}

export function simplifyAlgebra(module: IrModule): PassResult {
  let changes = 0;

  const expr = (node: IrExpr): IrExpr =>
    transformExpr(node, (inner) => {
      const simplified = simplifyNode(inner);
      if (simplified !== inner) changes += 1;
      return simplified;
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
  };

  return { module: next, changes };
}
