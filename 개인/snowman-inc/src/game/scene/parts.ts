/** 눈사람 파츠를 절차적 지오메트리로 만들어 붙이기. 앞쪽은 +z */
import * as THREE from 'three';
import type { PartId, PartSlot, Snowman } from '../types';
import type { StackNode } from '../grading';
import { mat, mesh } from './helpers';

/** 구 표면 위 (dx, dy) 지점의 z 좌표 */
function surfaceZ(n: StackNode, dx: number, dy: number): number {
  return Math.sqrt(Math.max(0, n.r * n.r - dx * dx - dy * dy));
}

function carrot(h: StackNode, s: number): THREE.Object3D {
  const len = 0.42 * s;
  const cone = mesh(new THREE.ConeGeometry(0.075 * s, len, 14), mat(0xff7a1a, { roughness: 0.6 }));
  cone.rotation.x = Math.PI / 2;
  cone.position.set(h.x, h.y, h.r * 0.92 + len / 2);
  return cone;
}

function eyes(h: StackNode, s: number, kind: 'coal' | 'button'): THREE.Object3D {
  const g = new THREE.Group();
  for (const side of [-1, 1]) {
    const dx = 0.15 * s * side;
    const dy = 0.12 * s;
    const z = surfaceZ(h, dx, dy);
    if (kind === 'coal') {
      g.add(mesh(new THREE.SphereGeometry(0.055 * s, 10, 8), mat(0x1b1b1b, { roughness: 1 }), h.x + dx, h.y + dy, z));
    } else {
      const b = mesh(new THREE.CylinderGeometry(0.06 * s, 0.06 * s, 0.03 * s, 18), mat(0x2d6cdf, { roughness: 0.4 }), h.x + dx, h.y + dy, z);
      b.rotation.x = Math.PI / 2;
      g.add(b);
    }
  }
  return g;
}

function arms(b: StackNode): THREE.Object3D {
  const g = new THREE.Group();
  const sb = b.r / 0.6;
  const wood = mat(0x6b4423, { roughness: 1 });
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    const len = b.r * 1.3;
    arm.add(mesh(new THREE.CylinderGeometry(0.03 * sb, 0.05 * sb, len, 6), wood, 0, len / 2, 0));
    const tl = len * 0.32;
    const twig = mesh(new THREE.CylinderGeometry(0.015 * sb, 0.025 * sb, tl, 5), wood);
    twig.rotation.z = 0.7;
    twig.position.set(-Math.sin(0.7) * (tl / 2), len * 0.68 + Math.cos(0.7) * (tl / 2), 0);
    arm.add(twig);
    arm.position.set(b.x + side * b.r * 0.8, b.y + b.r * 0.25, 0);
    arm.rotation.z = -side * 1.0;
    if (side < 0) arm.scale.x = -1;
    g.add(arm);
  }
  return g;
}

function scarf(h: StackNode, s: number): THREE.Object3D {
  const g = new THREE.Group();
  const red = mat(0xd63031, { roughness: 0.9 });
  const y = h.y - h.r * 0.75;
  const ring = mesh(new THREE.TorusGeometry(h.r * 0.8, 0.09 * s, 10, 28), red, h.x, y, 0);
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const tail = mesh(new THREE.BoxGeometry(0.15 * s, 0.45 * s, 0.06 * s), red, h.x + h.r * 0.35, y - 0.22 * s, h.r * 0.78);
  tail.rotation.z = 0.15;
  g.add(tail);
  const stripe = mesh(new THREE.BoxGeometry(0.155 * s, 0.05 * s, 0.065 * s), mat(0xffffff), h.x + h.r * 0.33, y - 0.32 * s, h.r * 0.78);
  stripe.rotation.z = 0.15;
  g.add(stripe);
  return g;
}

function sunglasses(h: StackNode, s: number): THREE.Object3D {
  const g = new THREE.Group();
  const glass = mat(0x111111, { roughness: 0.15, metalness: 0.6 });
  const dy = 0.12 * s;
  for (const side of [-1, 1]) {
    const dx = 0.15 * s * side;
    g.add(mesh(new THREE.BoxGeometry(0.19 * s, 0.12 * s, 0.03 * s), glass, h.x + dx, h.y + dy, surfaceZ(h, dx, dy) + 0.05 * s));
  }
  g.add(mesh(new THREE.BoxGeometry(0.12 * s, 0.025 * s, 0.03 * s), glass, h.x, h.y + dy + 0.03 * s, surfaceZ(h, 0, dy) + 0.05 * s));
  return g;
}

