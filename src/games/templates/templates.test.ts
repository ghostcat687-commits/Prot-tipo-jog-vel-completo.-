import { describe, expect, it } from 'vitest';
import { compileProject } from '../../bubble/compiler/compiler';
import { BubbleExecutor } from '../../bubble/runtime/executor';
import { parseSceneSpec, buildFrameState } from '../../game/contract';
import { TEMPLATES } from './index';
import { resolveEntryModule } from '../../game/runtime';

/**
 * Cada template é um projeto Bubble de verdade: precisa compilar sem erros e
 * rodar alguns quadros no executor sem estourar orçamento nem quebrar.
 */
describe('templates jogáveis', () => {
  for (const template of TEMPLATES) {
    describe(template.id, () => {
      const result = compileProject(template.files);

      it('compila sem erros', () => {
        const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
        expect(errors.map((error) => `${error.code} ${error.file}:${error.span.start.line}`)).toEqual([]);
        expect(result.ok).toBe(true);
        expect(result.modules.length).toBeGreaterThan(0);
      });

      it('declara uma cena válida', () => {
        const spec = parseSceneSpec(template.files);
        expect(spec).not.toBeNull();
        expect(spec?.objects.length).toBeGreaterThan(0);
      });

      it('roda 120 quadros e desenha objetos', () => {
        const spec = parseSceneSpec(template.files);
        if (!spec) throw new Error('cena ausente');
        const executor = new BubbleExecutor(result.modules, {
          entry: resolveEntryModule(result, template.files),
        });
        expect(executor.runEvent('start').ok).toBe(true);

        let drawn = 0;
        for (let frame = 0; frame < 120; frame += 1) {
          executor.writeGlobal('dt', 1 / 60);
          executor.writeGlobal('tempo', frame / 60);
          executor.writeGlobal('eixo_x', Math.sin(frame / 12));
          executor.writeGlobal('eixo_y', Math.cos(frame / 17));
          executor.writeGlobal('olhar_x', Math.sin(frame / 23) * 0.3);
          executor.writeGlobal('olhar_y', 0);
          executor.writeGlobal('acao', frame % 30 === 0 ? 1 : 0);
          executor.writeGlobal('acao2', frame % 47 === 0 ? 1 : 0);
          const update = executor.runEvent('update');
          expect(update.ok, update.error).toBe(true);
          const state = buildFrameState(spec, executor);
          drawn += state.items.length;
        }
        expect(drawn).toBeGreaterThan(0);
      });
    });
  }
});
