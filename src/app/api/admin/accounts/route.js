import { dbConfigured, storeInfo } from '@/lib/db';
import { createAccounts, initialPassword, listAccounts, listPending, setAllow } from '@/lib/accounts';
import { adminIds, listUsers } from '@/lib/users';
import { requireMaster, sameOrigin } from '@/lib/viewer';

/**
 * 계정 관리 (관리자 = DASH_ADMINS 전용) — proxy 가 한 번 막고, 여기서 쿠키와 계정을 직접 다시 확인한다.
 *   GET    직원 전체 목록 + 아이디 입력 대기 명단 + 저장 위치(서버·DB 이름)
 *          + shared(공용 계정 아이디) · admins(관리자 아이디)
 *   POST   추가 { accounts: [{ id, name, title, dept, pid? }] } — 한 명이든 여러 명이든.
 *          pid(대기 명단 줄)를 같이 보내면 계정이 만들어진 줄은 명단에서 빠진다.
 *   PATCH  보이는 항목 일괄 { ids: [...], allow: null | [키…] }
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

async function guard(req, write) {
  if (write && !sameOrigin(req)) return fail('잘못된 요청', 403);
  const m = await requireMaster();
  if (!m) return fail('관리자만 쓸 수 있습니다.', 403);
  if (!dbConfigured()) return fail('계정 저장소(MONGODB_URI)가 설정되지 않았습니다 — Vercel 환경변수에 넣고 다시 배포하세요.', 503);
  return m;
}

const storeError = (e) => {
  console.error('[dash admin] 계정 저장소 오류', e?.message);
  return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
};

export async function GET(req) {
  const m = await requireMaster();
  if (!m) return fail('관리자만 쓸 수 있습니다.', 403);
  const shared = listUsers().map((u) => u.id);
  const admins = adminIds();
  if (!dbConfigured()) return Response.json({ success: true, dbReady: false, accounts: [], pending: [], shared, admins });
  try {
    const [accounts, pending] = await Promise.all([listAccounts(), listPending()]);
    return Response.json({ success: true, dbReady: true, accounts, pending, shared, admins, initial: initialPassword(), store: storeInfo() });
  } catch (e) {
    return storeError(e);
  }
}

export async function POST(req) {
  const m = await guard(req, true);
  if (m instanceof Response) return m;
  const body = await req.json().catch(() => null);
  const rows = Array.isArray(body?.accounts) ? body.accounts.slice(0, 500) : null;
  if (!rows?.length) return fail('추가할 계정이 없습니다.');
  try {
    return Response.json({ success: true, ...(await createAccounts(rows, m.u)) });
  } catch (e) {
    return storeError(e);
  }
}

export async function PATCH(req) {
  const m = await guard(req, true);
  if (m instanceof Response) return m;
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.ids) || !body.ids.length) return fail('바꿀 사람을 골라 주세요.');
  if (body.allow !== null && !Array.isArray(body.allow)) return fail('보이는 항목이 잘못되었습니다.');
  try {
    return Response.json({ success: true, updated: await setAllow(body.ids, body.allow) });
  } catch (e) {
    return storeError(e);
  }
}

export const dynamic = 'force-dynamic';
