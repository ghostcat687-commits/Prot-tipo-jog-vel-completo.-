/**
 * INTERFACE DO BACKEND GRÁFICO.
 *
 * Os templates não conhecem o motor: eles produzem estado de cena (ver
 * `game/contract.ts`) e o backend desenha. Hoje existe um backend WebGL
 * (three.js); o OMNI 3D, quando estiver pronto, entra como um segundo backend
 * que implementa esta mesma interface — sem reescrever nenhum template.
 *
 * Regras da interface:
 *  - `setScene` é chamado uma vez por carregamento (estrutura estática);
 *  - `render` recebe o estado do quadro e devolve métricas REAIS do backend
 *    (draw calls e triângulos vêm do próprio renderizador, nunca estimados);
 *  - `dispose` libera GPU e contexto.
 */

import type { FrameState, SceneSpec } from '../contract';

export type BackendId = 'webgl' | 'omni3d';

export interface BackendStats {
  drawCalls: number;
  triangles: number;
  objects: number;
}

export interface GraphicsBackend {
  readonly id: BackendId;
  readonly name: string;
  /** `false` quando o backend existe como interface, mas ainda não renderiza. */
  readonly available: boolean;
  init(canvas: HTMLCanvasElement): Promise<void>;
  setScene(spec: SceneSpec): void;
  render(frame: FrameState): BackendStats;
  resize(width: number, height: number): void;
  dispose(): void;
}

export const EMPTY_STATS: BackendStats = { drawCalls: 0, triangles: 0, objects: 0 };
