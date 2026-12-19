/** 게임 상태를 들고 시간을 흐르게 하고, 플레이어 행동을 받아 처리하는 곳 */
import type { GameState, GradeResult, Order, PartId, PartSlot, SnowBall, SnowTypeId, Snowman, UpgradeId } from './types';
import {
  CONFIG,
  PARTS,
  SNOW_ORDER,
  SNOW_TYPES,
  UPGRADES,
  buySnow,
  buyUpgrade,
  earn,
  meltPerHour,
  partsCost,
  snowNeeds,
  snowUnitPrice,
  snowmanDurability,
  spend,
} from './economy';
import { checkStability, evaluate, gradeRank } from './grading';
import { isDaytime, isOpen, isVisitorPresent, repelEvent, spawnTick, temperatureAt, tickEvents } from './events';
import { clamp, mulberry32, round2 } from './util';

export interface CollapseInfo {
  snowman: Snowman;
  reason: string;
}

export function createInitialState(): GameState {
  const clock = { day: CONFIG.startDay, hour: CONFIG.startHour };
  return {
    money: CONFIG.startMoney,
    revenue: 0,
    clock,
    temperature: temperatureAt(clock),
    inventory: { normal: 24, firstSnow: 0, squeaky: 0, sleet: 4, glacier: 0, dirty: 0 },
    upgrades: { snowBlower: false, shade: false, freezer: false, premiumParts: false, penguin: false, rudolph: false },
    bench: {
      id: 0,
      balls: [
        { snow: 'normal', radius: 0.9, offsetX: 0 },
        { snow: 'normal', radius: 0.7, offsetX: 0 },
        { snow: 'normal', radius: 0.45, offsetX: 0 },
      ],
      parts: ['carrot', 'coal', 'branch'],
      condition: 1,
    },
    orders: [],
    display: Array.from({ length: CONFIG.displaySlots }, () => ({ snowman: null })),
    events: [],
    fame: 0,
    legendMade: false,
    over: null,
    nextId: 1,
    stats: { sold: 0, collapsed: 0, bestGrade: null },
    log: [],
  };
}

export class Game {
  readonly state: GameState;
  private readonly rng: () => number;
  private readonly messageListeners: Array<(msg: string) => void> = [];
  private readonly collapseListeners: Array<(info: CollapseInfo) => void> = [];

  constructor(seed: number = Date.now()) {
    this.rng = mulberry32(seed);
    this.state = createInitialState();
  }

  onMessage(cb: (msg: string) => void): void {
    this.messageListeners.push(cb);
  }

  onCollapse(cb: (info: CollapseInfo) => void): void {
    this.collapseListeners.push(cb);
  }

  private say(msg: string): void {
    this.state.log.push(msg);
    if (this.state.log.length > 60) this.state.log.shift();
    this.messageListeners.forEach((cb) => cb(msg));
  }

  // ── 시간 ─────────────────────────────────────────
  tick(dtSec: number): void {
    const s = this.state;
    if (s.over || dtSec <= 0) return;
    const dtHours = dtSec / CONFIG.realSecondsPerGameHour;

    const prevHour = Math.floor(s.clock.hour);
    s.clock.hour += dtHours;
    while (s.clock.hour >= 24) {
      s.clock.hour -= 24;
      s.clock.day += 1;
      this.onNewDay();
    }
    if (Math.floor(s.clock.hour) !== prevHour) this.onNewHour();

    s.temperature = temperatureAt(s.clock);
    this.meltDisplay(dtHours);
    spawnTick(s, dtHours, this.rng).forEach((m) => this.say(m));
    tickEvents(s, dtHours).forEach((m) => this.say(m));
    this.checkEnd();
  }

  private onNewDay(): void {
    const s = this.state;
    if (s.clock.day > CONFIG.endDay) return;
    this.say(`📅 12월 ${s.clock.day}일이 되었어요 (이브까지 D-${CONFIG.endDay - s.clock.day})`);
    if (s.upgrades.snowBlower) {
      s.inventory.normal += 8;
      this.say('🚜 제설기가 일반 눈 8개를 모아 왔어요');
    }
  }

