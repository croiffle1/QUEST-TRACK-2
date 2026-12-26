import './style.css';
import { Game } from './game/Game';
import { SceneManager } from './game/scene/SceneManager';
import { GameUI } from './ui/ui';
import { FieldMode } from './game/field/FieldMode';

// 기본은 1인칭 필드 모드. 예전 타이쿤 화면은 주소 끝에 ?mode=tycoon
if (new URLSearchParams(location.search).get('mode') !== 'tycoon') {
  document.body.classList.add('field-mode');
  const host = document.createElement('div');
  host.id = 'field-host';
  document.body.appendChild(host);
  const field = new FieldMode(host);
  if (import.meta.env.DEV) Object.assign(window, { __field: field });
  let prev = performance.now();
  const loop = (now: number): void => {
    field.update(Math.min(0.05, (now - prev) / 1000));
    prev = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
} else startTycoon();

function startTycoon(): void {

function el(id: string): HTMLElement {
  const node = document.getElementById(id);
  if (!node) throw new Error(`#${id} 가 index.html 에 없어요`);
  return node;
}

const game = new Game();
const scene = new SceneManager(el('canvas-host'));
const ui = new GameUI(game, {
  hud: el('hud'),
  left: el('left'),
  right: el('right'),
  toast: el('toast'),
  overlay: el('overlay'),
});

scene.onPick((p) => {
  if (p.type === 'event') game.repel(p.id);
});
game.onCollapse((c) => scene.playCollapse(c.snowman));

// 3D 에서 파츠를 붙이거나 떼면 게임에 반영하고, 왼쪽 패널 선택 상자도 맞춰 줌
scene.onPartChange((slot, part) => {
  game.setSlotPart(slot, part);
  const select = document.querySelector<HTMLSelectElement>(`select[data-slot="${slot}"]`);
  if (select) select.value = part ?? '';
});

// 개발 서버에서만: 브라우저 콘솔 · 자동 점검용 손잡이
if (import.meta.env.DEV) Object.assign(window, { __snowman: { game, scene } });

let last = performance.now();
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.tick(dt * ui.speed);
  scene.sync(game.state);
  scene.update(dt);
  ui.update();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
}
