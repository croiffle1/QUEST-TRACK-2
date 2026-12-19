/**
 * 작업대 조립 프리뷰
 * - 눈덩이가 위에서 떨어져 쌓이는 연출, 파츠가 톡 붙는 연출
 * - 무게중심 · 척추선 · 바닥 고리로 균형 상태 표시 (초록/노랑/빨강)
 * - 위태로우면 흔들리고, 무너질 설계면 기울어진 채 떨림
 * - 파츠 스냅 기준점 · 반투명 미리보기(고스트)
 */
import * as THREE from 'three';
import type { PartId, PartSlot, Snowman } from '../types';
import { COLLAPSE_LEAN, checkStability, layoutStack } from '../grading';
import type { StackNode } from '../grading';
import { buildSnowmanMesh } from './snowmanMesh';
import { createPart, headAndBody, makeGhost, slotAnchors } from './parts';
import { disposeObject } from './helpers';
import type { BurstSystem } from './particles';

interface DropAnim {
  kind: 'drop';
  objs: THREE.Object3D[];
  baseY: number[];
  offset: number;
  vel: number;
  delay: number;
  bounced: number;
}

interface PopAnim {
  kind: 'pop';
  obj: THREE.Object3D;
  base: THREE.Vector3;
  from: number;
  t: number;
}

type Anim = DropAnim | PopAnim;

const GREEN = 0x3ddc97;
const YELLOW = 0xffc93c;
const RED = 0xff3b30;

export class BenchView {
  readonly root = new THREE.Group();
  private body: THREE.Group | null = null;
  private readonly bursts: BurstSystem;
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly comDot: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly plumb: THREE.Line<THREE.BufferGeometry, THREE.LineDashedMaterial>;
  private spine: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;
  private readonly markers = new THREE.Group();
  private markerSlot: PartSlot | null = null;
  private ghost: THREE.Object3D | null = null;
  private ghostPart: PartId | null = null;
  private dimmed: PartId | null = null;

  private prev: Snowman | null = null;
  private sig = '';
  private nodes: StackNode[] = [];
  private anims: Anim[] = [];
  private lean = 0;
  private leanDir = 1;
  private doomed = false;
  private time = 0;

  constructor(bursts: BurstSystem) {
    this.bursts = bursts;
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1.04, 1.16, 48),
      new THREE.MeshBasicMaterial({ color: GREEN, transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.012;
    this.comDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.08, 20),
      new THREE.MeshBasicMaterial({ color: 0x1f3b70, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.comDot.rotation.x = -Math.PI / 2;
    this.comDot.position.y = 0.016;

    const plumbGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]);
    this.plumb = new THREE.Line(plumbGeo, new THREE.LineDashedMaterial({ color: 0x8899aa, dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.8, depthTest: false }));
    this.plumb.renderOrder = 10;

    this.root.add(this.ring, this.comDot, this.plumb, this.markers);
  }

