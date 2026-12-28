import { describe, expect, it } from 'vitest';
import { compileProject, type SourceFile } from './compiler';

const file = (content: string, path: string): SourceFile => ({ path, content });

const MAIN = (body: string): SourceFile =>
  file(`module main\n\nuse core.math\n\non start {\n${body}\n}\n`, 'main.bubble');

const MATH = `module core.math

const DOBRO: num = 2

struct Ponto {
  x: num
  y: num
}

fn soma(a: num, b: num) -> num {
  return a + b
}

let contador: num = 0
`;

const codes = (result: ReturnType<typeof compileProject>): string[] =>
  result.diagnostics.map((diagnostic) => diagnostic.code);

const errors = (result: ReturnType<typeof compileProject>): string[] =>
  result.diagnostics
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => diagnostic.code);

describe('resolução entre módulos', () => {
  it('chama uma função pública de um módulo importado', () => {
    const result = compileProject([MAIN('  let r: num = soma(1, 2)\n  print("ok")'), file(MATH, 'core/math.bubble')]);
    expect(errors(result)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('lê uma constante pública de um módulo importado', () => {
    const result = compileProject([MAIN('  let r: num = DOBRO\n  print("ok")'), file(MATH, 'core/math.bubble')]);
    expect(errors(result)).toEqual([]);
  });

  it('usa uma struct pública importada como tipo de parâmetro', () => {
    const result = compileProject([
      file(
        'module main\n\nuse core.math\n\nfn dobro_x(p: Ponto) -> num {\n  return p.x * 2\n}\n\non start {\n  print("ok")\n}\n',
        'main.bubble',
      ),
      file(MATH, 'core/math.bubble'),
    ]);
    expect(errors(result)).toEqual([]);
  });

  it('registra a ligação na IR', () => {
    const result = compileProject([MAIN('  let r: num = soma(1, 2)\n  print("ok")'), file(MATH, 'core/math.bubble')]);
    const main = result.modules.find((module) => module.module === 'main');
    expect(main?.imports).toMatchObject({ soma: 'core.math' });
  });

  it('mantém a função importada viva na eliminação de código morto', () => {
    const result = compileProject([MAIN('  let r: num = soma(1, 2)\n  print("ok")'), file(MATH, 'core/math.bubble')]);
    const math = result.modules.find((module) => module.module === 'core.math');
    expect(math?.functions.map((fn) => fn.name)).toContain('soma');
  });

  it('recusa `let` de topo de outro módulo (privado)', () => {
    const result = compileProject([MAIN('  let r: num = contador\n  print("ok")'), file(MATH, 'core/math.bubble')]);
    const diagnostic = result.diagnostics.find((item) => item.code === 'BUB312');
    expect(diagnostic?.params).toMatchObject({ name: 'contador', module: 'core.math' });
  });

  it('recusa nome exportado por mais de um módulo usado', () => {
    const result = compileProject([
      file(
        'module main\n\nuse a.um\nuse a.dois\n\non start {\n  let r: num = valor()\n  print("ok")\n}\n',
        'main.bubble',
      ),
      file('module a.um\n\nfn valor() -> num {\n  return 1\n}\n', 'a/um.bubble'),
      file('module a.dois\n\nfn valor() -> num {\n  return 2\n}\n', 'a/dois.bubble'),
    ]);
    const diagnostic = result.diagnostics.find((item) => item.code === 'BUB314');
    expect(diagnostic?.params).toMatchObject({ name: 'valor' });
  });

  it('recusa módulo declarado por dois arquivos', () => {
    const result = compileProject([
      file('module main\non start {\n  print("x")\n}\n', 'main.bubble'),
      file('module core.math\n\nfn a() -> num {\n  return 1\n}\n', 'core/math.bubble'),
      file('module core.math\n\nfn b() -> num {\n  return 2\n}\n', 'core/outro.bubble'),
    ]);
    expect(codes(result)).toContain('BUB315');
  });

  it('mantém BUB309 para módulo inexistente', () => {
    const result = compileProject([file('module main\n\nuse nao.existe\n', 'main.bubble')]);
    expect(codes(result)).toContain('BUB309');
  });
});
