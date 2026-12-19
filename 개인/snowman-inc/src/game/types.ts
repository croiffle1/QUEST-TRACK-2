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
