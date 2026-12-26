// 주고받는 코드는 전부 이 파일에만 있다. (index.html 은 Firebase 를 직접 쓰지 않는다)
// week-08 의 방 만들기 · 방 들어가기 · 접속 중 표시를 가져오고, 그 위에 "별 모으기" 게임을 얹었다.
// 로그인은 익명 로그인(페이지를 열면 저절로). 같은 브라우저로 돌아오면 같은 사람(uid).
// 누가 읽고 쓸 수 있는지는 선생님이 게시한 보안 규칙(week-08/database.rules.json 에 같은 글)이 정한다. 고치지 않는다.
//
// 방 하나의 모양  apps/croiffle1/rooms/{방 코드}
//   owner                  방을 만든 사람 uid       (한 번만 쓸 수 있음, 로그인한 누구나 읽음 → 방이 있는지 확인)
//   members/{uid}/name     방에 들어온 사람의 별명   (1~10글자, 자기 것만 씀)
//   online/{uid}/{연결}    열려 있는 탭 하나마다 true (탭이 닫히면 서버가 지움 → 하나라도 있으면 "접속 중")
//   state                  두 사람이 함께 쓰는 게임 값은 여기에만 둔다
//     game                 판 전체 (자리 · 단계 · 시간 · 별 · 점수 · 이긴 사람 · 한 판 더). 언제나 transaction 으로만 바꾼다
//                          게임 중에 친구가 나가면 phase = "pause", pausedAt(멈춘 시각), waitUntil(20초 뒤), gone(나간 자리)
//                          20초 안에 돌아오면 멈춘 만큼 startAt · endAt 을 뒤로 밀고 이어서 한다.
//                          안 돌아오면 phase = "end", winner = 남은 사람, forfeit = 나간 자리
//                          endedAt = 끝난 시각(서버 시계). 색종이가 두 화면에서 같은 때에 날리게 쓴다
//     pos/p1, pos/p2       두 사람(또는 AI)의 자리 { x, y, r: 몇 번째 판, s: 이 시각까지 기절 }
//
// "화면에는 서버가 받아 준 값만 보인다"
//   - game 은 transaction(applyLocally: false) 이라서 서버가 정한 값이 돌아온 뒤에만 화면이 바뀐다.
//   - 내(또는 내가 움직이는 AI) 자리는 서버가 "받았다" 고 답한 값만 그린다. 다른 사람 자리는 서버에서 온 값이다.
//   - 시간은 서버 시계(.info/serverTimeOffset)로 잰다. 그래서 남은 시간 · 장애물이 두 화면에서 같다.

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase, ref, get, set, push, remove, runTransaction,
  onValue, onDisconnect, goOffline, goOnline,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import * as B from "./board.js?v=1";

// 공개해도 되는 이름표(비밀번호나 열쇠가 아님). 나쁜 사람을 막는 건 보안 규칙이다.
const firebaseConfig = {
  apiKey: "AIzaSyBHAxOD0IbfXH7YK6uY4gI8bxf7dS3gszE",
  authDomain: "quest08-realtime-test.firebaseapp.com",
  databaseURL: "https://quest08-realtime-test-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "quest08-realtime-test",
  storageBucket: "quest08-realtime-test.firebasestorage.app",
  messagingSenderId: "318241573036",
  appId: "1:318241573036:web:ef37549ffaf0fe5adb7709",
};

// 반 친구들과 함께 쓰는 데이터베이스라서 내 방은 모두 이 아래에 만든다. (GitHub 아이디, 소문자)
const APP_ID = "croiffle1";

export const NAME_MAX = 10;
export const CODE_RE = /^[A-Z0-9]{4}$/;
export const AI = "ai";            // AI 가 앉은 자리의 표시
export const AI_NAME = "AI 로봇";
const LOBBY = "0000";              // week-08 방 목록용 방. 여기서는 들어가지 않는다
const SEATS = ["p1", "p2"];
const MOVE_GAP_MS = 110;           // 한 칸 움직이고 다음 칸까지 최소 간격
const AI_GAP_MS = 260;             // AI 는 사람보다 조금 느리다
export const WAIT_MS = 20000;      // 친구가 나가면 기다려 주는 시간

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

