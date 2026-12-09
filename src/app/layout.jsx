import { cookies } from 'next/headers';
import './globals.css';
import AppFrame from '@/components/AppFrame';
import { THEME_KEY, VIEW_KEY, normalizeMode, normalizeTheme } from '@/lib/prefs';
import { visibleGroups } from '@/lib/permissions';
import { getViewer, viewerProps } from '@/lib/viewer';

export const metadata = {
  title: '요기코퍼레이션',
  description: '오프라인·영업·온라인·마케팅·B2B·CS 대시보드 단일 진입점',
};

export default async function RootLayout({ children }) {
  // 저장된 선택을 서버에서 미리 읽는다 — 첫 프레임부터 그 사람 화면으로 그린다
  const jar = await cookies();
  const theme = normalizeTheme(jar.get(THEME_KEY)?.value);
  const mode = normalizeMode(jar.get(VIEW_KEY)?.value);

  // 사이드바도 그 사람에게 허락된 카드만 — 목록을 서버에서 걸러 넘긴다
  const viewer = await getViewer();
  const groups = viewer ? visibleGroups(viewer) : [];

  return (
    <html lang="ko" data-theme={theme}>
      <head>
        <link
          rel="stylesheet"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable.min.css"
        />
      </head>
      <body>
        <AppFrame initialMode={mode} viewer={viewerProps(viewer)} groups={groups}>
          {children}
        </AppFrame>
      </body>
    </html>
  );
}
