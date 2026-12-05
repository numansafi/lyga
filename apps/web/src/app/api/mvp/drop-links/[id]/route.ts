import { after } from 'next/server';
import { withWorkspaceSession } from '@/lib/mvp/api-context';
import { handleRevokeDropLink } from '@/lib/mvp/drop-links-service';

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
