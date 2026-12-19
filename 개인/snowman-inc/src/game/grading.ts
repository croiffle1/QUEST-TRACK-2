/** 감정: 적층 배치, 균형/붕괴, 황금비율, 파츠 일치도 + 시너지 → C~SSS 등급과 가격 */
import type { Grade, GradeResult, Order, PartId, PartSlot, SnowBall, Snowman, Tag } from './types';
import { PARTS, REQUIRED_SLOTS, SNOW_TYPES, materialCost, salePrice, tipAmount } from './economy';
import { clamp01 } from './util';

export const GOLDEN_RATIO = 0.618;
/** 위 눈덩이가 아래에 얼마나 파묻히는지 (1 = 딱 닿음) */
export const STACK_OVERLAP = 0.8;
/** 이 이상 기울면 무너짐 (아래 반지름 대비 무게중심 어긋남) */
export const COLLAPSE_LEAN = 0.55;
/** 위 눈덩이가 아래보다 이 배수보다 크면 무너짐 */
export const TOP_HEAVY_RATIO = 1.25;

export const SCORE_WEIGHTS = { golden: 0.3, balance: 0.25, partMatch: 0.3, quality: 0.15 } as const;

export const GRADE_ORDER: Grade[] = ['C', 'B', 'A', 'S', 'SS', 'SSS'];
/** 이 점수 이상이면 그 등급 (높은 등급부터 검사) */
export const GRADE_THRESHOLDS: Array<[Grade, number]> = [
  ['SSS', 0.95],
  ['SS', 0.9],
  ['S', 0.82],
  ['A', 0.7],
  ['B', 0.55],
];

export function gradeRank(g: Grade): number {
  return GRADE_ORDER.indexOf(g);
}

export function gradeFromScore(score: number): Grade {
  for (const [grade, min] of GRADE_THRESHOLDS) if (score >= min) return grade;
  return 'C';
}

// ── 적층 배치 ──────────────────────────────────────
export interface StackNode {
  x: number;
  y: number;
  r: number;
}

/** 바닥(y=0)에서부터 눈덩이 중심 위치 계산 — 3D 렌더링도 이 값을 씀 */
export function layoutStack(balls: SnowBall[]): StackNode[] {
  const nodes: StackNode[] = [];
  balls.forEach((b, i) => {
    if (i === 0) {
      nodes.push({ x: 0, y: b.radius, r: b.radius });
      return;
    }
    const below = nodes[i - 1];
    nodes.push({ x: below.x + b.offsetX, y: below.y + (below.r + b.radius) * STACK_OVERLAP, r: b.radius });
  });
  return nodes;
}

// ── 균형 · 붕괴 ────────────────────────────────────
export interface StabilityReport {
  /** 가장 심하게 기운 층의 기울기 (0 = 완벽) */
  maxLean: number;
  topHeavy: boolean;
  collapsed: boolean;
  /** 붕괴 이유 또는 경고 */
  reason: string | null;
}

export function checkStability(balls: SnowBall[]): StabilityReport {
  const nodes = layoutStack(balls);
  let maxLean = 0;
  let topHeavy = false;
  for (let k = 1; k < nodes.length; k++) {
    // k층부터 꼭대기까지의 무게중심이 바로 아래 눈덩이 위에 얹혀 있는가
    let mass = 0;
    let mx = 0;
    for (let j = k; j < nodes.length; j++) {
      const w = nodes[j].r ** 3;
      mass += w;
      mx += w * nodes[j].x;
    }
    const below = nodes[k - 1];
    maxLean = Math.max(maxLean, Math.abs(mx / mass - below.x) / below.r);
    if (nodes[k].r > below.r * TOP_HEAVY_RATIO) topHeavy = true;
  }
  const leaning = maxLean > COLLAPSE_LEAN;
  const collapsed = leaning || topHeavy;
  let reason: string | null = null;
  if (leaning) reason = '한쪽으로 너무 기울었어요';
  else if (topHeavy) reason = '위 눈덩이가 아래보다 너무 커요';
  else if (maxLean > COLLAPSE_LEAN * 0.65) reason = '조금 위태롭게 기울어 있어요';
  return { maxLean, topHeavy, collapsed, reason };
}

