// 주고받는 코드는 전부 이 파일에만 있다. (index.html 은 Firebase 를 직접 쓰지 않는다)
// 로그인은 익명 로그인(페이지를 열면 저절로). 같은 브라우저로 돌아오면 같은 사람(uid)으로 알아본다.
// 주고받는 값은 Realtime Database 의 apps/croiffle1/rooms/{방 코드} 아래에 둔다.
// 누가 읽고 쓸 수 있는지는 선생님이 게시한 보안 규칙(week-08/database.rules.json 에 같은 글)이 정한다. 고치지 않는다.
//
// 방 하나의 모양
//   owner                  방을 만든 사람 uid          (한 번만 쓸 수 있음, 로그인한 누구나 읽음 → 방이 있는지 확인)
//   members/{uid}/name     방에 들어온 사람의 별명      (1~10글자, 자기 것만 씀)
//   online/{uid}/{연결}    지금 열려 있는 탭 하나마다 true (탭이 닫히면 서버가 지움 → 하나라도 있으면 "들어와 있음")
//   messages/{자동 번호}   uid · name · text(1~200글자) · at(서버 시각)   ← 답도 여기에 쓴다
//   state                  그림 맞히기 게임 (방 사람 누구나 쓸 수 있음)
//     round                지금 문제 { id, drawer, drawerName, hash, len, solved?, ended?, chosung?, hintReq? }
//                          hash = SHA-256("문제번호:정답") 이라서 정답 글자는 데이터베이스에 없다.
//                          solved  = { uid, name, answer }  맞힌 사람 (먼저 맞힌 한 사람만, transaction 으로 정함)
//                          ended   = { answer }             낸 사람이 정답을 공개하고 끝냄
//                          chosung = "ㄱㅇㅇ"               초성 힌트. 정답을 아는 낸 사람 화면만 적을 수 있다
//                                                           ([초성 공개] 를 누르거나, 힌트 요청이 절반 이상이 되면 저절로)
//                          hintReq/{uid} = true             힌트를 요청한 사람
//     drawing/{문제번호}/{획 번호}   그림 한 획 { c: 색, w: 굵기, p: "x,y x,y …" (0~1000 칸) }
//     scores/{uid}         점수 (맞히면 1 오름)
//     typing/{uid} = true  대화창에 쓰는 중 (멈추면 3초 뒤, 보내거나 탭을 닫으면 지움)
//     info = { pub, lobbyId }  공개 방인지, 로비 방 목록에서 이 방의 번호
// 방 안의 값(members · online · messages · state)은 그 방 사람만 읽을 수 있다.
//
// 방 목록 (로비)
//   보안 규칙상 rooms 전체를 훑어 읽을 수 없어서, 코드 "0000" 인 로비 방을 하나 두고 페이지를 열면 모두 그 방에 들어간다.
//   로비 방의 state/rooms/{번호} 에 방 목록을 적는다.
//     { pub, code(공개 방만), host(만든 사람 별명), at(서버 시각), here/{uid}/{연결} = true(지금 그 방에 있는 탭) }
//   공개 방의 번호는 방 코드, 비공개 방은 코드와 상관없는 자동 번호라서 목록에서 코드가 보이지 않는다.
//
// "화면에는 서버가 받아 준 값만 보인다"
//   Firebase 는 내가 쓴 값을 서버 답보다 먼저 화면 쪽에 알려 준다. 그래서
//   - 내가 보낸 말, 내 연결, 내가 그린 획은 서버가 "받았다" 고 답한 뒤에만 화면에 넘긴다.
//   - 문제 내기 · 맞히기 · 점수 · 그림 지우기 · 초성 공개 · 힌트 요청은 transaction(applyLocally: false)으로 써서 서버가 정한 값만 온다.
//   다른 사람 값은 서버에서 온 것이라 바로 넘긴다.

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase, ref, get, set, push, remove, query, limitToLast, runTransaction,
  onValue, onChildAdded, onChildChanged, onDisconnect, serverTimestamp, goOffline, goOnline,
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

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
const MESSAGE_LIMIT = 100;   // 처음 들어갈 때 불러오는 최근 말 개수
const STROKE_SEND_MS = 50;   // 그리는 중에 획을 보내는 간격
const STROKE_MAX_POINTS = 400; // 한 획이 너무 길면 다음 획으로 이어 그린다

