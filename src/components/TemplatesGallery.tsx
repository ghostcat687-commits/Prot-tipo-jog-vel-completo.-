/**
 * GALERIA DE TEMPLATES — Bubble Templates.
 *
 * Cada cartão é um projeto Bubble completo (código `core/`, cena `arms/`,
 * interface `legs/`). "Criar projeto" abre uma cópia editável no Studio;
 * "Jogar agora" roda o template direto no executor, sem mexer no projeto atual.
 */

import { useMemo } from 'react';
import { useI18n } from '../i18n';
import { TEMPLATES, type GameTemplate, type TemplateCategory } from '../games/templates';
import { BACKENDS } from '../game/backends';
import { CubeIcon, GridIcon, PlayIcon, PlusIcon } from './Icons';

export interface TemplatesGalleryProps {
  onCreate: (template: GameTemplate) => void;
  onPlay: (template: GameTemplate) => void;
}

function ControlBadge({ control }: { control: GameTemplate['controls'][number] }): JSX.Element {
  const { t } = useI18n();
  const label =
    control === 'move'
      ? 'WASD'
      : control === 'jump'
        ? 'Space'
        : control === 'look'
          ? 'Mouse'
          : control === 'action'
            ? 'A'
            : 'B';
  return (
    <span className="control-badge" title={t('play.hint')}>
      {label}
    </span>
  );
}

function Section({
  category,
  templates,
  onCreate,
  onPlay,
}: {
  category: TemplateCategory;
  templates: GameTemplate[];
  onCreate: (template: GameTemplate) => void;
  onPlay: (template: GameTemplate) => void;
}): JSX.Element {
  const { t } = useI18n();
  return (
    <section className="templates-section">
      <h3>{category === '2d' ? t('templates.section.2d') : t('templates.section.3d')}</h3>
      <div className="template-grid">
        {templates.map((template) => (
          <article key={template.id} className="template-card">
            <header>
              <span className={`template-tag ${template.category}`}>{template.category.toUpperCase()}</span>
              <h4>{t(template.nameKey)}</h4>
            </header>
            <p>{t(template.descKey)}</p>
            <div className="template-controls">
              {template.controls.map((control) => (
                <ControlBadge key={control} control={control} />
              ))}
            </div>
            <div className="template-actions">
              <button type="button" className="button primary small" onClick={() => onCreate(template)}>
                <PlusIcon size={12} /> {t('templates.create')}
              </button>
              <button type="button" className="button small" onClick={() => onPlay(template)}>
                <PlayIcon size={12} /> {t('templates.play')}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function TemplatesGallery({ onCreate, onPlay }: TemplatesGalleryProps): JSX.Element {
  const { t } = useI18n();
  const twoD = useMemo(() => TEMPLATES.filter((template) => template.category === '2d'), []);
  const threeD = useMemo(() => TEMPLATES.filter((template) => template.category === '3d'), []);

  return (
    <div className="templates-view">
      <header className="templates-header">
        <div>
          <h2>
            <GridIcon size={16} /> {t('templates.title')}
          </h2>
          <p>{t('templates.subtitle')}</p>
        </div>
        <div className="engine-card">
          <span className="engine-title">
            <CubeIcon size={13} /> {t('templates.engine')}
          </span>
          <div className="engine-list">
            {BACKENDS.map((backend) => (
              <span
                key={backend.id}
                className={`engine-item${backend.available ? ' is-on' : ''}`}
                title={backend.available ? undefined : t('templates.engineNote')}
              >
                {backend.name}
              </span>
            ))}
          </div>
          <p>{t('templates.engineNote')}</p>
        </div>
      </header>

      <div className="templates-body">
        <Section category="2d" templates={twoD} onCreate={onCreate} onPlay={onPlay} />
        <Section category="3d" templates={threeD} onCreate={onCreate} onPlay={onPlay} />
      </div>

      <footer className="templates-footer">{t('templates.credits')}</footer>
    </div>
  );
}
