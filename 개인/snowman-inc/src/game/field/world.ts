/** 필드 모드 배경: 눈 덮인 오솔길, 나무, 불 켜진 공방(히터 · 판매대 · 연탄 통), 노인 */
import * as THREE from 'three';
import { mat, mesh, textTexture } from '../scene/helpers';
import { createCustomer } from '../scene/characters';
import { mulberry32 } from '../util';

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number }

// ── 배치 (월드 좌표, m) ─────────────────────────────
export const FIELD_BOUNDS = { minX: -30, minZ: -38, size: 68 };
export const SHOP = { minX: -4, maxX: 4, minZ: -36, maxZ: -28, doorHalf: 1.1, height: 3 };
export const DOOR = new THREE.Vector3(0, 0, SHOP.maxZ);
export const HEATER = new THREE.Vector3(0, 0, -35.2);
export const SELL_SPOT = new THREE.Vector3(2.4, 0, -30.4);
export const SELL_RADIUS = 1.1;
export const COAL_BUCKET = new THREE.Vector3(-2.9, 0, -29.2);
export const ELDER_DOOR = new THREE.Vector3(1.9, 0, -26.9);
export const ELDER_INSIDE = new THREE.Vector3(-2.3, 0, -33.2);
export const pathX = (z: number): number => Math.sin(z * 0.08) * 3;
export const START = new THREE.Vector3(pathX(26), 0, 26);

export const insideShop = (x: number, z: number, pad = 0): boolean =>
  x > SHOP.minX - pad && x < SHOP.maxX + pad && z > SHOP.minZ - pad && z < SHOP.maxZ + pad;
export const onPath = (x: number, z: number): boolean => z > SHOP.maxZ - 0.2 && z < 29.5 && Math.abs(x - pathX(z)) < 0.8;

const T = 0.3;
export const COLLIDERS: Box[] = [
  { minX: SHOP.minX - T, maxX: SHOP.maxX + T, minZ: SHOP.minZ - T, maxZ: SHOP.minZ },
  { minX: SHOP.minX - T, maxX: SHOP.minX, minZ: SHOP.minZ - T, maxZ: SHOP.maxZ + T },
  { minX: SHOP.maxX, maxX: SHOP.maxX + T, minZ: SHOP.minZ - T, maxZ: SHOP.maxZ + T },
  { minX: SHOP.minX - T, maxX: -SHOP.doorHalf, minZ: SHOP.maxZ, maxZ: SHOP.maxZ + T },
  { minX: SHOP.doorHalf, maxX: SHOP.maxX + T, minZ: SHOP.maxZ, maxZ: SHOP.maxZ + T },
  { minX: HEATER.x - 0.7, maxX: HEATER.x + 0.7, minZ: HEATER.z - 0.6, maxZ: HEATER.z + 0.5 }, // 히터
  { minX: 3.0, maxX: 3.95, minZ: -31.4, maxZ: -29.4 },                                     // 판매대
];

function tree(rng: () => number): THREE.Group {
  const g = new THREE.Group();
  const h = 2.6 + rng() * 2.2;
  g.add(mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.7, 8), mat(0x5b3a24), 0, 0.35, 0));
  const green = mat(0x2f5d46, { roughness: 1 });
  const white = mat(0xf2f6fb, { roughness: 1 });
  for (let i = 0; i < 3; i++) {
    const r = (1.1 - i * 0.28) * (h / 3.6);
    const y = 0.7 + i * h * 0.24;
    g.add(mesh(new THREE.ConeGeometry(r, h * 0.42, 9), green, 0, y + h * 0.2, 0));
    g.add(mesh(new THREE.ConeGeometry(r * 0.55, h * 0.16, 9), white, 0, y + h * 0.37, 0));
  }
  return g;
}

