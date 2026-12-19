/** 무대: 눈밭 · 가게 벽 · 작업대 · 진열 부스 · 그늘막 · 냉동 부스 · 가로등 */
import * as THREE from 'three';
import { mat, mesh, textTexture } from './helpers';

export const BENCH_POS = new THREE.Vector3(-4.4, 0, 0.4);
export const BENCH_TOP = 0.95;
export const BENCH_SIZE = { w: 2.6, d: 1.8 };

export const SLOT_POSITIONS = [new THREE.Vector3(0, 0, 0.2), new THREE.Vector3(2.7, 0, 0.2), new THREE.Vector3(5.4, 0, 0.2)];
export const PEDESTAL_TOP = 0.45;
export const DISPLAY_SCALE = 0.62;

function pineTree(x: number, z: number, s: number): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.6 * s, 8), mat(0x5b3a1e), 0, 0.3 * s, 0));
  const green = mat(0x1f6f4a, { roughness: 0.9 });
  const white = mat(0xffffff, { roughness: 1 });
  for (let i = 0; i < 3; i++) {
    const r = (1.0 - i * 0.25) * s;
    const y = (0.9 + i * 0.6) * s;
    g.add(mesh(new THREE.ConeGeometry(r, 1.0 * s, 10), green, 0, y, 0));
    g.add(mesh(new THREE.ConeGeometry(r * 0.45, 0.35 * s, 10), white, 0, y + 0.36 * s, 0));
  }
  g.position.set(x, 0, z);
  return g;
}

export function createGround(): THREE.Group {
  const g = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), mat(0xf3f7fc, { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  g.add(ground);

  const mound = mat(0xffffff, { roughness: 1 });
  const mounds: [number, number, number][] = [
    [-9, 4, 1.2],
    [10, 5, 1.5],
    [-11, -4, 2],
    [12, -3, 1.8],
    [3, 8, 0.9],
  ];
  for (const [x, z, r] of mounds) {
    const m = mesh(new THREE.SphereGeometry(r, 20, 12), mound, x, -r * 0.55, z);
    g.add(m);
  }
  const trees: [number, number, number][] = [
    [-9.5, -3, 1.3],
    [-11, 1, 1],
    [10.5, -2.5, 1.4],
    [12, 2, 1.1],
    [-7, 7, 0.9],
    [9, 8, 1.2],
  ];
  for (const [x, z, s] of trees) g.add(pineTree(x, z, s));
  return g;
}

/** 가게 뒤 벽 · 지붕 · 간판 · 꼬마전구 */
export function createShopBackdrop(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0x8b5a3c, { roughness: 0.9 });
  g.add(mesh(new THREE.BoxGeometry(16, 4.2, 0.4), wood, 0.6, 2.1, -2.9));
  const roof = mesh(new THREE.BoxGeometry(17, 0.35, 2.2), mat(0x7a2e2e), 0.6, 4.35, -2.2);
  roof.rotation.x = 0.18;
  g.add(roof);
  g.add(mesh(new THREE.BoxGeometry(17.2, 0.3, 2.3), mat(0xffffff, { roughness: 1 }), 0.6, 4.6, -2.3));

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 1.25),
    new THREE.MeshStandardMaterial({ map: textTexture(['SNOWMAN INC.', '눈사람 공방'], '#1f3b70', '#ffffff'), roughness: 0.6 }),
  );
  sign.position.set(2.7, 3.45, -2.68);
  g.add(sign);

  const colors = [0xff4d4d, 0xffd23f, 0x3ddc97, 0x4da6ff];
  for (let i = 0; i < 26; i++) {
    const x = -7 + i * 0.62;
    const y = 4.0 - Math.sin((i / 25) * Math.PI * 4) ** 2 * 0.18;
    const c = colors[i % colors.length];
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), mat(c, { emissive: c, emissiveIntensity: 1.4 }));
    bulb.position.set(x, y, -2.62);
    g.add(bulb);
  }
  return g;
}

