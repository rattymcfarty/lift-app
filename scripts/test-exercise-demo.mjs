/**
 * Exercise demo clips — the contract, the registry and the guide wiring.
 *
 * The clips are bundled assets, so nothing checks them at runtime until a user
 * opens a guide. This test catches the silent failures early:
 *
 *   1. the generated registry matches the MP4s on disk and every id is a real
 *      KB exercise id (a typo would leave a clip unreachable);
 *   2. every clip is the authored 720² / 24 fps / 3 s / H.264 / yuv420p /
 *      silent / ≤ 500 KB file (the size cap keeps the app bundle sane);
 *   3. the guide mounts the component and the component keeps the platform
 *      behaviour (muted autoplay, no controls, cover crop, rounded tile,
 *      pause on blur/background, Reduce Motion fallback).
 *
 * Usage: node scripts/test-exercise-demo.mjs   (npm run test:exercise-demo)
 */
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const demosDir = join(root, 'assets', 'exercises', 'demos');
const out = join(mkdtempSync(join(tmpdir(), 'exercise-demo-')), 'exerciseDemo.mjs');

await build({
  entryPoints: [join(root, 'src/kb/exerciseDemo.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
  loader: { '.mp4': 'dataurl', '.jpg': 'dataurl' },
});
const demo = await import(pathToFileURL(out).href);

let n = 0;
const ok = (c, m) => {
  assert.ok(c, m);
  n++;
};
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  n++;
};

/* ---- 1. the registry ---- */
eq(demo.DEMO_SPEC, { size: 720, fps: 24, seconds: 3, maxBytes: 500_000 }, 'the clip contract is the authored one');

const BUNDLED_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:__[2-9]\d*)?\.mp4$/;
const allFiles = readdirSync(demosDir)
  .filter((f) => f.toLowerCase().endsWith('.mp4'))
  .sort();
const files = allFiles.filter((f) => BUNDLED_RE.test(f));
const published = allFiles.filter((f) => !BUNDLED_RE.test(f));
const baseId = (f) => f.replace(/\.mp4$/, '').replace(/__\d+$/, '');
const ids = [...new Set(files.map(baseId))].sort();
eq(demo.bundledDemoIds(), ids, 'the generated registry matches the bundled MP4s on disk');
eq(demo.bundledDemoFileNames(), files, 'the bundled file list matches the KB-id files');
ok(files.includes('dumbbell-bench-press__2.mp4'), 'the second dumbbell version is bundled');
ok(!files.some((f) => f.includes(' - ')), 'bundled clip files are named by KB id, not display name');
for (const f of published) {
  ok(!files.includes(f), `"${f}" is published, not bundled`);
}
console.log(`test:exercise-demo — ${files.length} bundled, ${published.length} published (runtime)`);
ok(ids.includes('bench-press-powerlifting'), 'the bench press clip is bundled');
ok(ids.includes('dumbbell-bench-press'), 'the dumbbell bench press clip is bundled');
ok(demo.resolveExerciseDemo('bench-press-powerlifting'), 'the bench press resolves to an asset');
ok(demo.resolveExerciseDemo('dumbbell-bench-press'), 'the dumbbell bench press resolves to an asset');
ok(demo.resolveExerciseDemo('barbell-squat'), 'the barbell squat resolves to an asset');
eq(demo.exerciseDemoCount('dumbbell-bench-press'), 2, 'the dumbbell bench press has two versions');
eq(demo.resolveExerciseDemos('dumbbell-bench-press').length, 2, 'both dumbbell versions resolve');
eq(demo.resolveExerciseDemos('bench-press-powerlifting').length, 1, 'the bench press has one version');
eq(demo.resolveExerciseDemos('exercise-without-a-clip').length, 0, 'an exercise without a clip has no versions');
eq(demo.resolveExerciseDemo('exercise-without-a-clip'), null, 'an exercise without a clip resolves to null');
eq(demo.resolveExerciseDemo(null), null, 'a missing id resolves to null');
ok(!demo.hasExerciseDemo('exercise-without-a-clip'), 'hasExerciseDemo is false for a missing clip');
ok(demo.hasExerciseDemo('bench-press-powerlifting'), 'hasExerciseDemo is true for the bench press');
ok(demo.hasExerciseDemo('dumbbell-bench-press'), 'hasExerciseDemo is true for the dumbbell bench press');

