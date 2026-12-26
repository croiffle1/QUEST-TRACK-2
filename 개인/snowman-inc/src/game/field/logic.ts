/** 1인칭 필드 모드의 순수 규칙 (Three.js 없음 → 단위 테스트 가능) */
import type {
  BaseJudgement, ColdState, FieldBall, FieldState, FieldTierId, FieldTierSpec, TutorialState, TutorialStep,
} from '../types';
import { clamp } from '../util';

// ── 조정 값은 모두 여기 ─────────────────────────────
export const TUNE = {
  // 이동
  walkSpeed: 4.2,
  rollSpeed: 2.6,
  carrySpeed: 2.9,
  frostbiteSpeedMul: 0.6,
  eyeHeight: 1.6,
  jumpSpeed: 4.6,
  gravity: 13,
  // 눈덩이
  gatherHoldSec: 0.5,
  gatherRadius: 0.9,
  startRadius: 0.13,
  snowDepth: 0.1,          // 눈 두께 (m). 깎은 면적 × 두께 = 눈덩이에 붙는 부피
  maxRadius: 0.85,
  regenPerSec: 0.025,      // 깎인 눈이 다시 쌓이는 속도 (1 = 가득)
  stackRange: 1.9,
  pickRange: 1.7,
  idleLimitSec: 90,        // 밖에 둔 눈덩이가 사라지기까지
  idleFadeSec: 10,
  // 밑동 평가 · 튜토리얼 자동 멈춤
  baseMin: 0.42,           // 값 매기기용 (듬직함 점수 범위)
  baseMax: 0.68,
  baseIdealCm: 100,        // 실전 밑동 평가: 지름 100cm 가 딱 좋음
  baseTolCm: 2,            // 100cm 에서 2cm 이상 벗어나면 다시 만들라고 함
  guideShowSec: 8,         // 노인에게 물으면 붙일 자리를 다시 보여 주는 시간
  tutBaseR: 0.5,
  tutTopR: 0.33,
  topReadyR: 0.28,
  // 카메라 연동
  rollEyeLow: 1.05,
  rollPitchLow: -0.62,
  rollPitchHigh: -0.18,
  // 추위 (% / 초)
  coldStart: 30,
  coldRiseOutside: 0.5,
  coldRecoverInside: 3,
  frostbiteRecover: 0.25,
  frostbiteClearAt: 40,
  // 공방 · 노인
  doorTriggerRadius: 4,
  heaterRadius: 7,
} as const;

// ── 단계 (1단계만 플레이, 2·3단계는 구조만) ──────────
export const FIELD_TIERS: Record<FieldTierId, FieldTierSpec> = {
  normal: { id: 'normal', stage: 1, name: '일반 눈', basePrice: 100, maxRatio: 1.5, unlockCost: 0, features: ['roll', 'stack', 'coalEyes', 'sell', 'cold'] },
  firstSnow: { id: 'firstSnow', stage: 2, name: '첫눈', basePrice: 250, maxRatio: 1.6, unlockCost: 2500, features: ['roll', 'stack', 'coalEyes', 'sell', 'cold', 'parts', 'heaterMelt'] },
  eternal: { id: 'eternal', stage: 3, name: '만년설', basePrice: 600, maxRatio: 1.8, unlockCost: 7000, features: ['roll', 'stack', 'coalEyes', 'sell', 'cold', 'parts', 'heaterMelt', 'cart', 'automation'] },
};
export const TIER_ORDER: FieldTierId[] = ['normal', 'firstSnow', 'eternal'];
/** 아직 열리지 않은 기능 (1단계에서는 잠금) */
export function featureLocked(state: FieldState, f: FieldTierSpec['features'][number]): boolean {
  return !FIELD_TIERS[state.tier.current].features.includes(f);
}
/** 돈으로 열 수 있는 다음 단계 (구조만 — 1단계 빌드에서는 열어도 플레이는 잠김) */
export function nextTier(state: FieldState): FieldTierSpec | null {
  const i = TIER_ORDER.indexOf(state.tier.current);
  const id = TIER_ORDER[i + 1];
  return id ? FIELD_TIERS[id] : null;
}

