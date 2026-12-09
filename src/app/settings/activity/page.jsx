import { redirect } from 'next/navigation';
import PageShell from '@/components/PageShell';
import { getViewer } from '@/lib/viewer';
import ActivityAdmin from './ActivityAdmin';

export const metadata = { title: '접속 기록 · 요기코퍼레이션' };

/** 접속 기록 — 관리자(마스터 = DASH_ADMINS) 전용. proxy 가 먼저 막고, 여기서 한 번 더 본다 */
export default async function ActivityPage() {
  const v = await getViewer();
  if (v?.role !== 'master') redirect('/');

  return (
    <PageShell title="접속 기록" desc="직원별 · 날짜별로 어떤 화면과 항목을 열었는지">
      <ActivityAdmin />
    </PageShell>
  );
}
