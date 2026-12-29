/**
 * RUNTIME DE JOGO — liga compilador, executor Bubble e backend gráfico.
 *
 * Fluxo de um quadro:
 *   1. a entrada (teclado/mouse/toque) vira globais do programa;
 *   2. o executor roda `on update` e `on draw`;
 *   3. `buildFrameState` lê os globais de cena (`pos_*`, `cena`, `hud_*`);
 *   4. o backend desenha e devolve métricas REAIS (draw calls, triângulos).
 *
 * O runtime não contém lógica de jogo: física, colisão, pontuação e regras
 * vivem no código Bubble de cada template.
 */

import { compileProject, type CompileResult, type SourceFile } from '../bubble/compiler/compiler';
import type { Diagnostic } from '../bubble/compiler/diagnostics';
import { BubbleExecutor } from '../bubble/runtime/executor';
import { buildFrameState, parseSceneSpec, type FrameState, type HudState, type SceneSpec } from './contract';
import { createBackend } from './backends';
import type { BackendId, BackendStats, GraphicsBackend } from './backends/types';
import { InputController, type InputSnapshot } from './input';

export interface GameMetrics {
  fps: number;
  fpsMin: number;
  fpsMax: number;
  frameTime: number;
  cpuTime: number;
  drawCalls: number;
  triangles: number;
  objects: number;
  instructions: number;
}

export type GameStatus = 'idle' | 'loading' | 'running' | 'paused' | 'error';

export interface GameViewState {
  status: GameStatus;
  hud: HudState;
  metrics: GameMetrics;
  error: string | null;
  prints: string[];
}

export interface GameLoadResult {
  ok: boolean;
  error?: string;
  diagnostics: Diagnostic[];
  spec: SceneSpec | null;
  modules: number;
  backend: string;
}

export interface BenchmarkOptions {
  frames?: number;
  dt?: number;
}

export interface BenchmarkResult {
  frames: number;
  dt: number;
  /** Tempo de quadro medido (ms): média, mínimo e máximo. */
  frameTimeAvg: number;
  frameTimeMin: number;
  frameTimeMax: number;
  /** FPS derivado de cada tempo de quadro (não é FPS de tela). */
  fpsAvg: number;
  fpsMin: number;
  fpsMax: number;
  /** Trabalho de CPU por quadro: executor Bubble + montagem da cena (ms). */
  cpuAvg: number;
  cpuMin: number;
  cpuMax: number;
  drawCalls: number;
  triangles: number;
  objects: number;
  instructions: number;
  backend: string;
  timestamp: number;
}

const EMPTY_HUD: HudState = { pontos: 0, vidas: 0, estado: 0, texto: '' };

const EMPTY_METRICS: GameMetrics = {
  fps: 0,
  fpsMin: 0,
  fpsMax: 0,
  frameTime: 0,
  cpuTime: 0,
  drawCalls: 0,
  triangles: 0,
  objects: 0,
  instructions: 0,
};

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/** Módulo de entrada: `entry` do manifesto ou o primeiro módulo compilado. */
export function resolveEntryModule(result: CompileResult, files: SourceFile[]): string | undefined {
  const manifest = files.find((file) => file.path === 'manifest.json');
  if (manifest) {
    try {
      const parsed = JSON.parse(manifest.content) as { entry?: unknown };
      if (typeof parsed.entry === 'string') {
        const byFile = result.modules.find((module) => module.file === parsed.entry);
        if (byFile) return byFile.module;
        const byName = result.modules.find((module) => module.module === parsed.entry);
        if (byName) return byName.module;
      }
    } catch {
      /* manifesto inválido já é diagnosticado pelo compilador */
    }
  }
  return result.modules[0]?.module;
}

