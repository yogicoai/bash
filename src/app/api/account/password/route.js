import { cookies } from 'next/headers';
import { COOKIE_NAME, cookieOptions, freshClaims, sign } from '@/lib/session';
import {
  LOCK_MIN, MAX_FAILS, changePassword, checkCurrent, clearFails, getAccount, getLock, passwordProblem, recordFail, staffClaims,
} from '@/lib/accounts';
import { requireSession, sameOrigin } from '@/lib/viewer';

/**
 * 본인 비밀번호 바꾸기.
 *   첫 로그인(초기 비밀번호)이면 지금 비밀번호를 다시 묻지 않는다 — 방금 그걸로 들어왔다.
 *   평소에 바꿀 때는 지금 비밀번호를 확인한다(틀리면 로그인 실패와 같이 센다).
 * 바꾸면 다른 기기에 들어와 있던 세션은 끊기고, 지금 이 브라우저만 새 세션으로 이어진다.
 * 공용 계정(yogibo) 비밀번호는 환경변수(DASH_PASSWORD)라 여기서 못 바꾼다.
 * 관리자(DASH_ADMINS)도 직원 계정이므로 여기서 바꾼다.
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

export async function POST(req) {
  if (!sameOrigin(req)) return fail('잘못된 요청', 403);
  const s = await requireSession();
  if (!s) return fail('다시 로그인해 주세요.', 401);
  if (s.r === 'm') return fail('공용 계정 비밀번호는 Vercel 환경변수 DASH_PASSWORD 에서 바꿉니다.');

  const body = await req.json().catch(() => null);
  if (!body) return fail('잘못된 요청');
  const current = String(body.current ?? '');
  const next = String(body.next ?? '');

  let acc;
  try {
    acc = await getAccount(s.u);
  } catch {
    return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
  }
  if (!acc || acc.active === false || (acc.sv || 1) !== s.sv) return fail('다시 로그인해 주세요.', 401);

  if (!acc.mustChange) {
    if (await getLock(s.u).catch(() => null)) return fail(`비밀번호를 ${MAX_FAILS}번 틀려 잠겼습니다. ${LOCK_MIN}분 뒤 다시 시도해 주세요.`, 429);
    if (!(await checkCurrent(acc, current))) {
      const f = await recordFail(s.u).catch(() => null);
      return fail(f?.lockedUntil ? `비밀번호를 ${MAX_FAILS}번 틀려 ${LOCK_MIN}분 동안 잠겼습니다.` : '지금 비밀번호가 맞지 않습니다.', f?.lockedUntil ? 429 : 400);
    }
    if (current === next) return fail('지금과 다른 비밀번호로 정해 주세요.');
  }

  const problem = passwordProblem(next, s.u);
  if (problem) return fail(problem);

  const updated = await changePassword(s.u, next);
  if (!updated) return fail('다시 로그인해 주세요.', 401);
  await clearFails(s.u).catch(() => {});

  const jar = await cookies();
  jar.set(COOKIE_NAME, await sign(freshClaims(staffClaims(updated))), cookieOptions());
  return Response.json({ success: true });
}
