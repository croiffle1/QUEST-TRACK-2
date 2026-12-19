/**
 * Three.js 장면 총괄: 게임 상태 → 3D, 낮/밤 · 날씨 · 애니메이션, 입력(빌런 쫓기 · 파츠 스냅 · 카메라 포커스)
 * 세부 연출은 각 모듈이 맡음:
 *   benchView(조립 프리뷰) · collapse(붕괴 물리) · displayView(진열 · 녹음)
 *   particles(눈 · 입자) · thermometer(온도계) · cameraRig(카메라) · partDrag(파츠 스냅)
 */
import * as THREE from 'three';
import './scene.css';
import type { GameState, PartId, PartSlot, Snowman } from '../types';
import { UPGRADE_ORDER } from '../economy';
import { isNight } from '../events';
import {
  BENCH_POS,
  BENCH_SIZE,
  BENCH_TOP,
  createBooth,
  createFreezer,
  createGround,
  createLamp,
  createShade,
  createShopBackdrop,
  createWorkbench,
} from './booth';
import { createCustomer, createStaff, createVillain, createVisitor } from './characters';
import { SLOT_POSITIONS } from './booth';
import { clearGroup } from './helpers';
import { BenchView } from './benchView';
import { CollapseSim } from './collapse';
import { DisplayView } from './displayView';
import { BurstSystem, Snowfall } from './particles';
import { Thermometer } from './thermometer';
import { CameraRig } from './cameraRig';
import type { FocusName } from './cameraRig';
import { PartDragController } from './partDrag';

export type PickInfo = { type: 'event'; id: number };
export type { FocusName } from './cameraRig';

type AnimKind = 'bob' | 'hop' | 'waddle';
interface Animated {
  obj: THREE.Object3D;
  kind: AnimKind;
  phase: number;
}

export class SceneManager {
  private readonly host: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
  private readonly rig: CameraRig;
  private readonly hemi = new THREE.HemisphereLight(0xdfefff, 0xb8c4d6, 1);
  private readonly sun = new THREE.DirectionalLight(0xfff4e0, 1.5);
  private readonly lampLight: THREE.PointLight;

  private readonly bursts = new BurstSystem();
  private readonly snowfall = new Snowfall();
  private readonly bench: BenchView;
  private readonly collapse: CollapseSim;
  private readonly display: DisplayView;
  private readonly thermo = new Thermometer();
  private readonly drag: PartDragController;

  private readonly customerRoot = new THREE.Group();
  private readonly eventRoot = new THREE.Group();
  private readonly upgradeRoot = new THREE.Group();
  private sigs = { customers: '', events: '', upgrades: '' };
  private customerAnims: Animated[] = [];
  private eventAnims: Animated[] = [];
  private staffAnims: Animated[] = [];

  private readonly sky = new THREE.Color();
  private readonly dayColor = new THREE.Color(0xbfe3ff);
  private readonly nightColor = new THREE.Color(0x0d1636);
  private readonly duskColor = new THREE.Color(0xf6a77a);
  private readonly sunWarm = new THREE.Color(0xffb27a);

  private time = 0;
  private temperature = 0;
  private night = false;
  private meltFactor = 1;

  private readonly pickListeners: Array<(p: PickInfo) => void> = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private downAt: { x: number; y: number } | null = null;
  private readonly camBar: HTMLElement;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    this.scene.background = this.sky;
    this.scene.fog = new THREE.Fog(0xbfe3ff, 30, 70);

    this.scene.add(this.hemi);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const cam = this.sun.shadow.camera;
    cam.left = -14;
    cam.right = 14;
    cam.top = 12;
    cam.bottom = -8;
    cam.far = 60;
    this.scene.add(this.sun, this.sun.target);

    this.scene.add(createGround(), createShopBackdrop(), createWorkbench(), createBooth());
    const lamp = createLamp();
    this.lampLight = lamp.light;
    this.scene.add(lamp.group);

    // 연출 모듈
    this.bench = new BenchView(this.bursts);
    this.bench.root.position.set(BENCH_POS.x, BENCH_TOP, BENCH_POS.z);
    this.collapse = new CollapseSim(this.bursts, (x, z) =>
      Math.abs(x) < BENCH_SIZE.w / 2 && Math.abs(z) < BENCH_SIZE.d / 2 ? 0 : -BENCH_TOP,
    );
    this.collapse.root.position.copy(this.bench.root.position);
    this.collapse.onDone(() => this.bench.setVisible(true));
    this.display = new DisplayView(this.bursts);
    this.scene.add(
      this.bench.root,
      this.collapse.root,
      this.display.group,
      this.thermo.group,
      this.customerRoot,
      this.eventRoot,
      this.upgradeRoot,
      this.snowfall.points,
      this.bursts.points,
    );