export function createWorkbench(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0xa86b3c, { roughness: 0.8 });
  g.add(mesh(new THREE.BoxGeometry(BENCH_SIZE.w, 0.15, BENCH_SIZE.d), wood, 0, BENCH_TOP - 0.075, 0));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      g.add(mesh(new THREE.BoxGeometry(0.14, BENCH_TOP - 0.15, 0.14), wood, sx * 1.15, (BENCH_TOP - 0.15) / 2, sz * 0.75));
  // 공구: 눈삽
  const shovel = new THREE.Group();
  shovel.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), mat(0x6b4423), 0, 0.6, 0));
  shovel.add(mesh(new THREE.BoxGeometry(0.35, 0.4, 0.04), mat(0x3a78c9, { metalness: 0.3 }), 0, 0.05, 0));
  shovel.position.set(1.55, 0.15, 0.6);
  shovel.rotation.z = -0.25;
  g.add(shovel);
  g.position.copy(BENCH_POS);
  return g;
}

export function createBooth(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(8.2, 0.1, 2.4), mat(0x6d4c3d), 2.7, 0.05, 0.2));
  const ped = mat(0xdfe9f5, { roughness: 0.5 });
  const trim = mat(0xc0392b);
  SLOT_POSITIONS.forEach((p, i) => {
    g.add(mesh(new THREE.CylinderGeometry(0.95, 1.0, PEDESTAL_TOP - 0.1, 28), ped, p.x, 0.1 + (PEDESTAL_TOP - 0.1) / 2, p.z));
    const ring = mesh(new THREE.TorusGeometry(0.97, 0.04, 8, 32), trim, p.x, PEDESTAL_TOP, p.z);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.3),
      new THREE.MeshStandardMaterial({ map: textTexture([`${i + 1}`], '#fff7e6', '#7a2e2e', 128, 80) }),
    );
    tag.position.set(p.x, 0.27, p.z + 1.02);
    g.add(tag);
  });
  return g;
}

/** 줄무늬 그늘막 */
export function createShade(): THREE.Group {
  const g = new THREE.Group();
  const pole = mat(0x555555, { metalness: 0.5, roughness: 0.4 });
  for (const x of [-1.3, 6.7])
    for (const z of [-1.0, 1.6]) g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 8), pole, x, 1.8, z));
  const red = mat(0xe74c3c);
  const white = mat(0xffffff);
  for (let i = 0; i < 10; i++) {
    const stripe = mesh(new THREE.BoxGeometry(0.8, 0.06, 2.9), i % 2 ? white : red, -1.0 + i * 0.8, 3.62, 0.3);
    stripe.rotation.x = -0.12;
    g.add(stripe);
  }
  return g;
}

/** 진열대마다 얼음 유리 상자 + 냉각기 */
export function createFreezer(): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({
    color: 0xaee3ff,
    transparent: true,
    opacity: 0.18,
    roughness: 0.05,
    metalness: 0.1,
    depthWrite: false,
  });
  const frame = mat(0x9fb6c8, { metalness: 0.6, roughness: 0.3 });
  for (const p of SLOT_POSITIONS) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.9, 2.1), glass);
    box.position.set(p.x, PEDESTAL_TOP + 1.45, p.z);
    g.add(box);
    g.add(mesh(new THREE.BoxGeometry(2.2, 0.18, 2.2), frame, p.x, PEDESTAL_TOP + 2.95, p.z));
    const fan = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 16), mat(0x2f6fb5, { emissive: 0x1d5fbf, emissiveIntensity: 0.6 }), p.x, PEDESTAL_TOP + 3.08, p.z);
    g.add(fan);
  }
  return g;
}

export function createLamp(): { group: THREE.Group; light: THREE.PointLight } {
  const g = new THREE.Group();
  const iron = mat(0x2d2d2d, { metalness: 0.6, roughness: 0.4 });
  g.add(mesh(new THREE.CylinderGeometry(0.07, 0.1, 3.4, 8), iron, 0, 1.7, 0));
  g.add(mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), mat(0xfff2c4, { emissive: 0xffd27a, emissiveIntensity: 1 }), 0, 3.5, 0));
  const light = new THREE.PointLight(0xffd8a0, 0, 14, 1.6);
  light.position.set(0, 3.4, 0.2);
  light.castShadow = false;
  g.add(light);
  g.position.set(7.3, 0, 2.1); // 진열대 오른쪽 — 작업대 · 온도계 시야를 가리지 않는 자리
  return { group: g, light };
}
