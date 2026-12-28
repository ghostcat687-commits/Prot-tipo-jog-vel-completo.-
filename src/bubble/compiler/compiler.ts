/**
 * COMPILADOR BUBBLE — API pública.
 *
 * O pipeline em si vive em `pipeline.ts` (estágios nomeados, cada um com seu
 * tempo e seu resultado). Este arquivo expõe os tipos do build e o ponto de
 * entrada `compileProject`, que é o que a interface consome.
 *
 * Pipeline real (nada é simulado):
 *   layout → lexer → parser → índice do projeto → semântica → tipos → IR →
 *   otimização → pacote/manifesto.
 *
 * Regras aplicadas:
 *  - sem código válido não existe IR (o build falha com erro);
 *  - todo diagnóstico traz arquivo, linha e coluna;
 *  - o projeto é validado (manifesto, `arms/`, `legs/`) antes do pacote;
 *  - o resultado é determinístico para o mesmo conjunto de arquivos.
 */

import type { IrModule } from './ir';
import { runPipeline } from './pipeline';
import type { Diagnostic } from './diagnostics';

export interface SourceFile {
  path: string;
  content: string;
}

export interface CompileStats {
  files: number;
  modules: number;
  tokens: number;
  astNodes: number;
  functions: number;
  structs: number;
  globals: number;
  events: number;
  /** Dobras de constante feitas pela passada de otimização. */
  constantFolds: number;
  /** Simplificações algébricas (x + 0 → x, etc.). */
  simplifications: number;
  /** Funções removidas por não serem chamadas em nenhum módulo. */
  deadFunctions: number;
  /** Globais removidos por não serem referenciados em nenhum módulo. */
  deadGlobals: number;
  durationMs: number;
}

export interface CompileArtifact {
  path: string;
  kind: 'ir' | 'manifest' | 'report';
  content: string;
  bytes: number;
}

/** Tempo de um estágio do pipeline, na ordem em que rodou. */
export interface StageTrace {
  name: string;
  durationMs: number;
}

export interface CompileResult {
  ok: boolean;
  diagnostics: Diagnostic[];
  counts: Record<'error' | 'warning' | 'info', number>;
  artifacts: CompileArtifact[];
  modules: IrModule[];
  stats: CompileStats;
  /** Resultado por estágio — útil para medir e para depurar o pipeline. */
  stages: StageTrace[];
}

export interface CompileOptions {
  /** Módulo de entrada; padrão: `entry` do manifesto ou o primeiro módulo. */
  entry?: string;
}

export function compileProject(
  files: SourceFile[],
  options: CompileOptions = {},
): CompileResult {
  return runPipeline(files, options);
}
