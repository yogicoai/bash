# 요기코퍼레이션 (dash)

흩어져 있던 사내 대시보드의 **단일 진입점**. Cafe24에 HTML을 FTP로 올리던 방식을 대체한다.

```
dash (이 앱)          유일한 프론트엔드 — 로그인 · 화면 · 프록시 · 팝업
onlineData/lib        데이터/집계 레이어 (모듈 59개)
web.js / offorder     오프라인 원천 API (Express, cloudtype 배포)
```

## 실행

```bash
npm install
npm run dev        # http://localhost:5800
```

`.env.example`를 `.env.local`로 복사해서 값을 채운다.

| 변수 | 설명 |
|---|---|
| `DASH_USERS` | 계정 목록 — `아이디:비밀번호` 를 쉼표로 구분 |
| `DASH_PASSWORD` | (구방식) `DASH_USERS` 가 비었을 때만 쓰는 단일 비밀번호 |
| `DASH_SESSION_SECRET` | 세션 쿠키 서명 키 (랜덤 64자 hex) |
| `DASH_ADMINS` | 마스터(관리자) 아이디 — 쉼표 구분. 계정 관리·접속 기록은 이 사람들만 연다 (아래 "마스터 · 접속 기록") |
| `DASH_APP_TOKENS` | 다른 사내 앱(imgCreate 등)을 대시보드 계정으로 로그인시킬 때의 앱 토큰 — `앱이름:토큰` 쉼표 구분 (아래 "다른 앱 로그인") |
| `REALTIME_API` · `OFFORDER_API` | 오프라인 원천 API 주소 |
| `NEXT_PUBLIC_ZONE_*` | 독립 앱 주소 (미설정 시 로컬 dev 기본값) |

## 로그인

계정은 DB 없이 `DASH_USERS` 환경변수로만 관리한다.

```
DASH_USERS=yogico:비밀번호, design:sha256:9f86d08…, staff:비밀번호
```

- 비밀번호는 **평문 또는 `sha256:<hex>`** 를 쓴다. 해시는 `npm run hash -- <비밀번호>` 로 만든다.
- **계정 철회는 그 줄을 빼면 끝**이다. 누가 로그인했는지는 세션에 남고 사이드바 하단에 표시된다.
- 없는 아이디와 틀린 비밀번호는 **같은 메시지·같은 지연**으로 응답한다(계정 존재 여부가 새지 않게).
- `DASH_USERS` 를 비우면 기존 `DASH_PASSWORD` 단일 비밀번호 모드로 동작한다(아이디 칸이 사라진다).

세션은 HMAC-SHA256 서명 쿠키(12시간)다. Web Crypto만 써서 Edge(proxy)와 Node 양쪽에서 검증된다.

### 마스터 · 접속 기록 (2026-12-09)

- **마스터(관리자)** 는 `DASH_ADMINS=아이디, 아이디` 에 적은 직원 계정이다. 계정 관리(`/settings/accounts`)와
  접속 기록(`/settings/activity`)이 이 사람들에게만 열리고, 늘 모든 항목을 본다. 명단은 공개 저장소에 두지 않으려고 환경변수에 둔다.
  비어 있으면 아무에게도 관리 화면이 열리지 않는다. 빼면 다음 요청부터 막힌다.
- **공용 계정**(`DASH_PASSWORD` 의 `yogibo`)은 모든 항목을 보지만 **관리자가 아니다** — 계정 관리·접속 기록이 숨겨진다.
- 관리 API 는 쿠키만 믿지 않고 저장소에서 그 계정이 지금도 쓰는 중인지·비밀번호가 그대로인지 다시 본다([src/lib/viewer.js](src/lib/viewer.js) `requireMaster`).
  본인 계정은 관리 화면에서 사용 중지·삭제·초기화할 수 없다.
- **접속 기록**([src/lib/activity.js](src/lib/activity.js), 저장소 `access_log`, 180일 뒤 자동 삭제)
  - 로그인 · dash 안 화면 이동 · 카드/사이드바로 연 항목(팝업) · 📖 설명서 · 새 창/바깥 링크를 한 줄씩 남긴다.
  - 브라우저는 [src/lib/track.js](src/lib/track.js) 로 `POST /api/opened` 를 부른다. 누가 했는지는 보낸 값이 아니라 로그인으로 정하고,
    항목 이름·주소는 `links.js` 에서 다시 찾는다. 바깥 주소는 `?` 뒤를 버린다. 한 사람 1분 60건까지.
  - 팝업은 모두 `EmbedModal` 의 `open()` 을 지나므로 거기서 남기고, 바깥 `<a>` 클릭은 [ActivityTracker](src/components/ActivityTracker.jsx) 가 한곳에서 받는다.
    기록하지 않을 링크에는 `data-notrack` 을 단다. 팝업·새 창 안에서 누른 것은 남지 않는다.

