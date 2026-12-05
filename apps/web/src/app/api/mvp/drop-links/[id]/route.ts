import { after } from 'next/server';
import { withWorkspaceSession } from '@/lib/mvp/api-context';
import { handleRevokeDropLink, handleUpdateDropLink } from '@/lib/mvp/drop-links-service';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withWorkspaceSession(
    'mvp drop-links PATCH',
    'Unable to update drop link.',
    async ({ session }) => {
      const { id } = await context.params;
      const body = await req.json().catch(() => null);
      return handleUpdateDropLink(session, id, body);
    }
  );
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  return withWorkspaceSession(
    'mvp drop-links DELETE',
    'Unable to revoke drop link.',
    async ({ session }) => {
      const { id } = await context.params;
      return handleRevokeDropLink(session, id, after);
    }
  );
}
