import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const platformer: GameTemplate = buildTemplateProject({
  id: 'platformer',
  name: 'Plataforma',
  category: '2d',
  nameKey: 'template.platformer.name',
  descKey: 'template.platformer.desc',
  controls: ['move', 'jump'],
  modules: [{ path: 'core/main.bubble', content: mainBubble }],
  arms,
});