### 다른 앱 로그인 (2026-12-09, imgCreate)

다른 사내 앱이 대시보드 아이디·비밀번호로 로그인하게 하는 서버끼리의 API. 브라우저는 부르지 않는다.

- `POST /api/apps/login` `{ id, password, ip }` → `{ success, id, name, role, ver }` — 대시보드 로그인과 같은 확인([src/lib/login.js](src/lib/login.js)), 틀린 횟수 잠금도 같이 센다.
  초기 비밀번호 상태인 직원은 거절한다(대시보드에서 먼저 바꾸게).
- `POST /api/apps/check` `{ id, ver }` → `{ success, valid, why }` — 비밀번호 변경·초기화·사용 중지·삭제·마스터 비밀번호 변경 뒤에는 `valid: false`.
- 인증: `Authorization: Bearer <앱 토큰>`. `DASH_APP_TOKENS=imgcreate:<토큰>` (앱마다 따로, 32자 이상). 비어 있으면 닫힌다(503).
  앱 하나를 끊으려면 그 줄만 빼면 된다 — 그 앱의 세션도 다음 확인 때 끊긴다.

## 보기 모드

홈 우상단에서 두 가지를 오간다. 선택은 localStorage에 남는다.

| 모드 | 동작 |
|---|---|
| **한 페이지** (기본) | 사이드바를 숨기고 카드만. 누르면 **내부 화면까지 전부 팝업**으로 뜬다 |
| 내비게이션 | 사이드바로 이동하는 일반 대시보드 |

내부 화면도 같은 출처라 iframe으로 띄울 수 있다. 다만 셸이 중첩되므로
팝업으로 열 때 `?bare=1`을 붙여 사이드바를 벗긴다(`AppFrame`에서 처리).

## 화면 구성

홈은 **업무 도메인**으로만 나눈다. `src/lib/links.js` 하나가 홈 카드와 사이드바의
단일 진실 공급원이라, 항목을 더하거나 상태를 바꿀 때 여기만 고치면 된다.

### 오프라인

| 화면 | 상태 | 원본 |
|---|---|---|
| 매장 창고재고 | dash 화면 | `창고재고.html` |
| 물류센터 재고 | dash 화면 | `재고관리.html` |
| 오프라인 관리시스템 (주간보고) | 팝업 | `주간보고.html` |
| 매장직원 통합관리 | 팝업 | `매장매니저관리프로그램.html` |
| 오프라인 주문서 · 주문서 관리자 | 팝업 | Cafe24 상품·쿠폰 API 연동 |

### 영업

| 화면 | 상태 | 원본 |
|---|---|---|
| 영업분석 | dash 화면 | `영업분석.html` |
| Y리그 현황 | dash 화면 | `Y리그현황.html` |
| Y리그 누적랭킹 | dash 화면 | `Y리그 누적랭킹.html` |

### 온라인 · 마케팅 · B2B · CS · 디자인

독립 앱들이다. **다시 만들지 않고 팝업(iframe)으로 띄운다.** 배포본(Vercel) 주소를 기본으로 쓰고,
6곳 모두 `X-Frame-Options`·CSP `frame-ancestors`가 없어 삽입이 가능하다.

| 도메인 | 화면 | 주소 |
|---|---|---|
| 온라인 | 온라인 판매분석 | `on-iota-three.vercel.app` |
| 온라인 | 온라인 일일매출 | `on-iota-three.vercel.app/api/report?date=오늘` |
| 마케팅 | 광고 통합 | `mkt-sage.vercel.app` |
| 마케팅 | 블로그 통계 | `blog-livid-sigma-32.vercel.app` |
| B2B | B2B 메일 마케팅 | `mktcr.vercel.app/send` |
| CS | CS 셀프가이드 | `cs-fawn-alpha.vercel.app/admin` |
| 디자인 | 디자인 빌더 | `design-t-omega.vercel.app` |

일일매출은 날짜 파라미터가 필요해서 **누를 때 한국 기준 오늘 날짜**를 붙인다(`zones.js`의 `resolveHref`).

`NEXT_PUBLIC_ZONE_*` 로 덮어쓰면 로컬 개발본을 볼 수 있다. 그때만 팝업 상단에 실행 명령이 안내된다.
로컬 dev 포트는 원래 mkboard·BlogData·cs-self-guide가 모두 3000이라 겹쳐서,
각 앱 `package.json`의 `dev`/`start`에 `-p`를 붙여 나눠 두었다
(5200 onlineData · 5600 mktCl · 5810 mkboard · 5820 BlogData · 5830 cs-self-guide).