let myUid = null;
let connected = false; // 지금 서버와 이어져 있는지
let room = null;       // 지금 들어가 있는 방
let offset = 0;        // 서버 시계 - 내 시계
onValue(ref(db, ".info/serverTimeOffset"), (s) => { offset = Number(s.val()) || 0; });
export const serverNow = () => Date.now() + offset;

const roomRef = (code, sub) => ref(db, `apps/${APP_ID}/rooms/${code}${sub ? "/" + sub : ""}`);

// ── 오류를 쉬운 말로 ──
export function explainError(e) {
  const code = String((e && e.code) || "");
  const msg = String((e && e.message) || e || "");
  if (code === "no-room") return "그런 방 코드가 없어요. 코드를 다시 확인해 주세요.";
  if (code === "bad-input") return msg;
  if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation")
    return "익명 로그인이 꺼져 있어요. 선생님께 Firebase 콘솔에서 익명 로그인을 켜 달라고 말해 주세요.";
  if (code === "auth/network-request-failed") return "인터넷이 끊겨서 로그인하지 못했어요. 연결을 확인하고 새로고침해 주세요.";
  if (code === "auth/too-many-requests") return "로그인 시도가 너무 많아요. 잠시 뒤 새로고침해 주세요.";
  if (code.startsWith("auth/")) return `로그인하지 못했어요. (${code})`;
  if (/permission[_ ]denied/i.test(code + " " + msg))
    return "서버가 거절했어요. (권한 없음) 방 코드와 별명(1~10글자)을 확인하고 다시 들어가 보세요.";
  if (/network|offline|disconnect/i.test(code + " " + msg)) return "인터넷이 끊겨서 보내지 못했어요. 연결되면 다시 해 보세요.";
  return `문제가 생겼어요. (${code || msg || "알 수 없는 오류"})`;
}

function badInput(message) {
  const e = new Error(message);
  e.code = "bad-input";
  return e;
}

function checkName(rawName) {
  const name = String(rawName || "").trim();
  if (name.length < 1 || name.length > NAME_MAX) throw badInput(`별명을 먼저 적어 주세요. (1~${NAME_MAX}글자)`);
  return name;
}

// ── 로그인: 페이지를 열면 저절로. 같은 브라우저면 저장된 사람을 그대로 쓴다 ──
export function start(onConnection) {
  onValue(ref(db, ".info/connected"), (s) => {
    connected = s.val() === true;
    if (onConnection) onConnection(connected);
    if (room) {
      if (connected) registerConn(room);
      else { room.connOk = false; emit(room); }
    }
  });
  return new Promise((resolve, reject) => {
    let asked = false;
    const off = onAuthStateChanged(auth, (user) => {
      if (user) {
        off();
        myUid = user.uid;
        resolve(user.uid);
      } else if (!asked) {
        asked = true;
        signInAnonymously(auth).catch((e) => { off(); reject(e); });
      }
    }, (e) => reject(e));
  });
}