export const COAL_EYE_BONUS = 10;

export function createFieldState(): FieldState {
  return {
    money: 0,
    sold: 0,
    tier: { current: 'normal', unlocked: { normal: true, firstSnow: false, eternal: false } },
    cold: { unlocked: false, value: 0, frostbite: false, hold: false },
    tutorial: { step: 'walk', breakHintShown: false, awaitingBreakChoice: false, topHintShown: false },
    balls: [],
    baseId: null,
    nextId: 1,
    guideSeen: {},
  };
}

// ── 눈덩이 크기 ────────────────────────────────────
export const volumeOf = (r: number): number => (4 / 3) * Math.PI * r ** 3;
export const radiusOf = (v: number): number => Math.cbrt((3 * v) / (4 * Math.PI));
/** 깎은 눈 면적(m², 가득 쌓인 눈 기준)만큼 키운 반지름 */
export function grow(r: number, clearedArea: number): number {
  return Math.min(TUNE.maxRadius, radiusOf(volumeOf(r) + clearedArea * TUNE.snowDepth));
}

/** r = 반지름(m). 지름(cm) = r × 200 */
export function judgeBase(r: number): BaseJudgement {
  const d = r * 200;
  if (d <= TUNE.baseIdealCm - TUNE.baseTolCm) return 'small';
  if (d >= TUNE.baseIdealCm + TUNE.baseTolCm) return 'big';
  return 'ok';
}

// ── 값 매기기 ──────────────────────────────────────
/** 모양 비율 0~1: 밑동이 듬직한지 + 윗공/밑동 비율이 0.65 에 가까운지 */
export function shapeScore(radii: number[]): number {
  if (radii.length < 2) return 0;
  const [b, t] = radii;
  const mid = (TUNE.baseMin + TUNE.baseMax) / 2;
  const size = clamp(1 - Math.abs(b - mid) / 0.3, 0, 1);
  const prop = clamp(1 - Math.abs(t / b - 0.65) / 0.35, 0, 1);
  return 0.5 * size + 0.5 * prop;
}
export interface Receipt { base: number; ratio: number; eyes: number; total: number }
export function priceOf(ball: Pick<FieldBall, 'radii' | 'eyes'>, tier: FieldTierId = 'normal'): Receipt {
  const spec = FIELD_TIERS[tier];
  const ratio = Math.round((1 + (spec.maxRatio - 1) * shapeScore(ball.radii)) * 100) / 100;
  const base = Math.round(spec.basePrice * ratio);
  const eyes = ball.eyes >= 2 ? COAL_EYE_BONUS : 0;
  return { base: spec.basePrice, ratio, eyes, total: base + eyes };
}

// ── 추위 ───────────────────────────────────────────
export function tickCold(c: ColdState, dt: number, insideWarm: boolean): ColdState {
  if (!c.unlocked) return c;
  if (c.hold && !insideWarm) return c;
  const n = { ...c, hold: insideWarm ? false : c.hold };
  if (n.frostbite) {
    if (insideWarm) n.value = Math.max(0, n.value - TUNE.frostbiteRecover * dt);
    else n.value = 100;
    if (n.value <= TUNE.frostbiteClearAt) n.frostbite = false;
    return n;
  }
  n.value = clamp(n.value + (insideWarm ? -TUNE.coldRecoverInside : TUNE.coldRiseOutside) * dt, 0, 100);
  if (n.value >= 100) n.frostbite = true;
  return n;
}
/** 화면 테두리 파란 정도 0~1 (30% 에서 아주 살짝) */
export function vignetteOf(c: ColdState): number {
  if (!c.unlocked) return 0;
  return c.frostbite ? 0.85 : clamp(0.08 + (c.value - 30) / 100, 0.04, 0.7);
}

