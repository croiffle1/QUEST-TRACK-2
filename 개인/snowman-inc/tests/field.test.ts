import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FieldBall, TutorialState } from '../src/game/types';
import {
  TUNE, FIELD_TIERS, createFieldState, featureLocked, grow, judgeBase, priceOf, shapeScore, tickCold, tickIdle,
  tutorialStep, vignetteOf, canMakeBall, autoStopRadius, type TutorialEvent,
} from '../src/game/field/logic';

const run = (s: TutorialState, ...events: TutorialEvent[]) => {
  let state = s;
  const lines: string[] = [];
  for (const e of events) { const r = tutorialStep(state, e); state = r.state; lines.push(...r.lines); }
  return { state, lines };
};

test('단계: 1단계만 열림, 2·3단계 해금 비용', () => {
  const s = createFieldState();
  assert.equal(s.tier.current, 'normal');
  assert.equal(FIELD_TIERS.firstSnow.unlockCost, 2500);
  assert.equal(FIELD_TIERS.eternal.unlockCost, 7000);
  assert.equal(featureLocked(s, 'roll'), false);
  for (const f of ['parts', 'heaterMelt', 'cart', 'automation'] as const) assert.equal(featureLocked(s, f), true);
});

test('값: 100원 × 최대 1.5배 + 연탄 눈 두 개면 +10원', () => {
  const best: Pick<FieldBall, 'radii' | 'eyes'> = { radii: [0.55, 0.55 * 0.65], eyes: 2 };
  assert.ok(Math.abs(shapeScore(best.radii) - 1) < 1e-9);
  assert.deepEqual(priceOf(best), { base: 100, ratio: 1.5, eyes: 10, total: 160 });
  const bad = priceOf({ radii: [0.2, 0.19], eyes: 1 });
  assert.equal(bad.eyes, 0);
  assert.ok(bad.total >= 100 && bad.total < 130);
  assert.equal(priceOf({ radii: [0.5], eyes: 0 }).total, 100);
});

test('눈덩이: 깎은 만큼 커지고 최대 크기에서 멈춤', () => {
  const r = grow(0.2, 1);
  assert.ok(r > 0.2);
  assert.equal(grow(0.84, 1000), TUNE.maxRadius);
});

test('밑동 평가: 지름 100cm 에서 2cm 이상 벗어나면 작음 / 큼', () => {
  assert.equal(judgeBase(0.5), 'ok');      // 100cm
  assert.equal(judgeBase(0.495), 'ok');    // 99cm
  assert.equal(judgeBase(0.505), 'ok');    // 101cm
  assert.equal(judgeBase(0.49), 'small');  // 98cm
  assert.equal(judgeBase(0.51), 'big');    // 102cm
  assert.equal(judgeBase(0.3), 'small');
  assert.equal(judgeBase(0.8), 'big');
});

test('추위: 잠겨 있으면 그대로, 밖에선 오르고 안에선 내려감, 100% 면 동상', () => {
  const locked = { unlocked: false, value: 0, frostbite: false, hold: false };
  assert.equal(tickCold(locked, 10, false), locked);
  const held = { unlocked: true, value: 30, frostbite: false, hold: true };
  assert.equal(tickCold(held, 100, false).value, 30, '공방에 들어가기 전까지 유지');
  const recovering = tickCold(held, 1, true);
  assert.equal(recovering.hold, false);
  assert.ok(recovering.value < 30);
  let c = { unlocked: true, value: 99, frostbite: false, hold: false };
  c = tickCold(c, 10, false);
  assert.equal(c.frostbite, true);
  const slow = tickCold(c, 1, true);
  assert.ok(100 - slow.value < TUNE.coldRecoverInside, '동상은 회복이 훨씬 느림');
  let t = c; let sec = 0;
  while (t.frostbite && sec < 10000) { t = tickCold(t, 1, true); sec++; }
  assert.ok(sec > 200, `동상 회복 ${sec}초`);
  assert.ok(vignetteOf(held) > 0 && vignetteOf(held) < 0.2, '30% 에서는 아주 살짝');
});

