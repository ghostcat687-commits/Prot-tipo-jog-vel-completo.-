/**
 * Layout oficial de um projeto Bubble.
 *
 * Referência: manual, seção 5 (estrutura de um projeto .bubble).
 *
 *   core/                 código-fonte Bubble — a fonte oficial do projeto
 *   arms/                 dados e configurações declarativas em JSON
 *   legs/                 camada estrutural de execução e apresentação (engine.html)
 *   security/             reservado para identidade, integridade e permissões (MJUR)
 *   assets/               recursos do projeto (texturas, modelos, áudio, fontes, dados)
 *   modules/              módulos reutilizáveis escritos em Bubble
 *   optimization_engine/  sistemas reais de otimização — PLANEJADO, sem arquivos
 *   shader_pipeline/      fluxo real de shaders — PLANEJADO, sem arquivos
 *
 * Nenhuma pasta é criada vazia: `optimization_engine/` e `shader_pipeline/`
 * só recebem arquivos quando existir implementação real, e `security/` só
 * recebe `identity.mjur` depois que o formato oficial for definido com o
 * criador do projeto.
 */

export const PROJECT_ROLES = [
  'core',
  'arms',
  'legs',
  'security',
  'assets',
  'modules',
  'optimization_engine',
  'shader_pipeline',
] as const;

export type ProjectRole = (typeof PROJECT_ROLES)[number];
export type LayoutRole = ProjectRole | 'root';

/** Pastas cuja ausência é um problema de layout (as demais são opcionais). */
const REQUIRED_ENTRIES: { role: ProjectRole; path: string }[] = [
  { role: 'core', path: 'core/' },
  { role: 'legs', path: 'legs/engine.html' },
];

export interface LayoutIssue {
  role: ProjectRole;
  path: string;
}

type PathOnly = { path: string };

/** Papel de um caminho do projeto a partir da primeira pasta. */
export function roleOf(path: string): LayoutRole {
  const first = path.split('/')[0];
  return (PROJECT_ROLES as readonly string[]).includes(first) ? (first as ProjectRole) : 'root';
}

/** Agrupa os caminhos do projeto por papel no layout oficial. */
export function classifyFiles(files: PathOnly[]): Record<LayoutRole, string[]> {
  const grouped = { root: [] as string[] } as Record<LayoutRole, string[]>;
  for (const role of PROJECT_ROLES) grouped[role] = [];
  for (const file of files) grouped[roleOf(file.path)].push(file.path);
  return grouped;
}

/** O projeto declara o layout oficial quando algum arquivo está em uma pasta oficial. */
export function usesOfficialLayout(files: PathOnly[]): boolean {
  return files.some((file) => roleOf(file.path) !== 'root');
}

/**
 * Valida o layout oficial de um projeto.
 *
 * Só avalia projetos que já usam o layout (algum arquivo dentro de uma pasta
 * oficial), para não acusar projetos simples de arquivo único.
 */
export function validateLayout(files: PathOnly[]): LayoutIssue[] {
  if (!usesOfficialLayout(files)) return [];
  const issues: LayoutIssue[] = [];
  const hasCore = files.some(
    (file) => roleOf(file.path) === 'core' && file.path.endsWith('.bubble'),
  );
  if (!hasCore) issues.push({ role: 'core', path: 'core/' });
  const hasLegs = files.some((file) => file.path === 'legs/engine.html');
  if (!hasLegs) issues.push({ role: 'legs', path: 'legs/engine.html' });
  return issues;
}

/** Caminhos obrigatórios, usados pela documentação e pelos testes. */
export const REQUIRED_LAYOUT_PATHS = REQUIRED_ENTRIES.map((entry) => entry.path);
