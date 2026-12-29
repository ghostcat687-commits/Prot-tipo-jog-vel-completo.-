/**
 * Catálogo oficial de templates jogáveis do Bubble Studio.
 *
 * Todos os templates são projetos Bubble completos: compilam com o compilador
 * do Studio e rodam no executor Bubble (`src/bubble/runtime`). A cena é
 * declarada em `arms/structure.json` e o estado é escrito pelo código Bubble.
 */

import { platformer } from './platformer';
import { topdown } from './topdown';
import { runner } from './runner';
import { arcade } from './arcade';
import { sandbox2d } from './sandbox2d';
import { firstPerson } from './firstperson';
import { thirdPerson } from './thirdperson';
import { voxel } from './voxel';
import { survival } from './survival';
import { obstacle } from './obstacle';
import { openWorld } from './openworld';
import type { GameTemplate, TemplateCategory } from './types';

export const TEMPLATES: GameTemplate[] = [
  // 2D
  platformer,
  topdown,
  runner,
  arcade,
  sandbox2d,
  // 3D
  firstPerson,
  thirdPerson,
  voxel,
  survival,
  obstacle,
  openWorld,
];

export function templatesByCategory(category: TemplateCategory): GameTemplate[] {
  return TEMPLATES.filter((template) => template.category === category);
}

export function findTemplate(id: string): GameTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

export { createProjectFromTemplate } from './types';
export type { GameTemplate, TemplateCategory } from './types';
