/**
 * ORGANIZAÇÃO DO PROJETO BUBBLE — core / arms / legs / security.
 *
 * Um projeto Bubble não é só código: a estrutura de pastas diz qual é o papel
 * de cada arquivo.
 *
 *   core/      código Bubble compilável (`.bubble`)
 *   arms/      estrutura/cena do projeto em JSON (`format: "bubble-arms"`)
 *   legs/      interface em HTML (o canvas do Omni 3D e o HUD)
 *   security/  identidade, integridade e permissões do projeto
 *   modules/   reservado para módulos externos
 *   assets/    arquivos de mídia do projeto
 *
 * `security/identity.mjur` é a LOCALIZAÇÃO RESERVADA do sistema de identidade.
 * O formato interno dele ainda NÃO foi definido: este módulo classifica o
 * arquivo como opaco, não o compila, não o valida e não gera diagnóstico algum
 * sobre o conteúdo. Ver `docs/SECURITY.md`.
 */

import { emptySpan, makeDiagnostic, type Diagnostic } from '../diagnostics';
import { pathToModuleName } from '../symbols';

export const PROJECT_AREAS = ['core', 'arms', 'legs', 'security', 'modules', 'assets'] as const;
export type ProjectArea = (typeof PROJECT_AREAS)[number] | 'root';

export type ProjectFileKind =
  | 'code'
  | 'structure'
  | 'interface'
  | 'identity'
  | 'manifest'
  | 'asset'
  | 'reserved'
  | 'unknown';

/** Caminho reservado do sistema de identidade (conteúdo opaco). */
export const RESERVED_IDENTITY_PATH = 'security/identity.mjur';

export interface ProjectFileInfo {
  path: string;
  area: ProjectArea;
  kind: ProjectFileKind;
  /** Conteúdo opaco: não compila, não valida e não gera diagnóstico. */
  reserved: boolean;
}

export interface ProjectLayout {
  files: ProjectFileInfo[];
  /** Código Bubble compilável. */
  code: ProjectFileInfo[];
  /** Estrutura/cena em JSON. */
  structures: ProjectFileInfo[];
  /** Interface em HTML. */
  interfaces: ProjectFileInfo[];
  /** Conteúdo reservado e opaco (`security/`, `modules/`). */
  security: ProjectFileInfo[];
  /** Arquivos que entram no pacote sem serem compilados. */
  assets: ProjectFileInfo[];
  manifest: ProjectFileInfo | null;
}

function areaOf(path: string): ProjectArea {
  const separator = path.indexOf('/');
  if (separator === -1) return 'root';
  const first = path.slice(0, separator);
  return (PROJECT_AREAS as readonly string[]).includes(first) ? (first as ProjectArea) : 'root';
}

function kindOf(path: string, area: ProjectArea): ProjectFileKind {
  if (path === RESERVED_IDENTITY_PATH) return 'identity';
  if (area === 'security' || area === 'modules') return 'reserved';
  if (path === 'manifest.json') return 'manifest';
  if (path.endsWith('.bubble')) return 'code';
  if (area === 'arms' && path.endsWith('.json')) return 'structure';
  if (area === 'legs' && path.endsWith('.html')) return 'interface';
  if (area === 'assets') return 'asset';
  return 'unknown';
}

export function classifyFile(path: string): ProjectFileInfo {
  const area = areaOf(path);
  const kind = kindOf(path, area);
  return { path, area, kind, reserved: kind === 'identity' || kind === 'reserved' };
}

export function classifyProject(files: { path: string }[]): ProjectLayout {
  const infos = files.map((file) => classifyFile(file.path));
  return {
    files: infos,
    code: infos.filter((info) => info.kind === 'code'),
    structures: infos.filter((info) => info.kind === 'structure'),
    interfaces: infos.filter((info) => info.kind === 'interface'),
    security: infos.filter((info) => info.reserved),
    assets: infos.filter((info) => info.kind === 'asset' || info.kind === 'unknown'),
    manifest: infos.find((info) => info.kind === 'manifest') ?? null,
  };
}

function tryParse(content: string): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Valida o que o projeto declara fora do código Bubble.
 *
 * JSON sintaticamente inválido NÃO é reportado aqui: essa checagem já existe
 * como BUB502 e seria um diagnóstico duplicado.
 */
export function validateProjectLayout(
  layout: ProjectLayout,
  contents: Map<string, string>,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  const report = (code: string, path: string, reason: string): void => {
    diagnostics.push(makeDiagnostic(code, 'error', emptySpan(), { file: path, reason }, path));
  };

  // ------------------------------------------------------------ arms/
  for (const file of layout.structures) {
    const parsed = tryParse(contents.get(file.path) ?? '');
    if (parsed === undefined) continue;
    if (!isRecord(parsed)) {
      report('BUB503', file.path, 'o conteúdo não é um objeto JSON');
      continue;
    }
    if (typeof parsed.format !== 'string' || parsed.format.length === 0) {
      report('BUB503', file.path, 'campo "format" ausente');
    }
  }

  // ------------------------------------------------------------ legs/
  for (const file of layout.interfaces) {
    const content = contents.get(file.path) ?? '';
    if (!/<html[\s>]/i.test(content)) {
      report('BUB504', file.path, 'elemento <html> ausente');
    }
  }

  // ------------------------------------------------------------ manifest.json
  if (layout.manifest) {
    const path = layout.manifest.path;
    const parsed = tryParse(contents.get(path) ?? '');
    if (parsed !== undefined) {
      if (!isRecord(parsed)) {
        report('BUB505', path, 'o conteúdo não é um objeto JSON');
      } else {
        if (typeof parsed.format !== 'string' || parsed.format.length === 0) {
          report('BUB505', path, 'campo "format" ausente');
        }
        if (typeof parsed.name !== 'string' || parsed.name.length === 0) {
          report('BUB505', path, 'campo "name" ausente');
        }
        if (parsed.entry !== undefined) {
          const entry = parsed.entry;
          const known =
            typeof entry === 'string' &&
            (layout.code.some((file) => file.path === entry) ||
              layout.code.some((file) => pathToModuleName(file.path) === entry));
          if (!known) {
            report('BUB505', path, 'campo "entry" não aponta para um arquivo do projeto');
          }
        }
      }
    }
  }

  return diagnostics;
}

/** Entrada do pacote: `entry` do manifesto, ou o primeiro módulo compilado. */
export function resolveEntry(
  layout: ProjectLayout,
  contents: Map<string, string>,
): string | null {
  if (!layout.manifest) return null;
  const parsed = tryParse(contents.get(layout.manifest.path) ?? '');
  if (!isRecord(parsed) || typeof parsed.entry !== 'string') return null;
  const entry = parsed.entry;
  const file = layout.code.find((candidate) => candidate.path === entry);
  if (file) return pathToModuleName(file.path);
  const byModule = layout.code.find((candidate) => pathToModuleName(candidate.path) === entry);
  return byModule ? entry : null;
}
