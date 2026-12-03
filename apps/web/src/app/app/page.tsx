import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import {
  loadSessionWorkspaceSnapshot,
  type WorkspaceSnapshotResult,
} from '@/lib/mvp/workspace-snapshot';
import { WorkspaceClient } from './WorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function WorkspacePage() {
  const cookieStore = await cookies();
  let snapshot: WorkspaceSnapshotResult | null = null;

  try {
    snapshot = await loadSessionWorkspaceSnapshot(cookieStore, after);
  } catch (err) {
    console.error('[mvp workspace SSR]', err);
    snapshot = null;
  }

  if (snapshot?.status === 'unauthenticated') {
    redirect('/login');
  }

  return (
    <WorkspaceClient
      initialPayload={snapshot?.status === 'ready' ? snapshot.payload : null}
    />
  );
}
