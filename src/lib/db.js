/**
 * 계정 저장소 — MongoDB. onlineData 와 같은 Atlas 클러스터를 쓰되 DB 는 따로 둔다.
 *
 *   DASH_MONGODB_URI (없으면 MONGODB_URI) — 접속 주소. 코드·저장소에는 넣지 않는다(서버 환경변수에만).
 *   DASH_DB — DB 이름. 기본 'dash'. 로컬 개발은 'dash_dev' 로 두어 운영 계정을 건드리지 않는다.
 *
 * 주소가 없으면 직원 계정 기능만 꺼진다. 마스터(환경변수 계정) 로그인은 그대로 된다 —
 * 저장소가 끊겨도 관리자는 들어와서 고칠 수 있어야 하기 때문이다.
 *
 * 연결은 서버 인스턴스마다 한 번 만들어 재사용한다. 개발 중 코드가 다시 불려도
 * 연결이 쌓이지 않게 globalThis 에 둔다.
 */
import { MongoClient } from 'mongodb';

const uri = () => process.env.DASH_MONGODB_URI || process.env.MONGODB_URI || '';

/** 직원 계정 기능을 쓸 수 있는 상태인가 */
export const dbConfigured = () => Boolean(uri());

export class DbError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DbError';
  }
}

const g = globalThis;

export async function getDb() {
  if (!uri()) throw new DbError('계정 저장소(MONGODB_URI)가 설정되지 않았습니다.');
  if (!g.__dashMongo) {
    const client = new MongoClient(uri(), { serverSelectionTimeoutMS: 5000, maxPoolSize: 5 });
    g.__dashMongo = client.connect().catch((e) => {
      g.__dashMongo = null; // 실패한 연결을 붙잡고 있지 않는다 — 다음 요청에서 다시 시도
      throw e;
    });
  }
  const client = await g.__dashMongo;
  return client.db(process.env.DASH_DB || 'dash');
}

/**
 * 지금 어디에 저장하는지 — 마스터 화면에 보여 줄 서버 이름과 DB 이름만.
 * 접속 주소의 아이디·비밀번호는 빼고 호스트만 꺼낸다.
 */
export function storeInfo() {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/.exec(uri());
  if (!m) return null;
  return { host: m[1].split(',')[0], db: process.env.DASH_DB || 'dash' };
}

/** accounts — 직원 계정 한 사람당 한 문서, _id 는 Flow 아이디(소문자) */
export async function accountsCol() {
  return (await getDb()).collection('accounts');
}

/**
 * pending_accounts — 아이디 입력 대기 명단. Flow 명단에서 이름·직급·부서만 먼저 넣어 두고,
 * 마스터가 아이디를 채우면 그때 accounts 로 옮겨 간다. 계정이 아니라서 로그인과는 상관없다.
 */
export async function pendingCol() {
  return (await getDb()).collection('pending_accounts');
}

/**
 * access_log — 누가 언제 어느 화면·항목을 열었나(lib/activity.js). 관리자만 본다.
 * ACCESS_KEEP_DAYS 가 지나면 Mongo 가 알아서 지운다(TTL). 인덱스는 인스턴스마다 처음 한 번만 만든다.
 */
export const ACCESS_KEEP_DAYS = 180;
export async function accessCol() {
  const col = (await getDb()).collection('access_log');
  if (!g.__dashAccessIndex) {
    g.__dashAccessIndex = Promise.all([
      col.createIndex({ at: 1 }, { expireAfterSeconds: ACCESS_KEEP_DAYS * 86400 }),
      col.createIndex({ u: 1, at: -1 }),
    ]).catch((e) => {
      g.__dashAccessIndex = null;
      console.warn('[dash activity] access_log 인덱스 생성 실패', e?.message);
    });
  }
  await g.__dashAccessIndex;
  return col;
}

/**
 * login_fail — 아이디별 연속 실패 횟수. expireAt 이 지나면 Mongo 가 알아서 지운다(TTL).
 * 인덱스는 인스턴스마다 처음 한 번만 만든다(이미 있으면 그대로 넘어간다).
 */
export async function failsCol() {
  const col = (await getDb()).collection('login_fail');
  if (!g.__dashFailIndex) {
    g.__dashFailIndex = col.createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }).catch((e) => {
      g.__dashFailIndex = null;
      console.warn('[dash auth] login_fail 인덱스 생성 실패', e?.message);
    });
  }
  await g.__dashFailIndex;
  return col;
}