    // 카메라 · 화면 위 도구
    this.rig = new CameraRig(this.camera, this.renderer.domElement);
    const overlay = document.createElement('div');
    overlay.className = 'scene-overlay';
    host.appendChild(overlay);
    this.camBar = document.createElement('div');
    this.camBar.className = 'cam-bar';
    this.camBar.innerHTML = `
      <button type="button" data-focus="overview">🔭 전체 <kbd>1</kbd></button>
      <button type="button" data-focus="bench">🛠️ 작업대 <kbd>2</kbd></button>
      <button type="button" data-focus="booth">🏪 진열대 <kbd>3</kbd></button>
      <span class="cam-hint">드래그 회전 · 휠 줌 · 우클릭 이동 · 더블클릭 포커스</span>`;
    overlay.appendChild(this.camBar);
    this.camBar.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (btn) this.focus(btn.dataset.focus as FocusName);
    });
    this.rig.onFocus((f) => this.markFocus(f));
    this.markFocus('overview');

    this.drag = new PartDragController(overlay, this.renderer.domElement, this.camera, this.bench, this.bursts);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', (e) => (this.downAt = { x: e.clientX, y: e.clientY }));
    dom.addEventListener('pointerup', (e) => this.onPointerUp(e));
    dom.addEventListener('pointermove', (e) => this.onPointerMove(e));
    dom.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  // ── 바깥과 연결 ───────────────────────────────────
  onPick(cb: (p: PickInfo) => void): void {
    this.pickListeners.push(cb);
  }

  /** 3D 에서 파츠를 붙이거나 뗐을 때 */
  onPartChange(cb: (slot: PartSlot, part: PartId | null) => void): void {
    this.drag.onChange(cb);
  }

  focus(name: FocusName): void {
    this.rig.focus(name);
  }

  /** 게임이 붕괴를 알려 오면: 작업대로 카메라를 돌리고 무너지는 연출 */
  playCollapse(snowman: Snowman): void {
    this.bench.setVisible(false);
    this.collapse.start(snowman);
    if (this.rig.current === 'booth') this.rig.focus('bench', 0.6);
  }

  // ── 상태 → 장면 ───────────────────────────────────
  sync(state: GameState): void {
    this.bench.set(state.bench);
    this.display.sync(state.display);
    this.drag.syncState(state);

    this.temperature = state.temperature;
    this.night = isNight(state.clock.hour);
    this.meltFactor = state.upgrades.freezer ? 0.3 : state.upgrades.shade && !this.night ? 0.6 : 1;
    this.thermo.setTarget(state.temperature);

    const custSig = state.orders.map((o) => o.id).join(',');
    if (custSig !== this.sigs.customers) {
      this.sigs.customers = custSig;
      this.rebuildCustomers(state);
    }
    const evSig = state.events.map((e) => e.id).join(',');
    if (evSig !== this.sigs.events) {
      this.sigs.events = evSig;
      this.rebuildEvents(state);
    }
    const upSig = UPGRADE_ORDER.filter((u) => state.upgrades[u]).join(',');
    if (upSig !== this.sigs.upgrades) {
      this.sigs.upgrades = upSig;
      this.rebuildUpgrades(state);
    }
    this.applyTimeOfDay(state.clock.hour);
  }

  private rebuildCustomers(state: GameState): void {
    clearGroup(this.customerRoot);
    this.customerAnims = [];
    state.orders.forEach((o, i) => {
      const c = createCustomer(o.seed);
      const x = i < SLOT_POSITIONS.length ? SLOT_POSITIONS[i].x : 7.8;
      c.position.set(x + 0.2, 0, 3.4);
      c.rotation.y = i % 2 ? -0.25 : 0.25;
      this.customerRoot.add(c);
      this.customerAnims.push({ obj: c, kind: 'bob', phase: o.seed });
    });
  }

  private rebuildEvents(state: GameState): void {
    clearGroup(this.eventRoot);
    this.eventAnims = [];
    let visitorIndex = 0;
    for (const ev of state.events) {
      let obj: THREE.Group;
      if (ev.type === 'villain') {
        obj = createVillain(ev.kind);
        const slot = SLOT_POSITIONS[ev.targetSlot] ?? SLOT_POSITIONS[0];
        obj.position.set(slot.x + 1.15, 0, slot.z + 1.2);
        obj.rotation.y = -Math.PI / 2 - 0.5;
        this.eventAnims.push({ obj, kind: ev.kind === 'elk' ? 'bob' : 'hop', phase: ev.id });
      } else {
        obj = createVisitor(ev.kind);
        obj.position.set(-1.6 - visitorIndex * 1.1, 0, 3.7);
        obj.rotation.y = 0.35;
        visitorIndex++;
        this.eventAnims.push({ obj, kind: 'bob', phase: ev.id });
      }
      obj.userData.eventId = ev.id;
      this.eventRoot.add(obj);
    }
  }

  private rebuildUpgrades(state: GameState): void {
    clearGroup(this.upgradeRoot);
    this.staffAnims = [];
    if (state.upgrades.shade) this.upgradeRoot.add(createShade());
    if (state.upgrades.freezer) this.upgradeRoot.add(createFreezer());
    if (state.upgrades.penguin) {
      const p = createStaff('penguin');
      p.position.set(-6.4, 0, 2.0);
      p.rotation.y = 0.5;
      this.upgradeRoot.add(p);
      this.staffAnims.push({ obj: p, kind: 'waddle', phase: 1 });
    }
    if (state.upgrades.rudolph) {
      const r = createStaff('rudolph');
      r.position.set(8.4, 0, 0.6);
      r.rotation.y = -0.9;
      this.upgradeRoot.add(r);
      this.staffAnims.push({ obj: r, kind: 'bob', phase: 2 });
    }
  }

  private applyTimeOfDay(hour: number): void {
    const alt = Math.sin(((hour - 6) / 12) * Math.PI); // 6~18시 양수
    const day = THREE.MathUtils.clamp(alt * 1.4 + 0.15, 0, 1);
    const dusk = THREE.MathUtils.clamp(1 - Math.abs(alt) * 3, 0, 1) * (hour > 12 ? 1 : 0.6);
    this.sky.copy(this.nightColor).lerp(this.dayColor, day).lerp(this.duskColor, dusk * 0.45);
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(this.sky);

    const angle = ((hour - 6) / 12) * Math.PI;
    this.sun.position.set(Math.cos(angle) * -14 + 1, Math.max(2, Math.sin(angle) * 16), 8);
    this.sun.intensity = 0.1 + 1.7 * day;
    this.sun.color.setHex(0xfff4e0).lerp(this.sunWarm, dusk * 0.6);
    this.hemi.intensity = 0.35 + 0.75 * day;
    this.lampLight.intensity = (1 - day) * 30;
  }

  // ── 매 프레임 ─────────────────────────────────────
  update(dt: number): void {
    this.time += dt;
    const t = this.time;
    for (const a of [...this.customerAnims, ...this.eventAnims, ...this.staffAnims]) {
      switch (a.kind) {
        case 'bob':
          a.obj.position.y = Math.sin(t * 2 + a.phase) * 0.03;
          break;
        case 'hop':
          a.obj.position.y = Math.abs(Math.sin(t * 6 + a.phase)) * 0.3;
          break;
        case 'waddle':
          a.obj.rotation.z = Math.sin(t * 5 + a.phase) * 0.12;
          break;
      }
    }
    this.bench.update(dt);
    this.collapse.update(dt);
    this.display.update(dt, this.temperature, this.meltFactor);
    this.thermo.update(dt, t);
    this.snowfall.update(dt, t, { temperature: this.temperature, night: this.night });
    this.bursts.update(dt);
    this.rig.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  // ── 입력 ─────────────────────────────────────────
  private setPointer(e: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private eventIdAt(e: MouseEvent): number | null {
    this.setPointer(e);
    for (const hit of this.raycaster.intersectObjects(this.eventRoot.children, true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && typeof o.userData.eventId !== 'number') o = o.parent;
      if (o) return o.userData.eventId as number;
    }
    return null;
  }

  private onPointerUp(e: PointerEvent): void {
    const start = this.downAt;
    this.downAt = null;
    if (this.drag.busy || !start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) return;
    const id = this.eventIdAt(e);
    if (id !== null) this.pickListeners.forEach((cb) => cb({ type: 'event', id }));
  }

  private onPointerMove(e: PointerEvent): void {
    if (e.buttons || this.drag.busy) return;
    const style = this.renderer.domElement.style;
    if (this.eventIdAt(e) !== null) style.cursor = 'pointer';
    else if (this.raycaster.intersectObjects(this.bench.partObjects(), true).length) style.cursor = 'grab';
    else style.cursor = 'default';
  }

  /** 바닥을 더블클릭한 위치에 따라 작업대 / 진열대 / 전체로 포커스 */
  private onDoubleClick(e: MouseEvent): void {
    this.setPointer(e);
    const p = this.raycaster.ray.intersectPlane(this.groundPlane, new THREE.Vector3());
    if (!p) return;
    if (p.x < -2.4 && p.z < 3) this.focus('bench');
    else if (p.x >= -1.6 && p.x < 7 && p.z < 3) this.focus('booth');
    else this.focus('overview');
  }

  private onKey(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === '1') this.focus('overview');
    else if (e.key === '2') this.focus('bench');
    else if (e.key === '3') this.focus('booth');
  }

  private markFocus(f: FocusName): void {
    this.camBar.querySelectorAll<HTMLElement>('[data-focus]').forEach((b) => b.classList.toggle('on', b.dataset.focus === f));
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
