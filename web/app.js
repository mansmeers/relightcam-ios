// relightCam for the web: Android captures with the dome over Web MIDI, Windows (and any desktop)
// uploads photos. Both build a PTM/HSH RTI in the browser and view/export it in relight's web format.

import { parseLP, writeLP } from './lib/lp.js';
import { buildRTI, fitSize } from './lib/builder.js';
import { zipChunks } from './lib/zip.js';
import { DomeMIDI } from './lib/midi.js';
import { Camera } from './lib/camera.js';
import { RTIViewer, MODES } from './lib/viewer.js';

const $ = (id) => document.getElementById(id);
const DEFAULT_LP_NAME = 'UAntwerpen dome, 24 LEDs';

// Capture only on phones/tablets (Android); on a computer the photos are uploaded.
const isMobile = navigator.userAgentData?.mobile ?? /Android|iPhone|iPad/i.test(navigator.userAgent);
const canCapture = isMobile || new URLSearchParams(location.search).has('capture');

const state = {
  lights: null,       // { name, names, directions }
  photos: [],         // { name, blob, url, led|null }
  rti: null,          // { info, planes, normals, name }
};

// ---------- tabs ----------
function showTab(name) {
  for (const s of ['capture', 'photos', 'view']) $(s).hidden = s !== name;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  if (name === 'view') viewer?.draw();
}
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
if (canCapture) {
  $('tab-capture').hidden = false;
  $('photos-intro').textContent += ' Photos taken in Capture appear here with their LED number.';
}

// ---------- light positions ----------
async function loadDefaultLP() {
  const text = await (await fetch('assets/DomeDefault.lp')).text();
  setLights(parseLP(text, DEFAULT_LP_NAME), text);
}
function setLights(l, text) {
  state.lights = l;
  localStorage.setItem('dome.lp', JSON.stringify({ name: l.name, text }));
  $('lp-status').textContent = `Light positions: ${l.name} (${l.directions.length} lights)`;
  $('led-count').value = Math.min(l.directions.length, 128);
  refreshPhotos();
}
$('pick-lp').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const text = await f.text();
  try { setLights(parseLP(text, f.name), text); } catch (err) { $('lp-status').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  e.target.value = '';
});
$('lp-default').addEventListener('click', loadDefaultLP);

// ---------- photos ----------
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const base = (n) => n.split(/[\\/]/).pop().toLowerCase();

$('pick-photos').addEventListener('change', (e) => {
  const files = [...e.target.files].sort((a, b) => natural.compare(a.name, b.name));
  if (!files.length) return;
  clearPhotos();
  state.photos = files.map((f) => ({ name: f.name, blob: f, url: URL.createObjectURL(f), led: null }));
  e.target.value = '';
  refreshPhotos();
});

function clearPhotos() {
  state.photos.forEach((p) => URL.revokeObjectURL(p.url));
  state.photos = [];
}

/** Direction for every photo: captured photos by LED number, uploads by file name or name order. */
function assignLights() {
  const L = state.lights;
  const ph = state.photos;
  if (!L) return { dirs: ph.map(() => null), how: 'no light positions' };
  if (ph.length && ph.every((p) => p.led !== null)) {
    return { dirs: ph.map((p) => L.directions[p.led] ?? null), how: 'by LED number' };
  }
  const byName = new Map(L.names.map((n, i) => [base(n), i]));
  const named = ph.map((p) => byName.get(base(p.name)));
  if (ph.length && named.every((i) => i !== undefined)) {
    return { dirs: named.map((i) => L.directions[i]), how: 'by file name' };
  }
  if (ph.length === L.directions.length) {
    return { dirs: L.directions.slice(), how: 'in name order (file names not in the .lp)' };
  }
  return {
    dirs: named.map((i) => (i === undefined ? null : L.directions[i])),
    how: `mismatch: ${ph.length} photos, ${L.directions.length} lights, and the names don't match the .lp`,
  };
}

