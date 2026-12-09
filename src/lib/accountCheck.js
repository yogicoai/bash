/**
 * proxy 가 직원 세션을 다시 확인할 때 쓰는 조회 — 계정이 아직 있는지·사용 중인지·
 * 세션 버전이 그대로인지, 그리고 지금 보이는 항목이 무엇인지.
 *
 * 홈 한 번 열면 요청이 열 개 넘게 한꺼번에 들어온다. 같은 사람을 매번 따로 조회하지 않게
 * 몇 초 동안은 같은 결과(진행 중인 조회 포함)를 나눠 쓴다. 저장소가 실패하면 그 실패도
 * 잠깐 기억해 두어 요청마다 다시 두드리지 않는다 — 그동안 proxy 는 쿠키에 적힌 권한으로 계속 간다.
 */
import { accountsCol } from './db';

const OK_TTL_MS = 5_000;
const ERR_TTL_MS = 10_000;
const cache = new Map(); // id → { at, promise, failed }

export function lookupAccount(id) {
  const now = Date.now();
  const hit = cache.get(id);
  if (hit && now - hit.at < (hit.failed ? ERR_TTL_MS : OK_TTL_MS)) return hit.promise;

  const entry = { at: now, failed: false, promise: null };
  entry.promise = (async () =>
    (await accountsCol()).findOne({ _id: id }, { projection: { active: 1, sv: 1, allow: 1, mustChange: 1, name: 1 } }))();
  entry.promise.catch(() => { entry.failed = true; });
  cache.set(id, entry);
  if (cache.size > 500) cache.delete(cache.keys().next().value); // 오래된 것부터 정리
  return entry.promise;
}
