import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createJsonFileStore } from '@/lib/local-json-store';
import { getBlobStorage } from '@/lib/mvp/adapters/blob-storage';
import { checkRateLimit, isAuthWorkspaceMatch } from '@/lib/mvp/api-context';
import { AUTH_COOKIE_NAME, decodeAuthToken } from '@/lib/mvp/auth';
import { decodeSessionToken, SESSION_COOKIE_NAME } from '@/lib/mvp/session';
import { getWorkspaceState } from '@/lib/mvp/workspace-store';
import { getSupabaseAdmin } from '@/lib/supabase-admin';

const VALID_CATEGORIES = new Set(['bug', 'idea', 'other']);
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB per file

const localFeedbackStore = createJsonFileStore<unknown[]>({
  filename: 'feedback.json',
  envDirVar: 'LYGA_MVP_DIR',
  defaultValue: () => [],
});

interface FeedbackAttachmentMeta {
  blobKey: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

function sanitizeAttachmentName(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? 'attachment';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'attachment').slice(0, 80);
}

export async function POST(req: Request) {
  if (!checkRateLimit(req, 'feedback', 10, 60_000)) {
    return NextResponse.json({ error: 'Too many feedback submissions. Try again shortly.' }, { status: 429 });
  }
  try {
    const cookieStore = await cookies();
    const auth = decodeAuthToken(cookieStore.get(AUTH_COOKIE_NAME)?.value);
    const session = decodeSessionToken(cookieStore.get(SESSION_COOKIE_NAME)?.value);
    if (!auth && !session) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
    }
    if (session) {
      const state = await getWorkspaceState(session.workspaceId, session.deviceId);
      if (!state || !isAuthWorkspaceMatch(state.workspace.user_id, auth)) {
        return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
      }
    }

    const contentType = req.headers.get('content-type') ?? '';
    let rawCategory: unknown;
    let rawMessage: unknown;
    const uploadedFiles: File[] = [];

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData().catch(() => null);
      if (!formData) {
        return NextResponse.json({ error: 'Invalid form submission.' }, { status: 400 });
      }
      rawCategory = formData.get('category');
      rawMessage = formData.get('message');
      for (const value of formData.getAll('files')) {
        if (value instanceof File && value.size > 0) {
          uploadedFiles.push(value);
        }
      }
    } else {
      const body = (await req.json().catch(() => null)) as {
        category?: unknown;
        message?: unknown;
      } | null;
      rawCategory = body?.category;
      rawMessage = body?.message;
    }

    if (uploadedFiles.length > MAX_ATTACHMENTS) {
      return NextResponse.json(
        { error: `You can attach up to ${MAX_ATTACHMENTS} files.` },
        { status: 400 }
      );
    }

    for (const file of uploadedFiles) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        return NextResponse.json(
          { error: 'Each attachment must be 5 MB or smaller.' },
          { status: 400 }
        );
      }
    }

    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if ((!message && uploadedFiles.length === 0) || message.length > 2000) {
      return NextResponse.json(
        { error: 'Feedback must be between 1 and 2,000 characters, or include an attachment.' },
        { status: 400 }
      );
    }

    const category =
      typeof rawCategory === 'string' && VALID_CATEGORIES.has(rawCategory)
        ? rawCategory
        : 'other';

    const feedbackId = crypto.randomUUID();
    const attachments: FeedbackAttachmentMeta[] = [];

    if (uploadedFiles.length > 0) {
      const storage = getBlobStorage();
      for (const file of uploadedFiles) {
        const safeName = sanitizeAttachmentName(file.name);
        const blobKey = `feedback/${feedbackId}/${crypto.randomUUID()}-${safeName}`;
        const bytes = new Uint8Array(await file.arrayBuffer());
        await storage.putBlob(blobKey, bytes, file.type || 'application/octet-stream');
        attachments.push({
          blobKey,
          name: safeName,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: bytes.byteLength,
        });
      }
    }

    const entry = {
      id: feedbackId,
      category,
      message: message || '[Attachment]',
      attachments,
      userId: auth?.userId ?? null,
      email: auth?.email?.toLowerCase() ?? null,
      workspaceId: session?.workspaceId ?? null,
      createdAt: new Date().toISOString(),
    };

    const supabase = getSupabaseAdmin();
    if (supabase) {
      const insertRow: Record<string, unknown> = {
        id: entry.id,
        category: entry.category,
        message: entry.message,
        user_id: entry.userId,
        email: entry.email,
        workspace_id: entry.workspaceId,
        created_at: entry.createdAt,
      };
      if (entry.attachments.length > 0) {
        insertRow.attachments = entry.attachments;
      }

      let { error: insertErr } = await supabase.from('feedback').insert(insertRow);
      if (insertErr && entry.attachments.length > 0 && insertErr.message?.includes('attachments')) {
        console.warn('[mvp feedback] attachments column missing; run supabase/migrations/0016_feedback_attachments.sql');
        delete insertRow.attachments;
        ({ error: insertErr } = await supabase.from('feedback').insert(insertRow));
      }
      if (insertErr && insertErr.code !== 'PGRST205') {
        throw new Error(`Supabase feedback insert error: ${insertErr.message}`);
      }
      if (insertErr?.code === 'PGRST205') {
        console.warn('[mvp feedback] public.feedback table not found; run supabase/migrations/0004_feedback.sql');
      }
    } else {
      await localFeedbackStore.withLock(async () => {
        const existing = await localFeedbackStore.read();
        existing.push(entry);
        await localFeedbackStore.write(existing);
      });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[mvp feedback POST]', err);
    return NextResponse.json({ error: 'Unable to send feedback.' }, { status: 500 });
  }
}
