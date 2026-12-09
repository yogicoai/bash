import Link from 'next/link';
import { getViewer } from '@/lib/viewer';
import PasswordForm from './PasswordForm';

export const metadata = { title: '비밀번호 변경 · 요기코퍼레이션' };

/**
 * 비밀번호 변경 — 로그인 화면과 같은 카드 모양(사이드바 없이).
 * 첫 로그인(초기 비밀번호)이면 proxy 가 여기로만 보낸다 — 바꾸기 전에는 다른 화면이 안 열린다.
 */
export default async function PasswordPage() {
  const v = await getViewer();
  const forced = Boolean(v?.mustChange);

  return (
    <main className="login-wrap">
      <div className="login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="YOGI CORPORATION" className="login-logo" />
        <h1>{forced ? '새 비밀번호 정하기' : '비밀번호 변경'}</h1>
        <p className="sub">
          {v?.name ? <b>{v.name}</b> : null}
          {v?.name ? ' · ' : null}
          {v?.id}
          {forced && <><br />처음 받은 비밀번호는 다른 사람도 알 수 있어 바로 바꿉니다.</>}
        </p>

        {v?.role === 'master' ? (
          <>
            <div className="warn-banner">
              마스터 계정 비밀번호는 Vercel 환경변수 <code>DASH_PASSWORD</code> 에서 바꿉니다.
              바꾸고 다시 배포하면 예전 비밀번호로 들어와 있던 마스터 세션이 모두 끊깁니다.
            </div>
            <Link href="/" className="btn">← 대시보드로</Link>
          </>
        ) : (
          <PasswordForm forced={forced} id={v?.id || ''} />
        )}
      </div>
    </main>
  );
}
