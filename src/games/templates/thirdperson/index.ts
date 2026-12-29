import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const thirdPerson: GameTemplate = buildTemplateProject({
  id: 'thirdperson',
  name: 'Third Person',
  category: '3d',
  nameKey: 'template.thirdperson.name',
  descKey: 'template.thirdperson.desc',
  controls: ['move', 'jump', 'look'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
