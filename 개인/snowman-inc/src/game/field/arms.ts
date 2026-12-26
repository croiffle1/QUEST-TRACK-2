/** 1인칭 양팔: 두툼한 겨울 외투 소매 + 털 소맷부리 + 벙어리장갑. 카메라 자식으로 붙인다 */
import * as THREE from 'three';

export type ArmPose = 'idle' | 'roll' | 'carry' | 'attach';

interface PoseDef { pos: [number, number, number]; rot: [number, number, number] }
// 오른팔 기준 (왼팔은 x · 회전 y,z 를 뒤집음). 카메라 앞이 -z
const POSES: Record<ArmPose, { right: PoseDef; left: PoseDef }> = {
  idle: {
    right: { pos: [0.3, -0.42, -0.5], rot: [0.25, 0.15, 0.1] },
    left: { pos: [0.3, -0.42, -0.5], rot: [0.25, 0.15, 0.1] },
  },
  roll: {
    right: { pos: [0.24, -0.5, -0.62], rot: [-0.55, -0.35, 0.5] },
    left: { pos: [0.24, -0.5, -0.62], rot: [-0.55, -0.35, 0.5] },
  },
  carry: {
    right: { pos: [0.32, -0.36, -0.55], rot: [0.05, -0.25, 1.2] },
    left: { pos: [0.32, -0.36, -0.55], rot: [0.05, -0.25, 1.2] },
  },
  attach: {
    right: { pos: [0.12, -0.22, -0.72], rot: [1.3, 0.1, 0.1] },
    left: { pos: [0.34, -0.5, -0.45], rot: [0.3, 0.15, 0.1] },
  },
};

function mitten(coat: number): THREE.Group {
  const g = new THREE.Group();
  const top = (m: THREE.Material): THREE.Material => {
    // 팔은 늘 다른 물체 위에 그린다 (1인칭 무기처럼 파묻히지 않게)
    m.depthTest = false;
    return m;
  };
  const sleeveMat = top(new THREE.MeshStandardMaterial({ color: coat, roughness: 0.95 }));
  const cuffMat = top(new THREE.MeshStandardMaterial({ color: 0xf3ede2, roughness: 1 }));
  const mitMat = top(new THREE.MeshStandardMaterial({ color: 0xc8402e, roughness: 0.9 }));
  // 소매: 아래팔 방향은 -z
  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.5, 14), sleeveMat);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.position.z = 0.2;
  g.add(sleeve);
  // 소매 주름
  for (const z of [0.08, 0.28]) {
    const fold = new THREE.Mesh(new THREE.TorusGeometry(0.093, 0.018, 8, 18), sleeveMat);
    fold.position.z = z;
    g.add(fold);
  }
  const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.035, 10, 20), cuffMat);
  cuff.position.z = -0.05;
  g.add(cuff);
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), mitMat);
  hand.scale.set(1, 0.72, 1.35);
  hand.position.z = -0.14;
  g.add(hand);
  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), mitMat);
  thumb.scale.set(1, 1, 1.6);
  thumb.position.set(-0.07, 0.02, -0.12);
  thumb.name = 'thumb';
  g.add(thumb);
  g.traverse((o) => { o.renderOrder = 999; o.frustumCulled = false; });
  return g;
}

export class Arms {
  readonly group = new THREE.Group();
  private readonly right: THREE.Group;
  private readonly left: THREE.Group;
  pose: ArmPose = 'idle';
  private t = 0;
  /** 붙이기 동작은 잠깐만 */
  private attachTimer = 0;

  constructor(coat = 0x37506e) {
    this.right = mitten(coat);
    this.left = mitten(coat);
    // 왼팔은 엄지 방향을 뒤집음
    const lt = this.left.getObjectByName('thumb');
    if (lt) lt.position.x *= -1;
    this.group.add(this.right, this.left);
    this.apply(POSES.idle, 1, 0, 0);
  }

  /** 한 손 내밀어 붙이는 동작을 잠깐 보여 줌 */
  punchAttach(): void { this.attachTimer = 0.35; }

  /** lower: 0~1, 시점 고정 중 들고 있던 것과 함께 팔을 화면 아래로 내림 */
  update(dt: number, base: ArmPose, moving: number, shiver: number, lower = 0): void {
    this.t += dt;
    if (this.attachTimer > 0) this.attachTimer -= dt;
    this.pose = this.attachTimer > 0 ? 'attach' : base;
    const k = 1 - Math.exp(-dt * 12);
    const bob = Math.sin(this.t * 9) * 0.018 * moving + Math.sin(this.t * 1.6) * 0.006;
    const shake = shiver > 0 ? Math.sin(this.t * 60) * 0.004 * shiver : 0;
    this.apply(POSES[this.pose], k, bob, shake, lower * 0.75);
  }

  private apply(p: { right: PoseDef; left: PoseDef }, k: number, bob: number, shake: number, drop = 0): void {
    const set = (arm: THREE.Group, d: PoseDef, side: 1 | -1, phase: number) => {
      const tx = d.pos[0] * side + shake, ty = d.pos[1] + bob * phase - drop, tz = d.pos[2];
      arm.position.x += (tx - arm.position.x) * k;
      arm.position.y += (ty - arm.position.y) * k;
      arm.position.z += (tz - arm.position.z) * k;
      arm.rotation.x += (d.rot[0] - arm.rotation.x) * k;
      arm.rotation.y += (d.rot[1] * side - arm.rotation.y) * k;
      arm.rotation.z += (d.rot[2] * side - arm.rotation.z) * k;
    };
    set(this.right, p.right, 1, 1);
    set(this.left, p.left, -1, -1);
  }
}
