/**
 * PIPELINE do compilador Bubble — estágios nomeados, na ordem real.
 *
 *   1. layout      classifica o projeto (core/arms/legs/security) e valida
 *                  manifesto, estrutura e interface
 *   2. parse       lexer + parser de cada arquivo `.bubble`
 *   3. index       índice do projeto: quem exporta o quê
 *   4. semantic    análise semântica de cada módulo, já com `use` resolvido
 *   5. types       verificação de tipos
 *   6. lower       IR (só quando não há erro)
 *   7. optimize    passadas de otimização sobre a IR
 *   8. package     IR por módulo + manifesto + relatório do build
 *
 * Cada estágio registra seu tempo em `CompileResult.stages`, e a ordem aqui é
 * o único ponto de extensão do compilador.
 */

import { childNodes } from './ast';
import {
  countBySeverity,
  emptySpan,
  hasErrors,
  makeDiagnostic,
  sortDiagnostics,
  type Diagnostic,
} from './diagnostics';
import { lex } from './lexer';
import { parseTokens } from './parser';
import { analyzeModule } from './semantic';
import { typecheckModule } from './typecheck';
import { buildIr, type IrModule } from './ir';
import { buildProjectIndex } from './symbols';
import { classifyProject, resolveEntry, validateProjectLayout } from './project/layout';
import { optimizeProgram } from './optimize';
import { LANGUAGE_VERSION } from '../language/spec';
import type {
  CompileArtifact,
  CompileOptions,
  CompileResult,
  CompileStats,
  SourceFile,
  StageTrace,
} from './compiler';

const now = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

function countNodes(node: unknown): number {
  if (!node || typeof node !== 'object') return 0;
  const record = node as { kind?: string } & Record<string, unknown>;
  let total = 1;
  for (const child of childNodes(record as never)) total += countNodes(child);
  return total;
}

