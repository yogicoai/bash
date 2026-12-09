/**
 * 공용 계정(환경변수 계정) — DB 없이 환경변수로만. (직원 계정은 lib/accounts.js, 저장소에 있다)
 * 세션에는 r: 'm' 으로 들어간다. 늘 전체 항목을 보고, 저장소(MongoDB)가 끊겨도 들어올 수 있다.
 *
 * ⚠ 2026-12-09 부터 공용 계정은 관리자가 아니다 — 계정 관리·접속 기록은 아래 DASH_ADMINS 에
 *   적은 아이디만 쓴다(isAdmin). 공용 비밀번호를 아는 사람이 남의 비밀번호를 초기화하거나
 *   항목 제한을 풀지 못하게 하려는 것이다.
 *
 * DASH_USERS 형식 (쉼표 또는 줄바꿈으로 구분):
 *   yogico:비밀번호, 홍길동:sha256:9f86d0818...
 *
 * 비밀번호는 평문 또는 `sha256:<hex>` 를 쓴다.
 * 해시값은 `npm run hash -- <비밀번호>` 로 만든다.
 *
 * 계정을 지우려면 DASH_USERS 에서 그 줄만 빼면 된다(= 즉시 철회).
 * DASH_USERS 가 비어 있으면 DASH_PASSWORD 하나로 'yogibo' 공용 계정이 된다.
 * 비밀번호를 바꾸면 그 전 비밀번호로 들어와 있던 공용 계정 세션은 전부 끊긴다(session.js masterStamp).
 *
 * ⚠ 둘 다 있으면 DASH_USERS 가 이긴다 — DASH_PASSWORD 는 아예 보지 않는다.
 *   배포 환경에 DASH_USERS 가 남아 있으면 DASH_PASSWORD 를 아무리 바꿔도
 *   로그인이 되지 않는다(실제로 겪었다). 단일 비밀번호로 쓸 거라면
 *   DASH_USERS 를 지워야 한다.
 */

const LEGACY_ID = 'yogibo';

/** "id:secret, id:secret" → [{ id, secret }] — 아이디는 소문자로 맞춘다 */
export function listUsers() {
  const raw = process.env.DASH_USERS;
  if (raw && raw.trim()) {
    return raw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => {
        const i = entry.indexOf(':');
        if (i < 1) return null;
        return { id: entry.slice(0, i).trim().toLowerCase(), secret: entry.slice(i + 1).trim() };
      })
      .filter((u) => u && u.id && u.secret);
  }

  // 폴백 — 예전 단일 비밀번호 설정을 그대로 쓸 수 있게
  const legacy = process.env.DASH_PASSWORD;
  return legacy ? [{ id: LEGACY_ID, secret: legacy }] : [];
}

/** 공용(환경변수) 계정 아이디면 { id, secret }, 아니면 null */
export function masterById(id) {
  const wanted = String(id || '').trim().toLowerCase();
  return (wanted && listUsers().find((u) => u.id === wanted)) || null;
}

/**
 * 관리자(화면에서는 "마스터") — 계정 관리 · 접속 기록을 쓰는 사람.
 *   DASH_ADMINS = "아이디@yogico.kr, 아이디@yogico.kr"   (아이디를 쉼표·줄바꿈으로)
 * 보통 직원 계정 아이디를 적는다. 그 사람은 늘 전체 항목을 본다.
 * 비어 있으면 관리자가 없다 — 계정 관리 화면이 아무에게도 안 열린다(공용 계정에 넘기지 않는다).
 * 명단은 공개 저장소에 두지 않으려고 코드가 아니라 환경변수에 둔다.
 * 빼면 다음 요청부터 바로 관리 화면이 막힌다(세션에 적어 두지 않고 요청마다 본다).
 */
export function adminIds() {
  return String(process.env.DASH_ADMINS || '')
    .split(/[\n,]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdmin(id) {
  const wanted = String(id || '').trim().toLowerCase();
  return Boolean(wanted) && adminIds().includes(wanted);
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 길이 차이로 정보가 새지 않도록 상수시간 비교 */
export function safeEqual(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length, 1);
  for (let i = 0; i < n; i++) diff |= x.charCodeAt(i % (x.length || 1)) ^ y.charCodeAt(i % (y.length || 1));
  return diff === 0;
}

/** 공용(환경변수) 계정 비밀번호 확인 — 성공 시 { id, secret }, 실패 시 null */
export async function verifyUser(id, password) {
  const user = masterById(id);

  // 아이디가 없어도 비교 비용을 비슷하게 유지해 계정 존재 여부가 드러나지 않게 한다
  const target = user ? user.secret : 'sha256:0000000000000000000000000000000000000000000000000000000000000000';

  let ok;
  if (target.startsWith('sha256:')) ok = safeEqual(await sha256Hex(String(password ?? '')), target.slice(7).toLowerCase());
  else ok = safeEqual(password, target);

  return user && ok ? user : null;
}
