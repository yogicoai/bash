import { redirect } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { getViewer } from '@/lib/viewer';
import AccountsAdmin from './AccountsAdmin';

export const metadata = { title: '계정 관리 · 요기코퍼레이션' };

/** 계정 관리 — 관리자(마스터 = DASH_ADMINS) 전용(proxy 가 먼저 막고, 여기서 한 번 더 본다) */
export default async function AccountsPage() {
  const v = await getViewer();
  if (v?.role !== 'master') redirect('/');

  return (
    <PageShell
      title="계정 관리"
      desc="직원 아이디(Flow 기준) 발급 · 비밀번호 초기화 · 사람마다 보이는 항목 정하기"
    >
      <AccountsAdmin me={v.id} />
    </PageShell>
  );
}