  private onNewHour(): void {
    const s = this.state;
    if (s.upgrades.rudolph && isOpen(s.clock.hour)) s.inventory.normal += 1;
  }

  private meltDisplay(dtHours: number): void {
    const s = this.state;
    s.display.forEach((slot, i) => {
      const sm = slot.snowman;
      if (!sm) return;
      const rate = meltPerHour(s.temperature, snowmanDurability(sm.balls), s.upgrades, isDaytime(s.clock.hour));
      sm.condition -= rate * dtHours;
      if (sm.condition <= 0.08) {
        slot.snowman = null;
        this.say(`💧 ${i + 1}번 진열대 눈사람이 다 녹아 버렸어요`);
      }
    });
  }

  private checkEnd(): void {
    const s = this.state;
    if (s.revenue >= CONFIG.targetRevenue && s.legendMade) {
      s.over = 'win';
      this.say('🎄 목표 매출과 레전드 눈사람 달성! 메리 크리스마스!');
      return;
    }
    const pastDeadline =
      s.clock.day > CONFIG.endDay || (s.clock.day === CONFIG.endDay && s.clock.hour >= CONFIG.endHour);
    if (pastDeadline) {
      s.over = 'lose';
      this.say('🔔 크리스마스 이브 영업이 끝났어요');
    }
  }

  // ── 작업대 편집 ───────────────────────────────────
  setTierCount(n: 2 | 3): void {
    const balls = this.state.bench.balls;
    while (balls.length < n) {
      const top = balls[balls.length - 1];
      balls.push({ snow: top.snow, radius: Math.max(CONFIG.minRadius, round2(top.radius * 0.62)), offsetX: 0 });
    }
    while (balls.length > n) balls.pop();
  }

  updateBall(index: number, patch: Partial<SnowBall>): void {
    const b = this.state.bench.balls[index];
    if (!b) return;
    Object.assign(b, patch);
    b.radius = clamp(b.radius, CONFIG.minRadius, CONFIG.maxRadius);
    b.offsetX = index === 0 ? 0 : clamp(b.offsetX, -CONFIG.maxOffset, CONFIG.maxOffset);
  }

  setSlotPart(slot: PartSlot, part: PartId | null): void {
    const bench = this.state.bench;
    bench.parts = bench.parts.filter((p) => PARTS[p].slot !== slot);
    if (part && PARTS[part].slot === slot) bench.parts.push(part);
  }

  // ── 감정 미리보기 ─────────────────────────────────
  evaluateSnowman(snowman: Snowman, order?: Order): GradeResult {
    return evaluate(snowman, {
      order,
      appraiser: isVisitorPresent(this.state, 'appraiser'),
      fame: this.state.fame,
    });
  }

  previewBench(order?: Order): GradeResult {
    return this.evaluateSnowman(this.state.bench, order);
  }

  // ── 상점 ─────────────────────────────────────────
  buySnow(id: SnowTypeId, qty: number): void {
    const cost = snowUnitPrice(id, this.state.upgrades) * qty;
    if (buySnow(this.state, id, qty)) this.say(`❄️ ${SNOW_TYPES[id].name} ${qty}개 구입 (-${cost}G)`);
    else this.say(`💸 돈이 모자라요 (${cost}G 필요)`);
  }

  buyUpgrade(id: UpgradeId): void {
    const spec = UPGRADES[id];
    if (buyUpgrade(this.state, id)) this.say(`${spec.icon} ${spec.name} 설치 완료!`);
    else if (!this.state.upgrades[id]) this.say(`💸 ${spec.name}에는 ${spec.cost}G가 필요해요`);
  }

  repel(eventId: number): void {
    const msg = repelEvent(this.state, eventId);
    if (msg) this.say(msg);
  }

