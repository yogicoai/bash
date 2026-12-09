import DashCard from '@/components/DashCard';
import { ViewModeToggle } from '@/components/ViewMode';
import { ThemeToggle } from '@/components/Theme';
import HubSummary from '@/components/HubSummary';
import TargetProgress from '@/components/TargetProgress';
import TodayWatch from '@/components/TodayWatch';
import DailyMonitoring from '@/components/DailyMonitoring';
import AccountChip from '@/components/AccountChip';
import { can, visibleGroups } from '@/lib/permissions';
import { getViewer, viewerProps } from '@/lib/viewer';

export default async function HomePage({ searchParams }) {
  // 사람마다 보이는 항목이 다르다 — 허락된 위젯과 카드만 그린다(lib/permissions.js)
  const viewer = await getViewer();
  const show = (key) => can(viewer, key);
  const groups = visibleGroups(viewer);

  // 숨긴 화면 주소로 들어왔다가 proxy 에 막혀 돌아온 경우
  const sp = await searchParams;
  const denied = typeof sp?.denied === 'string' && sp.denied.startsWith('/') && sp.denied.length < 200 ? sp.denied : null;

  // 진행률 — links.js의 status를 바꾸면 여기도 따라 움직인다.
  const inDash = groups.flatMap((g) => g.items).filter((i) => i.status !== 'external');
  const done = inDash.filter((i) => i.status === 'ready').length;
  const anyWidget = ['home-daily', 'home-watch', 'home-target', 'home-sales', 'home-ads'].some(show);

  return (
    <main className="shell">
      <header className="page-head">
        <div>
          <div className="page-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="YOGI CORPORATION" className="page-logo" />
            {/* 로고가 이름을 대신하므로 화면에는 감춘다 — 읽기 프로그램·탭 제목용으로만 남긴다 */}
            <h1 className="sr-only">통합 대시보드</h1>
          </div>
          <p>오프라인·영업·온라인·마케팅·B2B·CS 데이터를 한곳에서</p>
        </div>
        <div className="actions">
          <ViewModeToggle />
          <ThemeToggle />
          {inDash.length > 0 && <span className="badge">dash 화면 {done} / {inDash.length}</span>}
          <AccountChip viewer={viewerProps(viewer)} />
        </div>
      </header>

      {denied && (
        <div className="warn-banner">
          <b>{denied}</b> 화면은 이 계정에 열려 있지 않습니다 — 필요하면 관리자에게 요청하세요.
        </div>
      )}

      {/* 맨 위 — 접힌 일일 모니터링(누르면 전날 데이터 전체가 펼쳐진다 · 메일과 같은 화면) */}
      {show('home-daily') && <DailyMonitoring />}
      {/* 어제 기준 이상 신호를 먼저 — "오늘 챙길 것"의 목표 경보가 아래 목표 진행으로 이어진다 */}
      {show('home-watch') && <TodayWatch />}
      {show('home-target') && (
        <div id="target-progress">
          <TargetProgress />
        </div>
      )}
      {(show('home-sales') || show('home-ads')) && <HubSummary showSales={show('home-sales')} showAds={show('home-ads')} />}

      {groups.map((group) => (
        <section className="group" key={group.id}>
          <div className="group-head">
            <h2>
              {group.icon} {group.title}
            </h2>
            <p>{group.desc}</p>
          </div>
          <div className="grid">
            {group.items.map((item) => (
              <DashCard key={item.name} item={item} />
            ))}
          </div>
        </section>
      ))}

      {!anyWidget && groups.length === 0 && (
        <div className="state">
          <div className="state-icon">🔒</div>
          <div className="state-title">아직 볼 수 있는 항목이 없습니다</div>
          <p>관리자에게 필요한 화면을 열어 달라고 요청하세요.</p>
        </div>
      )}

      <p className="footnote">
        원천 API(realtime · offorder)는 브라우저에서 직접 호출하지 않습니다.
        모든 요청은 <code>/api/rt/*</code> · <code>/api/off/*</code> 서버사이드 프록시를 거칩니다.
      </p>
    </main>
  );
}