export const NAME_MAX = 10;
export const TEXT_MAX = 200;
export const ANSWER_MAX = 20;
export const CODE_RE = /^[A-Z0-9]{4}$/;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

let myUid = null;
let connected = false; // 지금 서버와 이어져 있는지
let room = null;       // 지금 들어가 있는 방
const LOBBY = "0000";  // 로비 방 코드 (방 만들기에서는 0 을 쓰지 않아서 겹치지 않는다)
const lobby = { h: null, entries: {} };
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const roomPath = (code) => `apps/${APP_ID}/rooms/${code}`;
const roomRef = (code, sub) => ref(db, sub ? `${roomPath(code)}/${sub}` : roomPath(code));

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

// ── 로그인: 페이지를 열면 저절로. 같은 브라우저면 저장된 사람을 그대로 쓴다 ──
export function start(onConnection) {
  onValue(ref(db, ".info/connected"), (s) => {
    connected = s.val() === true;
    if (onConnection) onConnection(connected);
    if (room) {
      if (connected) registerConn(room);
      else { room.connOk = false; emitPeople(room); }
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

// 공개 방은 목록에서 눌러 바로 들어가고, 비공개 방은 목록에 코드가 안 보여서 코드를 쳐야 들어간다.
export async function createRoom(pub, rawName) {
  const name = String(rawName || "").trim();
  if (name.length < 1 || name.length > NAME_MAX) throw badInput(`별명을 먼저 적어 주세요. (1~${NAME_MAX}글자)`);
  let code = null;
  for (let i = 0; i < 10 && !code; i++) {
    const c = makeCode();
    const owner = await get(roomRef(c, "owner"));
    if (owner.exists()) continue; // 이미 있는 코드면 다시 고른다
    await set(roomRef(c, "owner"), myUid);
    code = c;
  }
  if (!code) throw badInput("빈 방 코드를 찾지 못했어요. 한 번 더 눌러 주세요.");
  await set(roomRef(code, `members/${myUid}`), { name });
  const lobbyId = pub ? code : push(roomRef(LOBBY, "state/rooms")).key;
  await runTransaction(roomRef(LOBBY, `state/rooms/${lobbyId}`), (cur) => {
    if (cur) return; // 이미 있으면 그대로
    const entry = { pub: !!pub, host: name, at: serverTimestamp() };
    if (pub) entry.code = code;
    return entry;
  }, { applyLocally: false });
  await set(roomRef(code, "state/info"), { pub: !!pub, lobbyId });
  return code;
}

// ── 로비: 페이지를 열면 저절로 들어가서 방 목록을 받는다 ──
// h = { onRooms(list), onError(e) }
export async function joinLobby(h) {
  lobby.h = h;
  const owner = await get(roomRef(LOBBY, "owner"));
  if (!owner.exists()) {
    try { await set(roomRef(LOBBY, "owner"), myUid); } // 아무도 안 만들었으면 내가 만든다
    catch (e) { if (!(await get(roomRef(LOBBY, "owner"))).exists()) throw e; } // 동시에 누가 만들었으면 괜찮다
  }
  await set(roomRef(LOBBY, `members/${myUid}`), { name: "로비" });
  onValue(roomRef(LOBBY, "state/rooms"), (s) => {
    lobby.entries = s.val() || {};
    emitLobby();
  }, (e) => h.onError(e));
}

const LIST_MAX = 30;
function emitLobby() {
  if (!lobby.h) return;
  const list = [];
  for (const [id, v] of Object.entries(lobby.entries)) {
    if (!ID_RE.test(id) || !v || typeof v !== "object") continue;
    const pub = v.pub === true && typeof v.code === "string" && CODE_RE.test(v.code);
    const here = v.here && typeof v.here === "object" ? v.here : {};
    let count = 0;
    for (const [uid, conns] of Object.entries(here)) {
      let keys = Object.keys(conns || {});
      // 내 연결은 서버가 받아 준 뒤에만 센다
      if (uid === myUid && room && room.lobbyId === id && room.hereRef) keys = keys.filter((k) => k !== room.hereRef.key || room.hereOk);
      if (keys.length) count++;
    }
    list.push({
      id, pub,
      code: pub ? v.code : "",
      host: str(v.host, NAME_MAX) || "(이름 없음)",
      at: Number.isFinite(v.at) ? v.at : 0,
      count,
      mine: !!room && room.lobbyId === id,
    });
  }
  list.sort((a, b) => (b.count - a.count) || (b.at - a.at));
  lobby.h.onRooms(list.slice(0, LIST_MAX));
}

// ── ② 방 코드와 별명으로 들어가기 ──
// h = { onPeople(list), onMessage(msg), onGame(view), onError(e) }
export async function joinRoom(rawCode, rawName, h) {
  const code = String(rawCode || "").trim().toUpperCase();
  const name = String(rawName || "").trim();
  if (!CODE_RE.test(code)) throw badInput("방 코드는 영어 대문자와 숫자 네 글자예요.");
  if (code === LOBBY) throw badInput("0000 은 방 목록용이라 들어갈 수 없어요.");
  if (name.length < 1 || name.length > NAME_MAX) throw badInput(`별명은 1~${NAME_MAX}글자로 적어 주세요.`);

  const owner = await get(roomRef(code, "owner"));
  if (!owner.exists()) { const e = new Error("no-room"); e.code = "no-room"; throw e; }
  await set(roomRef(code, `members/${myUid}`), { name }); // 서버가 받아 준 뒤에야 방 안을 읽을 수 있다

  await leaveRoom();
  const r = {
    code, name, h,
    connRef: push(roomRef(code, `online/${myUid}`)), // 이 탭만의 연결 번호
    connOk: false,
    unsubs: [],
    members: {}, online: {}, state: {},
    pending: new Set(), latest: new Map(),     // 서버 답을 기다리는 내 말
    myStrokes: new Set(), confirmed: new Map(), // 내가 그린 획 → 서버가 받아 준 마지막 모양
    scoresKey: "", typingKey: "",
    typingRef: roomRef(code, `state/typing/${myUid}`), typingOn: false,
    revealing: null, // 저절로 초성 공개를 이미 시도한 문제 번호
    lobbyId: null, hereRef: null, hereOk: false, // 로비 목록의 "지금 n명" 에 이 탭을 올린다
  };
  room = r;
  emitLobby();

  // ③ 사람들: members(별명)와 online(열린 탭)을 합쳐서 알려 준다
  r.unsubs.push(onValue(roomRef(code, "members"), (s) => {
    r.members = s.val() || {}; emitPeople(r); emitGame(r);
  }, (e) => h.onError(e)));
  r.unsubs.push(onValue(roomRef(code, "online"), (s) => {
    r.online = s.val() || {}; emitPeople(r); emitGame(r); emitTyping(r, true);
  }, (e) => h.onError(e)));

  // ④ 대화: 최근 말부터, 새 말이 오면 곧바로
  const q = query(roomRef(code, "messages"), limitToLast(MESSAGE_LIMIT));
  const onMsg = (s) => {
    if (room !== r) return;
    const v = s.val();
    if (r.pending.has(s.key)) { r.latest.set(s.key, v); return; } // 서버 답을 기다리는 내 말은 아직 안 보여 준다
    emitMessage(r, s.key, v);
  };
  r.unsubs.push(onChildAdded(q, onMsg, (e) => h.onError(e)));
  r.unsubs.push(onChildChanged(q, onMsg, (e) => h.onError(e)));

  // 게임: 지금 문제 · 그림 · 점수
  r.unsubs.push(onValue(roomRef(code, "state"), (s) => {
    if (room !== r) return;
    r.state = s.val() || {};
    const scoresKey = JSON.stringify(r.state.scores || {});
    if (scoresKey !== r.scoresKey) { r.scoresKey = scoresKey; emitPeople(r); }
    emitGame(r);
    emitTyping(r, false);
    const info = r.state.info;
    if (info && ID_RE.test(info.lobbyId) && r.lobbyId !== info.lobbyId) {
      r.lobbyId = info.lobbyId;
      r.hereRef = push(roomRef(LOBBY, `state/rooms/${r.lobbyId}/here/${myUid}`));
      emitLobby();
      if (connected) registerHere(r);
    }
  }, (e) => h.onError(e)));

  if (connected) registerConn(r);
  return { code, name };
}

// 이 탭을 "들어와 있음" 으로 올린다. 탭이 닫히거나 끊기면 서버가 이 연결 번호를 지운다.
async function registerConn(r) {
  r.connOk = false;
  try {
    await onDisconnect(r.connRef).remove();
    await onDisconnect(r.typingRef).remove(); // 탭이 닫히면 "쓰는 중" 도 지운다
    await set(r.connRef, true);
    if (room === r) { r.connOk = true; emitPeople(r); emitGame(r); }
    if (r.hereRef) registerHere(r);
  } catch (e) {
    if (room === r) r.h.onError(e);
  }
}

async function registerHere(r) {
  r.hereOk = false;
  try {
    await onDisconnect(r.hereRef).remove();
    await set(r.hereRef, true);
    if (room === r) { r.hereOk = true; emitLobby(); }
  } catch (e) {
    if (room === r) r.h.onError(e);
  }
}

function isOnline(r, uid) {
  const conns = Object.keys(r.online[uid] || {});
  // 내 연결은 서버가 받아 준 뒤에만 센다. 내 다른 탭의 연결은 서버에서 온 것이라 센다.
  if (uid === myUid) return conns.some((k) => k !== r.connRef.key || r.connOk);
  return conns.length > 0;
}

function emitPeople(r) {
  if (room !== r) return;
  const scores = r.state.scores || {};
  const list = Object.entries(r.members).map(([uid, m]) => ({
    uid,
    name: typeof m?.name === "string" ? m.name : "(이름 없음)",
    online: isOnline(r, uid),
    isMe: uid === myUid,
    score: Number.isFinite(scores[uid]) ? scores[uid] : 0,
  }));
  list.sort((a, b) => (b.online - a.online) || (b.score - a.score) || a.name.localeCompare(b.name, "ko"));
  r.h.onPeople(list);
}

function emitMessage(r, id, v) {
  if (!v || typeof v.text !== "string") return;
  r.h.onMessage({
    id,
    uid: String(v.uid || ""),
    name: typeof v.name === "string" ? v.name : "(이름 없음)",
    text: v.text,
    at: typeof v.at === "number" ? v.at : null,
    mine: v.uid === myUid,
  });
}

// ── 게임 화면에 넘길 값 ──
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function cleanRound(v) {
  if (!v || typeof v !== "object" || typeof v.id !== "string" || typeof v.drawer !== "string") return null;
  return {
    id: v.id,
    drawer: v.drawer,
    drawerName: str(v.drawerName, NAME_MAX) || "(이름 없음)",
    hash: str(v.hash, 64),
    len: Number.isFinite(v.len) ? v.len : 0,
    solved: v.solved && typeof v.solved.uid === "string"
      ? { uid: v.solved.uid, name: str(v.solved.name, NAME_MAX) || "(이름 없음)", answer: str(v.solved.answer, ANSWER_MAX + 20) }
      : null,
    ended: v.ended ? { answer: str(v.ended.answer, ANSWER_MAX + 20) } : null,
    chosung: str(v.chosung, ANSWER_MAX + 20),
    hintReq: v.hintReq && typeof v.hintReq === "object" ? Object.keys(v.hintReq) : [],
  };
}

// 초성: 한글 글자는 첫소리만, 빈칸은 그대로, 그 밖의 글자(영어 · 숫자)는 * 로 가린다
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
export function toChosung(text) {
  return Array.from(String(text || "").normalize("NFC").trim().replace(/\s+/g, " "), (ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 0xac00 && c <= 0xd7a3) return CHO[Math.floor((c - 0xac00) / 588)];
    if (ch === " " || (c >= 0x3131 && c <= 0x314e)) return ch;
    return "*";
  }).join("");
}

// 힌트 요청: 지금 들어와 있는, 문제를 맞히는 사람(낸 사람 빼고) 중 절반 이상이면 초성 공개
function hintInfo(r, round) {
  const guessers = Object.keys(r.members).filter((uid) => uid !== round.drawer && isOnline(r, uid));
  const count = round.hintReq.filter((uid) => guessers.includes(uid)).length;
  const total = guessers.length;
  return { count, total, need: Math.max(1, Math.ceil(total / 2)), requested: round.hintReq.includes(myUid) };
}

function cleanStroke(v) {
  if (!v || typeof v.p !== "string" || !COLOR_RE.test(v.c) || !Number.isFinite(v.w)) return null;
  const pts = [];
  for (const part of v.p.split(" ")) {
    const [x, y] = part.split(",").map(Number);
    if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
  }
  return pts.length ? { c: v.c, w: Math.min(Math.max(v.w, 1), 80), pts } : null;
}

function emitGame(r) {
  if (room !== r) return;
  const round = cleanRound(r.state.round);
  const strokes = [];
  if (round) {
    const raw = (r.state.drawing && r.state.drawing[round.id]) || {};
    for (const key of Object.keys(raw).sort()) {
      // 내가 그린 획은 서버가 받아 준 모양으로만 그린다
      const v = r.myStrokes.has(key) ? r.confirmed.get(key) : raw[key];
      const s = cleanStroke(v);
      if (s) strokes.push(s);
    }
  }
  const active = !!round && !round.solved && !round.ended;
  const iAmDrawer = !!round && round.drawer === myUid;
  const drawerOnline = !!round && isOnline(r, round.drawer);
  const myAnswer = round && iAmDrawer ? loadAnswer(round.id) : "";
  const hint = round ? hintInfo(r, round) : { count: 0, total: 0, need: 1, requested: false };
  // 낸 사람 화면: 힌트 요청이 절반 이상이 되면 저절로 초성을 공개한다 (정답을 아는 건 낸 사람뿐이라서)
  if (active && iAmDrawer && myAnswer && !round.chosung && hint.total > 0 && hint.count >= hint.need && r.revealing !== round.id) {
    r.revealing = round.id;
    revealChosung().catch((e) => { if (room === r) r.h.onError(e); });
  }
  r.h.onGame({
    round,
    strokes,
    active,
    iAmDrawer,
    canDraw: active && iAmDrawer,
    drawerOnline,
    // 새 문제는 지금 문제가 없거나 끝났을 때, 또는 그리던 사람이 나갔을 때 낼 수 있다
    canStart: !active || (!iAmDrawer && !drawerOnline),
    myAnswer,
    hint,
    pub: r.state.info ? r.state.info.pub === true : null, // 공개 방인지 (예전에 만든 방은 null)
  });
}

// 대화창에 쓰는 중인 다른 사람 별명들
function emitTyping(r, force) {
  if (room !== r || !r.h.onTyping) return;
  const typing = (r.state && r.state.typing) || {};
  const names = Object.keys(typing)
    .filter((uid) => uid !== myUid && typing[uid] === true && r.members[uid] && isOnline(r, uid))
    .map((uid) => str(r.members[uid].name, NAME_MAX) || "(이름 없음)");
  const key = names.join("\n");
  if (!force && key === r.typingKey) return;
  r.typingKey = key;
  r.h.onTyping(names);
}

// ── 쓰는 중 알리기: 바뀔 때만 보낸다 ──
export function setTyping(on) {
  const r = room;
  if (!r || r.typingOn === !!on) return;
  r.typingOn = !!on;
  (on ? set(r.typingRef, true) : remove(r.typingRef)).catch((e) => { if (room === r) r.h.onError(e); });
}

// ── 낸 사람: 초성 공개 ──
export async function revealChosung() {
  const r = needRoom();
  const round = cleanRound(r.state.round);
  if (!round || round.drawer !== myUid || round.solved || round.ended) throw badInput("지금 문제를 낸 사람만 초성을 공개할 수 있어요.");
  const answer = loadAnswer(round.id);
  if (!answer) throw badInput("이 기기에는 정답이 없어서 초성을 만들 수 없어요. 문제를 낸 기기에서 눌러 주세요.");
  const chosung = toChosung(answer);
  await runTransaction(roomRef(r.code, "state/round"), (cur) => {
    const c = cleanRound(cur);
    if (!c || c.id !== round.id || c.solved || c.ended || c.chosung) return;
    return { ...cur, chosung };
  }, { applyLocally: false });
}

// ── 맞히는 사람: 힌트 요청 ──
export async function requestHint() {
  const r = needRoom();
  const round = cleanRound(r.state.round);
  if (!round || round.solved || round.ended) throw badInput("지금은 힌트를 요청할 문제가 없어요.");
  if (round.drawer === myUid) throw badInput("문제를 낸 사람은 힌트를 요청할 수 없어요.");
  await runTransaction(roomRef(r.code, "state/round"), (cur) => {
    const c = cleanRound(cur);
    if (!c || c.id !== round.id || c.solved || c.ended || c.drawer === myUid || c.hintReq.includes(myUid)) return;
    return { ...cur, hintReq: { ...(cur.hintReq || {}), [myUid]: true } };
  }, { applyLocally: false });
}

// ── 정답 다루기 ──
export const normalizeAnswer = (s) => String(s || "").normalize("NFC").trim().replace(/\s+/g, "").toLowerCase();

async function hashAnswer(roundId, text) {
  const data = new TextEncoder().encode(`${roundId}:${normalizeAnswer(text)}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

// 문제를 낸 사람만 정답 글자를 안다. 같은 브라우저에서 새로고침해도 보이게 이 기기에 적어 둔다.
const answerKey = (id) => `qt08-answer-${id}`;
function saveAnswer(id, answer) { try { localStorage.setItem(answerKey(id), answer); } catch { /* 괜찮다 */ } }
function loadAnswer(id) { try { return localStorage.getItem(answerKey(id)) || ""; } catch { return ""; } }

function needRoom() {
  if (!room) throw badInput("먼저 방에 들어가 주세요.");
  return room;
}

// ── 새 문제 내기 ──
export async function startRound(rawAnswer) {
  const r = needRoom();
  const answer = String(rawAnswer || "").trim().replace(/\s+/g, " ");
  const len = normalizeAnswer(answer).length;
  if (len < 1) throw badInput("정답을 적어 주세요.");
  if (answer.length > ANSWER_MAX) throw badInput(`정답은 ${ANSWER_MAX}글자까지예요.`);

  const id = push(roomRef(r.code, "state/drawing")).key; // 겹치지 않는 문제 번호만 받는다 (아직 안 씀)
  const hash = await hashAnswer(id, answer);
  saveAnswer(id, answer);
  let blockedBy = "";
  const res = await runTransaction(roomRef(r.code, "state/round"), (cur) => {
    const c = cleanRound(cur);
    if (c && !c.solved && !c.ended && c.drawer !== myUid && isOnline(r, c.drawer)) {
      blockedBy = c.drawerName;
      return; // 다른 사람이 문제를 내는 중 → 그만둠
    }
    return { id, drawer: myUid, drawerName: r.name, hash, len };
  }, { applyLocally: false });
  if (!res.committed) throw badInput(`지금 ${blockedBy || "다른 사람"} 님이 문제를 내는 중이에요.`);
  // 지난 문제 그림은 치운다 (화면에는 지금 문제 그림만 나오므로 보이는 것은 그대로)
  remove(roomRef(r.code, "state/drawing")).catch(() => {});
}

// ── 낸 사람: 정답 공개하고 끝내기 ──
export async function endRound() {
  const r = needRoom();
  const round = cleanRound(r.state.round);
  if (!round || round.drawer !== myUid) throw badInput("내가 낸 문제만 끝낼 수 있어요.");
  const answer = loadAnswer(round.id);
  const res = await runTransaction(roomRef(r.code, "state/round"), (cur) => {
    const c = cleanRound(cur);
    if (!c || c.id !== round.id || c.solved || c.ended || c.drawer !== myUid) return;
    return { ...cur, ended: { answer } };
  }, { applyLocally: false });
  if (!res.committed) throw badInput("이미 끝난 문제예요.");
}

// ── 낸 사람: 그림 전부 지우기 ──
export async function clearDrawing() {
  const r = needRoom();
  const round = cleanRound(r.state.round);
  if (!round || round.drawer !== myUid || round.solved || round.ended) throw badInput("지금 그리는 사람만 지울 수 있어요.");
  await runTransaction(roomRef(r.code, `state/drawing/${round.id}`), () => null, { applyLocally: false });
}

// ── 낸 사람: 한 획 그리기 ──
// 그리는 동안 STROKE_SEND_MS 마다 지금까지의 획을 통째로 보낸다. 모두의 화면에 곧바로 보인다.
export function beginStroke(color, width) {
  const r = needRoom();
  const round = cleanRound(r.state.round);
  if (!round || round.drawer !== myUid || round.solved || round.ended) throw badInput("지금 그리는 사람만 그릴 수 있어요.");
  if (!COLOR_RE.test(color)) throw badInput("색이 이상해요.");
  const base = `state/drawing/${round.id}`;

  let sref, pts, seq = 0, okSeq = 0, timer = null, dirty = false, done = false;
  const newPiece = (startPt) => {
    sref = push(roomRef(r.code, base));
    r.myStrokes.add(sref.key);
    pts = startPt ? [startPt] : [];
    seq = 0; okSeq = 0;
  };
  const send = () => {
    timer = null;
    if (!dirty) return;
    dirty = false;
    const key = sref.key, mySeq = ++seq;
    const v = { c: color, w: width, p: pts.join(" ") };
    set(sref, v).then(() => {
      if (room !== r || mySeq < okSeq) return;
      okSeq = mySeq;
      r.confirmed.set(key, v); // 서버가 받아 줬으니 이제 그린다
      emitGame(r);
    }).catch((e) => { if (room === r) r.h.onError(e); });
  };
  newPiece(null);
  return {
    add(x, y) {
      if (done) return;
      const p = `${Math.round(x)},${Math.round(y)}`;
      if (pts[pts.length - 1] === p) return;
      pts.push(p);
      dirty = true;
      if (pts.length >= STROKE_MAX_POINTS) { // 너무 길면 지금 획을 보내고 이어서 새 획
        if (timer) clearTimeout(timer);
        send();
        newPiece(p);
        return;
      }
      if (!timer) timer = setTimeout(send, STROKE_SEND_MS);
    },
    end() {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      send();
    },
  };
}

// ── ④ 말 보내기 (답 쓰기): 서버가 받아 준 뒤에 화면에 뜬다. 보낸 시각은 서버가 적는다 ──
// 정답이면 { correct: true } 를 돌려준다. 맞힌 사람과 점수는 transaction 으로 서버가 정한다.
export async function sendMessage(rawText) {
  const r = needRoom();
  const text = String(rawText || "").trim();
  if (text.length < 1) throw badInput("보낼 말을 적어 주세요.");
  if (text.length > TEXT_MAX) throw badInput(`말은 ${TEXT_MAX}글자까지 보낼 수 있어요.`);
  setTyping(false);

  // 지금 문제의 정답인지 먼저 본다
  const round = cleanRound(r.state.round);
  let hit = false;
  if (round && round.hash && !round.solved && !round.ended) {
    hit = (await hashAnswer(round.id, text)) === round.hash;
    if (hit && round.drawer === myUid) throw badInput("문제를 낸 사람은 정답을 대화창에 쓸 수 없어요.");
  }

  const msgRef = push(roomRef(r.code, "messages")); // 번호만 먼저 받는다 (아직 안 보냄)
  r.pending.add(msgRef.key);
  try {
    await set(msgRef, { uid: myUid, name: r.name, text, at: serverTimestamp() });
  } catch (e) {
    r.pending.delete(msgRef.key);
    r.latest.delete(msgRef.key);
    throw e;
  }
  r.pending.delete(msgRef.key);
  const v = r.latest.get(msgRef.key);
  r.latest.delete(msgRef.key);
  if (v && room === r) emitMessage(r, msgRef.key, v);

  if (!hit) return { correct: false };
  // 먼저 맞힌 한 사람만: 아직 아무도 못 맞힌 같은 문제일 때만 내 이름을 적는다
  const res = await runTransaction(roomRef(r.code, "state/round"), (cur) => {
    const c = cleanRound(cur);
    if (!c || c.id !== round.id || c.solved || c.ended || c.drawer === myUid) return;
    return { ...cur, solved: { uid: myUid, name: r.name, answer: text } };
  }, { applyLocally: false });
  if (!res.committed) return { correct: false, late: true };
  await runTransaction(roomRef(r.code, `state/scores/${myUid}`),
    (n) => (Number.isFinite(n) ? n : 0) + 1, { applyLocally: false });
  return { correct: true };
}

// ── 방에서 나오기 (다른 방으로 옮길 때) ──
async function leaveRoom() {
  const r = room;
  if (!r) return;
  room = null;
  r.unsubs.forEach((off) => off());
  try {
    await onDisconnect(r.connRef).cancel();
    await onDisconnect(r.typingRef).cancel();
    await remove(r.connRef);
    if (r.typingOn) await remove(r.typingRef);
    if (r.hereRef) { await onDisconnect(r.hereRef).cancel(); await remove(r.hereRef); }
  } catch { /* 이미 끊겼으면 서버가 지운다 */ }
}

// ── 탭을 닫거나, 뒤로 가거나, 다른 주소로 가면 곧바로 "나감" ──
// 연결을 끊으면 서버가 이 탭의 연결 번호를 바로 지운다. (같은 사람의 다른 탭 연결은 그대로)
addEventListener("pagehide", () => {
  if (room) {
    remove(room.connRef).catch(() => {});
    if (room.typingOn) { room.typingOn = false; remove(room.typingRef).catch(() => {}); }
    if (room.hereRef) remove(room.hereRef).catch(() => {});
  }
  goOffline(db);
});
// 뒤로 가기로 페이지가 그대로 돌아오면 다시 잇는다 → 연결이 되면 "들어와 있음" 으로 다시 올라간다
addEventListener("pageshow", (ev) => {
  if (ev.persisted) goOnline(db);
});