// ── 비율 · 균형 · 재질 점수 ────────────────────────
/** 위/아래 반지름 비가 0.618 에 가까울수록 1 */
export function goldenScore(balls: SnowBall[]): number {
  if (balls.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < balls.length; i++) {
    const ratio = balls[i].radius / balls[i - 1].radius;
    sum += clamp01(1 - Math.abs(ratio - GOLDEN_RATIO) / 0.4);
  }
  return sum / (balls.length - 1);
}

export function balanceScore(maxLean: number): number {
  return clamp01(1 - Math.pow(maxLean / COLLAPSE_LEAN, 1.5));
}

/** 부피 가중 평균 재질 품질 */
export function qualityScore(balls: SnowBall[]): number {
  let w = 0;
  let sum = 0;
  for (const b of balls) {
    const v = b.radius ** 3;
    w += v;
    sum += v * SNOW_TYPES[b.snow].quality;
  }
  return w > 0 ? sum / w : 0;
}

// ── 파츠 · 시너지 ──────────────────────────────────
export function filledSlots(parts: PartId[]): Set<PartSlot> {
  return new Set(parts.map((p) => PARTS[p].slot));
}

export function snowmanTags(snowman: Pick<Snowman, 'balls' | 'parts'>): Set<Tag> {
  const tags = new Set<Tag>();
  for (const b of snowman.balls) SNOW_TYPES[b.snow].tags.forEach((t) => tags.add(t));
  for (const p of snowman.parts) PARTS[p].tags.forEach((t) => tags.add(t));
  return tags;
}

export interface Synergy {
  id: string;
  name: string;
  /** 파츠 점수에 더해지는 값 (음수 = 안 어울림) */
  bonus: number;
  test: (s: Pick<Snowman, 'balls' | 'parts'>) => boolean;
}

const has = (s: Pick<Snowman, 'parts'>, ...ids: PartId[]) => ids.every((id) => s.parts.includes(id));

export const SYNERGIES: Synergy[] = [
  { id: 'classic', name: '클래식 3종 (당근 · 연탄 · 나뭇가지)', bonus: 0.08, test: (s) => has(s, 'carrot', 'coal', 'branch') },
  { id: 'winterFest', name: '겨울 축제 (산타 모자 + 목도리)', bonus: 0.1, test: (s) => has(s, 'santaHat', 'scarf') },
  { id: 'hipster', name: '힙스터 청소부 (선글라스 + 빗자루)', bonus: 0.08, test: (s) => has(s, 'sunglasses', 'broom') },
  { id: 'cozyCute', name: '포근 귀요미 (단추 눈 + 목도리)', bonus: 0.06, test: (s) => has(s, 'button', 'scarf') },
  { id: 'pureSnow', name: '한 가지 눈으로만', bonus: 0.05, test: (s) => s.balls.length > 0 && s.balls.every((b) => b.snow === s.balls[0].snow) },
  { id: 'glacierCrown', name: '빙하 왕관 (빙하 눈 + 산타 모자)', bonus: 0.06, test: (s) => has(s, 'santaHat') && s.balls.some((b) => b.snow === 'glacier') },
  { id: 'clash', name: '안 어울림 (오염된 눈 + 산타 모자)', bonus: -0.1, test: (s) => has(s, 'santaHat') && s.balls.some((b) => b.snow === 'dirty') },
  { id: 'soggy', name: '눅눅함 (진눈깨비 + 목도리)', bonus: -0.05, test: (s) => has(s, 'scarf') && s.balls.some((b) => b.snow === 'sleet') },
];

/** 시너지 합계는 이 범위로 제한 */
export const SYNERGY_CAP = 0.15;

export function findSynergies(snowman: Pick<Snowman, 'balls' | 'parts'>): Synergy[] {
  return SYNERGIES.filter((s) => s.test(snowman));
}

export function synergyBonus(snowman: Pick<Snowman, 'balls' | 'parts'>): number {
  const sum = findSynergies(snowman).reduce((a, s) => a + s.bonus, 0);
  return Math.max(-SYNERGY_CAP, Math.min(SYNERGY_CAP, sum));
}

