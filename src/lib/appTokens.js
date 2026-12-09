/**
 * 다른 사내 앱이 대시보드 계정으로 로그인시킬 때 쓰는 앱 토큰 (2026-12-09, imgCreate 부터).
 *
 *   DASH_APP_TOKENS = "이름:토큰, 이름:토큰"     토큰은 32자 이상
 *
 * 앱 서버가 `Authorization: Bearer <토큰>` 으로 /api/apps/login · /api/apps/check 를 부른다.
 * 서버끼리만 쓰는 값이라 브라우저에는 내려가지 않는다. 앱마다 따로 발급해야 한 곳만 끊을 수 있다.
 * 토큰은 해시로만 비교하고 로그에는 이름만 남긴다. 하나도 없으면 /api/apps/* 는 닫혀 있다(503).
 */

const enc = new TextEncoder();
const sha256hex = async (s) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

let cached = null; // { raw, list: [{ name, hash }] }

async function appTokens() {
  const raw = String(process.env.DASH_APP_TOKENS || '');
  if (cached && cached.raw === raw) return cached.list;
  const rows = raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const list = (await Promise.all(rows.map(async (s) => {
    const i = s.indexOf(':');
    const name = i > 0 ? s.slice(0, i).trim() : '';
    const token = i > 0 ? s.slice(i + 1).trim() : '';
    return name && token.length >= 32 ? { name, hash: await sha256hex(token) } : null;
  }))).filter(Boolean);
  cached = { raw, list };
  return list;
}

/**
 * 요청을 보낸 앱 — { app: 이름 } · 토큰이 없거나 틀리면 { error, status }.
 * 앱 쪽이 "비밀번호가 틀렸다"와 "앱 설정이 틀렸다"를 구분할 수 있게 code 를 붙인다.
 */
export async function appOf(req) {
  const list = await appTokens();
  if (!list.length) return { error: '앱 로그인이 꺼져 있습니다 (DASH_APP_TOKENS 미설정)', status: 503, code: 'app_off' };
  const m = /^Bearer\s+(.+)$/i.exec((req.headers.get('authorization') || '').trim());
  const hash = m ? await sha256hex(m[1].trim()) : null;
  const hit = hash && list.find((t) => t.hash === hash);
  return hit ? { app: hit.name } : { error: '앱 토큰이 맞지 않습니다', status: 401, code: 'app_token' };
}

/** 앱 API 응답 — 앱이 대시보드의 답인지(로그인 화면 같은 엉뚱한 응답이 아닌지) 알아보게 dashApps 를 붙인다 */
export const appJson = (body, status = 200) => Response.json({ dashApps: 1, ...body }, { status });
