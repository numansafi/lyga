import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

describe('mvp client-auth', () => {
  it('redirects to /login?disconnected=1 and clears session cookies on 401 even when Supabase is unconfigured', async () => {
    const {
      handleWorkspaceUnauthorized,
      resetUnauthorizedRedirectForTest,
      workspaceFetch,
    } = await import('./client-auth.ts');

    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevSessionStorage = (globalThis as { sessionStorage?: unknown }).sessionStorage;
    const prevLocalStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const prevFetch = globalThis.fetch;
    const replaceCalls: string[] = [];
    const fetchCalls: Array<{ input: string; method: string }> = [];
    const sessionMap = new Map<string, string>([
      ['lyga_shared_device', '1'],
      ['lyga_e2ee_key:ws-1', 'secret-wmk'],
    ]);
    const localMap = new Map<string, string>([
      ['lyga_last_device_id', 'dev-1'],
      ['lyga_browser_id', 'browser-1'],
      ['lyga:pinned:ws-1', '["item-1"]'],
    ]);

    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      get length() {
        return sessionMap.size;
      },
      key: (i: number) => Array.from(sessionMap.keys())[i] ?? null,
      getItem: (k: string) => sessionMap.get(k) ?? null,
      setItem: (k: string, v: string) => sessionMap.set(k, v),
      removeItem: (k: string) => sessionMap.delete(k),
    };
    (globalThis as { localStorage?: unknown }).localStorage = {
      get length() {
        return localMap.size;
      },
      key: (i: number) => Array.from(localMap.keys())[i] ?? null,
      getItem: (k: string) => localMap.get(k) ?? null,
      setItem: (k: string, v: string) => localMap.set(k, v),
      removeItem: (k: string) => localMap.delete(k),
    };

    (globalThis as { window?: unknown }).window = {
      location: {
        replace: (url: string) => {
          replaceCalls.push(url);
        },
      },
    };
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';
      fetchCalls.push({ input: url, method });
      if (url === '/api/mvp/items') {
        return new Response(null, { status: 401 });
      }
      if (url === '/api/mvp/ok') {
        return new Response(null, { status: 200 });
      }
      return new Response(null, { status: 200 });
    }) as typeof fetch;

    try {
      resetUnauthorizedRedirectForTest();
      assert.equal(handleWorkspaceUnauthorized(200), false);
      await workspaceFetch('/api/mvp/ok');
      assert.equal(replaceCalls.length, 0);

      // Trigger 401 while Supabase browser client is null; duplicate 401s are debounced
      const [res1, res2] = await Promise.all([
        workspaceFetch('/api/mvp/items'),
        workspaceFetch('/api/mvp/items'),
      ]);
      assert.equal(res1.status, 401);
      assert.equal(res2.status, 401);

      // Flush microtask queue so Promise.allSettled(...).finally completes
      await new Promise((resolve) => setTimeout(resolve, 25));

      assert.deepEqual(replaceCalls, ['/login?disconnected=1']);
      assert.equal(
        fetchCalls.filter((c) => c.input === '/api/auth/session' && c.method === 'DELETE').length,
        1
      );
      assert.equal(sessionMap.has('lyga_e2ee_key:ws-1'), false);
      assert.equal(sessionMap.has('lyga_shared_device'), false);
      assert.equal(localMap.has('lyga_last_device_id'), false);
      assert.equal(localMap.has('lyga_browser_id'), false);
      assert.equal(localMap.has('lyga:pinned:ws-1'), false);
    } finally {
      resetUnauthorizedRedirectForTest();
      globalThis.fetch = prevFetch;
      if (prevSessionStorage === undefined) {
        delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
      } else {
        (globalThis as { sessionStorage?: unknown }).sessionStorage = prevSessionStorage;
      }
      if (prevLocalStorage === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        (globalThis as { localStorage?: unknown }).localStorage = prevLocalStorage;
      }
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
