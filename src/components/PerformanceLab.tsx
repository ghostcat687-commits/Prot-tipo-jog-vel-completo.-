/**
 * BUBBLE PERFORMANCE LAB — análise e medição do projeto atual.
 *
 * Honestidade dos números:
 *  - a análise é estática (linhas úteis, laços aninhados, alocações...);
 *  - o benchmark mede tempo de quadro em laço fechado com passo fixo, draw
 *    calls e triângulos vêm do renderizador, e o FPS exibido é derivado desse
 *    tempo (não é FPS de tela);
 *  - nenhum ganho é estimado: a comparação mostra apenas diferenças medidas.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Project } from '../studio/project';
import { analyzeProject, type AnalysisResult } from '../lab/analyze';
import {
  clearRuns,
  compareRuns,
  latestPair,
  loadRuns,
  saveRun,
  type StoredRun,
} from '../lab/benchmark';
import { GameRuntime, projectHash, type BenchmarkResult } from '../game/runtime';
import { TEMPLATES, findTemplate } from '../games/templates';
import { useI18n, type MessageKey } from '../i18n';
import { GaugeIcon, PlayIcon, TrashIcon } from './Icons';

export interface PerformanceLabProps {
  project: Project;
}

const FRAMES = 180;

export function PerformanceLab({ project }: PerformanceLabProps): JSX.Element {
  const { t } = useI18n();
  const [sourceId, setSourceId] = useState('current');
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);
  const [runs, setRuns] = useState<StoredRun[]>(() => loadRuns());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [canvasNonce, setCanvasNonce] = useState(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const files = useMemo(() => {
    if (sourceId === 'current') return project.files;
    const template = findTemplate(sourceId);
    return template ? template.files : project.files;
  }, [project.files, sourceId]);

  const sourceName = useMemo(() => {
    if (sourceId === 'current') return project.name;
    const template = findTemplate(sourceId);
    return template ? t(template.nameKey) : project.name;
  }, [project.name, sourceId, t]);

  const analysis: AnalysisResult = useMemo(() => analyzeProject(files), [files]);
  const hash = useMemo(() => projectHash(files), [files]);
  const pair = latestPair(runs);
  const comparison = useMemo(
    () => (pair.before && pair.after ? compareRuns(pair.before.result, pair.after.result) : []),
    [pair.before, pair.after],
  );

  useEffect(() => {
    setBenchmark(null);
    setMessage(null);
  }, [sourceId]);

  const runBenchmark = async (): Promise<void> => {
    const canvas = canvasRef.current;
    if (!canvas || busy) return;
    setBusy(true);
    setMessage(null);
    const runtime = new GameRuntime(canvas, 'webgl');
    try {
      const loaded = await runtime.load(files);
      if (!loaded.ok) {
        setMessage(t('lab.benchmarkFailed', { message: loaded.error ?? '' }));
      } else {
        const result = await runtime.benchmark({ frames: FRAMES, dt: 1 / 60 });
        setBenchmark(result);
      }
    } catch (error) {
      setMessage(t('lab.benchmarkFailed', { message: error instanceof Error ? error.message : String(error) }));
    } finally {
      runtime.dispose();
      setBusy(false);
      setCanvasNonce((current) => current + 1);
    }
  };

  const store = (label: 'before' | 'after'): void => {
    if (!benchmark) return;
    const next = saveRun({
      id: `${Date.now()}`,
      label,
      projectHash: hash,
      projectName: sourceName,
      result: benchmark,
      timestamp: Date.now(),
    });
    setRuns(next);
    setMessage(t('lab.saved'));
  };

  return (
    <div className="lab-view">
      <header className="lab-header">
        <div>
          <h2>
            <GaugeIcon size={16} /> {t('lab.title')}
          </h2>
          <p>{t('lab.subtitle')}</p>
        </div>
        <label className="lab-source">
          <span>{t('lab.project')}</span>
          <select value={sourceId} onChange={(event) => setSourceId(event.target.value)}>
            <option value="current">{project.name}</option>
            {TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>
                {t(template.nameKey)}
              </option>
            ))}
          </select>
        </label>
      </header>

      <div className="lab-grid">
        <section className="panel lab-panel">
          <header className="panel-header">
            <h3>{t('lab.analyze')}</h3>
          </header>
          <div className="lab-body">
            <div className="stats-grid">
              <div>
                <span className="stat-label">{t('lab.codeLines')}</span>
                <span className="stat-value">{analysis.metrics.codeLines}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.totalLines')}</span>
                <span className="stat-value">{analysis.metrics.totalLines}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.functions')}</span>
                <span className="stat-value">{analysis.metrics.functions}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.loops')}</span>
                <span className="stat-value">{analysis.metrics.loops}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.maxDepth')}</span>
                <span className="stat-value">{analysis.metrics.maxLoopDepth}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.allocations')}</span>
                <span className="stat-value">{analysis.metrics.allocations}</span>
              </div>
              <div>
                <span className="stat-label">{t('lab.calls')}</span>
                <span className="stat-value">{analysis.metrics.calls}</span>
              </div>
            </div>

            <h4 className="lab-subtitle">{t('lab.findings')}</h4>
            {analysis.findings.length === 0 ? (
              <p className="empty-hint">{t('lab.noFindings')}</p>
            ) : (
              <ul className="finding-list">
                {analysis.findings.map((finding) => (
                  <li key={`${finding.key}-${finding.file}-${finding.line}`} className={`finding ${finding.severity}`}>
                    {t(`lab.finding.${finding.key}` as MessageKey, finding.params)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="panel lab-panel">
          <header className="panel-header">
            <h3>{t('lab.benchmark')}</h3>
          </header>
          <div className="lab-body">
            <canvas key={canvasNonce} ref={canvasRef} className="lab-canvas" />
            <div className="lab-actions">
              <button type="button" className="button primary small" onClick={() => void runBenchmark()} disabled={busy}>
                <PlayIcon size={12} /> {busy ? t('lab.running') : t('lab.benchmark')}
              </button>
              <button type="button" className="button small" onClick={() => store('before')} disabled={!benchmark}>
                {t('lab.saveBefore')}
              </button>
              <button type="button" className="button small" onClick={() => store('after')} disabled={!benchmark}>
                {t('lab.saveAfter')}
              </button>
              {runs.length > 0 && (
                <button
                  type="button"
                  className="icon-button"
                  title={t('console.clear')}
                  aria-label={t('console.clear')}
                  onClick={() => {
                    clearRuns();
                    setRuns([]);
                  }}
                >
                  <TrashIcon size={13} />
                </button>
              )}
            </div>

            {message && <p className="lab-message">{message}</p>}

            {benchmark && (
              <div className="stats-grid">
                <div>
                  <span className="stat-label">{t('lab.frames')}</span>
                  <span className="stat-value">{benchmark.frames}</span>
                </div>
                <div>
                  <span className="stat-label">{t('lab.frameTime')}</span>
                  <span className="stat-value">{benchmark.frameTimeAvg.toFixed(2)} ms</span>
                </div>
                <div>
                  <span className="stat-label">{t('lab.cpu')}</span>
                  <span className="stat-value">{benchmark.cpuAvg.toFixed(2)} ms</span>
                </div>
                <div>
                  <span className="stat-label">{t('preview.fps')}</span>
                  <span className="stat-value">
                    {benchmark.fpsAvg} / {benchmark.fpsMin} / {benchmark.fpsMax}
                  </span>
                </div>
                <div>
                  <span className="stat-label">{t('preview.drawCalls')}</span>
                  <span className="stat-value">{benchmark.drawCalls}</span>
                </div>
                <div>
                  <span className="stat-label">{t('preview.triangles')}</span>
                  <span className="stat-value">{benchmark.triangles.toLocaleString()}</span>
                </div>
                <div>
                  <span className="stat-label">{t('preview.objects')}</span>
                  <span className="stat-value">{benchmark.objects}</span>
                </div>
                <div>
                  <span className="stat-label">{t('lab.instructions')}</span>
                  <span className="stat-value">{benchmark.instructions.toLocaleString()}</span>
                </div>
              </div>
            )}

            <h4 className="lab-subtitle">{t('lab.baseline')}</h4>
            {pair.before && pair.after ? (
              <table className="lab-table">
                <thead>
                  <tr>
                    <th />
                    <th>{t('lab.before')}</th>
                    <th>{t('lab.after')}</th>
                    <th>{t('lab.change')}</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => {
                    const improved = row.lowerIsBetter ? row.diff < 0 : row.diff > 0;
                    return (
                      <tr key={row.metric}>
                        <th scope="row">{row.metric}</th>
                        <td>{row.before.toLocaleString()}</td>
                        <td>{row.after.toLocaleString()}</td>
                        <td className={row.diff === 0 ? 'delta' : improved ? 'delta good' : 'delta bad'}>
                          {row.diff > 0 ? '+' : ''}
                          {row.diff}
                          {row.percent !== null && ` (${row.percent > 0 ? '+' : ''}${row.percent}%)`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="empty-hint">{t('lab.noBaseline')}</p>
            )}

            <p className="lab-note">{t('lab.note')}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
