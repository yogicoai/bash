import { dbConfigured } from '@/lib/db';
import { clearFails, deleteAccount, normId, resetPassword, setActive, setAllow, updateProfile } from '@/lib/accounts';
import { requireMaster, sameOrigin } from '@/lib/viewer';

/**
 * 직원 한 명 (관리자 = DASH_ADMINS 전용)
 *   PATCH  { action: 'reset' | 'unlock' | 'activate' | 'deactivate' }
 *          { name, title, dept }  이름·직급·부서 고치기
 *          { allow }           보이는 항목 (null = 전체)
 *   DELETE 계정 지우기
 */
const fail = (error, status = 400) => Response.json({ success: false, error }, { status });

async function guard(req) {
  if (!sameOrigin(req)) return { blocked: fail('잘못된 요청', 403) };
  const m = await requireMaster();
  if (!m) return { blocked: fail('관리자만 쓸 수 있습니다.', 403) };
  if (!dbConfigured()) return { blocked: fail('계정 저장소(MONGODB_URI)가 설정되지 않았습니다.', 503) };
  return { me: m.u };
}

/**
 * 관리자는 직원 계정이라 이 목록에 본인도 있다 — 본인을 끄거나 지우거나 초기화하면
 * 그 자리에서 관리 화면에서 쫓겨나므로 막는다(본인 비밀번호는 왼쪽 아래 이름을 눌러 바꾼다).
 */
const SELF_BLOCK = {
  reset: '본인 비밀번호는 왼쪽 아래 이름을 눌러 바꿔 주세요.',
  deactivate: '본인 계정은 사용 중지할 수 없습니다 — 다른 관리자에게 요청하세요.',
  delete: '본인 계정은 지울 수 없습니다 — 다른 관리자에게 요청하세요.',
};

const idOf = async (params) => {
  const raw = (await params).id || '';
  try { return decodeURIComponent(raw); } catch { return raw; }
};

export async function PATCH(req, { params }) {
  const { blocked, me } = await guard(req);
  if (blocked) return blocked;
  const id = await idOf(params);
  const body = await req.json().catch(() => null);
  if (!body) return fail('잘못된 요청');
  if (normId(id) === me && SELF_BLOCK[body.action]) return fail(SELF_BLOCK[body.action]);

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
  const { blocked, me } = await guard(req);
  if (blocked) return blocked;
  const id = await idOf(params);
  if (normId(id) === me) return fail(SELF_BLOCK.delete);
  try {
    return (await deleteAccount(id)) ? Response.json({ success: true }) : fail('없는 계정입니다.', 404);
  } catch (e) {
    console.error('[dash admin] 계정 저장소 오류', e?.message);
    return fail('계정 저장소에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.', 503);
  }
}

export const dynamic = 'force-dynamic';
