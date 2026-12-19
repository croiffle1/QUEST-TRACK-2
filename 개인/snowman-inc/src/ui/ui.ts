/**
 * 화면 UI (HUD)
 * - 상단: 자금 · 매출 · 날짜 + 12/24 카운트다운 · 기온 · 명성 · 레전드 · 효과음 · 속도
 * - 왼쪽: 재료 트레이 (눈 창고 · 작업대 단 편집 · 파츠 · 감정 미리보기)
 * - 오른쪽: 탭 [주문 | 업그레이드] — 주문 카드(이벤트 포함), 업그레이드(비용 곡선 가격)
 * - 등급 모달: 판매 · 붕괴 · 진열 감정 결과
 * - 시작 / 끝 창, 알림
 */
import './hud.css';
import type { Game } from '../game/Game';
import type { Grade, GradeResult, Order, PartSlot, SnowBall, SnowTypeId, UpgradeId } from '../game/types';
import {
  CONFIG,
  PARTS,
  PART_ORDER,
  REQUIRED_SLOTS,
  SLOT_LABEL,
  SLOT_ORDER,
  SNOW_ORDER,
  SNOW_MELT_START,
  SNOW_TYPES,
  TAG_LABEL,
  UPGRADES,
  UPGRADE_ORDER,
  partsCost,
  snowNeeds,
  snowUnitPrice,
  upgradeCost,
} from '../game/economy';
import { PHASE_LABEL, VILLAIN_INFO, VISITOR_INFO, canRepel, countdown, eventPhase, phaseOf } from '../game/events';
import { Sfx } from './sfx';
import type { SfxName } from './sfx';

export interface UIElements {
  hud: HTMLElement;
  left: HTMLElement;
  right: HTMLElement;
  toast: HTMLElement;
  overlay: HTMLElement;
}

type RightTab = 'orders' | 'upgrades';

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

function q<T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`UI 요소를 찾을 수 없어요: ${sel}`);
  return el;
}

/** 알림 문구 → 효과음 */
function soundFor(msg: string): SfxName | null {
  if (msg.startsWith('💥')) return 'collapse';
  if (msg.startsWith('💨') || msg.startsWith('🐧')) return 'repel';
  if (msg.includes('노려요') || msg.includes('다가와요')) return 'alert';
  if (msg.startsWith('💸') || msg.startsWith('🔒') || msg.includes('모자라요')) return 'error';
  if (msg.startsWith('❄️') && msg.includes('구입')) return 'buy';
  if (msg.includes('설치 완료')) return 'upgrade';
  return null;
}

export class GameUI {
  /** 0 = 멈춤. main.ts 가 tick 에 곱함 */
  speed = 0;
  private readonly game: Game;
  private readonly els: UIElements;
  private readonly sfx = new Sfx();
  private readonly hudStats: HTMLElement;
  private readonly soundBtn: HTMLButtonElement;
  private readonly tiersBox: HTMLElement;
  private readonly partsBox: HTMLElement;
  private readonly previewBox: HTMLElement;
  private readonly modal: HTMLElement;
  private modalTimer = 0;
  private tab: RightTab = 'orders';
  private tierCount = 0;
  private sigLeft = '';
  private sigHud = '';
  private sigRight = '';
  private sigOverlay = '';
  private started = false;

