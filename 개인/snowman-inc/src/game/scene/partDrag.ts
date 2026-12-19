/**
 * 파츠 드래그 · 클릭 스냅 배치
 * - 3D 화면 아래 파츠 선반에서 끌어다 눈사람 근처에 놓으면 제자리에 "딸깍" 붙음
 * - 선반을 한 번 누르면 집어 든 상태 → 눈사람(기준점 근처)을 클릭하면 붙음, Esc 로 취소
 * - 이미 붙은 파츠를 3D 에서 끌어 멀리 놓으면 떼어짐
 * 화면 좌표에서 가장 가까운 기준점이 SNAP_PX 안이면 스냅
 */
import * as THREE from 'three';
import type { GameState, PartId, PartSlot } from '../types';
import { PARTS, PART_ORDER, SLOT_LABEL } from '../economy';
import type { BenchView } from './benchView';
import type { BurstSystem } from './particles';

export const PART_ICON: Record<PartId, string> = {
  carrot: '🥕',
  coal: '⚫',
  button: '🔘',
  branch: '🌿',
  scarf: '🧣',
  sunglasses: '🕶️',
  santaHat: '🎅',
  broom: '🧹',
};

const SNAP_PX = 80;
const DRAG_PX = 5;

interface DragState {
  part: PartId;
  fromBench: boolean;
  armedClick: boolean;
  startX: number;
  startY: number;
  moved: boolean;
}

export type PartChangeListener = (slot: PartSlot, part: PartId | null) => void;

export class PartDragController {
  private readonly tray: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly camera: THREE.Camera;
  private readonly bench: BenchView;
  private readonly bursts: BurstSystem;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly listeners: PartChangeListener[] = [];
  private drag: DragState | null = null;
  private armed: PartId | null = null;
  private snapAt: THREE.Vector3 | null = null;
  private traySig = '';

