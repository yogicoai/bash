import { appJson, appOf } from '@/lib/appTokens';
import { listAccounts } from '@/lib/accounts';

/**
 * 다른 사내 앱이 직원 명단을 맞출 때 — POST /api/apps/accounts (앱 서버만, Authorization: Bearer <앱 토큰>)
 *   받는 것  { success, accounts: [{ id, name, title, dept, active }] }
 * 비밀번호 · 잠금 · 보이는 항목 같은 값은 주지 않는다. 읽기만 한다.
 */
export async function POST(req) {
  const who = await appOf(req);
  if (who.error) return appJson({ success: false, error: who.error, code: who.code }, who.status);
  try {
    const list = await listAccounts();
    const accounts = list.map(({ id, name, title, dept, active }) => ({ id, name, title, dept, active }));
    return appJson({ success: true, accounts });
  } catch {
    return appJson({ success: false, error: '계정 저장소를 확인하지 못했습니다' }, 503);
  }
}
