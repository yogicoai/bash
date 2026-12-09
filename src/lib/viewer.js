/**
 * 지금 보는 사람 — 서버 컴포넌트·라우트 핸들러용.
 *
 * proxy 가 세션을 확인한 뒤 요청 헤더(x-dash-*)로 넘겨 준다. 브라우저가 같은 이름으로
 * 보내 온 헤더는 proxy 가 먼저 지우므로 여기 있는 값은 proxy 가 넣은 것뿐이다.
 *
 * 계정을 바꾸는 API(관리·비밀번호 변경)는 헤더만 믿지 않고 requireSession 으로
 * 쿠키 서명까지 직접 다시 확인한다.
 */
import { cookies, headers } from 'next/headers';
import { VIEWER_HEADERS } from './permissions';
import { COOKIE_NAME, masterStamp, readSession } from './session';
import { isAdmin, masterById } from './users';
import { accountsCol } from './db';

/** { id, name, role: 'master' | 'staff', allow: null | [키…], mustChange } · 로그인 전이면 null */
export async function getViewer() {
  const h = await headers();
  const id = h.get(VIEWER_HEADERS.id);
  if (!id) return null;
  const rawAllow = h.get(VIEWER_HEADERS.allow);
  let allow = null;
  if (rawAllow && rawAllow !== '*') {
    try {
      const list = JSON.parse(rawAllow);
      allow = Array.isArray(list) ? list.map(String) : [];
    } catch {
      allow = []; // 읽을 수 없으면 넓히지 않고 좁힌다
    }
  }
  let name = '';
  try { name = decodeURIComponent(h.get(VIEWER_HEADERS.name) || ''); } catch { /* 이름은 표시용 */ }
  return {
    id,
    name,
    role: h.get(VIEWER_HEADERS.role) === 'master' ? 'master' : 'staff',
    shared: h.get(VIEWER_HEADERS.shared) === '1',
    allow,
    mustChange: h.get(VIEWER_HEADERS.mustChange) === '1',
  };
}

/** 화면에 넘겨도 되는 모양 — 클라이언트 컴포넌트 props 용 */
export const viewerProps = (v) => (v ? { id: v.id, name: v.name, role: v.role, shared: v.shared, mustChange: v.mustChange } : null);

/**
 * 쿠키를 직접 확인 — 공용(환경변수) 계정은 환경변수 비밀번호 도장까지 맞아야 한다.
 * 통과하면 세션 내용, 아니면 null. (직원 계정의 sv·사용 여부는 부르는 쪽이 저장소에서 본다)
 */
export async function requireSession() {
  const jar = await cookies();
  const s = await readSession(jar.get(COOKIE_NAME)?.value);
  if (!s) return null;
  if (s.r === 'm') {
    const m = masterById(s.u);
    if (!m || (await masterStamp(m.id, m.secret)) !== s.sv) return null;
  }
  return s;
}

/**
 * 관리자(마스터 = DASH_ADMINS)만 — 아니면 null.
 * 관리자는 보통 직원 계정이라, 쿠키 서명만 보지 않고 저장소에서 지금도 쓰는 계정인지·
 * 비밀번호를 바꾸거나 초기화해 세션이 바뀌지 않았는지 한 번 더 본다(proxy 는 30초마다만 본다).
 * proxy 의 5초 캐시(lookupAccount)는 쓰지 않는다 — 비밀번호를 막 바꾼 관리자가 몇 초 동안
 * 예전 값에 걸려 거절당했다. 관리 API 는 드물게 불리므로 매번 저장소를 직접 읽는다.
 * 저장소를 못 읽으면 관리 작업은 막는다.
 */
export async function requireMaster() {
  const s = await requireSession();
  if (!s || !isAdmin(s.u)) return null;
  if (s.r === 'm') return s;
  try {
    const acc = await (await accountsCol()).findOne({ _id: s.u }, { projection: { active: 1, sv: 1, mustChange: 1 } });
    if (!acc || acc.active === false || acc.mustChange || (acc.sv || 1) !== s.sv) return null;
  } catch {
    return null;
  }
  return s;
}

/**
 * 다른 사이트에서 몰래 보낸 요청이 아닌가 — 계정을 바꾸는 요청(POST·PATCH·DELETE)에만.
 * 쿠키가 SameSite=Lax 라 대부분 막히지만 한 겹 더 둔다.
 */
export function sameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return true; // 같은 사이트 fetch 는 보통 붙지만, 없는 경우는 쿠키 정책에 맡긴다
  try {
    return new URL(origin).host === (req.headers.get('x-forwarded-host') || req.headers.get('host'));
  } catch {
    return false;
  }
}

/** 접속한 곳 — 마지막 로그인 기록용 */
export function clientIp(req) {
  const xff = req.headers.get('x-forwarded-for');
  return (xff ? xff.split(',')[0] : req.headers.get('x-real-ip') || '').trim().slice(0, 64) || null;
}