test('튜토리얼: 오프닝 → 첫 판매 → 실전', () => {
  const s0 = createFieldState().tutorial;
  const open = tutorialStep(s0, { type: 'arriveDoor' });
  assert.equal(open.state.step, 'opening');
  assert.equal(open.lock, true);
  assert.deepEqual(open.lines, ['opening1', 'opening2']);
  const r = run(s0,
    { type: 'arriveDoor' }, { type: 'linesDone' }, { type: 'ballCreated' }, { type: 'autoStop' },
    { type: 'ballCreated' }, { type: 'autoStop' }, { type: 'stacked' }, { type: 'snowmanInside' }, { type: 'coalPicked' }, { type: 'eyesDone' }, { type: 'sold' });
  assert.equal(r.state.step, 'pBase');
  assert.deepEqual(r.lines, ['opening1', 'opening2', 'make', 'roll', 'baseDone', 'lift', 'stack', 'carryIn', 'eyes', 'eyesGuide', 'sellHint', 'practice']);
  assert.equal(autoStopRadius('tBaseRoll'), TUNE.tutBaseR);
  assert.equal(canMakeBall('opening'), false);
});

test('실전: 평가 먼저 · 벗어나면 부수고 다시 · 딱 맞으면 부수는 법 + 안 부숴도 됨 + 윗공', () => {
  const p = { ...createFieldState().tutorial, step: 'pBase' as const };
  const a = run(p, { type: 'baseDropped', judgement: 'small' });
  assert.deepEqual(a.lines, ['small', 'mustBreak', 'breakHint']);
  assert.equal(a.state.step, 'pRedo');
  const nag = run(a.state, { type: 'ballCreated' }, { type: 'ballCreated' });
  assert.deepEqual(nag.lines, ['nagBreak'], '안 부수고 새로 만들면 한 번 재촉');
  const big = run(a.state, { type: 'ballBroken', wasBase: true }, { type: 'baseDropped', judgement: 'big' });
  assert.deepEqual(big.lines, ['broke', 'big', 'mustBreak'], '부수는 법은 이미 알려 줬으면 생략');
  const b = run(big.state, { type: 'ballBroken', wasBase: true }, { type: 'baseDropped', judgement: 'ok' });
  assert.deepEqual(b.lines, ['broke', 'ok', 'breakHint', 'noNeed', 'okTop'], '딱 맞으면 부수는 법과 안 부숴도 된다는 말');
  assert.equal(b.state.step, 'pTop');
  const c = run(b.state, { type: 'ballCreated' }, { type: 'topReady' }, { type: 'stacked' });
  assert.deepEqual(c.lines, ['topDone']);
  assert.equal(c.state.step, 'pStack');
  const lift = tutorialStep(c.state, { type: 'snowmanLifted' });
  assert.equal(lift.unlockCold, true);
  assert.equal(lift.lock, true);
  assert.deepEqual(lift.lines, ['cold1', 'cold2']);
  const d = run(lift.state, { type: 'linesDone' }, { type: 'enterWorkshop' });
  assert.deepEqual(d.lines, ['cold3']);
  assert.equal(d.state.step, 'free');
});

test('방치 타이머: 밖에 둔 것만 흐르고, 튜토리얼 것 · 공방 안 것은 그대로', () => {
  const mk = (id: number, keep = false): FieldBall => ({ id, radii: [0.4], x: 0, z: id, rot: 0, eyes: 0, idle: 0, keep });
  const balls = [mk(1), mk(2, true), mk(3)];
  const gone = tickIdle(balls, TUNE.idleLimitSec + 1, (b) => b.id === 3);
  assert.deepEqual(gone, [1]);
  assert.equal(balls[1].idle, 0);
  assert.equal(balls[2].idle, 0);
});
