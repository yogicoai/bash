import { NextResponse } from 'next/server';
import {
  COOKIE_NAME, MAX_AGE_SEC, RECHECK_SEC, RENEW_BEFORE_SEC,
  cookieOptions, masterStamp, nowSec, readSession, sign,
} from '@/lib/session';
import { isAdmin, masterById } from '@/lib/users';
import { lookupAccount } from '@/lib/accountCheck';
import { MUST_CHANGE_PATHS, VIEWER_HEADERS, canAccess, ruleFor } from '@/lib/permissions';

/**
 * 로그인 없이 열리는 경로.
 * /api/apps 는 다른 사내 앱 서버가 부르는 로그인 확인 — 쿠키 대신 앱 토큰(DASH_APP_TOKENS)을 라우트가 직접 확인한다.
 */
const PUBLIC = ['/login', '/api/auth/login', '/api/apps'];

/*
 * 읽기 전용 API 토큰 (2026-10-22, 점검 요청 6번) — 로그인 없이 대시보드 요약 데이터를 GET 으로만 가져가게 한다.
 *   DASH_API_TOKENS = "이름:토큰, 이름:토큰, …"   (onlineData 의 개인 토큰과 같은 값을 써도 된다, 24자 이상)
 *   열어 주는 것은 아래 요약 경로의 GET 뿐이다. 화면 비밀번호(screen-password)·조회 때 동기화를 누르는 auto-sync·
 *   오프라인 원본 프록시(off·rt, 고객 정보가 섞일 수 있다)·로그인 관련은 토큰으로 못 연다 — 로그인으로만.
 *   토큰 값은 해시로만 비교하고, 로그에는 이름만 남긴다.
 */
const TOKEN_READ_PATHS = ['/api/alerts', '/api/online-daily', '/api/targets', '/api/seats', '/api/ads'];
const enc = new TextEncoder();
const sha256hex = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
let apiTokens = null; // [{ name, hash }] — 처음 쓸 때 한 번 만든다
async function apiTokenUser(req) {
  const m = /^Bearer\s+(.+)$/i.exec((req.headers.get('authorization') || '').trim());
  if (!m) return null;
  if (!apiTokens) {
    const rows = String(process.env.DASH_API_TOKENS || '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    apiTokens = (await Promise.all(rows.map(async (s) => {
      const [name, token] = s.split(':').map((x) => (x || '').trim());
      return name && token && token.length >= 24 ? { name, hash: await sha256hex(token) } : null;
    }))).filter(Boolean);
  }
  if (!apiTokens.length) return null;
  const h = await sha256hex(m[1].trim());
  return apiTokens.find((t) => t.hash === h)?.name || null;
}

const isApi = (pathname) => pathname.startsWith('/api/');
const under = (pathname, p) => pathname === p || pathname.startsWith(p + '/');

/**
 * 라우트가 직접 세션 쿠키를 바꾸는 경로 — 여기서는 proxy 가 쿠키를 다시 발급하지 않는다.
 * 둘 다 내보내면 한 응답에 쿠키가 두 번 실리고, 나중 것이 이기므로 로그아웃이 안 되거나
 * 비밀번호를 바꾼 직후 예전 세션 버전으로 되돌아갈 수 있다.
 */
const OWN_COOKIE = ['/api/auth/logout', '/api/account/password'];