// ── 대사 (그대로) ──────────────────────────────────
export const LINES = {
  opening1: '어이, 거기 외투 껴입은 친구. 빚쟁이한테 쫓겨 온 얼굴이군.',
  opening2: '이 공방은 돈다발이 아니라 눈사람으로 장부를 채우는 곳이야.',
  make: '눈밭에서 좌클릭을 꾹 눌러 주변 눈을 모아 눈덩이를 만들어.',
  roll: '그대로 눈 위에서 눈덩이를 밀고 다니면 지나간 자리의 눈이 모이면서 커질거다.',
  baseDone: '좋아, 딱 그 정도면 돼. 그 자리에 그대로 두고 이젠 똑같은 방법으로 윗공을 만들어보자고.',
  lift: '다 만든 눈덩이는 우클릭으로 들어 올려.',
  stack: '눈덩이를 들고 있을 때 좌클릭을 누르면 들고있는 눈이 밑동 위에 턱 올라갈 거야.',
  carryIn: '이제 우클릭으로 눈사람을 통째로 들어서 공방 안으로 가져와.',
  eyes: '공방에 들어왔으면 대충 연탄눈이라도 붙여 봐. 눈만 달아도 훨씬 비싸게 팔 수 있거든.',
  eyesGuide: '점선으로 보이는 자리에 붙이면 돼. 붙일 자리는 이번만 보여 주는 거니까, 다음부터 헷갈리면 나한테 와서 물어봐.',
  sellHint: '다 붙였으면 눈사람을 판매대 깔개에 올려놓고 F를 눌러 팔아 봐.',
  askEyes: '연탄 눈은 윗공 정면에, 가운데에서 양옆으로 살짝 벌려서 두 개 붙이면 돼. 자리를 다시 보여 주마.',
  practice: '좋아. 그럼 너가 직접 눈사람을 만들어보라고. 안에서 내가 어느정도 지켜봐주고 있으마.',
  small: '그렇게 쪼그만 걸 밑동이라고 하면 바람 한 번에 날아가.',
  big: '욕심이 과하네. 윗공 올리기도 전에 주저앉겠어.',
  ok: '오, 그 정도면 듬직하군.',
  okTop: '이제 그 위에 올릴 몫을 준비해 봐.',
  noNeed: '이번 건 굳이 부술 필요 없겠어. 그대로 두자고.',
  mustBreak: '그건 깨부수고 다시 만들어 봐.',
  nagBreak: '그 밑동부터 먼저 깨부숴. 그래야 제대로 된 눈사람이 나오지.',
  breakHint: '마음에 안 들면 눈덩이를 든 상태에서 우클릭을 한 번 더 눌러 바닥에 내려놓고, 위로 올라가서 점프(스페이스바)로 밟아 깨부숴.',
  broke: '잘 깼어. 아까 깎인 눈은 금방 다시 쌓일 테니 다시 뭉쳐 봐.',
  kept: '뭐, 굳이 안 부숴도 될 것 같군. 그대로 이어서 윗공을 만들어 봐.',
  topDone: '그다음은 알고 있지? 그걸 들어서 밑동 위에 올려 봐.',
  cold1: '자네, 작업하면서 춥진 않았나?',
  cold2: '일단 공방 안으로 들어와.',
  cold3: '밖에서 작업을 너무 오래하면 추워서 동상에 걸릴 수 있으니 조심해. 한 번 동상에 걸리면 회복하는 데 시간이 무지막지하게 걸릴 거다.',
} as const;
export type LineId = keyof typeof LINES;

