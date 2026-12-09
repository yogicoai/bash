'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import Sidebar from './Sidebar';
import ActivityTracker from './ActivityTracker';
import { EmbedProvider } from './EmbedModal';
import { ViewModeProvider, useViewMode } from './ViewMode';

/** 셸(사이드바) 없이 카드 하나만 그리는 화면 — 로그인, 비밀번호 변경 */
const BARE_PATHS = ['/login', '/account/password'];

function Frame({ children, viewer, groups }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { mode } = useViewMode();

  // 팝업(iframe) 안에서 열릴 때는 셸 없이 화면만
  if (params.get('bare') === '1') return <div className="bare">{children}</div>;

  // 한 페이지 모드에서는 홈만 쓰므로 사이드바를 감춘다
  const hideSidebar = mode === 'popup' && pathname === '/';

  return (
    <div className={`app ${hideSidebar ? 'app-solo' : ''}`}>
      {viewer && <ActivityTracker />}
      {!hideSidebar && <Sidebar viewer={viewer} groups={groups} />}
      <div className="app-main">{children}</div>
    </div>
  );
}

/**
 * viewer · groups — 레이아웃(서버)이 보는 사람과 그 사람에게 허락된 카드 목록을 넘긴다.
 * 사이드바가 GROUPS 를 직접 읽으면 숨긴 카드까지 보이므로 반드시 이걸 쓴다.
 */
export default function AppFrame({ children, initialMode, viewer, groups }) {
  const pathname = usePathname();
  if (BARE_PATHS.includes(pathname)) return children;

  return (
    <ViewModeProvider initialMode={initialMode}>
      <EmbedProvider>
        <Suspense fallback={<div className="app"><div className="app-main">{children}</div></div>}>
          <Frame viewer={viewer} groups={groups}>{children}</Frame>
        </Suspense>
      </EmbedProvider>
    </ViewModeProvider>
  );
}
