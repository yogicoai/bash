import { dbConfigured } from '@/lib/db';
import { normId } from '@/lib/accounts';
import { cleanRange, readActivity } from '@/lib/activity';
import { requireMaster } from '@/lib/viewer';

/**
 * 접속 기록 (관리자 = DASH_ADMINS 전용) — proxy 가 한 번 막고, 여기서 쿠키와 계정을 다시 확인한다.
 *   GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&u=아이디
 *       기간 기본은 오늘까지 7일, 한 번에 92일까지. u 를 주면 그 사람만.
 *       → { people, items, events, days, total, capped, keepDays } (lib/activity.js readActivity)
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

export async function GET(req) {
  if (!(await requireMaster())) return fail('관리자만 쓸 수 있습니다.', 403);
  if (!dbConfigured()) return fail('저장소(MONGODB_URI)가 설정되지 않아 접속 기록이 없습니다.', 503);

  const sp = new URL(req.url).searchParams;
  const range = cleanRange(sp.get('from'), sp.get('to'));
  if (range.error) return fail(range.error);
  const u = normId(sp.get('u')) || null;

  try {
    return Response.json({ success: true, ...(await readActivity({ ...range, u })) });
  } catch (e) {
    console.error('[dash activity] 읽기 실패', e?.message);
    return fail('저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
  }
}

export const dynamic = 'force-dynamic';
