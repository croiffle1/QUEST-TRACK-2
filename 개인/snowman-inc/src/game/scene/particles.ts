/** 입자 효과: 날씨에 반응하는 눈 내리기 + 눈가루 터짐 · 녹은 물방울 */
import * as THREE from 'three';

export interface Weather {
  temperature: number;
  night: boolean;
}

const FIELD = { x: 30, y: 14, z: 20 };

/** 추울수록 함박눈, 영상이면 빠르고 푸르스름한 진눈깨비 */
export class Snowfall {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly speed: Float32Array;
  private readonly material: THREE.PointsMaterial;
  private readonly count: number;
  private active: number;
  private readonly snowColor = new THREE.Color(0xffffff);
  private readonly sleetColor = new THREE.Color(0x9cc9ee);

  constructor(count = 1400) {
    this.count = count;
    this.active = count;
    this.pos = new Float32Array(count * 3);
    this.speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * FIELD.x;
      this.pos[i * 3 + 1] = Math.random() * FIELD.y;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * FIELD.z;
      this.speed[i] = 0.4 + Math.random() * 0.5;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.material = new THREE.PointsMaterial({ color: 0xffffff, size: 0.09, transparent: true, opacity: 0.9, depthWrite: false });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  update(dt: number, time: number, w: Weather): void {
    const sleet = THREE.MathUtils.clamp((w.temperature - 0.5) / 2.5, 0, 1);
    const density = w.temperature <= -3 ? 1 : w.temperature <= 1 ? 0.7 : 0.45;
    this.active += (this.count * density - this.active) * Math.min(1, dt * 0.8);
    const n = Math.floor(this.active);
    this.points.geometry.setDrawRange(0, n);
    this.material.color.copy(this.snowColor).lerp(this.sleetColor, sleet);
    this.material.size = 0.09 - 0.035 * sleet;
    this.material.opacity = w.night ? 0.75 : 0.9;

    const fall = 1 + sleet * 2.2;
    const wind = Math.sin(time * 0.25) * 0.35;
    const p = this.pos;
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      p[k + 1] -= this.speed[i] * fall * dt;
      p[k] += (wind + Math.sin(time * 0.9 + i) * 0.2 * (1 - sleet)) * dt;
      if (p[k + 1] < 0) {
        p[k + 1] = FIELD.y;
        p[k] = (Math.random() - 0.5) * FIELD.x;
      }
      if (p[k] > FIELD.x / 2) p[k] -= FIELD.x;
      else if (p[k] < -FIELD.x / 2) p[k] += FIELD.x;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }
}

export interface BurstOptions {
  count?: number;
  color?: number;
  speed?: number;
  up?: number;
  life?: number;
  gravity?: number;
}

/** 짧게 튀는 입자 풀 (눈가루, 반짝이, 물방울). 고정 크기 링 버퍼 */
export class BurstSystem {
  readonly points: THREE.Points;
  private readonly max: number;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly grav: Float32Array;
  private readonly killY: Float32Array;
  private readonly drip: Uint8Array;
  private cursor = 0;
  private readonly tmp = new THREE.Color();

  constructor(max = 1200) {
    this.max = max;
    this.pos = new Float32Array(max * 3).fill(-999);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.killY = new Float32Array(max).fill(-50);
    this.drip = new Uint8Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const material = new THREE.PointsMaterial({ size: 0.1, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false });
    this.points = new THREE.Points(geo, material);
    this.points.frustumCulled = false;
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, life: number, gravity: number, killY: number, drip: boolean): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x;
    this.pos[k + 1] = y;
    this.pos[k + 2] = z;
    this.vel[k] = vx;
    this.vel[k + 1] = vy;
    this.vel[k + 2] = vz;
    this.tmp.setHex(color);
    this.col[k] = this.tmp.r;
    this.col[k + 1] = this.tmp.g;
    this.col[k + 2] = this.tmp.b;
    this.life[i] = life;
    this.grav[i] = gravity;
    this.killY[i] = killY;
    this.drip[i] = drip ? 1 : 0;
  }

  /** at 에서 사방으로 튀는 입자 */
  burst(at: THREE.Vector3, o: BurstOptions = {}): void {
    const count = o.count ?? 14;
    const speed = o.speed ?? 2;
    const up = o.up ?? 1.2;
    const color = o.color ?? 0xffffff;
    for (let n = 0; n < count; n++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * 0.9;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.spawn(
        at.x,
        at.y,
        at.z,
        Math.cos(a) * Math.cos(e) * s,
        Math.sin(e) * s + up,
        Math.sin(a) * Math.cos(e) * s,
        color,
        (o.life ?? 0.8) * (0.6 + Math.random() * 0.6),
        o.gravity ?? 6,
        -50,
        false,
      );
    }
  }

  /** 녹은 물방울 — floorY 에 닿으면 작게 튀고 사라짐 */
  dripAt(at: THREE.Vector3, floorY: number): void {
    this.spawn(at.x, at.y, at.z, 0, -0.1, 0, 0x8fd0ff, 3, 7, floorY, true);
  }

  update(dt: number): void {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3;
      this.life[i] -= dt;
      this.vel[k + 1] -= this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < this.killY[i]) {
        const wasDrip = this.drip[i] === 1;
        const x = this.pos[k];
        const y = this.killY[i];
        const z = this.pos[k + 2];
        this.life[i] = 0;
        if (wasDrip) {
          for (let s = 0; s < 2; s++)
            this.spawn(x, y + 0.01, z, (Math.random() - 0.5) * 0.8, 0.8 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8, 0xbfe6ff, 0.25, 7, -50, false);
        }
      }
      if (this.life[i] <= 0) this.pos[k + 1] = -999;
    }
    const geo = this.points.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