function santaHat(h: StackNode, s: number): THREE.Object3D {
  const g = new THREE.Group();
  const brim = mesh(new THREE.TorusGeometry(h.r * 0.74, 0.1 * s, 10, 28), mat(0xffffff, { roughness: 1 }));
  brim.rotation.x = Math.PI / 2;
  g.add(brim);
  g.add(mesh(new THREE.ConeGeometry(h.r * 0.78, h.r * 1.5, 24), mat(0xc0392b), 0, h.r * 0.75, 0));
  g.add(mesh(new THREE.SphereGeometry(0.1 * s, 12, 10), mat(0xffffff, { roughness: 1 }), 0, h.r * 1.5, 0));
  g.position.set(h.x, h.y + h.r * 0.62, 0);
  g.rotation.z = -0.18;
  return g;
}

function broom(b: StackNode): THREE.Object3D {
  const g = new THREE.Group();
  const sb = b.r / 0.6;
  const len = 2.0 * sb;
  g.add(mesh(new THREE.CylinderGeometry(0.035 * sb, 0.035 * sb, len, 8), mat(0x8d5a2b), 0, 0, 0));
  g.add(mesh(new THREE.ConeGeometry(0.24 * sb, 0.55 * sb, 14), mat(0xd9b45a, { roughness: 1 }), 0, -len / 2 - 0.1 * sb, 0));
  g.position.set(b.x + b.r * 1.5, b.y + 0.15 * sb, 0.25 * sb);
  g.rotation.z = 0.15;
  return g;
}

export function createPart(id: PartId, head: StackNode, body: StackNode): THREE.Object3D {
  const s = head.r / 0.4;
  switch (id) {
    case 'carrot':
      return carrot(head, s);
    case 'coal':
      return eyes(head, s, 'coal');
    case 'button':
      return eyes(head, s, 'button');
    case 'branch':
      return arms(body);
    case 'scarf':
      return scarf(head, s);
    case 'sunglasses':
      return sunglasses(head, s);
    case 'santaHat':
      return santaHat(head, s);
    case 'broom':
      return broom(body);
  }
}

/** 팔 · 손 파츠는 몸통 눈덩이에, 나머지는 머리 눈덩이에 붙음 */
export function partNodeIndex(id: PartId, nodeCount: number): number {
  const head = nodeCount - 1;
  const body = Math.max(0, nodeCount - 2);
  return id === 'branch' || id === 'broom' ? body : head;
}

export function headAndBody(nodes: StackNode[]): { head: StackNode; body: StackNode } {
  const head = nodes[nodes.length - 1];
  const body = nodes.length >= 2 ? nodes[nodes.length - 2] : head;
  return { head, body };
}

/** userData.part = 파츠 id, userData.node = 붙은 눈덩이 번호 (붕괴 · 드래그에서 씀) */
export function attachParts(group: THREE.Group, snowman: Snowman, nodes: StackNode[]): void {
  if (nodes.length === 0) return;
  const { head, body } = headAndBody(nodes);
  for (const p of snowman.parts) {
    const obj = createPart(p, head, body);
    obj.userData.part = p;
    obj.userData.node = partNodeIndex(p, nodes.length);
    group.add(obj);
  }
}

/** 자리(slot)마다 파츠가 붙는 기준점 — 눈사람 로컬 좌표. 팔은 양쪽 두 점 */
export function slotAnchors(slot: PartSlot, head: StackNode, body: StackNode): THREE.Vector3[] {
  const s = head.r / 0.4;
  switch (slot) {
    case 'nose':
      return [new THREE.Vector3(head.x, head.y, head.r + 0.12 * s)];
    case 'eyes':
      return [new THREE.Vector3(head.x, head.y + 0.12 * s, head.r * 0.95)];
    case 'face':
      return [new THREE.Vector3(head.x, head.y + 0.12 * s, head.r + 0.05 * s)];
    case 'neck':
      return [new THREE.Vector3(head.x, head.y - head.r * 0.75, head.r * 0.85)];
    case 'head':
      return [new THREE.Vector3(head.x, head.y + head.r * 1.15, 0)];
    case 'arms':
      return [-1, 1].map((side) => new THREE.Vector3(body.x + side * body.r * 1.25, body.y + body.r * 0.55, 0));
    case 'hand':
      return [new THREE.Vector3(body.x + body.r * 1.5, body.y + body.r * 0.2, 0.25 * (body.r / 0.6))];
  }
}

/** 미리보기용 반투명 파츠 (재질을 복제해서 바꿈) */
export function makeGhost(obj: THREE.Object3D): THREE.Object3D {
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = false;
    const src = o.material instanceof THREE.MeshStandardMaterial ? o.material : null;
    const ghost = new THREE.MeshStandardMaterial({
      color: src ? src.color : new THREE.Color(0xffffff),
      emissive: 0x66ccff,
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    o.material = ghost;
  });
  obj.userData.ghost = true;
  return obj;
}