function refreshPhotos() {
  const { dirs, how } = assignLights();
  const ok = dirs.filter(Boolean).length;
  const n = state.photos.length;
  $('match').innerHTML = n
    ? `${n} photos · ${ok} with a light direction (${esc(how)})` + (ok < n ? ' <span class="err">— photos without a direction are left out</span>' : '')
    : 'No photos yet.';
  $('thumbs').replaceChildren(...state.photos.map((p, i) => {
    const fig = document.createElement('figure');
    if (!dirs[i]) fig.className = 'nolight';
    fig.innerHTML = `<img loading="lazy" alt=""><figcaption></figcaption>`;
    fig.querySelector('img').src = p.url;
    fig.querySelector('figcaption').textContent = p.led !== null ? `LED ${p.led + 1}` : p.name;
    return fig;
  }));
  $('build').disabled = ok < 8;
  $('export-photos').disabled = !n;
}

// ---------- build ----------
async function decodeScaled(blob, W, H) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  if ((bmp.width > bmp.height) !== (W > H) && bmp.width !== bmp.height && W !== H) {
    bmp.close();
    throw new Error('A photo has a different orientation than the first one.');
  }
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, W, H);
  bmp.close();
  return g.getImageData(0, 0, W, H);
}

$('build').addEventListener('click', async () => {
  const { dirs } = assignLights();
  const use = state.photos.map((p, i) => ({ p, d: dirs[i] })).filter((x) => x.d);
  const basis = $('basis').value;
  const btn = $('build');
  const bar = $('build-progress');
  btn.disabled = true;
  bar.hidden = false;
  $('build-status').textContent = 'Reading the first photo…';
  const t0 = performance.now();
  try {
    const first = await createImageBitmap(use[0].p.blob, { imageOrientation: 'from-image' });
    const [W, H] = fitSize(first.width, first.height, +$('max-side').value);
    const fullW = first.width;
    first.close();
    const mm = parseFloat($('pixel-mm').value);
    const res = await buildRTI({
      count: use.length, lights: use.map((x) => x.d), basis, width: W, height: H,
      pixelSizeInMM: mm > 0 ? (mm * fullW) / W : undefined,
      loadFrame: (i) => decodeScaled(use[i].p.blob, W, H),
      progress: (f, msg) => { bar.value = f; $('build-status').textContent = msg; },
    });
    state.rti = { ...res, name: projectName() };
    await openViewer();
    $('build-status').textContent = `${basis.toUpperCase()} ${W}×${H} from ${use.length} photos in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
    $('tab-view').disabled = false;
    showTab('view');
  } catch (err) {
    console.error(err);
    $('build-status').innerHTML = `<span class="err">${esc(err.message)}</span>`;
  } finally {
    btn.disabled = false;
    bar.hidden = true;
  }
});

function projectName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `relightCam ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

// ---------- viewer ----------
let viewer = null;
async function openViewer() {
  if (!viewer) {
    viewer = new RTIViewer($('viewer'));
    $('mode').replaceChildren(...MODES.map((m, i) => new Option(m, i)));
  }
  const { info, planes, normals } = state.rti;
  const img = (d) => new ImageData(d, info.width, info.height);
  viewer.load(info, planes.map(img), normals ? img(normals) : null);
  viewer.setLight(0.4, 0.4);
}
$('mode').addEventListener('change', (e) => { viewer.mode = +e.target.value; viewer.draw(); });
$('gain').addEventListener('input', (e) => { viewer.gain = +e.target.value; viewer.draw(); });

// ---------- export ----------
function canvasBlob(data, w, h, type, quality) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return c.convertToBlob({ type, quality });
}
const bytes = async (b) => new Uint8Array(await b.arrayBuffer());

function download(entries, name) {
  const blob = new Blob(zipChunks(entries), { type: 'application/zip' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}.zip`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 10000);
}

$('export-rti').addEventListener('click', async () => {
  const { info, planes, normals, name } = state.rti;
  const btn = $('export-rti');
  btn.disabled = true;
  try {
    const dir = `${name} RTI/`;
    const entries = [{ name: dir + 'info.json', data: JSON.stringify(info, null, 2) }];
    for (let j = 0; j < planes.length; j++) {
      // quality 1.0 so the three unrelated coefficients per image are blurred as little as possible
      entries.push({ name: `${dir}plane_${j}.jpg`, data: await bytes(await canvasBlob(planes[j], info.width, info.height, 'image/jpeg', 1)) });
    }
    if (normals) entries.push({ name: dir + 'normals.png', data: await bytes(await canvasBlob(normals, info.width, info.height, 'image/png')) });
    for (const f of ['index.html', 'openlime.min.js', 'skin.css', 'skin.svg']) {
      const r = await fetch(`openlime/${f}`);
      if (r.ok) entries.push({ name: dir + f, data: new Uint8Array(await r.arrayBuffer()) });
    }
    entries.push({ name: dir + 'README.txt', data: readme(info) });
    download(entries, `${name} RTI`);
  } finally {
    btn.disabled = false;
  }
});

function readme(info) {
  return `relightCam (web) export

info.json + plane_*.jpg   relight web format (type "${info.type}", colorspace "rgb"), ${info.width}x${info.height}.
normals.png               photometric-stereo normal map (x right, y up, z towards the camera).
index.html                OpenLIME viewer (from cnr-isti-vclab/relight/demo).

Browsers block local files, so serve the folder instead of double-clicking index.html:
    cd "<this folder>" && python -m http.server 8000
then open http://localhost:8000. The zip can also be imported in relightCam on iPhone (Import an RTI).
`;
}

$('export-photos').addEventListener('click', async () => {
  const { dirs } = assignLights();
  const name = projectName();
  const entries = [];
  const names = [], ds = [];
  for (let i = 0; i < state.photos.length; i++) {
    const p = state.photos[i];
    const fn = p.led !== null ? `led_${String(p.led + 1).padStart(3, '0')}.jpg` : p.name;
    entries.push({ name: `${name}/${fn}`, data: await bytes(p.blob) });
    if (dirs[i]) { names.push(fn); ds.push(dirs[i]); }
  }
  if (ds.length) entries.push({ name: `${name}/${name}.lp`, data: writeLP(names, ds) });
  download(entries, name);
});

// ---------- capture (Android) ----------
const midi = new DomeMIDI();
const cam = canCapture ? new Camera($('video')) : null;
let runAbort = null;
let previewOn = true;

function midiUI() {
  const sel = $('midi-output');
  const cur = midi.selectedId ?? '';
  sel.replaceChildren(new Option('All MIDI outputs', ''), ...midi.outputs.map((o) => new Option(o.name, o.id)));
  sel.value = midi.outputs.some((o) => o.id === cur) ? cur : '';
  $('midi-status').textContent = midi.summary;
  updateRunButton();
}
midi.addEventListener('change', () => { midiUI(); if (previewOn && !runAbort) showPreviewLED(); });

function updateRunButton() {
  $('run').disabled = !(cam?.track && midi.targets.length) && !runAbort;
}

if (canCapture) {
  $('cam-start').addEventListener('click', async () => {
    try {
      await cam.start($('cam-device').value || undefined);
      const devs = await Camera.listDevices();
      const sel = $('cam-device');
      const cur = cam.settings.deviceId;
      sel.replaceChildren(...devs.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId)));
      sel.value = cur;
      $('cam-lock').disabled = false;
      const s = cam.settings;
      $('lock-report').textContent = `${s.width}×${s.height}. Frame the textile, then lock.`;
    } catch (err) {
      $('lock-report').innerHTML = `<span class="err">Camera: ${esc(err.message)}</span>`;
    }
    updateRunButton();
  });
  $('cam-device').addEventListener('change', () => $('cam-start').click());
  $('cam-lock').addEventListener('click', async () => {
    if (cam.locked) {
      await cam.unlock();
      $('cam-lock').textContent = 'Lock focus, exposure, white balance';
      $('lock-report').textContent = 'Unlocked.';
      return;
    }
    const r = await cam.lock();
    $('cam-lock').textContent = 'Unlock';
    const word = { locked: '✓ locked', unsupported: '✗ not supported here', failed: '✗ failed' };
    const bad = Object.values(r).some((v) => v !== 'locked');
    $('lock-report').innerHTML = `Focus ${word[r.focus]} · exposure ${word[r.exposure]} · white balance ${word[r.whiteBalance]}`
      + (bad ? '<br><span class="warn">Not everything is locked: brightness or colour may drift between photos, which spoils the RTI fit. Try another browser or device.</span>' : '');
  });
  $('midi-connect').addEventListener('click', async () => {
    try { await midi.connect(); } catch (err) { $('midi-status').innerHTML = `<span class="err">${esc(err.message)}</span>`; }
  });
  $('midi-output').addEventListener('change', (e) => midi.select(e.target.value));
  $('preview-toggle').addEventListener('click', () => {
    previewOn = !previewOn;
    $('preview-toggle').textContent = previewOn ? 'Framing LED on' : 'Framing LED off';
    showPreviewLED();
  });
  $('preview-led').addEventListener('change', showPreviewLED);
  $('velocity').addEventListener('change', showPreviewLED);
  $('run').addEventListener('click', runCapture);
}

function showPreviewLED() {
  if (!midi.access) return;
  const n = Math.min(+$('preview-led').value - 1, +$('led-count').value - 1);
  if (previewOn) midi.ledOn(Math.max(0, n), +$('velocity').value); else midi.allOff(+$('led-count').value);
}

async function runCapture() {
  if (runAbort) { runAbort.abort(); return; }
  const count = +$('led-count').value;
  if (!cam.locked) $('lock-report').innerHTML = '<span class="warn">Camera not locked: the photos may vary in brightness.</span>';
  runAbort = new AbortController();
  const btn = $('run');
  btn.textContent = '■ Stop';
  btn.classList.add('running');
  const shots = [];
  const pending = [];
  const reason = await midi.runSequence({
    count, velocity: +$('velocity').value, settleMS: +$('settle').value, signal: runAbort.signal,
    waitLit: () => cam.waitFreshFrame(),
    shoot: async (n) => {
      const p = cam.grabJPEG(0.95).then((blob) => shots.push({ name: `led_${String(n + 1).padStart(3, '0')}.jpg`, blob, url: URL.createObjectURL(blob), led: n }));
      pending.push(p);
      if (pending.length > 2) await pending[pending.length - 3]; // at most two encodes in flight
    },
    progress: (n) => { $('run-status').textContent = `LED ${n + 1} of ${count}`; },
  });
  await Promise.all(pending);
  runAbort = null;
  btn.textContent = '● Capture';
  btn.classList.remove('running');
  $('run-status').textContent = '';
  if (previewOn) showPreviewLED();
  if (reason === 'finished') {
    clearPhotos();
    state.photos = shots.sort((a, b) => a.led - b.led);
    refreshPhotos();
    showTab('photos');
  } else {
    shots.forEach((s) => URL.revokeObjectURL(s.url));
    $('lock-report').innerHTML = reason === 'noFrames'
      ? '<span class="err">The camera stopped delivering frames.</span>' : 'Capture stopped.';
  }
}

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- start ----------
(async () => {
  const saved = JSON.parse(localStorage.getItem('dome.lp') || 'null');
  try {
    if (saved) setLights(parseLP(saved.text, saved.name), saved.text); else await loadDefaultLP();
  } catch { await loadDefaultLP(); }
  refreshPhotos();
  showTab(canCapture ? 'capture' : 'photos');
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
})();
