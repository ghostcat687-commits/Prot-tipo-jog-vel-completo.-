import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const runner: GameTemplate = buildTemplateProject({
  id: 'runner',
  name: 'Endless Runner',
  category: '2d',
  nameKey: 'template.runner.name',
  descKey: 'template.runner.desc',
  controls: ['jump'],
  modules: [{ path: 'core/main.bubble', content: mainBubble }],
  arms,
});
