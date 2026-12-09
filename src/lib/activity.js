/**
 * 접속 기록 — 누가 언제 어느 화면·항목을 열었나. 관리자(마스터)만 본다(/settings/activity).
 * 서버 전용(저장소). 저장 위치는 계정과 같은 DB 의 access_log, 180일 뒤 저절로 지워진다(lib/db.js).
 *
 * 남기는 것 (브라우저가 /api/opened 로 알려 주고, 로그인은 서버가 직접 남긴다)
 *   login  로그인
 *   page   dash 안 화면으로 이동(주소창·사이드바) — 홈은 '/', 숨겨 둔 쿼리는 버린다
 *   open   카드·사이드바에서 팝업으로 연 항목
 *   guide  📖 설명서를 연 것
 *   link   새 창·바깥 주소로 나간 링크(새 창 카드, 홈 위젯의 바로가기 등)
 * 항목 이름과 주소는 브라우저가 보낸 글자를 그대로 믿지 않고 links.js 목록에서 다시 찾는다.
 * 바깥 주소는 쿼리(?…)를 버리고 저장한다 — 매장 링크 토큰 같은 값이 기록에 남지 않게.
 */
import { accessCol, accountsCol, ACCESS_KEEP_DAYS } from './db';
import { GROUPS } from './links';
import { ALL_KEYS, HOME_ITEMS, PAGE_ITEM_KEYS, itemKey, ruleFor } from './permissions';

export const TYPES = ['login', 'page', 'open', 'guide', 'link'];

/* ─────────────── 항목 찾기 ─────────────── */

const CARDS = GROUPS.flatMap((g) =>
  g.items
    .filter((i) => itemKey(i))
    .map((i) => ({ key: itemKey(i), name: i.name, icon: i.icon, group: g.title, href: i.href, guide: i.guide || null })),
);
const HOMES = HOME_ITEMS.map((i) => ({ key: i.key, name: i.name, icon: i.icon, group: '홈 화면' }));
const BY_KEY = new Map([...HOMES, ...CARDS].map((i) => [i.key, i]));
/** 항목별 목록에 넣을 것 — 카드 전부 + 자기 화면이 있는 홈 위젯(일일 모니터링·실시간 매출). 홈에 늘 떠 있는 위젯은 뺀다 */
const OPENABLE = new Set([...CARDS.map((c) => c.key), ...PAGE_ITEM_KEYS]);

/** 항목이 아닌 dash 화면 — 기록에는 남기되 항목 순위에는 넣지 않는다 */
const PAGES = {
  '/': { key: 'home', name: '홈', icon: '🏠' },
  '/settings/accounts': { key: 'admin-accounts', name: '계정 관리', icon: '🔐' },
  '/settings/activity': { key: 'admin-activity', name: '접속 기록', icon: '📊' },
  '/account/password': { key: 'password', name: '비밀번호 변경', icon: '🔑' },
};

