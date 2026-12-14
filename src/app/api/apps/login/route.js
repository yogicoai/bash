import { appJson, appOf } from '@/lib/appTokens';
import { checkLogin } from '@/lib/login';
import { getAccount } from '@/lib/accounts';

/**
 * 다른 사내 앱의 로그인 — POST /api/apps/login (앱 서버만 부른다, Authorization: Bearer <앱 토큰>)
 *   보내는 것  { id, password, ip }   ip 는 앱에 접속한 사람의 주소(마스터 잠금·마지막 로그인 기록용)
 *   받는 것    { success, id, name, title, dept, role, shared, ver }  (title · dept = 직원 계정의 직급 · 부서, 공용 계정은 '')
 *     shared  true 면 여러 사람이 같이 쓰는 공용(환경변수) 계정이다. 아이디별로 데이터를 나누는 앱(jemail)은 받지 않는다.
 *     role    'master' 는 아직 "공용 계정" 뜻이다(imgCreate 가 이 값을 쓴다). 대시보드 관리자(DASH_ADMINS)와 다르다 —
 *             새 앱은 role 대신 shared 를 본다.
 *
 * 대시보드 로그인과 같은 확인(lib/login.js)을 거친다 — 비밀번호를 대시보드에서 바꾸면 앱도 바로 새 비밀번호로 들어가고,
 * 틀린 횟수도 대시보드와 같이 센다.
 * ver 는 지금 비밀번호 상태를 나타내는 값이다(직원 s:세션버전 · 마스터 m:도장). 앱은 이 값을 세션에 넣어 두고
 * /api/apps/check 로 가끔 물어본다 — 비밀번호 변경·초기화·사용 중지가 되면 값이 달라져 앱 세션도 끊긴다.
 * 초기 비밀번호 상태(첫 로그인 전)인 직원은 받지 않는다 — 대시보드에서 먼저 새 비밀번호를 정하게 한다.
 */
const verOf = (claims) => `${claims.r === 'm' ? 'm' : 's'}:${claims.sv}`;

export async function POST(req) {
  const who = await appOf(req);
  if (who.error) return appJson({ success: false, error: who.error, code: who.code }, who.status);

  const body = await req.json().catch(() => null);
  if (!body) return appJson({ success: false, error: '잘못된 요청' }, 400);
  const ip = String(body.ip || '').trim().slice(0, 64) || null;

  const r = await checkLogin(body.id, body.password, ip);
  if (r.error) return appJson({ success: false, error: r.error }, r.status);
  const { claims } = r;

  if (claims.r === 's' && claims.mc) {
    return appJson({
      success: false,
      mustChange: true,
      error: '처음 비밀번호 상태입니다. 대시보드에 먼저 로그인해서 새 비밀번호를 정한 뒤, 새 비밀번호로 다시 로그인해 주세요.',
    }, 403);
  }

  const acc = claims.r === 's' ? await getAccount(claims.u).catch(() => null) : null;
  console.log(`[dash apps] ${who.app} 로그인 → ${claims.u}`);
  return appJson({
    success: true,
    id: claims.u,
    name: claims.n || '',
    title: acc?.title || '',
    dept: acc?.dept || '',
    role: claims.r === 'm' ? 'master' : 'staff',
    shared: claims.r === 'm',
    ver: verOf(claims),
  });
}
