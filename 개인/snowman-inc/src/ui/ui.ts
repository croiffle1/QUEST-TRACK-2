/** 화면 UI: 상단 HUD · 왼쪽 재료/파츠 패널 · 오른쪽 주문 카드 · 알림 · 시작/끝 창 */
import type { Game } from '../game/Game';
import type { Grade, GradeResult, PartSlot, SnowBall, SnowTypeId } from '../game/types';
import {
  CONFIG,
  PARTS,
  PART_ORDER,
  REQUIRED_SLOTS,
  SLOT_LABEL,
  SLOT_ORDER,
  SNOW_ORDER,
  SNOW_TYPES,
  TAG_LABEL,
  UPGRADES,
  UPGRADE_ORDER,
  partsCost,
  snowNeeds,
  snowUnitPrice,
} from '../game/economy';
import { PHASE_LABEL, VILLAIN_INFO, VISITOR_INFO, phaseOf } from '../game/events';

export interface UIElements {
  hud: HTMLElement;
  left: HTMLElement;
  right: HTMLElement;
  toast: HTMLElement;
  overlay: HTMLElement;
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}G`;
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
const clock = (h: number) => {
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 6) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
};
const gradeChip = (g: Grade) => `<span class="grade g-${g}">${g}</span>`;
const bar = (label: string, v: number) =>
  `<div class="bar"><span>${label}</span><i><b style="width:${Math.round(v * 100)}%"></b></i><em>${Math.round(v * 100)}</em></div>`;

function q<T extends HTMLElement = HTMLElement>(root: HTMLElement, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`UI 요소를 찾을 수 없어요: ${sel}`);
  return el;
}

export class GameUI {
  /** 0 = 멈춤. main.ts 가 tick 에 곱함 */
  speed = 0;
  private readonly game: Game;
  private readonly els: UIElements;
  private readonly hudStats: HTMLElement;
  private readonly tiersBox: HTMLElement;
  private readonly partsBox: HTMLElement;
  private readonly previewBox: HTMLElement;
  private tierCount = 0;
  private sigLeft = '';
  private sigHud = '';
  private sigRight = '';
  private sigOverlay = '';
  private started = false;

  constructor(game: Game, els: UIElements) {
    this.game = game;
    this.els = els;

    els.hud.innerHTML = `
      <div class="brand">⛄ 눈사람 공방 <small>Snowman Inc.</small></div>
      <div class="hud-stats"></div>
      <div class="speed">
        <button data-speed="0" title="멈춤">⏸</button>
        <button data-speed="1">1×</button>
        <button data-speed="3">3×</button>
        <button data-speed="8">8×</button>
      </div>`;
    this.hudStats = q(els.hud, '.hud-stats');
    els.hud.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-speed]');
      if (btn && this.started) this.setSpeed(Number(btn.dataset.speed));
    });

    els.left.innerHTML = `
      <section>
        <h2>❄️ 눈 창고</h2>
        <div class="snow-list">${SNOW_ORDER.map((id) => this.snowRowHtml(id)).join('')}</div>
      </section>
      <section>
        <h2>⛄ 작업대</h2>
        <div class="seg"><button data-tiers="2">2단</button><button data-tiers="3">3단</button></div>
        <div class="tiers"></div>
      </section>
      <section>
        <h2>🥕 파츠 <small>* 필수</small></h2>
        <div class="parts"></div>
      </section>
      <section class="preview"></section>
      <button class="primary" data-act="display">🏪 진열대에 올리기</button>
      <p class="hint">오른쪽 주문 카드의 <b>작업대에서 납품</b>으로 바로 팔 수도 있어요.</p>`;
    this.tiersBox = q(els.left, '.tiers');
    this.partsBox = q(els.left, '.parts');
    this.previewBox = q(els.left, '.preview');
    this.buildParts();
    this.bindLeft();

    els.right.addEventListener('click', (e) => this.onRightClick(e));
    els.overlay.addEventListener('click', (e) => this.onOverlayClick(e));
    game.onMessage((m) => this.toast(m));
  }

  setSpeed(n: number): void {
    this.speed = n;
    this.els.hud.querySelectorAll<HTMLElement>('[data-speed]').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.speed) === n);
    });
  }

  update(): void {
    this.renderHud();
    this.renderLeft();
    this.renderRight();
    this.renderOverlay();
  }

  // ── HUD ──────────────────────────────────────────
  private renderHud(): void {
    const s = this.game.state;
    const pct = Math.min(100, (s.revenue / CONFIG.targetRevenue) * 100);
    const dLeft = Math.max(0, CONFIG.endDay - s.clock.day);
    const html = `
      <span class="chip">💰 ${fmt(s.money)}</span>
      <span class="chip wide">📈 매출 ${fmt(s.revenue)} / ${fmt(CONFIG.targetRevenue)}<i class="mini"><b style="width:${pct.toFixed(1)}%"></b></i></span>
      <span class="chip">📅 12월 ${s.clock.day}일 ${clock(s.clock.hour)} <small>D-${dLeft}</small></span>
      <span class="chip ${s.temperature > 0 ? 'warm' : 'cold'}">🌡️ ${s.temperature.toFixed(1)}°C · ${PHASE_LABEL[phaseOf(s.clock.hour)]}</span>
      <span class="chip">⭐ 명성 ${s.fame.toFixed(1)}</span>
      <span class="chip ${s.legendMade ? 'done' : ''}">👑 레전드 ${s.legendMade ? '완성' : '미완성'}</span>`;
    if (html !== this.sigHud) {
      this.sigHud = html;
      this.hudStats.innerHTML = html;
    }
  }

  // ── 왼쪽 패널 ─────────────────────────────────────
  private snowRowHtml(id: SnowTypeId): string {
    const spec = SNOW_TYPES[id];
    const tags = spec.tags.map((t) => `<span class="tag">${TAG_LABEL[t]}</span>`).join('');
    return `
      <div class="snow-row">
        <span class="swatch" style="background:${hex(spec.color)}"></span>
        <div class="snow-info">
          <b>${spec.name}</b> ${tags}
          <small>${spec.desc} · 내구 ${spec.durability} · 품질 ${spec.quality}</small>
        </div>
        <div class="snow-buy">
          <span class="stock" data-stock="${id}">0</span>
          <button data-buy="${id}" data-qty="1">+1</button>
          <button data-buy="${id}" data-qty="5">+5</button>
          <small data-price="${id}"></small>
        </div>
      </div>`;
  }

  private buildTiers(): void {
    const balls = this.game.state.bench.balls;
    this.tierCount = balls.length;
    const names = (i: number) => (i === 0 ? '바닥' : i === balls.length - 1 ? '머리' : '몸통');
    this.tiersBox.innerHTML = balls
      .map(
        (b, i) => `
      <div class="tier">
        <div class="tier-head"><b>${i + 1}단 · ${names(i)}</b>
          <select data-ball="${i}" data-field="snow">
            ${SNOW_ORDER.map((id) => `<option value="${id}" ${id === b.snow ? 'selected' : ''}>${SNOW_TYPES[id].name}</option>`).join('')}
          </select>
        </div>
        <label>크기 <input type="range" min="${CONFIG.minRadius}" max="${CONFIG.maxRadius}" step="0.01" value="${b.radius}" data-ball="${i}" data-field="radius"><output data-out="r${i}">${b.radius.toFixed(2)}</output></label>
        ${
          i > 0
            ? `<label>좌우 <input type="range" min="${-CONFIG.maxOffset}" max="${CONFIG.maxOffset}" step="0.01" value="${b.offsetX}" data-ball="${i}" data-field="offsetX"><output data-out="x${i}">${b.offsetX.toFixed(2)}</output></label>`
            : ''
        }
      </div>`,
      )
      .join('');
    this.els.left.querySelectorAll<HTMLElement>('[data-tiers]').forEach((btn) => {
      btn.classList.toggle('on', Number(btn.dataset.tiers) === balls.length);
    });
  }

  private buildParts(): void {
    this.partsBox.innerHTML = SLOT_ORDER.map((slot) => {
      const options = PART_ORDER.filter((p) => PARTS[p].slot === slot)
        .map((p) => `<option value="${p}">${PARTS[p].name} (${PARTS[p].price}G)</option>`)
        .join('');
      const req = REQUIRED_SLOTS.includes(slot);
      return `<label class="part-row"><span>${SLOT_LABEL[slot]}${req ? ' *' : ''}</span>
        <select data-slot="${slot}"><option value="">없음</option>${options}</select></label>`;
    }).join('');
    this.syncPartSelects();
  }

  private syncPartSelects(): void {
    const s = this.game.state;
    this.partsBox.querySelectorAll<HTMLSelectElement>('select[data-slot]').forEach((sel) => {
      const slot = sel.dataset.slot as PartSlot;
      sel.value = s.bench.parts.find((p) => PARTS[p].slot === slot) ?? '';
      for (const opt of Array.from(sel.options)) {
        if (!opt.value) continue;
        const spec = PARTS[opt.value as keyof typeof PARTS];
        const locked = spec.premium && !s.upgrades.premiumParts;
        opt.disabled = locked;
        opt.textContent = `${locked ? '🔒 ' : ''}${spec.name} (${spec.price}G)`;
      }
    });
  }

  private bindLeft(): void {
    const left = this.els.left;
    left.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>('button');
      if (!t) return;
      if (t.dataset.buy) this.game.buySnow(t.dataset.buy as SnowTypeId, Number(t.dataset.qty));
      else if (t.dataset.tiers) {
        this.game.setTierCount(Number(t.dataset.tiers) === 3 ? 3 : 2);
        this.buildTiers();
      } else if (t.dataset.act === 'display') this.game.displayFromBench();
    });
    left.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement | HTMLSelectElement;
      if (el.dataset.ball !== undefined) {
        const i = Number(el.dataset.ball);
        const field = el.dataset.field as keyof SnowBall;
        const patch: Partial<SnowBall> =
          field === 'snow'
            ? { snow: el.value as SnowTypeId }
            : field === 'radius'
              ? { radius: Number(el.value) }
              : { offsetX: Number(el.value) };
        this.game.updateBall(i, patch);
        const out = left.querySelector<HTMLOutputElement>(`[data-out="${field === 'radius' ? 'r' : 'x'}${i}"]`);
        if (out && field !== 'snow') out.value = Number(el.value).toFixed(2);
      } else if (el.dataset.slot) {
        const val = el.value as keyof typeof PARTS | '';
        this.game.setSlotPart(el.dataset.slot as PartSlot, val || null);
      }
    });
  }

  private renderLeft(): void {
    const s = this.game.state;
    if (s.bench.balls.length !== this.tierCount) this.buildTiers();
    const sig = JSON.stringify([s.inventory, s.money, s.upgrades, s.bench, s.fame, s.events.length]);
    if (sig === this.sigLeft) return;
    const upgradesChanged = this.sigLeft === '' || !this.sigLeft.includes(JSON.stringify(s.upgrades));
    this.sigLeft = sig;

    for (const id of SNOW_ORDER) {
      const price = snowUnitPrice(id, s.upgrades);
      q(this.els.left, `[data-stock="${id}"]`).textContent = String(s.inventory[id]);
      q(this.els.left, `[data-price="${id}"]`).textContent = `${price}G/개`;
      this.els.left.querySelectorAll<HTMLButtonElement>(`[data-buy="${id}"]`).forEach((b) => {
        b.disabled = s.money < price * Number(b.dataset.qty);
      });
    }
    if (upgradesChanged) this.syncPartSelects();

    const g = this.game.previewBench();
    const needs = snowNeeds(s.bench.balls);
    const needHtml = SNOW_ORDER.filter((id) => needs[id])
      .map((id) => {
        const n = needs[id] ?? 0;
        const ok = s.inventory[id] >= n;
        return `<span class="${ok ? 'ok' : 'bad'}">${SNOW_TYPES[id].name} ${n}/${s.inventory[id]}</span>`;
      })
      .join(' ');
    this.previewBox.innerHTML = `
      <h2>🔍 감정 미리보기</h2>
      <div class="grade-line">${gradeChip(g.grade)} <span>점수 ${Math.round(g.score * 100)}</span>
        <span class="price">진열 판매가 약 ${fmt(Math.round(g.price * 0.85))}</span></div>
      ${g.collapsed ? `<div class="danger">💥 붕괴 위험! ${g.collapseReason ?? ''}</div>` : ''}
      ${bar('황금비', g.breakdown.golden)}${bar('균형', g.breakdown.balance)}${bar('파츠', g.breakdown.partMatch)}${bar('재질', g.breakdown.quality)}
      <div class="needs">재료: ${needHtml} · 파츠 ${fmt(partsCost(s.bench.parts))}</div>
      ${g.notes.map((n) => `<div class="note">· ${n}</div>`).join('')}
      ${g.legend ? '<div class="legend">👑 이대로 팔면 레전드 눈사람!</div>' : ''}`;
  }

  // ── 오른쪽 패널 ───────────────────────────────────
  private renderRight(): void {
    const s = this.game.state;
    const orders = s.orders
      .map((o) => {
        const bench = this.game.previewBench(o);
        const wants = [
          `<span class="tag strong">${o.wantTiers}단</span>`,
          ...o.wantTags.map((t) => `<span class="tag">${TAG_LABEL[t]}</span>`),
          ...o.wantParts.map((p) => `<span class="tag part">${PARTS[p].name}</span>`),
        ].join('');
        const slotButtons = s.display
          .map((d, i) => {
            if (!d.snowman) return '';
            const r = this.game.evaluateSnowman(d.snowman, o);
            return `<button data-act="deliver" data-order="${o.id}" data-src="${i}">진열 ${i + 1}번 ${gradeChip(r.grade)} ${fmt(r.price + r.tip)}</button>`;
          })
          .join('');
        const pct = Math.max(0, (o.patience / o.maxPatience) * 100);
        return `
        <div class="card order">
          <div class="card-head"><b>🧑 ${o.customer}</b><span class="reward">보상 ×${o.rewardMult.toFixed(1)}</span></div>
          <i class="patience ${pct < 30 ? 'low' : ''}"><b style="width:${Math.round(pct / 5) * 5}%"></b></i>
          <div class="wants">${wants}</div>
          ${this.previewLine(bench)}
          <div class="actions">
            <button class="primary" data-act="deliver" data-order="${o.id}" data-src="bench">작업대에서 납품</button>${slotButtons}
          </div>
        </div>`;
      })
      .join('');

    const slots = s.display
      .map((d, i) => {
        if (!d.snowman) return `<div class="card slot empty"><b>${i + 1}번</b> 비어 있음</div>`;
        const r = this.game.evaluateSnowman(d.snowman);
        const cond = Math.round(d.snowman.condition * 100);
        return `<div class="card slot"><b>${i + 1}번</b> ${gradeChip(r.grade)}
          <span class="cond ${cond < 40 ? 'low' : ''}">상태 ${cond}%</span>
          <button data-act="sell" data-slot="${i}">판매 ${fmt(Math.round(r.price * 0.85))}</button></div>`;
      })
      .join('');

    const events = s.events
      .map((ev) => {
        if (ev.type === 'villain') {
          const info = VILLAIN_INFO[ev.kind];
          return `<div class="card event villain">${info.icon} <b>${info.name}</b> → ${ev.targetSlot + 1}번 진열대
            <small>${info.desc}</small>
            <button data-act="repel" data-event="${ev.id}">쫓아내기!</button></div>`;
        }
        const info = VISITOR_INFO[ev.kind];
        return `<div class="card event visitor">${info.icon} <b>${info.name}</b> 방문 중 <small>${info.desc}</small></div>`;
      })
      .join('');

    const upgrades = UPGRADE_ORDER.map((id) => {
      const u = UPGRADES[id];
      const owned = s.upgrades[id];
      return `<div class="card upgrade ${owned ? 'owned' : ''}">
        <div><b>${u.icon} ${u.name}</b><small>${u.desc}</small></div>
        ${owned ? '<span class="done">✔ 설치됨</span>' : `<button data-act="upgrade" data-up="${id}" ${s.money < u.cost ? 'disabled' : ''}>${fmt(u.cost)}</button>`}
      </div>`;
    }).join('');

    const html = `
      <section><h2>📋 주문 (${s.orders.length})</h2>${orders || '<p class="hint">손님을 기다리는 중… (영업 8시~21시)</p>'}</section>
      <section><h2>🏪 진열대</h2>${slots}</section>
      ${events ? `<section><h2>🚨 이벤트</h2>${events}</section>` : ''}
      <section><h2>🛠️ 업그레이드</h2>${upgrades}</section>`;
    if (html !== this.sigRight) {
      this.sigRight = html;
      this.els.right.innerHTML = html;
    }
  }

  private previewLine(r: GradeResult): string {
    if (r.collapsed) return `<div class="order-preview danger">작업대 눈사람은 무너질 거예요</div>`;
    return `<div class="order-preview">작업대 예상 ${gradeChip(r.grade)} ${fmt(r.price)}${r.tip ? ` + 팁 ${fmt(r.tip)}` : ''}</div>`;
  }

  private onRightClick(e: MouseEvent): void {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]');
    if (!btn || btn.hasAttribute('disabled')) return;
    const d = btn.dataset;
    switch (d.act) {
      case 'deliver':
        this.game.deliverToOrder(Number(d.order), d.src === 'bench' ? 'bench' : Number(d.src));
        break;
      case 'sell':
        this.game.sellDisplay(Number(d.slot));
        break;
      case 'repel':
        this.game.repel(Number(d.event));
        break;
      case 'upgrade':
        this.game.buyUpgrade(d.up as keyof typeof UPGRADES);
        break;
    }
  }

  // ── 시작 · 끝 창 ──────────────────────────────────
  private renderOverlay(): void {
    const s = this.game.state;
    let html = '';
    if (!this.started) {
      html = `<div class="modal">
        <h1>⛄ 눈사람 공방</h1>
        <p>12월 1일, 작은 눈사람 가게를 열었어요.<br>크리스마스 이브(<b>12월 24일 20시</b>)까지 두 가지를 해내면 성공!</p>
        <ul>
          <li>📈 누적 매출 <b>${fmt(CONFIG.targetRevenue)}</b></li>
          <li>👑 <b>레전드 눈사람</b> 판매 — SSS 등급 · 3단 · 빙하 눈 포함 · 산타 모자</li>
        </ul>
        <p class="small">눈을 사고 → 작업대에서 크기·좌우를 맞춰 쌓고 → 파츠를 달아 → 주문에 납품하거나 진열하세요.<br>
        낮에는 진열한 눈사람이 녹고, 밤에는 토끼·고라니가 당근을 노려요. 3D 화면의 빌런을 눌러 쫓아내세요.</p>
        <button class="primary big" data-start>가게 문 열기</button>
      </div>`;
    } else if (s.over) {
      const win = s.over === 'win';
      html = `<div class="modal">
        <h1>${win ? '🎄 메리 크리스마스!' : '🔔 이브 영업 종료'}</h1>
        <p>${win ? '목표 매출과 레전드 눈사람을 모두 해냈어요!' : '아쉽게도 목표를 다 채우지 못했어요.'}</p>
        <ul>
          <li>누적 매출 ${fmt(s.revenue)} / ${fmt(CONFIG.targetRevenue)}</li>
          <li>레전드 눈사람 ${s.legendMade ? '✔' : '✖'}</li>
          <li>판매 ${s.stats.sold}개 · 붕괴 ${s.stats.collapsed}번 · 최고 등급 ${s.stats.bestGrade ?? '-'}</li>
        </ul>
        <button class="primary big" data-restart>다시 하기</button>
      </div>`;
    }
    if (html === this.sigOverlay) return;
    this.sigOverlay = html;
    this.els.overlay.innerHTML = html;
    this.els.overlay.classList.toggle('show', html !== '');
  }

  private onOverlayClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t.closest('[data-start]')) {
      this.started = true;
      this.setSpeed(1);
    } else if (t.closest('[data-restart]')) {
      location.reload();
    }
  }

  // ── 알림 ─────────────────────────────────────────
  private toast(msg: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    this.els.toast.prepend(el);
    while (this.els.toast.children.length > 5) this.els.toast.lastElementChild?.remove();
    window.setTimeout(() => el.classList.add('fade'), 3200);
    window.setTimeout(() => el.remove(), 3800);
  }
}
