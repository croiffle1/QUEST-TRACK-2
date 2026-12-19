import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GameState, SnowBall, Snowman, VillainEvent, VisitorEvent } from '../src/game/types';
import { createInitialState } from '../src/game/Game';
import {
  buyUpgrade,
  materialCost,
  meltPerHour,
  snowMeltPerHour,
  snowUnitPrice,
  snowUnits,
  upgradeCost,
  upgradeCostCurve,
  UPGRADES,
} from '../src/game/economy';
import {
  checkStability,
  evaluate,
  findSynergies,
  goldenScore,
  gradeFromScore,
  partMatch,
  synergyBonus,
  SYNERGY_CAP,
} from '../src/game/grading';
import {
  canRepel,
  countdown,
  eventPhase,
  isVisitorPresent,
  repelEvent,
  temperatureAt,
  tickEvents,
  VILLAIN_DURATION,
  VISITOR_DURATION,
} from '../src/game/events';

const ctx = { appraiser: false, fame: 0 };
const balls = (...spec: Array<[SnowBall['snow'], number, number?]>): SnowBall[] =>
  spec.map(([snow, radius, offsetX = 0]) => ({ snow, radius, offsetX }));
const man = (b: SnowBall[], parts: Snowman['parts'] = ['carrot', 'coal', 'branch']): Snowman => ({ id: 1, balls: b, parts, condition: 1 });
const noUp = createInitialState().upgrades;

// ── economy ──────────────────────────────────────
test('눈 단위 · 단가 · 원가', () => {
  assert.equal(snowUnits(0.3), 1);
  assert.equal(snowUnits(1), 10);
  assert.equal(snowUnitPrice('glacier', noUp), 35);
  assert.equal(snowUnitPrice('glacier', { ...noUp, snowBlower: true }), 25); // 30% 할인
  // 일반 눈 0.9(8) + 0.7(5) + 0.45(2) = 15개 × 5G + 파츠 12G
  assert.equal(materialCost(man(balls(['normal', 0.9], ['normal', 0.7], ['normal', 0.45]))), 87);
});

test('녹는 속도: 추우면 거의 안 녹고, 따뜻할수록 · 약한 재질일수록 빨리 녹음', () => {
  assert.ok(meltPerHour(-8, 1, noUp, false) < 0.01);
  assert.ok(meltPerHour(5, 1, noUp, true) > meltPerHour(0, 1, noUp, true));
  assert.ok(meltPerHour(5, 1, { ...noUp, freezer: true }, true) < meltPerHour(5, 1, noUp, true) * 0.3);
  assert.ok(snowMeltPerHour('glacier', 2, noUp, true) < snowMeltPerHour('normal', 2, noUp, true));
  assert.ok(snowMeltPerHour('sleet', 2, noUp, true) > snowMeltPerHour('normal', 2, noUp, true));
  // 진눈깨비는 -4°C 에서도 녹기 시작, 빙하 눈은 영하에선 거의 그대로
  assert.ok(snowMeltPerHour('sleet', -4, noUp, false) > 0.01);
  assert.ok(snowMeltPerHour('glacier', -1, noUp, false) < 0.002);
});

test('업그레이드 비용 곡선: 살 때마다 다음 업그레이드가 비싸짐', () => {
  const curve = upgradeCostCurve('freezer');
  assert.equal(curve[0], UPGRADES.freezer.cost);
  for (let i = 1; i < curve.length; i++) assert.ok(curve[i] > curve[i - 1]);
  assert.equal(upgradeCost('freezer', { ...noUp, shade: true }), 1080); // 900 × 1.2

  const s = createInitialState();
  s.money = 10000;
  assert.ok(buyUpgrade(s, 'shade')); // 300
  assert.equal(s.money, 9700);
  assert.ok(buyUpgrade(s, 'snowBlower')); // 400 × 1.2 = 480
  assert.equal(s.money, 9220);
  assert.equal(buyUpgrade(s, 'shade'), false); // 이미 있음
});

// ── grading ──────────────────────────────────────
test('등급 경계값', () => {
  assert.equal(gradeFromScore(0.95), 'SSS');
  assert.equal(gradeFromScore(0.9499), 'SS');
  assert.equal(gradeFromScore(0.82), 'S');
  assert.equal(gradeFromScore(0.7), 'A');
  assert.equal(gradeFromScore(0.55), 'B');
  assert.equal(gradeFromScore(0.1), 'C');
});

test('황금비 · 균형 · 붕괴', () => {
  assert.ok(goldenScore(balls(['normal', 1], ['normal', 0.618])) > 0.99);
  assert.ok(goldenScore(balls(['normal', 1], ['normal', 1])) < 0.1);
  assert.equal(checkStability(balls(['normal', 0.9], ['normal', 0.6])).collapsed, false);
  assert.equal(checkStability(balls(['normal', 0.6], ['normal', 0.6, 0.45])).collapsed, true); // 기울어짐
  assert.equal(checkStability(balls(['normal', 0.4], ['normal', 0.7])).collapsed, true); // 위가 너무 큼
  const r = evaluate(man(balls(['normal', 0.6], ['normal', 0.6, 0.45])), ctx);
  assert.equal(r.grade, 'C');
  assert.equal(r.price, 0);
});

