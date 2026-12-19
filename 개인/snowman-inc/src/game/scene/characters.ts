/** 손님 · 빌런 · 방문자 · 알바를 절차적 지오메트리로 만들기. 모두 앞쪽이 +z */
import * as THREE from 'three';
import type { VillainKind, VisitorKind } from '../types';
import { mat, mesh } from './helpers';

const COATS = [0xe74c3c, 0x2e86de, 0x27ae60, 0x8e44ad, 0xf39c12, 0x16a085, 0xd35400];
const SKINS = [0xf2c9a0, 0xe0ac7e, 0xc68642, 0xf7d7b5];

interface PersonStyle {
  coat: number;
  skin: number;
  hat: 'beanie' | 'top' | 'cap';
  hatColor: number;
  scale: number;
}

function person(style: PersonStyle): THREE.Group {
  const g = new THREE.Group();
  const coat = mat(style.coat);
  g.add(mesh(new THREE.CapsuleGeometry(0.34, 0.7, 4, 14), coat, 0, 0.75, 0));
  const skin = mat(style.skin, { roughness: 0.7 });
  g.add(mesh(new THREE.SphereGeometry(0.27, 18, 14), skin, 0, 1.72, 0));
  const dark = mat(0x222222);
  for (const side of [-1, 1]) {
    g.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), dark, side * 0.09, 1.76, 0.25));
    g.add(mesh(new THREE.CapsuleGeometry(0.09, 0.45, 4, 8), coat, side * 0.42, 0.95, 0));
    g.add(mesh(new THREE.CapsuleGeometry(0.1, 0.25, 4, 8), mat(0x333344), side * 0.15, 0.12, 0.02));
  }
  g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), mat(0xe8846b), 0, 1.68, 0.27));
  const scarf = mesh(new THREE.TorusGeometry(0.22, 0.06, 8, 20), mat(0xffffff), 0, 1.45, 0);
  scarf.rotation.x = Math.PI / 2;
  g.add(scarf);

  const hatMat = mat(style.hatColor);
  if (style.hat === 'beanie') {
    g.add(mesh(new THREE.SphereGeometry(0.28, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hatMat, 0, 1.78, 0));
    g.add(mesh(new THREE.SphereGeometry(0.08, 10, 8), mat(0xffffff), 0, 2.08, 0));
  } else if (style.hat === 'top') {
    g.add(mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 24), hatMat, 0, 1.92, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.42, 24), hatMat, 0, 2.14, 0));
  } else {
    g.add(mesh(new THREE.SphereGeometry(0.28, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), hatMat, 0, 1.8, 0));
    const brim = mesh(new THREE.BoxGeometry(0.3, 0.03, 0.25), hatMat, 0, 1.82, 0.28);
    g.add(brim);
  }
  g.scale.setScalar(style.scale);
  return g;
}

export function createCustomer(seed: number): THREE.Group {
  return person({
    coat: COATS[seed % COATS.length],
    skin: SKINS[Math.floor(seed / 7) % SKINS.length],
    hat: 'beanie',
    hatColor: COATS[(seed + 3) % COATS.length],
    scale: 0.9 + ((seed % 5) / 5) * 0.2,
  });
}

function rabbit(): THREE.Group {
  const g = new THREE.Group();
  const fur = mat(0xf1ede6, { roughness: 1 });
  const body = mesh(new THREE.SphereGeometry(0.32, 16, 12), fur, 0, 0.3, 0);
  body.scale.set(1, 0.9, 1.2);
  g.add(body);
  g.add(mesh(new THREE.SphereGeometry(0.22, 16, 12), fur, 0, 0.62, 0.22));
  for (const side of [-1, 1]) {
    const ear = mesh(new THREE.CapsuleGeometry(0.06, 0.32, 4, 8), fur, side * 0.09, 0.95, 0.18);
    ear.rotation.z = side * -0.2;
    g.add(ear);
    g.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(0xd6223b, { emissive: 0x88111f }), side * 0.09, 0.67, 0.4));
  }
  g.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), fur, 0, 0.32, -0.38));
  // 훔친 당근
  const carrot = mesh(new THREE.ConeGeometry(0.05, 0.28, 10), mat(0xff7a1a), 0.08, 0.5, 0.42);
  carrot.rotation.x = Math.PI / 2;
  carrot.rotation.z = 0.5;
  g.add(carrot);
  return g;
}

function elk(): THREE.Group {
  const g = new THREE.Group();
  const fur = mat(0x9c6b43, { roughness: 1 });
  const body = mesh(new THREE.CapsuleGeometry(0.32, 0.8, 4, 12), fur, 0, 0.95, 0);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.04, 0.75, 6), fur, sx * 0.18, 0.38, sz * 0.4));
  const neck = mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.55, 8), fur, 0, 1.35, 0.55);
  neck.rotation.x = 0.5;
  g.add(neck);
  const head = mesh(new THREE.SphereGeometry(0.2, 14, 10), fur, 0, 1.6, 0.75);
  head.scale.set(1, 0.9, 1.3);
  g.add(head);
  // 고라니 송곳니
  for (const side of [-1, 1]) {
    const fang = mesh(new THREE.ConeGeometry(0.025, 0.14, 6), mat(0xffffff), side * 0.07, 1.45, 0.95);
    fang.rotation.x = Math.PI;
    g.add(fang);
    g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0x111111), side * 0.1, 1.68, 0.9));
    const ear = mesh(new THREE.ConeGeometry(0.06, 0.18, 6), fur, side * 0.15, 1.8, 0.68);
    ear.rotation.z = side * -0.5;
    g.add(ear);
  }
  return g;
}

