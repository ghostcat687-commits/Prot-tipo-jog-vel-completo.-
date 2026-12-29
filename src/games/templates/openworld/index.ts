import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const openWorld: GameTemplate = buildTemplateProject({
  id: 'openworld',
  name: 'Mini Open World',
  category: '3d',
  nameKey: 'template.openworld.name',
  descKey: 'template.openworld.desc',
  controls: ['move', 'look'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
