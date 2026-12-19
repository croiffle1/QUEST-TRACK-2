/** 시간 · 기온 · 12/24 카운트다운 · 손님 주문 · 빌런/방문자 이벤트 상태머신 */
import type {
  Clock,
  DayPhase,
  GameEvent,
  GameState,
  Order,
  PartId,
  Tag,
  VillainEvent,
  VillainKind,
  VisitorKind,
} from './types';
import { CONFIG, PARTS } from './economy';
import { pick, shuffled } from './util';

// ── 시간 · 기온 ────────────────────────────────────
/** 날이 갈수록 추워지고, 하루 중 15시가 가장 따뜻함 */
export function temperatureAt(clock: Clock): number {
  const seasonal = 1.5 - (clock.day - 1) * 0.3;
  const diurnal = 4 * Math.cos(((clock.hour - 15) / 24) * Math.PI * 2);
  return Math.round((seasonal + diurnal) * 10) / 10;
}

export function phaseOf(hour: number): DayPhase {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 20) return 'evening';
  return 'night';
}

export const PHASE_LABEL: Record<DayPhase, string> = {
  dawn: '새벽 🌅',
  day: '낮 ☀️',
  evening: '저녁 🌇',
  night: '밤 🌙',
};

export function isNight(hour: number): boolean {
  return hour < 6 || hour >= 20;
}

export function isDaytime(hour: number): boolean {
  return hour >= 7 && hour < 18;
}

export function isOpen(hour: number): boolean {
  return hour >= CONFIG.openHour && hour < CONFIG.closeHour;
}

// ── 12/24 카운트다운 ───────────────────────────────
export interface Countdown {
  /** 마감(12/24 20시)까지 남은 게임 시간 */
  hoursLeft: number;
  days: number;
  hours: number;
  minutes: number;
  /** 예: "D-3 05:20", 마감 뒤 "마감" */
  label: string;
  /** 하루 안 남음 */
  urgent: boolean;
  over: boolean;
}

export function countdown(clock: Clock): Countdown {
  const hoursLeft = Math.max(0, (CONFIG.endDay - clock.day) * 24 + (CONFIG.endHour - clock.hour));
  const totalMin = Math.floor(hoursLeft * 60 + 1e-6);
  const days = Math.floor(totalMin / (24 * 60));
  const hours = Math.floor((totalMin % (24 * 60)) / 60);
  const minutes = totalMin % 60;
  const over = hoursLeft <= 0;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    hoursLeft,
    days,
    hours,
    minutes,
    label: over ? '마감' : `D-${days} ${pad(hours)}:${pad(minutes)}`,
    urgent: !over && hoursLeft < 24,
    over,
  };
}

// ── 이벤트 안내 문구 ───────────────────────────────
export interface EventInfo {
  name: string;
  icon: string;
  desc: string;
}

export const VILLAIN_INFO: Record<VillainKind, EventInfo> = {
  rabbit: { name: '당근 도둑 토끼', icon: '🐰', desc: '진열된 눈사람의 당근 코를 훔쳐 가요 (밤)' },
  elk: { name: '배고픈 고라니', icon: '🦌', desc: '당근을 먹고 눈사람을 들이받아요 (밤)' },
  kid: { name: '발차기 꼬마', icon: '👦', desc: '눈사람을 걷어차 망가뜨려요 (낮)' },
};

export const VISITOR_INFO: Record<VisitorKind, EventInfo> = {
  appraiser: { name: '눈사람 감정사', icon: '🧐', desc: '감정하는 동안 판매가 ×1.5' },
  youtuber: { name: '유튜버', icon: '📹', desc: '촬영을 시작하면 명성 +1, 촬영 중 S 이상을 팔면 명성 +1' },
};

// ── 이벤트 상태머신 ────────────────────────────────
/**
 * 빌런:   approach(다가옴) → lurk(노림) → strike(공격, 효과 적용 후 사라짐)
 *         approach · lurk 중에는 쫓아낼 수 있음(repel). 펭귄 알바는 0.5시간 뒤 저절로 쫓아냄.
 * 방문자: arrive(도착) → active(감정 / 촬영, 효과 켜짐) → leave(떠날 준비) → 사라짐
 * 상태는 GameEvent 의 duration · timeLeft 로부터 계산함 (따로 저장하지 않음)
 */
export type VillainPhase = 'approach' | 'lurk' | 'strike';
export type VisitorPhase = 'arrive' | 'active' | 'leave' | 'gone';
export type EventPhase = VillainPhase | VisitorPhase;

export const VILLAIN_DURATION = 1.5;
export const VILLAIN_APPROACH = 0.4;
export const VISITOR_DURATION = 3;
export const VISITOR_ARRIVE = 0.3;
export const VISITOR_LEAVE = 0.3;
export const PENGUIN_DELAY = 0.5;

