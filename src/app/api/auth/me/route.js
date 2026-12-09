import { getViewer, viewerProps } from '@/lib/viewer';

/** 현재 로그인한 사람 — { id, name, role, mustChange } (proxy 가 확인해 넘긴 값) */
export async function GET() {
  const v = viewerProps(await getViewer());
  return Response.json({ success: true, id: v?.id || null, ...(v || {}) });
}

export const dynamic = 'force-dynamic';
