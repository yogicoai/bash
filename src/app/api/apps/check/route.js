import { appJson, appOf } from '@/lib/appTokens';
import { masterStamp } from '@/lib/session';
import { masterById, safeEqual } from '@/lib/users';
import { dbConfigured } from '@/lib/db';
import { normId } from '@/lib/accounts';
import { lookupAccount } from '@/lib/accountCheck';

/**
 * 다른 사내 앱의 세션 확인 — POST /api/apps/check (앱 서버만 부른다, Authorization: Bearer <앱 토큰>)
 *   보내는 것  { id, ver }    ver 는 /api/apps/login 이 줬던 값
 *   받는 것    { success, valid, why, name }
 *     valid false 면 앱은 세션을 끊고 다시 로그인하게 한다.
 *     why  changed(비밀번호 변경·초기화) · off(사용 중지) · gone(계정 삭제)
 * 저장소가 안 되면 503 — 앱은 그동안 원래 세션으로 계속 가고 나중에 다시 묻는다(대시보드 proxy 와 같은 방식).
 */
export async function POST(req) {
  const who = await appOf(req);
  if (who.error) return appJson({ success: false, error: who.error, code: who.code }, who.status);

  const body = await req.json().catch(() => null);
  const id = normId(body?.id);
  const ver = String(body?.ver ?? '');
  if (!id || !ver) return appJson({ success: false, error: '잘못된 요청' }, 400);

  const no = (why) => appJson({ success: true, valid: false, why });
  const master = masterById(id);

  if (master || ver.startsWith('m:')) {
    // 마스터 — 환경변수 비밀번호가 그대로인지. 마스터 아이디를 직원 ver 로(또는 그 반대로) 물으면 끊는다.
    // 공용 계정 로그인 종료(12/14) — 다른 앱에 남은 공용 세션도 끊는다
    return no('off');
    const ok = safeEqual(ver, `m:${await masterStamp(master.id, master.secret)}`);
    return ok ? appJson({ success: true, valid: true, name: '' }) : no('changed');
  }

  if (!dbConfigured()) return appJson({ success: false, error: '계정 저장소가 연결되지 않았습니다' }, 503);
  let acc;
  try {
    acc = await lookupAccount(id);
  } catch (e) {
    console.warn('[dash apps] 계정 저장소 확인 실패:', e?.message);
    return appJson({ success: false, error: '계정 저장소를 확인하지 못했습니다' }, 503);
  }
  if (!acc) return no('gone');
  if (acc.active === false) return no('off');
  if (acc.mustChange || ver !== `s:${acc.sv || 1}`) return no('changed');
  return appJson({ success: true, valid: true, name: acc.name || '' });
}
