import { dbConfigured } from '@/lib/db';
import { clearFails, deleteAccount, resetPassword, setActive, setAllow, updateProfile } from '@/lib/accounts';
import { requireMaster, sameOrigin } from '@/lib/viewer';

/**
 * 직원 한 명 (마스터 전용)
 *   PATCH  { action: 'reset' | 'unlock' | 'activate' | 'deactivate' }
 *          { name, title, dept }  이름·직급·부서 고치기
 *          { allow }           보이는 항목 (null = 전체)
 *   DELETE 계정 지우기
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

async function guard(req) {
  if (!sameOrigin(req)) return fail('잘못된 요청', 403);
  if (!(await requireMaster())) return fail('관리자만 쓸 수 있습니다.', 403);
  if (!dbConfigured()) return fail('계정 저장소(MONGODB_URI)가 설정되지 않았습니다.', 503);
  return null;
}

const idOf = async (params) => {
  const raw = (await params).id || '';
  try { return decodeURIComponent(raw); } catch { return raw; }
};

export async function PATCH(req, { params }) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  const id = await idOf(params);
  const body = await req.json().catch(() => null);
  if (!body) return fail('잘못된 요청');

  try {
    let ok;
    switch (body.action) {
      case 'reset': ok = await resetPassword(id); break;
      case 'unlock': await clearFails(id); ok = true; break;
      case 'activate': ok = await setActive(id, true); break;
      case 'deactivate': ok = await setActive(id, false); break;
      case undefined:
        if ('allow' in body) {
          if (body.allow !== null && !Array.isArray(body.allow)) return fail('보이는 항목이 잘못되었습니다.');
          ok = (await setAllow([id], body.allow)) > 0;
        } else if ('name' in body || 'title' in body || 'dept' in body) {
          ok = await updateProfile(id, { name: body.name, title: body.title, dept: body.dept });
        } else return fail('바꿀 내용이 없습니다.');
        break;
      default: return fail('알 수 없는 작업입니다.');
    }
    return ok ? Response.json({ success: true }) : fail('없는 계정입니다.', 404);
  } catch (e) {
    console.error('[dash admin] 계정 저장소 오류', e?.message);
    return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
  }
}

export async function DELETE(req, { params }) {
  const blocked = await guard(req);
  if (blocked) return blocked;
  try {
    return (await deleteAccount(await idOf(params))) ? Response.json({ success: true }) : fail('없는 계정입니다.', 404);
  } catch (e) {
    console.error('[dash admin] 계정 저장소 오류', e?.message);
    return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
  }
}

export const dynamic = 'force-dynamic';
