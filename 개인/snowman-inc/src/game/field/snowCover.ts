/** 눈밭 덮개: 칸마다 눈 두께(0~1). 굴리면 깎여 어두운 바닥이 보이고, 시간이 지나면 다시 쌓인다 */
import * as THREE from 'three';
import { TUNE } from './logic';

const N = 256;
const SNOW = [244, 247, 252];
const GROUND = [74, 60, 50];

export class SnowCover {
  readonly mesh: THREE.Mesh;
  private readonly depth = new Float32Array(N * N).fill(1);
  private readonly data = new Uint8Array(N * N * 4);
  private readonly tex: THREE.DataTexture;
  private regenTimer = 0;
  private dirty = true;
  /** 눈이 없는 곳 (공방 바닥 등) */
  private readonly holes: ((x: number, z: number) => boolean)[] = [];

  constructor(readonly minX: number, readonly minZ: number, readonly size: number) {
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    const geo = new THREE.PlaneGeometry(size, size);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.95 }));
    this.mesh.position.set(minX + size / 2, 0, minZ + size / 2);
    this.mesh.receiveShadow = true;
    this.paint();
  }

  addHole(fn: (x: number, z: number) => boolean): void {
    this.holes.push(fn);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const { x, z } = this.world(i, j);
      if (fn(x, z)) this.depth[j * N + i] = 0;
    }
    this.dirty = true;
  }

  private world(i: number, j: number): { x: number; z: number } {
    const c = this.size / N;
    return { x: this.minX + (i + 0.5) * c, z: this.minZ + (j + 0.5) * c };
  }
  private isHole(x: number, z: number): boolean {
    return this.holes.some((f) => f(x, z));
  }

  /** 그 자리 눈 두께 (0~1) */
  depthAt(x: number, z: number): number {
    const i = Math.floor(((x - this.minX) / this.size) * N);
    const j = Math.floor(((z - this.minZ) / this.size) * N);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    return this.depth[j * N + i];
  }

  /** 원 안의 눈을 깎고, 깎은 양(가득 쌓인 눈 기준 m²)을 돌려줌 */
  carve(x: number, z: number, radius: number, amount = 1): number {
    const c = this.size / N;
    const r = Math.max(radius, c * 0.7);
    const i0 = Math.max(0, Math.floor((x - r - this.minX) / c));
    const i1 = Math.min(N - 1, Math.ceil((x + r - this.minX) / c));
    const j0 = Math.max(0, Math.floor((z - r - this.minZ) / c));
    const j1 = Math.min(N - 1, Math.ceil((z + r - this.minZ) / c));
    let got = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const w = this.world(i, j);
      if ((w.x - x) ** 2 + (w.z - z) ** 2 > r * r) continue;
      const k = j * N + i;
      const take = Math.min(this.depth[k], amount);
      if (take <= 0) continue;
      this.depth[k] -= take;
      got += take;
    }
    if (got > 0) this.dirty = true;
    return got * c * c;
  }

  update(dt: number): void {
    this.regenTimer += dt;
    if (this.regenTimer >= 0.5) {
      const add = TUNE.regenPerSec * this.regenTimer;
      this.regenTimer = 0;
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i;
        if (this.depth[k] >= 1) continue;
        const { x, z } = this.world(i, j);
        if (this.isHole(x, z)) continue;
        this.depth[k] = Math.min(1, this.depth[k] + add);
        this.dirty = true;
      }
    }
    if (this.dirty) this.paint();
  }

  private paint(): void {
    this.dirty = false;
    // 텍스처 v 는 -z 쪽이 위라서 줄 순서를 뒤집어 쓴다
    for (let k = 0; k < N * N; k++) {
      // 얇아질수록 바닥색이 비치되, 조금만 쌓여도 하얗게 보이도록 곡선
      const t = Math.min(1, this.depth[k] * 1.6);
      const o = ((N - 1 - Math.floor(k / N)) * N + (k % N)) * 4;
      for (let ch = 0; ch < 3; ch++) this.data[o + ch] = GROUND[ch] + (SNOW[ch] - GROUND[ch]) * t;
      this.data[o + 3] = 255;
    }
    this.tex.needsUpdate = true;
  }
}
