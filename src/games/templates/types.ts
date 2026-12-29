/**
 * TEMPLATES JOGÁVEIS — tipo comum.
 *
 * Cada template é um projeto Bubble completo (código `core/`, estrutura
 * `arms/`, interface `legs/`), escrito na linguagem Bubble 0.1 e compilado
 * pelo mesmo compilador do Studio. Nada é JavaScript disfarçado: o código que
 * roda no jogo é a IR gerada a partir dos arquivos `.bubble` abaixo.
 */

import type { MessageKey } from '../../i18n';
import type { Project, ProjectFile } from '../../studio/project';

export type TemplateCategory = '2d' | '3d';

export interface GameTemplate {
  id: string;
  category: TemplateCategory;
  /** Nome do projeto criado a partir do template. */
  projectName: string;
  nameKey: MessageKey;
  descKey: MessageKey;
  /** Controles esperados (usado pela interface de ajuda). */
  controls: ('move' | 'jump' | 'look' | 'action' | 'action2')[];
  files: ProjectFile[];
}

const MANIFEST = (name: string, entry = 'core/main.bubble'): string =>
  JSON.stringify(
    {
      format: 'bubble-manifest',
      name,
      version: '0.1.0',
      entry,
      executor: { minVersion: '0.1' },
      permissions: [],
    },
    null,
    2,
  );

const INTERFACE = (title: string): string => `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title} — Bubble</title>
  </head>
  <body>
    <!-- LEGS: interface do jogo. O canvas e o HUD são montados pelo runtime. -->
    <canvas id="bubble-viewport"></canvas>
    <div id="bubble-hud"></div>
  </body>
</html>
`;

export interface TemplateSource {
  id: string;
  name: string;
  category: TemplateCategory;
  nameKey: MessageKey;
  descKey: MessageKey;
  controls: GameTemplate['controls'];
  /** Arquivos `.bubble`, na ordem: entrada primeiro. */
  modules: { path: string; content: string }[];
  arms: string;
}

/** Monta o projeto completo de um template (manifesto, código, estrutura). */
export function buildTemplateProject(source: TemplateSource): GameTemplate {
  const files: ProjectFile[] = [
    { path: 'manifest.json', content: MANIFEST(source.name) },
    ...source.modules,
    { path: 'arms/structure.json', content: source.arms },
    { path: 'legs/interface.html', content: INTERFACE(source.name) },
    { path: 'security/identity.mjur', content: '' },
  ];
  return {
    id: source.id,
    category: source.category,
    projectName: source.name,
    nameKey: source.nameKey,
    descKey: source.descKey,
    controls: source.controls,
    files,
  };
}

/** Cria um projeto editável a partir de um template. */
export function createProjectFromTemplate(template: GameTemplate): Project {
  return {
    name: template.projectName,
    files: template.files.map((file) => ({ ...file })),
  };
}