function kid(): THREE.Group {
  const g = person({ coat: 0x2ecc71, skin: 0xf2c9a0, hat: 'cap', hatColor: 0xe74c3c, scale: 0.62 });
  return g;
}

/** 머리 위 빨간 느낌표 + 바닥 경고 고리 (클릭 유도) */
function warningMarker(height: number): THREE.Group {
  const g = new THREE.Group();
  const red = mat(0xff3b30, { emissive: 0xff3b30, emissiveIntensity: 0.8 });
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.03, 0.32, 8), red, 0, height + 0.25, 0));
  g.add(mesh(new THREE.SphereGeometry(0.055, 8, 6), red, 0, height, 0));
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.68, 32),
    new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  g.add(ring);
  return g;
}

export function createVillain(kind: VillainKind): THREE.Group {
  const g = new THREE.Group();
  const body = kind === 'rabbit' ? rabbit() : kind === 'elk' ? elk() : kid();
  g.add(body);
  g.add(warningMarker(kind === 'rabbit' ? 1.35 : kind === 'elk' ? 2.1 : 1.6));
  return g;
}

export function createVisitor(kind: VisitorKind): THREE.Group {
  if (kind === 'appraiser') {
    const g = person({ coat: 0x2c2c38, skin: 0xf2c9a0, hat: 'top', hatColor: 0x111111, scale: 1 });
    const monocle = mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), mat(0xd4af37, { metalness: 0.9, roughness: 0.2 }), 0.09, 1.76, 0.27);
    g.add(monocle);
    return g;
  }
  const g = person({ coat: 0xff2d55, skin: 0xe0ac7e, hat: 'cap', hatColor: 0x111111, scale: 0.95 });
  const cam = new THREE.Group();
  cam.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.18), mat(0x222222)));
  cam.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 12), mat(0x444444), 0, 0, 0.13));
  cam.children[1].rotation.x = Math.PI / 2;
  cam.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), mat(0xff0000, { emissive: 0xff0000 }), 0.1, 0.07, 0.09));
  cam.position.set(0.3, 1.25, 0.4);
  g.add(cam);
  return g;
}

function penguin(): THREE.Group {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 14), mat(0x1c1c28), 0, 0.6, 0));
  const belly = mesh(new THREE.SphereGeometry(0.26, 14, 10), mat(0xffffff), 0, 0.55, 0.1);
  belly.scale.set(0.9, 1.3, 0.8);
  g.add(belly);
  const beak = mesh(new THREE.ConeGeometry(0.06, 0.16, 8), mat(0xffa21f), 0, 0.98, 0.3);
  beak.rotation.x = Math.PI / 2;
  g.add(beak);
  for (const side of [-1, 1]) {
    g.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(0xffffff), side * 0.1, 1.06, 0.25));
    const foot = mesh(new THREE.BoxGeometry(0.14, 0.04, 0.2), mat(0xffa21f), side * 0.12, 0.02, 0.1);
    g.add(foot);
    const wing = mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 8), mat(0x1c1c28), side * 0.33, 0.62, 0);
    wing.rotation.z = side * 0.3;
    g.add(wing);
  }
  // 알바 조끼
  const vest = mesh(new THREE.TorusGeometry(0.29, 0.05, 6, 20), mat(0x2e86de), 0, 0.75, 0);
  vest.rotation.x = Math.PI / 2;
  g.add(vest);
  return g;
}

function rudolph(): THREE.Group {
  const g = elk();
  // 고라니 몸을 빌려 와 뿔과 빨간 코를 붙임
  g.children.forEach((c) => {
    if (c instanceof THREE.Mesh && c.material instanceof THREE.MeshStandardMaterial) {
      const hex = c.material.color.getHex();
      if (hex === 0x9c6b43) c.material.color.set(0x8a5a35);
      if (hex === 0xffffff) c.visible = false; // 루돌프는 송곳니 없음
    }
  });
  const antler = mat(0x5a3a1a);
  for (const side of [-1, 1]) {
    const a = mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.5, 6), antler, side * 0.14, 1.95, 0.7);
    a.rotation.z = side * -0.4;
    g.add(a);
    const b = mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.22, 6), antler, side * 0.27, 2.05, 0.7);
    b.rotation.z = side * 0.6;
    g.add(b);
  }
  g.add(mesh(new THREE.SphereGeometry(0.075, 12, 10), mat(0xff1a1a, { emissive: 0xff1a1a, emissiveIntensity: 1.2 }), 0, 1.6, 1.0));
  return g;
}

export function createStaff(kind: 'penguin' | 'rudolph'): THREE.Group {
  return kind === 'penguin' ? penguin() : rudolph();
}
