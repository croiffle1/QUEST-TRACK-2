/** 눈사람 공방 — 게임 전체에서 함께 쓰는 타입 */

// ── 눈 ─────────────────────────────────────────────
export type SnowTypeId = 'normal' | 'firstSnow' | 'squeaky' | 'sleet' | 'glacier' | 'dirty';

export type Tag =
  | 'lucky'
  | 'fluffy'
  | 'sturdy'
  | 'wet'
  | 'sparkly'
  | 'dirty'
  | 'classic'
  | 'cute'
  | 'cozy'
  | 'cool'
  | 'festive';

export interface SnowSpec {
  id: SnowTypeId;
  name: string;
  desc: string;
  /** 눈 1단위 기본 가격 */
  price: number;
  /** 녹는 속도를 나누는 값 (클수록 오래 버팀) */
  durability: number;
  /** 0~1 재질 품질 (감정 점수에 반영) */
  quality: number;
  tags: Tag[];
  color: number;
}

export type Inventory = Record<SnowTypeId, number>;

// ── 파츠 ───────────────────────────────────────────
export type PartSlot = 'nose' | 'eyes' | 'arms' | 'neck' | 'face' | 'head' | 'hand';
export type PartId =
  | 'carrot'
  | 'coal'
  | 'button'
  | 'branch'
  | 'scarf'
  | 'sunglasses'
  | 'santaHat'
  | 'broom';

export interface PartSpec {
  id: PartId;
  name: string;
  slot: PartSlot;
  /** 필수 파츠(코·눈·팔) 여부 */
  required: boolean;
  /** 고급 파츠 해금 업그레이드가 있어야 쓸 수 있음 */
  premium: boolean;
  price: number;
  tags: Tag[];
}

// ── 눈사람 ─────────────────────────────────────────
export interface SnowBall {
  snow: SnowTypeId;
  /** 반지름 (월드 단위) */
  radius: number;
  /** 바로 아래 눈덩이 중심 기준 좌우 어긋남 (0단은 항상 0) */
  offsetX: number;
}

export interface Snowman {
  id: number;
  /** 아래(0) → 위 순서, 2~3개 */
  balls: SnowBall[];
  parts: PartId[];
  /** 1 = 새것, 0 = 다 녹음 */
  condition: number;
}

// ── 감정 ───────────────────────────────────────────
export type Grade = 'C' | 'B' | 'A' | 'S' | 'SS' | 'SSS';

export interface GradeBreakdown {
  golden: number;
  balance: number;
  partMatch: number;
  quality: number;
}

export interface GradeResult {
  grade: Grade;
  /** 0~1 종합 점수 */
  score: number;
  breakdown: GradeBreakdown;
  collapsed: boolean;
  collapseReason: string | null;
  price: number;
  tip: number;
  legend: boolean;
  notes: string[];
}

// ── 주문 ───────────────────────────────────────────
export interface Order {
  id: number;
  customer: string;
  /** 손님 3D 모습(옷 색 등)을 정하는 값 */
  seed: number;
  wantTiers: 2 | 3;
  wantTags: Tag[];
  wantParts: PartId[];
  rewardMult: number;
  /** 남은 기다림 (게임 시간, 시) */
  patience: number;
  maxPatience: number;
}

// ── 업그레이드 ─────────────────────────────────────
export type UpgradeId = 'snowBlower' | 'shade' | 'freezer' | 'premiumParts' | 'penguin' | 'rudolph';
export type Upgrades = Record<UpgradeId, boolean>;

export interface UpgradeSpec {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  cost: number;
}

// ── 이벤트 ─────────────────────────────────────────
export type VillainKind = 'rabbit' | 'elk' | 'kid';
export type VisitorKind = 'appraiser' | 'youtuber';

interface EventBase {
  id: number;
  /** 남은 시간 (게임 시간, 시) */
  timeLeft: number;
  duration: number;
}

export interface VillainEvent extends EventBase {
  type: 'villain';
  kind: VillainKind;
  targetSlot: number;
}

export interface VisitorEvent extends EventBase {
  type: 'visitor';
  kind: VisitorKind;
}

export type GameEvent = VillainEvent | VisitorEvent;

// ── 시간 ───────────────────────────────────────────
export interface Clock {
  /** 12월 n일 */
  day: number;
  /** 0 ~ 24 (소수) */
  hour: number;
}

export type DayPhase = 'dawn' | 'day' | 'evening' | 'night';

// ── 전체 상태 ──────────────────────────────────────
export interface DisplaySlot {
  snowman: Snowman | null;
}

