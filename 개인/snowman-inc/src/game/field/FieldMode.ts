/** 1인칭 필드 모드: 오프닝 → 첫 판매 튜토리얼 → 1단계 실전 루프 (눈 굴리기 · 합체 · 연탄 눈 · 판매 · 추위) */
import * as THREE from 'three';
import type { FieldBall, FieldState, Snowman, TutorialStep } from '../types';
import { buildSnowmanMesh } from '../scene/snowmanMesh';
import { layoutStack } from '../grading';
import { BurstSystem, Snowfall } from '../scene/particles';
import { disposeObject, mat, mesh } from '../scene/helpers';
import { Sfx } from '../../ui/sfx';
import { clamp } from '../util';
import {
  TUNE, LINES, LINE_ADVANCE, LINE_SECONDS, type LineAction, type LineId, type TutorialEvent, autoStopRadius, canMakeBall, createFieldState, featureLocked, grow,
  inTutorial, judgeBase, priceOf, tickCold, tickIdle, tutorialStep, vignetteOf, FIELD_TIERS, TIER_ORDER,
} from './logic';
import { SnowCover } from './snowCover';
import {
  COAL_BUCKET, COLLIDERS, DOOR, ELDER_DOOR, ELDER_INSIDE, FIELD_BOUNDS, HEATER, SELL_RADIUS, SELL_SPOT, START,
  createElder, createWorld, insideShop, onPath,
} from './world';
import { Arms, type ArmPose } from './arms';
import { FieldHud } from './hud';

// 한/영 상태와 상관없이 키를 알아본다: code 가 있으면 그것을, 없으면 keyCode · 한글 자모로 바꿔 본다
const KEYCODE_MAP: Record<number, string> = { 87: 'KeyW', 65: 'KeyA', 83: 'KeyS', 68: 'KeyD', 70: 'KeyF', 69: 'KeyE', 32: 'Space' };
const HANGUL_MAP: Record<string, string> = { 'ㅈ': 'KeyW', 'ㅉ': 'KeyW', 'ㅁ': 'KeyA', 'ㄴ': 'KeyS', 'ㅇ': 'KeyD', 'ㄹ': 'KeyF', 'ㄷ': 'KeyE', 'ㄸ': 'KeyE' };
function keyOf(e: KeyboardEvent): string {
  if (e.code && e.code !== 'Unidentified') return e.code;
  return HANGUL_MAP[e.key] ?? KEYCODE_MAP[e.keyCode] ?? e.code;
}

type Hand =
  | { kind: 'none' }
  | { kind: 'roll'; r: number; mesh: THREE.Group }
  | { kind: 'carry'; ball: FieldBall; mesh: THREE.Group }
  | { kind: 'coal'; n: number };

const PLAYER_R = 0.35;
const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
/** 연탄 통 (집는 곳) — 화면 가운데 조준선이 이 근처를 지나면 집을 수 있다 */
const COAL_AIM = COAL_BUCKET.clone().setY(0.5);
/** 튜토리얼 중 연탄 눈을 아직 못 붙이는 단계 */
const BEFORE_EYES: TutorialStep[] = ['walk', 'opening', 'tBaseMake', 'tBaseRoll', 'tTopMake', 'tTopRoll', 'tStack', 'tCarryIn'];

let speckle: THREE.CanvasTexture | null = null;
/** 굴러가는 게 보이도록 눈덩이에 옅은 얼룩 텍스처 */
function speckleTexture(): THREE.CanvasTexture {
  if (speckle) return speckle;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) {
      const g = 205 + Math.floor(Math.random() * 40);
      ctx.fillStyle = `rgb(${g},${g + 4},${Math.min(255, g + 12)})`;
      ctx.beginPath();
      ctx.arc(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  speckle = new THREE.CanvasTexture(c);
  speckle.colorSpace = THREE.SRGBColorSpace;
  speckle.wrapS = speckle.wrapT = THREE.RepeatWrapping;
  return speckle;
}

/** 반지름 목록 → 기존 눈사람 메시(눈덩이) 재활용 + 얼룩 텍스처 */
function ballGroup(radii: number[]): THREE.Group {
  const sm: Snowman = { id: 0, balls: radii.map((r) => ({ snow: 'normal' as const, radius: r, offsetX: 0 })), parts: [], condition: 1 };
  const g = buildSnowmanMesh(sm);
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.ball && o.material instanceof THREE.MeshStandardMaterial) {
      o.material.map = speckleTexture();
      o.material.needsUpdate = true;
    }
  });
  return g;
}

/** 머리 눈덩이의 연탄 눈 두 자리 (눈사람 로컬 좌표, 앞 = +z). 기존 parts.ts 의 눈 위치와 같은 계산 */
export function eyeSpots(radii: number[]): THREE.Vector3[] {
  const nodes = layoutStack(radii.map((r) => ({ snow: 'normal' as const, radius: r, offsetX: 0 })));
  const h = nodes[nodes.length - 1];
  const s = h.r / 0.4;
  return [-1, 1].map((side) => {
    const dx = 0.15 * s * side, dy = 0.12 * s;
    return new THREE.Vector3(h.x + dx, h.y + dy, Math.sqrt(Math.max(0, h.r * h.r - dx * dx - dy * dy)));
  });
}