export function eventPhase(ev: GameEvent): EventPhase {
  const elapsed = ev.duration - ev.timeLeft;
  if (ev.type === 'villain') {
    if (ev.timeLeft <= 0) return 'strike';
    return elapsed < VILLAIN_APPROACH ? 'approach' : 'lurk';
  }
  if (ev.timeLeft <= 0) return 'gone';
  if (elapsed < VISITOR_ARRIVE) return 'arrive';
  return ev.timeLeft > VISITOR_LEAVE ? 'active' : 'leave';
}

export function canRepel(ev: GameEvent): boolean {
  return ev.type === 'villain' && eventPhase(ev) !== 'strike';
}

export function isVisitorPresent(state: GameState, kind: VisitorKind): boolean {
  return state.events.some((e) => e.type === 'visitor' && e.kind === kind && eventPhase(e) === 'active');
}

/** 상태가 바뀌는 순간에만 한 번 실행되는 일. 알림 문구를 돌려줌 (없으면 null) */
function onEnter(state: GameState, ev: GameEvent, phase: EventPhase): string | null {
  if (ev.type === 'villain') {
    const info = VILLAIN_INFO[ev.kind];
    if (phase === 'lurk') return `${info.icon} ${info.name}이(가) ${ev.targetSlot + 1}번 진열대를 노려요! 지금 쫓아내세요`;
    if (phase === 'strike') return applyVillain(state, ev);
    return null;
  }
  const info = VISITOR_INFO[ev.kind];
  switch (phase) {
    case 'active':
      if (ev.kind === 'youtuber') {
        state.fame += 1;
        return `📹 유튜버가 촬영을 시작했어요! 명성 +1`;
      }
      return `🧐 감정사가 감정을 시작했어요 — 지금 팔면 ×1.5`;
    case 'leave':
      return `${info.icon} ${info.name}이(가) 곧 떠나요`;
    case 'gone':
      return `${info.icon} ${info.name}이(가) 돌아갔어요`;
    default:
      return null;
  }
}

function applyVillain(state: GameState, ev: VillainEvent): string {
  const info = VILLAIN_INFO[ev.kind];
  const sm = state.display[ev.targetSlot]?.snowman;
  if (!sm) return `${info.icon} ${info.name}이(가) 할 일이 없어 돌아갔어요`;
  const where = `${ev.targetSlot + 1}번 진열대`;
  switch (ev.kind) {
    case 'rabbit':
      sm.parts = sm.parts.filter((p) => p !== 'carrot');
      return `🐰 토끼가 ${where} 눈사람의 ${PARTS.carrot.name}를 훔쳐 갔어요!`;
    case 'elk':
      sm.parts = sm.parts.filter((p) => p !== 'carrot');
      sm.condition = Math.max(0, sm.condition - 0.2);
      return `🦌 고라니가 ${where} 눈사람의 당근을 먹고 들이받았어요!`;
    case 'kid':
      sm.condition = Math.max(0, sm.condition - 0.45);
      return `👦 꼬마가 ${where} 눈사람을 걷어찼어요!`;
  }
}

/** 이벤트를 dtHours 만큼 진행. 상태가 바뀌면 그 상태의 일을 실행. 알림 문구를 돌려줌 */
export function tickEvents(state: GameState, dtHours: number): string[] {
  const msgs: string[] = [];

  for (const ev of [...state.events]) {
    const before = eventPhase(ev);
    ev.timeLeft -= dtHours;

    if (ev.type === 'villain' && state.upgrades.penguin && ev.duration - ev.timeLeft >= PENGUIN_DELAY && ev.timeLeft > 0) {
      state.events = state.events.filter((e) => e !== ev);
      msgs.push(`🐧 펭귄 알바가 ${VILLAIN_INFO[ev.kind].name}을(를) 쫓아냈어요`);
      continue;
    }

    const after = eventPhase(ev);
    if (after !== before) {
      // 한 번에 여러 단계를 건너뛰어도 중간 단계의 일을 빠뜨리지 않음
      const chain: EventPhase[] = ev.type === 'villain' ? ['approach', 'lurk', 'strike'] : ['arrive', 'active', 'leave', 'gone'];
      for (let i = chain.indexOf(before) + 1; i <= chain.indexOf(after); i++) {
        const m = onEnter(state, ev, chain[i]);
        if (m) msgs.push(m);
      }
    }
    if (after === 'strike' || after === 'gone') state.events = state.events.filter((e) => e !== ev);
  }

  for (const order of [...state.orders]) {
    order.patience -= dtHours;
    if (order.patience > 0) continue;
    state.orders = state.orders.filter((o) => o !== order);
    state.fame = Math.max(0, state.fame - 0.2);
    msgs.push(`😞 ${order.customer} 손님이 기다리다 떠났어요 (명성 -0.2)`);
  }
  return msgs;
}

