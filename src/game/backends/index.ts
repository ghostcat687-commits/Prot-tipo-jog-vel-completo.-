/** Registro de backends gráficos disponíveis. */

import { Omni3DBackend } from './omni';
import { WebGLBackend } from './webgl';
import type { BackendId, GraphicsBackend } from './types';

export function createBackend(id: BackendId): GraphicsBackend {
  return id === 'omni3d' ? new Omni3DBackend() : new WebGLBackend();
}

export const BACKENDS: { id: BackendId; name: string; available: boolean }[] = [
  { id: 'webgl', name: 'WebGL', available: true },
  { id: 'omni3d', name: 'OMNI 3D', available: false },
];

export { WebGLBackend, Omni3DBackend };
export type { BackendId, GraphicsBackend, BackendStats } from './types';
