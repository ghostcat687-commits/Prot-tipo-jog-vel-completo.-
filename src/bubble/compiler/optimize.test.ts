import { describe, expect, it } from 'vitest';
import { compileProject } from './compiler';
import type { IrExpr, IrModule } from './ir';
import { foldConstants } from './optimize/constant-fold';
import { simplifyAlgebra } from './optimize/algebraic';
import { eliminateDeadCode } from './optimize/dead-code';

const num = (value: number): IrExpr => ({ op: 'num', type: 'num', value });
const ref = (name: string, type = 'num'): IrExpr => ({ op: 'var', type, name });
const call = (name: string): IrExpr => ({ op: 'call', type: 'num', name, args: [] });

const moduleWith = (overrides: Partial<IrModule>): IrModule => ({
  format: 'bubble-ir',
  version: '0.1',
  module: 'main',
  file: 'main.bubble',
  uses: [],
  imports: {},
  structs: [],
  globals: [],
  functions: [],
  events: [],
  stats: { constantFolds: 0 },
  ...overrides,
});

const globalWith = (value: IrExpr): IrModule['globals'] => [
  { name: 'A', type: 'num', mutable: false, value },
];

describe('passada de dobramento de constantes', () => {
  it('dobra uma soma de literais', () => {
    const result = foldConstants(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '+', left: num(2), right: num(3) }),
      }),
    );
    expect(result.changes).toBe(1);
    expect(result.module.globals[0].value).toMatchObject({ op: 'num', value: 5 });
    expect(result.module.stats.constantFolds).toBe(1);
  });

  it('dobra da direita para a esquerda (3 * 4 antes de 2 + 12)', () => {
    const result = foldConstants(
      moduleWith({
        globals: globalWith({
          op: 'binary',
          type: 'num',
          operator: '+',
          left: num(2),
          right: { op: 'binary', type: 'num', operator: '*', left: num(3), right: num(4) },
        }),
      }),
    );
    expect(result.changes).toBe(2);
    expect(result.module.globals[0].value).toMatchObject({ op: 'num', value: 14 });
  });

  it('não dobra quando há variável', () => {
    const result = foldConstants(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '+', left: ref('x'), right: num(3) }),
      }),
    );
    expect(result.changes).toBe(0);
  });

  it('dobra texto e booleano', () => {
    const text = foldConstants(
      moduleWith({
        globals: [
          {
            name: 'T',
            type: 'text',
            mutable: false,
            value: { op: 'binary', type: 'text', operator: '+', left: { op: 'text', type: 'text', value: 'a' }, right: { op: 'text', type: 'text', value: 'b' } },
          },
        ],
      }),
    );
    expect(text.module.globals[0].value).toMatchObject({ op: 'text', value: 'ab' });

    const bool = foldConstants(
      moduleWith({
        globals: globalWith({
          op: 'unary',
          type: 'bool',
          operator: 'not',
          operand: { op: 'bool', type: 'bool', value: true },
        }),
      }),
    );
    expect(bool.module.globals[0].value).toMatchObject({ op: 'bool', value: false });
  });
});

