import { expect, test } from '@playwright/test';

test.describe('Host Routing & Dynamic Manifest', () => {
  test('proxy routes app.uselyga.com and uselyga.com cleanly without affecting localhost', async ({
    request,
  }) => {
    // 1. app.uselyga.com/ rewrites internally to /app (unauthenticated redirects to /login)
    const appRootRes = await request.get('/', {
      headers: {
        'x-forwarded-host': 'app.uselyga.com',
        'x-forwarded-proto': 'https',
      },
      maxRedirects: 0,
    });
    expect(appRootRes.status()).toBe(307);
    expect(appRootRes.headers()['location']).toMatch(/\/login$/);

    // 2. app.uselyga.com/app redirects cleanly to /
    const appSlashAppRes = await request.get('/app?billing=success', {
      headers: {
        'x-forwarded-host': 'app.uselyga.com',
        'x-forwarded-proto': 'https',
      },
      maxRedirects: 0,
    });
    expect(appSlashAppRes.status()).toBe(308);
    expect(appSlashAppRes.headers()['location']).toBe('https://app.uselyga.com/?billing=success');

    // 3. app.uselyga.com/drop/tok123 redirects to uselyga.com/drop/tok123
    const appDropRes = await request.get('/drop/tok123', {
      headers: {
        'x-forwarded-host': 'app.uselyga.com',
        'x-forwarded-proto': 'https',
      },
      maxRedirects: 0,
    });
    expect(appDropRes.status()).toBe(307);
    expect(appDropRes.headers()['location']).toBe('https://uselyga.com/drop/tok123');

    // 4. uselyga.com/app redirects to https://app.uselyga.com/
    const siteAppRes = await request.get('/app', {
      headers: {
        'x-forwarded-host': 'uselyga.com',
        'x-forwarded-proto': 'https',
      },
      maxRedirects: 0,
    });
    expect(siteAppRes.status()).toBe(307);
    expect(siteAppRes.headers()['location']).toBe('https://app.uselyga.com/');

    // 5. uselyga.com/login?plan=pro redirects to https://app.uselyga.com/login?plan=pro
    const siteLoginRes = await request.get('/login?plan=pro', {
      headers: {
        'x-forwarded-host': 'uselyga.com',
        'x-forwarded-proto': 'https',
      },
      maxRedirects: 0,
    });
    expect(siteLoginRes.status()).toBe(307);
    expect(siteLoginRes.headers()['location']).toBe('https://app.uselyga.com/login?plan=pro');

    // 6. Dynamic site.webmanifest adapts start_url by host
    const appManifestRes = await request.get('/site.webmanifest', {
      headers: { 'x-forwarded-host': 'app.uselyga.com' },
    });
    expect(appManifestRes.status()).toBe(200);
    expect((await appManifestRes.json()).start_url).toBe('/');

    const localManifestRes = await request.get('/site.webmanifest');
    expect(localManifestRes.status()).toBe(200);
    expect((await localManifestRes.json()).start_url).toBe('/app');
  });
});