export class FieldMode {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly snow: SnowCover;
  private readonly arms = new Arms();
  private readonly elder = createElder();
  private readonly snowfall = new Snowfall(1200);
  private readonly bursts = new BurstSystem(900);
  private readonly sfx = new Sfx();
  private readonly hud: FieldHud;
  readonly state: FieldState = createFieldState();
  private readonly meshes = new Map<number, THREE.Group>();
  private readonly eyeMeshes = new Map<number, THREE.Group>();

  // 플레이어
  private readonly pos = START.clone();
  private yaw = 0;
  private pitch = 0;
  private feetY = 0;
  private vy = 0;
  private airborne = false;
  private stompTarget: number | null = null;
  private pitchBias = 0;
  private eye: number = TUNE.eyeHeight;
  private hand: Hand = { kind: 'none' };
  private wasInside = false;

  // 입력
  private readonly keys = new Set<string>();
  /** 동작이 끝나 움직임을 멈춘 키: 손을 뗐다가 다시 눌러야 움직인다 */
  private readonly halted = new Set<string>();
  /** 손에 든 연탄 모양 (카메라에 붙음) */
  private readonly coalHeld = new THREE.Group();
  private lmb = false;
  private gatherHold = 0;
  private locked = false;

  // 대사 · 연출
  private lockLook: THREE.Vector3 | null = null;
  /** 시점 고정 중 들고 있던 것을 내리는 정도 (0 = 가슴 높이, 1 = 화면 밖 아래) */
  private lowerT = 0;
  /** 노인에게 물었을 때 붙일 자리 점선을 다시 보여 주는 끝 시각 */
  private guideUntil = 0;
  private time = 0;

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(72, 1, 0.05, 140);
    this.camera.add(this.arms.group);
    for (let i = 0; i < 2; i++) this.coalHeld.add(mesh(new THREE.SphereGeometry(0.045, 10, 8), mat(0x1b1b1e, { roughness: 1 }), 0.2 + i * 0.07, -0.2, -0.45));
    this.coalHeld.visible = false;
    this.camera.add(this.coalHeld);
    this.scene.add(this.camera);
    this.scene.background = new THREE.Color(0x2a3654);
    this.scene.fog = new THREE.Fog(0x2a3654, 18, 75);
    this.scene.add(new THREE.HemisphereLight(0x9fb6e0, 0x3a3040, 1.1));
    const moon = new THREE.DirectionalLight(0xcad8ff, 1.0);
    moon.position.set(-12, 20, 8);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    Object.assign(moon.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30 });
    this.scene.add(moon);

    this.snow = new SnowCover(FIELD_BOUNDS.minX, FIELD_BOUNDS.minZ, FIELD_BOUNDS.size);
    this.snow.addHole((x, z) => insideShop(x, z, 0.35));
    this.snow.addHole(onPath);
    this.scene.add(this.snow.mesh, createWorld(), this.elder, this.snowfall.points, this.bursts.points);
    this.elder.position.copy(ELDER_DOOR);

    // 오솔길에서 공방 쪽(-z)을 바라보며 시작. 화면 안내는 "WASD 이동" 하나뿐
    this.hud = new FieldHud(host);
    this.hud.setObjective('WASD 이동');
    this.bindInput(host);
    window.addEventListener('resize', () => this.resize(host));
    this.resize(host);
  }

  // ── 입력 ─────────────────────────────────────────
  private bindInput(host: HTMLElement): void {
    const canvas = this.renderer.domElement;
    host.addEventListener('click', () => { if (!this.locked) void canvas.requestPointerLock(); });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      this.hud.setPaused(!this.locked);
      if (!this.locked) { this.keys.clear(); this.lmb = false; }
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked || this.lockLook) return;
      this.yaw -= e.movementX * 0.0022;
      this.pitch = clamp(this.pitch - e.movementY * 0.0022, -1.35, 1.2);
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.lmb = true; this.onLeftClick(); }
      if (e.button === 2) this.onRightClick();
    });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) { this.lmb = false; this.gatherHold = 0; } });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('keydown', (e) => {
      if (!this.locked) return;
      const code = keyOf(e);
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyF', 'Space'].includes(code)) e.preventDefault(); // 한글 입력으로 새지 않게
      if (e.repeat) { if (!this.halted.has(code)) this.keys.add(code); return; }
      this.halted.delete(code);
      this.keys.add(code);
      if (code === 'Space') this.jump();
      if (code === 'KeyF') this.sellOnCounter();
      if (code === 'KeyE') this.askElder();
    });
    document.addEventListener('keyup', (e) => { for (const c of [keyOf(e), e.code]) { this.keys.delete(c); this.halted.delete(c); } });
    window.addEventListener('blur', () => { this.keys.clear(); this.halted.clear(); });
  }

  private resize(host: HTMLElement): void {
    const w = host.clientWidth || window.innerWidth, h = host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private get step(): TutorialStep { return this.state.tutorial.step; }
  private forward(): THREE.Vector3 { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

  // ── 튜토리얼 ─────────────────────────────────────
  private emit(e: TutorialEvent): void {
    this.hud.done(e.type);
    const before = this.state.tutorial.step;
    const r = tutorialStep(this.state.tutorial, e);
    this.state.tutorial = r.state;
    if (r.unlockCold) this.state.cold = { unlocked: true, value: TUNE.coldStart, frostbite: false, hold: true };
    for (const id of r.lines) this.say(id);
    // 시점 고정: 오프닝 · 추위 공개 모두 노인을 바라봄 (대사가 끝나면 풀림)
    if (r.lock) this.lockLook = this.elder.position.clone().setY(1.6);
    if (before !== r.state.step) this.onStepChanged(r.state.step);
  }

  private say(id: LineId): void {
    this.hud.queueLine('노인', LINES[id], { advance: LINE_ADVANCE[id], seconds: LINE_SECONDS[id] });
  }
  /** 튜토리얼 상태와 상관없는 행동 (예: 들기) */
  private did(a: LineAction): void { this.hud.done(a); }

  /** 동작이 끝난 순간: 지금 누르고 있는 이동 키를 놓은 것으로 친다 (다시 눌러야 움직임) */
  private haltMove(): void {
    for (const c of MOVE_KEYS) if (this.keys.has(c)) { this.keys.delete(c); this.halted.add(c); }
  }

  private onStepChanged(step: TutorialStep): void {
    const hints: Partial<Record<TutorialStep, string>> = {
      opening: '',
      tBaseMake: '눈밭에서 좌클릭을 꾹 (0.5초)',
      tBaseRoll: 'WASD 로 눈덩이를 밀며 굴리기',
      tTopMake: '옆 눈밭에서 윗공 만들기 (좌클릭 꾹)',
      tTopRoll: 'WASD 로 굴리기',
      tStack: '윗공을 들어 밑동 위에 올리기',
      tCarryIn: '눈사람을 들어 공방 안으로',
      tEyes: '연탄 통에서 연탄 집기',
      tEyesPlace: '점선 자리에 연탄 눈 두 개 붙이기',
      tSell: '눈사람을 판매대 깔개에 올려놓고 F',
      pBase: '밑동 만들기 → 우클릭으로 들고, 한 번 더 우클릭으로 내려놓기',
      pRedo: '밑동 위로 올라가 스페이스바로 밟아 부수기',
      pTop: '윗공 만들기',
      pStack: '윗공을 들고 밑동 가까이에서 좌클릭',
      pColdIntro: '',
      pColdEnter: '공방 안으로 들어가기',
      free: '',
    };
    if (step in hints) this.hud.setObjective(hints[step] ?? '');
    if (step === 'pColdEnter' && insideShop(this.pos.x, this.pos.z)) this.emit({ type: 'enterWorkshop' });
  }

  // ── 조작 ─────────────────────────────────────────
  private onLeftClick(): void {
    if (this.lockLook) return;
    if (this.hand.kind === 'carry') { this.tryStack(); return; }
    if (this.hand.kind === 'coal' && this.tryAttachEye()) return;
    if ((this.hand.kind === 'none' || this.hand.kind === 'coal') && this.aimCoal()) this.pickCoal();
  }

  private onRightClick(): void {
    if (this.lockLook) return;
    if (this.hand.kind === 'roll') {
      // 굴리던 눈덩이를 들어 올림
      const ball = this.newBall([this.hand.r]);
      this.scene.remove(this.hand.mesh);
      disposeObject(this.hand.mesh);
      this.hand = { kind: 'carry', ball, mesh: ballGroup(ball.radii) };
      this.scene.add(this.hand.mesh);
      this.sfx.play('click');
      this.did('lift');
      return;
    }
    if (this.hand.kind === 'carry') { this.drop(); return; }
    if (this.hand.kind === 'coal') { this.hand = { kind: 'none' }; this.hud.toast('연탄을 내려놨어요'); return; }
    // 빈손: 앞에 있는 눈덩이 · 눈사람 들기
    const target = this.lookTarget(TUNE.pickRange);
    if (!target) return;
    this.state.balls = this.state.balls.filter((b) => b !== target);
    this.removeMesh(target.id);
    target.idle = 0;
    this.hand = { kind: 'carry', ball: target, mesh: ballGroup(target.radii) };
    this.scene.add(this.hand.mesh);
    this.sfx.play('click');
    this.did('lift');
    if (target.radii.length >= 2) this.emit({ type: 'snowmanLifted' });
  }

  private newBall(radii: number[]): FieldBall {
    const id = this.state.nextId++;
    return { id, radii, x: 0, z: 0, rot: this.yaw, eyes: 0, idle: 0, keep: inTutorial(this.step) };
  }

  /** 시야 앞쪽 · 가까운 눈덩이 */
  private lookTarget(range: number, filter: (b: FieldBall) => boolean = () => true): FieldBall | null {
    const f = this.forward();
    let best: FieldBall | null = null, bestD = Infinity;
    for (const b of this.state.balls) {
      if (!filter(b)) continue;
      const dx = b.x - this.pos.x, dz = b.z - this.pos.z;
      const d = Math.hypot(dx, dz) - b.radii[0];
      if (d > range) continue;
      const dot = (dx * f.x + dz * f.z) / Math.max(0.01, Math.hypot(dx, dz));
      if (dot < 0.35) continue;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best;
  }

  private drop(): void {
    if (this.hand.kind !== 'carry') return;
    const ball = this.hand.ball;
    const f = this.forward();
    const dist = ball.radii[0] + 0.45;
    ball.x = this.pos.x + f.x * dist;
    ball.z = this.pos.z + f.z * dist;
    // 벽 너머에 놓이지 않게: 공방 안팎이 플레이어와 다르면 발밑 가까이에 둠
    if (insideShop(ball.x, ball.z) !== insideShop(this.pos.x, this.pos.z)) { ball.x = this.pos.x + f.x * 0.2; ball.z = this.pos.z + f.z * 0.2; }
    ball.rot = this.yaw; // 앞(+z)이 플레이어 쪽을 보게
    ball.idle = 0;
    this.scene.remove(this.hand.mesh);
    disposeObject(this.hand.mesh);
    this.hand = { kind: 'none' };
    this.state.balls.push(ball);
    this.addMesh(ball);
    this.haltMove();
    this.bursts.burst(new THREE.Vector3(ball.x, 0.05, ball.z), { count: 14, color: 0xffffff, speed: 1.2, up: 1 });
    this.sfx.play('click');
    const inside = insideShop(ball.x, ball.z);
    if (ball.radii.length >= 2) {
      if (inside) this.emit({ type: 'snowmanInside' });
      return;
    }
    // 실전 밑동 평가: 밖에 내려놓는 순간
    if (!inside && this.step === 'pBase' && this.state.baseId === null) {
      this.state.baseId = ball.id;
      this.emit({ type: 'baseDropped', judgement: judgeBase(ball.radii[0]) });
    }
  }

  private tryStack(): void {
    if (this.hand.kind !== 'carry' || this.hand.ball.radii.length !== 1) return;
    const top = this.hand.ball;
    const base = this.stackBase();
    if (!base) { this.hud.toast('밑동 가까이에서 눌러 주세요'); this.sfx.play('error'); return; }
    if (top.radii[0] >= base.radii[0]) { this.hud.toast('윗공이 밑동보다 크면 올릴 수 없어요'); this.sfx.play('error'); return; }
    base.radii = [base.radii[0], top.radii[0]];
    base.idle = 0;
    base.rot = Math.atan2(this.pos.x - base.x, this.pos.z - base.z);
    if (this.state.baseId === top.id) this.state.baseId = base.id;
    this.scene.remove(this.hand.mesh);
    disposeObject(this.hand.mesh);
    this.hand = { kind: 'none' };
    this.removeMesh(base.id);
    this.addMesh(base);
    this.arms.punchAttach();
    this.haltMove();
    this.bursts.burst(new THREE.Vector3(base.x, base.radii[0] * 2, base.z), { count: 30, color: 0xffffff, speed: 1.6, up: 1.5 });
    this.sfx.play('buy');
    this.emit({ type: 'stacked' });
  }

  /** 들고 있는 윗공을 올릴 수 있는 가까운 밑동 */
  private stackBase(): FieldBall | null {
    let base: FieldBall | null = null, bestD = Infinity;
    for (const b of this.state.balls) {
      if (b.radii.length !== 1) continue;
      const d = Math.hypot(b.x - this.pos.x, b.z - this.pos.z) - b.radii[0];
      if (d < TUNE.stackRange && d < bestD) { bestD = d; base = b; }
    }
    return base;
  }

  /** 화면 가운데 조준선이 연탄 통을 가리키나 (가까이에서) */
  private aimCoal(): boolean {
    if (!this.eyesAllowed()) return false;
    const origin = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const to = COAL_AIM.clone().sub(origin);
    const along = to.dot(dir);
    if (along < 0 || along > 2.8) return false;
    return to.addScaledVector(dir, -along).length() < 0.45;
  }

  /** 연탄 한 개 집기 (두 개까지 들 수 있음) */
  private pickCoal(): void {
    const n = this.hand.kind === 'coal' ? this.hand.n : 0;
    if (n >= 2) { this.hud.toast('연탄은 두 개까지 들 수 있어요'); return; }
    this.hand = { kind: 'coal', n: n + 1 };
    this.arms.punchAttach();
    this.sfx.play('click');
    this.emit({ type: 'coalPicked' });
  }

  /** 연탄 눈을 붙일 수 있는 눈사람 (조준한 것) */
  private eyeTarget(): FieldBall | null {
    return this.lookTarget(2.2, (b) => b.radii.length >= 2 && b.eyes < 2 && insideShop(b.x, b.z));
  }

  private eyesAllowed(): boolean {
    return !featureLocked(this.state, 'coalEyes') && !BEFORE_EYES.includes(this.step);
  }

  /** 들고 있는 연탄을 하나 붙인다. 붙였으면 true */
  private tryAttachEye(): boolean {
    if (!this.eyesAllowed() || this.hand.kind !== 'coal') return false;
    const t = this.eyeTarget();
    if (!t) return false;
    t.eyes++;
    this.hand = this.hand.n > 1 ? { kind: 'coal', n: this.hand.n - 1 } : { kind: 'none' };
    this.arms.punchAttach();
    this.refreshEyes(t);
    this.sfx.play('click');
    if (t.eyes >= 2) { this.state.guideSeen.coalEyes = true; this.emit({ type: 'eyesDone' }); }
    return true;
  }

  private nearElder(): boolean {
    return Math.hypot(this.elder.position.x - this.pos.x, this.elder.position.z - this.pos.z) < 3.2;
  }

  /** E: 노인에게 묻기 — 해금된 부속품을 어디에 붙이는지 알려 주고, 점선 자리를 잠깐 다시 보여 줌 */
  private askElder(): void {
    if (this.lockLook || inTutorial(this.step) || !this.nearElder()) return;
    if (!featureLocked(this.state, 'coalEyes') && this.state.guideSeen.coalEyes) {
      this.hud.queueLine('노인', LINES.askEyes);
      this.guideUntil = this.time + TUNE.guideShowSec;
    }
  }

  /** F: 판매대 깔개 위의 눈사람 팔기 (연탄 눈을 붙여도 저절로 팔리지 않는다) */
  private sellable(): FieldBall | null {
    if (this.lockLook || ['tCarryIn', 'tEyes', 'tEyesPlace'].includes(this.step) || BEFORE_EYES.includes(this.step)) return null;
    if (Math.hypot(this.pos.x - SELL_SPOT.x, this.pos.z - SELL_SPOT.z) > SELL_RADIUS + 2.2) return null;
    return this.state.balls.find((b) => b.radii.length >= 2 && this.onRug(b)) ?? null;
  }
  private sellOnCounter(): void {
    const t = this.sellable();
    if (t) this.sell(t);
  }

  private onRug(b: FieldBall): boolean { return Math.hypot(b.x - SELL_SPOT.x, b.z - SELL_SPOT.z) < SELL_RADIUS; }

  private sell(b: FieldBall): void {
    const rc = priceOf(b, this.state.tier.current);
    this.state.money += rc.total;
    this.state.sold++;
    this.state.balls = this.state.balls.filter((x) => x !== b);
    if (this.state.baseId === b.id) this.state.baseId = null;
    this.removeMesh(b.id);
    this.bursts.burst(new THREE.Vector3(b.x, 1, b.z), { count: 50, color: 0xffd34d, speed: 2, up: 2 });
    this.sfx.play('sell');
    this.hud.toast(`판매! ${rc.base}원 × ${rc.ratio.toFixed(2)}${rc.eyes ? ` + 연탄 눈 ${rc.eyes}원` : ''} = ${rc.total.toLocaleString('ko-KR')}원`);
    this.emit({ type: 'sold' });
  }

  private jump(): void {
    if (this.lockLook || this.airborne) return;
    const on = this.standingBall();
    // 튜토리얼(첫 판매) 중에는 부수기 막음
    this.stompTarget = on && !inTutorial(this.step) ? on.id : null;
    this.vy = TUNE.jumpSpeed;
    this.airborne = true;
  }

  /** 지금 올라서 있는 (바닥에 놓인) 눈덩이 */
  private standingBall(): FieldBall | null {
    for (const b of this.state.balls) {
      if (b.radii.length !== 1) continue;
      if (Math.hypot(b.x - this.pos.x, b.z - this.pos.z) < b.radii[0] * 0.9) return b;
    }
    return null;
  }

  private breakBall(b: FieldBall): void {
    const wasBase = this.state.baseId === b.id;
    if (wasBase) this.state.baseId = null;
    this.state.balls = this.state.balls.filter((x) => x !== b);
    this.removeMesh(b.id);
    this.bursts.burst(new THREE.Vector3(b.x, b.radii[0], b.z), { count: 90, color: 0xffffff, speed: 3, up: 2.5 });
    this.sfx.play('collapse');
    this.emit({ type: 'ballBroken', wasBase });
  }

  // ── 메시 ─────────────────────────────────────────
  private addMesh(b: FieldBall): void {
    const g = ballGroup(b.radii);
    g.position.set(b.x, 0, b.z);
    g.rotation.y = b.rot;
    this.scene.add(g);
    this.meshes.set(b.id, g);
    this.refreshEyes(b);
  }
  private removeMesh(id: number): void {
    const g = this.meshes.get(id);
    if (g) { this.scene.remove(g); disposeObject(g); this.meshes.delete(id); }
    this.eyeMeshes.delete(id);
  }
  private refreshEyes(b: FieldBall): void {
    const g = this.meshes.get(b.id);
    if (!g) return;
    const old = this.eyeMeshes.get(b.id);
    if (old) { g.remove(old); disposeObject(old); }
    const eg = new THREE.Group();
    const spots = eyeSpots(b.radii);
    const s = b.radii[b.radii.length - 1] / 0.4;
    for (let i = 0; i < Math.min(b.eyes, 2); i++) eg.add(mesh(new THREE.SphereGeometry(0.055 * s, 10, 8), mat(0x1b1b1b, { roughness: 1 }), spots[i].x, spots[i].y, spots[i].z));
    g.add(eg);
    this.eyeMeshes.set(b.id, eg);
  }

  // ── 매 프레임 ────────────────────────────────────
  update(dt: number): void {
    if (!this.locked) {
      // ESC 일시정지: 대사 시간 · 추위 · 눈 다시 쌓임 · 방치 · 애니메이션 · 노인 전부 멈추고 그림만 그린다
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.time += dt;
    if (this.hud.update(dt)) {
      // 대사 묶음이 다 끝남 → 시점 고정 풀고 다음 단계
      this.lockLook = null;
      this.emit({ type: 'linesDone' });
    }
    if (this.locked) {
      this.move(dt);
      this.updateHand(dt);
      this.updateWorld(dt);
    }
    this.updateCamera(dt);
    this.snow.update(dt);
    this.snowfall.points.position.set(this.pos.x, 0, this.pos.z);
    this.snowfall.update(dt, this.time, { temperature: -8, night: true });
    this.bursts.update(dt);
    this.updateHud();
    this.renderer.render(this.scene, this.camera);
  }

  private move(dt: number): void {
    if (this.lockLook) return;
    const f = this.forward();
    const right = new THREE.Vector3(-f.z, 0, f.x);
    const dir = new THREE.Vector3();
    if (this.keys.has('KeyW')) dir.add(f);
    if (this.keys.has('KeyS')) dir.sub(f);
    if (this.keys.has('KeyD')) dir.add(right);
    if (this.keys.has('KeyA')) dir.sub(right);
    let speed: number = this.hand.kind === 'roll' ? TUNE.rollSpeed : this.hand.kind === 'carry' ? TUNE.carrySpeed : TUNE.walkSpeed;
    if (this.state.cold.frostbite) speed *= TUNE.frostbiteSpeedMul;
    if (dir.lengthSq() > 0) this.pos.addScaledVector(dir.normalize(), speed * dt);
    this.collide();

    // 점프 · 눈덩이 위에 올라서기
    const on = this.standingBall();
    const ground = on ? on.radii[0] * 2 * 0.92 : 0;
    if (this.airborne) {
      this.vy -= TUNE.gravity * dt;
      this.feetY += this.vy * dt;
      if (this.vy < 0 && this.feetY <= ground) {
        this.feetY = ground;
        this.airborne = false;
        this.vy = 0;
        const target = this.stompTarget !== null ? this.state.balls.find((b) => b.id === this.stompTarget) : null;
        this.stompTarget = null;
        if (target && on === target) { this.breakBall(target); this.feetY = 0; }
      }
    } else {
      this.feetY += (ground - this.feetY) * Math.min(1, dt * 8);
    }

    const inside = insideShop(this.pos.x, this.pos.z);
    if (inside && !this.wasInside) this.emit({ type: 'enterWorkshop' });
    this.wasInside = inside;
    if (this.step === 'walk' && this.pos.distanceTo(DOOR) < TUNE.doorTriggerRadius) this.emit({ type: 'arriveDoor' });
  }

  private collide(): void {
    const p = this.pos;
    for (const b of COLLIDERS) {
      const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
      const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d < PLAYER_R) {
        if (d > 1e-4) { p.x = cx + (dx / d) * PLAYER_R; p.z = cz + (dz / d) * PLAYER_R; }
        else p.z = b.maxZ + PLAYER_R;
      }
    }
    // 완성된 눈사람은 밀고 지나갈 수 없음
    for (const b of this.state.balls) {
      if (b.radii.length < 2) continue;
      const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), min = b.radii[0] + PLAYER_R;
      if (d < min && d > 1e-4) { p.x = b.x + (dx / d) * min; p.z = b.z + (dz / d) * min; }
    }
    const fb = FIELD_BOUNDS;
    p.x = clamp(p.x, fb.minX + 1, fb.minX + fb.size - 1);
    p.z = clamp(p.z, fb.minZ + 1, fb.minZ + fb.size - 1.5);
  }

  private updateHand(dt: number): void {
    const f = this.forward();
    // 눈 모으기 (좌클릭 0.5초 꾹)
    if (this.hand.kind === 'none' && this.lmb && !this.lockLook && canMakeBall(this.step)) {
      const tx = this.pos.x + f.x * 1.0, tz = this.pos.z + f.z * 1.0;
      if (!insideShop(tx, tz) && this.snow.depthAt(tx, tz) > 0.3) {
        this.gatherHold += dt;
        if (this.gatherHold >= TUNE.gatherHoldSec) {
          this.gatherHold = 0;
          this.lmb = false;
          this.snow.carve(tx, tz, TUNE.gatherRadius);
          const m = ballGroup([TUNE.startRadius]);
          m.position.set(tx, 0, tz);
          this.scene.add(m);
          this.hand = { kind: 'roll', r: TUNE.startRadius, mesh: m };
          this.bursts.burst(new THREE.Vector3(tx, 0.1, tz), { count: 25, color: 0xffffff, speed: 1.2, up: 1 });
          this.sfx.play('click');
          this.emit({ type: 'ballCreated' });
        }
      } else this.gatherHold = 0;
    } else if (!this.lmb) this.gatherHold = 0;

    if (this.hand.kind === 'roll') {
      const h = this.hand;
      const dist = h.r + 0.45;
      const nx = this.pos.x + f.x * dist, nz = this.pos.z + f.z * dist;
      const prev = h.mesh.position.clone();
      h.mesh.position.set(nx, 0, nz);
      const moved = Math.hypot(nx - prev.x, nz - prev.z);
      if (moved > 1e-4 && moved < 1) {
        // 굴러가는 방향으로 회전 + 지나간 자리 눈 깎아 키우기
        const axis = new THREE.Vector3(nz - prev.z, 0, -(nx - prev.x)).normalize();
        const ballMesh = h.mesh.children[0];
        ballMesh.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, moved / h.r));
        const got = this.snow.carve(nx, nz, h.r * 0.75);
        const before = h.r;
        h.r = grow(h.r, got);
        const stop = autoStopRadius(this.step);
        if (stop !== null && h.r >= stop) h.r = stop;
        if (h.r !== before) this.rebuildRoll(h);
        if (stop !== null && h.r >= stop) { this.placeRolled(); this.emit({ type: 'autoStop' }); return; }
        if ((this.step === 'pTop' || this.step === 'pRedo') && h.r >= TUNE.topReadyR && this.state.baseId !== null) this.emit({ type: 'topReady' });
        if (got > 0 && Math.random() < 0.3) this.bursts.burst(new THREE.Vector3(nx, 0.05, nz), { count: 3, color: 0xffffff, speed: 0.6, up: 0.6 });
      }
    }
    if (this.hand.kind === 'carry') {
      // 가슴 높이로 받쳐 듦
      const b = this.hand.ball;
      const dist = b.radii[0] + 0.5;
      // 시점 고정 중에는 화면을 가리지 않게 천천히 내렸다가, 끝나면 다시 올린다
      this.lowerT += ((this.lockLook ? 1 : 0) - this.lowerT) * Math.min(1, dt * 2.5);
      const ease = this.lowerT * this.lowerT * (3 - 2 * this.lowerT);
      const height = b.radii.reduce((a, r) => a + 2 * r, 0);
      this.hand.mesh.position.set(this.pos.x + f.x * dist, this.feetY + 0.55 - ease * (height + 0.9), this.pos.z + f.z * dist);
      this.hand.mesh.rotation.y = this.yaw;
    }
  }

  /** 굴리는 동안은 메시를 새로 만들지 않고 크기만 키움 (바닥 기준이라 그대로 땅에 닿음) */
  private rebuildRoll(h: { r: number; mesh: THREE.Group }): void {
    h.mesh.scale.setScalar(h.r / TUNE.startRadius);
  }

  /** 튜토리얼 자동 멈춤: 굴리던 눈덩이를 그 자리에 둠 */
  private placeRolled(): void {
    if (this.hand.kind !== 'roll') return;
    const ball = this.newBall([this.hand.r]);
    ball.x = this.hand.mesh.position.x;
    ball.z = this.hand.mesh.position.z;
    this.scene.remove(this.hand.mesh);
    disposeObject(this.hand.mesh);
    this.hand = { kind: 'none' };
    this.state.balls.push(ball);
    this.addMesh(ball);
    this.haltMove();
    this.sfx.play('buy');
  }

  private updateWorld(dt: number): void {
    // 방치 소멸 (밖에 둔 것만, 튜토리얼 중 만든 것은 제외)
    const gone = tickIdle(this.state.balls, dt, (b) => insideShop(b.x, b.z));
    for (const id of gone) {
      const b = this.state.balls.find((x) => x.id === id);
      if (!b) continue;
      const wasBase = this.state.baseId === id;
      this.state.balls = this.state.balls.filter((x) => x !== b);
      this.removeMesh(id);
      this.hud.toast('밖에 너무 오래 둔 눈덩이가 녹아 사라졌어요');
      if (wasBase) { this.state.baseId = null; this.emit({ type: 'baseLost' }); }
    }
    for (const b of this.state.balls) {
      const g = this.meshes.get(b.id);
      const left = TUNE.idleLimitSec - b.idle;
      if (g) g.scale.setScalar(left < TUNE.idleFadeSec ? Math.max(0.2, left / TUNE.idleFadeSec) : 1);
    }
    // 추위
    const warm = insideShop(this.pos.x, this.pos.z) && this.pos.distanceTo(HEATER) < TUNE.heaterRadius;
    const wasFrost = this.state.cold.frostbite;
    this.state.cold = tickCold(this.state.cold, dt, warm);
    if (!wasFrost && this.state.cold.frostbite) { this.hud.toast('동상에 걸렸어요! 공방 히터 옆에서 오래 쉬어야 해요'); this.sfx.play('alert'); }
    if (wasFrost && !this.state.cold.frostbite) this.hud.toast('동상이 나았어요');
    // 노인: 첫 판매 뒤에는 공방 안에서 지켜봄
    const target = inTutorial(this.step) ? ELDER_DOOR : ELDER_INSIDE;
    this.elder.position.lerp(target, Math.min(1, dt * 1.5));
    this.elder.rotation.y = Math.atan2(this.pos.x - this.elder.position.x, this.pos.z - this.elder.position.z);
  }

  private updateCamera(dt: number): void {
    const k = 1 - Math.exp(-dt * 4);
    // 시점 연동: 작은 눈덩이 → 낮게 · 내려다봄, 커질수록 올라감
    let eye: number = TUNE.eyeHeight, bias = 0;
    if (this.hand.kind === 'roll') {
      const t = clamp((this.hand.r - TUNE.startRadius) / (0.72 - TUNE.startRadius), 0, 1);
      eye = TUNE.rollEyeLow + (TUNE.eyeHeight - TUNE.rollEyeLow) * t;
      bias = TUNE.rollPitchLow + (TUNE.rollPitchHigh - TUNE.rollPitchLow) * t;
    }
    this.eye += (eye - this.eye) * k;
    this.pitchBias += (bias - this.pitchBias) * k;
    this.camera.position.set(this.pos.x, this.feetY + this.eye, this.pos.z);
    if (this.lockLook) {
      // 시점 고정 연출: 대상 쪽으로 부드럽게 돌림
      const d = this.lockLook.clone().sub(this.camera.position);
      const ty = Math.atan2(-d.x, -d.z);
      const tp = Math.atan2(d.y, Math.hypot(d.x, d.z));
      const dy = Math.atan2(Math.sin(ty - this.yaw), Math.cos(ty - this.yaw));
      this.yaw += dy * k;
      this.pitch += (tp - this.pitch) * k;
    }
    const pitch = clamp(this.pitch + this.pitchBias, -1.45, 1.3);
    this.camera.quaternion.setFromEuler(new THREE.Euler(pitch, this.yaw, 0, 'YXZ'));
    const moving = this.locked && !this.lockLook && ['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((c) => this.keys.has(c)) ? 1 : 0;
    const pose: ArmPose = this.hand.kind === 'roll' || (this.lmb && this.gatherHold > 0) ? 'roll' : this.hand.kind === 'carry' ? 'carry' : 'idle';
    const lower = this.hand.kind === 'carry' ? this.lowerT * this.lowerT * (3 - 2 * this.lowerT) : 0;
    this.arms.update(dt, pose, moving, this.state.cold.frostbite ? 1 : this.state.cold.value > 75 ? 0.4 : 0, lower);
  }

  /** 지금 할 수 있는 행동 안내 (화면 가운데 아래) */
  private contextTip(): string {
    const h = this.hand;
    const nearCounter = Math.hypot(this.pos.x - SELL_SPOT.x, this.pos.z - SELL_SPOT.z) < SELL_RADIUS + 2.2;
    if (h.kind === 'roll') return '우클릭으로 들기';
    if (h.kind === 'carry') {
      if (h.ball.radii.length >= 2) return nearCounter ? '우클릭으로 놓기' : '우클릭으로 내려놓기';
      return this.stackBase() ? '좌클릭으로 눈덩이 올리기' : '우클릭으로 내려놓기';
    }
    if (h.kind === 'coal') {
      if (this.eyeTarget()) return '좌클릭으로 붙이기';
      if (h.n < 2 && this.aimCoal()) return '좌클릭으로 집기';
      return `연탄 ${h.n}개 · 우클릭으로 내려놓기`;
    }
    if (!this.airborne && this.standingBall() && !inTutorial(this.step)) return '스페이스: 밟아 부수기';
    if (this.aimCoal()) return '좌클릭으로 집기';
    if (this.lookTarget(TUNE.pickRange)) return '우클릭으로 들기';
    if (this.sellable()) return 'F: 판매';
    if (!inTutorial(this.step) && this.state.guideSeen.coalEyes && this.nearElder()) return 'E: 노인에게 묻기';
    const f = this.forward();
    const tx = this.pos.x + f.x, tz = this.pos.z + f.z;
    if (canMakeBall(this.step) && !insideShop(tx, tz) && this.snow.depthAt(tx, tz) > 0.3) return '좌클릭 꾹: 눈 뭉치기';
    return '';
  }

  private updateHud(): void {
    const s = this.state;
    const tier = FIELD_TIERS[s.tier.current];
    const next = TIER_ORDER.map((id) => FIELD_TIERS[id]).find((t) => t.stage === tier.stage + 1);
    this.hud.setStatus({
      money: s.money,
      tier: `${tier.stage}단계 · ${tier.name}`,
      next: next ? `다음: ${next.name} ${next.unlockCost.toLocaleString('ko-KR')}원 🔒` : '',
      show: !['walk', 'opening'].includes(this.step),
    });
    this.hud.setCold(s.cold.unlocked, s.cold.value, s.cold.frostbite, vignetteOf(s.cold));
    this.hud.setGather(this.gatherHold / TUNE.gatherHoldSec);
    const r = this.hand.kind === 'roll' ? this.hand.r : this.hand.kind === 'carry' ? this.hand.ball.radii[0] : 0;
    void r; // 눈덩이 크기(지름)는 숫자로 보여 주지 않는다
    this.hud.setSize('');
    this.hud.setTip(this.lockLook ? '' : this.contextTip());
    this.coalHeld.visible = this.hand.kind === 'coal';
    if (this.hand.kind === 'coal') this.coalHeld.children.forEach((c, i) => { c.visible = i < (this.hand as { n: number }).n; });
    // 연탄 눈 점선 자리 (붙이면 사라짐)
    const marks: { x: number; y: number }[] = [];
    // 점선은 처음 한 번만 (그 뒤로는 노인에게 물었을 때 잠깐)
    if (this.eyesAllowed() && ((this.hand.kind === 'coal' && !s.guideSeen.coalEyes) || this.time < this.guideUntil)) {
      const w = this.renderer.domElement.clientWidth, h = this.renderer.domElement.clientHeight;
      for (const b of s.balls) {
        if (b.radii.length < 2 || b.eyes >= 2 || !insideShop(b.x, b.z)) continue;
        if (Math.hypot(b.x - this.pos.x, b.z - this.pos.z) > 6) continue;
        const g = this.meshes.get(b.id);
        if (!g) continue;
        g.updateMatrixWorld();
        for (const sp of eyeSpots(b.radii).slice(b.eyes)) {
          const v = g.localToWorld(sp.clone()).project(this.camera);
          if (v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1) marks.push({ x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h });
        }
      }
    }
    this.hud.setEyeMarks(marks);
  }
}
