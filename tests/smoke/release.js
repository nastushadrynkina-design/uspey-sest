import { readFile } from 'node:fs/promises';
import { sha256 } from '../../scripts/release-manifest.mjs';

export async function expectedRelease() {
  const expected = JSON.parse(await readFile('dist/release.json', 'utf8'));
  const sha = process.env.SMOKE_EXPECTED_SHA;
  if (!/^[a-f0-9]{40}$/.test(sha || '') || expected.sha !== sha) {
    throw new Error('Set SMOKE_EXPECTED_SHA to the full commit SHA matching dist/release.json');
  }
  if (!expected.files['index.html'] || !Object.keys(expected.files).every(path => /^[\w./-]+$/.test(path) && !path.includes('..'))) {
    throw new Error('Invalid release file list');
  }
  return expected;
}

async function get(baseURL, path) {
  const url = new URL(path, baseURL);
  url.searchParams.set('smoke', `${process.env.SMOKE_EXPECTED_SHA}-${Date.now()}`);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error', cache: 'no-store' });
    if (!response.ok) throw new Error();
    return Buffer.from(await response.arrayBuffer());
  } catch {
    throw new Error(`Release file unavailable: ${path}`);
  }
}

export async function verifyRelease(baseURL, expected) {
  if (process.env.SMOKE_LEGACY_RELEASE !== '1') {
    let remote;
    try { remote = JSON.parse((await get(baseURL, 'release.json')).toString()); }
    catch { throw new Error('Release marker unavailable or invalid'); }
    if (remote.sha !== expected.sha || JSON.stringify(remote.files) !== JSON.stringify(expected.files)) {
      throw new Error('Published release does not match expected commit/build');
    }
  }
  // Checking bytes also catches a fresh marker served beside stale HTML/assets.
  await Promise.all(Object.entries(expected.files).map(async ([path, digest]) => {
    if (sha256(await get(baseURL, path)) !== digest) throw new Error(`Published bytes do not match build: ${path}`);
  }));
}
