/**
 * BACKEND WEBGL (three.js) — backend 3D principal desta fase.
 *
 * Um único `InstancedMesh` por grupo de pontos/grade: as draw calls e os
 * triângulos reportados vêm de `renderer.info.render`, medidos pelo próprio
 * WebGL, não calculados por nós.
 *
 * A câmera é controlada pelo estado de cena (globais `camera_*` do código
 * Bubble). Em 2D a projeção é ortográfica; em 3D, perspectiva com yaw/pitch.
 */

import * as THREE from 'three';
import type { FrameState, SceneSpec, ShapeKind, Vec3Tuple } from '../contract';
import { EMPTY_STATS, type BackendStats, type GraphicsBackend } from './types';

interface InstanceGroup {
  mesh: THREE.InstancedMesh;
  capacity: number;
}

const UNIT: Record<ShapeKind, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  sphere: () => new THREE.SphereGeometry(0.5, 16, 12),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 16),
  cone: () => new THREE.ConeGeometry(0.5, 1, 16),
  plane: () => {
    const geometry = new THREE.PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  },
};

export class WebGLBackend implements GraphicsBackend {
  readonly id = 'webgl' as const;
  readonly name = 'WebGL (three.js)';
  readonly available = true;

  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private perspective: THREE.PerspectiveCamera | null = null;
  private orthographic: THREE.OrthographicCamera | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private width = 1;
  private height = 1;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly singles = new Map<string, THREE.Mesh>();
  private readonly groups = new Map<string, InstanceGroup>();
  private readonly dummy = new THREE.Object3D();

