import { cookies } from 'next/headers';
import { COOKIE_NAME, cookieOptions, freshClaims, masterStamp, sign } from '@/lib/session';
import { listUsers, masterById, verifyUser } from '@/lib/users';
import { dbConfigured } from '@/lib/db';
import {
  LOCK_MIN, MAX_FAILS, clearFails, getLock, normId, recordFail, staffClaims, touchLogin, verifyStaff,
} from '@/lib/accounts';
import { clientIp } from '@/lib/viewer';

/**
 * 로그인 — 아이디 + 비밀번호.
 *   마스터  환경변수 계정(lib/users.js) — 저장소 없이도 된다
 *   직원    저장소 accounts (lib/accounts.js) — Flow 아이디, 처음엔 초기 비밀번호
 * 같은 아이디로 5번 틀리면 15분 잠근다(마스터는 접속한 곳별로). 잠금 기록은 저장소에 두므로
 * 저장소가 안 되면 잠금 없이 마스터 로그인만 된다.
 */
const fail = (error, status = 401, extra) => Response.json({ success: false, error, ...extra }, { status });
const minutesLeft = (until) => Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000));

export async function POST(req) {
  if (listUsers().length === 0) return fail('DASH_PASSWORD(마스터 계정) 미설정', 500);

  const body = await req.json().catch(() => null);
  if (!body) return fail('잘못된 요청', 400);
  const id = normId(body.id);
  const password = String(body.password ?? '');
  if (!id || !password) return fail('아이디와 비밀번호를 넣어 주세요.', 400);

  const db = dbConfigured();
  const master = masterById(id);
  // 잠금은 아이디별로 센다. 다만 마스터 아이디는 공개 저장소 코드에 있어 아무나 일부러 틀려
  // 관리자를 잠가 버릴 수 있으므로, 마스터만 접속한 곳(IP)별로 센다.
  const lockKey = master ? `${id}|${clientIp(req) || '-'}` : id;
  const lock = db ? await getLock(lockKey).catch(() => null) : null;
  if (lock) {
    return fail(`비밀번호를 ${MAX_FAILS}번 틀려 잠겼습니다. ${minutesLeft(lock.lockedUntil)}분 뒤 다시 시도하거나 관리자에게 잠금 해제를 요청하세요.`, 429);
  }

  let claims = null;
  let staff = null;
  if (master) {
    if (await verifyUser(master.id, password)) {
      claims = { u: master.id, r: 'm', sv: await masterStamp(master.id, master.secret), a: null, mc: 0, n: '' };
    }
  } else {
    if (!db) return fail('직원 계정 저장소가 아직 연결되지 않았습니다 — 관리자에게 문의하세요.', 503);
    try {
      staff = await verifyStaff(id, password);
    } catch (e) {
      console.error('[dash auth] 직원 로그인 확인 실패', e?.message);
      return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
    }
    if (staff) {
      // 비밀번호가 맞은 뒤에만 알려 준다 — 틀린 사람에게 계정 상태를 흘리지 않게
      if (staff.active === false) return fail('사용이 중지된 계정입니다 — 관리자에게 문의하세요.', 403);
      claims = staffClaims(staff);
    }
  }

  if (!claims) {
    const f = db ? await recordFail(lockKey).catch(() => null) : null;
    if (f?.lockedUntil) return fail(`비밀번호를 ${MAX_FAILS}번 틀려 ${LOCK_MIN}분 동안 잠겼습니다. 관리자에게 잠금 해제를 요청할 수도 있습니다.`, 429);
    const left = f ? MAX_FAILS - f.count : null;
    return fail(`아이디 또는 비밀번호가 맞지 않습니다.${left !== null && left <= 2 ? ` (${left}번 더 틀리면 ${LOCK_MIN}분 동안 잠깁니다)` : ''}`);
  }

  if (db) {
    await clearFails(lockKey).catch(() => {});
    if (staff) await touchLogin(id, clientIp(req)).catch(() => {});
  }

  const token = await sign(freshClaims(claims));
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, cookieOptions());

  return Response.json({ success: true, id: claims.u, role: claims.r === 'm' ? 'master' : 'staff', mustChange: Boolean(claims.mc) });
}