## 데이터 내려받기 · MCP (`/data`)

화면이 쓰는 원장을 CSV/JSON으로 받는다. 고객 개인정보는 포함하지 않는다.
데이터셋 5종 — 오프라인 매출 원장 · Y리그 좌수 실적 · Y리그 일자별 좌수 · 물류센터 재고 · 매장 창고재고.

**채팅으로 확인하기(MCP)** — `onlineData`의 MCP 서버가 온라인·오프라인 데이터를 함께 노출한다.
Claude Desktop에 연결하면 화면을 열지 않고 대화로 물어볼 수 있다.

```
원격 엔드포인트  https://port-0-yogibo-onmcp-lzgmwhc4d9883c97.sel4.cloudtype.app/mcp
헬스체크        같은 호스트의 /health
인증           Authorization: Bearer <MCP_TOKEN>
```

⚠️ `app.cloudtype.io/@…` 주소는 배포 **콘솔**이라 Claude가 붙을 수 없다. 위 `/mcp` 주소를 써야 한다.

## 원천 API (오프라인)

| 이름 | 배포 | 로컬 소스 |
|---|---|---|
| **realtime** | `port-0-realtime-…cloudtype.app` | `Desktop/DB 데이터/실시간 상품전송/실시간 순위/web.js` |
| **offorder** | `port-0-offorder-…cloudtype.app` | `Desktop/오프라인/index.js` |

**두 서버 모두 라우트에 인증이 없다.** 그래서 브라우저가 직접 부르지 못하게 하고,
모든 호출을 서버사이드 프록시로 통과시킨다.

```
/api/rt/api/warehouse-stock   →  {REALTIME_API}/api/warehouse-stock
/api/off/api/work-hours       →  {OFFORDER_API}/api/work-hours
```

- 업스트림 주소가 클라이언트 번들에 남지 않는다
- 접근 통제가 dash 로그인 하나로 묶인다
- 엑셀 다운로드처럼 JSON이 아닌 응답도 그대로 통과한다

## 화면 만드는 패턴

```
src/app/<경로>/page.jsx        서버 컴포넌트 — searchParams 파싱 후 PageShell로 감싼다
src/app/<경로>/*.jsx           'use client' — 화면 로직
src/lib/api.js                 rtGet / offGet — 프록시로만 나간다
src/hooks/useAsync.js          { data, error, loading, reload }, skip 옵션 지원
src/components/PageShell.jsx   제목 + 액션 (내비게이션은 사이드바가 담당)
src/components/DataState.jsx   로딩 / 에러 / 빈 상태
```

원천 API는 HTTP 200에 `{ success:false, message }`를 실어 보내는 경우가 있어서
`api.js`가 이를 에러로 승격시킨다. 401이면 로그인으로 보낸다.

## 디자인

`design-t-omega.vercel.app`(요기보 디자인 빌더)의 토큰을 따른다 — 라이트 본문 +
좌측 다크 사이드바, accent `#2563eb`, brand `#fe6326`, radius 10px, Pretendard Variable.

**예외: 원본 HTML이 있는 화면은 원본 디자인을 유지한다.**
Y리그는 원본의 다크 네이비 헤더 + 시안(`#00bdd4`) 구성을 그대로 쓰며,
공통 토큰과 섞이지 않도록 `src/app/yleague.css`에 격리해 두었다.

## 판매분석 두 벌

`영업분석.html`과 `매장별판매데이터분석자료.html`은 **20줄만 다른 같은 대시보드**였다.
그 차이를 `src/lib/sales/config.js`의 `VARIANTS` 두 벌로 흡수했고,
지금은 `analysis`(EPP 별도 분류) 하나만 라우트로 노출한다.

| | `analysis` | `byStore` |
|---|---|---|
| EPP 충전재 | `프리미엄EPP`로 별도 분류 | `프리미엄`에 합산 |
| 커버 색상 제외 | 기본 목록 | `유니콘`·`도그` 추가 |

`VARIANTS`에 정규식이 들어 있어 서버 컴포넌트에서 객체째 넘기면 직렬화 경계를 넘지 못한다.
그래서 페이지는 `variantKey` 문자열만 넘기고 클라이언트에서 설정을 찾는다.

집계 규칙(원본 유지): 정산성 항목(교환·차액·배송비 등)과 `요기보매니저영업` 제외,
매장 목록은 해당 기간에 매출이 발생한 곳만, CVR = 구매건수 ÷ 방문수,
매장 리포트의 월 추세는 최근 월이 부분월이면 직전 월도 같은 일자까지만 잘라 비교.