// ── ① 방 만들기: 아직 없는 네 글자 코드를 골라 내가 주인이 된다 ──
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 헷갈리는 O·0·I·1 은 뺐다
function makeCode() {
  const n = new Uint32Array(4);
  crypto.getRandomValues(n);
  return Array.from(n, (x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
}

export async function createRoom(rawName) {
  checkName(rawName);
  for (let i = 0; i < 10; i++) {
    const c = makeCode();
    const owner = await get(roomRef(c, "owner"));
    if (owner.exists()) continue; // 이미 있는 코드면 다시 고른다
    await set(roomRef(c, "owner"), myUid);
    return c;
  }
  throw badInput("빈 방 코드를 찾지 못했어요. 한 번 더 눌러 주세요.");
}

// ── ② 방 코드와 별명으로 들어가기 ──
// h = { onPeople(list), onGame(view), onError(e) }
export async function joinRoom(rawCode, rawName, h) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!CODE_RE.test(code)) throw badInput("방 코드는 영어 대문자와 숫자 네 글자예요.");
  if (code === LOBBY) throw badInput("0000 은 들어갈 수 없는 방이에요.");
  const name = checkName(rawName);

  const owner = await get(roomRef(code, "owner"));
  if (!owner.exists()) { const e = new Error("no-room"); e.code = "no-room"; throw e; }
  await set(roomRef(code, `members/${myUid}`), { name }); // 서버가 받아 준 뒤에야 방 안을 읽을 수 있다

  await leaveRoom();
  const r = {
    code, name, h,
    connRef: push(roomRef(code, `online/${myUid}`)), // 이 탭만의 연결 번호
    connOk: false,
    unsubs: [],
    members: null, online: null, game: null, // null = 아직 서버에서 안 옴
    serverPos: {},                 // 서버에서 온 자리
    mine: {},                      // 내가 쓰는 자리(내 자리 · AI): seat → { acked, busy, last }
    board: null,
    seatTry: 0, picking: "", finishing: 0, pausing: 0, timer: 0,
  };
  room = r;

  // ③ 사람들: members(별명)와 online(열린 탭)
  r.unsubs.push(onValue(roomRef(code, "members"), (s) => {
    r.members = s.val() || {}; emit(r); manage(r);
  }, (e) => h.onError(e)));
  r.unsubs.push(onValue(roomRef(code, "online"), (s) => {
    r.online = s.val() || {}; emit(r); manage(r);
  }, (e) => h.onError(e)));

  // 게임 판과 두 사람 자리
  r.unsubs.push(onValue(roomRef(code, "state/game"), (s) => {
    if (room !== r) return;
    r.game = cleanGame(s.val());
    if (r.game.seed !== (r.board && r.board.seed)) r.board = r.game.seed ? B.makeBoard(r.game.seed) : null;
    emit(r); manage(r);
  }, (e) => h.onError(e)));
  r.unsubs.push(onValue(roomRef(code, "state/pos"), (s) => {
    if (room !== r) return;
    const v = s.val() || {};
    for (const seat of SEATS) {
      r.serverPos[seat] = cleanPos(v[seat]);
      // 내가 쓰는 자리는, 보낸 게 없을 때만 서버 값을 받아들인다 (보낸 게 있으면 서버 답을 기다린다)
      const m = r.mine[seat];
      if (m && !m.busy) m.acked = r.serverPos[seat];
    }
    emit(r);
  }, (e) => h.onError(e)));

  r.timer = setInterval(() => tick(r), 100);
  if (connected) registerConn(r);
  return { code, name };
}

// 이 탭을 "접속 중" 으로 올린다. 탭이 닫히거나 끊기면 서버가 이 연결 번호를 지운다.
async function registerConn(r) {
  r.connOk = false;
  try {
    await onDisconnect(r.connRef).remove();
    await set(r.connRef, true);
    if (room === r) { r.connOk = true; emit(r); manage(r); }
  } catch (e) {
    if (room === r) r.h.onError(e);
  }
}

function isOnline(r, uid) {
  if (uid === AI) return true;
  const conns = Object.keys((r.online || {})[uid] || {});
  // 내 연결은 서버가 받아 준 뒤에만 센다. 내 다른 탭의 연결은 서버에서 온 것이라 센다.
  if (uid === myUid) return conns.some((k) => k !== r.connRef.key || r.connOk);
  return conns.length > 0;
}

const nameOf = (r, uid) => uid === AI ? AI_NAME
  : (typeof r.members?.[uid]?.name === "string" ? r.members[uid].name : "(이름 없음)");

