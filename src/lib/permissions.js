/**
 * 직원별로 보이는 항목 — 무엇을 볼 수 있는지 한곳에서 정한다.
 *
 * 항목 키
 *   홈 위젯  home-daily · home-watch · home-target · home-sales · home-ads (아래 HOME_ITEMS)
 *   카드     links.js 의 item.key || item.slug
 *
 * 계정의 allow
 *   null       전체 — 앞으로 새로 생기는 카드까지 다 보인다(처음 발급할 때 기본값)
 *   [키, …]    고른 것만. 새 카드가 생겨도 관리자가 체크해 주기 전에는 안 보인다
 *   관리자(마스터)와 공용 계정은 항상 전체.
 *
 * 숨기기만 해서는 안 된다 — 주소를 직접 쳐서 들어오거나 API 를 바로 부를 수 있다.
 * 그래서 페이지·API 경로마다 어느 항목에 딸렸는지 아래 표로 정하고, proxy 가 요청마다 막는다.
 * ⚠ 화면에서 새 API 경로를 부르기 시작하면 아래 표에도 넣어야 한다.
 *   빠뜨리면 항목이 제한된 직원에게만 그 화면이 비어 보인다(전체 권한인 사람은 영향 없음).
 *
 * 이 파일은 서버(proxy·페이지)와 브라우저(계정 관리 화면)가 함께 쓴다 — 서버 전용 코드를 넣지 않는다.
 */
import { GROUPS } from './links';

/** 홈 위쪽 요약 영역 — 카드가 아니라 홈 화면에 바로 그려지는 것들 */
export const HOME_ITEMS = [
  { key: 'home-daily', name: '일일 모니터링', icon: '🗓️', desc: '홈 맨 위 접힌 일일 리포트 · /daily' },
  { key: 'home-watch', name: '오늘 챙길 것', icon: '🚨', desc: '어제 기준 이상 신호' },
  { key: 'home-target', name: '목표 진행', icon: '🎯', desc: '오프라인·온라인 월 목표 달성률' },
  { key: 'home-sales', name: '실시간 매출', icon: '💰', desc: '오프라인·자사몰·스마트스토어 오늘 매출 · 매장별 매출' },
  { key: 'home-ads', name: '실시간 광고', icon: '📢', desc: '오늘 광고비·클릭·장바구니' },
];

export const itemKey = (item) => item?.key || item?.slug || null;

/** 설정 화면에 그릴 전체 목록 — [{ id, title, icon, items: [{ key, name, icon, desc }] }] */
export const CATALOG = [
  { id: 'home', title: '홈 화면', icon: '🏠', items: HOME_ITEMS },
  ...GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
    icon: g.icon,
    items: g.items
      .filter((i) => itemKey(i))
      .map((i) => ({ key: itemKey(i), name: i.name, icon: i.icon, desc: i.desc })),
  })).filter((g) => g.items.length),
];

export const ALL_KEYS = CATALOG.flatMap((g) => g.items.map((i) => i.key));
const KNOWN = new Set(ALL_KEYS);

/** 저장 전에 정리 — 모르는 키는 버리고 중복을 없앤다. null(전체)은 그대로 */
export function cleanAllow(list) {
  if (list === null || list === undefined) return null;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(String).filter((k) => KNOWN.has(k)))];
}

/**
 * 보는 사람 — proxy 가 세션에서 만들어 요청 헤더로 넘긴다(lib/viewer.js).
 *   { id, name, role: 'master' | 'staff', shared, allow: null | [키…], mustChange }
 *   role 'master' 관리자(DASH_ADMINS, lib/users.js isAdmin) — 계정 관리·접속 기록, 늘 전체
 *   shared       공용(환경변수) 계정 yogibo — 늘 전체지만 관리자는 아니다
 */
export const isFull = (viewer) => Boolean(viewer) && (viewer.role === 'master' || viewer.shared || viewer.allow == null);

/** 이 항목을 볼 수 있나 */
export function can(viewer, key) {
  if (!viewer) return false;
  if (isFull(viewer)) return true;
  return Boolean(key) && viewer.allow.includes(key);
}

/** 볼 수 있는 카드만 남긴 GROUPS — 다 빠진 그룹은 통째로 뺀다 */
export function visibleGroups(viewer, groups = GROUPS) {
  if (isFull(viewer)) return groups;
  return groups
    .map((g) => ({ ...g, items: g.items.filter((i) => can(viewer, itemKey(i))) }))
    .filter((g) => g.items.length);
}

/* ─────────────── 경로 → 필요한 항목 ─────────────── */

const LOGIN = 'login'; // 로그인만 하면 된다
const MASTER = 'master'; // 관리자(마스터 = DASH_ADMINS)만
const FULL = 'full'; // 표에 없는 원본 경로 — 전체 권한인 사람만

