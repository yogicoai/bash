'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ALL_KEYS, CATALOG } from '@/lib/permissions';

/**
 * 계정 관리 화면 (관리자 = 마스터 = DASH_ADMINS 전용)
 *   위   요약(눌러서 거르기) · 아이디 입력 대기(명단에 아이디만 채워 계정 만들기) · 추가(한 명 / 여러 명 붙여넣기)
 *   표   직원 전체 — 상태 · 보이는 항목 · 마지막 로그인 · 초기화/잠금 해제/사용 중지/삭제
 *   창   보이는 항목 정하기 — 한 명, 또는 체크한 여러 명에게 한 번에
 */

const KEY_NAME = Object.fromEntries(CATALOG.flatMap((g) => g.items.map((i) => [i.key, i.name])));

async function call(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 401) {
    window.location.href = '/login?next=/settings/accounts';
    throw new Error('다시 로그인해 주세요.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || `요청이 실패했습니다. (${res.status})`);
  return json;
}

const one = (id) => `/api/admin/accounts/${encodeURIComponent(id)}`;

function when(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}
const hhmm = (d) => new Date(d).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });

function statusOf(a) {
  if (!a.active) return { key: 'off', label: '사용 중지' };
  if (a.lockedUntil) return { key: 'locked', label: `잠김 · ${hhmm(a.lockedUntil)}까지` };
  if (a.initial) return { key: 'initial', label: a.lastLoginAt ? '초기 비밀번호 · 아직 안 바꿈' : '초기 비밀번호' };
  return { key: 'active', label: '사용 중' };
}

const FILTERS = [
  { key: 'all', label: '전체' },
  { key: 'initial', label: '초기 비밀번호' },
  { key: 'active', label: '사용 중' },
  { key: 'locked', label: '잠김' },
  { key: 'off', label: '사용 중지' },
];

/** Flow 아이디 형식 — lib/accounts.js ID_RE 와 같게 (서버가 다시 확인한다) */
const ID_OK = /^[a-z0-9][a-z0-9._@+-]{1,63}$/;
const badId = (v) => Boolean(v.trim()) && !ID_OK.test(v.trim().toLowerCase());

/** 머리줄 칸 이름 → 필드 (엑셀 머리줄째 복사해도 알아보게) */
const HEADS = [
  [/^(아이디|id|flow|플로우|flow ?아이디|플로우 ?아이디|flow ?id)$/i, 'id'],
  [/^(이름|성명|name)$/i, 'name'],
  [/^(직급|직위|직책|title|position)$/i, 'title'],
  [/^(부서|소속|팀|dept|department)$/i, 'dept'],
];
const headOf = (cell) => HEADS.find(([re]) => re.test(cell))?.[1] || null;

/**
 * 붙여넣기 — 한 줄에 한 명. 엑셀에서 복사하면 칸 사이가 탭이다.
 *   머리줄이 있으면 그 순서대로 읽는다 (예: 아이디·이름·직급·부서, 또는 이름·직급·부서)
 *   없으면 아이디, 이름, 부서 — 네 칸이면 아이디, 이름, 직급, 부서
 * 머리줄에 아이디 칸이 없으면(hasId=false) 아이디 입력 대기 명단으로 들어간다.
 * 줄 앞의 빈 칸(아이디를 비워 둔 엑셀 줄)이 밀리지 않게 줄 앞쪽은 자르지 않는다.
 */
function parseBulk(text) {
  let cols = null;
  const rows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const cells = (raw.includes('\t') ? raw.split('\t') : raw.split(',')).map((c) => c.trim());
    const heads = cells.map(headOf);
    if (!rows.length && heads.some(Boolean) && cells.every((c, i) => !c || heads[i])) {
      cols = heads; // 머리줄 — 칸 순서만 기억하고 건너뛴다
      continue;
    }
    const pick = cols || (cells.length >= 4 ? ['id', 'name', 'title', 'dept'] : ['id', 'name', 'dept']);
    const row = { id: '', name: '', title: '', dept: '' };
    pick.forEach((k, i) => { if (k && cells[i]) row[k] = cells[i]; });
    rows.push(row);
  }
  const hasId = !cols || cols.includes('id');
  const kept = rows.filter((r) => (hasId ? r.id : r.name));
  return { rows: kept, hasId, dropped: rows.length - kept.length };
}

