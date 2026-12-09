import { after } from 'next/server';
import { dbConfigured } from '@/lib/db';
import { logActivity, resolveEvent } from '@/lib/activity';
import { getViewer, sameOrigin } from '@/lib/viewer';

/**
 * 접속 기록 남기기 — 브라우저(lib/track.js)가 화면 이동·항목 열기 때 부른다.
 *   POST { type: 'page', path } | { type: 'open', key, href } | { type: 'link', href }
 * 누가 열었는지는 보낸 값이 아니라 proxy 가 확인한 로그인(getViewer)으로 정한다 — 남의 이름으로 못 남긴다.
 * 저장은 응답을 보낸 뒤에 한다(after) — 화면이 기록 때문에 기다리지 않게. 실패해도 화면에는 알리지 않는다.
 *
 * 한 사람이 1분에 PER_MIN 건을 넘게 보내면 그 뒤는 버린다(서버 인스턴스마다 센다) — 고장 난 화면이나
 * 장난으로 기록이 쌓이는 것을 막는다. 사람이 누르는 속도로는 닿지 않는다.
 */
const PER_MIN = 60;
const recent = new Map(); // 아이디 → { start, n }

function tooMany(id) {
  const now = Date.now();
  const r = recent.get(id);
  if (!r || now - r.start > 60_000) {
    recent.set(id, { start: now, n: 1 });
    if (recent.size > 1000) recent.delete(recent.keys().next().value);
    return false;
  }
  r.n += 1;
  return r.n > PER_MIN;
}

const none = (status = 204) => new Response(null, { status });

export async function POST(req) {
  if (!sameOrigin(req)) return none(403);
  const v = await getViewer();
  if (!v) return none(401);
  if (!dbConfigured()) return none();

  const body = await req.json().catch(() => null);
  const ev = resolveEvent(body);
  if (!ev) return none(400);
  if (tooMany(v.id)) return none(429);

  after(() =>
    logActivity({ id: v.id, name: v.name, shared: v.shared }, ev).catch((e) =>
      console.warn('[dash activity] 기록 실패', e?.message)));
  return none();
}

export const dynamic = 'force-dynamic';