/** 이 행동을 하면 그 대사를 바로 넘긴다 (아직 안 나온 대사면 건너뜀) */
export type LineAction = TutorialEvent['type'] | 'lift';
export const LINE_ADVANCE: Partial<Record<LineId, LineAction[]>> = {
  make: ['ballCreated'],
  roll: ['autoStop'],
  baseDone: ['ballCreated'],
  lift: ['lift'],
  stack: ['stacked'],
  carryIn: ['snowmanInside'],
  eyes: ['coalPicked'],
  eyesGuide: ['eyesDone'],
  sellHint: ['sold'],
  practice: ['ballCreated'],
  mustBreak: ['ballBroken'],
  breakHint: ['ballBroken', 'ballCreated'],
  noNeed: ['ballCreated'],
  okTop: ['ballCreated'],
  broke: ['ballCreated'],
  nagBreak: ['ballBroken'],
  topDone: ['stacked'],
};
/** 대사마다 보여 주는 시간(초)을 따로 정할 때 */
export const LINE_SECONDS: Partial<Record<LineId, number>> = { opening1: 2.6 };

// ── 튜토리얼 상태 기계 ─────────────────────────────
export type TutorialEvent =
  | { type: 'arriveDoor' }
  | { type: 'linesDone' }
  | { type: 'ballCreated' }
  | { type: 'autoStop' }
  | { type: 'stacked' }
  | { type: 'snowmanInside' }
  | { type: 'coalPicked' }
  | { type: 'eyesDone' }
  | { type: 'sold' }
  | { type: 'baseDropped'; judgement: BaseJudgement }
  | { type: 'ballBroken'; wasBase: boolean }
  | { type: 'baseLost' }
  | { type: 'topReady' }
  | { type: 'snowmanLifted' }
  | { type: 'enterWorkshop' };

export interface TutorialResult {
  state: TutorialState;
  lines: LineId[];
  /** 대사가 나오는 동안 시점 고정 */
  lock: boolean;
  /** 추위 시스템을 지금 켬 */
  unlockCold: boolean;
}

