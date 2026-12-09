/**
 * 직원 계정 — Flow 아이디 기준. (공용 계정은 lib/users.js 환경변수 · 관리자 여부는 DASH_ADMINS)
 * 서버 전용 — 라우트 핸들러에서만 쓴다(node:crypto).
 *
 * accounts 문서
 *   _id         Flow 아이디(소문자)
 *   name, title, dept  이름 · 직급 · 부서
 *   pw          null = 아직 초기 비밀번호 · 아니면 scrypt 해시
 *   mustChange  true 면 로그인하자마자 비밀번호부터 바꾸게 한다
 *   active      false 면 로그인 못 하고, 들어와 있던 세션도 끊긴다
 *   sv          세션 버전 — 초기화·변경·사용 중지 때 1씩 올려 그 전 세션을 끊는다
 *   allow       보이는 항목 — null 전체 · [키…] 고른 것만 (lib/permissions.js)
 *   createdAt · updatedAt · createdBy · lastLoginAt · lastLoginIp · pwChangedAt
 *
 * 초기 비밀번호는 저장하지 않는다(pw: null). 값은 DASH_INITIAL_PASSWORD, 없으면 '1234'.
 * 아이디를 아는 사람이 본인보다 먼저 초기 비밀번호로 들어올 수 있으므로, 첫 로그인에서
 * 반드시 바꾸게 하고(mustChange) 5번 틀리면 15분 잠근다.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { accountsCol, failsCol, pendingCol } from './db';
import { cleanAllow } from './permissions';
import { isAdmin, masterById, safeEqual } from './users';

const scrypt = promisify(scryptCb);

export const initialPassword = () => process.env.DASH_INITIAL_PASSWORD || '1234';
export const MAX_FAILS = 5;
export const LOCK_MIN = 15;

/* ─────────────── 아이디 · 비밀번호 ─────────────── */

