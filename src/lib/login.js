/**
 * 아이디·비밀번호 확인 — 대시보드 로그인(/api/auth/login)과 다른 사내 앱 로그인(/api/apps/login)이 같이 쓴다.
 *   공용    환경변수 계정 yogibo (lib/users.js) — 저장소 없이도 된다. 관리자 여부는 따로(DASH_ADMINS)
 *   직원    저장소 accounts (lib/accounts.js) — Flow 아이디, 처음엔 초기 비밀번호
 * 같은 아이디로 5번 틀리면 15분 잠근다(공용 계정은 접속한 곳별로). 어느 쪽으로 틀려도 같은 횟수에 쌓인다.
 * 잠금 기록은 저장소에 두므로 저장소가 안 되면 잠금 없이 공용 계정 로그인만 된다.
 *
 * 돌려주는 것: 성공 { claims, staff } · 실패 { error, status }
 *   claims 는 세션에 넣을 내용(lib/session.js freshClaims 로 감싼다)
 */
import { masterStamp } from './session';
import { listUsers, masterById, verifyUser } from './users';
import { dbConfigured } from './db';
import {
  LOCK_MIN, MAX_FAILS, clearFails, getLock, normId, recordFail, staffClaims, touchLogin, verifyStaff,
} from './accounts';

const minutesLeft = (until) => Math.max(1, Math.ceil((new Date(until).getTime() - Date.now()) / 60_000));

export async function checkLogin(rawId, rawPassword, ip) {
  const id = normId(rawId);
  const password = String(rawPassword ?? '');
  if (!id || !password) return { error: '아이디와 비밀번호를 넣어 주세요.', status: 400 };

  const db = dbConfigured();
  // 공용 계정(yogibo) 로그인은 2026-12-14 로 끝냈다 — 각자 Flow 아이디로 들어온다
  if (masterById(id)) {
    return { error: '공용 아이디 로그인은 종료되었습니다. 본인 Flow 아이디와 초기 비밀번호 1234 로 로그인한 뒤 새 비밀번호를 정해 주세요.', status: 403 };
  }
  const master = null;
  // 잠금은 아이디별로 센다. 다만 공용 계정 아이디는 공개 저장소 코드에 있어 아무나 일부러 틀려
  // 모두를 잠가 버릴 수 있으므로, 공용 계정만 접속한 곳(IP)별로 센다.
  const lockKey = master ? `${id}|${ip || '-'}` : id;
  const lock = db ? await getLock(lockKey).catch(() => null) : null;
  if (lock) {
    return {
      error: `비밀번호를 ${MAX_FAILS}번 틀려 잠겼습니다. ${minutesLeft(lock.lockedUntil)}분 뒤 다시 시도하거나 관리자에게 잠금 해제를 요청하세요.`,
      status: 429,
    };
  }

  let claims = null;
  let staff = null;
  if (master) {
    if (await verifyUser(master.id, password)) {
      claims = { u: master.id, r: 'm', sv: await masterStamp(master.id, master.secret), a: null, mc: 0, n: '' };
    }
  } else {
    if (!db) return { error: '직원 계정 저장소가 아직 연결되지 않았습니다 — 관리자에게 문의하세요.', status: 503 };
    try {
      staff = await verifyStaff(id, password);
    } catch (e) {
      console.error('[dash auth] 직원 로그인 확인 실패', e?.message);
      return { error: '계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', status: 503 };
    }
    if (staff) {
      // 비밀번호가 맞은 뒤에만 알려 준다 — 틀린 사람에게 계정 상태를 흘리지 않게
      if (staff.active === false) return { error: '사용이 중지된 계정입니다 — 관리자에게 문의하세요.', status: 403 };
      claims = staffClaims(staff);
    }
  }

  if (!claims) {
    const f = db ? await recordFail(lockKey).catch(() => null) : null;
    if (f?.lockedUntil) {
      return { error: `비밀번호를 ${MAX_FAILS}번 틀려 ${LOCK_MIN}분 동안 잠겼습니다. 관리자에게 잠금 해제를 요청할 수도 있습니다.`, status: 429 };
    }
    const left = f ? MAX_FAILS - f.count : null;
    return {
      error: `아이디 또는 비밀번호가 맞지 않습니다.${left !== null && left <= 2 ? ` (${left}번 더 틀리면 ${LOCK_MIN}분 동안 잠깁니다)` : ''}`,
      status: 401,
    };
  }

  if (db) {
    await clearFails(lockKey).catch(() => {});
    if (staff) await touchLogin(id, ip).catch(() => {});
  }
  return { claims, staff };
}
