/**
 * 붕괴 물리 연출
 * 1) 기울기(tip): 가장 위태로운 층부터 위쪽 덩어리가 접점을 축으로 넘어감 (거꾸로 선 진자)
 * 2) 낙하(fall): 각 조각이 회전 속도를 이어받아 날아가고, 중력 · 튕김 · 구르기 · 찌그러짐
 * 3) 사라짐(fade): 작아지며 눈가루로 흩어짐
 */
import * as THREE from 'three';
import type { Snowman } from '../types';
import { layoutStack } from '../grading';
import { buildSnowmanMesh } from './snowmanMesh';
import { clearGroup } from './helpers';
import type { BurstSystem } from './particles';

interface Piece {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  r: number;
  ball: boolean;
  dynamic: boolean;
  squash: number;
  baseScale: THREE.Vector3;
}

/** root 기준 (x, z) 에서 바닥 높이 */
export type FloorFn = (x: number, z: number) => number;

type Phase = 'idle' | 'tip' | 'fall' | 'fade';

const GRAVITY = 9.8;
const FALL_TIME = 2.6;
const FADE_TIME = 0.6;

export class CollapseSim {
  readonly root = new THREE.Group();
  private readonly tipper = new THREE.Group();
  private readonly bursts: BurstSystem;
  private readonly floorAt: FloorFn;
  private pieces: Piece[] = [];
  private phase: Phase = 'idle';
  private t = 0;
  private theta = 0;
  private omega = 0;
  private theta0 = 0;
  private armLen = 1;
  private dir = 1;
  private readonly pivot = new THREE.Vector3();
  private readonly doneListeners: Array<() => void> = [];

  constructor(bursts: BurstSystem, floorAt: FloorFn) {
    this.bursts = bursts;
    this.floorAt = floorAt;
  }

  get active(): boolean {
    return this.phase !== 'idle';
  }

  onDone(cb: () => void): void {
    this.doneListeners.push(cb);
  }

  start(snowman: Snowman): void {
    this.clear();
    const nodes = layoutStack(snowman.balls);
    if (nodes.length < 2) return;

    // 가장 위태로운 층 k 찾기 (기울기 + 위가 너무 큰 경우)
    let k = 1;
    let worst = -Infinity;
    let comX = 0;
    let comY = 0;
    for (let i = 1; i < nodes.length; i++) {
      let m = 0;
      let mx = 0;
      let my = 0;
      for (let j = i; j < nodes.length; j++) {
        const w = nodes[j].r ** 3;
        m += w;
        mx += w * nodes[j].x;
        my += w * nodes[j].y;
      }
      const below = nodes[i - 1];
      const lean = Math.abs(mx / m - below.x) / below.r;
      const heavy = nodes[i].r > below.r * 1.25 ? 1 : 0;
      if (lean + heavy > worst) {
        worst = lean + heavy;
        k = i;
        comX = mx / m;
        comY = my / m;
      }
    }

    const below = nodes[k - 1];
    const dx = comX - below.x;
    this.dir = Math.abs(dx) > 1e-3 ? Math.sign(dx) : Math.random() < 0.5 ? -1 : 1;
    this.pivot.set(below.x + this.dir * below.r * 0.55, below.y + below.r * 0.78, 0);
    const relX = (comX - this.pivot.x) * this.dir;
    const relY = comY - this.pivot.y;
    this.theta0 = Math.max(0.08, Math.atan2(relX, Math.max(0.05, relY)));
    this.armLen = Math.max(0.3, Math.hypot(relX, relY));
    this.theta = 0;
    this.omega = 0.5;

    this.tipper.position.copy(this.pivot);
    this.tipper.rotation.set(0, 0, 0);
    this.root.add(this.tipper);

    const body = buildSnowmanMesh(snowman);
    for (const child of [...body.children]) {
      const node = typeof child.userData.node === 'number' ? child.userData.node : 0;
      const ball = child.userData.ball === true;
      this.pieces.push({
        obj: child,
        vel: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        r: ball && typeof child.userData.r === 'number' ? child.userData.r : 0.08,
        ball,
        dynamic: false,
        squash: 0,
        baseScale: child.scale.clone(),
      });
      if (node >= k) {
        child.position.sub(this.pivot);
        this.tipper.add(child);
      } else {
        this.root.add(child);
      }
    }

    this.root.updateMatrixWorld(true);
    this.bursts.burst(this.root.localToWorld(this.pivot.clone()), { count: 10, speed: 1, up: 0.4, life: 0.5 });
    this.phase = 'tip';
    this.t = 0;
  }

