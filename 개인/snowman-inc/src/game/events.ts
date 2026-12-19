/** 시간 · 기온 · 손님 주문 · 빌런/방문자 돌발 이벤트 */
import type {
  Clock,
  DayPhase,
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
  appraiser: { name: '눈사람 감정사', icon: '🧐', desc: '머무는 동안 판매가 ×1.5' },
  youtuber: { name: '유튜버', icon: '📹', desc: '오면 명성 +1, 머무는 동안 S 이상을 팔면 명성 +1' },
};

const VILLAIN_DURATION = 1.5;
const VISITOR_DURATION = 3;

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

  const wantTags = shuffled(tagPool, rng).slice(0, 1 + Math.floor(rng() * 2));
  const wantParts = shuffled(partPool, rng).slice(0, Math.floor(rng() * 2.4));
  const patience = 6 + rng() * 4;
  return {
    id: state.nextId++,
    customer: pick(CUSTOMER_NAMES, rng),
    seed: Math.floor(rng() * 1e6),
    wantTiers: rng() < 0.55 ? 3 : 2,
    wantTags,
    wantParts,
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
    msgs.push(`${info.icon} ${info.name}이(가) ${ev.targetSlot + 1}번 진열대에 나타났어요! 눌러서 쫓아내세요`);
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
      if (kind === 'youtuber') state.fame += 1;
      msgs.push(`${info.icon} ${info.name}이(가) 찾아왔어요 — ${info.desc}`);
    };
    spawnVisitor('appraiser', 0.04);
    spawnVisitor('youtuber', 0.03);
  }
  return msgs;
}

// ── 진행 ───────────────────────────────────────────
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

/** 이벤트 시간 줄이기 · 효과 적용 · 펭귄 알바 · 주문 인내심. 알림 문구를 돌려줌 */
export function tickEvents(state: GameState, dtHours: number): string[] {
  const msgs: string[] = [];

  for (const ev of [...state.events]) {
    ev.timeLeft -= dtHours;
    const remove = () => (state.events = state.events.filter((e) => e !== ev));
    if (ev.type === 'villain' && state.upgrades.penguin && ev.duration - ev.timeLeft >= 0.5) {
      remove();
      msgs.push(`🐧 펭귄 알바가 ${VILLAIN_INFO[ev.kind].name}을(를) 쫓아냈어요`);
      continue;
    }
    if (ev.timeLeft > 0) continue;
    remove();
    if (ev.type === 'villain') msgs.push(applyVillain(state, ev));
    else msgs.push(`${VISITOR_INFO[ev.kind].icon} ${VISITOR_INFO[ev.kind].name}이(가) 돌아갔어요`);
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

/** 플레이어가 빌런을 클릭해 쫓아냄. 쫓아낼 수 없으면 null */
export function repelEvent(state: GameState, id: number): string | null {
  const ev = state.events.find((e) => e.id === id);
  if (!ev || ev.type !== 'villain') return null;
  state.events = state.events.filter((e) => e !== ev);
  return `💨 ${VILLAIN_INFO[ev.kind].name}을(를) 쫓아냈어요!`;
}

export function isVisitorPresent(state: GameState, kind: VisitorKind): boolean {
  return state.events.some((e) => e.type === 'visitor' && e.kind === kind);
}
