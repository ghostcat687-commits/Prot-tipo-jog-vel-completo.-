/**
 * BACKEND OMNI 3D — ponto de integração reservado.
 *
 * O OMNI 3D está em desenvolvimento independente. Este backend existe para
 * provar que a troca é possível sem tocar nos templates: ele implementa a
 * mesma interface do backend WebGL e recusa a inicialização enquanto o motor
 * não estiver disponível.
 *
 * Quando o OMNI 3D for publicado, basta implementar os métodos abaixo
 * (`init`, `setScene`, `render`, `resize`, `dispose`) usando a API do motor e
 * marcar `available = true`. Nenhum arquivo de template muda.
 */

import type { FrameState, SceneSpec } from '../contract';
import { EMPTY_STATS, type BackendStats, type GraphicsBackend } from './types';

export class Omni3DBackend implements GraphicsBackend {
  readonly id = 'omni3d' as const;
  readonly name = 'OMNI 3D';
  readonly available = false;

  async init(): Promise<void> {
    throw new Error(
      'OMNI 3D ainda não está disponível neste build: o motor está em desenvolvimento independente. ' +
        'A interface do backend já está pronta (game/backends/types.ts).',
    );
  }

  setScene(_spec: SceneSpec): void {
    /* sem motor: a cena é ignorada */
  }

  render(_frame: FrameState): BackendStats {
    return EMPTY_STATS;
  }

  resize(_width: number, _height: number): void {
    /* sem motor: nada a redimensionar */
  }

  dispose(): void {
    /* sem motor: nada a liberar */
  }
}