  // ── 제작 · 판매 ───────────────────────────────────
  /** 작업대 설계도로 재료를 써서 실제 눈사람을 만든다. 실패/붕괴면 null */
  private craftFromBench(): Snowman | null {
    const s = this.state;
    const bench = s.bench;
    const needs = snowNeeds(bench.balls);
    for (const id of SNOW_ORDER) {
      const n = needs[id] ?? 0;
      if (s.inventory[id] < n) {
        this.say(`❄️ ${SNOW_TYPES[id].name}이(가) ${n - s.inventory[id]}개 모자라요`);
        return null;
      }
    }
    const locked = bench.parts.find((p) => PARTS[p].premium && !s.upgrades.premiumParts);
    if (locked) {
      this.say(`🔒 ${PARTS[locked].name}은(는) "고급 파츠 해금"이 있어야 써요`);
      return null;
    }
    const cost = partsCost(bench.parts);
    if (!spend(s, cost)) {
      this.say(`💸 파츠 값 ${cost}G가 모자라요`);
      return null;
    }
    for (const id of SNOW_ORDER) s.inventory[id] -= needs[id] ?? 0;

    const snowman: Snowman = {
      id: s.nextId++,
      balls: bench.balls.map((b) => ({ ...b })),
      parts: [...bench.parts],
      condition: 1,
    };
    const stab = checkStability(snowman.balls);
    if (stab.collapsed) {
      s.stats.collapsed += 1;
      const reason = stab.reason ?? '균형이 무너졌어요';
      this.say(`💥 와르르! ${reason} — 재료를 잃었어요`);
      this.collapseListeners.forEach((cb) => cb({ snowman, reason }));
      return null;
    }
    return snowman;
  }

  displayFromBench(): void {
    const slot = this.state.display.find((d) => !d.snowman);
    if (!slot) {
      this.say('🏪 진열대가 꽉 찼어요. 먼저 하나를 팔아 주세요');
      return;
    }
    const sm = this.craftFromBench();
    if (!sm) return;
    slot.snowman = sm;
    const g = this.evaluateSnowman(sm);
    this.say(`🏪 ${g.grade}등급 눈사람을 진열했어요`);
  }

  /** source: 'bench' = 작업대에서 바로 만들어 납품, 숫자 = 그 번호 진열대 눈사람 납품 */
  deliverToOrder(orderId: number, source: 'bench' | number): void {
    const s = this.state;
    const order = s.orders.find((o) => o.id === orderId);
    if (!order) return;
    let sm: Snowman | null = null;
    if (source === 'bench') {
      sm = this.craftFromBench();
    } else {
      const slot = s.display[source];
      sm = slot?.snowman ?? null;
      if (slot) slot.snowman = null;
    }
    if (!sm) return;
    const result = this.evaluateSnowman(sm, order);
    s.orders = s.orders.filter((o) => o !== order);
    this.completeSale(sm, result, `${order.customer} 손님`);
  }

  /** 진열대 눈사람을 지나가는 손님에게 판매 (주문 없음, 15% 할인) */
  sellDisplay(slotIndex: number): void {
    const slot = this.state.display[slotIndex];
    const sm = slot?.snowman;
    if (!slot || !sm) return;
    const result = this.evaluateSnowman(sm);
    slot.snowman = null;
    this.completeSale(sm, { ...result, price: Math.round(result.price * 0.85) }, '지나가던 손님');
  }

  private completeSale(snowman: Snowman, result: GradeResult, buyer: string): void {
    const s = this.state;
    earn(s, result.price + result.tip);
    s.stats.sold += 1;
    if (!s.stats.bestGrade || gradeRank(result.grade) > gradeRank(s.stats.bestGrade)) s.stats.bestGrade = result.grade;
    if (gradeRank(result.grade) >= gradeRank('S')) {
      s.fame += 0.2;
      if (isVisitorPresent(s, 'youtuber')) {
        s.fame += 1;
        this.say('📹 유튜버가 감탄했어요! 명성 +1');
      }
    }
    const tip = result.tip ? ` + 팁 ${result.tip}G` : '';
    this.say(`💰 ${buyer}에게 ${result.grade}등급 눈사람 판매: ${result.price}G${tip}`);
    if (result.legend && !s.legendMade) {
      s.legendMade = true;
      this.say(`👑 레전드 눈사람 완성!! (#${snowman.id})`);
    }
  }
}
