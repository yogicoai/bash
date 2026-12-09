'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { track } from '@/lib/track';

/**
 * 접속 기록 — 셸(AppFrame)에 한 번만 둔다. 그리는 것은 없다.
 *   화면 이동  주소(경로)가 바뀔 때마다 한 줄
 *   바깥 링크  어느 컴포넌트의 <a> 든 dash 밖 주소를 누르면 한 줄(가운데 버튼 새 탭 포함)
 *              — 새 창 카드·홈 위젯 바로가기를 하나하나 고치지 않고 여기서 받는다.
 *              기록하지 않을 링크에는 data-notrack 을 단다(팝업의 "크게 열기" — 여는 순간 이미 남겼다).
 * 팝업 안(?bare=1)에서는 이 셸이 그려지지 않으므로, 카드로 연 dash 화면이 두 번 남지 않는다.
 */
export default function ActivityTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) track({ type: 'page', path: pathname });
  }, [pathname]);

  useEffect(() => {
    function onClick(e) {
      if (e.type === 'auxclick' && e.button !== 1) return;
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a || a.hasAttribute('data-notrack')) return;
      let url;
      try {
        url = new URL(a.href, window.location.href);
      } catch {
        return;
      }
      if (url.origin === window.location.origin || !/^https?:$/.test(url.protocol)) return;
      track({ type: 'link', href: url.href });
    }
    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('auxclick', onClick, true);
    };
  }, []);

  return null;
}