export interface PartMatch {
  score: number;
  /** 주문 조건을 얼마나 맞췄는지 (팁 계산용) */
  matchRatio: number;
  synergies: Synergy[];
  notes: string[];
}

export function partMatch(snowman: Snowman, order?: Order): PartMatch {
  const notes: string[] = [];
  const slots = filledSlots(snowman.parts);
  const req = REQUIRED_SLOTS.filter((s) => slots.has(s)).length / REQUIRED_SLOTS.length;
  if (req < 1) notes.push('필수 파츠(코 · 눈 · 팔)가 빠졌어요');

  const synergies = findSynergies(snowman);
  const bonus = synergyBonus(snowman);
  for (const s of synergies) notes.push(`${s.bonus > 0 ? '✨' : '⚠'} 시너지: ${s.name} ${s.bonus > 0 ? '+' : ''}${Math.round(s.bonus * 100)}`);

  if (!order) {
    const deco = snowman.parts.filter((p) => !PARTS[p].required).length;
    const base = req * 0.7 + Math.min(1, deco / 2) * 0.3;
    return { score: clamp01(base + bonus), matchRatio: base, synergies, notes };
  }

  const tags = snowmanTags(snowman);
  const wants = order.wantTags.length + order.wantParts.length;
  const got =
    order.wantTags.filter((t) => tags.has(t)).length + order.wantParts.filter((p) => snowman.parts.includes(p)).length;
  const ratio = wants === 0 ? 1 : got / wants;
  if (ratio < 1) notes.push(`주문 조건 ${got}/${wants} 충족`);
  const tierOk = snowman.balls.length === order.wantTiers;
  if (!tierOk) notes.push(`손님은 ${order.wantTiers}단을 원해요`);
  const tierMult = tierOk ? 1 : 0.6;
  return {
    score: clamp01((req * 0.5 + ratio * 0.5 + bonus) * tierMult),
    matchRatio: ratio * tierMult,
    synergies,
    notes,
  };
}

/** 레전드 눈사람: SSS · 3단 · 빙하 눈 포함 · 산타 모자 */
export function isLegend(snowman: Snowman, grade: Grade): boolean {
  return (
    grade === 'SSS' &&
    snowman.balls.length === 3 &&
    snowman.balls.some((b) => b.snow === 'glacier') &&
    snowman.parts.includes('santaHat')
  );
}

// ── 종합 감정 ──────────────────────────────────────
export interface EvaluateContext {
  order?: Order;
  appraiser: boolean;
  fame: number;
}

export function evaluate(snowman: Snowman, ctx: EvaluateContext): GradeResult {
  const stab = checkStability(snowman.balls);
  const golden = goldenScore(snowman.balls);
  const balance = balanceScore(stab.maxLean);
  const pm = partMatch(snowman, ctx.order);
  const quality = qualityScore(snowman.balls);

  const notes = [...pm.notes];
  if (golden < 0.6) notes.push('위/아래 크기 비율이 황금비(약 0.62)에서 멀어요');
  if (stab.reason) notes.push(stab.reason);

  const w = SCORE_WEIGHTS;
  const score = stab.collapsed
    ? 0
    : golden * w.golden + balance * w.balance + pm.score * w.partMatch + quality * w.quality;
  const grade = gradeFromScore(score);
  const price = stab.collapsed
    ? 0
    : salePrice(materialCost(snowman), grade, snowman.condition, {
        appraiser: ctx.appraiser,
        fame: ctx.fame,
        rewardMult: ctx.order?.rewardMult ?? 1,
      });
  const tip = ctx.order && !stab.collapsed ? tipAmount(price, grade, pm.matchRatio, ctx.fame) : 0;

  return {
    grade,
    score,
    breakdown: { golden, balance, partMatch: pm.score, quality },
    collapsed: stab.collapsed,
    collapseReason: stab.collapsed ? stab.reason : null,
    price,
    tip,
    legend: isLegend(snowman, grade),
    notes,
  };
}