/** 페이지 — 앞부분이 같으면 그 아래 주소까지 같은 규칙 */
const PAGE_RULES = [
  ['/settings', MASTER], // 계정 관리 · 접속 기록
  ['/account/password', LOGIN],
  ['/daily', ['home-daily']],
  ['/sales/today', ['home-sales']],
  ['/sales/analysis', ['sales-analysis']],
  ['/stock/warehouse', ['stock-warehouse']],
  ['/stock/center', ['center-stock']],
  ['/data', ['mcp-guide']],
];

/**
 * 자기 화면이 있는 항목 키 — 홈 위젯 중에서는 /daily · /sales/today 처럼 따로 열 수 있는 것만 들어간다.
 * 접속 기록이 "열 수 있는 항목" 목록을 만들 때 쓴다(오늘 챙길 것 같은 위젯은 홈에 늘 떠 있어 따로 열지 않는다).
 */
export const PAGE_ITEM_KEYS = [...new Set(PAGE_RULES.flatMap(([, rule]) => (Array.isArray(rule) ? rule : [])))];

/** dash 자체 API */
const API_RULES = [
  ['/api/admin', MASTER],
  ['/api/auth', LOGIN],
  ['/api/account', LOGIN],
  ['/api/screen-password', LOGIN], // 화면 비밀번호는 라우트에서 그 화면 권한을 다시 본다
  ['/api/opened', LOGIN], // 접속 기록 남기기 — 본인 것만, 라우트가 항목을 다시 확인한다
  ['/api/alerts', ['home-watch']],
  ['/api/online-daily', ['home-target']],
  ['/api/targets', ['home-target']],
  ['/api/seats', ['home-sales']],
  ['/api/ads', ['home-ads']],
  ['/api/auto-sync', ['home-sales', 'home-target']],
  ['/api/mcp-health', ['mcp-guide']],
  ['/api/mcp-config', ['mcp-guide']],
  ['/api/codex-token', ['mcp-guide']],
];

/**
 * 원본 프록시 /api/rt · /api/on · /api/off — 뒤 경로별로.
 * '/' 로 끝나면 그 아래 전부, 아니면 그 경로와 그 아래(같은 이름으로 시작하는 다른 경로는 아님).
 * 위에서부터 처음 맞는 줄을 쓴다.
 */
const UPSTREAM_RULES = {
  rt: [
    ['api/jwasu/table', ['sales-analysis']],
    ['api/jwasu/', ['home-target']],
    ['api/orders', ['home-target', 'home-sales', 'sales-analysis']],
    ['api/months', ['home-sales', 'sales-analysis']],
    ['api/system/last-update', ['center-stock']],
    ['api/stock/', ['center-stock']],
    ['api/download/stock', ['center-stock']],
    ['api/store-tokens', ['stock-warehouse']],
    ['api/warehouse-stock', ['stock-warehouse']],
  ],
  on: [
    ['api/cafe24/daily-summary', ['home-sales']],
    ['api/compare/best', ['home-sales']],
    ['api/smartstore/', ['home-sales']],
    ['api/target', ['home-target']],
    ['api/compare/period', ['home-target']],
    ['api/other/overview', ['home-target']],
  ],
  off: [['api/stock/snapshot/', ['center-stock']]],
};

const under = (path, rule) => (rule.endsWith('/') ? path.startsWith(rule) : path === rule || path.startsWith(rule + '/'));

/** 이 경로에 필요한 것 — 'login' | 'master' | 'full' | [키…](하나라도 있으면 통과) */
export function ruleFor(pathname) {
  const up = /^\/api\/(rt|on|off)\/(.*)$/.exec(pathname);
  if (up) {
    const hit = UPSTREAM_RULES[up[1]].find(([r]) => under(up[2], r));
    return hit ? hit[1] : FULL;
  }
  const rules = pathname.startsWith('/api/') ? API_RULES : PAGE_RULES;
  const hit = rules.find(([r]) => pathname === r || pathname.startsWith(r + '/'));
  return hit ? hit[1] : LOGIN;
}

/** 이 사람이 이 경로에 들어갈 수 있나 (로그인은 이미 확인된 상태에서 부른다) */
export function canAccess(viewer, pathname) {
  if (!viewer) return false;
  const rule = ruleFor(pathname);
  if (rule === LOGIN) return true;
  if (rule === MASTER) return viewer.role === 'master';
  if (isFull(viewer)) return true;
  if (rule === FULL) return false;
  return rule.some((k) => viewer.allow.includes(k));
}

/** 첫 로그인(초기 비밀번호)일 때 열어 두는 경로 — 비밀번호를 바꾸기 전에는 여기만 */
export const MUST_CHANGE_PATHS = ['/account/password', '/api/account/password', '/api/auth/logout', '/api/auth/me'];

/** proxy 가 넘기는 요청 헤더 — 브라우저가 같은 이름으로 보내 오면 proxy 가 먼저 지운다 */
export const VIEWER_HEADERS = {
  id: 'x-dash-user',
  role: 'x-dash-role',
  allow: 'x-dash-allow',
  name: 'x-dash-name',
  mustChange: 'x-dash-mc',
  shared: 'x-dash-shared',
};