test('시너지: 클래식 3종은 점수를 올리고, 오염된 눈 + 산타 모자는 내림', () => {
  const b = balls(['normal', 0.9], ['normal', 0.56], ['normal', 0.35]);
  const classic = man(b, ['carrot', 'coal', 'branch']);
  const noClassic = man(b, ['carrot', 'button', 'branch']);
  assert.ok(findSynergies(classic).some((s) => s.id === 'classic'));
  assert.ok(partMatch(classic).score > partMatch(noClassic).score);

  const dirty = man(balls(['dirty', 0.9], ['dirty', 0.56]), ['carrot', 'coal', 'branch', 'santaHat']);
  assert.ok(findSynergies(dirty).some((s) => s.id === 'clash'));
  // 합계 상한
  const many = man(balls(['glacier', 1], ['glacier', 0.62], ['glacier', 0.38]), ['carrot', 'coal', 'branch', 'santaHat', 'scarf']);
  assert.ok(synergyBonus(many) <= SYNERGY_CAP);
});

test('레전드 눈사람은 SSS', () => {
  const legend = man(balls(['glacier', 1], ['glacier', 0.62], ['firstSnow', 0.38]), ['carrot', 'coal', 'branch', 'scarf', 'santaHat']);
  const r = evaluate(legend, ctx);
  assert.equal(r.grade, 'SSS');
  assert.equal(r.legend, true);
  assert.ok(r.price > 0);
});

// ── events ───────────────────────────────────────
test('12/24 카운트다운', () => {
  const c = countdown({ day: 1, hour: 8 });
  assert.equal(c.hoursLeft, 23 * 24 + 12);
  assert.equal(c.label, 'D-23 12:00');
  assert.equal(c.urgent, false);
  const near = countdown({ day: 24, hour: 7.5 });
  assert.equal(near.label, 'D-0 12:30');
  assert.equal(near.urgent, true);
  assert.equal(countdown({ day: 24, hour: 20 }).over, true);
  assert.equal(countdown({ day: 25, hour: 1 }).hoursLeft, 0);
});

test('기온: 날이 갈수록 추워지고 낮이 밤보다 따뜻함', () => {
  assert.ok(temperatureAt({ day: 20, hour: 15 }) < temperatureAt({ day: 1, hour: 15 }));
  assert.ok(temperatureAt({ day: 5, hour: 15 }) > temperatureAt({ day: 5, hour: 3 }));
});

function stateWithDisplay(): GameState {
  const s = createInitialState();
  s.display[0].snowman = man(balls(['normal', 0.9], ['normal', 0.56]));
  return s;
}
const villain = (kind: VillainEvent['kind']): VillainEvent => ({ id: 99, type: 'villain', kind, targetSlot: 0, timeLeft: VILLAIN_DURATION, duration: VILLAIN_DURATION });
const visitor = (kind: VisitorEvent['kind']): VisitorEvent => ({ id: 98, type: 'visitor', kind, timeLeft: VISITOR_DURATION, duration: VISITOR_DURATION });

test('빌런 상태머신: 다가옴 → 노림 → 공격(당근 도난)', () => {
  const s = stateWithDisplay();
  const ev = villain('rabbit');
  s.events.push(ev);
  assert.equal(eventPhase(ev), 'approach');
  tickEvents(s, 0.5);
  assert.equal(eventPhase(ev), 'lurk');
  assert.equal(canRepel(ev), true);
  const msgs = tickEvents(s, 1.2);
  assert.equal(s.events.length, 0);
  assert.equal(s.display[0].snowman?.parts.includes('carrot'), false);
  assert.ok(msgs.some((m) => m.includes('훔쳐')));
});

test('빌런 쫓아내기 · 펭귄 알바', () => {
  const s = stateWithDisplay();
  s.events.push(villain('kid'));
  assert.ok(repelEvent(s, 99));
  assert.equal(s.events.length, 0);
  assert.equal(s.display[0].snowman?.condition, 1);

  const p = stateWithDisplay();
  p.upgrades.penguin = true;
  p.events.push(villain('elk'));
  tickEvents(p, 0.6);
  assert.equal(p.events.length, 0);
  assert.equal(p.display[0].snowman?.condition, 1);
});

test('한 번에 크게 건너뛰어도 중간 단계 일을 빠뜨리지 않음', () => {
  const s = stateWithDisplay();
  s.events.push(villain('kid'));
  const msgs = tickEvents(s, 5);
  assert.ok(msgs.some((m) => m.includes('노려요')));
  assert.ok(msgs.some((m) => m.includes('걷어찼')));
});

test('감정사 · 유튜버 상태머신', () => {
  const s = createInitialState();
  const a = visitor('appraiser');
  s.events.push(a);
  assert.equal(isVisitorPresent(s, 'appraiser'), false); // 도착 중
  tickEvents(s, 0.5);
  assert.equal(eventPhase(a), 'active');
  assert.equal(isVisitorPresent(s, 'appraiser'), true);
  tickEvents(s, 2.3);
  assert.equal(eventPhase(a), 'leave');
  assert.equal(isVisitorPresent(s, 'appraiser'), false);
  tickEvents(s, 1);
  assert.equal(s.events.length, 0);
  assert.equal(repelEvent(s, 98), null);

  const y = createInitialState();
  y.events.push({ ...visitor('youtuber'), id: 5 });
  tickEvents(y, 0.4);
  assert.equal(y.fame, 1); // 촬영 시작 때 한 번만
  tickEvents(y, 0.4);
  assert.equal(y.fame, 1);
});