function workshop(): THREE.Group {
  const g = new THREE.Group();
  const wall = mat(0x8a5a3c, { roughness: 0.9 });
  const H = SHOP.height;
  for (const b of COLLIDERS.slice(0, 5)) {
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    g.add(mesh(new THREE.BoxGeometry(w, H, d), wall, (b.minX + b.maxX) / 2, H / 2, (b.minZ + b.maxZ) / 2));
  }
  // 문 위 벽
  g.add(mesh(new THREE.BoxGeometry(SHOP.doorHalf * 2, 0.8, T), wall, 0, H - 0.4, SHOP.maxZ + T / 2));
  // 지붕 (눈 덮임)
  const roof = mesh(new THREE.ConeGeometry(6.6, 2.4, 4), mat(0x6b3b2a), 0, H + 1.2, (SHOP.minZ + SHOP.maxZ) / 2);
  roof.rotation.y = Math.PI / 4;
  g.add(roof);
  const roofSnow = mesh(new THREE.ConeGeometry(5.2, 1.3, 4), mat(0xf4f8fc, { roughness: 1 }), 0, H + 1.85, (SHOP.minZ + SHOP.maxZ) / 2);
  roofSnow.rotation.y = Math.PI / 4;
  g.add(roofSnow);
  // 나무 바닥
  const floor = mesh(new THREE.BoxGeometry(8, 0.04, 8), mat(0x7a5436, { roughness: 0.95 }), 0, 0.02, (SHOP.minZ + SHOP.maxZ) / 2);
  g.add(floor);
  // 불 켜진 창문 (앞 · 옆)
  const glow = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffb84d, emissiveIntensity: 1.6 });
  for (const x of [-2.6, 2.6]) g.add(mesh(new THREE.PlaneGeometry(1.2, 0.9), glow, x, 1.7, SHOP.maxZ + T + 0.01));
  for (const side of [-1, 1]) {
    const win = mesh(new THREE.PlaneGeometry(1.4, 0.9), glow, side * (SHOP.maxX + T + 0.01), 1.7, -32);
    win.rotation.y = side * Math.PI / 2;
    g.add(win);
  }
  // 간판
  const sign = mesh(new THREE.PlaneGeometry(2.4, 0.6), new THREE.MeshStandardMaterial({ map: textTexture(['눈사람 공방'], '#3a2416', '#ffe6b0', 512, 128), emissive: 0x332211 }), 0, H - 0.4, SHOP.maxZ + T + 0.03); // 문 위 벽 한가운데 (지붕 처마 아래)
  g.add(sign);
  // 따뜻한 빛
  const inner = new THREE.PointLight(0xffb066, 30, 14, 1.6);
  inner.position.set(0, 2.4, -31.5);
  g.add(inner);
  const porch = new THREE.PointLight(0xffc07a, 12, 9, 1.8);
  porch.position.set(0, 2.5, SHOP.maxZ + 1.2);
  g.add(porch);
  // 히터 (난로)
  g.add(mesh(new THREE.BoxGeometry(1.3, 1.1, 0.9), mat(0x2b2b30, { metalness: 0.4 }), HEATER.x, 0.55, HEATER.z));
  g.add(mesh(new THREE.PlaneGeometry(0.8, 0.45), new THREE.MeshStandardMaterial({ color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 2.2 }), HEATER.x, 0.5, HEATER.z + 0.46));
  g.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 2, 10), mat(0x3a3a40), HEATER.x, 2, HEATER.z - 0.2));
  const fire = new THREE.PointLight(0xff7a30, 10, 6, 1.5);
  fire.position.set(HEATER.x, 0.8, HEATER.z + 0.9);
  g.add(fire);
  // 판매대 + 판매 자리 깔개
  g.add(mesh(new THREE.BoxGeometry(0.95, 1.0, 2.0), mat(0xb07a4a), 3.48, 0.5, -30.4));
  const counterSign = mesh(new THREE.PlaneGeometry(1.2, 0.4), new THREE.MeshStandardMaterial({ map: textTexture(['판매대'], '#fff4dc', '#7a3b1c', 256, 96) }), 2.99, 1.35, -30.4);
  counterSign.rotation.y = -Math.PI / 2;
  g.add(counterSign);
  const rug = mesh(new THREE.CircleGeometry(SELL_RADIUS, 32), mat(0x3b6fb5, { roughness: 1 }), SELL_SPOT.x, 0.05, SELL_SPOT.z);
  rug.rotation.x = -Math.PI / 2;
  g.add(rug);
  // 연탄 통
  g.add(mesh(new THREE.CylinderGeometry(0.32, 0.28, 0.5, 14), mat(0x6d4c35), COAL_BUCKET.x, 0.25, COAL_BUCKET.z));
  for (let i = 0; i < 6; i++) g.add(mesh(new THREE.SphereGeometry(0.08, 8, 6), mat(0x1b1b1e), COAL_BUCKET.x + Math.cos(i) * 0.14, 0.52, COAL_BUCKET.z + Math.sin(i) * 0.14));
  return g;
}

/** 노인: 기존 손님 모델에 흰 수염 · 지팡이를 더함 */
export function createElder(): THREE.Group {
  const g = createCustomer(11);
  const beard = mesh(new THREE.ConeGeometry(0.2, 0.42, 12), mat(0xeeeeee, { roughness: 1 }), 0, 1.47, 0.2);
  beard.rotation.x = Math.PI;
  g.add(beard);
  for (const side of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.03), mat(0xeeeeee), side * 0.09, 1.83, 0.25));
  const cane = mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.1, 8), mat(0x5b3a24), 0.5, 0.55, 0.15);
  cane.rotation.z = 0.12;
  g.add(cane);
  return g;
}

export function createWorld(): THREE.Group {
  const g = new THREE.Group();
  g.add(workshop());
  const rng = mulberry32(7);
  const tf = FIELD_BOUNDS;
  let placed = 0;
  for (let n = 0; n < 400 && placed < 70; n++) {
    const x = tf.minX + rng() * tf.size, z = tf.minZ + rng() * tf.size;
    const nearPath = Math.abs(x - pathX(z)) < 3.2 && z > -27;
    if (nearPath || insideShop(x, z, 4) || (z > -27 && z < 20 && Math.abs(x) < 9 && rng() < 0.85)) continue;
    const t = tree(rng);
    t.position.set(x, 0, z);
    g.add(t);
    placed++;
  }
  // 오솔길 가로등
  const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc860, emissiveIntensity: 1.5 });
  for (const z of [18, 6, -6, -18]) {
    const x = pathX(z) + 1.3;
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.2, 8), mat(0x2b2b30), x, 1.1, z));
    g.add(mesh(new THREE.SphereGeometry(0.16, 12, 10), lampMat, x, 2.3, z));
  }
  return g;
}
