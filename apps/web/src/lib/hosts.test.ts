import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getAppEntryHref,
  getSiteOrigin,
  getWorkspacePath,
  isAppSubdomainHost,
  isMarketingSiteHost,
  resolveHostProxyAction,
} from './hosts.ts';

describe('hosts routing helpers', () => {
  it('classifies production marketing, app subdomain, and single-origin hosts', () => {
    assert.equal(isMarketingSiteHost('uselyga.com'), true);
    assert.equal(isMarketingSiteHost('www.uselyga.com'), true);
    assert.equal(isMarketingSiteHost('app.uselyga.com'), false);
    assert.equal(isMarketingSiteHost('dev.uselyga.com'), false);
    assert.equal(isMarketingSiteHost('localhost:3000'), false);

    assert.equal(isAppSubdomainHost('app.uselyga.com'), true);
    assert.equal(isAppSubdomainHost('app.localhost:3000'), true);
    assert.equal(isAppSubdomainHost('uselyga.com'), false);
    assert.equal(isAppSubdomainHost('dev.uselyga.com'), false);
    assert.equal(isAppSubdomainHost('localhost:3000'), false);
  });

  it('returns / on app subdomain and /app on single-origin hosts', () => {
    assert.equal(getWorkspacePath('app.uselyga.com'), '/');
    assert.equal(getWorkspacePath('app.localhost:3000'), '/');
    assert.equal(getWorkspacePath('dev.uselyga.com'), '/app');
    assert.equal(getWorkspacePath('localhost:3000'), '/app');
  });

  it('resolves public share origin to uselyga.com from app.uselyga.com and preserves dev/local origins', () => {
    assert.equal(getSiteOrigin('https://app.uselyga.com'), 'https://uselyga.com');
    assert.equal(getSiteOrigin('http://app.localhost:3000'), 'http://localhost:3000');
    assert.equal(getSiteOrigin('https://dev.uselyga.com'), 'https://dev.uselyga.com');
    assert.equal(getSiteOrigin('http://localhost:3000'), 'http://localhost:3000');
  });

  it('resolves landing CTA hrefs across marketing and single-origin hosts', () => {
    assert.equal(getAppEntryHref('/login?plan=pro', 'uselyga.com'), 'https://app.uselyga.com/login?plan=pro');
    assert.equal(getAppEntryHref('/login?plan=pro', 'www.uselyga.com'), 'https://app.uselyga.com/login?plan=pro');
    assert.equal(getAppEntryHref('/login?plan=pro', 'dev.uselyga.com'), '/login?plan=pro');
    assert.equal(getAppEntryHref('/login?plan=pro', 'localhost:3000'), '/login?plan=pro');
  });

  it('rewrites / to /app and redirects /app and /drop on app.uselyga.com', () => {
    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/',
        search: '?billing=success',
        host: 'app.uselyga.com',
        protocol: 'https:',
      }),
      { type: 'rewrite', pathname: '/app' }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/app',
        search: '?billing=success',
        host: 'app.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://app.uselyga.com/?billing=success',
        status: 308,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/drop/tok123',
        search: '',
        host: 'app.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://uselyga.com/drop/tok123',
        status: 307,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/login',
        search: '',
        host: 'app.uselyga.com',
        protocol: 'https:',
      }),
      { type: 'next' }
    );
  });

  it('redirects /app and auth routes from uselyga.com to app.uselyga.com', () => {
    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/app',
        search: '',
        host: 'uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://app.uselyga.com/',
        status: 307,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/login',
        search: '?plan=pro',
        host: 'www.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://app.uselyga.com/login?plan=pro',
        status: 307,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/drop/tok123',
        search: '',
        host: 'uselyga.com',
        protocol: 'https:',
      }),
      { type: 'next' }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/guides',
        search: '?ref=test',
        host: 'www.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://uselyga.com/guides?ref=test',
        status: 308,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/pricing.md',
        search: '',
        host: 'www.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://uselyga.com/pricing.md',
        status: 308,
      }
    );

    assert.deepEqual(
      resolveHostProxyAction({
        pathname: '/llms.txt',
        search: '',
        host: 'www.uselyga.com',
        protocol: 'https:',
      }),
      {
        type: 'redirect',
        destination: 'https://uselyga.com/llms.txt',
        status: 308,
      }
    );
  });

  it('leaves dev.uselyga.com and localhost untouched', () => {
    for (const host of ['dev.uselyga.com', 'localhost:3000', '127.0.0.1:3000']) {
      assert.deepEqual(
        resolveHostProxyAction({ pathname: '/', search: '', host, protocol: 'http:' }),
        { type: 'next' }
      );
      assert.deepEqual(
        resolveHostProxyAction({ pathname: '/app', search: '', host, protocol: 'http:' }),
        { type: 'next' }
      );
    }
  });
});
