import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Only public build files and the commit identity; no environment dump or timestamps.
export async function buildManifest(directory = 'dist') {
  const sha = process.env.GITHUB_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid release SHA');
  const files = {};
  for (const entry of (await readdir(directory, { recursive: true, withFileTypes: true }))) {
    if (!entry.isFile() || entry.name === 'release.json') continue;
    const path = `${entry.parentPath}/${entry.name}`;
    files[path.slice(directory.length + 1)] = sha256(await readFile(path));
  }
  if (!files['index.html']) throw new Error('Build dist before creating release manifest');
  return { sha, files: Object.fromEntries(Object.entries(files).sort()) };
}

if (process.argv[1]?.endsWith('/release-manifest.mjs')) {
  const manifest = await buildManifest();
  await writeFile('dist/release.json', `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Release manifest: ${manifest.sha}, ${Object.keys(manifest.files).length} files`);
}
