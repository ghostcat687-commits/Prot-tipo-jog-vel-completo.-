/**
 * Valores em tempo de execução da linguagem Bubble.
 *
 * O modelo é o mesmo do sistema de tipos do compilador (`compiler/types.ts`):
 *  - `num`   → number
 *  - `text`  → string
 *  - `bool`  → boolean
 *  - `list<T>` → Array (referência compartilhada, como em qualquer linguagem
 *    com listas mutáveis)
 *  - `vec3`  → objeto com x, y, z numéricos (struct nativa)
 *
 * Não existe valor `null` produzido por código Bubble: `null` só aparece em
 * globais sem inicializador e serve para o host detectar "sem valor".
 */

export interface Vec3Value {
  x: number;
  y: number;
  z: number;
}

export type BubbleValue = number | string | boolean | BubbleValue[] | Vec3Value | null;

export function isVec3(value: BubbleValue): value is Vec3Value {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Vec3Value).x === 'number' &&
    typeof (value as Vec3Value).y === 'number' &&
    typeof (value as Vec3Value).z === 'number'
  );
}

export function makeVec3(x: number, y: number, z: number): Vec3Value {
  return { x, y, z };
}

/** Nome do tipo em tempo de execução (usado em mensagens de erro). */
export function typeOfValue(value: BubbleValue): string {
  if (value === null) return 'nulo';
  if (Array.isArray(value)) return 'list';
  if (isVec3(value)) return 'vec3';
  return typeof value;
}

export function toNumber(value: BubbleValue): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string') return Number(value);
  return 0;
}

export function toBool(value: BubbleValue): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== null;
}

/** Formata um valor para `print`/texto do HUD. */
export function toText(value: BubbleValue): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return value > 0 ? '∞' : value < 0 ? '-∞' : 'NaN';
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 1000) / 1000);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (Array.isArray(value)) return `[${value.map(toText).join(', ')}]`;
  if (isVec3(value)) return `vec3(${toText(value.x)}, ${toText(value.y)}, ${toText(value.z)})`;
  return '';
}

/** Valor inicial de um tipo declarado sem inicializador. */
export function defaultValueFor(type: string | undefined): BubbleValue {
  switch (type) {
    case 'num':
      return 0;
    case 'text':
      return '';
    case 'bool':
      return false;
    case 'vec3':
      return makeVec3(0, 0, 0);
    default:
      return type && type.startsWith('list') ? [] : null;
  }
}
