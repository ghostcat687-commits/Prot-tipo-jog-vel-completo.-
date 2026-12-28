/**
 * Utilidades de percurso da IR, compartilhadas pelas passadas de otimização.
 *
 * A IR é composta de objetos simples: expressões têm `op` + `type`; instruções
 * têm `op` e nenhum `type`. Estas funções existem para que as passadas não
 * precisem repetir a mesma travessia (e para não usar `any`).
 */

import type { IrExpr, IrStmt } from '../ir';

export function isExpr(value: unknown): value is IrExpr {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { op?: unknown }).op === 'string' &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

export function isStatement(value: unknown): value is IrStmt {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { op?: unknown }).op === 'string' &&
    typeof (value as { type?: unknown }).type !== 'string'
  );
}

export function isLiteral(expr: IrExpr): boolean {
  return expr.op === 'num' || expr.op === 'text' || expr.op === 'bool';
}

/** Campos de uma expressão que contêm outras expressões. */
const EXPR_SINGLE_KEYS = ['operand', 'left', 'right', 'object', 'index'];
const EXPR_LIST_KEYS = ['args', 'elements'];

export function exprChildren(node: IrExpr): { key: string; value: IrExpr | IrExpr[] }[] {
  const children: { key: string; value: IrExpr | IrExpr[] }[] = [];
  for (const key of EXPR_SINGLE_KEYS) {
    const value = node[key];
    if (isExpr(value)) children.push({ key, value });
  }
  for (const key of EXPR_LIST_KEYS) {
    const value = node[key];
    if (Array.isArray(value)) children.push({ key, value: value.filter(isExpr) });
  }
  return children;
}

/** Aplica `visit` de baixo para cima (filhos antes do nó). */
export function transformExpr(node: IrExpr, visit: (node: IrExpr) => IrExpr): IrExpr {
  const children = exprChildren(node);
  if (children.length === 0) return visit(node);
  const next: IrExpr = { ...node };
  for (const child of children) {
    next[child.key] = Array.isArray(child.value)
      ? child.value.map((item) => transformExpr(item, visit))
      : transformExpr(child.value, visit);
  }
  return visit(next);
}

export function hasCall(node: IrExpr): boolean {
  if (node.op === 'call') return true;
  return exprChildren(node).some((child) =>
    Array.isArray(child.value)
      ? child.value.some((item) => hasCall(item))
      : hasCall(child.value),
  );
}

/** Campos de instrução que contêm expressões. */
const STMT_EXPR_KEYS = ['value', 'condition', 'target', 'iterable'];
/** Campos de instrução que contêm blocos (listas de instruções). */
const STMT_BLOCK_KEYS = ['then', 'else', 'body'];

/**
 * Reescreve as expressões de uma instrução e desce nos blocos internos.
 * Devolve o próprio nó quando nada mudou.
 */
export function transformStatement(node: IrStmt, exprFn: (expr: IrExpr) => IrExpr): IrStmt {
  let changed = false;
  const next: IrStmt = { ...node };

  for (const key of STMT_EXPR_KEYS) {
    const value = next[key];
    if (!isExpr(value)) continue;
    const mapped = exprFn(value);
    if (mapped !== value) {
      next[key] = mapped;
      changed = true;
    }
  }

  for (const key of STMT_BLOCK_KEYS) {
    const value = next[key];
    if (!Array.isArray(value)) continue;
    const mapped = value.map((item) => (isStatement(item) ? transformStatement(item, exprFn) : item));
    if (mapped.some((item, index) => item !== value[index])) {
      next[key] = mapped;
      changed = true;
    }
  }

  return changed ? next : node;
}
