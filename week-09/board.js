// 별 모으기 판 규칙. 서버와 주고받지 않는 계산만 있다.
// 판 모양과 장애물은 seed(숫자 하나)와 "시작하고 몇 초 지났나" 로 정해져서, 두 화면이 같은 seed 를 받으면 똑같이 보인다.

export const W = 15, H = 11;
export const COUNTDOWN_MS = 3000;  // 시작 전 3, 2, 1
export const ROUND_MS = 60000;     // 한 판 1분
export const STUN_MS = 1500;       // 유령 · 레이저에 맞으면 1.5초 못 움직임
export const LASER_FROM = 20000;   // 20초부터 레이저
export const GHOST2_FROM = 40000;  // 40초부터 빠른 유령 하나 더
export const SPAWN = { p1: { x: 0, y: 0 }, p2: { x: W - 1, y: H - 1 } };

// 같은 seed 면 같은 수가 나오는 주사위
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const k = (x, y) => y * W + x;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// 칸: "." 바닥  "#" 벽  "~" 얼음(미끄러짐)  ">" "<" "v" "^" 화살표(그쪽으로 밀림)  "o" 순간이동 문
export function makeBoard(seed) {
  for (let tries = 0; ; tries++) {
    const r = rng(seed + tries * 7919);
    const pick = (n) => Math.floor(r() * n);
    const t = new Array(W * H).fill(".");
    const reserved = new Set();
    for (const s of Object.values(SPAWN))
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
        if (inside(s.x + dx, s.y + dy)) reserved.add(k(s.x + dx, s.y + dy));
    const freeCell = () => {
      for (let i = 0; i < 200; i++) {
        const x = pick(W), y = pick(H);
        if (t[k(x, y)] === "." && !reserved.has(k(x, y))) return { x, y };
      }
      return null;
    };
    for (let i = 0; i < 16; i++) { const c = freeCell(); if (c) t[k(c.x, c.y)] = "#"; }
    for (let i = 0; i < 2; i++) { // 얼음 2군데 (3×2)
      const x0 = 2 + pick(W - 5), y0 = 2 + pick(H - 4);
      for (let y = y0; y < y0 + 2; y++) for (let x = x0; x < x0 + 3; x++)
        if (t[k(x, y)] === "." && !reserved.has(k(x, y))) t[k(x, y)] = "~";
    }
    for (let i = 0; i < 4; i++) { const c = freeCell(); if (c) t[k(c.x, c.y)] = ">v<^"[pick(4)]; }
    const portal = {};
    const doors = [];
    for (let i = 0; i < 4; i++) { const c = freeCell(); if (c) { t[k(c.x, c.y)] = "o"; doors.push(c); } }
    if (doors.length < 4) continue;
    portal[k(doors[0].x, doors[0].y)] = doors[1]; portal[k(doors[1].x, doors[1].y)] = doors[0];
    portal[k(doors[2].x, doors[2].y)] = doors[3]; portal[k(doors[3].x, doors[3].y)] = doors[2];

    // 벽 아닌 칸이 모두 이어져 있어야 한다
    const seen = new Set([k(0, 0)]), q = [[0, 0]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (inside(nx, ny) && t[k(nx, ny)] !== "#" && !seen.has(k(nx, ny))) { seen.add(k(nx, ny)); q.push([nx, ny]); }
      }
    }
    if (seen.size !== t.filter((c) => c !== "#").length) continue;

    // 유령: 가로나 세로로 이어진 길을 왔다 갔다 한다
    const ghosts = [];
    for (const speed of [420, 260]) {
      let best = null;
      for (let n = 0; n < 30; n++) {
        const horiz = r() < 0.5;
        const line = horiz ? 1 + pick(H - 2) : 1 + pick(W - 2);
        const len = horiz ? W : H;
        let run = [];
        for (let i = 0; i <= len; i++) {
          const x = horiz ? i : line, y = horiz ? line : i;
          const ok = i < len && t[k(x, y)] !== "#" && t[k(x, y)] !== "o";
          if (ok) run.push({ x, y });
          if (!ok || i === len) {
            if (run.length >= 5 && (!best || run.length > best.length)) best = run;
            run = [];
          }
        }
        if (best && best.length >= 7) break;
      }
      if (best) ghosts.push({ path: best, speed });
    }
    if (ghosts.length < 2) continue;

    const lasers = { row: 2 + pick(H - 4), col: 2 + pick(W - 4) };
    const b = { seed, t, portal, ghosts, lasers };
    // 멈춰 설 수 있는 칸 (두 출발점에서 모두 갈 수 있는 곳) → 별은 여기에만 놓는다
    const r1 = reach(b, SPAWN.p1), r2 = reach(b, SPAWN.p2);
    b.stops = new Set([...r1].filter((c) => r2.has(c) && (t[c] === "." || t[c] === "~") && !reserved.has(c)));
    if (b.stops.size < 40) continue;
    return b;
  }
}

