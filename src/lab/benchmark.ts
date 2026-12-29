/**
 * Armazenamento e comparação de benchmarks do Performance Lab.
 *
 * Regras:
 *  - só guarda resultados MEDIDOS (`BenchmarkResult` do runtime);
 *  - cada execução guarda o hash do projeto, para deixar claro quando os dois
 *    lados da comparação vêm de versões diferentes;
 *  - a comparação mostra diferença absoluta e percentual; quando o valor
 *    anterior é zero, o percentual é omitido em vez de inventado.
 */

import type { BenchmarkResult } from '../game/runtime';

export type RunLabel = 'before' | 'after';

export interface StoredRun {
  id: string;
  label: RunLabel;
  projectHash: string;
  projectName: string;
  result: BenchmarkResult;
  timestamp: number;
}

export const RUNS_STORAGE_KEY = 'bubble.lab.runs.v1';
const MAX_RUNS = 12;

export function loadRuns(): StoredRun[] {
  try {
    const raw = window.localStorage.getItem(RUNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredRun[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((run) => run && typeof run.id === 'string' && run.result);
  } catch {
    return [];
  }
}

export function saveRun(run: StoredRun): StoredRun[] {
  const runs = [run, ...loadRuns().filter((entry) => entry.id !== run.id)].slice(0, MAX_RUNS);
  try {
    window.localStorage.setItem(RUNS_STORAGE_KEY, JSON.stringify(runs));
  } catch {
    /* armazenamento indisponível: a comparação continua só na memória */
  }
  return runs;
}

export function clearRuns(): void {
  try {
    window.localStorage.removeItem(RUNS_STORAGE_KEY);
  } catch {
    /* nada a limpar */
  }
}

export function latestPair(runs: StoredRun[]): { before: StoredRun | null; after: StoredRun | null } {
  return {
    before: runs.find((run) => run.label === 'before') ?? null,
    after: runs.find((run) => run.label === 'after') ?? null,
  };
}

export interface ComparisonRow {
  metric: keyof BenchmarkResult | 'fpsAvg';
  before: number;
  after: number;
  diff: number;
  percent: number | null;
  /** `true` quando menor é melhor (tempo, draw calls...). */
  lowerIsBetter: boolean;
}

const ROWS: { metric: keyof BenchmarkResult; lowerIsBetter: boolean }[] = [
  { metric: 'frameTimeAvg', lowerIsBetter: true },
  { metric: 'cpuAvg', lowerIsBetter: true },
  { metric: 'fpsAvg', lowerIsBetter: false },
  { metric: 'fpsMin', lowerIsBetter: false },
  { metric: 'drawCalls', lowerIsBetter: true },
  { metric: 'triangles', lowerIsBetter: true },
  { metric: 'objects', lowerIsBetter: true },
  { metric: 'instructions', lowerIsBetter: true },
];

export function compareRuns(before: BenchmarkResult, after: BenchmarkResult): ComparisonRow[] {
  return ROWS.map(({ metric, lowerIsBetter }) => {
    const previous = Number(before[metric] ?? 0);
    const current = Number(after[metric] ?? 0);
    const diff = Math.round((current - previous) * 1000) / 1000;
    const percent = previous === 0 ? null : Math.round((diff / previous) * 1000) / 10;
    return { metric, before: previous, after: current, diff, percent, lowerIsBetter };
  });
}