## Y리그 노출 보정 — `src/lib/yleague/rules.js`

`onlineData/lib/jwasuLeague.js`는 **원천 집계만** 한다. 실제 화면의 보정은
`Y리그현황.html` 안에만 있었고, 그걸 `rules.js`로 회수했다. **규칙이 바뀌면 여기만 고친다.**

| 규칙 | 내용 | 발동 |
|---|---|---|
| 매장 화이트리스트 | 하남스타필드는 한철우만 노출 | 상시 |
| 근무지 이동 분리 | 조혜빈 6/26 기준 신세계본점 → 현대무역센터 | 상시 |
| 프록시 매장 재배치 | `요기보매니저영업` 주문을 담당자 등록 매장으로 | 상시 |
| 좌수 수기 보정 | 조혜빈 신세계본점 116 / 현대무역센터 66 | 2026-06 |
| 기간 비노출 | 조혜빈(신세계본점) 좌수왕에서 숨김 | 2026-07~ |
| 순위 제외 | 현대무역센터 — 현황은 색상 구분, 누적은 월1등 계산에서만 제외 | 2026-07 |
| 누적 전용 제외 | 유승언·정민서 상시 제외 / 임건희 캐스트 수기 패치 | 누적랭킹 |

매니저 조회 방식도 두 화면이 다르다 — 현황은 strict(매장 일치만, 동명이인 오염 방지),
누적은 loose(이름 폴백). 원본이 그랬고 통일하면 숫자가 바뀐다.

**누적랭킹은 월 단위로 캐시**한다. 누적 달성/미달성은 1월~선택월이 모두 필요하지만
각 달은 최대 한 번만 호출된다(월을 낮추면 요청 0건). `조회하기`가 강제 새로고침.

**한계** — 누적랭킹은 `LEAGUE_YEAR`(2026) 1월부터 순회한다. 원본이 연도를 하드코딩하고
있었고 그대로 유지했다. 해가 바뀌면 `rules.js`의 `LEAGUE_YEAR`를 고쳐야 한다.

## 재고 화면 두 개는 대상이 다르다

| dash 화면 | 대상 | 원본 |
|---|---|---|
| **매장 창고재고** (`/stock/warehouse`) | 매장 뒤 창고 — 매장별로 조회 | `창고재고.html` |
| **물류센터 재고** (`/stock/center`) | 물류센터 창고 — 분류별 + 일자별 스냅샷 | `재고관리.html` |

### 매장 창고재고 데이터 주의

`/api/warehouse-stock`은 매장명(`store_tokens`의 키)을 이카운트 창고명과 이름 규칙으로 매칭한다.
**2026-08-03 스냅샷 기준 28개 매장 중 10개만 매칭된다** — 나머지는 창고 스냅샷(`warehouse.stocks`)에
해당 창고가 없어서 "매핑된 창고를 찾을 수 없습니다"가 뜬다. 원본 HTML도 동일하게 동작한다.
화면 문제가 아니라 이카운트 적재 범위 문제다.

매칭되는 매장: 롯데대구 · 롯데동탄 · 롯데안산 · 스타필드고양 · 스타필드하남 ·
신세계센텀시티몰 · 현대미아 · 김포공항 롯데몰(= 롯데몰김포공항) · 신세계본점

### 물류센터 재고 규칙 (원본 유지)

- `제외` 카테고리와 이름에 `EPP`가 든 품목은 화면에서 숨김 (4135 → 751)
- 표기 보정: 상품명의 `사스` → `사이너스`
- 안전재고 = 수량 4~10, 재고소진 = 수량 ≤3
- 커버 탭은 2단계 — 요기보/줄라/럭스/기타 그룹 후 상품명별 상세
- 품절(수량 ≤0)은 어떤 정렬에서도 항상 맨 아래
- 일자별 스냅샷은 기간 내 엑셀을 0.6초 간격으로 순차 다운로드

## 이관하지 않는 것

Cafe24에 **토큰이 붙은 URL이 이미 매장에 배포되어 있어** 그대로 두어야 하는 화면들이다.

- 매장직원 통합관리 — `/off/admin/index.html?key={토큰}`. 매장용 메뉴 허브라
  dash 사이드바와 역할이 겹치기도 한다. 쓰기 API는 없고 조회 2건뿐.
- 오프라인 주문서 · 주문서 관리자 — Cafe24 상품·쿠폰 API에 물려 있다.
- 오프라인 관리시스템(주간보고) — 매장이 토큰 링크로 접근한다.
#   b a s h  
 