  constructor(overlay: HTMLElement, canvas: HTMLCanvasElement, camera: THREE.Camera, bench: BenchView, bursts: BurstSystem) {
    this.canvas = canvas;
    this.camera = camera;
    this.bench = bench;
    this.bursts = bursts;

    this.tray = document.createElement('div');
    this.tray.className = 'part-tray';
    this.tray.innerHTML =
      `<span class="tray-title">🧩 파츠<small>끌어다 놓기 · 누르고 클릭</small></span>` +
      PART_ORDER.map(
        (p) =>
          `<button type="button" data-part="${p}" title="${PARTS[p].name} (${SLOT_LABEL[PARTS[p].slot]})"><span>${PART_ICON[p]}</span><small>${PARTS[p].name}</small></button>`,
      ).join('');
    overlay.appendChild(this.tray);

    this.chip = document.createElement('div');
    this.chip.className = 'drag-chip';
    document.body.appendChild(this.chip);

    this.tray.addEventListener('pointerdown', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-part]');
      if (!btn || btn.classList.contains('locked') || e.button !== 0) return;
      e.preventDefault();
      this.begin(btn.dataset.part as PartId, false, false, e);
    });
    // 캡처 단계에서 먼저 받아 OrbitControls 회전보다 앞서 처리
    canvas.addEventListener('pointerdown', (e) => this.onCanvasDown(e), { capture: true });
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.disarm();
    });
  }

  /** 드래그 중이거나 집어 든 상태면 다른 클릭(빌런 쫓기 등)을 막음 */
  get busy(): boolean {
    return this.drag !== null || this.armed !== null;
  }

  onChange(cb: PartChangeListener): void {
    this.listeners.push(cb);
  }

  syncState(state: GameState): void {
    const attached = new Set(state.bench.parts);
    const sig = `${state.bench.parts.join(',')}|${state.upgrades.premiumParts}|${this.armed ?? ''}`;
    if (sig === this.traySig) return;
    this.traySig = sig;
    this.tray.querySelectorAll<HTMLButtonElement>('button[data-part]').forEach((b) => {
      const id = b.dataset.part as PartId;
      const locked = PARTS[id].premium && !state.upgrades.premiumParts;
      b.classList.toggle('on', attached.has(id));
      b.classList.toggle('locked', locked);
      b.classList.toggle('armed', this.armed === id);
      b.title = `${PARTS[id].name} (${SLOT_LABEL[PARTS[id].slot]})${locked ? ' — 🔒 고급 파츠 해금 필요' : ''}`;
    });
  }

  // ── 시작 ─────────────────────────────────────────
  private begin(part: PartId, fromBench: boolean, armedClick: boolean, e: PointerEvent): void {
    this.drag = { part, fromBench, armedClick, startX: e.clientX, startY: e.clientY, moved: false };
    if (fromBench) this.bench.dimPart(part);
    this.bench.showMarkers(PARTS[part].slot);
  }

  private onCanvasDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (this.armed) {
      e.stopImmediatePropagation();
      this.begin(this.armed, false, true, e);
      return;
    }
    const part = this.pickBenchPart(e);
    if (!part) return;
    e.stopImmediatePropagation();
    this.begin(part, true, false, e);
  }

  private pickBenchPart(e: PointerEvent): PartId | null {
    const rect = this.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    for (const hit of this.raycaster.intersectObjects(this.bench.partObjects(), true)) {
      let o: THREE.Object3D | null = hit.object;
      while (o && typeof o.userData.part !== 'string') o = o.parent;
      if (o) return o.userData.part as PartId;
    }
    return null;
  }

  // ── 움직임 · 스냅 ─────────────────────────────────
  private onMove(e: PointerEvent): void {
    const part = this.drag?.part ?? this.armed;
    if (!part) return;
    if (this.drag && !this.drag.moved && Math.hypot(e.clientX - this.drag.startX, e.clientY - this.drag.startY) > DRAG_PX) {
      this.drag.moved = true;
    }
    this.updateSnap(part, e.clientX, e.clientY);
    const showChip = (this.drag?.moved ?? false) || this.armed !== null;
    this.placeChip(part, e.clientX, e.clientY, showChip);
  }

  private updateSnap(part: PartId, x: number, y: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    let best: THREE.Vector3 | null = null;
    let bestD = SNAP_PX;
    if (inside) {
      for (const a of this.bench.anchorWorld(PARTS[part].slot)) {
        const p = a.clone().project(this.camera);
        if (p.z > 1) continue;
        const sx = rect.left + ((p.x + 1) / 2) * rect.width;
        const sy = rect.top + ((1 - p.y) / 2) * rect.height;
        const d = Math.hypot(sx - x, sy - y);
        if (d < bestD) {
          bestD = d;
          best = a;
        }
      }
    }
    this.snapAt = best;
    this.bench.showGhost(best ? part : null);
  }

  private placeChip(part: PartId, x: number, y: number, show: boolean): void {
    const c = this.chip;
    c.style.display = show ? 'flex' : 'none';
    if (!show) return;
    c.style.left = `${x + 14}px`;
    c.style.top = `${y + 14}px`;
    const label = this.snapAt ? '딸깍!' : this.drag?.fromBench ? '멀리 놓으면 떼기' : SLOT_LABEL[PARTS[part].slot];
    c.innerHTML = `<span>${PART_ICON[part]}</span><b>${PARTS[part].name}</b><small>${label}</small>`;
    c.classList.toggle('snapped', this.snapAt !== null);
  }

  // ── 놓기 ─────────────────────────────────────────
  private onUp(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const slot = PARTS[d.part].slot;

    if (!d.moved && !d.fromBench && !d.armedClick) {
      // 선반을 짧게 누름 → 집어 들기 / 내려놓기
      this.armed = this.armed === d.part ? null : d.part;
      this.traySig = '';
      if (!this.armed) this.endVisuals();
      else this.placeChip(d.part, e.clientX, e.clientY, true);
      return;
    }

    if (this.snapAt) {
      const at = this.snapAt;
      this.emit(slot, d.part);
      this.bursts.burst(at, { count: 14, color: 0xfff3b0, speed: 1.4, up: 0.6, life: 0.5 });
      this.armed = null;
    } else if (d.fromBench && d.moved) {
      const at = this.bench.anchorWorld(slot)[0];
      this.emit(slot, null);
      if (at) this.bursts.burst(at, { count: 12, color: 0xc9d3e0, speed: 1.6, up: 0.4, life: 0.5 });
    } else if (d.armedClick) {
      // 엉뚱한 곳을 클릭하면 집어 든 상태를 풀음
      this.armed = null;
    }
    this.traySig = '';
    if (this.armed) this.updateSnap(this.armed, e.clientX, e.clientY);
    else this.endVisuals();
  }

  private disarm(): void {
    if (!this.armed && !this.drag) return;
    this.armed = null;
    this.drag = null;
    this.traySig = '';
    this.endVisuals();
  }

  private endVisuals(): void {
    this.snapAt = null;
    this.bench.showGhost(null);
    this.bench.dimPart(null);
    this.bench.showMarkers(null);
    this.chip.style.display = 'none';
  }

  private emit(slot: PartSlot, part: PartId | null): void {
    this.listeners.forEach((cb) => cb(slot, part));
  }
}
