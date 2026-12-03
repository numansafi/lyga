import { getSupabaseAdmin } from '../../supabase-admin.ts';
import { LocalJsonWorkspaceAdapter } from './local-workspace-adapter.ts';
import { SupabaseWorkspaceAdapter } from './supabase-workspace-adapter.ts';
import type { WorkspaceRepository } from './workspace-repository.types.ts';

export * from './workspace-repository.types.ts';
export { LocalJsonWorkspaceAdapter, SupabaseWorkspaceAdapter };

const localRepository = new LocalJsonWorkspaceAdapter();

export function getWorkspaceRepository(): WorkspaceRepository {
  const supabase = getSupabaseAdmin();
  if (supabase) {
    return new SupabaseWorkspaceAdapter(supabase);
  }
  return localRepository;
}
