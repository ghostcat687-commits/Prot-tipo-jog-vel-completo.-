import mainBubble from './main.bubble?raw';
import arms from './structure.json?raw';
import trig from '../shared/trig.bubble?raw';
import { buildTemplateProject, type GameTemplate } from '../types';

export const voxel: GameTemplate = buildTemplateProject({
  id: 'voxel',
  name: 'Voxel Sandbox',
  category: '3d',
  nameKey: 'template.voxel.name',
  descKey: 'template.voxel.desc',
  controls: ['move', 'look', 'action', 'action2'],
  modules: [
    { path: 'core/main.bubble', content: mainBubble },
    { path: 'core/math/trig.bubble', content: trig },
  ],
  arms,
});
