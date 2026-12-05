import { withWorkspaceSession } from '@/lib/mvp/api-context';
import {
  handleCreateDropLink,
  handleListDropLinks,
} from '@/lib/mvp/drop-links-service';

export async function GET() {
  return withWorkspaceSession(
    'mvp drop-links GET',
    'Unable to list drop links.',
    async ({ session }) => handleListDropLinks(session)
  );
}

export async function POST(req: Request) {
  return withWorkspaceSession(
    'mvp drop-links POST',
    'Unable to create drop link.',
    async ({ session }) => {
      const body = await req.json().catch(() => null);
      return handleCreateDropLink(session, body);
    }
  );
}
