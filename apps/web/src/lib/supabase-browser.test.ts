import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { getSupabaseBrowser } from './supabase-browser.ts';

describe('getSupabaseBrowser', () => {
  const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const prevAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  afterEach(() => {
    if (prevUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
    }
    if (prevAnonKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnonKey;
    }
  });

  it('returns null when required public Supabase env vars are missing', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    assert.equal(getSupabaseBrowser(), null);

    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    assert.equal(getSupabaseBrowser(), null);
  });

  it('creates and caches a singleton Supabase client when configured', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';

    const client1 = getSupabaseBrowser();
    const client2 = getSupabaseBrowser();

    assert.notEqual(client1, null);
    assert.equal(client1, client2);
  });
});