/** Hash estável do projeto (para comparar benchmarks da mesma versão). */
export function projectHash(files: SourceFile[]): string {
  const text = files
    .map((file) => `${file.path}:${file.content}`)
    .sort()
    .join('\n');
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export class GameRuntime {
  private readonly canvas: HTMLCanvasElement;
  private readonly backend: GraphicsBackend;
  private readonly input = new InputController();

  private executor: BubbleExecutor | null = null;
  private spec: SceneSpec | null = null;
  private status: GameStatus = 'idle';
  private error: string | null = null;
  private prints: string[] = [];

  private raf = 0;
  private lastTime = 0;
  private elapsed = 0;
  private paused = false;
  private disposed = false;

  private frames = 0;
  private windowStart = 0;
  private frameTimeSum = 0;
  private cpuSum = 0;
  private fpsSamples: number[] = [];
  private metrics: GameMetrics = { ...EMPTY_METRICS };
  private hud: HudState = { ...EMPTY_HUD };
  private lastEmit = 0;
  private lastHudKey = '';
  private listeners = new Set<(state: GameViewState) => void>();

  constructor(canvas: HTMLCanvasElement, backendId: BackendId = 'webgl') {
    this.canvas = canvas;
    this.backend = createBackend(backendId);
  }

  get backendName(): string {
    return this.backend.name;
  }

  onState(listener: (state: GameViewState) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): GameViewState {
    return {
      status: this.status,
      hud: this.hud,
      metrics: this.metrics,
      error: this.error,
      prints: this.prints,
    };
  }

  /** Compila o projeto, carrega a IR, a estrutura e prepara o backend. */
  async load(files: SourceFile[]): Promise<GameLoadResult> {
    this.stop();
    this.disposed = false;
    this.error = null;
    this.prints = [];
    this.metrics = { ...EMPTY_METRICS };
    this.hud = { ...EMPTY_HUD };

    const result = compileProject(files);
    if (!result.ok || result.modules.length === 0) {
      this.status = 'error';
      this.error = 'o projeto não compilou: corrija os diagnósticos antes de jogar';
      this.emit(true);
      return {
        ok: false,
        error: this.error,
        diagnostics: result.diagnostics,
        spec: null,
        modules: result.modules.length,
        backend: this.backend.name,
      };
    }

    const spec = parseSceneSpec(files);
    if (!spec) {
      this.status = 'error';
      this.error = 'estrutura ausente: o projeto precisa de arms/*.json com "format" e "objects"';
      this.emit(true);
      return {
        ok: false,
        error: this.error,
        diagnostics: result.diagnostics,
        spec: null,
        modules: result.modules.length,
        backend: this.backend.name,
      };
    }

    const executor = new BubbleExecutor(result.modules, {
      entry: resolveEntryModule(result, files),
      onPrint: (text) => {
        this.prints = [...this.prints.slice(-19), text];
      },
    });

    try {
      await this.backend.init(this.canvas);
    } catch (thrown) {
      this.status = 'error';
      this.error = thrown instanceof Error ? thrown.message : String(thrown);
      this.emit(true);
      return {
        ok: false,
        error: this.error,
        diagnostics: result.diagnostics,
        spec,
        modules: result.modules.length,
        backend: this.backend.name,
      };
    }

    this.executor = executor;
    this.spec = spec;
    this.backend.setScene(spec);
    this.resize();

    const started = executor.runEvent('start');
    if (!started.ok) {
      this.status = 'error';
      this.error = started.error ?? 'falha em “on start”';
      this.emit(true);
      return {
        ok: false,
        error: this.error,
        diagnostics: result.diagnostics,
        spec,
        modules: result.modules.length,
        backend: this.backend.name,
      };
    }

    this.status = 'idle';
    this.hud = this.readHud();
    this.emit(true);
    return {
      ok: true,
      diagnostics: result.diagnostics,
      spec,
      modules: result.modules.length,
      backend: this.backend.name,
    };
  }

  start(): void {
    if (!this.executor || this.status === 'error') return;
    this.paused = false;
    this.status = 'running';
    this.lastTime = performance.now();
    this.windowStart = this.lastTime;
    this.frames = 0;
    this.frameTimeSum = 0;
    this.cpuSum = 0;
    this.fpsSamples = [];
    this.input.attach(this.canvas);
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.loop);
    this.emit(true);
  }

  pause(): void {
    if (this.status !== 'running') return;
    this.paused = true;
    this.status = 'paused';
    cancelAnimationFrame(this.raf);
    this.emit(true);
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.start();
  }

  /** Reinicia o programa (globais e entrada) sem recarregar o backend. */
  restart(): void {
    if (!this.executor) return;
    cancelAnimationFrame(this.raf);
    this.input.reset();
    this.executor.reset();
    this.elapsed = 0;
    const started = this.executor.runEvent('start');
    if (!started.ok) {
      this.status = 'error';
      this.error = started.error ?? 'falha em “on start”';
      this.emit(true);
      return;
    }
    this.hud = this.readHud();
    this.start();
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.status === 'running' || this.status === 'paused') this.status = 'idle';
    this.input.detach();
  }

  resize(): void {
    const width = Math.max(1, this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 1);
    const height = Math.max(1, this.canvas.clientHeight || this.canvas.parentElement?.clientHeight || 1);
    this.backend.resize(width, height);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.input.detach();
    this.backend.dispose();
    this.executor = null;
    this.spec = null;
    this.listeners.clear();
  }

  /** O controlador de entrada do jogo (usado pelo joystick virtual). */
  get inputController(): InputController {
    return this.input;
  }

  // ------------------------------------------------------------------ laço
  private loop = (time: number): void => {
    if (this.disposed || this.paused || !this.executor) return;
    this.raf = requestAnimationFrame(this.loop);

    const rawDelta = (time - this.lastTime) / 1000;
    const dt = Math.max(0, Math.min(0.05, rawDelta));
    const frameMs = Math.max(0.0001, time - this.lastTime);
    this.lastTime = time;
    this.elapsed += dt;

    const cpuStart = performance.now();
    const stats = this.step(dt, this.input.snapshot());
    const cpu = performance.now() - cpuStart;
    if (this.status === 'error') return;

    this.frames += 1;
    this.frameTimeSum += frameMs;
    this.cpuSum += cpu;
    this.fpsSamples.push(1000 / frameMs);

    const windowMs = time - this.windowStart;
    if (windowMs >= 400) {
      this.metrics = {
        fps: Math.round((this.frames * 1000) / windowMs),
        fpsMin: Math.round(Math.min(...this.fpsSamples)),
        fpsMax: Math.round(Math.max(...this.fpsSamples)),
        frameTime: Math.round((this.frameTimeSum / this.frames) * 100) / 100,
        cpuTime: Math.round((this.cpuSum / this.frames) * 100) / 100,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        objects: stats.objects,
        instructions: this.metrics.instructions,
      };
      this.frames = 0;
      this.frameTimeSum = 0;
      this.cpuSum = 0;
      this.fpsSamples = [];
      this.windowStart = time;
    }
    this.emit(false);
  };

  /** Um quadro determinístico: entrada → eventos → cena → desenho. */
  private step(dt: number, input: InputSnapshot): BackendStats {
    const executor = this.executor;
    const spec = this.spec;
    if (!executor || !spec) return { drawCalls: 0, triangles: 0, objects: 0 };

    executor.writeGlobal('dt', dt);
    executor.writeGlobal('tempo', this.elapsed);
    executor.writeGlobal('eixo_x', input.x);
    executor.writeGlobal('eixo_y', input.y);
    executor.writeGlobal('olhar_x', input.lookX);
    executor.writeGlobal('olhar_y', input.lookY);
    executor.writeGlobal('acao', input.action);
    executor.writeGlobal('acao2', input.action2);
    executor.writeGlobal('largura', this.canvas.clientWidth || 1);
    executor.writeGlobal('altura', this.canvas.clientHeight || 1);

    const update = executor.runEvent('update');
    if (!update.ok) {
      this.status = 'error';
      this.error = update.error ?? 'erro em “on update”';
      this.emit(true);
      return { drawCalls: 0, triangles: 0, objects: 0 };
    }
    const draw = executor.runEvent('draw');
    if (!draw.ok) {
      this.status = 'error';
      this.error = draw.error ?? 'erro em “on draw”';
      this.emit(true);
      return { drawCalls: 0, triangles: 0, objects: 0 };
    }
    this.metrics.instructions = update.instructions + draw.instructions;

    const frame: FrameState = buildFrameState(spec, executor);
    this.hud = frame.hud;
    return this.backend.render(frame);
  }

  private readHud(): HudState {
    if (!this.executor || !this.spec) return { ...EMPTY_HUD };
    return buildFrameState(this.spec, this.executor).hud;
  }

  private emit(force: boolean): void {
    const now = performance.now();
    const key = `${this.hud.pontos}|${this.hud.vidas}|${this.hud.estado}|${this.hud.texto}|${this.status}|${this.error ?? ''}`;
    if (!force && key === this.lastHudKey && now - this.lastEmit < 250) return;
    this.lastHudKey = key;
    this.lastEmit = now;
    const state = this.snapshot();
    for (const listener of this.listeners) listener(state);
  }

  // ------------------------------------------------------------- benchmark
  /**
   * Benchmark reproduzível: laço fechado (sem `requestAnimationFrame`), passo
   * fixo de tempo e entrada roteirizada. Mede o custo real de cada quadro —
   * executor Bubble + montagem da cena + envio para o backend.
   *
   * O FPS aqui é DERIVADO do tempo de quadro medido; não é FPS de tela.
   */
  async benchmark(options: BenchmarkOptions = {}): Promise<BenchmarkResult> {
    const frames = Math.max(10, Math.min(2000, Math.round(options.frames ?? 180)));
    const dt = Math.max(1 / 240, Math.min(1 / 20, options.dt ?? 1 / 60));
    const executor = this.executor;
    const spec = this.spec;
    if (!executor || !spec) throw new Error('benchmark: nenhum jogo carregado');

    cancelAnimationFrame(this.raf);
    this.input.detach();
    executor.reset();
    this.elapsed = 0;
    const started = executor.runEvent('start');
    if (!started.ok) throw new Error(started.error ?? 'falha em “on start”');

    const frameTimes: number[] = [];
    const cpuTimes: number[] = [];
    let drawCalls = 0;
    let triangles = 0;
    let objects = 0;
    let instructions = 0;

    // Aquecimento: JIT e alocação de instâncias fora da medição.
    for (let index = 0; index < 12; index += 1) {
      this.step(dt, this.benchmarkInput(index));
    }

    for (let index = 0; index < frames; index += 1) {
      const frameStart = performance.now();
      const cpuStart = frameStart;
      const stats = this.step(dt, this.benchmarkInput(index + 12));
      const cpuEnd = performance.now();
      frameTimes.push(cpuEnd - frameStart);
      cpuTimes.push(cpuEnd - cpuStart);
      drawCalls += stats.drawCalls;
      triangles += stats.triangles;
      objects += stats.objects;
      instructions += this.metrics.instructions;
    }

    this.hud = this.readHud();
    this.status = 'idle';
    this.emit(true);

    const sorted = [...frameTimes].sort((a, b) => a - b);
    const fastest = sorted[0] ?? 0;
    const slowest = sorted[sorted.length - 1] ?? 0;
    const result: BenchmarkResult = {
      frames,
      dt,
      frameTimeAvg: Math.round(average(frameTimes) * 1000) / 1000,
      frameTimeMin: Math.round(fastest * 1000) / 1000,
      frameTimeMax: Math.round(slowest * 1000) / 1000,
      fpsAvg: Math.round((1000 / Math.max(0.0001, average(frameTimes))) * 10) / 10,
      fpsMin: Math.round((1000 / Math.max(0.0001, slowest)) * 10) / 10,
      fpsMax: Math.round((1000 / Math.max(0.0001, fastest)) * 10) / 10,
      cpuAvg: Math.round(average(cpuTimes) * 1000) / 1000,
      cpuMin: Math.round((Math.min(...cpuTimes) || 0) * 1000) / 1000,
      cpuMax: Math.round((Math.max(...cpuTimes) || 0) * 1000) / 1000,
      drawCalls: Math.round(drawCalls / frames),
      triangles: Math.round(triangles / frames),
      objects: Math.round(objects / frames),
      instructions: Math.round(instructions / frames),
      backend: this.backend.name,
      timestamp: Date.now(),
    };
    return result;
  }

  /** Entrada roteirizada e determinística: mesma sequência em toda execução. */
  private benchmarkInput(index: number): InputSnapshot {
    const phase = index % 120;
    const direction = phase < 40 ? 1 : phase < 80 ? -1 : 0;
    return {
      x: direction,
      y: phase % 60 < 30 ? 1 : 0,
      lookX: phase < 20 ? 0.4 : phase > 100 ? -0.4 : 0,
      lookY: 0,
      action: phase % 30 === 0 ? 1 : 0,
      action2: phase % 45 === 0 ? 1 : 0,
    };
  }
}