  async init(canvas: HTMLCanvasElement): Promise<void> {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b1220');

    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x33415c, 1.15);
    this.scene.add(hemisphere);
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(6, 12, 8);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0x88aaff, 0.45);
    fill.position.set(-8, 6, -6);
    this.scene.add(fill);

    this.perspective = new THREE.PerspectiveCamera(60, 1, 0.05, 400);
    this.perspective.position.set(0, 6, 12);
    this.orthographic = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    this.orthographic.position.set(0, 0, 40);

    this.resize(this.width, this.height);
  }

  setScene(spec: SceneSpec): void {
    const scene = this.scene;
    if (!scene) return;
    this.clearScene();

    for (const node of spec.objects) {
      if (node.type === 'points' || node.type === 'grid') {
        const capacity =
          node.type === 'points'
            ? node.capacity ?? 128
            : Math.min(512, node.width * node.depth);
        const shape: ShapeKind = node.type === 'points' ? node.shape ?? 'box' : 'box';
        const color = node.type === 'points' ? node.color ?? '#8aa2c8' : node.palette[0];
        const geometry = UNIT[shape]();
        const material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(color),
          roughness: 0.75,
          metalness: 0.05,
          transparent: (node.opacity ?? 1) < 1,
          opacity: node.opacity ?? 1,
        });
        this.geometries.push(geometry);
        this.materials.push(material);
        const mesh = new THREE.InstancedMesh(geometry, material, capacity);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.count = 0;
        mesh.frustumCulled = false;
        if (node.type === 'points') {
          // Cor por instância é opcional: só aloca quando o grupo a usa.
          const colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
          mesh.instanceColor = colors;
          mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
        }
        scene.add(mesh);
        this.groups.set(node.id, { mesh, capacity });
        continue;
      }

      const geometry = UNIT[node.shape ?? 'box']();
      const material = new THREE.MeshStandardMaterial({
        color: new THREE.Color(node.color ?? '#8aa2c8'),
        roughness: 0.7,
        metalness: 0.08,
        transparent: (node.opacity ?? 1) < 1,
        opacity: node.opacity ?? 1,
      });
      this.geometries.push(geometry);
      this.materials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.fromArray(node.position ?? [0, 0, 0]);
      mesh.rotation.fromArray([...(node.rotation ?? [0, 0, 0])]);
      mesh.scale.fromArray(node.size ?? [1, 1, 1]);
      scene.add(mesh);
      this.singles.set(node.id, mesh);
    }
  }

  render(frame: FrameState): BackendStats {
    const renderer = this.renderer;
    const scene = this.scene;
    if (!renderer || !scene) return EMPTY_STATS;

    const background = scene.background;
    if (background instanceof THREE.Color) {
      background.set(frame.camera.background);
    }

    for (const mesh of this.singles.values()) mesh.visible = false;
    for (const group of this.groups.values()) group.mesh.count = 0;

    const counts = new Map<string, number>();
    let objects = 0;

    for (const item of frame.items) {
      const separator = item.id.indexOf(':');
      const groupId = separator === -1 ? null : item.id.slice(0, separator);
      if (groupId) {
        const group = this.groups.get(groupId);
        if (!group) continue;
        const index = counts.get(groupId) ?? 0;
        if (index >= group.capacity) continue;
        this.dummy.position.set(item.position[0], item.position[1], item.position[2]);
        this.dummy.rotation.set(item.rotation[0], item.rotation[1], item.rotation[2]);
        this.dummy.scale.set(item.scale[0], item.scale[1], item.scale[2]);
        this.dummy.updateMatrix();
        group.mesh.setMatrixAt(index, this.dummy.matrix);
        if (group.mesh.instanceColor) {
          const color = new THREE.Color(item.color);
          group.mesh.setColorAt(index, color);
        }
        counts.set(groupId, index + 1);
        group.mesh.count = index + 1;
        group.mesh.instanceMatrix.needsUpdate = true;
        if (group.mesh.instanceColor) group.mesh.instanceColor.needsUpdate = true;
        objects += 1;
        continue;
      }

      const mesh = this.singles.get(item.id);
      if (!mesh) continue;
      mesh.visible = true;
      mesh.position.set(item.position[0], item.position[1], item.position[2]);
      mesh.rotation.set(item.rotation[0], item.rotation[1], item.rotation[2]);
      mesh.scale.set(item.scale[0], item.scale[1], item.scale[2]);
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.color.set(item.color);
      if (material.opacity !== item.opacity) {
        material.opacity = item.opacity;
        material.transparent = item.opacity < 1;
      }
      objects += 1;
    }

    const camera = this.applyCamera(frame);
    renderer.render(scene, camera);
    const info = renderer.info.render;
    return { drawCalls: info.calls, triangles: info.triangles, objects };
  }

  private applyCamera(frame: FrameState): THREE.Camera {
    const perspective = this.perspective;
    const orthographic = this.orthographic;
    if (!perspective || !orthographic) return new THREE.PerspectiveCamera();

    if (frame.camera.mode === 'ortho') {
      const aspect = this.width / Math.max(1, this.height);
      const size = Math.max(1, frame.camera.size);
      const halfHeight = size / 2;
      const halfWidth = halfHeight * aspect;
      orthographic.left = -halfWidth;
      orthographic.right = halfWidth;
      orthographic.top = halfHeight;
      orthographic.bottom = -halfHeight;
      orthographic.position.set(frame.camera.position[0], frame.camera.position[1], 60);
      orthographic.up.set(0, 1, 0);
      orthographic.lookAt(frame.camera.position[0], frame.camera.position[1], 0);
      orthographic.updateProjectionMatrix();
      return orthographic;
    }

    const [x, y, z] = frame.camera.position as Vec3Tuple;
    perspective.position.set(x, y, z);
    perspective.fov = Math.max(20, Math.min(120, frame.camera.fov));
    perspective.aspect = this.width / Math.max(1, this.height);
    perspective.updateProjectionMatrix();
    const yaw = frame.camera.yaw;
    const pitch = Math.max(-1.5, Math.min(1.5, frame.camera.pitch));
    const cosPitch = Math.cos(pitch);
    perspective.up.set(0, 1, 0);
    perspective.lookAt(
      x - Math.sin(yaw) * cosPitch,
      y + Math.sin(pitch),
      z - Math.cos(yaw) * cosPitch,
    );
    return perspective;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    if (!this.renderer) return;
    this.renderer.setSize(this.width, this.height, false);
    if (this.perspective) {
      this.perspective.aspect = this.width / this.height;
      this.perspective.updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.clearScene();
    this.renderer?.dispose();
    this.renderer = null;
    this.scene = null;
    this.perspective = null;
    this.orthographic = null;
    this.canvas = null;
  }

  private clearScene(): void {
    if (this.scene) {
      for (const mesh of this.singles.values()) this.scene.remove(mesh);
      for (const group of this.groups.values()) {
        this.scene.remove(group.mesh);
        group.mesh.dispose();
      }
    }
    this.singles.clear();
    this.groups.clear();
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
