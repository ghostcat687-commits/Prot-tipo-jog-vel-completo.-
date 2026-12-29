import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const firstPerson: GameTemplate = buildTemplateProject({
  id: 'firstperson',
  name: 'First Person',
  category: '3d',
  nameKey: 'template.firstperson.name',
  descKey: 'template.firstperson.desc',
  controls: ['move', 'look'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
