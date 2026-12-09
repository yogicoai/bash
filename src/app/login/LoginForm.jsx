'use client';

import { useState } from 'react';

/** 세션이 끊겨 다시 들어온 이유 — proxy 가 ?why= 로 넘긴다 */
const WHY = {
  again: '다시 로그인해 주세요. 이제 각자 받은 아이디로 들어옵니다.',
  changed: '비밀번호가 바뀌어 다시 로그인해야 합니다.',
  off: '사용이 중지된 계정입니다 — 관리자에게 문의하세요.',
  gone: '없는 계정입니다 — 관리자에게 문의하세요.',
};

export default function LoginForm({ next = '/', why }) {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || '로그인에 실패했습니다.');
        setBusy(false);
        return;
      }
      // 쿠키가 심긴 뒤 서버 컴포넌트를 다시 태우기 위해 전체 이동.
      // 첫 로그인(초기 비밀번호)이면 비밀번호부터 바꾼다.
      window.location.href = json.mustChange ? '/account/password' : next;
    } catch {
      setError('서버에 연결할 수 없습니다.');
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      {error ? <div className="error">{error}</div> : why && WHY[why] && <div className="warn-banner">{WHY[why]}</div>}

      <label className="field">
        <span>아이디 (Flow 아이디)</span>
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          autoFocus
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>

      <label className="field">
        <span>비밀번호</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </label>

      <button type="submit" className="btn btn-primary" disabled={busy || !id.trim() || !password}>
        {busy ? '확인 중…' : '로그인'}
      </button>
      <p className="login-help">처음이면 비밀번호는 안내받은 초기 비밀번호입니다. 들어오면 바로 새 비밀번호로 바꿉니다.</p>
    </form>
  );
}