/* ---- 1b. the thumbs (generated stills) ---- */
const thumbDir = join(demosDir, 'thumbs');
function jpegDimensions(buf) {
  let i = 2;
  while (i < buf.length - 8) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    const marker = buf[i + 1];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
    }
    if (marker === 0xd8 || marker === 0xd9) { i += 2; continue; }
    if (marker >= 0xd0 && marker <= 0xd7) { i += 2; continue; }
    i += 2 + (buf.readUInt16BE(i + 2) || 1);
  }
  return null;
}
for (const id of demo.bundledDemoIds()) {
  const thumb = join(thumbDir, `${id}.jpg`);
  ok(existsSync(thumb), `${id} has a generated thumb`);
  const buf = readFileSync(thumb);
  ok(buf.length > 0 && buf.length < 20_000, `${id} thumb is ${buf.length} bytes, under 20 KB`);
  ok(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff, `${id} thumb is a JPEG`);
  const dims = jpegDimensions(buf);
  ok(dims, `${id} thumb has a parseable SOF marker`);
  if (dims) {
    eq(dims.width, 144, `${id} thumb is 144 px wide`);
    eq(dims.height, 144, `${id} thumb is 144 px tall`);
  }
}
eq(demo.bundledThumbIds(), demo.bundledDemoIds(), 'THUMBS keys == REGISTRY keys');

const bundle = JSON.parse(readFileSync(join(root, 'assets/kb/snapshot/bundle.json'), 'utf8'));
const kbIds = new Set(bundle.exercises.map((e) => e.id));
for (const id of ids) {
  ok(kbIds.has(id), `"${id}" is a real KB exercise id`);
}

/* ---- 2. the clip contract ---- */
for (const f of files) {
  const file = join(demosDir, f);
  const bytes = statSync(file).size;
  ok(bytes > 0, `${f} is not empty`);
  ok(bytes <= demo.DEMO_SPEC.maxBytes, `${f} is ${bytes} bytes, under the ${demo.DEMO_SPEC.maxBytes} cap`);

  const probe = spawnSync(
    'ffprobe',
    [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt,r_frame_rate,nb_frames:format=duration',
      '-of', 'json',
      file,
    ],
    { encoding: 'utf8' },
  );
  if (probe.error?.code === 'ENOENT') {
    console.log('ffprobe not installed — video spec checks skipped');
    continue;
  }
  ok(probe.status === 0, `${f} probes cleanly`);
  const info = JSON.parse(probe.stdout);
  const video = (info.streams ?? []).find((s) => s.codec_type === 'video');
  const audio = (info.streams ?? []).filter((s) => s.codec_type === 'audio');
  ok(video, `${f} has a video stream`);
  eq(audio, [], `${f} is silent (no audio stream)`);
  eq(video.codec_name, 'h264', `${f} is H.264`);
  eq(video.width, demo.DEMO_SPEC.size, `${f} is ${demo.DEMO_SPEC.size} px wide`);
  eq(video.height, demo.DEMO_SPEC.size, `${f} is ${demo.DEMO_SPEC.size} px tall`);
  eq(video.pix_fmt, 'yuv420p', `${f} is yuv420p`);
  eq(video.r_frame_rate, `${demo.DEMO_SPEC.fps}/1`, `${f} is ${demo.DEMO_SPEC.fps} fps`);
  eq(Number(video.nb_frames), demo.DEMO_SPEC.fps * demo.DEMO_SPEC.seconds, `${f} has ${demo.DEMO_SPEC.fps * demo.DEMO_SPEC.seconds} frames`);
  ok(
    Math.abs(Number(info.format?.duration) - demo.DEMO_SPEC.seconds) < 0.01,
    `${f} runs ${demo.DEMO_SPEC.seconds} s`,
  );
}

/* ---- 3. the guide + component wiring ---- */
const guide = readFileSync(join(root, 'app', 'exercises', '[id].tsx'), 'utf8');
ok(/<ExerciseDemo/.test(guide), 'the exercise guide mounts ExerciseDemo');
ok(/exerciseId=\{exercise\.kbId \?\? exercise\.id\}/.test(guide), 'the guide passes the permanent KB id');

