/**
 * Biblioteca padrão em tempo de execução.
 *
 * Cada função aqui corresponde EXATAMENTE a uma assinatura declarada em
 * `src/bubble/language/spec.ts` (BUILTIN_FUNCTIONS). O compilador já validou
 * quantidade e tipos dos argumentos antes de qualquer chamada chegar aqui.
 *
 * Nenhuma função nova é criada neste módulo: se não está na especificação da
 * linguagem, não existe em tempo de execução.
 */

import { isVec3, makeVec3, toNumber, toText, typeOfValue, type BubbleValue } from './values';

export interface NativeContext {
  print(text: string): void;
}

export type NativeFunction = (args: BubbleValue[], context: NativeContext) => BubbleValue;

function requireNumber(value: BubbleValue, name: string): number {
  if (typeof value !== 'number') {
    throw new Error(`${name}: esperado num, recebido ${typeOfValue(value)}`);
  }
  return value;
}

export const NATIVE_FUNCTIONS: Record<string, NativeFunction> = {
  print: (args, context) => {
    context.print(toText(args[0] ?? ''));
    return null;
  },
  sqrt: (args) => Math.sqrt(requireNumber(args[0], 'sqrt')),
  abs: (args) => Math.abs(requireNumber(args[0], 'abs')),
  floor: (args) => Math.floor(requireNumber(args[0], 'floor')),
  min: (args) => Math.min(requireNumber(args[0], 'min'), requireNumber(args[1], 'min')),
  max: (args) => Math.max(requireNumber(args[0], 'max'), requireNumber(args[1], 'max')),
  clamp: (args) => {
    const value = requireNumber(args[0], 'clamp');
    const low = requireNumber(args[1], 'clamp');
    const high = requireNumber(args[2], 'clamp');
    return Math.min(Math.max(value, low), high);
  },
  len: (args) => {
    const value = args[0];
    if (typeof value === 'string') return value.length;
    if (Array.isArray(value)) return value.length;
    return 0;
  },
  vec3: (args) =>
    makeVec3(
      requireNumber(args[0], 'vec3'),
      requireNumber(args[1], 'vec3'),
      requireNumber(args[2], 'vec3'),
    ),
};

/** `vec3` é struct nativa: o acesso a membro também é resolvido aqui. */
export function readVec3Field(value: BubbleValue, field: string): BubbleValue {
  if (!isVec3(value)) throw new Error(`acesso a "${field}" em valor ${typeOfValue(value)}`);
  switch (field) {
    case 'x':
      return value.x;
    case 'y':
      return value.y;
    case 'z':
      return value.z;
    default:
      throw new Error(`vec3 não tem o campo "${field}"`);
  }
}

export function writeVec3Field(value: BubbleValue, field: string, next: BubbleValue): void {
  if (!isVec3(value)) throw new Error(`atribuição a "${field}" em valor ${typeOfValue(value)}`);
  const number = toNumber(next);
  if (field === 'x') value.x = number;
  else if (field === 'y') value.y = number;
  else if (field === 'z') value.z = number;
  else throw new Error(`vec3 não tem o campo "${field}"`);
}