export interface GameStats {
  sold: number;
  collapsed: number;
  bestGrade: Grade | null;
}

export interface GameState {
  money: number;
  /** 누적 매출 (목표 달성 판정용) */
  revenue: number;
  clock: Clock;
  temperature: number;
  inventory: Inventory;
  upgrades: Upgrades;
  /** 작업대에서 조립 중인 설계도 */
  bench: Snowman;
  orders: Order[];
  display: DisplaySlot[];
  events: GameEvent[];
  fame: number;
  legendMade: boolean;
  over: null | 'win' | 'lose';
  nextId: number;
  stats: GameStats;
  log: string[];
}

// ── 1인칭 필드 모드 (눈 굴리기 · 튜토리얼 · 추위) ──────────
/** 눈 단계. 1단계만 플레이 가능, 2·3단계는 해금 구조만 정의 */
export type FieldTierId = 'normal' | 'firstSnow' | 'eternal';

export interface FieldTierSpec {
  id: FieldTierId;
  stage: 1 | 2 | 3;
  name: string;
  /** 눈사람 기본가 (원) */
  basePrice: number;
  /** 모양 비율로 받는 최대 배수 */
  maxRatio: number;
  /** 해금에 필요한 돈 (0 = 처음부터) */
  unlockCost: number;
  /** 이 단계에서 쓸 수 있는 기능 */
  features: FieldFeature[];
}

export type FieldFeature = 'roll' | 'stack' | 'coalEyes' | 'sell' | 'cold' | 'parts' | 'heaterMelt' | 'cart' | 'automation';

export interface FieldTierProgress {
  current: FieldTierId;
  unlocked: Record<FieldTierId, boolean>;
}

/** 추위 · 동상 */
export interface ColdState {
  /** 실전에서 완성된 눈사람을 처음 들 때 켜짐 */
  unlocked: boolean;
  /** 0~100 (%) */
  value: number;
  frostbite: boolean;
  /** 연출 중에는 값이 움직이지 않음 (공방에 들어갈 때까지 유지) */
  hold: boolean;
}

/** 튜토리얼 단계 (t = 첫 판매 튜토리얼, p = 실전) */
export type TutorialStep =
  | 'walk'
  | 'opening'
  | 'tBaseMake'
  | 'tBaseRoll'
  | 'tTopMake'
  | 'tTopRoll'
  | 'tStack'
  | 'tCarryIn'
  | 'tEyes'
  | 'tEyesPlace'
  | 'tSell'
  | 'pBase'
  | 'pRedo'
  | 'pTop'
  | 'pStack'
  | 'pColdIntro'
  | 'pColdEnter'
  | 'free';

export type BaseJudgement = 'small' | 'big' | 'ok';

export interface TutorialState {
  step: TutorialStep;
  /** 부수기 안내를 이미 했는지 (최초 1회) */
  breakHintShown: boolean;
  /** 밑동 평가 뒤 부술지 / 이어 갈지 기다리는 중 */
  awaitingBreakChoice: boolean;
  /** 윗공 완성 안내(7번)를 했는지 */
  topHintShown: boolean;
}

/** 필드에 놓인 눈덩이 · 눈사람 */
export interface FieldBall {
  id: number;
  /** 아래 → 위 반지름. 1개 = 눈덩이, 2개 = 눈사람 */
  radii: number[];
  x: number;
  z: number;
  /** 바라보는 방향 (라디안, 앞 = +z 를 y 축으로 돌린 값) */
  rot: number;
  /** 붙은 연탄 눈 개수 (0~2) */
  eyes: number;
  /** 밖에 방치된 시간 (초). IDLE_LIMIT 를 넘으면 사라짐 */
  idle: number;
  /** 튜토리얼 중 만든 것은 사라지지 않음 */
  keep: boolean;
}

export interface FieldState {
  money: number;
  sold: number;
  tier: FieldTierProgress;
  cold: ColdState;
  tutorial: TutorialState;
  balls: FieldBall[];
  /** 실전 밑동으로 평가한 눈덩이 id */
  baseId: number | null;
  nextId: number;
  /** 부속품 붙일 자리(점선) 안내를 이미 본 부속품. 처음 한 번만 보여 주고, 그 뒤로는 노인에게 물어보면 다시 보여 준다 */
  guideSeen: Partial<Record<PartGuideId, boolean>>;
}

/** 붙일 자리 안내가 있는 부속품 (새 부속품이 해금되면 여기에 더한다) */
export type PartGuideId = 'coalEyes';
