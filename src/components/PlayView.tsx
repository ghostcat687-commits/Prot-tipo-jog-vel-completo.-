/**
 * TELA DE JOGO — roda o projeto atual (ou um template) no executor Bubble.
 *
 * A interface não contém regras de jogo: ela só monta o canvas, mostra HUD e
 * métricas reais e repassa comandos (pausar, reiniciar, sair) ao runtime.
 */

import { useEffect, useRef, useState } from 'react';
import type { SourceFile } from '../bubble/compiler/compiler';
import { GameRuntime, type GameViewState } from '../game/runtime';
import { useI18n } from '../i18n';
import { CubeIcon, PauseIcon, PlayIcon, RestartIcon, CloseIcon } from './Icons';
import { TouchControls } from './TouchControls';

export interface PlayViewProps {
  files: SourceFile[];
  title: string;
  onClose: () => void;
}

const INITIAL_STATE: GameViewState = {
  status: 'loading',
  hud: { pontos: 0, vidas: 0, estado: 0, texto: '' },
  metrics: {
    fps: 0,
    fpsMin: 0,
    fpsMax: 0,
    frameTime: 0,
    cpuTime: 0,
    drawCalls: 0,
    triangles: 0,
    objects: 0,
    instructions: 0,
  },
  error: null,
  prints: [],
};

function prefersTouch(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900;
}

export function PlayView({ files, title, onClose }: PlayViewProps): JSX.Element {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<GameRuntime | null>(null);
  const [state, setState] = useState<GameViewState>(INITIAL_STATE);
  const [backend, setBackend] = useState('WebGL');
  const [touch, setTouch] = useState(() => prefersTouch());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const runtime = new GameRuntime(canvas, 'webgl');
    runtimeRef.current = runtime;
    setBackend(runtime.backendName);
    const unsubscribe = runtime.onState(setState);

    void runtime.load(files).then((result) => {
      if (cancelled) return;
      if (result.ok) runtime.start();
    });

    const stage = stageRef.current;
    const observer =
      stage && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => runtime.resize())
        : null;
    if (stage && observer) observer.observe(stage);

    return () => {
      cancelled = true;
      observer?.disconnect();
      unsubscribe();
      runtime.dispose();
      runtimeRef.current = null;
    };
    // O runtime é criado uma vez por abertura da tela de jogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runtime = runtimeRef.current;
  const running = state.status === 'running';
  const finished = state.hud.estado !== 0;

  return (
    <div className="play-overlay" role="dialog" aria-label={t('play.title')}>
      <header className="play-header">
        <div className="play-title">
          <CubeIcon size={15} />
          <strong>{title}</strong>
          <span className="play-backend">
            {t('play.backend')}: {backend}
          </span>
        </div>
        <div className="play-actions">
          <button
            type="button"
            className="icon-button"
            title={running ? t('preview.pause') : t('preview.play')}
            aria-label={running ? t('preview.pause') : t('preview.play')}
            onClick={() => (running ? runtime?.pause() : runtime?.resume())}
          >
            {running ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
          </button>
          <button
            type="button"
            className="icon-button"
            title={t('preview.restart')}
            aria-label={t('preview.restart')}
            onClick={() => runtime?.restart()}
          >
            <RestartIcon size={14} />
          </button>
          <button type="button" className="button small" onClick={onClose}>
            <CloseIcon size={12} /> {t('play.back')}
          </button>
        </div>
      </header>

      <div className="play-stage" ref={stageRef}>
        <canvas ref={canvasRef} className="play-canvas" />

        <div className="play-hud">
          <span className="hud-item">
            <span className="hud-label">{t('play.score')}</span>
            <strong>{state.hud.pontos}</strong>
          </span>
          {state.hud.vidas > 0 && (
            <span className="hud-item">
              <span className="hud-label">{t('play.lives')}</span>
              <strong>{state.hud.vidas}</strong>
            </span>
          )}
          <span className="hud-item hud-metrics">
            {state.metrics.fps} FPS · {state.metrics.frameTime.toFixed(1)} ms ·{' '}
            {state.metrics.drawCalls} {t('preview.drawCalls').toLowerCase()}
          </span>
        </div>

        {touch && runtime && (
          <TouchControls input={runtime.inputController} actionLabel="A" action2Label="B" />
        )}

        {state.status === 'loading' && <div className="play-overlay-message">{t('play.loading')}</div>}
        {state.status === 'paused' && <div className="play-overlay-message">{t('preview.paused')}</div>}
        {state.status === 'error' && (
          <div className="play-overlay-message error">
            {t('play.error', { message: state.error ?? '' })}
          </div>
        )}
        {finished && state.status !== 'error' && (
          <div className="play-overlay-message result">
            <strong>{state.hud.estado === 1 ? t('play.victory') : t('play.defeat')}</strong>
            <span>
              {t('play.score')}: {state.hud.pontos}
            </span>
            <button type="button" className="button primary small" onClick={() => runtime?.restart()}>
              <RestartIcon size={12} /> {t('preview.restart')}
            </button>
          </div>
        )}
      </div>

      <footer className="play-footer">
        <p>{t('play.hint')}</p>
        <button type="button" className="button small" onClick={() => setTouch((current) => !current)}>
          {t('play.touch')}
        </button>
      </footer>
    </div>
  );
}
