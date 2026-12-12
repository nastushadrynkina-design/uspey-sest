import test from 'node:test';
import assert from 'node:assert/strict';
import { sha256 } from '../scripts/release-manifest.mjs';
import { verifyRelease } from './smoke/release.js';

test('release gate rejects stale SHA, stale assets, failed HTTP and redirects', async t => {
  const expected = { sha: 'a'.repeat(40), files: { 'index.html': sha256('current HTML') } };
  const originalFetch = globalThis.fetch;
  const legacy = process.env.SMOKE_LEGACY_RELEASE;
  delete process.env.SMOKE_LEGACY_RELEASE;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (legacy === undefined) delete process.env.SMOKE_LEGACY_RELEASE;
    else process.env.SMOKE_LEGACY_RELEASE = legacy;
  });
  function serve({ marker = expected, html = 'current HTML', ok = true, redirect = false } = {}) {
    globalThis.fetch = async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.ok(options.signal);
      assert.ok(url.searchParams.has('smoke'));
      if (redirect) throw new Error('redirect rejected');
      const body = url.pathname.endsWith('/release.json') ? JSON.stringify(marker) : html;
      return { ok, arrayBuffer: async () => Buffer.from(body) };
    };
  }
  serve();
  await verifyRelease('https://example.test/uspey-sest/', expected);
  serve({ marker: { ...expected, sha: 'b'.repeat(40) } });
  await assert.rejects(verifyRelease('https://example.test/uspey-sest/', expected), /does not match expected commit/);
  serve({ html: 'old HTML' });
  await assert.rejects(verifyRelease('https://example.test/uspey-sest/', expected), /bytes do not match/);
  serve({ ok: false });
  await assert.rejects(verifyRelease('https://example.test/uspey-sest/', expected), /marker unavailable/);
  serve({ redirect: true });
  await assert.rejects(verifyRelease('https://example.test/uspey-sest/', expected), /marker unavailable/);
});
