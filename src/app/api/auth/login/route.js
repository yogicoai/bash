import { cookies } from 'next/headers';
import { after } from 'next/server';
import { COOKIE_NAME, cookieOptions, freshClaims, sign } from '@/lib/session';
import { checkLogin } from '@/lib/login';
import { dbConfigured } from '@/lib/db';
import { logActivity } from '@/lib/activity';
import { isAdmin } from '@/lib/users';
import { clientIp } from '@/lib/viewer';

/**
 * 로그인 — 아이디 + 비밀번호. 확인 규칙(공용·직원 계정, 5번 틀리면 15분 잠금)은 lib/login.js 에 있고
 * 다른 사내 앱 로그인(/api/apps/login)도 같은 것을 쓴다.
 * 로그인하면 접속 기록(lib/activity.js)에 한 줄 남긴다 — 응답을 보낸 뒤에 저장한다.
 */
const fail = (error, status = 401, extra) => Response.json({ success: false, error, ...extra }, { status });

export async function POST(req) {
  const body = await req.json().catch(() => null);
  if (!body) return fail('잘못된 요청', 400);

  const r = await checkLogin(body.id, body.password, clientIp(req));
  if (r.error) return fail(r.error, r.status);
  const { claims } = r;

  const token = await sign(freshClaims(claims));
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, cookieOptions());

  if (dbConfigured()) {
    after(() =>
      logActivity({ id: claims.u, name: claims.n, shared: claims.r === 'm' }, { type: 'login' }).catch((e) =>
        console.warn('[dash activity] 로그인 기록 실패', e?.message)));
  }

  return Response.json({
    success: true,
    id: claims.u,
    role: isAdmin(claims.u) ? 'master' : 'staff',
    shared: claims.r === 'm',
    mustChange: Boolean(claims.mc),
  });
}
