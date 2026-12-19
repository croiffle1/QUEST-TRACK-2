/** 경제: 카탈로그(눈·파츠·업그레이드), 원가, 판매가, 팁, 녹는 속도 */
import type {
  GameState,
  Grade,
  PartId,
  PartSlot,
  PartSpec,
  SnowBall,
  SnowSpec,
  SnowTypeId,
  Snowman,
  Tag,
  UpgradeId,
  UpgradeSpec,
  Upgrades,
} from './types';
import { clamp01 } from './util';

export const CONFIG = {
  startMoney: 300,
  targetRevenue: 20000, // 기본 A등급만 납품하는 봇 시험에서 약 3.4만G → 손으로 하면 빠듯하게
  startDay: 1,
  startHour: 8,
  /** 12월 24일 20시(크리스마스 이브 저녁)에 마감 */
  endDay: 24,
  endHour: 20,
  openHour: 8,
  closeHour: 21,
  /** 실제 몇 초가 게임 1시간인지 */
  realSecondsPerGameHour: 5,
  displaySlots: 3,
  maxOrders: 3,
  minRadius: 0.3,
  maxRadius: 1.0,
  maxOffset: 0.5,
} as const;

// ── 눈 ─────────────────────────────────────────────
export const SNOW_ORDER: SnowTypeId[] = ['normal', 'firstSnow', 'squeaky', 'sleet', 'glacier', 'dirty'];

export const SNOW_TYPES: Record<SnowTypeId, SnowSpec> = {
  normal: { id: 'normal', name: '일반 눈', desc: '무난한 기본 눈', price: 5, durability: 1, quality: 0.5, tags: [], color: 0xf4f8ff },
  firstSnow: { id: 'firstSnow', name: '첫눈', desc: '행운이 깃든 폭신한 눈', price: 18, durability: 0.9, quality: 0.9, tags: ['lucky', 'fluffy'], color: 0xffffff },
  squeaky: { id: 'squeaky', name: '뽀드득 눈', desc: '단단하게 뭉쳐져 오래 버팀', price: 10, durability: 1.3, quality: 0.65, tags: ['sturdy'], color: 0xe6eefc },
  sleet: { id: 'sleet', name: '진눈깨비', desc: '싸지만 금방 녹음', price: 2, durability: 0.55, quality: 0.3, tags: ['wet'], color: 0xb9c8d8 },
  glacier: { id: 'glacier', name: '빙하 눈', desc: '반짝이고 아주 오래 버팀', price: 35, durability: 2.2, quality: 1, tags: ['sparkly', 'sturdy'], color: 0xbfe6ff },
  dirty: { id: 'dirty', name: '오염된 눈', desc: '거의 공짜, 품질 최악', price: 1, durability: 0.8, quality: 0.1, tags: ['dirty'], color: 0x9a9488 },
};

// ── 파츠 ───────────────────────────────────────────
export const SLOT_ORDER: PartSlot[] = ['nose', 'eyes', 'arms', 'neck', 'face', 'head', 'hand'];
export const REQUIRED_SLOTS: PartSlot[] = ['nose', 'eyes', 'arms'];
export const SLOT_LABEL: Record<PartSlot, string> = {
  nose: '코',
  eyes: '눈',
  arms: '팔',
  neck: '목',
  face: '얼굴',
  head: '머리',
  hand: '손',
};

export const PART_ORDER: PartId[] = ['carrot', 'coal', 'button', 'branch', 'scarf', 'sunglasses', 'santaHat', 'broom'];

export const PARTS: Record<PartId, PartSpec> = {
  carrot: { id: 'carrot', name: '당근 코', slot: 'nose', required: true, premium: false, price: 5, tags: ['classic'] },
  coal: { id: 'coal', name: '연탄 눈', slot: 'eyes', required: true, premium: false, price: 3, tags: ['classic'] },
  button: { id: 'button', name: '단추 눈', slot: 'eyes', required: true, premium: false, price: 4, tags: ['cute'] },
  branch: { id: 'branch', name: '나뭇가지 팔', slot: 'arms', required: true, premium: false, price: 4, tags: ['classic'] },
  scarf: { id: 'scarf', name: '목도리', slot: 'neck', required: false, premium: false, price: 12, tags: ['cozy'] },
  sunglasses: { id: 'sunglasses', name: '선글라스', slot: 'face', required: false, premium: true, price: 25, tags: ['cool'] },
  santaHat: { id: 'santaHat', name: '산타 모자', slot: 'head', required: false, premium: true, price: 30, tags: ['festive'] },
  broom: { id: 'broom', name: '빗자루', slot: 'hand', required: false, premium: false, price: 15, tags: ['classic'] },
};

export const TAG_LABEL: Record<Tag, string> = {
  lucky: '행운',
  fluffy: '폭신',
  sturdy: '튼튼',
  wet: '축축',
  sparkly: '반짝',
  dirty: '꼬질',
  classic: '클래식',
  cute: '귀여움',
  cozy: '포근',
  cool: '쿨함',
  festive: '축제',
};

// ── 업그레이드 ─────────────────────────────────────
export const UPGRADE_ORDER: UpgradeId[] = ['snowBlower', 'shade', 'premiumParts', 'freezer', 'penguin', 'rudolph'];

