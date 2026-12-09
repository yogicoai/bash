import { dbConfigured } from '@/lib/db';
import { addPending, removePending } from '@/lib/accounts';
import { requireMaster, sameOrigin } from '@/lib/viewer';

/**
 * 아이디 입력 대기 명단 (관리자 = DASH_ADMINS 전용) — 이름·직급·부서만 있고 아직 아이디가 없는 사람들.
 *   POST    { rows: [{ name, title, dept }] }  명단에 넣기 (같은 사람은 두 번 들어가지 않는다)
 *   DELETE  { pids: [...] }                    명단에서 빼기
 * 아이디를 채워 계정을 만드는 건 POST /api/admin/accounts { accounts: [{ id, …, pid }] } — 만들어지면 명단에서 빠진다.
 * 목록은 GET /api/admin/accounts 의 pending 으로 같이 내려간다.
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

async function guard(req) {
  if (!sameOrigin(req)) return fail('잘못된 요청', 403);
  const m = await requireMaster();
  if (!m) return fail('관리자만 쓸 수 있습니다.', 403);
  if (!dbConfigured()) return fail('계정 저장소(MONGODB_URI)가 설정되지 않았습니다.', 503);
  return m;
}

const storeError = (e) => {
  console.error('[dash admin] 계정 저장소 오류', e?.message);
  return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
};

export async function POST(req) {
  const m = await guard(req);
  if (m instanceof Response) return m;
  const body = await req.json().catch(() => null);
  const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 500) : null;
  if (!rows?.length) return fail('넣을 사람이 없습니다.');
  try {
    return Response.json({ success: true, ...(await addPending(rows, m.u)) });
  } catch (e) {
    return storeError(e);
  }
}

export async function DELETE(req) {
  const m = await guard(req);
  if (m instanceof Response) return m;
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.pids) || !body.pids.length) return fail('뺄 사람을 골라 주세요.');
  try {
    return Response.json({ success: true, removed: await removePending(body.pids) });
  } catch (e) {
    return storeError(e);
  }
}

export const dynamic = 'force-dynamic';
