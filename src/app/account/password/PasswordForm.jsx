'use client';

import Link from 'next/link';
import { useState } from 'react';

/** 서버(lib/accounts.js passwordProblem)와 같은 규칙 — 누르기 전에 미리 보여 주기만 한다 */
function rules(pw, id) {
  const local = String(id || '').toLowerCase().split('@')[0];
  return [
    { ok: pw.length >= 8, text: '8자 이상' },
    { ok: /[A-Za-z]/.test(pw) && /[0-9]/.test(pw), text: '영문과 숫자 함께' },
    { ok: !/\s/.test(pw), text: '띄어쓰기 없이' },
    { ok: !(local.length >= 4 && pw.toLowerCase().includes(local)), text: '아이디가 들어가지 않게' },
  ];
}

export default function PasswordForm({ forced, id }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const checks = rules(next, id);
  const ready = checks.every((c) => c.ok) && next === again && (forced || current);

  async function onSubmit(e) {
    e.preventDefault();
    if (next !== again) return setError('새 비밀번호 두 칸이 서로 다릅니다.');
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/account/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ current, next }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      if (!res.ok || !json.success) {
        setError(json.error || '바꾸지 못했습니다.');
        setBusy(false);
        return;
      }
      setDone(true);
      setTimeout(() => { window.location.href = '/'; }, 900);
    } catch {
      setError('서버에 연결할 수 없습니다.');
      setBusy(false);
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  }

  if (done) return <div className="ok-banner">바꿨습니다. 대시보드로 이동합니다…</div>;

  return (
    <form onSubmit={onSubmit}>
      {error && <div className="error">{error}</div>}

      {!forced && (
        <label className="field">
          <span>지금 비밀번호</span>
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
      )}
      {/* 비밀번호 관리자가 어느 계정의 새 비밀번호인지 알게 아이디를 숨겨 둔다 */}
      <input type="text" name="username" value={id} autoComplete="username" readOnly hidden />
      <label className="field">
        <span>새 비밀번호</span>
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" autoFocus={forced} />
      </label>
      <ul className="pw-rules">
        {checks.map((c) => (
          <li key={c.text} className={next ? (c.ok ? 'ok' : 'no') : ''}>{c.ok && next ? '✓' : '·'} {c.text}</li>
        ))}
      </ul>
      <label className="field">
        <span>새 비밀번호 한 번 더</span>
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
      </label>
      {again && next !== again && <p className="pw-mismatch">두 칸이 서로 다릅니다.</p>}

      <button type="submit" className="btn btn-primary" disabled={busy || !ready}>
        {busy ? '바꾸는 중…' : '비밀번호 바꾸기'}
      </button>

      <div className="pw-foot">
        {forced ? (
          <button type="button" className="linkish" onClick={logout}>나중에 하기 (로그아웃)</button>
        ) : (
          <Link href="/" className="linkish">← 대시보드로</Link>
        )}
      </div>
    </form>
  );
}