  constructor(game: Game, els: UIElements) {
    this.game = game;
    this.els = els;

    // ── 상단 HUD
    els.hud.innerHTML = `
      <div class="brand">⛄ 눈사람 공방 <small>Snowman Inc.</small></div>
      <div class="hud-stats"></div>
      <button class="sound" type="button" title="효과음 켜기/끄기"></button>
      <div class="speed">
        <button data-speed="0" title="멈춤">⏸</button>
        <button data-speed="1">1×</button>
        <button data-speed="3">3×</button>
        <button data-speed="8">8×</button>
      </div>`;
    this.hudStats = q(els.hud, '.hud-stats');
    this.soundBtn = q<HTMLButtonElement>(els.hud, 'button.sound');
    this.renderSoundBtn();
    els.hud.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('button.sound')) {
        this.sfx.toggle();
        this.renderSoundBtn();
        return;
      }
      const btn = t.closest<HTMLElement>('[data-speed]');
      if (btn && this.started) {
        this.setSpeed(Number(btn.dataset.speed));
        this.sfx.play('click');
      }
    });

    // ── 왼쪽 재료 트레이
    els.left.innerHTML = `
      <section>
        <h2>❄️ 재료 트레이 <small>눈 1개 단가 · 녹는 온도</small></h2>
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

    // ── 오른쪽 · 모달
    els.right.addEventListener('click', (e) => this.onRightClick(e));
    els.overlay.addEventListener('click', (e) => this.onOverlayClick(e));
    this.modal = document.createElement('div');
    this.modal.className = 'grade-modal';
    this.modal.addEventListener('click', () => this.closeModal());
    document.body.appendChild(this.modal);

    game.onMessage((m) => {
      this.toast(m);
      const s = soundFor(m);
      if (s) this.sfx.play(s);
    });
    game.onCollapse((c) =>
      this.showGrade('💥 와르르!', null, c.reason, game.evaluateSnowman(c.snowman)),
    );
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

  // ── 상단 HUD ─────────────────────────────────────
  private renderSoundBtn(): void {
    this.soundBtn.textContent = this.sfx.enabled ? '🔊' : '🔇';
    this.soundBtn.classList.toggle('off', !this.sfx.enabled);
  }

  private renderHud(): void {
    const s = this.game.state;
    const pct = Math.min(100, (s.revenue / CONFIG.targetRevenue) * 100);
    const cd = countdown(s.clock);
    const html = `
      <span class="chip money">💰 ${fmt(s.money)}</span>
      <span class="chip wide">📈 ${fmt(s.revenue)} / ${fmt(CONFIG.targetRevenue)}<i class="mini"><b style="width:${pct.toFixed(1)}%"></b></i></span>
      <span class="chip">📅 12월 ${s.clock.day}일 ${clock(s.clock.hour)}</span>
      <span class="chip ${cd.urgent ? 'urgent' : ''}" title="12월 24일 ${CONFIG.endHour}시 마감">🎄 ${cd.label}</span>
      <span class="chip ${s.temperature > -3 ? 'warm' : 'cold'}" title="-3°C 위에서 진열 눈사람이 녹아요">🌡️ ${s.temperature.toFixed(1)}°C · ${PHASE_LABEL[phaseOf(s.clock.hour)]}</span>
      <span class="chip">⭐ ${s.fame.toFixed(1)}</span>
      <span class="chip ${s.legendMade ? 'done' : ''}">👑 ${s.legendMade ? '레전드 완성' : '레전드 미완성'}</span>`;
    if (html !== this.sigHud) {
      this.sigHud = html;
      this.hudStats.innerHTML = html;
    }
  }

  // ── 왼쪽 재료 트레이 ──────────────────────────────
  private snowRowHtml(id: SnowTypeId): string {
    const spec = SNOW_TYPES[id];
    const tags = spec.tags.map((t) => `<span class="tag">${TAG_LABEL[t]}</span>`).join('');
    return `
      <div class="snow-row">
        <span class="swatch" style="background:${hex(spec.color)}"></span>
        <div class="snow-info">
          <b>${spec.name}</b> ${tags}
          <small>${spec.desc} · 품질 ${spec.quality} · 내구 ${spec.durability} · ${SNOW_MELT_START[id]}°C부터 녹음</small>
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
  }

  /** 선택 상자 값 · 잠금 표시를 상태에 맞춤 (3D 에서 파츠를 바꿔도 따라옴) */
  private syncPartSelects(): void {
    const s = this.game.state;
    this.partsBox.querySelectorAll<HTMLSelectElement>('select[data-slot]').forEach((sel) => {
      const slot = sel.dataset.slot as PartSlot;
      const want = s.bench.parts.find((p) => PARTS[p].slot === slot) ?? '';
      if (sel.value !== want && document.activeElement !== sel) sel.value = want;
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
        this.sfx.play('click');
      } else if (t.dataset.act === 'display') this.displayFromBench();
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
        this.sfx.play('click');
      }
    });
  }

  private renderLeft(): void {
    const s = this.game.state;
    if (s.bench.balls.length !== this.tierCount) this.buildTiers();
    const sig = JSON.stringify([s.inventory, s.money, s.upgrades, s.bench, s.fame, s.events.length]);
    if (sig === this.sigLeft) return;
    this.sigLeft = sig;

    for (const id of SNOW_ORDER) {
      const price = snowUnitPrice(id, s.upgrades);
      q(this.els.left, `[data-stock="${id}"]`).textContent = String(s.inventory[id]);
      q(this.els.left, `[data-price="${id}"]`).textContent = `${price}G/개`;
      this.els.left.querySelectorAll<HTMLButtonElement>(`[data-buy="${id}"]`).forEach((b) => {
        b.disabled = s.money < price * Number(b.dataset.qty);
      });
    }
    this.syncPartSelects();

    const g = this.game.previewBench();
    const needs = snowNeeds(s.bench.balls);
    const needHtml = SNOW_ORDER.filter((id) => needs[id])
      .map((id) => {
        const n = needs[id] ?? 0;
        return `<span class="${s.inventory[id] >= n ? 'ok' : 'bad'}">${SNOW_TYPES[id].name} ${n}/${s.inventory[id]}</span>`;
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

  // ── 오른쪽: 탭 ───────────────────────────────────
  private renderRight(): void {
    const s = this.game.state;
    const affordable = UPGRADE_ORDER.filter((id) => !s.upgrades[id] && s.money >= upgradeCost(id, s.upgrades)).length;
    const tabs = `
      <div class="tabs">
        <button data-tab="orders" class="${this.tab === 'orders' ? 'on' : ''}">📋 주문 <b>${s.orders.length}</b>${s.events.some((e) => e.type === 'villain') ? ' <i class="dot"></i>' : ''}</button>
        <button data-tab="upgrades" class="${this.tab === 'upgrades' ? 'on' : ''}">🛠️ 업그레이드${affordable ? ` <b>${affordable}</b>` : ''}</button>
      </div>`;
    const body = this.tab === 'orders' ? this.ordersTab() : this.upgradesTab();
    const html = tabs + body;
    if (html !== this.sigRight) {
      this.sigRight = html;
      this.els.right.innerHTML = html;
    }
  }

  private ordersTab(): string {
    const s = this.game.state;
    const events = s.events
      .map((ev) => {
        const phase = eventPhase(ev);
        if (ev.type === 'villain') {
          const info = VILLAIN_INFO[ev.kind];
          const state = phase === 'approach' ? '다가오는 중' : '노리는 중!';
          return `<div class="card event villain ${phase}">${info.icon} <b>${info.name}</b> → ${ev.targetSlot + 1}번 · ${state}
            <small>${info.desc}</small>
            ${canRepel(ev) ? `<button data-act="repel" data-event="${ev.id}">쫓아내기!</button>` : ''}</div>`;
        }
        const info = VISITOR_INFO[ev.kind];
        const state = phase === 'arrive' ? '도착 중' : phase === 'active' ? (ev.kind === 'appraiser' ? '감정 중 ×1.5' : '촬영 중 🔴') : '떠나는 중';
        return `<div class="card event visitor ${phase}">${info.icon} <b>${info.name}</b> · ${state}<small>${info.desc}</small></div>`;
      })
      .join('');

    const orders = s.orders.map((o) => this.orderCard(o)).join('');
    const slots = s.display
      .map((d, i) => {
        if (!d.snowman) return `<div class="card slot empty"><b>${i + 1}번</b> 비어 있음</div>`;
        const r = this.game.evaluateSnowman(d.snowman);
        const cond = Math.round(d.snowman.condition * 100);
        return `<div class="card slot"><b>${i + 1}번</b> ${gradeChip(r.grade)}
          <span class="cond ${cond < 40 ? 'low' : ''}"><i style="width:${cond}%"></i>${cond}%</span>
          <button data-act="sell" data-slot="${i}">판매 ${fmt(Math.round(r.price * 0.85))}</button></div>`;
      })
      .join('');

    return `
      ${events ? `<section><h2>🚨 지금 일어나는 일</h2>${events}</section>` : ''}
      <section><h2>📋 주문 카드</h2>${orders || '<p class="hint">손님을 기다리는 중… (영업 8시~21시)</p>'}</section>
      <section><h2>🏪 진열대</h2>${slots}</section>`;
  }

  private orderCard(o: Order): string {
    const s = this.game.state;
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
    const preview = bench.collapsed
      ? `<div class="order-preview danger">작업대 눈사람은 무너질 거예요</div>`
      : `<div class="order-preview">작업대 예상 ${gradeChip(bench.grade)} ${fmt(bench.price)}${bench.tip ? ` + 팁 ${fmt(bench.tip)}` : ''}</div>`;
    return `
      <div class="card order">
        <div class="card-head"><b>🧑 ${o.customer}</b><span class="reward">보상 ×${o.rewardMult.toFixed(1)}</span></div>
        <i class="patience ${pct < 30 ? 'low' : ''}"><b style="width:${Math.round(pct / 5) * 5}%"></b></i>
        <div class="wants">${wants}</div>
        ${preview}
        <div class="actions">
          <button class="primary" data-act="deliver" data-order="${o.id}" data-src="bench">작업대에서 납품</button>${slotButtons}
        </div>
      </div>`;
  }

  private upgradesTab(): string {
    const s = this.game.state;
    const owned = UPGRADE_ORDER.filter((id) => s.upgrades[id]).length;
    const cards = UPGRADE_ORDER.map((id) => {
      const u = UPGRADES[id];
      if (s.upgrades[id]) {
        return `<div class="card upgrade owned"><div><b>${u.icon} ${u.name}</b><small>${u.desc}</small></div><span class="done">✔ 설치됨</span></div>`;
      }
      const cost = upgradeCost(id, s.upgrades);
      const up = cost > u.cost ? `<s>${fmt(u.cost)}</s>` : '';
      return `<div class="card upgrade"><div><b>${u.icon} ${u.name}</b><small>${u.desc}</small></div>
        <button data-act="upgrade" data-up="${id}" ${s.money < cost ? 'disabled' : ''}>${up}${fmt(cost)}</button></div>`;
    }).join('');
    return `<section>
      <p class="hint">업그레이드를 하나 살 때마다 남은 업그레이드가 20%씩 비싸져요. (보유 ${owned}/${UPGRADE_ORDER.length})</p>
      ${cards}</section>`;
  }

  private onRightClick(e: MouseEvent): void {
    const target = e.target as HTMLElement;
    const tabBtn = target.closest<HTMLElement>('[data-tab]');
    if (tabBtn) {
      this.tab = tabBtn.dataset.tab as RightTab;
      this.sfx.play('click');
      return;
    }
    const btn = target.closest<HTMLElement>('button[data-act]');
    if (!btn || btn.hasAttribute('disabled')) return;
    const d = btn.dataset;
    switch (d.act) {
      case 'deliver':
        this.deliver(Number(d.order), d.src === 'bench' ? 'bench' : Number(d.src));
        break;
      case 'sell':
        this.sell(Number(d.slot));
        break;
      case 'repel':
        this.game.repel(Number(d.event));
        break;
      case 'upgrade':
        this.game.buyUpgrade(d.up as UpgradeId);
        break;
    }
  }

  // ── 판매 · 진열 (결과를 등급 모달로) ──────────────
  /** 판매 직전에 감정 결과를 미리 구해 두고, 판매 수가 늘었으면 그 결과를 보여 줌 */
  private deliver(orderId: number, source: 'bench' | number): void {
    const s = this.game.state;
    const order = s.orders.find((o) => o.id === orderId);
    if (!order) return;
    const sm = source === 'bench' ? s.bench : s.display[source]?.snowman;
    if (!sm) return;
    const result = this.game.evaluateSnowman(sm, order);
    const sold = s.stats.sold;
    const wasLegend = s.legendMade;
    this.game.deliverToOrder(orderId, source);
    if (s.stats.sold > sold) this.showGrade(`${order.customer} 손님에게 납품`, result, null, null, !wasLegend && s.legendMade);
  }

  private sell(slot: number): void {
    const s = this.game.state;
    const sm = s.display[slot]?.snowman;
    if (!sm) return;
    const r = this.game.evaluateSnowman(sm);
    const result: GradeResult = { ...r, price: Math.round(r.price * 0.85) };
    const sold = s.stats.sold;
    const wasLegend = s.legendMade;
    this.game.sellDisplay(slot);
    if (s.stats.sold > sold) this.showGrade(`${slot + 1}번 진열대 판매`, result, null, null, !wasLegend && s.legendMade);
  }

  private displayFromBench(): void {
    const s = this.game.state;
    const before = s.display.filter((d) => d.snowman).length;
    const result = this.game.previewBench();
    this.game.displayFromBench();
    if (s.display.filter((d) => d.snowman).length > before) this.showGrade('진열 감정서', { ...result, price: Math.round(result.price * 0.85), tip: 0 }, null, null, false, true);
  }

  // ── 등급 모달 ────────────────────────────────────
  private showGrade(title: string, r: GradeResult | null, collapseReason: string | null, ghost: GradeResult | null, legend = false, appraisalOnly = false): void {
    window.clearTimeout(this.modalTimer);
    if (!r) {
      this.sfx.play('collapse');
      this.modal.innerHTML = `<div class="gm-card collapse">
        <div class="gm-title">${title}</div>
        <div class="gm-grade g-C">💥</div>
        <p>${collapseReason ?? '균형이 무너졌어요'}</p>
        ${ghost ? `<small>무너지지 않았다면 ${gradeChip(ghost.grade)} 정도였어요. 재료는 잃었어요.</small>` : ''}
        <small class="gm-close">눌러서 닫기</small></div>`;
    } else {
      this.sfx.play(legend || r.grade === 'SSS' ? 'fanfare' : appraisalOnly ? 'click' : 'sell');
      const synergyNotes = r.notes.filter((n) => n.includes('시너지'));
      const otherNotes = r.notes.filter((n) => !n.includes('시너지')).slice(0, 3);
      this.modal.innerHTML = `<div class="gm-card ${legend ? 'legend' : ''}">
        <div class="gm-title">${title}</div>
        ${legend ? '<div class="gm-legend">👑 레전드 눈사람 완성!</div>' : ''}
        <div class="gm-grade g-${r.grade}">${r.grade}</div>
        <div class="gm-score">점수 ${Math.round(r.score * 100)}</div>
        ${bar('황금비', r.breakdown.golden)}${bar('균형', r.breakdown.balance)}${bar('파츠', r.breakdown.partMatch)}${bar('재질', r.breakdown.quality)}
        <div class="gm-money">${appraisalOnly ? '예상 판매가' : '받은 돈'} <b>${fmt(r.price)}</b>${r.tip ? ` + 팁 <b>${fmt(r.tip)}</b>` : ''}</div>
        ${synergyNotes.map((n) => `<div class="gm-syn">${n}</div>`).join('')}
        ${otherNotes.map((n) => `<div class="note">· ${n}</div>`).join('')}
        <small class="gm-close">눌러서 닫기</small></div>`;
    }
    this.modal.classList.add('show');
    this.modalTimer = window.setTimeout(() => this.closeModal(), legend ? 6000 : 3200);
  }

  private closeModal(): void {
    window.clearTimeout(this.modalTimer);
    this.modal.classList.remove('show');
  }

  // ── 시작 · 끝 창 ──────────────────────────────────
  private renderOverlay(): void {
    const s = this.game.state;
    let html = '';
    if (!this.started) {
      html = `<div class="modal">
        <h1>⛄ 눈사람 공방</h1>
        <p>12월 1일, 작은 눈사람 가게를 열었어요.<br>크리스마스 이브(<b>12월 24일 ${CONFIG.endHour}시</b>)까지 두 가지를 해내면 성공!</p>
        <ul>
          <li>📈 누적 매출 <b>${fmt(CONFIG.targetRevenue)}</b></li>
          <li>👑 <b>레전드 눈사람</b> 판매 — SSS 등급 · 3단 · 빙하 눈 포함 · 산타 모자</li>
        </ul>
        <p class="small">눈을 사고 → 작업대에서 크기·좌우를 맞춰 쌓고 → 파츠를 달아 → 주문에 납품하거나 진열하세요.<br>
        파츠 조합 시너지(예: 산타 모자 + 목도리)는 점수를 올려 줘요. 따뜻하면 진열 눈사람이 녹고, 밤에는 토끼·고라니가 당근을 노려요.</p>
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
    if (s.over && !this.sigOverlay.includes('data-restart')) this.sfx.play(s.over === 'win' ? 'fanfare' : 'error');
    this.sigOverlay = html;
    this.els.overlay.innerHTML = html;
    this.els.overlay.classList.toggle('show', html !== '');
  }

  private onOverlayClick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    if (t.closest('[data-start]')) {
      this.started = true;
      this.setSpeed(1);
      this.sfx.play('fanfare');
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
