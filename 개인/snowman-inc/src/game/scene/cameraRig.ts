/** 카메라: 궤도 회전/줌/이동 + 전체 ↔ 작업대 ↔ 진열대 부드러운 포커스 전환 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export type FocusName = 'overview' | 'bench' | 'booth';

interface View {
  pos: THREE.Vector3;
  target: THREE.Vector3;
}

export const VIEWS: Record<FocusName, View> = {
  overview: { pos: new THREE.Vector3(0.6, 7, 14), target: new THREE.Vector3(0.6, 1.6, 0) },
  bench: { pos: new THREE.Vector3(-3.0, 3.6, 6.6), target: new THREE.Vector3(-4.4, 2.0, 0.4) },
  booth: { pos: new THREE.Vector3(2.7, 6.2, 8.4), target: new THREE.Vector3(2.7, 1.0, 0.0) },
};

const easeInOutCubic = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

interface Tween {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  t: number;
  dur: number;
}

export class CameraRig {
  readonly controls: OrbitControls;
  current: FocusName = 'overview';
  private readonly camera: THREE.PerspectiveCamera;
  private tween: Tween | null = null;
  private readonly listeners: Array<(f: FocusName) => void> = [];

  constructor(camera: THREE.PerspectiveCamera, dom: HTMLElement) {
    this.camera = camera;
    camera.position.copy(VIEWS.overview.pos);
    const c = new OrbitControls(camera, dom);
    c.target.copy(VIEWS.overview.target);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.maxPolarAngle = Math.PI * 0.48;
    c.minDistance = 3.5;
    c.maxDistance = 28;
    c.rotateSpeed = 0.8;
    c.zoomSpeed = 0.9;
    c.screenSpacePanning = true;
    // 사용자가 직접 돌리기 시작하면 진행 중인 포커스 이동을 멈춤
    c.addEventListener('start', () => (this.tween = null));
    this.controls = c;
  }

  onFocus(cb: (f: FocusName) => void): void {
    this.listeners.push(cb);
  }

  focus(name: FocusName, duration = 0.9): void {
    this.current = name;
    const v = VIEWS[name];
    this.tween = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: v.pos.clone(),
      toTarget: v.target.clone(),
      t: 0,
      dur: duration,
    };
    this.listeners.forEach((cb) => cb(name));
  }

  get moving(): boolean {
    return this.tween !== null;
  }

  update(dt: number): void {
    const tw = this.tween;
    if (tw) {
      tw.t += dt;
      const k = easeInOutCubic(Math.min(1, tw.t / tw.dur));
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (k >= 1) this.tween = null;
    }
    this.controls.update();
  }
}
