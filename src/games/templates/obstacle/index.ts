import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const obstacle: GameTemplate = buildTemplateProject({
  id: 'obstacle',
  name: 'Obstacle Course',
  category: '3d',
  nameKey: 'template.obstacle.name',
  descKey: 'template.obstacle.desc',
  controls: ['move', 'jump', 'look'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
