/**
 * CONTRATO DE CENA — a ponte entre o código Bubble e o motor gráfico.
 *
 * O Bubble 0.1 ainda não tem primitivas de desenho nem de entrada na
 * biblioteca padrão (ver `docs/TEMPLATES.md`, seção "Recursos ausentes").
 * Enquanto isso, a ponte é explícita e documentada:
 *
 *   arms/structure.json   descreve os objetos (forma, tamanho, cor)
 *   código Bubble         escreve o ESTADO desses objetos em globais
 *
 * Convenção dos globais (no módulo de entrada):
 *   pos_<id>  : vec3   posição do objeto
 *   tam_<id>  : vec3   tamanho (escala) do objeto
 *   vis_<id>  : num    1 = visível, 0 = oculto
 *   cor_<id>  : num    cor em 0xRRGGBB (opcional)
 *
 *   camera_pos   : vec3     posição da câmera
 *   camera_yaw   : num      giro horizontal (radianos; 0 = olhando para -Z)
 *   camera_pitch : num      inclinação vertical (radianos)
 *   camera_fov   : num      campo de visão (graus, só em 3D)
 *   camera_size  : num      altura visível (só em 2D ortográfico)
 *
 *   hud_pontos : num   placar
 *   hud_vidas  : num   vidas/energia
 *   hud_estado : num   0 = jogando, 1 = vitória, 2 = derrota
 *   hud_texto  : text  mensagem curta do jogo
 *
 * Grupos de pontos (`type: "points"`) leem uma `list<vec3>` de posições e,
 * opcionalmente, listas paralelas de visibilidade, escala e cor. Grades
 * (`type: "grid"`) leem uma `list<num>` de valores (alturas em XZ ou células
 * ligadas/desligadas em XY).
 */

import type { BubbleValue } from '../bubble/runtime/values';

export type Vec3Tuple = [number, number, number];
export type ShapeKind = 'box' | 'sphere' | 'cylinder' | 'cone' | 'plane';

export interface ObjectNode {
  id: string;
  type?: 'object';
  shape?: ShapeKind;
  size?: Vec3Tuple;
  color?: string;
  position?: Vec3Tuple;
  rotation?: Vec3Tuple;
  opacity?: number;
}

export interface PointsNode {
  id: string;
  type: 'points';
  shape?: ShapeKind;
  size?: Vec3Tuple;
  color?: string;
  opacity?: number;
  /** Global `list<vec3>` com as posições. */
  positions: string;
  /** Global `list<num>` opcional: 1 visível / 0 oculto. */
  visible?: string;
  /** Global `list<vec3>` opcional com escalas por item. */
  scales?: string;
  /** Global `list<num>` opcional com cores 0xRRGGBB por item. */
  colors?: string;
  /** Capacidade máxima desenhada (limite de segurança do motor). */
  capacity?: number;
}

export interface GridNode {
  id: string;
  type: 'grid';
  /** `xz` = terreno em colunas (3D); `xy` = células na tela (2D). */
  axis: 'xz' | 'xy';
  width: number;
  depth: number;
  cell: number;
  base: number;
  /** Global `list<num>` com um valor por célula. */
  values: string;
  palette: string[];
}

export type SceneNode = ObjectNode | PointsNode | GridNode;

export interface CameraSpec {
  mode?: 'ortho' | 'perspective';
  size?: number;
  fov?: number;
  background?: string;
  position?: Vec3Tuple;
}

export interface SceneSpec {
  format: string;
  view: '2d' | '3d';
  camera: CameraSpec;
  objects: SceneNode[];
  /** Nome do template de origem, quando o projeto veio de um template. */
  template?: string;
}

export interface DrawItem {
  id: string;
  shape: ShapeKind;
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  scale: Vec3Tuple;
  color: string;
  opacity: number;
}

export interface HudState {
  pontos: number;
  vidas: number;
  /** 0 = jogando, 1 = vitória, 2 = derrota. */
  estado: number;
  texto: string;
}

export interface CameraState {
  mode: 'ortho' | 'perspective';
  position: Vec3Tuple;
  yaw: number;
  pitch: number;
  fov: number;
  size: number;
  background: string;
}

export interface FrameState {
  items: DrawItem[];
  camera: CameraState;
  hud: HudState;
}

export const DEFAULT_COLORS: Record<ShapeKind, string> = {
  box: '#8aa2c8',
  sphere: '#f0b429',
  cylinder: '#9f7aea',
  cone: '#f687b3',
  plane: '#3f6f8f',
};

const SHAPES: ShapeKind[] = ['box', 'sphere', 'cylinder', 'cone', 'plane'];

export function isShape(value: unknown): value is ShapeKind {
  return typeof value === 'string' && (SHAPES as string[]).includes(value);
}

function asTuple(value: unknown, fallback: Vec3Tuple): Vec3Tuple {
  if (!Array.isArray(value) || value.length < 3) return fallback;
  const numbers = value.slice(0, 3).map((item) => Number(item));
  if (numbers.some((item) => !Number.isFinite(item))) return fallback;
  return [numbers[0], numbers[1], numbers[2]];
}

function asNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function asColor(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim().length > 0 ? value : fallback;
}

/**
 * Lê `arms/structure.json` do projeto. Devolve `null` quando não há estrutura
 * ou quando ela não é um objeto JSON com `format`.
 */
export function parseSceneSpec(files: { path: string; content: string }[]): SceneSpec | null {
  const structure = files.find(
    (file) => file.path.startsWith('arms/') && file.path.endsWith('.json'),
  );
  if (!structure) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(structure.content);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.format !== 'string') return null;

  const cameraRecord =
    record.camera && typeof record.camera === 'object' && !Array.isArray(record.camera)
      ? (record.camera as Record<string, unknown>)
      : {};
  const view = record.view === '2d' ? '2d' : '3d';
  const objectsRecord = Array.isArray(record.objects) ? record.objects : [];

  const objects: SceneNode[] = [];
  for (const raw of objectsRecord) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const node = raw as Record<string, unknown>;
    const id = typeof node.id === 'string' && node.id.length > 0 ? node.id : null;
    if (!id) continue;

    if (node.type === 'points') {
      if (typeof node.positions !== 'string') continue;
      objects.push({
        id,
        type: 'points',
        shape: isShape(node.shape) ? node.shape : 'box',
        size: asTuple(node.size, [1, 1, 1]),
        color: asColor(node.color, DEFAULT_COLORS.box),
        opacity: asNumber(node.opacity, 1),
        positions: node.positions,
        visible: typeof node.visible === 'string' ? node.visible : undefined,
        scales: typeof node.scales === 'string' ? node.scales : undefined,
        colors: typeof node.colors === 'string' ? node.colors : undefined,
        capacity: Math.max(1, Math.min(512, Math.round(asNumber(node.capacity, 128)))),
      });
      continue;
    }

    if (node.type === 'grid') {
      if (typeof node.values !== 'string') continue;
      const width = Math.max(1, Math.min(64, Math.round(asNumber(node.width, 8))));
      const depth = Math.max(1, Math.min(64, Math.round(asNumber(node.depth, 8))));
      const palette = Array.isArray(node.palette)
        ? node.palette.filter((item): item is string => typeof item === 'string')
        : [];
      objects.push({
        id,
        type: 'grid',
        axis: node.axis === 'xy' ? 'xy' : 'xz',
        width,
        depth,
        cell: Math.max(0.1, asNumber(node.cell, 1)),
        base: asNumber(node.base, 0),
        values: node.values,
        palette: palette.length > 0 ? palette : ['#4a8f3c', '#7a5a3a', '#8d8d8d'],
      });
      continue;
    }

    objects.push({
      id,
      type: 'object',
      shape: isShape(node.shape) ? node.shape : 'box',
      size: asTuple(node.size, [1, 1, 1]),
      color: asColor(node.color, DEFAULT_COLORS.box),
      position: asTuple(node.position, [0, 0, 0]),
      rotation: asTuple(node.rotation, [0, 0, 0]),
      opacity: asNumber(node.opacity, 1),
    });
  }

  return {
    format: record.format,
    view,
    template: typeof record.template === 'string' ? record.template : undefined,
    camera: {
      mode: cameraRecord.mode === 'perspective' || view === '3d' ? 'perspective' : 'ortho',
      size: asNumber(cameraRecord.size, view === '2d' ? 18 : 0),
      fov: asNumber(cameraRecord.fov, 60),
      background: asColor(cameraRecord.background, view === '2d' ? '#0a1424' : '#0b1220'),
      position: asTuple(cameraRecord.position, [0, 6, 12]),
    },
    objects,
  };
}

// ------------------------------------------------------------------ leitura
export interface GlobalReader {
  readGlobal(name: string): BubbleValue | undefined;
}

function readVec(reader: GlobalReader, name: string): Vec3Tuple | null {
  const value = reader.readGlobal(name);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const vector = value as { x?: number; y?: number; z?: number };
  if (typeof vector.x !== 'number' || typeof vector.y !== 'number' || typeof vector.z !== 'number') {
    return null;
  }
  return [vector.x, vector.y, vector.z];
}

