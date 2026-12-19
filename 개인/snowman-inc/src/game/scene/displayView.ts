/**
 * 진열대 눈사람
 * - 새로 올라오면 위에서 떨어져 착지
 * - 상태(condition)가 줄면 크기가 줄고 주저앉고 표면이 번들거리며 물웅덩이가 커짐
 * - 기온이 녹는 온도 위면 물방울이 떨어짐 (기온이 높을수록 많이)
 * - 팔리면 반짝, 다 녹으면 물 튀김, 당근을 뺏기면 주황 가루
 */
import * as THREE from 'three';
import type { DisplaySlot, PartId } from '../types';
import { layoutStack } from '../grading';
import type { StackNode } from '../grading';
import { buildSnowmanMesh } from './snowmanMesh';
import { DISPLAY_SCALE, PEDESTAL_TOP, SLOT_POSITIONS } from './booth';
import { clearGroup, mat } from './helpers';
import { MELT_TEMP } from './thermometer';
import type { BurstSystem } from './particles';

interface SlotView {
  root: THREE.Group;
  body: THREE.Group | null;
  puddle: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial> | null;
  nodes: StackNode[];
  sig: string;
  id: number;
  parts: PartId[];
  shown: number;
  target: number;
  dropOffset: number;
  dropVel: number;
  dripAcc: number;
}

export class DisplayView {
  readonly group = new THREE.Group();
  private readonly bursts: BurstSystem;
  private readonly slots: SlotView[];

  constructor(bursts: BurstSystem) {
    this.bursts = bursts;
    this.slots = SLOT_POSITIONS.map((p) => {
      const root = new THREE.Group();
      root.position.set(p.x, PEDESTAL_TOP, p.z);
      root.scale.setScalar(DISPLAY_SCALE);
      this.group.add(root);
      return { root, body: null, puddle: null, nodes: [], sig: '-', id: 0, parts: [], shown: 1, target: 1, dropOffset: 0, dropVel: 0, dripAcc: 0 };
    });
  }

  sync(display: DisplaySlot[]): void {
    display.forEach((d, i) => {
      const v = this.slots[i];
      if (!v) return;
      const sm = d.snowman;
      if (sm) v.target = sm.condition;
      const sig = sm ? `${sm.id}|${JSON.stringify(sm.balls)}|${sm.parts.join(',')}` : '-';
      if (sig === v.sig) return;
      v.sig = sig;

      const prevId = v.id;
      const prevShown = v.shown;
      const prevParts = v.parts;
      const center = v.root.localToWorld(new THREE.Vector3(0, 1.2, 0));
      clearGroup(v.root);
      v.body = null;
      v.puddle = null;

      if (!sm) {
        if (prevId) {
          if (prevShown < 0.2) this.bursts.burst(center, { count: 26, color: 0x8fd0ff, speed: 2.2, up: 0.5, life: 0.8 });
          else this.bursts.burst(center, { count: 30, color: 0xffd23f, speed: 2.6, up: 1.6, life: 1.0, gravity: 2 });
        }
        v.id = 0;
        v.parts = [];
        return;
      }

      const body = buildSnowmanMesh(sm);
      v.body = body;
      v.nodes = layoutStack(sm.balls);
      v.root.add(body);
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(1, 36),
        mat(0x9fd3ff, { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.6, depthWrite: false }),
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.y = 0.015;
      v.puddle = puddle;
      v.root.add(puddle);

      if (sm.id !== prevId) {
        v.shown = sm.condition;
        v.dropOffset = 5;
        v.dropVel = 0;
      } else {
        const lost = prevParts.filter((p) => !sm.parts.includes(p));
        if (lost.length) {
          const head = v.nodes[v.nodes.length - 1];
          const at = v.root.localToWorld(new THREE.Vector3(head.x, head.y, head.r));
          this.bursts.burst(at, { count: 18, color: 0xff7a1a, speed: 2, up: 1, life: 0.7 });
        }
      }
      v.id = sm.id;
      v.parts = [...sm.parts];
    });
  }

  /** temperature: 지금 기온, meltFactor: 냉동 부스면 작게 */
  update(dt: number, temperature: number, meltFactor: number): void {
    for (const v of this.slots) {
      const body = v.body;
      if (!body) continue;

      // 착지 연출 (root 로컬 단위)
      if (v.dropOffset > 0 || v.dropVel !== 0) {
        v.dropVel -= 22 * dt;
        v.dropOffset += v.dropVel * dt;
        if (v.dropOffset <= 0) {
          v.dropOffset = 0;
          if (v.dropVel < -4) {
            this.bursts.burst(v.root.localToWorld(new THREE.Vector3(0, 0.1, 0)), { count: 22, speed: 2.4, up: 0.5, life: 0.7 });
            v.dropVel = -v.dropVel * 0.22;
          } else v.dropVel = 0;
        }
      }

      // 녹는 모습: 표시값을 실제 상태로 부드럽게 따라감
      v.shown += (v.target - v.shown) * Math.min(1, dt * 3);
      const c = THREE.MathUtils.clamp(v.shown, 0, 1);
      const shrink = 0.55 + 0.45 * c;
      const sag = 0.78 + 0.22 * c;
      const wide = shrink * (1 + 0.12 * (1 - c));
      body.scale.set(wide, shrink * sag, wide);
      body.position.y = v.dropOffset;
      body.traverse((o) => {
        if (o instanceof THREE.Mesh && o.userData.ball && o.material instanceof THREE.MeshStandardMaterial) {
          const base = typeof o.userData.baseRough === 'number' ? o.userData.baseRough : 0.9;
          o.material.roughness = base * (0.4 + 0.6 * c);
        }
      });
      if (v.puddle) {
        const baseR = v.nodes[0]?.r ?? 0.8;
        const s = baseR * (0.35 + (1 - c) * 1.7);
        v.puddle.scale.set(s, s, 1);
        v.puddle.visible = c < 0.985;
      }

      // 물방울
      if (temperature > MELT_TEMP && v.target < 0.999 && v.dropOffset === 0) {
        const rate = THREE.MathUtils.clamp((temperature - MELT_TEMP) * 0.55, 0.2, 6) * meltFactor;
        v.dripAcc += rate * dt;
        while (v.dripAcc >= 1) {
          v.dripAcc -= 1;
          this.spawnDrip(v, body);
        }
      }
    }
  }

  private spawnDrip(v: SlotView, body: THREE.Group): void {
    const n = v.nodes[Math.floor(Math.random() * v.nodes.length)];
    if (!n) return;
    const a = Math.random() * Math.PI * 2;
    const local = new THREE.Vector3(n.x + Math.cos(a) * n.r * 0.85, n.y - n.r * (0.2 + Math.random() * 0.4), Math.sin(a) * n.r * 0.85);
    body.updateWorldMatrix(true, false);
    this.bursts.dripAt(body.localToWorld(local), PEDESTAL_TOP + 0.02);
  }
}
