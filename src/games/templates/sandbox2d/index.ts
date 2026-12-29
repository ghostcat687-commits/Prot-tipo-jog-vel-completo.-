import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const sandbox2d: GameTemplate = buildTemplateProject({
  id: 'sandbox2d',
  name: 'Sandbox 2D',
  category: '2d',
  nameKey: 'template.sandbox2d.name',
  descKey: 'template.sandbox2d.desc',
  controls: ['move', 'action', 'action2'],
  modules: [{ path: 'core/main.bubble', content: mainBubble }],
  arms,
});