// ── 서버 값 다듬기 (이상한 값이 와도 화면이 깨지지 않게) ──
const int = (v, d = 0) => (Number.isSafeInteger(v) ? v : d);
const isUid = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const cell = (v) => v && Number.isInteger(v.x) && Number.isInteger(v.y) && v.x >= 0 && v.y >= 0 && v.x < B.W && v.y < B.H;
function cleanGame(v) {
  v = v && typeof v === "object" ? v : {};
  const seats = {};
  for (const s of SEATS) seats[s] = isUid(v.seats?.[s]) ? v.seats[s] : null;
  return {
    phase: ["play", "pause", "end"].includes(v.phase) ? v.phase : "wait",
    seats,
    round: int(v.round),
    seed: int(v.seed),
    startAt: int(v.startAt),
    endAt: int(v.endAt),
    star: cell(v.star) ? { x: v.star.x, y: v.star.y, v: v.star.v === 2 ? 2 : 1, n: int(v.star.n) } : null,
    scores: { p1: int(v.scores?.p1), p2: int(v.scores?.p2) },
    winner: ["p1", "p2", "draw"].includes(v.winner) ? v.winner : null,
    again: { p1: v.again?.p1 === true, p2: v.again?.p2 === true },
    endedAt: int(v.endedAt),
    pausedAt: int(v.pausedAt),
    waitUntil: int(v.waitUntil),
    gone: SEATS.includes(v.gone) ? v.gone : null,
    forfeit: SEATS.includes(v.forfeit) ? v.forfeit : null,
    last: v.last && SEATS.includes(v.last.seat) ? { seat: v.last.seat, v: v.last.v === 2 ? 2 : 1, n: int(v.last.n) } : null,
  };
}
const cleanPos = (v) => (cell(v) ? { x: v.x, y: v.y, r: int(v.r), s: int(v.s) } : null);

const mySeat = (r) => (r.game ? SEATS.find((s) => r.game.seats[s] === myUid) || null : null);
// 내가 움직이는 자리: 내 자리, 그리고 상대가 AI 면 AI 자리도
function controlled(r) {
  const me = mySeat(r);
  if (!me) return [];
  const other = me === "p1" ? "p2" : "p1";
  return r.game.seats[other] === AI ? [me, other] : [me];
}
function posOf(r, seat) {
  const m = r.mine[seat];
  const p = m && controlled(r).includes(seat) ? m.acked : r.serverPos[seat];
  return p && r.game && p.r === r.game.round ? p : null; // 이번 판 자리만
}

// ── 화면에 넘길 값 ──
function emit(r) {
  if (room !== r || !r.members || !r.online) return;
  const seated = new Set(Object.values(r.game?.seats || {}));
  const people = Object.keys(r.members).map((uid) => ({
    uid, name: nameOf(r, uid), online: isOnline(r, uid), isMe: uid === myUid,
    role: seated.has(uid) ? "선수" : "구경",
  }));
  people.sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name, "ko"));
  r.h.onPeople(people);
  if (!r.game) return;
  const g = r.game;
  r.h.onGame({
    phase: g.phase, round: g.round, startAt: g.startAt, endAt: g.endAt,
    star: g.star, winner: g.winner, last: g.last, board: r.board,
    seed: g.seed, endedAt: g.endedAt,
    pausedAt: g.pausedAt, waitUntil: g.waitUntil, gone: g.gone, forfeit: g.forfeit,
    me: mySeat(r),
    players: Object.fromEntries(SEATS.map((s) => [s, g.seats[s] ? {
      uid: g.seats[s], name: nameOf(r, g.seats[s]), isAI: g.seats[s] === AI, isMe: g.seats[s] === myUid,
      online: isOnline(r, g.seats[s]), score: g.scores[s], again: g.again[s] || g.seats[s] === AI, pos: posOf(r, s),
    } : null])),
  });
}
export function getView() { if (room) emit(room); }

// ── 판 transaction (서버가 정한 값만 화면에 온다) ──
function gameTx(r, fn) {
  return runTransaction(roomRef(r.code, "state/game"), (cur) => {
    const g = cleanGame(cur);
    const out = fn(g);
    return out === undefined ? undefined : out; // undefined = 그만둠
  }, { applyLocally: false }).catch((e) => { if (room === r) r.h.onError(e); });
}

