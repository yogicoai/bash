'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEmbed } from './EmbedModal';
import { resolveHref } from '@/lib/zones';
import { ThemeToggle } from './Theme';

/** 관리자(마스터) 화면 — 사이드바 "관리" 묶음과 홈 머리 계정 자리(AccountChip)가 같이 쓴다 */
export const ADMIN_LINKS = [
  { href: '/settings/accounts', icon: '🔐', name: '계정 관리' },
  { href: '/settings/activity', icon: '📊', name: '접속 기록' },
];

/**
 * 좌측 사이드바.
 * groups — 이 사람에게 허락된 카드만 남긴 목록(레이아웃이 서버에서 걸러 넘긴다).
 * viewer — { id, name, role, shared } · 관리자(role 'master', DASH_ADMINS)면 맨 아래 "관리" 묶음이 붙는다.
 *          공용 계정(shared, yogibo)은 비밀번호를 여기서 못 바꾸므로 이름에 링크를 걸지 않는다.
 */
export default function Sidebar({ viewer, groups = [] }) {
  const pathname = usePathname();
  const { open } = useEmbed();
  const isMaster = viewer?.role === 'master';

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  return (
    <aside className="sidebar">
      <Link href="/" className="sb-brand">
        {/* 로고에 이미 사명이 들어 있어 이름을 글자로 또 쓰지 않는다 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="YOGI CORPORATION" className="sb-logo" />
        <span className="sb-brand-sub">통합 대시보드</span>
      </Link>

      <nav className="sb-nav">
        {groups.map((group) => (
          <div className="sb-group" key={group.id}>
            <div className="sb-group-label">{group.title}</div>
            {group.items.map((item) => {
              if (item.status === 'planned') {
                return (
                  <span className="sb-item sb-item-planned" key={item.name} title="준비 중">
                    <span className="sb-ic">{item.icon}</span>
                    <span className="sb-label">{item.name}</span>
                    <span className="sb-tag">예정</span>
                  </span>
                );
              }

              // 외부 화면은 팝업(iframe)으로 — 사이드바를 유지한 채 위에 띄운다
              if (item.slug && !item.windowOnly) {
                return (
                  <button type="button" className="sb-item" key={item.name} onClick={() => open({ ...item, href: resolveHref(item) })}>
                    <span className="sb-ic">{item.icon}</span>
                    <span className="sb-label">{item.name}</span>
                    <span className="sb-ext" title="팝업으로 열림">⧉</span>
                  </button>
                );
              }

              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={`sb-item ${pathname === item.href ? 'active' : ''}`}
                >
                  <span className="sb-ic">{item.icon}</span>
                  <span className="sb-label">{item.name}</span>
                </Link>
              );
            })}
          </div>
        ))}

        {isMaster && (
          <div className="sb-group">
            <div className="sb-group-label">관리</div>
            {ADMIN_LINKS.map((l) => (
              <Link key={l.href} href={l.href} className={`sb-item ${pathname === l.href ? 'active' : ''}`}>
                <span className="sb-ic">{l.icon}</span>
                <span className="sb-label">{l.name}</span>
              </Link>
            ))}
          </div>
        )}
      </nav>

      <div className="sb-foot sb-foot-theme"><ThemeToggle /></div>
      <div className="sb-foot">
        {viewer && (
          viewer.shared ? (
            <span className="sb-me" title={`${viewer.id} — 공용 계정 (비밀번호는 Vercel 환경변수에서 관리)`}>
              {viewer.id} <i className="sb-role">공용</i>
            </span>
          ) : (
            <Link href="/account/password" className="sb-me sb-me-link" title={`${viewer.id} · 눌러서 비밀번호 변경`}>
              {viewer.name || viewer.id}
              {isMaster && <i className="sb-role">마스터</i>}
            </Link>
          )
        )}
        <button type="button" className="sb-logout" onClick={logout}>
          로그아웃
        </button>
      </div>
    </aside>
  );
}