export const UPGRADES: Record<UpgradeId, UpgradeSpec> = {
  snowBlower: { id: 'snowBlower', name: '제설기', icon: '🚜', desc: '눈 값 30% 할인 + 매일 밤 일반 눈 8개', cost: 400 },
  shade: { id: 'shade', name: '그늘막', icon: '⛱️', desc: '낮에 진열대가 40% 덜 녹음', cost: 300 },
  premiumParts: { id: 'premiumParts', name: '고급 파츠 해금', icon: '🎩', desc: '선글라스 · 산타 모자 사용 가능', cost: 500 },
  freezer: { id: 'freezer', name: '냉동 부스', icon: '🧊', desc: '진열대가 75% 덜 녹음', cost: 900 },
  penguin: { id: 'penguin', name: '펭귄 알바', icon: '🐧', desc: '빌런을 잠시 뒤 저절로 쫓아냄', cost: 700 },
  rudolph: { id: 'rudolph', name: '루돌프 알바', icon: '🦌', desc: '손님이 더 자주 옴 + 영업 시간마다 일반 눈 1개', cost: 800 },
};

// ── 원가 ───────────────────────────────────────────
/** 눈덩이 하나에 드는 눈 단위 수 */
export function snowUnits(radius: number): number {
  return Math.max(1, Math.round(radius * radius * 10));
}

export function snowNeeds(balls: SnowBall[]): Partial<Record<SnowTypeId, number>> {
  const need: Partial<Record<SnowTypeId, number>> = {};
  for (const b of balls) need[b.snow] = (need[b.snow] ?? 0) + snowUnits(b.radius);
  return need;
}

export function snowUnitPrice(id: SnowTypeId, upgrades: Upgrades): number {
  const base = SNOW_TYPES[id].price;
  return upgrades.snowBlower ? Math.max(1, Math.round(base * 0.7)) : base;
}

export function partsCost(parts: PartId[]): number {
  return parts.reduce((sum, p) => sum + PARTS[p].price, 0);
}

/** 판매가 계산의 기준이 되는 재료 원가 (할인 전 정가) */
export function materialCost(snowman: Pick<Snowman, 'balls' | 'parts'>): number {
  const snow = snowman.balls.reduce((sum, b) => sum + snowUnits(b.radius) * SNOW_TYPES[b.snow].price, 0);
  return snow + partsCost(snowman.parts);
}

/** 부피(r³) 가중 평균 내구도 */
export function snowmanDurability(balls: SnowBall[]): number {
  let w = 0;
  let sum = 0;
  for (const b of balls) {
    const v = b.radius ** 3;
    w += v;
    sum += v * SNOW_TYPES[b.snow].durability;
  }
  return w > 0 ? sum / w : 1;
}

// ── 판매가 · 팁 ────────────────────────────────────
export const GRADE_MULT: Record<Grade, number> = { C: 0.8, B: 1.15, A: 1.5, S: 2.1, SS: 3, SSS: 4.5 };
const TIP_RATE: Record<Grade, number> = { C: 0, B: 0.03, A: 0.06, S: 0.1, SS: 0.15, SSS: 0.25 };

export interface PriceModifiers {
  appraiser: boolean;
  fame: number;
  rewardMult: number;
}

export function salePrice(cost: number, grade: Grade, condition: number, mods: PriceModifiers): number {
  const conditionMult = 0.3 + 0.7 * clamp01(condition);
  const raw =
    cost * 1.4 * GRADE_MULT[grade] * conditionMult * (mods.appraiser ? 1.5 : 1) * (1 + mods.fame * 0.05) * mods.rewardMult;
  return Math.round(raw);
}

export function tipAmount(price: number, grade: Grade, matchRatio: number, fame: number): number {
  return Math.round(price * TIP_RATE[grade] * (0.5 + matchRatio) * (1 + fame * 0.1));
}

// ── 녹는 속도 ──────────────────────────────────────
/** 게임 1시간 동안 줄어드는 상태값(condition) */
export function meltPerHour(temp: number, durability: number, upgrades: Upgrades, daytime: boolean): number {
  if (temp <= -3) return 0.002 / durability;
  let rate = (0.02 * (temp + 3)) / durability;
  if (upgrades.freezer) rate *= 0.25;
  if (upgrades.shade && daytime) rate *= 0.6;
  return rate;
}

// ── 돈 ─────────────────────────────────────────────
export function spend(state: GameState, amount: number): boolean {
  if (state.money < amount) return false;
  state.money -= amount;
  return true;
}

export function earn(state: GameState, amount: number): void {
  state.money += amount;
  state.revenue += amount;
}

export function buySnow(state: GameState, id: SnowTypeId, qty: number): boolean {
  if (!spend(state, snowUnitPrice(id, state.upgrades) * qty)) return false;
  state.inventory[id] += qty;
  return true;
}

export function buyUpgrade(state: GameState, id: UpgradeId): boolean {
  if (state.upgrades[id]) return false;
  if (!spend(state, UPGRADES[id].cost)) return false;
  state.upgrades[id] = true;
  return true;
}
