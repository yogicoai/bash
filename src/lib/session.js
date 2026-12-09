/**
 * 세션 쿠키 — HMAC-SHA256 서명 토큰.
 *
 * Web Crypto만 사용하므로 Edge(middleware)와 Node(route handler) 양쪽에서 동작한다.
 * node:crypto를 쓰면 middleware에서 못 쓰기 때문에 의도적으로 subtle을 사용.
 *
 * 내용 (v2 · 2026-12-09 직원별 계정)
 *   { v: 2, u: 아이디, r: 'm'(공용 환경변수 계정) | 's'(직원), sv, a, mc, n, exp, t }
 *   sv  세션 버전 — 직원은 계정 문서의 sv(비밀번호 초기화·변경·사용 중지 때 1씩 올린다),
 *       공용 계정은 환경변수 비밀번호에서 만든 도장(masterStamp). 둘 다 바뀌면 그 전 세션이 끊긴다.
 *   a   보이는 항목(null = 전체) · mc 첫 로그인이라 비밀번호를 바꿔야 함 · n 이름
 *   t   직원 계정을 저장소에서 마지막으로 확인한 시각 — RECHECK_SEC 가 지나면 proxy 가 다시 본다
 * v 가 2가 아닌 예전 쿠키(비밀번호 하나로 들어오던 시절)는 받지 않는다 — 전원 한 번 다시 로그인한다.
 */

export const COOKIE_NAME = 'dash_session';
export const SESSION_VERSION = 2;
/**
 * 직원 계정을 저장소에서 다시 확인하는 간격(초).
 * 관리자가 초기화·사용 중지·항목 변경을 하면 길어야 이만큼 뒤에 반영된다.
 */
export const RECHECK_SEC = 30;
/**
 * 7일 — 한 번 넣으면 일주일은 다시 묻지 않는다.
 * 매일 여는 화면이라 하루 단위로 비밀번호를 묻는 건 번거롭기만 했다.
 * 이보다 길게는 두지 않는다 — 기기를 잃어버리거나 사람이 바뀌었을 때
 * 일주일이면 저절로 끊긴다.
 */
export const MAX_AGE_SEC = 60 * 60 * 24 * 7;

/**
 * 남은 시간이 이보다 적으면 쿠키를 새로 발급한다(슬라이딩 갱신).
 * 계속 쓰는 사람은 절반(3.5일)이 지날 때마다 조용히 연장되어 끊기지 않고,
 * 일주일 동안 한 번도 안 들어온 사람만 다시 비밀번호를 넣는다.
 */
export const RENEW_BEFORE_SEC = Math.floor(MAX_AGE_SEC / 2);

const enc = new TextEncoder();

function b64urlEncode(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  const pad = str.length % 4 ? '='.repeat(4 - (str.length % 4)) : '';
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function secret() {
  const s = process.env.DASH_SESSION_SECRET;
  if (!s) throw new Error('DASH_SESSION_SECRET 미설정');
  return s;
}

async function key() {
  return crypto.subtle.importKey(
    'raw',
    enc.encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

/** 서명된 세션 토큰 발급 */
export async function sign(payload) {
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await key(), enc.encode(body));
  return `${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

/** 검증 통과 시 payload, 실패/만료 시 null */
export async function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;

  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);

  let ok = false;
  try {
    ok = await crypto.subtle.verify('HMAC', await key(), b64urlDecode(sig), enc.encode(body));
  } catch {
    return null;
  }
  if (!ok) return null;

  try {
    const payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body)));
    if (!payload?.exp || payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/** 지금 형식(v2) 세션만 — 예전 쿠키·위조·만료는 null */
export async function readSession(token) {
  const p = await verify(token);
  if (!p || p.v !== SESSION_VERSION || !p.u || (p.r !== 'm' && p.r !== 's')) return null;
  return p;
}

export const nowSec = () => Math.floor(Date.now() / 1000);

/** 새 세션 내용 — 만료(exp)와 확인 시각(t)을 지금 기준으로 채운다 */
export function freshClaims({ u, r, sv, a = null, mc = 0, n = '' }) {
  const now = nowSec();
  return { v: SESSION_VERSION, u, r, sv, a, mc: mc ? 1 : 0, n, exp: now + MAX_AGE_SEC, t: now };
}

/**
 * 공용(환경변수) 계정 세션 도장 — 환경변수 비밀번호가 바뀌면 값이 달라진다.
 * 쿠키에 비밀번호 해시를 그대로 넣지 않도록 서버 비밀값(DASH_SESSION_SECRET)으로 한 번 더 감싼다.
 * 이렇게 해 두면 DASH_PASSWORD 를 바꾸는 순간 예전 비밀번호로 들어와 있던 공용 계정 세션이 전부 끊긴다.
 */
const stampCache = new Map();
export async function masterStamp(id, masterSecret) {
  const k = `${id}\u0000${masterSecret}`;
  if (stampCache.has(k)) return stampCache.get(k);
  const sig = await crypto.subtle.sign('HMAC', await key(), enc.encode(`master:${id}:${masterSecret}`));
  const stamp = [...new Uint8Array(sig)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  stampCache.set(k, stamp);
  return stamp;
}

/** 로그인 성공 시 심을 쿠키 옵션 */
export function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE_SEC,
  };
}
