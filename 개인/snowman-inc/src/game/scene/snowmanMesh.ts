/** 눈사람 데이터 → Three.js 그룹 (눈덩이 + 파츠) */
import * as THREE from 'three';
import type { SnowTypeId, Snowman } from '../types';
import { SNOW_TYPES } from '../economy';
import { layoutStack } from '../grading';
import { attachParts } from './parts';
import { mat, mesh } from './helpers';

function snowMaterial(id: SnowTypeId): THREE.MeshStandardMaterial {
  const spec = SNOW_TYPES[id];
  switch (id) {
    case 'glacier':
      return mat(spec.color, { roughness: 0.2, metalness: 0.1, emissive: 0x2f6fb5, emissiveIntensity: 0.25 });
    case 'firstSnow':
      return mat(spec.color, { roughness: 0.95, emissive: 0xffffff, emissiveIntensity: 0.08 });
    case 'sleet':
      return mat(spec.color, { roughness: 0.35, transparent: true, opacity: 0.88 });
    case 'dirty':
      return mat(spec.color, { roughness: 1 });
    default:
      return mat(spec.color, { roughness: 0.9 });
  }
}

/**
 * 바닥 중심이 (0,0,0) 인 눈사람.
 * 직속 자식 = 눈덩이(userData.ball, r, node, baseRough) + 파츠(userData.part, node).
 * 조립 · 붕괴 · 녹는 연출이 이 표시를 보고 자식을 따로 움직인다.
 */
export function buildSnowmanMesh(snowman: Snowman): THREE.Group {
  const g = new THREE.Group();
  const nodes = layoutStack(snowman.balls);
  snowman.balls.forEach((b, i) => {
    const n = nodes[i];
    const material = snowMaterial(b.snow);
    const ball = mesh(new THREE.SphereGeometry(n.r, 32, 24), material, n.x, n.y, 0);
    ball.userData.ball = true;
    ball.userData.r = n.r;
    ball.userData.node = i;
    ball.userData.baseRough = material.roughness;
    g.add(ball);
  });
  attachParts(g, snowman, nodes);
  return g;
}