export function tutorialStep(s: TutorialState, e: TutorialEvent): TutorialResult {
  const out: TutorialResult = { state: { ...s }, lines: [], lock: false, unlockCold: false };
  const go = (step: TutorialStep, ...lines: LineId[]): TutorialResult => {
    out.state.step = step;
    out.lines.push(...lines);
    return out;
  };
  switch (s.step) {
    case 'walk':
      if (e.type === 'arriveDoor') { out.lock = true; return go('opening', 'opening1', 'opening2'); }
      break;
    case 'opening':
      if (e.type === 'linesDone') return go('tBaseMake', 'make');
      break;
    case 'tBaseMake':
      if (e.type === 'ballCreated') return go('tBaseRoll', 'roll');
      break;
    case 'tBaseRoll':
      if (e.type === 'autoStop') return go('tTopMake', 'baseDone');
      break;
    case 'tTopMake':
      if (e.type === 'ballCreated') return go('tTopRoll');
      break;
    case 'tTopRoll':
      if (e.type === 'autoStop') return go('tStack', 'lift', 'stack');
      break;
    case 'tStack':
      if (e.type === 'stacked') return go('tCarryIn', 'carryIn');
      break;
    case 'tCarryIn':
      if (e.type === 'snowmanInside') return go('tEyes', 'eyes');
      break;
    case 'tEyes':
      // 연탄을 집는 순간 붙일 자리(점선) 이야기
      if (e.type === 'coalPicked') return go('tEyesPlace', 'eyesGuide');
      break;
    case 'tEyesPlace':
      if (e.type === 'eyesDone') return go('tSell', 'sellHint');
      break;
    case 'tSell':
      if (e.type === 'sold') return go('pBase', 'practice');
      break;
    case 'pBase':
      if (e.type === 'baseDropped') {
        // 평가 먼저 → 부수는 법 → (딱 맞으면) 안 부숴도 됨 + 윗공 / (벗어나면) 부수고 다시
        out.lines.push(e.judgement);
        out.state.awaitingBreakChoice = false;
        if (e.judgement === 'ok') {
          out.lines.push('breakHint');
          out.state.breakHintShown = true;
          return go('pTop', 'noNeed', 'okTop');
        }
        out.lines.push('mustBreak');
        if (!s.breakHintShown) { out.lines.push('breakHint'); out.state.breakHintShown = true; }
        return go('pRedo');
      }
      break;
    case 'pRedo':
      // 크기가 안 맞는 밑동: 깨부수면 다시 만들어 평가받는다
      if (e.type === 'ballBroken' && e.wasBase) { out.state.awaitingBreakChoice = false; return go('pBase', 'broke'); }
      if (e.type === 'baseLost') { out.state.awaitingBreakChoice = false; return go('pBase'); }
      if (e.type === 'ballCreated' && !s.awaitingBreakChoice) { out.state.awaitingBreakChoice = true; out.lines.push('nagBreak'); return out; }
      if (e.type === 'topReady' && !s.topHintShown) { out.state.topHintShown = true; return go('pStack', 'topDone'); }
      if (e.type === 'stacked') return go('pStack');
      break;
    case 'pTop':
      if (e.type === 'baseLost') { out.state.awaitingBreakChoice = false; return go('pBase'); }
      if (e.type === 'ballBroken' && e.wasBase) {
        out.state.awaitingBreakChoice = false;
        return go('pBase', 'broke');
      }
      if (e.type === 'ballCreated' && s.awaitingBreakChoice) {
        out.state.awaitingBreakChoice = false;
        return go('pTop', 'kept');
      }
      if (e.type === 'topReady' && !s.topHintShown) {
        out.state.topHintShown = true;
        out.state.awaitingBreakChoice = false;
        return go('pStack', 'topDone');
      }
      if (e.type === 'stacked') { out.state.awaitingBreakChoice = false; return go('pStack'); }
      break;
    case 'pStack':
      if (e.type === 'ballBroken' && e.wasBase) return go('pBase', 'broke');
      if (e.type === 'baseLost') return go('pBase');
      if (e.type === 'snowmanLifted') { out.lock = true; out.unlockCold = true; return go('pColdIntro', 'cold1', 'cold2'); }
      break;
    case 'pColdIntro':
      if (e.type === 'linesDone') return go('pColdEnter');
      if (e.type === 'enterWorkshop') return go('free', 'cold3');
      break;
    case 'pColdEnter':
      if (e.type === 'enterWorkshop') return go('free', 'cold3');
      break;
    case 'free':
      break;
  }
  return out;
}

/** 튜토리얼(첫 판매) 중인지: 이때 만든 것은 사라지지 않고, 부수기도 막음 */
export const inTutorial = (step: TutorialStep): boolean => step.startsWith('t') || step === 'walk' || step === 'opening';
/** 지금 단계에서 눈덩이를 새로 만들 수 있는지 */
export const canMakeBall = (step: TutorialStep): boolean =>
  !['walk', 'opening', 'tBaseRoll', 'tTopRoll', 'tStack', 'tCarryIn', 'tEyes', 'tEyesPlace', 'tSell'].includes(step);
/** 튜토리얼 자동 멈춤 크기 (없으면 null) */
export function autoStopRadius(step: TutorialStep): number | null {
  if (step === 'tBaseRoll') return TUNE.tutBaseR;
  if (step === 'tTopRoll') return TUNE.tutTopR;
  return null;
}

/** 방치 타이머: 밖에 둔 것만 흐르고, 넘으면 사라짐. 사라진 id 목록을 돌려줌 */
export function tickIdle(balls: FieldBall[], dt: number, isInside: (b: FieldBall) => boolean): number[] {
  const gone: number[] = [];
  for (const b of balls) {
    if (b.keep || isInside(b)) { b.idle = 0; continue; }
    b.idle += dt;
    if (b.idle >= TUNE.idleLimitSec) gone.push(b.id);
  }
  return gone;
}
