/**
 * 접속 기록 보내기 (브라우저) — 서버 쪽은 app/api/opened · lib/activity.js.
 *   track({ type: 'page', path })          dash 안 화면 이동 (components/ActivityTracker)
 *   trackOpen(item)                        팝업으로 연 항목 (components/EmbedModal 의 open)
 *   track({ type: 'link', href })          바깥 주소 링크 (ActivityTracker 가 클릭을 한곳에서 받는다)
 * 기록 때문에 화면이 늦어지거나 깨지면 안 되므로 결과는 기다리지 않고 오류도 삼킨다.
 * keepalive — 링크를 눌러 페이지를 떠나는 순간에도 요청이 끝까지 간다.
 */
let last = { sig: '', at: 0 };

export function track(ev) {
  if (typeof window === 'undefined') return;
  const sig = JSON.stringify(ev);
  const now = Date.now();
  // 같은 것을 2초 안에 또 보내지 않는다 — 개발 모드의 두 번 실행, 두 번 클릭
  if (sig === last.sig && now - last.at < 2000) return;
  last = { sig, at: now };
  try {
    fetch('/api/opened', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: sig }).catch(() => {});
  } catch { /* 기록은 못 남겨도 화면은 그대로 */ }
}

export const trackOpen = (item) => track({ type: 'open', key: item?.key || item?.slug || '', href: item?.href || '' });
