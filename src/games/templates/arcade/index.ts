import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const arcade: GameTemplate = buildTemplateProject({
  id: 'arcade',
  name: 'Arcade',
  category: '2d',
  nameKey: 'template.arcade.name',
  descKey: 'template.arcade.desc',
  controls: ['move'],
  modules: [{ path: 'core/main.bubble', content: mainBubble }],
  arms,
});
