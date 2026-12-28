import { describe, expect, it } from 'vitest';
import { compileProject, type CompileResult, type SourceFile } from './compiler';
import { classifyFile, classifyProject, RESERVED_IDENTITY_PATH } from './project/layout';
import { SAMPLE_PROJECT } from '../../studio/project';

const file = (content: string, path: string): SourceFile => ({ path, content });

const MAIN = file('module main\n\non start {\n  print("ok")\n}\n', 'main.bubble');

const codes = (result: CompileResult): string[] =>
  result.diagnostics.map((diagnostic) => diagnostic.code);

const manifestOf = (result: CompileResult): Record<string, unknown> => {
  const artifact = result.artifacts.find((item) => item.path === 'package/manifest.json');
  return JSON.parse(artifact?.content ?? '{}') as Record<string, unknown>;
};

describe('organização core/arms/legs/security', () => {
  it('classifica cada pasta pelo seu papel', () => {
    expect(classifyFile('core/main.bubble')).toMatchObject({ area: 'core', kind: 'code' });
    expect(classifyFile('arms/structure.json')).toMatchObject({ area: 'arms', kind: 'structure' });
    expect(classifyFile('legs/engine.html')).toMatchObject({ area: 'legs', kind: 'interface' });
    expect(classifyFile('modules/lib.json')).toMatchObject({ area: 'modules', reserved: true });
    expect(classifyFile('assets/hero.png')).toMatchObject({ area: 'assets', kind: 'asset' });
    expect(classifyFile('manifest.json')).toMatchObject({ area: 'root', kind: 'manifest' });
  });

  it('reserva security/identity.mjur como conteúdo opaco', () => {
    const info = classifyFile(RESERVED_IDENTITY_PATH);
    expect(info).toMatchObject({ area: 'security', kind: 'identity', reserved: true });
  });

  it('agrupa os arquivos do projeto', () => {
    const layout = classifyProject([
      { path: 'manifest.json' },
      { path: 'core/main.bubble' },
      { path: 'arms/structure.json' },
      { path: 'legs/engine.html' },
      { path: RESERVED_IDENTITY_PATH },
    ]);
    expect(layout.code.map((item) => item.path)).toEqual(['core/main.bubble']);
    expect(layout.structures.map((item) => item.path)).toEqual(['arms/structure.json']);
    expect(layout.interfaces.map((item) => item.path)).toEqual(['legs/engine.html']);
    expect(layout.security.map((item) => item.path)).toEqual([RESERVED_IDENTITY_PATH]);
    expect(layout.manifest?.path).toBe('manifest.json');
  });

  it('o manifesto do pacote reflete a classificação', () => {
    const result = compileProject([
      MAIN,
      file('{ "format": "bubble-arms" }', 'arms/structure.json'),
      file('<!doctype html>\n<html></html>', 'legs/engine.html'),
      file('', RESERVED_IDENTITY_PATH),
    ]);
    expect(result.ok).toBe(true);
    expect(manifestOf(result).structure).toMatchObject({
      core: ['main.bubble'],
      arms: ['arms/structure.json'],
      legs: ['legs/engine.html'],
      security: [RESERVED_IDENTITY_PATH],
      assets: [],
    });
  });
});

describe('projeto de exemplo do Studio', () => {
  it('compila sem nenhum diagnóstico', () => {
    const result = compileProject(SAMPLE_PROJECT.files.map((file) => ({ ...file })));
    expect(result.diagnostics).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('liga as chamadas entre módulos do exemplo', () => {
    const result = compileProject(SAMPLE_PROJECT.files.map((file) => ({ ...file })));
    const main = result.modules.find((module) => module.module === 'main');
    expect(main?.imports).toMatchObject({
      orcamento_ms: 'core.game.performance.frame_budget',
      dentro_do_orcamento: 'core.game.performance.frame_budget',
      campo_visual_valido: 'core.game.rendering.pipeline',
    });
  });
});

describe('security/identity.mjur — apenas reservado', () => {
  it('não gera diagnóstico nem entra nos assets', () => {
    const result = compileProject([MAIN, file('', RESERVED_IDENTITY_PATH)]);
    expect(result.diagnostics).toEqual([]);
    const structure = manifestOf(result).structure as Record<string, string[]>;
    expect(structure.security).toEqual([RESERVED_IDENTITY_PATH]);
    expect(structure.assets).toEqual([]);
  });

  it('não valida o conteúdo do arquivo', () => {
    const result = compileProject([
      MAIN,
      file('isto não é um formato definido {{{', RESERVED_IDENTITY_PATH),
    ]);
    expect(result.diagnostics).toEqual([]);
    expect(result.ok).toBe(true);
  });
});

describe('validação de arms, legs e manifesto', () => {
  it('recusa estrutura sem "format"', () => {
    const result = compileProject([MAIN, file('{}', 'arms/structure.json')]);
    expect(codes(result)).toContain('BUB503');
  });

  it('recusa interface sem <html>', () => {
    const result = compileProject([MAIN, file('<div id="hud"></div>', 'legs/engine.html')]);
    expect(codes(result)).toContain('BUB504');
  });

  it('recusa manifesto com entrada inexistente', () => {
    const result = compileProject([
      MAIN,
      file(
        '{ "format": "bubble-manifest", "name": "X", "entry": "core/nao_existe.bubble" }',
        'manifest.json',
      ),
    ]);
    expect(codes(result)).toContain('BUB505');
  });

  it('usa o entry do manifesto como entrada do pacote', () => {
    const result = compileProject([
      MAIN,
      file(
        '{ "format": "bubble-manifest", "name": "X", "entry": "main.bubble" }',
        'manifest.json',
      ),
    ]);
    expect(result.ok).toBe(true);
    expect(manifestOf(result).entry).toBe('main');
  });
});
