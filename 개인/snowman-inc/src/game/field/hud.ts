/** 필드 모드 화면 글자: 하단 자막, 목표 안내, 돈 · 단계, 추위 바 + 파란 비네트, 모으기 게이지, 연탄 눈 점선 자리 */
import './field.css';

export interface HudStatus { money: number; tier: string; next: string; show: boolean }

function div(cls: string, parent: HTMLElement, text = ''): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = text;
  parent.appendChild(d);
  return d;
}

export class FieldHud {
  private readonly root: HTMLDivElement;
  private readonly vignette: HTMLDivElement;
  private readonly objective: HTMLDivElement;
  private readonly status: HTMLDivElement;
  private readonly cold: HTMLDivElement;
  private readonly coldFill: HTMLDivElement;
  private readonly coldText: HTMLDivElement;
  private readonly sub: HTMLDivElement;
  private readonly ring: HTMLDivElement;
  private readonly size: HTMLDivElement;
  private readonly tip: HTMLDivElement;
  private readonly help: HTMLDivElement;
  private readonly toastBox: HTMLDivElement;
  private readonly marks: HTMLDivElement;
  private readonly pause: HTMLDivElement;
  private readonly queue: { speaker: string; text: string }[] = [];
  private lineLeft = 0;
  private showing = false;
  private toastLeft = 0;
  private lastKey = '';

  constructor(host: HTMLElement) {
    this.root = div('fh', host);
    this.vignette = div('fh-vignette', this.root);
    this.marks = div('fh-marks', this.root);
    div('fh-cross', this.root);
    this.ring = div('fh-ring', this.root);
    this.objective = div('fh-objective', this.root);
    this.status = div('fh-status', this.root);
    this.cold = div('fh-cold', this.root);
    const bar = div('fh-cold-bar', this.cold);
    this.coldFill = div('fh-cold-fill', bar);
    this.coldText = div('fh-cold-text', this.cold);
    this.size = div('fh-size', this.root);
    this.tip = div('fh-tip', this.root);
    this.sub = div('fh-sub', this.root);
    this.help = div('fh-help', this.root);
    this.toastBox = div('fh-toast', this.root);
    this.pause = div('fh-pause', this.root);
    this.pause.innerHTML = '<b>눈사람 공방</b><span>화면을 클릭하면 시작해요</span><small>WASD 이동 · 마우스로 둘러보기 · ESC 일시정지</small>';
    this.cold.hidden = true;
  }

  setPaused(p: boolean): void { this.pause.hidden = !p; }
  setObjective(t: string): void { this.objective.textContent = t; this.objective.hidden = !t; }
  setHelp(t: string): void { this.help.textContent = t; }
  setTip(t: string): void { if (this.tip.textContent !== t) this.tip.textContent = t; }
  setSize(t: string): void { if (this.size.textContent !== t) this.size.textContent = t; }

  queueLine(speaker: string, text: string): void { this.queue.push({ speaker, text }); }

  /** 자막을 넘기고, 대기열이 방금 다 끝났으면 true */
  update(dt: number): boolean {
    if (this.toastLeft > 0) { this.toastLeft -= dt; if (this.toastLeft <= 0) this.toastBox.classList.remove('on'); }
    if (this.showing) {
      this.lineLeft -= dt;
      if (this.lineLeft > 0) return false;
    }
    const next = this.queue.shift();
    if (next) {
      this.sub.innerHTML = '';
      const who = document.createElement('b');
      who.textContent = `${next.speaker}: `;
      this.sub.append(who, document.createTextNode(`"${next.text}"`));
      this.sub.classList.add('on');
      this.lineLeft = 2.4 + next.text.length * 0.07;
      this.showing = true;
      return false;
    }
    if (this.showing) {
      this.showing = false;
      this.sub.classList.remove('on');
      return true;
    }
    return false;
  }

  toast(t: string): void {
    this.toastBox.textContent = t;
    this.toastBox.classList.add('on');
    this.toastLeft = 3;
  }

  setStatus(s: HudStatus): void {
    const key = `${s.money}|${s.tier}|${s.next}|${s.show}`;
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.status.hidden = !s.show;
    this.status.innerHTML = '';
    div('fh-money', this.status, `${s.money.toLocaleString('ko-KR')}원`);
    div('fh-tier', this.status, s.tier);
    if (s.next) div('fh-next', this.status, s.next);
  }

  setCold(unlocked: boolean, value: number, frost: boolean, vignette: number): void {
    if (unlocked && this.cold.hidden) {
      // 처음 나타날 때 노랗게 반짝여서 눈에 띄게
      this.cold.classList.remove('flash');
      void this.cold.offsetWidth;
      this.cold.classList.add('flash');
      setTimeout(() => this.cold.classList.remove('flash'), 2200);
    }
    this.cold.hidden = !unlocked;
    this.vignette.style.opacity = String(vignette);
    this.vignette.classList.toggle('frost', frost);
    if (!unlocked) return;
    this.coldFill.style.width = `${value.toFixed(1)}%`;
    this.cold.classList.toggle('frost', frost);
    this.coldText.textContent = frost ? `동상! ${Math.round(value)}%` : `추위 ${Math.round(value)}%`;
  }

  setGather(p: number): void {
    this.ring.hidden = p <= 0;
    this.ring.style.setProperty('--p', String(Math.min(1, p) * 360));
  }

  setEyeMarks(points: { x: number; y: number }[]): void {
    while (this.marks.children.length < points.length) div('fh-mark', this.marks);
    Array.from(this.marks.children).forEach((c, i) => {
      const el = c as HTMLElement;
      const p = points[i];
      el.hidden = !p;
      if (p) el.style.transform = `translate(${p.x}px, ${p.y}px)`;
    });
  }
}
