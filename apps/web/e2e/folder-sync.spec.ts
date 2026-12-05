import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const E2E_MVP_PATH = path.join(os.tmpdir(), 'lyga-e2e-data', 'mvp.json');

interface PageGuards {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: number[];
  assertClean: () => void;
}

function attachPageGuards(page: Page): PageGuards {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: number[] = [];

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(res.status());
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    assertClean: () => {
      expect(pageErrors, 'Uncaught page errors').toEqual([]);
      expect(consoleErrors, 'Unexpected console.error messages').toEqual([]);
      expect(serverErrors, 'HTTP >= 500 server responses').toEqual([]);
    },
  };
}

async function signInLocalDev(page: Page, guards: PageGuards, email: string): Promise<void> {
  await Promise.all([
    page.waitForResponse(
      (res) => res.url().includes('/api/auth/session') && res.request().method() === 'GET'
    ),
    page.goto('/login'),
  ]);
  const authRes = await page.request.post('/api/auth/session', {
    data: { devEmail: email },
  });
  expect(authRes.status()).toBe(200);
  guards.consoleErrors.length = 0;
}

async function openAppAndGetWorkspaceId(page: Page): Promise<string> {
  const [wsRes] = await Promise.all([
    page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === '/api/mvp/workspace' &&
        res.request().method() === 'GET' &&
        res.status() === 200
    ),
    page.goto('/app'),
  ]);
  const wsBody = (await wsRes.json()) as { workspace?: { id?: string } };
  const workspaceId = wsBody.workspace?.id ?? '';
  expect(workspaceId).toBeTruthy();
  await expect(page.getByRole('heading', { level: 1, name: 'My Lyga' })).toBeVisible();
  return workspaceId;
}

async function upgradeWorkspaceToPro(workspaceId: string): Promise<void> {
  const raw = await fs.readFile(E2E_MVP_PATH, 'utf8');
  const db = JSON.parse(raw) as {
    workspaces: Array<{ id: string; plan?: string; stripe_customer_id?: string | null }>;
  };
  const ws = db.workspaces.find((w) => w.id === workspaceId);
  expect(ws).toBeTruthy();
  if (ws) {
    ws.plan = 'pro';
    ws.stripe_customer_id = 'cus_e2e_folder_sync';
  }
  await fs.writeFile(E2E_MVP_PATH, JSON.stringify(db, null, 2), 'utf8');
}

async function installMockDirectoryPicker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const files: Record<string, number[]> = {};
    (window as unknown as { __lygaMockFolderFiles: Record<string, number[]> }).__lygaMockFolderFiles =
      files;

    const mockDirHandle = {
      name: 'Lyga Drops',
      queryPermission: async () => 'granted' as const,
      requestPermission: async () => 'granted' as const,
      getFileHandle: async (fileName: string, opts?: { create?: boolean }) => {
        if (!opts?.create) {
          if (!(fileName in files)) {
            throw new DOMException('File not found', 'NotFoundError');
          }
        }
        return {
          createWritable: async () => {
            const chunks: number[] = [];
            return {
              write: async (data: Uint8Array | Blob | ArrayBuffer) => {
                if (data instanceof Uint8Array) {
                  chunks.push(...Array.from(data));
                } else if (data instanceof ArrayBuffer) {
                  chunks.push(...Array.from(new Uint8Array(data)));
                } else {
                  const buf = await data.arrayBuffer();
                  chunks.push(...Array.from(new Uint8Array(buf)));
                }
              },
              close: async () => {
                files[fileName] = chunks;
              },
              abort: async () => {
                chunks.length = 0;
              },
            };
          },
        };
      },
    };

    (window as unknown as { showDirectoryPicker: () => Promise<typeof mockDirHandle> }).showDirectoryPicker =
      async () => mockDirHandle;
  });
}

test.describe('Desktop Save to Folder & Auto-Save', () => {
  test('gates Free users, connects folder on Pro, and writes decrypted bytes to disk', async ({
    page,
    isMobile,
  }) => {
    const guards = attachPageGuards(page);
    if (!isMobile) {
      await installMockDirectoryPicker(page);
    }

    const email = `folder-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@lyga.app`;
    await signInLocalDev(page, guards, email);
    const workspaceId = await openAppAndGetWorkspaceId(page);

    if (isMobile) {
      await expect(page.getByRole('button', { name: /Save to folder/i })).toHaveCount(0);
      guards.assertClean();
      return;
    }

    // 1. Free user clicking Save to folder opens ProUpgradeModal
    const pickBtn = page.getByRole('button', { name: /Save to folder/i });
    await expect(pickBtn).toBeVisible();
    await pickBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/Save incoming drops straight to a folder/i)).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    // 2. Upgrade to Pro and reload
    await upgradeWorkspaceToPro(workspaceId);
    await openAppAndGetWorkspaceId(page);

    // 3. Connect mock folder
    await page.getByRole('button', { name: /Save to folder/i }).click();
    await expect(page.getByText('Lyga Drops', { exact: true })).toBeVisible();
    const autoSaveToggle = page.getByRole('switch', { name: /Auto-save new files/i });
    await expect(autoSaveToggle).toBeVisible();
    await autoSaveToggle.click();
    await expect(autoSaveToggle).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: /Save HEIC photos as JPG/i })).toHaveCount(0);

    // 4. Upload a file and save it directly to the connected folder via item menu
    const fileInput = page.locator('input[type="file"]').first();
    const [urlRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/mvp/upload-url')),
      fileInput.setInputFiles({
        name: 'desktop-note.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('hello windows folder', 'utf8'),
      }),
    ]);
    expect(urlRes.status()).toBe(200);
    const fileBubble = page.getByText('desktop-note.txt');
    await expect(fileBubble).toBeVisible({ timeout: 15_000 });
    await fileBubble.hover();

    const moreBtn = page.getByRole('button', { name: 'Message actions' }).last();
    await moreBtn.click({ force: true });
    await page.getByRole('menuitem', { name: 'Save to Lyga Drops' }).click();

    await expect(page.getByText('Saved desktop-note.txt to Lyga Drops')).toBeVisible({
      timeout: 10_000,
    });

    const writtenText = await page.evaluate(() => {
      const files = (
        window as unknown as { __lygaMockFolderFiles?: Record<string, number[]> }
      ).__lygaMockFolderFiles;
      const bytes = files?.['desktop-note.txt'];
      if (!bytes) return null;
      return new TextDecoder().decode(new Uint8Array(bytes));
    });
    expect(writtenText).toBe('hello windows folder');

    guards.assertClean();
  });
});