export function runPipeline(files: SourceFile[], options: CompileOptions = {}): CompileResult {
  const started = now();
  const stages: StageTrace[] = [];
  const diagnostics: Diagnostic[] = [];

  const stage = <T>(name: string, run: () => T): T => {
    const stageStart = now();
    const value = run();
    stages.push({ name, durationMs: Math.max(0, Math.round(now() - stageStart)) });
    return value;
  };

  const byPath = new Map(files.map((file) => [file.path, file] as const));
  const contents = new Map(files.map((file) => [file.path, file.content] as const));

  // ---------------------------------------------------------------- 1. layout
  const layout = stage('layout', () => {
    const classified = classifyProject(files);
    diagnostics.push(...validateProjectLayout(classified, contents));

    for (const file of files) {
      if (!file.path.endsWith('.json')) continue;
      try {
        JSON.parse(file.content);
      } catch (error) {
        diagnostics.push(
          makeDiagnostic(
            'BUB502',
            'error',
            emptySpan(),
            { file: file.path, reason: error instanceof Error ? error.message : 'JSON inválido' },
            file.path,
          ),
        );
      }
    }
    return classified;
  });

  const bubbleFiles = layout.code
    .map((info) => byPath.get(info.path))
    .filter((file): file is SourceFile => Boolean(file));

  if (bubbleFiles.length === 0) {
    diagnostics.push(makeDiagnostic('BUB501', 'error', emptySpan()));
  }

  // ---------------------------------------------------------------- 2. parse
  let tokens = 0;
  let astNodes = 0;
  const parsedFiles = stage('parse', () =>
    bubbleFiles.map((file) => {
      const lexed = lex(file.content, file.path);
      tokens += lexed.tokens.length;
      const parsed = parseTokens(lexed.tokens, file.path);
      diagnostics.push(...lexed.diagnostics, ...parsed.diagnostics);
      astNodes += countNodes(parsed.program);
      return { file, program: parsed.program };
    }),
  );

  // ---------------------------------------------------------------- 3. índice
  const index = stage('index', () => {
    const built = buildProjectIndex(
      parsedFiles.map(({ file, program }) => ({ file: file.path, program })),
    );
    diagnostics.push(...built.diagnostics);
    return built.index;
  });

  // ---------------------------------------------------------------- 4. semântica
  const models = stage('semantic', () =>
    parsedFiles.map(({ file, program }) => {
      const semantic = analyzeModule(program, file.path, index);
      diagnostics.push(...semantic.diagnostics);
      return semantic.model;
    }),
  );

  // ---------------------------------------------------------------- 5. tipos
  const typed = stage('types', () =>
    models.map((model) => {
      const result = typecheckModule(model);
      diagnostics.push(...result.diagnostics);
      return { model, expressionTypes: result.expressionTypes };
    }),
  );

  // ---------------------------------------------------------------- 6. IR
  const lowered = stage('lower', (): IrModule[] => {
    if (hasErrors(diagnostics)) return [];
    return typed.map(({ model, expressionTypes }) => buildIr(model, expressionTypes));
  });

  // ---------------------------------------------------------------- 7. otimização
  const optimized = stage('optimize', () => optimizeProgram(lowered));

  const sorted = sortDiagnostics(diagnostics);
  const ok = !hasErrors(sorted);
  const modules = ok ? optimized.modules : [];

  // ---------------------------------------------------------------- 8. pacote
  const artifacts = stage('package', (): CompileArtifact[] => {
    if (!ok) return [];

    const built: CompileArtifact[] = [];
    for (const module of modules) {
      const content = JSON.stringify(module, null, 2);
      built.push({
        path: `ir/${module.module}.bubbleir.json`,
        kind: 'ir',
        content,
        bytes: content.length,
      });
    }

    const manifest = {
      format: 'bubble-package',
      version: LANGUAGE_VERSION,
      language: { name: 'Bubble', version: LANGUAGE_VERSION },
      entry: options.entry ?? resolveEntry(layout, contents) ?? modules[0]?.module ?? 'main',
      modules: modules.map((module) => ({ name: module.module, file: module.file })),
      structure: {
        core: layout.code.map((file) => file.path),
        arms: layout.structures.map((file) => file.path),
        legs: layout.interfaces.map((file) => file.path),
        // Conteúdo opaco e reservado (inclui security/identity.mjur).
        security: layout.security.map((file) => file.path),
        assets: layout.assets.map((file) => file.path),
      },
      executor: { required: true, minVersion: LANGUAGE_VERSION },
      permissions: [],
    };
    const manifestContent = JSON.stringify(manifest, null, 2);
    built.push({
      path: 'package/manifest.json',
      kind: 'manifest',
      content: manifestContent,
      bytes: manifestContent.length,
    });

    return built;
  });

  const stats: CompileStats = {
    files: bubbleFiles.length,
    modules: modules.length,
    tokens,
    astNodes,
    functions: modules.reduce((total, module) => total + module.functions.length, 0),
    structs: modules.reduce((total, module) => total + module.structs.length, 0),
    globals: modules.reduce((total, module) => total + module.globals.length, 0),
    events: modules.reduce((total, module) => total + module.events.length, 0),
    constantFolds: optimized.stats.constantFolds,
    simplifications: optimized.stats.simplifications,
    deadFunctions: optimized.stats.deadFunctions,
    deadGlobals: optimized.stats.deadGlobals,
    durationMs: Math.max(0, Math.round(now() - started)),
  };

  if (ok) {
    const report = JSON.stringify(
      { ok, stats, counts: countBySeverity(sorted), stages, optimization: optimized.stats },
      null,
      2,
    );
    artifacts.push({
      path: 'build-report.json',
      kind: 'report',
      content: report,
      bytes: report.length,
    });
  }

  return {
    ok,
    diagnostics: sorted,
    counts: countBySeverity(sorted),
    artifacts,
    modules,
    stats,
    stages,
  };
}