function newRound(g, now) {
  const seed = 1 + Math.floor(Math.random() * 2 ** 30);
  const board = B.makeBoard(seed);
  const star = B.starCell(board, Math.random, [B.SPAWN.p1, B.SPAWN.p2]);
  g.round += 1; g.seed = seed; g.phase = "play";
  g.startAt = now + B.COUNTDOWN_MS; g.endAt = g.startAt + B.ROUND_MS;
  g.star = { ...star, v: 1, n: 1 };
  g.scores = { p1: 0, p2: 0 }; g.winner = null; g.again = { p1: false, p2: false }; g.last = null;
  clearPause(g); g.forfeit = null; g.endedAt = null;
  return g;
}

function clearPause(g) { g.pausedAt = null; g.waitUntil = null; g.gone = null; }

// 자리 정리: 판이 진행 중이 아닐 때, 나간 사람의 자리를 비우고, 빈자리(또는 AI 자리)가 있으면 내가 앉는다.
// 두 자리가 차면 곧바로 시작한다. 세 번째 사람부터는 자리가 없어서 구경한다.
function manage(r) {
  if (room !== r || !r.members || !r.online || !r.game || !r.connOk) return;
  const g = r.game;
  if (g.phase === "play" || g.phase === "pause") return;
  // 친구가 안 돌아와서 이긴 사람이 결과를 보고 있는 동안은 자리를 그대로 둔다 ("처음 화면으로" 를 누르면 풀림)
  if (g.phase === "end" && g.forfeit && isOnline(r, g.seats[g.winner])) return;
  const gone = (uid) => uid && uid !== AI && !isOnline(r, uid);
  const me = mySeat(r);
  const needClean = SEATS.some((s) => gone(g.seats[s]));
  const canSit = !me && SEATS.some((s) => !g.seats[s] || g.seats[s] === AI || gone(g.seats[s]));
  if (!needClean && !canSit) return;
  if (Date.now() - r.seatTry < 1500) return; // 너무 자주 시도하지 않는다
  r.seatTry = Date.now();
  const offline = new Set(SEATS.map((s) => g.seats[s]).filter(gone));
  gameTx(r, (cur) => {
    if (cur.phase === "play" || cur.phase === "pause") return;
    let changed = false;
    for (const s of SEATS) if (offline.has(cur.seats[s])) { cur.seats[s] = null; changed = true; }
    if (!SEATS.some((s) => cur.seats[s] === myUid)) {
      const slot = SEATS.find((s) => !cur.seats[s]) || SEATS.find((s) => cur.seats[s] === AI);
      if (slot) { cur.seats[slot] = myUid; changed = true; }
    }
    if (!changed) return;
    // 상대가 바뀌면 지난 판 결과는 지우고, 두 사람이 다 있으면 바로 시작
    cur.phase = "wait"; cur.winner = null; cur.again = { p1: false, p2: false }; cur.forfeit = null;
    if (cur.seats.p1 && cur.seats.p2) return newRound(cur, serverNow());
    return cur;
  });
}

// ── AI 와 하기: 내가 혼자 앉아 있을 때 빈자리에 AI 를 앉히고 시작 ──
export function playWithAI() {
  const r = room;
  if (!r || !mySeat(r)) return;
  gameTx(r, (cur) => {
    if (cur.phase === "play" || cur.phase === "pause") return;
    const me = SEATS.find((s) => cur.seats[s] === myUid);
    const other = me === "p1" ? "p2" : "p1";
    if (!me || cur.seats[other]) return;
    cur.seats[other] = AI;
    return newRound(cur, serverNow());
  });
}

// ── 한 판 더: 두 사람이 모두 누르면 새로 시작 (AI 는 언제나 좋다고 한다) ──
export function playAgain() {
  const r = room;
  if (!r || !mySeat(r)) return;
  gameTx(r, (cur) => {
    if (cur.phase !== "end" || cur.forfeit) return;
    const me = SEATS.find((s) => cur.seats[s] === myUid);
    if (!me) return;
    cur.again[me] = true;
    for (const s of SEATS) if (cur.seats[s] === AI) cur.again[s] = true;
    if (cur.seats.p1 && cur.seats.p2 && cur.again.p1 && cur.again.p2) return newRound(cur, serverNow());
    return cur;
  });
}

