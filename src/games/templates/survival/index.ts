import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const survival: GameTemplate = buildTemplateProject({
  id: 'survival',
  name: 'Survival',
  category: '3d',
  nameKey: 'template.survival.name',
  descKey: 'template.survival.desc',
  controls: ['move', 'look'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