const component = readFileSync(join(root, 'src', 'components', 'exercise', 'ExerciseDemo.tsx'), 'utf8');
ok(/p\.loop = true/.test(component), 'the loop repeats');
ok(/p\.muted = true/.test(component), 'the loop is muted (iOS autoplay requires it)');
ok(/nativeControls=\{false\}/.test(component), 'the loop shows no native controls');
ok(/contentFit="cover"/.test(component), 'the clip cover-crops the square tile');
ok(/surfaceType="textureView"/.test(component), 'Android clips the video to the rounded tile');
ok(/fullscreenOptions=\{\{ enable: false \}\}/.test(component), 'the inline tile cannot open native fullscreen');
ok(/useFocusEffect/.test(component), 'the loop pauses when the screen loses focus');
ok(/AppState\.addEventListener/.test(component), 'the loop pauses when the app backgrounds');
ok(/reduceMotionChanged/.test(component), 'Reduce Motion is observed');
ok(/exercise-demo-placeholder/.test(component), 'a placeholder exists for exercises without a clip');
ok(/Movement demo coming soon/.test(component), 'the placeholder says a demo is coming');
ok(/width: '100%'/.test(component) && /aspectRatio: 1/.test(component), 'the tile fills the guide width and stays square');
ok(/maxWidth: maxSize/.test(component), 'the tile is capped so a tablet does not get a wall of video');
ok(/exercise-demo-expand/.test(component), 'the tile is tappable to expand');
ok(/resolveExerciseDemos/.test(component), 'the component uses every demo version');
ok(/exercise-demo-version/.test(component), 'the tile has a version switcher');
ok(/exercise-demo-fullscreen-version/.test(component), 'the viewer has its own version switcher');
ok(/<Modal/.test(component) && /onRequestClose=\{onClose\}/.test(component), 'the full-screen viewer is a dismissible modal');
ok(/exercise-demo-fullscreen/.test(component), 'the full-screen viewer has its own test id');
ok(/exercise-demo-close/.test(component), 'the full-screen viewer has a close control');
ok(/name="expand"/.test(component), 'the tile shows the expand affordance');

ok(/usePublishedDemoUrls/.test(component), 'the guide resolves published GitHub demos by name');
ok(/DemoSource/.test(component), 'published URLs and bundled assets share one source type');
ok(/published\.length > 0 \? published : bundled/.test(component), 'published demos replace bundled, which remain the offline fallback');
ok(/useVideoCatalog/.test(readFileSync(join(root, 'src', 'kb', 'VideoCatalogProvider.tsx'), 'utf8')), 'the video catalogue provider exists');
ok(/VideoCatalogProvider/.test(readFileSync(join(root, 'app', '_layout.tsx'), 'utf8')), 'the app mounts the video catalogue provider');

const flow = readFileSync(join(root, '.maestro', 'exercise-demo.yaml'), 'utf8');
ok(/id: "exercise-demo"/.test(flow), 'the Maestro flow checks the clip tile');
ok(/id: "exercise-demo-placeholder"/.test(flow), 'the Maestro flow checks the placeholder');
ok(/id: "exercise-demo-expand"/.test(flow), 'the Maestro flow opens the full-screen viewer');
ok(/id: "exercise-demo-fullscreen"/.test(flow), 'the Maestro flow checks the full-screen viewer');
ok(/id: "exercise-demo-close"/.test(flow), 'the Maestro flow closes the full-screen viewer');

const dumbbellFlow = readFileSync(join(root, '.maestro', 'exercise-demo-dumbbell.yaml'), 'utf8');
ok(/dumbbell-bench-press/.test(dumbbellFlow), 'the dumbbell flow opens the dumbbell guide');
ok(/id: "exercise-demo"/.test(dumbbellFlow), 'the dumbbell flow checks the clip tile');
ok(/id: "exercise-demo-version-2"/.test(dumbbellFlow), 'the dumbbell flow switches to demo 2');
ok(/2 of 2/.test(dumbbellFlow), 'the dumbbell flow checks the second version caption');
ok(/id: "exercise-demo-fullscreen-version-1"/.test(dumbbellFlow), 'the viewer switches back to demo 1');
ok(/id: "exercise-demo-fullscreen"/.test(dumbbellFlow), 'the dumbbell flow checks the full-screen viewer');
ok(/id: "exercise-demo-close"/.test(dumbbellFlow), 'the dumbbell flow closes the full-screen viewer');

console.log(`test:exercise-demo — ${n} assertions passed`);
