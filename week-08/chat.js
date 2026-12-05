// 주고받는 코드는 전부 이 파일에만 있다. (index.html 은 Firebase 를 직접 쓰지 않는다)
// 로그인은 익명 로그인(페이지를 열면 저절로). 같은 브라우저로 돌아오면 같은 사람(uid)으로 알아본다.
// 주고받는 값은 Realtime Database 의 apps/croiffle1/rooms/{방 코드} 아래에 둔다.
// 누가 읽고 쓸 수 있는지는 선생님이 게시한 보안 규칙(week-08/database.rules.json 에 같은 글)이 정한다. 고치지 않는다.
//
// 방 하나의 모양
//   owner                  방을 만든 사람 uid          (한 번만 쓸 수 있음, 로그인한 누구나 읽음 → 방이 있는지 확인)
//   members/{uid}/name     방에 들어온 사람의 별명      (1~10글자, 자기 것만 씀)
//   online/{uid}/{연결}    지금 열려 있는 탭 하나마다 true (탭이 닫히면 서버가 지움 → 하나라도 있으면 "들어와 있음")
//   messages/{자동 번호}   uid · name · text(1~200글자) · at(서버 시각)
// 방 안의 값(members · online · messages)은 그 방 사람만 읽을 수 있다.
//
// "화면에는 서버가 받아 준 값만 보인다"
//   Firebase 는 내가 쓴 값을 서버 답보다 먼저 화면 쪽에 알려 준다. 그래서 내가 보낸 말과 내 연결은
//   서버가 "받았다" 고 답한 뒤에만 화면에 넘긴다. 다른 사람 값은 서버에서 온 것이라 바로 넘긴다.

import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase, ref, get, set, push, remove, query, limitToLast,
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
const MESSAGE_LIMIT = 100; // 처음 들어갈 때 불러오는 최근 말 개수

export const NAME_MAX = 10;
export const TEXT_MAX = 200;
export const CODE_RE = /^[A-Z0-9]{4}$/;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

let myUid = null;
let connected = false; // 지금 서버와 이어져 있는지
let room = null;       // 지금 들어가 있는 방 { code, name, connRef, connOk, unsubs, members, online, pending, latest, h }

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

export async function createRoom() {
  for (let i = 0; i < 10; i++) {
    const code = makeCode();
    const owner = await get(roomRef(code, "owner"));
    if (owner.exists()) continue; // 이미 있는 코드면 다시 고른다
    await set(roomRef(code, "owner"), myUid);
    return code;
  }
  throw badInput("빈 방 코드를 찾지 못했어요. 한 번 더 눌러 주세요.");
}

// ── ② 방 코드와 별명으로 들어가기 ──
// h = { onPeople(list), onMessage(msg), onError(e) }
export async function joinRoom(rawCode, rawName, h) {
  const code = String(rawCode || "").trim().toUpperCase();
  const name = String(rawName || "").trim();
  if (!CODE_RE.test(code)) throw badInput("방 코드는 영어 대문자와 숫자 네 글자예요.");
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
    members: {}, online: {},
    pending: new Set(), latest: new Map(),
  };
  room = r;

  // ③ 사람들: members(별명)와 online(열린 탭)을 합쳐서 알려 준다
  r.unsubs.push(onValue(roomRef(code, "members"), (s) => { r.members = s.val() || {}; emitPeople(r); }, (e) => h.onError(e)));
  r.unsubs.push(onValue(roomRef(code, "online"), (s) => { r.online = s.val() || {}; emitPeople(r); }, (e) => h.onError(e)));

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

  if (connected) registerConn(r);
  return { code, name };
}

// 이 탭을 "들어와 있음" 으로 올린다. 탭이 닫히거나 끊기면 서버가 이 연결 번호를 지운다.
async function registerConn(r) {
  r.connOk = false;
  try {
    await onDisconnect(r.connRef).remove();
    await set(r.connRef, true);
    if (room === r) { r.connOk = true; emitPeople(r); }
  } catch (e) {
    if (room === r) r.h.onError(e);
  }
}

function emitPeople(r) {
  if (room !== r) return;
  const list = Object.entries(r.members).map(([uid, m]) => {
    const conns = Object.keys(r.online[uid] || {});
    // 내 연결은 서버가 받아 준 뒤에만 센다. 내 다른 탭의 연결은 서버에서 온 것이라 센다.
    const count = uid === myUid ? conns.filter((k) => k !== r.connRef.key || r.connOk).length : conns.length;
    return {
      uid,
      name: typeof m?.name === "string" ? m.name : "(이름 없음)",
      online: count > 0,
      isMe: uid === myUid,
    };
  });
  list.sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name, "ko"));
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

// ── ④ 말 보내기: 서버가 받아 준 뒤에 화면에 뜬다. 보낸 시각은 서버가 적는다 ──
export async function sendMessage(rawText) {
  const r = room;
  if (!r) throw badInput("먼저 방에 들어가 주세요.");
  const text = String(rawText || "").trim();
  if (text.length < 1) throw badInput("보낼 말을 적어 주세요.");
  if (text.length > TEXT_MAX) throw badInput(`말은 ${TEXT_MAX}글자까지 보낼 수 있어요.`);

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
}

// ── 방에서 나오기 (다른 방으로 옮길 때) ──
async function leaveRoom() {
  const r = room;
  if (!r) return;
  room = null;
  r.unsubs.forEach((off) => off());
  try {
    await onDisconnect(r.connRef).cancel();
    await remove(r.connRef);
  } catch { /* 이미 끊겼으면 서버가 지운다 */ }
}

// ── 탭을 닫거나, 뒤로 가거나, 다른 주소로 가면 곧바로 "나감" ──
// 연결을 끊으면 서버가 이 탭의 연결 번호를 바로 지운다. (같은 사람의 다른 탭 연결은 그대로)
addEventListener("pagehide", () => {
  if (room) remove(room.connRef).catch(() => {});
  goOffline(db);
});
// 뒤로 가기로 페이지가 그대로 돌아오면 다시 잇는다 → 연결이 되면 "들어와 있음" 으로 다시 올라간다
addEventListener("pageshow", (ev) => {
  if (ev.persisted) goOnline(db);
});