  // ── 설계 반영 ────────────────────────────────────
  set(snowman: Snowman): void {
    const sig = `${JSON.stringify(snowman.balls)}|${snowman.parts.join(',')}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const prev = this.prev;
    this.prev = { ...snowman, balls: snowman.balls.map((b) => ({ ...b })), parts: [...snowman.parts] };

    if (this.body) {
      this.root.remove(this.body);
      disposeObject(this.body);
    }
    this.ghost = null;
    this.ghostPart = null;
    this.dimmed = null;
    this.anims = [];

    const body = buildSnowmanMesh(snowman);
    this.body = body;
    this.root.add(body);
    this.nodes = layoutStack(snowman.balls);
    this.root.updateMatrixWorld(true);

    this.buildGuides(snowman);
    this.planAnimations(snowman, prev, body);
  }

  private buildGuides(snowman: Snowman): void {
    const nodes = this.nodes;
    const stab = checkStability(snowman.balls);
    this.lean = stab.maxLean;
    this.doomed = stab.collapsed;
    const top = nodes[nodes.length - 1];
    this.leanDir = top && Math.abs(top.x) > 1e-3 ? Math.sign(top.x) : 1;

    const color = stab.collapsed ? RED : stab.maxLean > COLLAPSE_LEAN * 0.55 ? YELLOW : GREEN;
    this.ring.material.color.setHex(color);
    const base = nodes[0]?.r ?? 0.8;
    this.ring.scale.setScalar(base);

    // 전체 무게중심의 바닥 그림자
    let m = 0;
    let mx = 0;
    for (const n of nodes) {
      const w = n.r ** 3;
      m += w;
      mx += w * n.x;
    }
    this.comDot.position.x = m > 0 ? mx / m : 0;

    const height = top ? top.y + top.r : 1;
    this.plumb.scale.y = height + 0.3;
    this.plumb.computeLineDistances();

    // 척추선은 몸통 그룹 안에 넣어 흔들림 · 기울기를 같이 따라감 (몸통을 지울 때 함께 정리됨)
    const spineGeo = new THREE.BufferGeometry().setFromPoints(nodes.map((n) => new THREE.Vector3(n.x, n.y, 0)));
    this.spine = new THREE.Line(spineGeo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false }));
    this.spine.renderOrder = 11;
    this.spine.userData.guide = true;
    this.body?.add(this.spine);
  }

  private planAnimations(snowman: Snowman, prev: Snowman | null, body: THREE.Group): void {
    const byNode = (i: number) => body.children.filter((c) => c.userData.node === i && !c.userData.guide);
    const ballOf = (i: number) => body.children.find((c) => c.userData.ball && c.userData.node === i);

    if (!prev) {
      // 처음: 아래부터 차례로 떨어져 쌓임
      snowman.balls.forEach((_, i) => this.addDrop(byNode(i), i * 0.28));
      return;
    }
    snowman.balls.forEach((b, i) => {
      const old = prev.balls[i];
      if (!old) this.addDrop(byNode(i), 0);
      else if (old.snow !== b.snow) {
        const ball = ballOf(i);
        if (ball) this.addPop(ball, 0.8);
        this.puffAt(ball, 10, 0xffffff);
      }
    });
    if (snowman.balls.length < prev.balls.length) {
      const top = this.nodes[this.nodes.length - 1];
      if (top) this.puffLocal(new THREE.Vector3(top.x, top.y + top.r + 0.3, 0), 16, 0xffffff);
    }
    for (const p of snowman.parts) {
      if (prev.parts.includes(p)) continue;
      const obj = body.children.find((c) => c.userData.part === p);
      if (obj) {
        this.addPop(obj, 0.2);
        this.puffAt(obj, 12, 0xfff3b0);
      }
    }
  }

  private addDrop(objs: THREE.Object3D[], delay: number): void {
    if (objs.length === 0) return;
    const anim: DropAnim = { kind: 'drop', objs, baseY: objs.map((o) => o.position.y), offset: 3, vel: 0, delay, bounced: 0 };
    objs.forEach((o, k) => {
      o.position.y = anim.baseY[k] + anim.offset;
      o.visible = delay <= 0;
    });
    this.anims.push(anim);
  }

  private addPop(obj: THREE.Object3D, from: number): void {
    const anim: PopAnim = { kind: 'pop', obj, base: obj.scale.clone(), from, t: 0 };
    obj.scale.copy(anim.base).multiplyScalar(from);
    this.anims.push(anim);
  }

  private puffAt(obj: THREE.Object3D | undefined, count: number, color: number): void {
    if (!obj) return;
    this.bursts.burst(obj.getWorldPosition(new THREE.Vector3()), { count, color, speed: 1.6, up: 0.8, life: 0.6 });
  }

  private puffLocal(local: THREE.Vector3, count: number, color: number): void {
    this.bursts.burst(this.root.localToWorld(local.clone()), { count, color, speed: 1.6, up: 0.8, life: 0.6 });
  }

  // ── 매 프레임 ─────────────────────────────────────
  update(dt: number): void {
    this.time += dt;
    this.anims = this.anims.filter((a) => (a.kind === 'drop' ? this.stepDrop(a, dt) : this.stepPop(a, dt)));

    const body = this.body;
    if (body) {
      let rz = 0;
      if (this.doomed) rz = -this.leanDir * (0.09 + 0.035 * Math.sin(this.time * 7));
      else if (this.lean > COLLAPSE_LEAN * 0.55) rz = -this.leanDir * Math.sin(this.time * 4.5) * 0.045 * (this.lean / COLLAPSE_LEAN);
      body.rotation.z += (rz - body.rotation.z) * Math.min(1, dt * 10);
    }
    this.ring.material.opacity = this.doomed ? 0.45 + 0.4 * Math.abs(Math.sin(this.time * 6)) : 0.75;

    if (this.ghost) {
      this.ghost.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          o.material.opacity = 0.5 + 0.18 * Math.sin(this.time * 8);
        }
      });
    }
    this.updateMarkers();
  }

  private stepDrop(a: DropAnim, dt: number): boolean {
    if (a.delay > 0) {
      a.delay -= dt;
      if (a.delay <= 0) a.objs.forEach((o) => (o.visible = true));
      return true;
    }
    a.vel -= 18 * dt;
    a.offset += a.vel * dt;
    if (a.offset <= 0) {
      a.offset = 0;
      if (a.bounced === 0) {
        const ball = a.objs.find((o) => o.userData.ball);
        if (ball) {
          const r = typeof ball.userData.r === 'number' ? ball.userData.r : 0.5;
          const p = ball.getWorldPosition(new THREE.Vector3());
          p.y -= r * 0.8;
          this.bursts.burst(p, { count: Math.round(10 + r * 18), speed: 2.2, up: 0.6, life: 0.7 });
        }
      }
      a.bounced += 1;
      a.vel = Math.abs(a.vel) * 0.28;
      if (a.vel < 0.6 || a.bounced > 2) {
        a.objs.forEach((o, k) => (o.position.y = a.baseY[k]));
        return false;
      }
    }
    a.objs.forEach((o, k) => (o.position.y = a.baseY[k] + a.offset));
    return true;
  }

  private stepPop(a: PopAnim, dt: number): boolean {
    a.t += dt;
    const k = Math.min(1, a.t / 0.45);
    const s = 1 - (1 - a.from) * Math.exp(-6 * k) * Math.cos(11 * k);
    a.obj.scale.copy(a.base).multiplyScalar(k >= 1 ? 1 : s);
    return k < 1;
  }

  // ── 파츠 스냅 지원 ────────────────────────────────
  /** 자리별 기준점 (월드 좌표) */
  anchorWorld(slot: PartSlot): THREE.Vector3[] {
    const body = this.body;
    if (!body || this.nodes.length === 0 || !this.root.visible) return [];
    const { head, body: bodyNode } = headAndBody(this.nodes);
    body.updateWorldMatrix(true, false);
    return slotAnchors(slot, head, bodyNode).map((v) => body.localToWorld(v));
  }

  /** 드래그로 집을 수 있는 파츠 메쉬들 */
  partObjects(): THREE.Object3D[] {
    return this.body ? this.body.children.filter((c) => typeof c.userData.part === 'string') : [];
  }

  showGhost(part: PartId | null): void {
    if (part === this.ghostPart) return;
    if (this.ghost) {
      this.ghost.parent?.remove(this.ghost);
      disposeObject(this.ghost);
      this.ghost = null;
    }
    this.ghostPart = part;
    if (!part || !this.body || this.nodes.length === 0) return;
    const { head, body } = headAndBody(this.nodes);
    this.ghost = makeGhost(createPart(part, head, body));
    this.body.add(this.ghost);
  }

  /** 끌고 있는 원래 파츠를 흐리게 */
  dimPart(part: PartId | null): void {
    if (part === this.dimmed) return;
    const apply = (id: PartId | null, opacity: number) => {
      if (!id) return;
      const obj = this.body?.children.find((c) => c.userData.part === id);
      obj?.traverse((o) => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
          o.material.transparent = opacity < 1;
          o.material.opacity = opacity;
        }
      });
    };
    apply(this.dimmed, 1);
    apply(part, 0.3);
    this.dimmed = part;
  }

  /** 드래그 중인 파츠가 붙을 수 있는 자리에 반짝이는 표시 */
  showMarkers(slot: PartSlot | null): void {
    this.markerSlot = slot;
    if (!slot) {
      this.markers.clear();
      return;
    }
  }

  private markerGeo = new THREE.SphereGeometry(0.07, 12, 8);
  private markerMat = new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.9, depthTest: false });

  private updateMarkers(): void {
    if (!this.markerSlot) return;
    const anchors = this.anchorWorld(this.markerSlot);
    while (this.markers.children.length < anchors.length) {
      const m = new THREE.Mesh(this.markerGeo, this.markerMat);
      m.renderOrder = 12;
      this.markers.add(m);
    }
    while (this.markers.children.length > anchors.length) this.markers.remove(this.markers.children[this.markers.children.length - 1]);
    anchors.forEach((a, i) => {
      const m = this.markers.children[i];
      m.position.copy(this.root.worldToLocal(a));
      m.scale.setScalar(1 + 0.35 * Math.sin(this.time * 9));
    });
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }
}
