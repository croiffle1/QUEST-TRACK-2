/** 가게 벽에 걸린 3D 온도계 — 기온에 따라 눈금이 오르내리고, 녹는 온도면 빨갛게 깜빡임 */
import * as THREE from 'three';
import { mat, mesh } from './helpers';

const MIN = -10;
const MAX = 10;
const H = 1.8;
const Y0 = 0.35; // 눈금 0% 높이 (그룹 기준)
/** 이 온도 위에서 진열 눈사람이 빨리 녹음 (economy.meltPerHour 와 같은 기준) */
export const MELT_TEMP = -3;

const frac = (t: number) => THREE.MathUtils.clamp((t - MIN) / (MAX - MIN), 0.02, 1);

export class Thermometer {
  readonly group = new THREE.Group();
  private readonly fill: THREE.Mesh;
  private readonly fillMat: THREE.MeshStandardMaterial;
  private readonly bulbMat: THREE.MeshStandardMaterial;
  private readonly labelCtx: CanvasRenderingContext2D | null;
  private readonly labelTex: THREE.CanvasTexture;
  private target = 0;
  private shown = 0;
  private labelKey = '';
  private readonly cold = new THREE.Color(0x2e86de);
  private readonly warm = new THREE.Color(0xe74c3c);

  constructor() {
    const g = this.group;
    g.add(mesh(new THREE.BoxGeometry(0.8, 3.05, 0.06), mat(0xfff7e6, { roughness: 0.7 }), 0, 1.28, 0));
    const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, roughness: 0.1, depthWrite: false });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, H + 0.1, 16), glass);
    tube.position.set(-0.12, Y0 + H / 2, 0.1);
    g.add(tube);

    this.fillMat = mat(0x2e86de, { emissive: 0x000000 });
    this.fill = mesh(new THREE.CylinderGeometry(0.055, 0.055, 1, 12), this.fillMat, -0.12, Y0, 0.1);
    g.add(this.fill);
    this.bulbMat = mat(0x2e86de, { emissive: 0x000000 });
    g.add(mesh(new THREE.SphereGeometry(0.16, 16, 12), this.bulbMat, -0.12, Y0 - 0.08, 0.1));

    // 눈금: 5도마다, 0도는 길게, 녹는 기준(-3)은 빨갛게
    for (let t = MIN; t <= MAX; t += 5) {
      const w = t === 0 ? 0.2 : 0.12;
      g.add(mesh(new THREE.BoxGeometry(w, 0.02, 0.02), mat(0x22304a), 0.04 + w / 2, Y0 + H * frac(t), 0.06));
    }
    g.add(mesh(new THREE.BoxGeometry(0.28, 0.035, 0.025), mat(0xff3b30, { emissive: 0xff3b30, emissiveIntensity: 0.6 }), 0.18, Y0 + H * frac(MELT_TEMP), 0.06));

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    this.labelCtx = canvas.getContext('2d');
    this.labelTex = new THREE.CanvasTexture(canvas);
    this.labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.36), new THREE.MeshBasicMaterial({ map: this.labelTex }));
    label.position.set(0, 2.55, 0.11);
    g.add(label);

    g.position.set(-1.9, 0.6, -2.66);
  }

  setTarget(temp: number): void {
    this.target = temp;
  }

  private drawLabel(temp: number): void {
    const status = temp > 0 ? '녹는 중!' : temp > MELT_TEMP ? '살짝 녹음' : '꽁꽁 ❄';
    const key = `${temp.toFixed(1)}|${status}`;
    if (key === this.labelKey || !this.labelCtx) return;
    this.labelKey = key;
    const ctx = this.labelCtx;
    ctx.fillStyle = temp > MELT_TEMP ? '#ffe3df' : '#e3f1ff';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = temp > MELT_TEMP ? '#c0392b' : '#1f3b70';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText(`${temp.toFixed(1)}°C`, 128, 48);
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(status, 128, 102);
    this.labelTex.needsUpdate = true;
  }

  update(dt: number, time: number): void {
    this.shown += (this.target - this.shown) * Math.min(1, dt * 2.5);
    const f = frac(this.shown);
    this.fill.scale.y = H * f;
    this.fill.position.y = Y0 + (H * f) / 2;
    const k = THREE.MathUtils.clamp((this.shown - MELT_TEMP) / 6, 0, 1);
    this.fillMat.color.copy(this.cold).lerp(this.warm, k);
    this.bulbMat.color.copy(this.fillMat.color);
    const glow = this.shown > MELT_TEMP ? 0.35 + 0.35 * Math.sin(time * 5) : 0;
    this.bulbMat.emissive.copy(this.fillMat.color).multiplyScalar(glow);
    this.drawLabel(Math.round(this.target * 10) / 10);
  }
}
