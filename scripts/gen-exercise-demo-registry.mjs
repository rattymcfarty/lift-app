#!/usr/bin/env node
/**
 * Regenerate the static demo registry in src/kb/exerciseDemo.ts from the MP4s
 * actually present in assets/exercises/demos/.
 *
 * Usage: node scripts/gen-exercise-demo-registry.mjs
 *
 * Two kinds of files live in that folder:
 *
 *  - BUNDLED clips named by permanent KB id: <kb-id>.mp4, <kb-id>__2.mp4.
 *    Metro cannot require a dynamic path, so these are registered statically
 *    and ship inside the app (offline fallback).
 *  - PUBLISHED clips named by the exercise display name, e.g.
 *    "Dumbbell Bench Press - Dumbbell-2.mp4". The video agent adds these and
 *    syncs the repo; the app discovers them at runtime from GitHub and matches
 *    them by name. They are deliberately NOT bundled (Metro excludes them via
 *    metro.config.js) and are not part of the contract test.
 *
 * Additionally writes one JPEG still per bundled exercise to
 * assets/exercises/demos/thumbs/<kb-id>.jpg (frame at t=1.5 s of demo 1,
 * scaled to 144×144, JPEG quality ~4, each file ~10 KB) and a generated
 * THUMBS registry (static require()s) in src/kb/exerciseDemo.ts, together
 * with `resolveExerciseThumb(id)` and `bundledThumbIds()`.
 *
 * Requires ffmpeg; fails with a clear message if it is missing — before
 * writing anything.
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const demosDir = join(root, 'assets', 'exercises', 'demos');
const thumbsDir = join(demosDir, 'thumbs');
const target = join(root, 'src', 'kb', 'exerciseDemo.ts');

const BUNDLED_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:__[2-9]\d*)?\.mp4$/;

// --- ffmpeg preflight: fail fast, before writing anything ---
const ffmpegVersion = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
if (ffmpegVersion.error?.code === 'ENOENT') {
  console.error(
    'ffmpeg is not installed — cannot generate exercise demo thumbnails.\n' +
      'Install ffmpeg (e.g. `apt install ffmpeg`) and re-run this script.',
  );
  process.exit(1);
}
if (ffmpegVersion.status !== 0) {
  console.error(
    'ffmpeg is not usable: ' +
      (ffmpegVersion.stderr?.trim() || ffmpegVersion.error?.message || 'unknown error'),
  );
  process.exit(1);
}

let allFiles = [];
try {
  allFiles = readdirSync(demosDir)
    .filter((f) => f.toLowerCase().endsWith('.mp4'))
    .sort();
} catch {
  allFiles = [];
}

const published = allFiles.filter((f) => !BUNDLED_RE.test(f));
const files = allFiles.filter((f) => BUNDLED_RE.test(f));
if (published.length) {
  console.log(`published for runtime (${published.length}): ${published.join(', ')}`);
}

const bad = files.filter((f) => /__1\.mp4$/.test(f));
if (bad.length) {
  console.error(`Later versions start at __2; __1 is the base file:\n  ${bad.join('\n  ')}`);
  process.exit(1);
}

const groups = new Map();
for (const f of files) {
  const m = /^([a-z0-9]+(?:-[a-z0-9]+)*?)(?:__(\d+))?\.mp4$/.exec(f);
  if (!m) {
    console.error(`Unexpected bundled file name: ${f}`);
    process.exit(1);
  }
  const version = m[2] ? Number(m[2]) : 1;
  const base = m[1];
  if (!groups.has(base)) groups.set(base, []);
  groups.get(base).push({ version, file: f });
}
for (const [base, versions] of groups) {
  versions.sort((a, b) => a.version - b.version);
  if (versions[0].version !== 1) {
    console.error(`"${base}" has no base file ${base}.mp4 (version 1)`);
    process.exit(1);
  }
  for (let i = 1; i < versions.length; i++) {
    if (versions[i].version !== versions[i - 1].version + 1) {
      console.error(
        `"${base}" versions skip a number: ${versions.map((v) => v.version).join(', ')}`,
      );
      process.exit(1);
    }
  }
}

const entries = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));

// --- generate one thumb per bundled exercise (demo 1, t=1.5 s, 144×144 JPEG q~4) ---
mkdirSync(thumbsDir, { recursive: true });
for (const [base, versions] of entries) {
  const demo1 = versions.find((v) => v.version === 1);
  if (!demo1) continue; // validated above: version 1 always exists
  const src = join(demosDir, demo1.file);
  const out = join(thumbsDir, `${base}.jpg`);
  const render = spawnSync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', src,
      '-ss', '1.5',
      '-frames:v', '1',
      '-vf', 'scale=144:144',
      '-q:v', '4',
      '-f', 'image2',
      out,
    ],
    { encoding: 'utf8' },
  );
  if (render.status !== 0) {
    console.error(
      `ffmpeg failed to thumbnail ${demo1.file}: ${render.stderr?.trim() || render.error?.message || 'unknown error'}`,
    );
    process.exit(1);
  }
}

const registryLines = entries.map(([base, versions]) => {
  const reqs = versions.map(
    ({ file }) => `    require('../../assets/exercises/demos/${file}')`,
  );
  return `  '${base}': [\n${reqs.join(',\n')},\n  ],`;
});
const fileLines = files.map((f) => `  '${f}',`);
const registryBlock = `// === BEGIN GENERATED REGISTRY ===
const REGISTRY: Record<string, number[]> = {
${registryLines.join('\n')}
};
const BUNDLED_FILES: readonly string[] = [
${fileLines.join('\n')}
];
// === END GENERATED REGISTRY ===`;

const thumbLines = entries.map(
  ([base]) => `  '${base}': require('../../assets/exercises/demos/thumbs/${base}.jpg'),`,
);
const thumbsBlock = `// === BEGIN GENERATED THUMBS ===
const THUMBS: Record<string, number> = {
${thumbLines.join('\n')}
};
// === END GENERATED THUMBS ===`;

const src = readFileSync(target, 'utf8');
if (!src.includes('// === BEGIN GENERATED REGISTRY ===') || !src.includes('// === END GENERATED REGISTRY ===')) {
  console.error('registry markers not found in src/kb/exerciseDemo.ts');
  process.exit(1);
}
if (!src.includes('// === BEGIN GENERATED THUMBS ===') || !src.includes('// === END GENERATED THUMBS ===')) {
  console.error('thumbs markers not found in src/kb/exerciseDemo.ts');
  process.exit(1);
}
let next = src.replace(
  /\/\/ === BEGIN GENERATED REGISTRY ===[\s\S]*?\/\/ === END GENERATED REGISTRY ===/,
  registryBlock,
);
next = next.replace(
  /\/\/ === BEGIN GENERATED THUMBS ===[\s\S]*?\/\/ === END GENERATED THUMBS ===/,
  thumbsBlock,
);
if (next === src) {
  console.log(
    `demo registry already up to date: ${entries.length} exercise(s), ${files.length} bundled, ${published.length} published, ${entries.length} thumbs`,
  );
  process.exit(0);
}
writeFileSync(target, next);
console.log(
  `demo registry regenerated: ${entries.length} exercise(s), ${files.length} bundled, ${published.length} published, ${entries.length} thumbs`,
);