const strip = (href) => String(href || '').replace(/[?#].*$/, '').replace(/\/+$/, '');

/** 바깥 주소 → 그 주소를 여는 카드(가장 길게 맞는 것) · 설명서 주소면 guide */
function itemByUrl(url) {
  const u = strip(url);
  let best = null;
  for (const c of CARDS) {
    for (const [href, guide] of [[c.href, false], [c.guide, true]]) {
      const base = strip(href);
      if (!base || !/^https?:\/\//.test(base)) continue;
      if ((u === base || u.startsWith(`${base}/`)) && (!best || base.length > best.len)) best = { item: c, guide, len: base.length };
    }
  }
  return best;
}

/** 저장할 주소 — dash 안이면 경로만, 바깥이면 http(s) 의 출처+경로만. 아니면 null */
function cleanUrl(raw) {
  const s = String(raw ?? '').trim().slice(0, 500);
  if (s.startsWith('/') && !s.startsWith('//')) return s.replace(/[?#].*$/, '') || '/';
  try {
    const u = new URL(s);
    if (u.protocol === 'http:' || u.protocol === 'https:') return `${u.origin}${u.pathname}`.slice(0, 300);
  } catch { /* 주소가 아니다 */ }
  return null;
}

/**
 * 브라우저가 보낸 것 → 저장할 모양 { type, key, label, url } · 받을 수 없으면 null
 *   { type: 'page', path }  { type: 'open', key, href }  { type: 'link', href }
 */
export function resolveEvent(body) {
  const type = String(body?.type || '');
  if (type === 'page') {
    const path = cleanUrl(body.path);
    if (!path || !path.startsWith('/') || path.startsWith('/api/') || path.length > 200) return null;
    const page = PAGES[path];
    if (page) return { type, key: page.key, label: page.name, url: path };
    const rule = ruleFor(path);
    const item = Array.isArray(rule) ? BY_KEY.get(rule[0]) : null;
    return { type, key: item?.key || null, label: item?.name || path, url: path };
  }
  if (type === 'open') {
    const item = BY_KEY.get(String(body.key || ''));
    if (!item) return null;
    const url = cleanUrl(body.href) || item.href || null;
    const guide = Boolean(item.guide) && strip(url) === strip(item.guide);
    return { type: guide ? 'guide' : 'open', key: item.key, label: guide ? `${item.name} 설명서` : item.name, url };
  }
  if (type === 'link') {
    const url = cleanUrl(body.href);
    if (!url || url.startsWith('/')) return null; // dash 안 이동은 page 로 따로 잡힌다
    const hit = itemByUrl(url);
    if (!hit) return { type, key: null, label: new URL(url).host, url };
    return { type: hit.guide ? 'guide' : 'link', key: hit.item.key, label: hit.guide ? `${hit.item.name} 설명서` : hit.item.name, url };
  }
  return null;
}

/* ─────────────── 남기기 ─────────────── */

/** who: { id, name, shared } · ev: resolveEvent 결과 또는 { type: 'login' } */
export async function logActivity(who, ev) {
  if (!who?.id || !ev?.type) return;
  await (await accessCol()).insertOne({
    at: new Date(),
    u: who.id,
    name: who.name || '',
    ...(who.shared && { shared: true }),
    type: ev.type,
    key: ev.key || null,
    label: ev.label || (ev.type === 'login' ? '로그인' : ''),
    url: ev.url || null,
  });
}

/* ─────────────── 읽기 (관리자) ─────────────── */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_SPAN_DAYS = 92;
const EVENT_CAP = 1500;

export const todayKST = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const kstStart = (d) => new Date(`${d}T00:00:00+09:00`);
const addDays = (d, n) => new Date(kstStart(d).getTime() + n * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });

/** 기간 정리 — 기본은 오늘까지 7일. 이상하면 { error } */
export function cleanRange(from, to) {
  const t = DAY_RE.test(to || '') ? to : todayKST();
  const f = DAY_RE.test(from || '') ? from : addDays(t, -6);
  if (Number.isNaN(kstStart(f).getTime()) || Number.isNaN(kstStart(t).getTime())) return { error: '날짜가 잘못되었습니다.' };
  if (f > t) return { error: '시작일이 끝일보다 늦습니다.' };
  const days = [];
  for (let d = f; d <= t && days.length <= MAX_SPAN_DAYS; d = addDays(d, 1)) days.push(d);
  if (days.length > MAX_SPAN_DAYS) return { error: `한 번에 ${MAX_SPAN_DAYS}일까지 볼 수 있습니다.` };
  return { from: f, to: t, days };
}

/**
 * 기간(+사람) 기록 묶음.
 *   people  사람별 — 날짜별 건수, 로그인·항목 열기 수, 마지막 활동, 많이 연 항목. 사람을 고르지 않았으면
 *           기록이 없는 직원 계정도 0 으로 넣는다(아예 안 들어온 사람이 보이게).
 *   items   항목별 — 연 횟수·연 사람 수. 한 번도 안 열린 항목도 0 으로 넣는다(홈에 늘 떠 있는 위젯은 빼고).
 *   events  기록 줄 — 최근 것부터 EVENT_CAP 줄까지
 */
export async function readActivity({ from, to, days, u }) {
  const col = await accessCol();
  const match = { at: { $gte: kstStart(from), $lt: kstStart(addDays(to, 1)) }, ...(u && { u }) };
  const itemMatch = { ...match, key: { $in: ALL_KEYS } };
  const day = { $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: 'Asia/Seoul' } };
  const isItem = { $in: ['$key', ALL_KEYS] };

  const [perDay, perItem, items, events, total, accounts] = await Promise.all([
    col.aggregate([
      { $match: match },
      { $sort: { at: 1 } },
      {
        $group: {
          _id: { u: '$u', d: day },
          n: { $sum: 1 },
          opens: { $sum: { $cond: [isItem, 1, 0] } },
          logins: { $sum: { $cond: [{ $eq: ['$type', 'login'] }, 1, 0] } },
          last: { $max: '$at' },
          name: { $last: '$name' },
          shared: { $max: '$shared' },
        },
      },
    ]).toArray(),
    col.aggregate([{ $match: itemMatch }, { $group: { _id: { u: '$u', k: '$key' }, n: { $sum: 1 } } }]).toArray(),
    col.aggregate([{ $match: itemMatch }, { $group: { _id: '$key', n: { $sum: 1 }, people: { $addToSet: '$u' }, last: { $max: '$at' } } }]).toArray(),
    col.find(match, { projection: { _id: 0 } }).sort({ at: -1 }).limit(EVENT_CAP).toArray(),
    col.countDocuments(match),
    (await accountsCol()).find(u ? { _id: u } : {}, { projection: { name: 1, title: 1, dept: 1, active: 1 } }).toArray(),
  ]);

  const people = new Map();
  const person = (id) => {
    if (!people.has(id)) {
      people.set(id, { id, name: '', title: '', dept: '', shared: false, account: false, active: true, total: 0, opens: 0, logins: 0, last: null, byDay: {}, top: [] });
    }
    return people.get(id);
  };
  for (const a of accounts) Object.assign(person(a._id), { name: a.name || '', title: a.title || '', dept: a.dept || '', account: true, active: a.active !== false });
  for (const r of perDay) {
    const p = person(r._id.u);
    if (!p.name) p.name = r.name || '';
    if (r.shared) p.shared = true;
    p.byDay[r._id.d] = { n: r.n, opens: r.opens, logins: r.logins };
    p.total += r.n;
    p.opens += r.opens;
    p.logins += r.logins;
    if (!p.last || r.last > p.last) p.last = r.last;
  }
  for (const r of perItem.sort((a, b) => b.n - a.n)) {
    const p = person(r._id.u);
    if (p.top.length < 3) p.top.push({ key: r._id.k, name: BY_KEY.get(r._id.k)?.name || r._id.k, n: r.n });
  }

  const hit = new Map(items.map((r) => [r._id, r]));
  const itemRows = [...BY_KEY.values()].filter((i) => OPENABLE.has(i.key)).map((i) => {
    const r = hit.get(i.key);
    return { key: i.key, name: i.name, icon: i.icon, group: i.group, count: r?.n || 0, people: r?.people.length || 0, last: r?.last || null };
  });

  return {
    from,
    to,
    days,
    total,
    capped: total > events.length,
    keepDays: ACCESS_KEEP_DAYS,
    people: [...people.values()],
    items: itemRows,
    events: events.map((e) => ({ at: e.at, u: e.u, name: e.name || '', shared: Boolean(e.shared), type: e.type, key: e.key, label: e.label, url: e.url })),
  };
}