/** 플레이어가 빌런을 쫓아냄. 쫓아낼 수 없으면 null */
export function repelEvent(state: GameState, id: number): string | null {
  const ev = state.events.find((e) => e.id === id);
  if (!ev || !canRepel(ev) || ev.type !== 'villain') return null;
  state.events = state.events.filter((e) => e !== ev);
  return `💨 ${VILLAIN_INFO[ev.kind].name}을(를) 쫓아냈어요!`;
}

// ── 주문 ───────────────────────────────────────────
const CUSTOMER_NAMES = [
  '스키 강사',
  '카페 사장',
  '산타 견습생',
  '꼬마 탐험가',
  '눈썰매 선수',
  '이웃 할머니',
  '사진 작가',
  '호텔 지배인',
  '빵집 주인',
  '등산객',
];

export function maxOrders(state: GameState): number {
  return CONFIG.maxOrders + (state.upgrades.rudolph ? 1 : 0);
}

export function createOrder(state: GameState, rng: () => number): Order {
  const premium = state.upgrades.premiumParts;
  const tagPool: Tag[] = ['lucky', 'fluffy', 'sturdy', 'sparkly', 'classic', 'cute', 'cozy'];
  if (premium) tagPool.push('cool', 'festive');
  const partPool: PartId[] = ['scarf', 'broom', 'button'];
  if (premium) partPool.push('sunglasses', 'santaHat');

  const patience = 6 + rng() * 4;
  return {
    id: state.nextId++,
    customer: pick(CUSTOMER_NAMES, rng),
    seed: Math.floor(rng() * 1e6),
    wantTiers: rng() < 0.55 ? 3 : 2,
    wantTags: shuffled(tagPool, rng).slice(0, 1 + Math.floor(rng() * 2)),
    wantParts: shuffled(partPool, rng).slice(0, Math.floor(rng() * 2.4)),
    rewardMult: Math.round((1 + rng() * 0.6) * 10) / 10,
    patience,
    maxPatience: patience,
  };
}

// ── 생성 ───────────────────────────────────────────
function hasEvent(state: GameState, kind: VillainKind | VisitorKind): boolean {
  return state.events.some((e) => e.kind === kind);
}

/** dtHours 동안 손님 · 빌런 · 방문자가 새로 오는지 굴림. 알림 문구를 돌려줌 */
export function spawnTick(state: GameState, dtHours: number, rng: () => number): string[] {
  const msgs: string[] = [];
  const h = state.clock.hour;
  const chance = (perHour: number) => rng() < perHour * dtHours;

  if (isOpen(h) && state.orders.length < maxOrders(state)) {
    const rate = 0.35 + (state.upgrades.rudolph ? 0.2 : 0) + state.fame * 0.05;
    if (chance(rate)) {
      const order = createOrder(state, rng);
      state.orders.push(order);
      msgs.push(`🧑 ${order.customer} 손님이 주문을 들고 왔어요`);
    }
  }

  const occupied = state.display.map((d, i) => (d.snowman ? i : -1)).filter((i) => i >= 0);
  const withCarrot = occupied.filter((i) => state.display[i].snowman?.parts.includes('carrot'));
  const spawnVillain = (kind: VillainKind, targets: number[], perHour: number) => {
    if (targets.length === 0 || hasEvent(state, kind) || !chance(perHour)) return;
    const ev: VillainEvent = {
      id: state.nextId++,
      type: 'villain',
      kind,
      targetSlot: pick(targets, rng),
      timeLeft: VILLAIN_DURATION,
      duration: VILLAIN_DURATION,
    };
    state.events.push(ev);
    const info = VILLAIN_INFO[kind];
    msgs.push(`${info.icon} ${info.name}이(가) ${ev.targetSlot + 1}번 진열대 쪽으로 다가와요`);
  };

  if (isNight(h)) {
    spawnVillain('rabbit', withCarrot, 0.15);
    spawnVillain('elk', occupied, 0.07);
  } else if (isOpen(h)) {
    spawnVillain('kid', occupied, 0.08);
  }

  if (isDaytime(h)) {
    const spawnVisitor = (kind: VisitorKind, perHour: number) => {
      if (hasEvent(state, kind) || !chance(perHour)) return;
      state.events.push({ id: state.nextId++, type: 'visitor', kind, timeLeft: VISITOR_DURATION, duration: VISITOR_DURATION });
      const info = VISITOR_INFO[kind];
      msgs.push(`${info.icon} ${info.name}이(가) 가게로 오고 있어요`);
    };
    spawnVisitor('appraiser', 0.04);
    spawnVisitor('youtuber', 0.03);
  }
  return msgs;
}