// ── 움직이기 (방향키) ──
export function move(dx, dy) {
  const r = room;
  if (!r) return;
  const seat = mySeat(r);
  if (seat) tryMove(r, seat, dx, dy, MOVE_GAP_MS);
}

function playing(r, now) {
  const g = r.game;
  return g && g.phase === "play" && r.board && now >= g.startAt && now < g.endAt;
}

function tryMove(r, seat, dx, dy, gap) {
  const now = serverNow();
  const m = r.mine[seat];
  const p = posOf(r, seat);
  if (!m || m.busy || !p || !playing(r, now) || p.s > now || Date.now() - m.last < gap) return;
  const n = B.step(r.board, p.x, p.y, dx, dy);
  if (!n) return;
  writePos(r, seat, { x: n.x, y: n.y, r: r.game.round, s: 0 });
}

// 자리를 서버에 보내고, 서버가 받아 준 뒤에만 그 자리를 그린다
function writePos(r, seat, val) {
  const m = r.mine[seat];
  m.busy = true; m.last = Date.now();
  set(roomRef(r.code, `state/pos/${seat}`), val).then(() => {
    m.acked = val;
    if (room !== r) return;
    emit(r);
    check(r, seat);
  }).catch((e) => { if (room === r) r.h.onError(e); })
    .finally(() => { m.busy = false; });
}

// 서버가 받아 준 자리에서: 장애물에 맞았나, 별을 주웠나
function check(r, seat) {
  const now = serverNow();
  const p = posOf(r, seat);
  const m = r.mine[seat];
  if (!p || !m || m.busy || !playing(r, now)) return;
  if (p.s <= now && B.hazardAt(r.board, now - r.game.startAt, p.x, p.y)) {
    writePos(r, seat, { ...p, s: now + B.STUN_MS });
    return;
  }
  const star = r.game.star;
  if (star && star.x === p.x && star.y === p.y) pickStar(r, seat, star);
}

// 별 줍기: 먼저 주운 한 사람만 (transaction). 별 번호가 같을 때만 점수 +1 (황금별은 +2) 하고 새 별을 놓는다
function pickStar(r, seat, star) {
  const key = `${r.game.round}:${star.n}:${seat}`;
  if (r.picking === key) return;
  r.picking = key;
  const others = SEATS.map((s) => posOf(r, s));
  const round = r.game.round;
  gameTx(r, (cur) => {
    if (cur.phase !== "play" || cur.round !== round || !cur.star || cur.star.n !== star.n) return;
    if (serverNow() >= cur.endAt) return;
    cur.scores[seat] += cur.star.v;
    cur.last = { seat, v: cur.star.v, n: cur.star.n };
    const board = B.makeBoard(cur.seed);
    const next = B.starCell(board, Math.random, [...others, cur.star]);
    cur.star = { ...next, v: Math.random() < 0.2 ? 2 : 1, n: cur.star.n + 1 };
    return cur;
  });
}