describe('passada de simplificação algébrica', () => {
  it('remove soma com zero dos dois lados', () => {
    const right = simplifyAlgebra(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '+', left: ref('x'), right: num(0) }),
      }),
    );
    expect(right.changes).toBe(1);
    expect(right.module.globals[0].value).toEqual(ref('x'));

    const left = simplifyAlgebra(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '+', left: num(0), right: ref('x') }),
      }),
    );
    expect(left.module.globals[0].value).toEqual(ref('x'));
  });

  it('remove multiplicação por um e divisão por um', () => {
    const result = simplifyAlgebra(
      moduleWith({
        globals: globalWith({
          op: 'binary',
          type: 'num',
          operator: '*',
          left: ref('x'),
          right: num(1),
        }),
      }),
    );
    expect(result.module.globals[0].value).toEqual(ref('x'));
  });

  it('multiplicação por zero vira zero só sem chamada', () => {
    const safe = simplifyAlgebra(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '*', left: ref('x'), right: num(0) }),
      }),
    );
    expect(safe.module.globals[0].value).toMatchObject({ op: 'num', value: 0 });

    const unsafe = simplifyAlgebra(
      moduleWith({
        globals: globalWith({ op: 'binary', type: 'num', operator: '*', left: call('f'), right: num(0) }),
      }),
    );
    expect(unsafe.changes).toBe(0);
    expect(unsafe.module.globals[0].value).toMatchObject({ op: 'binary' });
  });

  it('colapsa negação dupla', () => {
    const result = simplifyAlgebra(
      moduleWith({
        globals: globalWith({
          op: 'unary',
          type: 'bool',
          operator: 'not',
          operand: {
            op: 'unary',
            type: 'bool',
            operator: 'not',
            operand: ref('flag', 'bool'),
          },
        }),
      }),
    );
    expect(result.changes).toBe(1);
    expect(result.module.globals[0].value).toEqual(ref('flag', 'bool'));
  });
});

describe('passada de eliminação de código morto', () => {
  it('remove função e global não referenciados', () => {
    const result = eliminateDeadCode([
      moduleWith({
        globals: [
          { name: 'VIVA', type: 'num', mutable: false, value: num(1) },
          { name: 'MORTA', type: 'num', mutable: false, value: num(2) },
        ],
        functions: [
          { name: 'chamada', params: [], returns: 'num', body: [{ op: 'return', value: ref('VIVA') }] },
          { name: 'sobrando', params: [], returns: 'num', body: [{ op: 'return', value: num(9) }] },
        ],
        events: [
          { event: 'start', body: [{ op: 'expr', value: call('chamada') }] },
        ],
      }),
    ]);
    expect(result.deadFunctions).toBe(1);
    expect(result.deadGlobals).toBe(1);
    expect(result.modules[0].functions.map((fn) => fn.name)).toEqual(['chamada']);
    expect(result.modules[0].globals.map((global) => global.name)).toEqual(['VIVA']);
  });

  it('considera o programa inteiro: chamada em outro módulo mantém a função', () => {
    const math = moduleWith({
      module: 'core.math',
      file: 'core/math.bubble',
      functions: [
        { name: 'usada', params: [], returns: 'num', body: [{ op: 'return', value: num(1) }] },
        { name: 'orfa', params: [], returns: 'num', body: [{ op: 'return', value: num(2) }] },
      ],
    });
    const main = moduleWith({
      uses: ['core.math'],
      imports: { usada: 'core.math' },
      events: [{ event: 'start', body: [{ op: 'expr', value: call('usada') }] }],
    });
    const result = eliminateDeadCode([math, main]);
    expect(result.deadFunctions).toBe(1);
    expect(result.modules[0].functions.map((fn) => fn.name)).toEqual(['usada']);
  });
});

describe('estatísticas de otimização no build', () => {
  it('mostra dobras, simplificações e código morto reais', () => {
    const result = compileProject([
      {
        path: 'main.bubble',
        content:
          'module main\n\non start {\n  let a: num = 2 + 3 * 4\n  let b: num = a + 0\n  print("ok")\n}\n\nfn nao_usada() -> num {\n  return 1\n}\n',
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.stats.constantFolds).toBe(2);
    expect(result.stats.simplifications).toBe(1);
    expect(result.stats.deadFunctions).toBe(1);
  });

  it('o relatório do build carrega o resumo da otimização', () => {
    const result = compileProject([
      { path: 'main.bubble', content: 'module main\n\non start {\n  let a: num = 1 + 1\n  print("ok")\n}\n' },
    ]);
    const report = result.artifacts.find((artifact) => artifact.path === 'build-report.json');
    expect(report).toBeDefined();
    expect(JSON.parse(report?.content ?? '{}')).toMatchObject({
      optimization: { constantFolds: 1 },
    });
  });
});