export const normId = (id) => String(id ?? '').trim().toLowerCase();
/** Flow 아이디 — 영문 소문자·숫자로 시작, 이메일 모양도 받는다 */
export const ID_RE = /^[a-z0-9][a-z0-9._@+-]{1,63}$/;
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = await scrypt(String(pw), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

async function matchHash(pw, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const want = Buffer.from(hash, 'base64url');
  if (!want.length) return false;
  const got = await scrypt(String(pw ?? ''), Buffer.from(salt, 'base64url'), want.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(want, got);
}

/** 계정이 없을 때도 같은 시간이 걸리게 대신 계산하는 값 */
const DUMMY = `scrypt$${N}$${R}$${P}$${Buffer.alloc(16).toString('base64url')}$${Buffer.alloc(KEYLEN, 1).toString('base64url')}`;

/** 새 비밀번호 규칙 — 어기면 이유, 괜찮으면 null */
export function passwordProblem(pw, id) {
  const s = String(pw ?? '');
  if (s.length < 8) return '8자 이상으로 정해 주세요.';
  if (s.length > 100) return '100자 이하로 정해 주세요.';
  if (/\s/.test(s)) return '띄어쓰기는 넣을 수 없습니다.';
  if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) return '영문과 숫자를 함께 넣어 주세요.';
  if (s === initialPassword()) return '초기 비밀번호는 쓸 수 없습니다.';
  const local = normId(id).split('@')[0];
  if (local.length >= 4 && s.toLowerCase().includes(local)) return '아이디가 들어간 비밀번호는 쓸 수 없습니다.';
  return null;
}

/* ─────────────── 로그인 ─────────────── */

/**
 * 직원 로그인 확인 — 맞으면 계정 문서, 틀리면 null.
 * 아이디가 없거나 초기 비밀번호 상태여도 해시 계산을 한 번은 해서, 걸리는 시간으로
 * 계정이 있는지·아직 초기 상태인지가 드러나지 않게 한다.
 */
export async function verifyStaff(id, password) {
  const acc = await (await accountsCol()).findOne({ _id: normId(id) });
  if (!acc || !acc.pw) {
    await matchHash(password, DUMMY);
    return acc && !acc.pw && safeEqual(password, initialPassword()) ? acc : null;
  }
  return (await matchHash(password, acc.pw)) ? acc : null;
}

/** 세션에 넣을 내용 (lib/session.js freshClaims 로 감싼다) */
export const staffClaims = (acc) => ({
  u: acc._id,
  r: 's',
  sv: acc.sv || 1,
  a: acc.allow ?? null,
  mc: acc.mustChange ? 1 : 0,
  n: acc.name || '',
});

export async function touchLogin(id, ip) {
  await (await accountsCol()).updateOne({ _id: normId(id) }, { $set: { lastLoginAt: new Date(), lastLoginIp: ip || null } });
}

/* ─────────────── 잠금 (5번 틀리면 15분) ─────────────── */

/** 지금 잠겨 있으면 { count, lockedUntil }, 아니면 null */
export async function getLock(id) {
  const f = await (await failsCol()).findOne({ _id: normId(id) });
  return f?.lockedUntil && f.lockedUntil > new Date() ? f : null;
}

/**
 * 실패 1회 기록 — { count, lockedUntil }.
 * 마지막 실패에서 15분이 지나면 기록이 저절로 지워진다(TTL). 잠금이 풀린 뒤에는 처음부터 센다.
 */
export async function recordFail(id) {
  const col = await failsCol();
  const _id = normId(id);
  const now = new Date();
  const until = new Date(now.getTime() + LOCK_MIN * 60_000);
  const prev = await col.findOne({ _id });
  const fresh = !prev || (prev.lockedUntil && prev.lockedUntil <= now);
  const count = (fresh ? 0 : prev.count || 0) + 1;
  const lockedUntil = count >= MAX_FAILS ? until : null;
  await col.updateOne({ _id }, { $set: { count, last: now, lockedUntil, expireAt: until } }, { upsert: true });
  return { count, lockedUntil };
}

export async function clearFails(id) {
  await (await failsCol()).deleteOne({ _id: normId(id) });
}

/* ─────────────── 관리 (관리자 = DASH_ADMINS) ─────────────── */

/** 화면에 내보낼 모양 — 비밀번호 해시는 절대 내보내지 않는다 */
function publicAccount(a, fail) {
  const now = new Date();
  return {
    id: a._id,
    name: a.name || '',
    title: a.title || '',
    dept: a.dept || '',
    active: a.active !== false,
    initial: !a.pw,
    mustChange: Boolean(a.mustChange),
    allow: a.allow ?? null,
    admin: isAdmin(a._id), // DASH_ADMINS — 늘 전체를 보므로 보이는 항목은 쓰이지 않는다
    createdAt: a.createdAt || null,
    updatedAt: a.updatedAt || null,
    lastLoginAt: a.lastLoginAt || null,
    lastLoginIp: a.lastLoginIp || null,
    pwChangedAt: a.pwChangedAt || null,
    lockedUntil: fail?.lockedUntil && fail.lockedUntil > now ? fail.lockedUntil : null,
    fails: fail && !(fail.lockedUntil && fail.lockedUntil <= now) ? fail.count || 0 : 0,
  };
}

export async function listAccounts() {
  const [rows, fails] = await Promise.all([
    (await accountsCol()).find({}).toArray(),
    (await failsCol()).find({}).toArray(),
  ]);
  const byId = new Map(fails.map((f) => [f._id, f]));
  return rows.map((a) => publicAccount(a, byId.get(a._id)));
}

/**
 * 여러 명 한 번에 추가 — rows: [{ id, name, title, dept, pid? }]
 * 이미 있는 아이디는 건드리지 않고 건너뛴다(덮어쓰면 그 사람이 정한 비밀번호가 사라진다).
 * pid 는 아이디 입력 대기 명단의 줄 — 계정이 만들어진 줄은 명단에서 뺀다.
 */
export async function createAccounts(rows, by) {
  const col = await accountsCol();
  const now = new Date();
  const created = [];
  const skipped = [];
  const seen = new Set();
  const docs = [];
  const pidOf = new Map();

  for (const row of rows || []) {
    const id = normId(row?.id);
    if (!id) continue;
    if (!ID_RE.test(id)) { skipped.push({ id, reason: '아이디 형식이 맞지 않음' }); continue; }
    if (masterById(id)) { skipped.push({ id, reason: '공용 계정 아이디와 같음' }); continue; }
    if (seen.has(id)) { skipped.push({ id, reason: '목록에 두 번 있음' }); continue; }
    seen.add(id);
    if (row.pid) pidOf.set(id, String(row.pid));
    docs.push({
      _id: id, name: clip(row.name, 40), title: clip(row.title, 40), dept: clip(row.dept, 40),
      pw: null, mustChange: true, active: true, sv: 1, allow: null,
      createdAt: now, updatedAt: now, createdBy: by || null,
    });
  }
  if (!docs.length) return { created, skipped };

  const exist = new Set(
    (await col.find({ _id: { $in: docs.map((d) => d._id) } }, { projection: { _id: 1 } }).toArray()).map((d) => d._id),
  );
  const fresh = docs.filter((d) => !exist.has(d._id));
  for (const d of docs) if (exist.has(d._id)) skipped.push({ id: d._id, reason: '이미 있음' });
  if (!fresh.length) return { created, skipped };

  try {
    await col.insertMany(fresh, { ordered: false });
    created.push(...fresh.map((d) => d._id));
  } catch (e) {
    // 동시에 같은 아이디가 들어간 경우 등 — 실패한 줄만 건너뛰고 나머지는 살린다
    if (!Array.isArray(e?.writeErrors)) throw e;
    const bad = new Map(e.writeErrors.map((w) => [fresh[w.index]?._id, w.code === 11000 ? '이미 있음' : '저장 실패']));
    for (const d of fresh) (bad.has(d._id) ? skipped.push({ id: d._id, reason: bad.get(d._id) }) : created.push(d._id));
  }
  const done = created.map((id) => pidOf.get(id)).filter(Boolean);
  // 계정은 이미 만들어졌으니, 명단 정리가 실패해도 추가 자체는 성공으로 돌려준다(남은 줄은 화면에서 뺄 수 있다)
  if (done.length) await removePending(done).catch((e) => console.error('[dash admin] 대기 명단 정리 실패', e?.message));
  return { created, skipped };
}

/** 한 사람 바꾸기 — 성공하면 true, 계정이 없으면 false */
async function update(id, change) {
  const r = await (await accountsCol()).updateOne({ _id: normId(id) }, change);
  return r.matchedCount > 0;
}

export const updateProfile = (id, { name, title, dept }) =>
  update(id, {
    $set: {
      ...(name !== undefined && { name: clip(name, 40) }),
      ...(title !== undefined && { title: clip(title, 40) }),
      ...(dept !== undefined && { dept: clip(dept, 40) }),
      updatedAt: new Date(),
    },
  });

/** 사용 중지하면 들어와 있던 세션도 끊는다(sv 올림) */
export const setActive = (id, active) =>
  update(id, active
    ? { $set: { active: true, updatedAt: new Date() } }
    : { $set: { active: false, updatedAt: new Date() }, $inc: { sv: 1 } });

/** 비밀번호 초기화 — 초기 비밀번호로 되돌리고, 다음 로그인에서 바꾸게 하고, 지금 세션은 끊는다 */
export async function resetPassword(id) {
  const ok = await update(id, { $set: { pw: null, mustChange: true, updatedAt: new Date() }, $inc: { sv: 1 } });
  if (ok) await clearFails(id);
  return ok;
}

/** 보이는 항목 — 여러 명 한 번에. allow: null(전체) | [키…] */
export async function setAllow(ids, allow) {
  const list = [...new Set((ids || []).map(normId).filter(Boolean))];
  if (!list.length) return 0;
  const r = await (await accountsCol()).updateMany(
    { _id: { $in: list } },
    { $set: { allow: cleanAllow(allow), updatedAt: new Date() } },
  );
  return r.matchedCount;
}

export async function deleteAccount(id) {
  const r = await (await accountsCol()).deleteOne({ _id: normId(id) });
  await clearFails(id);
  return r.deletedCount > 0;
}

/* ─────────────── 아이디 입력 대기 명단 ─────────────── */
// Flow 명단의 이름·직급·부서만 먼저 넣어 두고, 마스터가 아이디를 채우면 createAccounts 로 계정이 된다.
// 계정이 아니므로 로그인과 상관없다(따로 둔 컬렉션, lib/db.js pendingCol).

const pendingKey = (r) => `${r.name}|${r.title}|${r.dept}`;

export async function listPending() {
  const rows = await (await pendingCol()).find({}).toArray();
  return rows.map((p) => ({ pid: String(p._id), name: p.name || '', title: p.title || '', dept: p.dept || '' }));
}

/**
 * 명단에 넣기 — rows: [{ name, title, dept }]
 * 이름이 없는 줄, 이미 명단에 있는 같은 사람(이름·직급·부서가 모두 같음)은 건너뛴다 — 두 번 넣어도 겹치지 않게.
 */
export async function addPending(rows, by) {
  const col = await pendingCol();
  const have = new Set((await col.find({}).toArray()).map(pendingKey));
  const now = new Date();
  const docs = [];
  let skipped = 0;
  for (const r of rows || []) {
    const doc = { name: clip(r?.name, 40), title: clip(r?.title, 40), dept: clip(r?.dept, 40) };
    if (!doc.name || have.has(pendingKey(doc))) { skipped += 1; continue; }
    have.add(pendingKey(doc));
    docs.push({ _id: randomBytes(6).toString('hex'), ...doc, createdAt: now, createdBy: by || null });
  }
  if (docs.length) await col.insertMany(docs);
  return { added: docs.length, skipped };
}

export async function removePending(pids) {
  const list = [...new Set((pids || []).map(String).filter(Boolean))];
  if (!list.length) return 0;
  return (await (await pendingCol()).deleteMany({ _id: { $in: list } })).deletedCount;
}

/* ─────────────── 본인 비밀번호 변경 ─────────────── */

export async function getAccount(id) {
  return (await accountsCol()).findOne({ _id: normId(id) });
}

/** 지금 비밀번호가 맞나 (초기 상태면 초기 비밀번호와 비교) */
export async function checkCurrent(acc, password) {
  if (!acc.pw) {
    await matchHash(password, DUMMY);
    return safeEqual(password, initialPassword());
  }
  return matchHash(password, acc.pw);
}

/** 새 비밀번호 저장 — 다른 기기에 들어와 있던 세션은 끊고, 바뀐 계정 문서를 돌려준다 */
export async function changePassword(id, next) {
  const pw = await hashPassword(next);
  const now = new Date();
  return (await accountsCol()).findOneAndUpdate(
    { _id: normId(id) },
    { $set: { pw, mustChange: false, pwChangedAt: now, updatedAt: now }, $inc: { sv: 1 } },
    { returnDocument: 'after' },
  );
}