// 0.1초마다: 새 판이면 출발점에 서기, 장애물 · 별 확인, AI 움직이기, 시간이 다 되면 끝내기
function tick(r) {
  if (room !== r || !r.game) return;
  const g = r.game;
  const now = serverNow();
  for (const seat of SEATS) if (!controlled(r).includes(seat)) delete r.mine[seat];
  for (const seat of controlled(r)) {
    const m = (r.mine[seat] ||= { acked: r.serverPos[seat], busy: false, last: 0 });
    if (g.phase !== "play" || m.busy) continue;
    if (!m.acked || m.acked.r !== g.round) { writePos(r, seat, { ...B.SPAWN[seat], r: g.round, s: 0 }); continue; }
    check(r, seat);
    if (g.seats[seat] === AI && !m.busy && g.star) {
      const p = posOf(r, seat);
      if (p && p.s <= now && playing(r, now) && Date.now() - m.last >= AI_GAP_MS) {
        const d = B.aiStep(r.board, now - g.startAt, p, g.star);
        if (d) tryMove(r, seat, d[0], d[1], AI_GAP_MS);
      }
    }
  }
  // 1분이 지나면 누구든(구경하는 사람도) 끝내기를 시도한다. 이긴 사람은 서버에 있는 점수로 정한다
  if (g.phase === "play" && now >= g.endAt + 200 && Date.now() - r.finishing > 1500) {
    r.finishing = Date.now();
    const round = g.round;
    gameTx(r, (cur) => {
      if (cur.phase !== "play" || cur.round !== round || serverNow() < cur.endAt) return;
      cur.phase = "end"; cur.endedAt = serverNow();
      cur.winner = cur.scores.p1 === cur.scores.p2 ? "draw" : cur.scores.p1 > cur.scores.p2 ? "p1" : "p2";
      cur.again = { p1: false, p2: false };
      return cur;
    });
  }
  watchGone(r, now);
  if (g.phase !== "play" && g.phase !== "pause") manage(r);
}

// ── 친구가 나갔을 때 (방에 있는 누구든 지켜본다) ──
function watchGone(r, now) {
  const g = r.game;
  if (!r.members || !r.online || !r.connOk || Date.now() - r.pausing < 1000) return;
  const gone = (s) => g.seats[s] && g.seats[s] !== AI && !isOnline(r, g.seats[s]);
  const round = g.round;
  if (g.phase === "play" && SEATS.some(gone)) {
    // 게임 중에 나갔다 → 멈추고 20초 기다리기
    r.pausing = Date.now();
    const seat = SEATS.find(gone);
    gameTx(r, (cur) => {
      if (cur.phase !== "play" || cur.round !== round) return;
      const t = serverNow();
      cur.phase = "pause"; cur.pausedAt = t; cur.waitUntil = t + WAIT_MS; cur.gone = seat;
      return cur;
    });
  } else if (g.phase === "pause" && !SEATS.some(gone)) {
    // 돌아왔다 → 멈춘 만큼 시간을 뒤로 밀고 이어서
    r.pausing = Date.now();
    gameTx(r, (cur) => {
      if (cur.phase !== "pause" || cur.round !== round) return;
      const shift = Math.max(0, serverNow() - cur.pausedAt);
      cur.startAt += shift; cur.endAt += shift; cur.phase = "play";
      clearPause(cur);
      return cur;
    });
  } else if (g.phase === "pause" && now >= g.waitUntil + 200) {
    // 20초 안에 안 돌아왔다 → 남은 사람이 이김
    r.pausing = Date.now();
    const left = SEATS.filter((s) => !gone(s));
    gameTx(r, (cur) => {
      if (cur.phase !== "pause" || cur.round !== round || serverNow() < cur.waitUntil) return;
      cur.phase = "end"; cur.endedAt = serverNow();
      cur.forfeit = cur.gone;
      cur.winner = left.length === 1 ? left[0] : "draw";
      cur.again = { p1: false, p2: false };
      clearPause(cur);
      return cur;
    });
  }
}

// ── 처음 화면으로: 방에서 나온다 ──
export async function leave() { await leaveRoom(); }

// ── 방에서 나오기 (다른 방으로 옮길 때) ──
async function leaveRoom() {
  const r = room;
  if (!r) return;
  room = null;
  clearInterval(r.timer);
  r.unsubs.forEach((off) => off());
  try {
    await onDisconnect(r.connRef).cancel();
    await remove(r.connRef);
  } catch { /* 이미 끊겼으면 서버가 지운다 */ }
}

// ── 탭을 닫거나, 뒤로 가거나, 다른 주소로 가면 곧바로 "나감" ──
addEventListener("pagehide", () => {
  if (room) remove(room.connRef).catch(() => {});
  goOffline(db);
});
// 뒤로 가기로 페이지가 그대로 돌아오면 다시 잇는다
addEventListener("pageshow", (ev) => {
  if (ev.persisted) goOnline(db);
});
