'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * 접속 기록 화면 (관리자 전용) — 데이터는 /api/admin/activity (lib/activity.js).
 *   위    기간(오늘·7일·30일·직접) · 사람 고르기 · 요약 숫자
 *   표 1  직원별 · 날짜별 — 칸의 숫자는 그날 남은 기록 수. 칸을 누르면 아래 기록이 그 사람·그날로 좁혀진다
 *   표 2  항목별 — 어느 카드·화면을 몇 번, 몇 명이 열었나(한 번도 안 열린 항목은 따로)
 *   표 3  기록 — 시간 · 사람 · 종류 · 항목 · 주소
 */

const TYPE_LABEL = { login: '로그인', page: '화면 이동', open: '팝업 열기', guide: '설명서', link: '새 창·링크' };

const KST = { timeZone: 'Asia/Seoul' };
const today = () => new Date().toLocaleDateString('sv-SE', KST);
const shift = (d, n) => new Date(new Date(`${d}T00:00:00+09:00`).getTime() + n * 86400000).toLocaleDateString('sv-SE', KST);
const dayOf = (at) => new Date(at).toLocaleDateString('sv-SE', KST);
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const dow = (d) => WEEK[new Date(`${d}T12:00:00+09:00`).getUTCDay()];
const hms = (at) => new Date(at).toLocaleTimeString('ko-KR', { ...KST, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
function when(at) {
  if (!at) return '—';
  return new Date(at).toLocaleString('ko-KR', { ...KST, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

const PRESETS = [
  { label: '오늘', days: 1 },
  { label: '최근 7일', days: 7 },
  { label: '최근 30일', days: 30 },
];

const who = (p) => (p.shared ? `${p.id} (공용 계정)` : p.name || p.id);
const PAGE_SIZE = 200;

export default function ActivityAdmin() {
  const [range, setRange] = useState(() => ({ from: shift(today(), -6), to: today() }));
  const [u, setU] = useState('');
  const [day, setDay] = useState('');
  const [type, setType] = useState('');
  const [data, setData] = useState(null);
  const [roster, setRoster] = useState([]);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from: range.from, to: range.to, ...(u && { u }) });
      const res = await fetch(`/api/admin/activity?${qs}`, { cache: 'no-store' });
      if (res.status === 401) {
        window.location.href = '/login?next=/settings/activity';
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) throw new Error(json.error || `불러오지 못했습니다. (${res.status})`);
      setData(json);
      // 사람 고르기 목록은 전체로 불러왔을 때의 명단을 기억해 둔다(한 사람만 볼 때도 목록이 줄지 않게)
      if (!u) setRoster(json.people);
      setShown(PAGE_SIZE);
      setErr('');
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [range, u]);
  useEffect(() => { load(); }, [load]);

  const preset = (days) => {
    setDay('');
    setRange({ from: shift(today(), -(days - 1)), to: today() });
  };
  const pickPerson = (id, d = '') => {
    setU(id);
    setDay(d);
  };

  const people = useMemo(
    () =>
      [...(data?.people || [])].sort(
        (a, b) => b.total - a.total || (a.dept || '힣').localeCompare(b.dept || '힣', 'ko') || who(a).localeCompare(who(b), 'ko'),
      ),
    [data],
  );
  const maxCell = useMemo(
    () => Math.max(1, ...people.flatMap((p) => Object.values(p.byDay).map((c) => c.n))),
    [people],
  );
  const items = useMemo(() => (data?.items || []).filter((i) => i.count > 0).sort((a, b) => b.count - a.count), [data]);
  const unused = useMemo(() => (data?.items || []).filter((i) => i.count === 0), [data]);
  const maxItem = items[0]?.count || 1;

  const events = useMemo(
    () => (data?.events || []).filter((e) => (!day || dayOf(e.at) === day) && (!type || e.type === type)),
    [data, day, type],
  );

  const sum = useMemo(() => {
    const list = data?.people || [];
    return {
      // 직원 계정만 센다 — 공용 계정(yogibo)은 사람 한 명이 아니므로 표에만 따로 한 줄로 보인다
      came: list.filter((p) => p.account && p.total > 0).length,
      accounts: list.filter((p) => p.account).length,
      logins: list.reduce((s, p) => s + p.logins, 0),
      opens: list.reduce((s, p) => s + p.opens, 0),
    };
  }, [data]);

  const rosterSorted = useMemo(
    () => [...roster].sort((a, b) => (a.dept || '힣').localeCompare(b.dept || '힣', 'ko') || who(a).localeCompare(who(b), 'ko')),
    [roster],
  );
  const picked = roster.find((p) => p.id === u) || people.find((p) => p.id === u);

  return (
    <div className="act">
      <div className="toolbar act-toolbar">
        {PRESETS.map((p) => {
          const on = range.to === today() && range.from === shift(today(), -(p.days - 1));
          return (
            <button key={p.days} type="button" className={`btn btn-sm ${on ? 'btn-save' : ''}`} onClick={() => preset(p.days)}>
              {p.label}
            </button>
          );
        })}
        <input
          type="date"
          className="input act-date"
          value={range.from}
          max={range.to}
          aria-label="시작일"
          onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))}
        />
        <span className="small">~</span>
        <input
          type="date"
          className="input act-date"
          value={range.to}
          min={range.from}
          max={today()}
          aria-label="끝일"
          onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))}
        />
        <select className="input act-person" value={u} onChange={(e) => pickPerson(e.target.value)} aria-label="사람">
          <option value="">전체 직원</option>
          {rosterSorted.map((p) => (
            <option key={p.id} value={p.id}>
              {who(p)}{p.dept ? ` · ${p.dept}` : ''}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-sm" onClick={load} disabled={loading}>
          {loading ? '불러오는 중…' : '새로고침'}
        </button>
      </div>

      {err && <div className="error">{err}</div>}
      {!data && !err && <div className="state"><div className="spinner" /><p>불러오는 중…</p></div>}

      {data && (
        <>
          <div className="acc-summary act-summary">
            <div className="acc-sum act-sum"><span>기간</span><b className="act-sum-range">{md(data.from)} ~ {md(data.to)}</b></div>
            <div className="acc-sum act-sum">
              <span>{u ? '들어온 날' : '들어온 직원'}</span>
              <b>{u ? `${Object.keys(people[0]?.byDay || {}).length}일` : `${sum.came}명`}</b>
              {!u && <em>직원 계정 {sum.accounts}명 중 · 공용 계정 빼고</em>}
            </div>
            <div className="acc-sum act-sum"><span>로그인</span><b>{sum.logins}</b></div>
            <div className="acc-sum act-sum"><span>항목 열기</span><b>{sum.opens}</b></div>
            <div className="acc-sum act-sum"><span>기록 전체</span><b>{data.total}</b></div>
          </div>

          {/* ── 직원별 · 날짜별 ── */}
          <section className="acc-panel">
            <div className="acc-panel-head">
              <h2>직원별 · 날짜별</h2>
              {u && (
                <button type="button" className="btn btn-sm" onClick={() => pickPerson('')}>← 전체 직원 보기</button>
              )}
              <span className="acc-panel-note">
                칸의 숫자는 그날 남은 기록 수(로그인·화면 이동·항목 열기)입니다. 이름을 누르면 그 사람만, 칸을 누르면 아래 기록이 그날로 좁혀집니다.
              </span>
            </div>
            <div className="table-wrap act-matrix-wrap">
              <table className="table act-matrix">
                <thead>
                  <tr>
                    <th className="act-sticky">직원</th>
                    {data.days.map((d) => (
                      <th key={d} className={`center ${['토', '일'].includes(dow(d)) ? 'act-weekend' : ''}`}>
                        {md(d)}<br /><span className="act-dow">{dow(d)}</span>
                      </th>
                    ))}
                    <th className="right">합계</th>
                    <th className="right">항목 열기</th>
                    <th>마지막 활동</th>
                    <th>많이 연 항목</th>
                  </tr>
                </thead>
                <tbody>
                  {people.length === 0 && (
                    <tr><td colSpan={data.days.length + 5} className="acc-empty">기록이 없습니다.</td></tr>
                  )}
                  {people.map((p) => (
                    <tr key={p.id} className={p.total ? '' : 'act-idle'}>
                      <td className="act-sticky">
                        <button type="button" className="act-name" onClick={() => pickPerson(p.id)} title={`${p.id} — 이 사람만 보기`}>
                          {who(p)}
                        </button>
                        <span className="act-sub">{[p.dept, p.title].filter(Boolean).join(' · ') || (p.shared ? '공용 비밀번호로 들어온 기록' : p.id)}</span>
                      </td>
                      {data.days.map((d) => {
                        const c = p.byDay[d];
                        if (!c) return <td key={d} className="center act-cell act-cell-0">·</td>;
                        const a = 0.1 + 0.55 * (c.n / maxCell);
                        return (
                          <td key={d} className="center act-cell">
                            <button
                              type="button"
                              className={`act-heat ${u === p.id && day === d ? 'on' : ''}`}
                              style={{ background: `rgba(37, 99, 235, ${a.toFixed(2)})`, color: a > 0.45 ? '#fff' : undefined }}
                              title={`${who(p)} · ${md(d)} — 로그인 ${c.logins} · 항목 열기 ${c.opens} · 전체 ${c.n}`}
                              onClick={() => pickPerson(p.id, d)}
                            >
                              {c.n}
                            </button>
                          </td>
                        );
                      })}
                      <td className="right strong">{p.total || <span className="dim">0</span>}</td>
                      <td className="right">{p.opens || <span className="dim">0</span>}</td>
                      <td className="dim">{p.total ? when(p.last) : p.account ? '기간 안에 없음' : '—'}</td>
                      <td className="act-top">
                        {p.top.length ? p.top.map((t) => <span key={t.key} className="act-chip">{t.name} <b>{t.n}</b></span>) : <span className="dim">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* ── 항목별 ── */}
          <section className="acc-panel">
            <div className="acc-panel-head">
              <h2>항목별 열기{picked ? ` — ${who(picked)}` : ''}</h2>
              <span className="acc-panel-note">카드·사이드바로 연 횟수와 연 사람 수입니다. 홈·관리 화면 이동은 넣지 않았습니다.</span>
            </div>
            {items.length === 0 ? (
              <div className="small">기간 안에 연 항목이 없습니다.</div>
            ) : (
              <div className="act-items">
                {items.map((i) => (
                  <div key={i.key} className="act-item">
                    <span className="act-item-name">
                      <span className="act-item-ic">{i.icon}</span>
                      {i.name}
                      <span className="act-item-group">{i.group}</span>
                    </span>
                    <span className="act-bar"><i style={{ width: `${Math.max(3, (i.count / maxItem) * 100)}%` }} /></span>
                    <span className="act-item-n"><b>{i.count}</b>회 · {i.people}명</span>
                    <span className="act-item-last dim">{when(i.last)}</span>
                  </div>
                ))}
              </div>
            )}
            {unused.length > 0 && (
              <p className="small act-unused">
                <b>한 번도 안 열린 항목 {unused.length}개</b> — {unused.map((i) => i.name).join(' · ')}
              </p>
            )}
          </section>

          {/* ── 기록 ── */}
          <section className="acc-panel">
            <div className="acc-panel-head">
              <h2>기록 <span className="acc-count">{events.length}줄</span></h2>
              {(picked || day) && (
                <span className="act-filter">
                  {picked ? who(picked) : '전체 직원'}{day ? ` · ${md(day)}(${dow(day)})` : ''}
                  {day && <button type="button" onClick={() => setDay('')} aria-label="날짜 거르기 풀기">✕</button>}
                </span>
              )}
              <select className="input act-type" value={type} onChange={(e) => setType(e.target.value)} aria-label="종류">
                <option value="">모든 종류</option>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {data.capped && (
                <span className="acc-panel-note">
                  기간 안 기록이 {data.total}줄이라 최근 {data.events.length}줄만 불러왔습니다 — 기간을 줄이거나 사람을 고르세요.
                </span>
              )}
            </div>
            <div className="table-wrap act-log-wrap">
              <table className="table act-log">
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>시간</th>
                    <th>직원</th>
                    <th>종류</th>
                    <th>항목</th>
                    <th>주소</th>
                  </tr>
                </thead>
                <tbody>
                  {events.length === 0 && (
                    <tr><td colSpan={6} className="acc-empty">기록이 없습니다.</td></tr>
                  )}
                  {events.slice(0, shown).map((e, n) => (
                    <tr key={`${e.at}-${n}`}>
                      <td className="dim">{md(dayOf(e.at))}({dow(dayOf(e.at))})</td>
                      <td className="mono">{hms(e.at)}</td>
                      <td>
                        <button type="button" className="act-name" onClick={() => pickPerson(e.u, day)} title={e.u}>
                          {e.shared ? `${e.u} (공용)` : e.name || e.u}
                        </button>
                      </td>
                      <td><span className={`act-type-pill act-type-${e.type}`}>{TYPE_LABEL[e.type] || e.type}</span></td>
                      <td className="strong">{e.label || <span className="dim">—</span>}</td>
                      <td className="mono act-url" title={e.url || ''}>{e.url || <span className="dim">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {events.length > shown && (
              <div className="act-more">
                <button type="button" className="btn btn-sm" onClick={() => setShown((s) => s + PAGE_SIZE)}>
                  더 보기 ({events.length - shown}줄 남음)
                </button>
              </div>
            )}
          </section>

          <p className="footnote">
            기록은 {data.keepDays}일 동안 남고 그 뒤에는 저절로 지워집니다. 이 화면은 마스터(관리자)에게만 보입니다.
            <br />
            dash 밖 화면(팝업·새 창) 안에서 누른 것은 남지 않습니다 — 어느 항목을 열었는지까지만 남습니다.
            바깥 주소는 ? 뒤(쿼리)를 빼고 저장합니다.
          </p>
        </>
      )}
    </div>
  );
}
