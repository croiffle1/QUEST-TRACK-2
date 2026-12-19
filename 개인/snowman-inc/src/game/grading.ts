/** 감정: 적층 배치, 균형/붕괴, 황금비율, 파츠 일치도 → C~SSS 등급과 가격 */
import type { Grade, GradeResult, Order, PartId, PartSlot, SnowBall, Snowman, Tag } from './types';
import { PARTS, REQUIRED_SLOTS, SNOW_TYPES, materialCost, salePrice, tipAmount } from './economy';
import { clamp01 } from './util';

export const GOLDEN_RATIO = 0.618;
/** 위 눈덩이가 아래에 얼마나 파묻히는지 (1 = 딱 닿음) */
export const STACK_OVERLAP = 0.8;
/** 이 이상 기울면 무너짐 (아래 반지름 대비 무게중심 어긋남) */
export const COLLAPSE_LEAN = 0.55;

export const GRADE_ORDER: Grade[] = ['C', 'B', 'A', 'S', 'SS', 'SSS'];
export function gradeRank(g: Grade): number {
  return GRADE_ORDER.indexOf(g);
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
    if (nodes[k].r > below.r * 1.25) topHeavy = true;
  }
  const leaning = maxLean > COLLAPSE_LEAN;
  const collapsed = leaning || topHeavy;
  let reason: string | null = null;
  if (leaning) reason = '한쪽으로 너무 기울었어요';
  else if (topHeavy) reason = '위 눈덩이가 아래보다 너무 커요';
  else if (maxLean > COLLAPSE_LEAN * 0.65) reason = '조금 위태롭게 기울어 있어요';
  return { maxLean, topHeavy, collapsed, reason };
}

// ── 점수 요소 ──────────────────────────────────────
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

export function filledSlots(parts: PartId[]): Set<PartSlot> {
  return new Set(parts.map((p) => PARTS[p].slot));
}

export function snowmanTags(snowman: Pick<Snowman, 'balls' | 'parts'>): Set<Tag> {
  const tags = new Set<Tag>();
  for (const b of snowman.balls) SNOW_TYPES[b.snow].tags.forEach((t) => tags.add(t));
  for (const p of snowman.parts) PARTS[p].tags.forEach((t) => tags.add(t));
  return tags;
}

export interface PartMatch {
  score: number;
  /** 주문 조건을 얼마나 맞췄는지 (팁 계산용) */
  matchRatio: number;
  notes: string[];
}

export function partMatch(snowman: Snowman, order?: Order): PartMatch {
  const notes: string[] = [];
  const slots = filledSlots(snowman.parts);
  const req = REQUIRED_SLOTS.filter((s) => slots.has(s)).length / REQUIRED_SLOTS.length;
  if (req < 1) notes.push('필수 파츠(코 · 눈 · 팔)가 빠졌어요');

  if (!order) {
    const deco = snowman.parts.filter((p) => !PARTS[p].required).length;
    const score = req * 0.7 + Math.min(1, deco / 2) * 0.3;
    return { score, matchRatio: score, notes };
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
  return { score: (req * 0.5 + ratio * 0.5) * tierMult, matchRatio: ratio * tierMult, notes };
}

export function gradeFromScore(score: number): Grade {
  if (score >= 0.95) return 'SSS';
  if (score >= 0.9) return 'SS';
  if (score >= 0.82) return 'S';
  if (score >= 0.7) return 'A';
  if (score >= 0.55) return 'B';
  return 'C';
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

  const score = stab.collapsed ? 0 : golden * 0.3 + balance * 0.25 + pm.score * 0.3 + quality * 0.15;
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