function reach(b, from) {
  const seen = new Set([k(from.x, from.y)]), q = [from];
  while (q.length) {
    const c = q.shift();
    for (const [dx, dy] of DIRS) {
      const n = step(b, c.x, c.y, dx, dy);
      if (n && !seen.has(k(n.x, n.y))) { seen.add(k(n.x, n.y)); q.push(n); }
    }
  }
  return seen;
}

export const tileAt = (b, x, y) => (inside(x, y) ? b.t[k(x, y)] : "#");
export const blocked = (b, x, y) => tileAt(b, x, y) === "#";

// 한 칸 움직이면 어디에 서게 되나 (얼음은 미끄러지고, 화살표는 밀고, 문은 짝 문으로). 못 가면 null
const ARROW = { ">": [1, 0], "<": [-1, 0], "v": [0, 1], "^": [0, -1] };
export function step(b, x, y, dx, dy) {
  let cx = x + dx, cy = y + dy;
  if (blocked(b, cx, cy)) return null;
  for (let guard = 0; guard < 40; guard++) {
    const tile = tileAt(b, cx, cy);
    if (tile === "o") return { ...b.portal[k(cx, cy)] };
    if (ARROW[tile]) [dx, dy] = ARROW[tile];
    else if (tile !== "~") break;
    if (blocked(b, cx + dx, cy + dy)) break;
    cx += dx; cy += dy;
  }
  return { x: cx, y: cy };
}

export function ghostCells(b, elapsed) {
  const out = [];
  b.ghosts.forEach((g, i) => {
    if (i === 1 && elapsed < GHOST2_FROM) return;
    const t = i === 1 ? elapsed - GHOST2_FROM : elapsed;
    const n = g.path.length, period = 2 * (n - 1);
    const s = Math.floor(Math.max(0, t) / g.speed) % period;
    out.push(g.path[s < n ? s : period - s]);
  });
  return out;
}

// 레이저: 5초마다 꺼짐 → 깜빡(곧 켜짐) → 켜짐. 가로 줄과 세로 줄이 엇갈려 켜진다
export function laserState(elapsed) {
  const one = (off) => {
    if (elapsed < LASER_FROM) return "none";
    const t = (elapsed - LASER_FROM + off) % 5000;
    return t < 2600 ? "off" : t < 3600 ? "warn" : "on";
  };
  return { row: one(0), col: one(2500) };
}

export function hazardAt(b, elapsed, x, y) {
  if (elapsed < 0 || elapsed >= ROUND_MS) return false;
  if (ghostCells(b, elapsed).some((g) => g.x === x && g.y === y)) return true;
  const l = laserState(elapsed);
  return (l.row === "on" && y === b.lasers.row) || (l.col === "on" && x === b.lasers.col);
}

// 별을 놓을 칸 (멈춰 설 수 있는 칸, 피할 칸 avoid 는 빼고)
export function starCell(b, rand, avoid = []) {
  const ok = (x, y) => inside(x, y) && b.stops.has(k(x, y)) && !avoid.some((a) => a && a.x === x && a.y === y);
  for (let i = 0; i < 300; i++) {
    const x = Math.floor(rand() * W), y = Math.floor(rand() * H);
    if (ok(x, y)) return { x, y };
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ok(x, y)) return { x, y };
  return { x: 7, y: 5 };
}

// AI: 별까지 가장 짧은 길의 첫 걸음. 유령 · 켜지려는 레이저 칸은 피한다
export function aiStep(b, elapsed, from, target) {
  const danger = (x, y) => {
    const l = laserState(elapsed + 400);
    if ((l.row !== "off" && l.row !== "none" && y === b.lasers.row) || (l.col !== "off" && l.col !== "none" && x === b.lasers.col)) return true;
    return [elapsed, elapsed + 450].some((t) => ghostCells(b, t).some((g) => Math.abs(g.x - x) + Math.abs(g.y - y) <= (t === elapsed ? 0 : 1)));
  };
  for (const careful of [true, false]) {
    const first = new Map([[k(from.x, from.y), null]]);
    const q = [from];
    while (q.length) {
      const c = q.shift();
      if (c.x === target.x && c.y === target.y) return first.get(k(c.x, c.y));
      for (const [dx, dy] of DIRS) {
        const n = step(b, c.x, c.y, dx, dy);
        if (!n || first.has(k(n.x, n.y))) continue;
        if (careful && danger(n.x, n.y)) continue;
        first.set(k(n.x, n.y), first.get(k(c.x, c.y)) || [dx, dy]);
        q.push(n);
      }
    }
  }
  return null;
}