  update(dt: number): void {
    if (this.phase === 'idle') return;
    this.t += dt;
    if (this.phase === 'tip') {
      // 거꾸로 선 진자: 기울수록 더 빨리 넘어감
      const alpha = (GRAVITY / this.armLen) * Math.sin(this.theta0 + this.theta) * 0.8;
      this.omega += alpha * dt;
      this.theta += this.omega * dt;
      this.tipper.rotation.z = -this.dir * this.theta;
      if (this.theta > 1.05 || this.t > 1.5) this.release();
      return;
    }
    this.physics(dt);
    if (this.phase === 'fall' && this.t > FALL_TIME) {
      this.phase = 'fade';
      this.t = 0;
    } else if (this.phase === 'fade') {
      const k = Math.min(1, this.t / FADE_TIME);
      for (const p of this.pieces) p.obj.scale.copy(p.baseScale).multiplyScalar(1 - k);
      if (k >= 1) this.finish();
    }
  }

  private release(): void {
    this.root.updateMatrixWorld(true);
    const wz = -this.dir * this.omega;
    for (const p of this.pieces) {
      if (p.obj.parent !== this.tipper) continue;
      this.root.attach(p.obj);
      const rx = p.obj.position.x - this.pivot.x;
      const ry = p.obj.position.y - this.pivot.y;
      // 회전하던 덩어리의 접선 속도를 그대로 이어받음
      p.vel.set(-wz * ry, wz * rx, (Math.random() - 0.5) * 0.8);
      p.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, wz * (p.ball ? 1 : 1.6));
      p.dynamic = true;
    }
    this.root.remove(this.tipper);
    this.phase = 'fall';
    this.t = 0;
  }

  private physics(dt: number): void {
    const statics = this.pieces.filter((p) => !p.dynamic && p.ball);
    const tmp = new THREE.Vector3();
    for (const p of this.pieces) {
      if (!p.dynamic) continue;
      const pos = p.obj.position;
      p.vel.y -= GRAVITY * dt;
      pos.addScaledVector(p.vel, dt);

      // 남아 있는 아래 눈덩이와 부딪힘
      for (const s of statics) {
        tmp.subVectors(pos, s.obj.position);
        const dist = tmp.length();
        const minD = p.r + s.r * 0.95;
        if (dist > 1e-4 && dist < minD) {
          tmp.divideScalar(dist);
          pos.addScaledVector(tmp, minD - dist);
          const vn = p.vel.dot(tmp);
          if (vn < 0) p.vel.addScaledVector(tmp, -vn * 1.3);
        }
      }

      const floor = this.floorAt(pos.x, pos.z) + (p.ball ? p.r : 0.05);
      let grounded = false;
      if (pos.y < floor) {
        pos.y = floor;
        grounded = true;
        if (p.vel.y < -2.2) {
          const at = this.root.localToWorld(pos.clone());
          at.y -= p.ball ? p.r * 0.9 : 0;
          this.bursts.burst(at, { count: Math.round(8 + p.r * 30), speed: 2.4, up: 0.8, life: 0.7 });
          if (p.ball) p.squash = Math.min(0.45, -p.vel.y * 0.06);
        }
        p.vel.y = -p.vel.y * 0.28;
        if (Math.abs(p.vel.y) < 0.3) p.vel.y = 0;
        p.vel.x *= 0.8;
        p.vel.z *= 0.8;
      }

      if (p.ball && grounded) {
        // 바닥에서는 구름: 이동 거리 / 반지름 만큼 회전
        p.obj.rotation.z -= (p.vel.x / p.r) * dt;
        p.obj.rotation.x += (p.vel.z / p.r) * dt;
        p.vel.x *= 1 - Math.min(1, 1.2 * dt);
        p.vel.z *= 1 - Math.min(1, 1.2 * dt);
      } else {
        p.obj.rotation.x += p.spin.x * dt;
        p.obj.rotation.y += p.spin.y * dt;
        p.obj.rotation.z += p.spin.z * dt;
        if (grounded) p.spin.multiplyScalar(0.7);
      }

      if (p.squash > 0 && this.phase === 'fall') {
        p.squash = Math.max(0, p.squash - dt * 2.5);
        const wide = 1 + p.squash * 0.3;
        p.obj.scale.set(p.baseScale.x * wide, p.baseScale.y * (1 - p.squash * 0.5), p.baseScale.z * wide);
      }
    }
  }

  private finish(): void {
    for (const p of this.pieces) {
      if (!p.ball) continue;
      this.bursts.burst(p.obj.getWorldPosition(new THREE.Vector3()), { count: 8, speed: 1.2, up: 0.6, life: 0.5 });
    }
    this.clear();
    this.doneListeners.forEach((cb) => cb());
  }

  private clear(): void {
    clearGroup(this.tipper);
    clearGroup(this.root);
    this.pieces = [];
    this.phase = 'idle';
  }
}
