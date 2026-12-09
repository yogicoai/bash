import { can } from '@/lib/permissions';
import { getViewer } from '@/lib/viewer';

/**
 * 화면별 비밀번호 조회.
 *
 * dash 로그인을 통과한 사람에게만 내려준다(proxy 가 이미 막고 있다).
 * 보이는 항목이 정해진 직원에게는 그 화면이 허락된 경우에만 내려준다 —
 * 카드만 숨기고 비밀번호는 주면 숨긴 의미가 없다.
 * 값은 SCREEN_PASSWORDS 환경변수에만 두고 클라이언트 번들에는 넣지 않는다.
 *
 *   SCREEN_PASSWORDS=offline-admin:1234, store-staff:5678
 *   (키는 links.js 의 slug)
 */
function table() {
  const raw = process.env.SCREEN_PASSWORDS || '';
  const map = {};
  for (const entry of raw.split(/[\n,]+/)) {
    const s = entry.trim();
    if (!s) continue;
    const i = s.indexOf(':');
    if (i < 1) continue;
    map[s.slice(0, i).trim()] = s.slice(i + 1).trim();
  }
  return map;
}

export async function GET(req) {
  const slug = new URL(req.url).searchParams.get('slug');
  if (!slug || !can(await getViewer(), slug)) return Response.json({ success: true, password: null });
  const pw = table()[slug];
  return Response.json({ success: true, password: pw || null });
}

export const dynamic = 'force-dynamic';
