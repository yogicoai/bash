'use client';

import { useEffect, useRef, useState } from 'react';

/** 세션이 끊겨 다시 들어온 이유 — proxy 가 ?why= 로 넘긴다 */
const WHY = {
  again: '한 번 더 로그인해 주세요 — 비밀번호는 전과 같습니다.',
  changed: '비밀번호가 바뀌어 다시 로그인해야 합니다.',
  off: '사용이 중지된 계정입니다 — 관리자에게 문의하세요.',
  gone: '없는 계정입니다 — 관리자에게 문의하세요.',
  shared: '공용 아이디 로그인이 종료되었습니다 — 본인 Flow 아이디로 로그인해 주세요.',
};

/**
 * 아이디 칸에 처음부터 채워 두는 값 — 전환기용.
 * 지금까지 공용 비밀번호만 넣던 사람들이 "왜 아이디가 생겼지" 하지 않고 비밀번호만 넣고 들어오게 한다.
 * 개인 아이디로 한 번 들어오면 그 아이디를 이 브라우저에 기억해 다음부터는 그걸 채운다.
 */
const DEFAULT_ID = ''; // 12/14 공용 계정 종료 — 예전엔 'yogibo' 를 채워 뒀다
const LAST_ID_KEY = 'dash_last_id';

export default function LoginForm({ next = '/', why }) {
  const [id, setId] = useState(DEFAULT_ID);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pwRef = useRef(null);

  useEffect(() => {
    try {
      const last = window.localStorage.getItem(LAST_ID_KEY);
      if (last && last !== 'yogibo') setId(last); // 예전 공용 아이디가 기억돼 있으면 비운다
    } catch {
      /* 저장소를 못 쓰는 브라우저면 기본값 그대로 */
    }
    pwRef.current?.focus();
  }, []);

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
      try {
        window.localStorage.setItem(LAST_ID_KEY, json.id || id.trim().toLowerCase());
      } catch {
        /* 기억하지 못해도 로그인은 된다 */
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
        <span>아이디</span>
        <input
          value={id}
          onChange={(e) => setId(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>

      <label className="field">
        <span>비밀번호</span>
        <input
          ref={pwRef}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </label>

      <button type="submit" className="btn btn-primary" disabled={busy || !id.trim() || !password}>
        {busy ? '확인 중…' : '로그인'}
      </button>
      <p className="login-help">
        아이디는 <b>본인 Flow 아이디(이메일)</b>입니다. 처음이시면 초기 비밀번호 <b>1234</b> 로 로그인한 뒤 새 비밀번호를 정해 주세요.
        <br />
        이미 비밀번호를 바꾸신 분은 바꾼 비밀번호로 로그인해 주세요.
      </p>
    </form>
  );
}