/** 추가 결과 알림 — 만든 수와 건너뛴 이유 */
function addedText(r) {
  const skipped = r.skipped || [];
  const parts = [`${r.created.length}명 추가했습니다`];
  if (skipped.length) {
    const list = skipped.slice(0, 4).map((s) => `${s.id}(${s.reason})`).join(', ');
    parts.push(`${skipped.length}명은 건너뜀: ${list}${skipped.length > 4 ? ' …' : ''}`);
  }
  return { text: parts.join(' · '), tone: r.created.length ? (skipped.length ? 'warn' : 'ok') : 'warn' };
}

/* ─────────────── 아이디 입력 대기 ─────────────── */

function PendingPanel({ pending, busy, run }) {
  const [ids, setIds] = useState({}); // pid → 입력한 아이디
  const list = useMemo(
    () => [...pending].sort((x, y) => (x.dept || '힣').localeCompare(y.dept || '힣', 'ko') || x.name.localeCompare(y.name, 'ko')),
    [pending],
  );
  const filled = list.filter((p) => (ids[p.pid] || '').trim());
  const anyBad = filled.some((p) => badId(ids[p.pid]));

  const create = () =>
    run(async () => {
      const rows = filled.map((p) => ({ id: ids[p.pid].trim(), name: p.name, title: p.title, dept: p.dept, pid: p.pid }));
      const r = await call('POST', '/api/admin/accounts', { accounts: rows });
      const made = new Set(r.created);
      // 만들어진 사람 칸은 비운다 — 건너뛴 사람은 입력한 아이디를 남겨 두어 고칠 수 있게
      setIds((s) => {
        const n = { ...s };
        for (const row of rows) if (made.has(row.id.toLowerCase())) delete n[row.pid];
        return n;
      });
      return addedText(r);
    });

  const drop = (p) => {
    if (!window.confirm(`${p.name}${p.title ? ` ${p.title}` : ''} 님을 대기 명단에서 뺄까요?\n계정은 만들어지지 않습니다.`)) return;
    run(() => call('DELETE', '/api/admin/pending', { pids: [p.pid] }), `${p.name} — 대기 명단에서 뺐습니다`);
  };

  if (!list.length) return null;
  return (
    <section className="acc-panel acc-pending">
      <div className="acc-panel-head">
        <h2>아이디 입력 대기 <span className="acc-count">{list.length}명</span></h2>
        <span className="acc-panel-note">
          Flow 아이디를 넣고 <b>계정 만들기</b>를 누르면 초기 비밀번호로 계정이 생기고 아래 목록으로 옮겨 갑니다. 비워 둔 사람은 그대로 남습니다.
        </span>
      </div>
      <div className="table-wrap">
        <table className="table acc-table acc-pending-table">
          <thead>
            <tr>
              <th>이름</th>
              <th>직급</th>
              <th>부서</th>
              <th>Flow 아이디</th>
              <th className="right"> </th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const v = ids[p.pid] || '';
              return (
                <tr key={p.pid}>
                  <td className="strong">{p.name}</td>
                  <td>{p.title || <span className="dim">—</span>}</td>
                  <td>{p.dept || <span className="dim">—</span>}</td>
                  <td>
                    <input
                      className={`input acc-cell-input acc-id-input ${badId(v) ? 'is-bad' : ''}`}
                      value={v}
                      placeholder="아이디"
                      aria-label={`${p.name} Flow 아이디`}
                      title={badId(v) ? '영문 소문자·숫자로 시작하고, 영문·숫자·. _ @ + - 만 쓸 수 있습니다' : undefined}
                      onChange={(e) => setIds((s) => ({ ...s, [p.pid]: e.target.value }))}
                      autoCapitalize="none"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </td>
                  <td className="right">
                    <button type="button" className="btn btn-sm" disabled={busy} onClick={() => drop(p)}>빼기</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="acc-pending-foot">
        <span className="small">
          {anyBad ? '빨간 칸의 아이디 형식을 확인해 주세요.' : filled.length ? `${filled.length}명 입력함` : '아이디를 넣은 사람만 만들어집니다.'}
        </span>
        <button type="button" className="btn btn-save" disabled={busy || !filled.length || anyBad} onClick={create}>
          {filled.length ? `${filled.length}명 계정 만들기` : '계정 만들기'}
        </button>
      </div>
    </section>
  );
}

/* ─────────────── 추가 ─────────────── */

function AddPanel({ initial, busy, run }) {
  const [mode, setMode] = useState('one');
  const [form, setForm] = useState({ id: '', name: '', title: '', dept: '' });
  const [bulk, setBulk] = useState('');
  const parsed = useMemo(() => parseBulk(bulk), [bulk]);

  const submit = (rows, clear) =>
    run(async () => {
      const r = await call('POST', '/api/admin/accounts', { accounts: rows });
      if (r.created.length) clear();
      return addedText(r);
    });

  const submitPending = (rows, clear) =>
    run(async () => {
      const r = await call('POST', '/api/admin/pending', { rows });
      if (r.added) clear();
      return {
        text: `${r.added}명을 아이디 입력 대기에 넣었습니다${r.skipped ? ` · ${r.skipped}명은 이미 있어 건너뜀` : ''}`,
        tone: r.added ? 'ok' : 'warn',
      };
    });

  return (
    <section className="acc-panel">
      <div className="acc-panel-head">
        <h2>직원 추가</h2>
        <div className="acc-tabs" role="tablist">
          <button type="button" className={mode === 'one' ? 'on' : ''} onClick={() => setMode('one')}>한 명</button>
          <button type="button" className={mode === 'bulk' ? 'on' : ''} onClick={() => setMode('bulk')}>여러 명 붙여넣기</button>
        </div>
        <span className="acc-panel-note">
          초기 비밀번호 <code>{initial}</code> — 처음 로그인하면 바로 새 비밀번호로 바꾸게 됩니다. 보이는 항목은 처음엔 <b>전체</b>입니다.
        </span>
      </div>

      {mode === 'one' ? (
        <form
          className="acc-add-one"
          onSubmit={(e) => {
            e.preventDefault();
            submit([form], () => setForm({ id: '', name: '', title: '', dept: '' }));
          }}
        >
          <input className="input" placeholder="Flow 아이디" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} autoCapitalize="none" spellCheck={false} />
          <input className="input" placeholder="이름" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input" placeholder="직급" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <input className="input" placeholder="부서" value={form.dept} onChange={(e) => setForm({ ...form, dept: e.target.value })} />
          <button type="submit" className="btn btn-save" disabled={busy || !form.id.trim()}>추가</button>
        </form>
      ) : (
        <div className="acc-add-bulk">
          <textarea
            className="input"
            rows={6}
            placeholder={'한 줄에 한 명 — 아이디, 이름, 직급, 부서\n예) hong@yogico.kr, 홍길동, 과장, 온라인팀\n엑셀 머리줄째 복사해도 됩니다. 아이디 칸 없이 "이름, 직급, 부서"만 있으면 아이디 입력 대기로 들어갑니다.'}
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            spellCheck={false}
          />
          <div className="acc-bulk-side">
            {parsed.rows.length ? (
              <>
                <div className="small">
                  미리 보기 — {parsed.rows.length}명{parsed.hasId ? '' : ' · 아이디 없이 대기 명단으로'}
                  {parsed.dropped > 0 && ` · ${parsed.hasId ? '아이디' : '이름'} 없는 ${parsed.dropped}줄은 뺌`}
                </div>
                <ul className="acc-bulk-preview">
                  {parsed.rows.slice(0, 6).map((r, i) => (
                    <li key={i}>
                      {parsed.hasId && <b>{r.id}</b>} {r.name || <i>이름 없음</i>} {r.title && <em>{r.title}</em>} <span>{r.dept}</span>
                    </li>
                  ))}
                  {parsed.rows.length > 6 && <li className="small">… 외 {parsed.rows.length - 6}명</li>}
                </ul>
              </>
            ) : (
              <div className="small">붙여넣으면 여기에 미리 보입니다.</div>
            )}
            <button
              type="button"
              className="btn btn-save"
              disabled={busy || !parsed.rows.length}
              onClick={() => (parsed.hasId ? submit : submitPending)(parsed.rows, () => setBulk(''))}
            >
              {!parsed.rows.length ? '추가' : parsed.hasId ? `${parsed.rows.length}명 추가` : `${parsed.rows.length}명 대기 명단에 넣기`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/* ─────────────── 보이는 항목 창 ─────────────── */

function AllowEditor({ target, busy, onClose, onSave }) {
  const [full, setFull] = useState(target.allow === null && !target.mixed);
  const [picked, setPicked] = useState(() => new Set(target.allow || []));

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggle = (k) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const setGroup = (g, on) =>
    setPicked((s) => {
      const n = new Set(s);
      for (const i of g.items) (on ? n.add(i.key) : n.delete(i.key));
      return n;
    });

  return (
    <div className="modal-overlay open" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-card acc-editor" role="dialog" aria-modal="true" aria-label="보이는 항목">
        <div className="modal-head">
          <div>
            <div className="modal-eyebrow">보이는 항목</div>
            <h3>{target.title}</h3>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="닫기">✕</button>
        </div>

        <div className="modal-body acc-editor-body">
          <div className="acc-mode">
            <label className={full ? 'on' : ''}>
              <input type="radio" checked={full} onChange={() => setFull(true)} />
              <b>전체</b>
              <span>지금 있는 항목과 앞으로 생기는 항목까지 모두</span>
            </label>
            <label className={!full ? 'on' : ''}>
              <input type="radio" checked={!full} onChange={() => setFull(false)} />
              <b>골라서</b>
              <span>체크한 것만 보입니다 · 새 항목은 여기서 체크해야 보입니다</span>
            </label>
          </div>

          {!full && (
            <>
              {target.mixed && (
                <div className="warn-banner">고른 사람들의 설정이 서로 달라 비워 두었습니다 — 저장하면 모두 같은 설정이 됩니다.</div>
              )}
              <div className="acc-editor-tools">
                <span>{picked.size} / {ALL_KEYS.length}개 선택</span>
                <button type="button" className="btn btn-sm" onClick={() => setPicked(new Set(ALL_KEYS))}>모두 선택</button>
                <button type="button" className="btn btn-sm" onClick={() => setPicked(new Set())}>모두 해제</button>
              </div>
              {CATALOG.map((g) => {
                const on = g.items.filter((i) => picked.has(i.key)).length;
                return (
                  <fieldset className="acc-group" key={g.id}>
                    <legend>
                      <label>
                        <input
                          type="checkbox"
                          checked={on === g.items.length}
                          ref={(el) => { if (el) el.indeterminate = on > 0 && on < g.items.length; }}
                          onChange={(e) => setGroup(g, e.target.checked)}
                        />
                        {g.icon} {g.title}
                      </label>
                      <span>{on}/{g.items.length}</span>
                    </legend>
                    <div className="acc-items">
                      {g.items.map((i) => (
                        <label className={`acc-item ${picked.has(i.key) ? 'on' : ''}`} key={i.key} title={i.desc}>
                          <input type="checkbox" checked={picked.has(i.key)} onChange={() => toggle(i.key)} />
                          <span className="acc-item-ic">{i.icon}</span>
                          <span className="acc-item-name">{i.name}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
              {picked.size === 0 && <div className="warn-banner">아무것도 고르지 않으면 로그인해도 빈 화면만 보입니다.</div>}
            </>
          )}
        </div>

        <div className="modal-foot">
          <span className="small">저장하면 30초 안에 그 사람 화면에 반영됩니다.</span>
          <button type="button" className="btn" onClick={onClose}>취소</button>
          <button type="button" className="btn btn-save" disabled={busy} onClick={() => onSave(full ? null : [...picked])}>
            저장
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─────────────── 화면 ─────────────── */

export default function AccountsAdmin({ me }) {
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [sel, setSel] = useState(() => new Set());
  const [editor, setEditor] = useState(null);
  const [editRow, setEditRow] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await call('GET', '/api/admin/accounts'));
      setLoadErr('');
    } catch (e) {
      setLoadErr(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const say = useCallback((text, tone = 'ok') => {
    setToast({ text, tone, at: Date.now() });
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.tone === 'ok' ? 3500 : 7000);
    return () => clearTimeout(t);
  }, [toast]);

  /** 작업 하나 — 끝나면 목록을 다시 읽는다. fn 이 { text, tone } 을 돌려주면 그걸 띄운다 */
  const run = useCallback(async (fn, okText) => {
    setBusy(true);
    try {
      const r = await fn();
      if (r?.text) say(r.text, r.tone);
      else if (okText) say(okText);
      await load();
    } catch (e) {
      say(e.message, 'bad');
    } finally {
      setBusy(false);
    }
  }, [load, say]);

  const accounts = useMemo(() => data?.accounts || [], [data]);
  const counts = useMemo(() => {
    const c = { all: accounts.length, initial: 0, active: 0, locked: 0, off: 0 };
    for (const a of accounts) c[statusOf(a).key] += 1;
    return c;
  }, [accounts]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return accounts
      .filter((a) => filter === 'all' || statusOf(a).key === filter)
      .filter((a) => !needle || `${a.id} ${a.name} ${a.title} ${a.dept}`.toLowerCase().includes(needle))
      .sort((x, y) =>
        (x.dept || '힣').localeCompare(y.dept || '힣', 'ko') || (x.name || x.id).localeCompare(y.name || y.id, 'ko'));
  }, [accounts, q, filter]);

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const selected = [...sel].filter((id) => byId.has(id));
  const allShown = rows.length > 0 && rows.every((a) => sel.has(a.id));

  const toggleSel = (id) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAllShown = () =>
    setSel((s) => {
      const n = new Set(s);
      for (const a of rows) (allShown ? n.delete(a.id) : n.add(a.id));
      return n;
    });

  /** 보이는 항목 창 열기 — 한 명 또는 여러 명 */
  function openEditor(list) {
    if (!list.length) return;
    const first = JSON.stringify(list[0].allow === null ? null : [...list[0].allow].sort());
    const same = list.every((a) => JSON.stringify(a.allow === null ? null : [...a.allow].sort()) === first);
    setEditor({
      ids: list.map((a) => a.id),
      title: list.length === 1 ? `${list[0].name || list[0].id} (${list[0].id})` : `${list.length}명에게 한 번에`,
      allow: same ? list[0].allow : [],
      mixed: !same,
    });
  }

  const saveAllow = (allow) =>
    run(async () => {
      if (editor.ids.length === 1) await call('PATCH', one(editor.ids[0]), { allow });
      else await call('PATCH', '/api/admin/accounts', { ids: editor.ids, allow });
      setEditor(null);
      return { text: `${editor.ids.length === 1 ? editor.title : `${editor.ids.length}명`} — 보이는 항목을 ${allow === null ? '전체로' : `${allow.length}개로`} 정했습니다` };
    });

  const reset = (a) => {
    if (!window.confirm(`${a.name || a.id} 님의 비밀번호를 초기 비밀번호(${data?.initial || '1234'})로 되돌릴까요?\n지금 들어와 있는 세션은 끊기고, 다음 로그인 때 새 비밀번호를 정하게 됩니다.`)) return;
    run(() => call('PATCH', one(a.id), { action: 'reset' }), `${a.name || a.id} — 비밀번호를 초기화했습니다`);
  };
  const unlock = (a) => run(() => call('PATCH', one(a.id), { action: 'unlock' }), `${a.name || a.id} — 잠금을 풀었습니다`);
  const toggleActive = (a) => {
    if (a.active && !window.confirm(`${a.name || a.id} 님의 계정을 사용 중지할까요?\n바로 로그인이 막히고 들어와 있던 세션도 끊깁니다.`)) return;
    run(() => call('PATCH', one(a.id), { action: a.active ? 'deactivate' : 'activate' }),
      `${a.name || a.id} — ${a.active ? '사용 중지했습니다' : '다시 쓸 수 있게 했습니다'}`);
  };
  const remove = (a) => {
    if (!window.confirm(`${a.name || a.id} (${a.id}) 계정을 지울까요?\n되돌릴 수 없습니다. 잠시 쉬는 거라면 "사용 중지"를 쓰세요.`)) return;
    run(async () => {
      await call('DELETE', one(a.id));
      setSel((s) => { const n = new Set(s); n.delete(a.id); return n; });
    }, `${a.id} — 지웠습니다`);
  };
  const saveRow = () =>
    run(async () => {
      await call('PATCH', one(editRow.id), { name: editRow.name, title: editRow.title, dept: editRow.dept });
      setEditRow(null);
    }, '이름·직급·부서를 고쳤습니다');

  const allowLabel = (a) => (a.allow === null ? '전체' : `${a.allow.length}개`);
  const allowTitle = (a) => (a.allow === null ? '모든 항목(앞으로 생기는 것 포함)' : a.allow.map((k) => KEY_NAME[k] || k).join(', ') || '아무것도 안 보임');

  if (loadErr && !data) return <div className="error">{loadErr}</div>;
  if (!data) return <div className="state"><div className="spinner" /><p>불러오는 중…</p></div>;

  return (
    <div className="acc">
      {!data.dbReady && (
        <div className="warn-banner">
          계정 저장소가 아직 연결되지 않았습니다 — Vercel <b>dash</b> 프로젝트 환경변수에 <code>MONGODB_URI</code>(onlineData 와 같은 값)를 넣고
          다시 배포하면 직원 계정을 만들 수 있습니다. 그 전에는 공용 계정만 로그인됩니다.
        </div>
      )}

      <div className="acc-summary">
        {FILTERS.map((f) => (
          <button
            type="button"
            key={f.key}
            className={`acc-sum acc-sum-${f.key} ${filter === f.key ? 'on' : ''}`}
            onClick={() => setFilter(f.key)}
            disabled={!data.dbReady}
          >
            <span>{f.label}</span>
            <b>{counts[f.key]}</b>
          </button>
        ))}
      </div>

      {data.dbReady && <PendingPanel pending={data.pending || []} busy={busy} run={run} />}

      {data.dbReady && <AddPanel initial={data.initial || '1234'} busy={busy} run={run} />}

      {data.dbReady && (
        <>
          <div className="toolbar acc-toolbar">
            <input className="input" placeholder="아이디·이름·직급·부서 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
            <span className="small">{rows.length}명 보는 중</span>
            <span className="acc-toolbar-sel">
              {selected.length > 0 && (
                <>
                  <b>{selected.length}명 선택</b>
                  <button type="button" className="btn btn-sm btn-save" disabled={busy} onClick={() => openEditor(selected.map((id) => byId.get(id)))}>
                    선택한 사람 보이는 항목 정하기
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setSel(new Set())}>선택 해제</button>
                </>
              )}
            </span>
          </div>

          <div className="table-wrap">
            <table className="table acc-table">
              <thead>
                <tr>
                  <th className="col-narrow">
                    <input type="checkbox" checked={allShown} onChange={toggleAllShown} aria-label="보이는 사람 모두 선택" />
                  </th>
                  <th>아이디</th>
                  <th>이름</th>
                  <th>부서</th>
                  <th>상태</th>
                  <th>보이는 항목</th>
                  <th>마지막 로그인</th>
                  <th className="right">관리</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="acc-empty">
                      {accounts.length ? '맞는 사람이 없습니다.' : '아직 직원 계정이 없습니다 — 위에서 추가하세요.'}
                    </td>
                  </tr>
                )}
                {rows.map((a) => {
                  const st = statusOf(a);
                  const editing = editRow?.id === a.id;
                  return (
                    <tr key={a.id} className={`${sel.has(a.id) ? 'acc-sel' : ''} ${!a.active ? 'acc-off' : ''}`}>
                      <td><input type="checkbox" checked={sel.has(a.id)} onChange={() => toggleSel(a.id)} aria-label={`${a.id} 선택`} /></td>
                      <td className="mono">{a.id}</td>
                      {editing ? (
                        <>
                          <td className="acc-cell-pair">
                            <input className="input acc-cell-input" placeholder="이름" aria-label="이름" value={editRow.name} onChange={(e) => setEditRow({ ...editRow, name: e.target.value })} autoFocus />
                            <input className="input acc-cell-input acc-cell-sm" placeholder="직급" aria-label="직급" value={editRow.title} onChange={(e) => setEditRow({ ...editRow, title: e.target.value })} />
                          </td>
                          <td>
                            <input className="input acc-cell-input" value={editRow.dept} onChange={(e) => setEditRow({ ...editRow, dept: e.target.value })} />
                            <span className="acc-cell-btns">
                              <button type="button" className="btn btn-sm btn-save" disabled={busy} onClick={saveRow}>저장</button>
                              <button type="button" className="btn btn-sm" onClick={() => setEditRow(null)}>취소</button>
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="strong">
                            {a.name || <span className="dim">—</span>}
                            {a.title && <span className="acc-title">{a.title}</span>}
                            {a.admin && <span className="acc-admin" title="관리자 — 계정 관리·접속 기록, 늘 전체 항목">마스터</span>}
                            <button type="button" className="acc-pen" title="이름·직급·부서 고치기" onClick={() => setEditRow({ id: a.id, name: a.name, title: a.title, dept: a.dept })}>✎</button>
                          </td>
                          <td>{a.dept || <span className="dim">—</span>}</td>
                        </>
                      )}
                      <td>
                        <span className={`acc-st acc-st-${st.key}`}>{st.label}</span>
                        {a.fails > 0 && !a.lockedUntil && <span className="acc-fails" title="최근 15분 안에 틀린 횟수">틀림 {a.fails}</span>}
                      </td>
                      <td>
                        {a.admin ? (
                          <span className="acc-allow is-all" title="관리자는 늘 모든 항목을 봅니다">전체 · 마스터</span>
                        ) : (
                          <button type="button" className={`acc-allow ${a.allow === null ? 'is-all' : ''}`} title={allowTitle(a)} onClick={() => openEditor([a])}>
                            {allowLabel(a)} ▾
                          </button>
                        )}
                      </td>
                      <td className="dim" title={a.lastLoginIp ? `접속 ${a.lastLoginIp}` : undefined}>{when(a.lastLoginAt)}</td>
                      {/* 칸(td) 자체를 flex 로 두면 줄 높이와 어긋나 밑줄이 들뜬다 — 안쪽 div 에 둔다 */}
                      <td className="right">
                        <div className="acc-actions">
                          {a.id === me ? (
                            <span className="small">본인 — 비밀번호는 왼쪽 아래 이름에서</span>
                          ) : (
                            <>
                              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => reset(a)}>비밀번호 초기화</button>
                              {(a.lockedUntil || a.fails > 0) && (
                                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => unlock(a)}>잠금 해제</button>
                              )}
                              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => toggleActive(a)}>{a.active ? '사용 중지' : '다시 사용'}</button>
                              <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(a)}>삭제</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="footnote">
        마스터(관리자) <b>{(data.admins || []).join(', ') || '없음'}</b> — Vercel 환경변수 <code>DASH_ADMINS</code> 로 정합니다.
        계정 관리·접속 기록을 쓰고 늘 전체 항목을 봅니다.
        <br />
        공용 계정 <b>{(data.shared || []).join(', ') || '—'}</b> — 비밀번호는 환경변수(DASH_PASSWORD)로 관리하며 이 목록에는 없습니다.
        전체 항목을 보지만 계정 관리·접속 기록은 열리지 않습니다.
        <br />
        항목을 숨기면 그 카드·화면·데이터가 이 대시보드에서 막힙니다. 다만 카드가 여는 외부 시스템(yogibo.kr/off 등)은 그 시스템의 로그인으로 따로 지켜야 합니다.
        {data.store && (
          <>
            <br />
            계정 저장 위치 <code>{data.store.host}</code> · DB <code>{data.store.db}</code>
          </>
        )}
      </p>

      {editor && <AllowEditor target={editor} busy={busy} onClose={() => setEditor(null)} onSave={saveAllow} />}
      {toast && <div className={`acc-toast acc-toast-${toast.tone}`} role="status">{toast.text}</div>}
    </div>
  );
}
