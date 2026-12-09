'use client';

import Link from 'next/link';
import { useViewMode } from './ViewMode';
import { ADMIN_LINKS } from './Sidebar';

/**
 * 홈 머리의 계정 자리 — 한 페이지 모드에서는 홈에 사이드바가 없어서
 * 로그아웃·비밀번호 변경·(관리자) 계정 관리·접속 기록으로 갈 길이 따로 있어야 한다.
 * 내비게이션 모드에서는 사이드바 아래에 같은 것이 있으므로 그리지 않는다.
 */
export default function AccountChip({ viewer }) {
  const { mode } = useViewMode();
  if (!viewer || mode !== 'popup') return null;

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  }

  return (
    <div className="acct-chip">
      {viewer.role === 'master' &&
        ADMIN_LINKS.map((l) => (
          <Link key={l.href} href={l.href} className="btn btn-sm">{l.icon} {l.name}</Link>
        ))}
      {viewer.shared ? (
        <span className="acct-name" title={`${viewer.id} — 공용 계정`}>{viewer.id} · 공용</span>
      ) : (
        <Link href="/account/password" className="acct-name" title={`${viewer.id} · 눌러서 비밀번호 변경`}>
          {viewer.name || viewer.id}
        </Link>
      )}
      <button type="button" className="btn btn-sm" onClick={logout}>로그아웃</button>
    </div>
  );
}