/** 로그인 화면으로 — 가려던 주소를 쿼리까지 기억한다(공유 링크 /?daily=1 이 로그인 뒤에도 살아 있게) */
function toLogin(req, why) {
  const { pathname, search } = req.nextUrl;
  if (isApi(pathname)) return NextResponse.json({ success: false, error: '인증 필요' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  const back = pathname + search;
  const qs = new URLSearchParams();
  if (back !== '/') qs.set('next', back);
  if (why) qs.set('why', why);
  url.search = qs.toString() ? `?${qs}` : '';
  return NextResponse.redirect(url);
}

/** 세션을 끊는다 — 비밀번호 초기화·사용 중지·삭제·마스터 비밀번호 변경 뒤 */
function endSession(req, why) {
  const res = toLogin(req, why);
  res.cookies.set(COOKIE_NAME, '', { ...cookieOptions(), maxAge: 0 });
  return res;
}

/** 원본 프록시 경로에 ../ 같은 우회가 섞였나 — 항목이 제한된 직원에게만 본다 */
function sneaky(pathname) {
  const m = /^\/api\/(?:rt|on|off)\/(.*)$/.exec(pathname);
  if (!m) return false;
  let sub = m[1];
  try { sub = decodeURIComponent(sub); } catch { return true; }
  return sub.includes('\\') || sub.split('/').some((s) => s === '..' || s === '.');
}

/**
 * 세션 확인. 통과하면 { claims, refresh }, 끊어야 하면 { end: 이유 }.
 *   공용   — 환경변수 계정이 그대로 있고 비밀번호가 그대로인지(매 요청, 저장소 안 씀)
 *   직원   — RECHECK_SEC 마다 저장소에서 계정을 다시 본다. 저장소가 안 되면 쿠키에 적힌
 *            권한으로 계속 간다(권한이 넓어지지는 않는다).
 */
async function checkSession(session) {
  const now = nowSec();
  let claims = session;
  let refresh = false;

  if (session.r === 'm') {
    const m = masterById(session.u);
    if (!m || (await masterStamp(m.id, m.secret)) !== session.sv) return { end: 'changed' };
  } else if (now - (session.t || 0) >= RECHECK_SEC) {
    try {
      const acc = await lookupAccount(session.u);
      if (!acc) return { end: 'gone' };
      if (acc.active === false) return { end: 'off' };
      if ((acc.sv || 1) !== session.sv) return { end: 'changed' };
      claims = { ...session, a: acc.allow ?? null, mc: acc.mustChange ? 1 : 0, n: acc.name || '', t: now };
      refresh = true;
    } catch (e) {
      console.warn('[dash auth] 계정 저장소 확인 실패 — 쿠키에 적힌 권한으로 계속:', e?.message);
    }
  }

  // 쓰고 있는 동안에는 만료가 다가오면 조용히 연장한다 — 작업 중에 로그인 화면으로 튕기지 않게
  if (claims.exp - now < RENEW_BEFORE_SEC) {
    claims = { ...claims, exp: now + MAX_AGE_SEC };
    refresh = true;
  }
  return { claims, refresh };
}

export async function proxy(req) {
  const { pathname } = req.nextUrl;

  // 보는 사람 정보는 아래에서 우리가 넣은 헤더만 믿는다 — 브라우저가 같은 이름으로 보내 온 건 지운다
  const headers = new Headers(req.headers);
  for (const h of Object.values(VIEWER_HEADERS)) headers.delete(h);
  const pass = () => NextResponse.next({ request: { headers } });

  if (PUBLIC.some((p) => under(pathname, p))) return pass();

  // 읽기 전용 API 토큰 — 요약 경로의 GET 만. 토큰을 보냈는데 틀리면 로그인으로 넘기지 않고 바로 401
  if (req.headers.get('authorization')) {
    const readable = req.method === 'GET' && TOKEN_READ_PATHS.some((p) => under(pathname, p));
    const who = readable ? await apiTokenUser(req) : null;
    if (who) {
      console.log(`[dash api] ${who} → ${pathname}`);
      return pass();
    }
    if (isApi(pathname)) {
      return NextResponse.json(
        { success: false, error: readable ? '토큰이 맞지 않습니다' : '이 경로는 토큰으로 열 수 없습니다 — 조회용 요약 경로만 됩니다' },
        { status: readable ? 401 : 403 },
      );
    }
  }

  const raw = req.cookies.get(COOKIE_NAME)?.value;
  const session = await readSession(raw);
  // 예전 형식 쿠키(비밀번호 하나로 들어오던 때)는 지우고 다시 로그인하게 한다
  if (!session) return raw ? endSession(req, 'again') : toLogin(req);

  const checked = await checkSession(session);
  if (checked.end) return endSession(req, checked.end);
  const { claims, refresh } = checked;

  // 관리자(마스터)는 DASH_ADMINS 명단으로 요청마다 정한다 — 공용 계정(r: 'm')이라고 관리자가 되지 않는다
  const shared = claims.r === 'm';
  const admin = isAdmin(claims.u);
  const viewer = {
    id: claims.u,
    role: admin ? 'master' : 'staff',
    shared,
    allow: admin || shared || !Array.isArray(claims.a) ? null : claims.a,
    mustChange: !shared && Boolean(claims.mc),
    name: claims.n || '',
  };

  const finish = (res) => {
    if (refresh && !OWN_COOKIE.includes(pathname)) {
      return sign(claims).then((t) => (res.cookies.set(COOKIE_NAME, t, cookieOptions()), res));
    }
    return res;
  };

  // 첫 로그인(초기 비밀번호) — 비밀번호를 바꾸기 전에는 바꾸는 화면만 연다
  if (viewer.mustChange && !MUST_CHANGE_PATHS.some((p) => under(pathname, p))) {
    if (isApi(pathname)) {
      return finish(NextResponse.json({ success: false, error: '비밀번호를 먼저 바꿔 주세요.', mustChange: true }, { status: 403 }));
    }
    const url = req.nextUrl.clone();
    url.pathname = '/account/password';
    url.search = '';
    return finish(NextResponse.redirect(url));
  }

  // 보이는 항목 — 숨긴 화면은 주소를 직접 쳐도, API 를 바로 불러도 막는다
  const limited = viewer.role !== 'master' && viewer.allow !== null;
  if (!canAccess(viewer, pathname) || (limited && sneaky(pathname))) {
    const masterOnly = ruleFor(pathname) === 'master';
    console.log(`[dash auth] ${viewer.id} 막음 → ${pathname}`);
    if (isApi(pathname)) {
      return finish(NextResponse.json(
        { success: false, error: masterOnly ? '관리자만 쓸 수 있습니다.' : '볼 수 있는 항목이 아닙니다 — 관리자에게 요청하세요.' },
        { status: 403 },
      ));
    }
    const url = req.nextUrl.clone();
    url.pathname = '/';
    url.search = `?denied=${encodeURIComponent(pathname)}`;
    return finish(NextResponse.redirect(url));
  }

  headers.set(VIEWER_HEADERS.id, viewer.id);
  headers.set(VIEWER_HEADERS.role, viewer.role);
  headers.set(VIEWER_HEADERS.allow, viewer.allow === null ? '*' : JSON.stringify(viewer.allow));
  headers.set(VIEWER_HEADERS.name, encodeURIComponent(viewer.name));
  headers.set(VIEWER_HEADERS.mustChange, viewer.mustChange ? '1' : '0');
  headers.set(VIEWER_HEADERS.shared, viewer.shared ? '1' : '0');
  return finish(pass());
}

export const config = {
  // 이미지·아이콘 같은 정적 파일은 게이트에서 빼둔다.
  // 로그인 화면의 로고도 이 경로로 오는데, 막아 두면 로그인 전에는 이미지 요청이
  // /login 으로 튕겨 로고가 깨진 채로 보인다.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\.(?:png|jpg|jpeg|gif|svg|webp|ico|woff2?)$).*)'],
};
