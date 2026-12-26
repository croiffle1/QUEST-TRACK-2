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

interface Line { speaker: string; text: string; advance: readonly string[]; seconds?: number }
const FADE = 0.3;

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
  private readonly queue: Line[] = [];
  private current: Line | null = null;
  /** 자막이 흐려지는 중이면 남은 시간 (0 이 되면 다음 자막을 선명하게) */
  private fadeLeft = 0;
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
    this.pause.innerHTML = '<b>눈사람 공방</b><span>화면을 클릭하면 이어서 해요</span>'
      + '<ul class="fh-keys">'
      + '<li><kbd>W A S D</kbd> 이동</li><li><kbd>마우스</kbd> 둘러보기</li>'
      + '<li><kbd>좌클릭 꾹</kbd> 눈 뭉치기</li><li><kbd>우클릭</kbd> 들기 · 내려놓기</li>'
      + '<li><kbd>좌클릭</kbd> 눈덩이 올리기 · 연탄 집기 · 붙이기</li>'
      + '<li><kbd>스페이스</kbd> 점프 · 밟아 부수기</li><li><kbd>F</kbd> 판매</li>'
      + '<li><kbd>E</kbd> 노인에게 묻기</li><li><kbd>ESC</kbd> 일시정지 (모든 것이 멈춰요)</li></ul>';
    this.help.hidden = true; // 키 설명은 일시정지 화면에만
    this.cold.hidden = true;
  }

  setPaused(p: boolean): void { this.pause.hidden = !p; }
  setObjective(t: string): void { this.objective.textContent = t; this.objective.hidden = !t; }
  setHelp(t: string): void { this.help.textContent = t; }
  setTip(t: string): void { if (this.tip.textContent !== t) this.tip.textContent = t; }
  setSize(t: string): void { if (this.size.textContent !== t) this.size.textContent = t; }

  queueLine(speaker: string, text: string, opts: { advance?: readonly string[]; seconds?: number } = {}): void {
    this.queue.push({ speaker, text, advance: opts.advance ?? [], seconds: opts.seconds });
  }

  /** 플레이어가 그 행동을 했다: 기다리던 자막은 바로 넘기고, 아직 안 나온 자막은 건너뛴다 */
  done(action: string): void {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].advance.includes(action)) this.queue.splice(i, 1);
    if (this.current && this.current.advance.includes(action) && this.lineLeft > 0) this.lineLeft = 0;
  }

  /** 자막을 넘기고, 대기열이 방금 다 끝났으면 true. 바뀔 때는 흐려졌다가 다시 선명해진다 */
  update(dt: number): boolean {
    if (this.toastLeft > 0) { this.toastLeft -= dt; if (this.toastLeft <= 0) this.toastBox.classList.remove('on'); }
    if (this.fadeLeft > 0) {
      this.fadeLeft -= dt;
      if (this.fadeLeft > 0) return false;
      const next = this.queue.shift();
      if (next) { this.show(next); return false; }
      this.showing = false; this.current = null;
      return true;
    }
    if (this.showing) {
      this.lineLeft -= dt;
      if (this.lineLeft > 0) return false;
      // 지금 자막을 흐리게 → 다 흐려지면 다음 자막
      this.sub.classList.remove('on');
      this.fadeLeft = FADE;
      return false;
    }
    const next = this.queue.shift();
    if (next) this.show(next);
    return false;
  }

  private show(line: Line): void {
    this.sub.innerHTML = '';
    const who = document.createElement('b');
    who.textContent = `${line.speaker}: `;
    this.sub.append(who, document.createTextNode(`"${line.text}"`));
    void this.sub.offsetWidth; // 흐린 상태에서 다시 선명해지게
    this.sub.classList.add('on');
    this.lineLeft = line.seconds ?? 2.4 + line.text.length * 0.07;
    this.showing = true;
    this.current = line;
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