function readNum(reader: GlobalReader, name: string): number | null {
  const value = reader.readGlobal(name);
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readList(reader: GlobalReader, name: string): BubbleValue[] | null {
  const value = reader.readGlobal(name);
  return Array.isArray(value) ? value : null;
}

export function colorFromNumber(value: number): string {
  const clamped = Math.max(0, Math.min(0xffffff, Math.round(value)));
  return `#${clamped.toString(16).padStart(6, '0')}`;
}

/** Constrói o estado do quadro (objetos, câmera e HUD) a partir dos globais. */
export function buildFrameState(spec: SceneSpec, reader: GlobalReader): FrameState {
  const items: DrawItem[] = [];

  for (const node of spec.objects) {
    if (node.type === 'points') {
      const positions = readList(reader, node.positions);
      if (!positions) continue;
      const visible = node.visible ? readList(reader, node.visible) : null;
      const scales = node.scales ? readList(reader, node.scales) : null;
      const colors = node.colors ? readList(reader, node.colors) : null;
      const limit = Math.min(positions.length, node.capacity ?? 128);
      for (let index = 0; index < limit; index += 1) {
        if (visible && !(Number(visible[index]) > 0)) continue;
        const position = positions[index];
        if (!position || typeof position !== 'object' || Array.isArray(position)) continue;
        const vector = position as { x?: number; y?: number; z?: number };
        if (typeof vector.x !== 'number' || typeof vector.y !== 'number') continue;
        const scale = scales?.[index];
        const scaled =
          scale && typeof scale === 'object' && !Array.isArray(scale)
            ? [
                Number((scale as { x?: number }).x ?? 1),
                Number((scale as { y?: number }).y ?? 1),
                Number((scale as { z?: number }).z ?? 1),
              ] as Vec3Tuple
            : node.size ?? [1, 1, 1];
        const colorNumber = colors ? Number(colors[index]) : Number.NaN;
        items.push({
          id: `${node.id}:${index}`,
          shape: node.shape ?? 'box',
          position: [vector.x, vector.y, Number(vector.z ?? 0)],
          rotation: [0, 0, 0],
          scale: scaled,
          color: Number.isFinite(colorNumber) ? colorFromNumber(colorNumber) : node.color ?? DEFAULT_COLORS.box,
          opacity: node.opacity ?? 1,
        });
      }
      continue;
    }

    if (node.type === 'grid') {
      const values = readList(reader, node.values);
      if (!values) continue;
      const cells = node.width * node.depth;
      for (let index = 0; index < Math.min(cells, values.length); index += 1) {
        const raw = Number(values[index]);
        if (!Number.isFinite(raw) || raw <= 0) continue;
        const column = index % node.width;
        const row = Math.floor(index / node.width);
        const palette = node.palette;
        if (node.axis === 'xy') {
          items.push({
            id: `${node.id}:${index}`,
            shape: 'box',
            position: [
              (column - (node.width - 1) / 2) * node.cell,
              (row - (node.depth - 1) / 2) * node.cell,
              0,
            ],
            rotation: [0, 0, 0],
            scale: [node.cell * 0.96, node.cell * 0.96, node.cell * 0.96],
            color: palette[Math.min(palette.length - 1, Math.max(0, Math.round(raw) - 1))],
            opacity: 1,
          });
          continue;
        }
        const height = raw * node.cell;
        items.push({
          id: `${node.id}:${index}`,
          shape: 'box',
          position: [
            (column - (node.width - 1) / 2) * node.cell,
            node.base + height / 2,
            (row - (node.depth - 1) / 2) * node.cell,
          ],
          rotation: [0, 0, 0],
          scale: [node.cell, height, node.cell],
          color:
            palette[Math.min(palette.length - 1, Math.max(0, Math.floor(raw / 2)))],
          opacity: 1,
        });
      }
      continue;
    }

    const visible = readNum(reader, `vis_${node.id}`);
    if (visible !== null && visible <= 0) continue;
    const position = readVec(reader, `pos_${node.id}`) ?? node.position ?? [0, 0, 0];
    const scale = readVec(reader, `tam_${node.id}`) ?? node.size ?? [1, 1, 1];
    const colorNumber = readNum(reader, `cor_${node.id}`);
    items.push({
      id: node.id,
      shape: node.shape ?? 'box',
      position,
      rotation: node.rotation ?? [0, 0, 0],
      scale,
      color: colorNumber !== null ? colorFromNumber(colorNumber) : node.color ?? DEFAULT_COLORS.box,
      opacity: node.opacity ?? 1,
    });
  }

  const cameraPosition = readVec(reader, 'camera_pos') ?? spec.camera.position ?? [0, 6, 12];
  const camera: CameraState = {
    mode: spec.view === '2d' ? 'ortho' : spec.camera.mode ?? 'perspective',
    position: cameraPosition,
    yaw: readNum(reader, 'camera_yaw') ?? 0,
    pitch: readNum(reader, 'camera_pitch') ?? 0,
    fov: readNum(reader, 'camera_fov') ?? spec.camera.fov ?? 60,
    size: readNum(reader, 'camera_size') ?? spec.camera.size ?? 18,
    background: spec.camera.background ?? '#0b1220',
  };

  const hud: HudState = {
    pontos: readNum(reader, 'hud_pontos') ?? 0,
    vidas: readNum(reader, 'hud_vidas') ?? 0,
    estado: readNum(reader, 'hud_estado') ?? 0,
    texto: typeof reader.readGlobal('hud_texto') === 'string' ? String(reader.readGlobal('hud_texto')) : '',
  };

  return { items, camera, hud };
}
