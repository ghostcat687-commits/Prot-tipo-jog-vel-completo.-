import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const topdown: GameTemplate = buildTemplateProject({
  id: 'topdown',
  name: 'Top-down',
  category: '2d',
  nameKey: 'template.topdown.name',
  descKey: 'template.topdown.desc',
  controls: ['move'],
  modules: [{ path: 'core/main.bubble', content: mainBubble }],
  arms,
});
