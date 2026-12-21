// node --test web/test  — checks the ported core against the iOS behaviour.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLP, writeLP } from '../lib/lp.js';
import { weights } from '../lib/basis.js';
import { buildRTI, renderRTI } from '../lib/builder.js';
import { zipChunks, crc32 } from '../lib/zip.js';

const here = dirname(fileURLToPath(import.meta.url));

test('built-in dome .lp parses to 24 unit vectors', () => {
  const l = parseLP(readFileSync(join(here, '../assets/DomeDefault.lp'), 'utf8'));
  assert.equal(l.directions.length, 24);
  assert.equal(l.names[0], 'foto_01.jpg');
  for (const d of l.directions) assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-9);
});

test('.lp parser: comments, CRLF, no count line, errors', () => {
  const l = parseLP('# c\r\na.jpg 0 0 2\r\n\r\nb.jpg 1 0 1\r\n');
  assert.deepEqual(l.directions[0], [0, 0, 1]);
  assert.throws(() => parseLP('3\na 0 0 1\n'), /says 3 lights but lists 1/);
  assert.throws(() => parseLP('a 0 x 1'), /Line 1/);
  assert.throws(() => parseLP('\n# only\n'), /no light positions/);
  const round = parseLP(writeLP(l.names, l.directions));
  assert.deepEqual(round.names, l.names);
});

test('HSH weights match a hand-computed value (lx=0, ly=0 → theta=0)', () => {
  const w = weights('hsh', 0, 0);
  assert.ok(Math.abs(w[0] - 1 / Math.sqrt(2 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(w[2] - Math.sqrt(3 / (2 * Math.PI))) < 1e-12);
  assert.ok(Math.abs(w[6] - Math.sqrt(5 / (2 * Math.PI))) < 1e-12);
  assert.deepEqual(weights('ptm', 0.5, -0.25), [1, 0.5, -0.25, 0.25, -0.125, 0.0625]);
});

for (const basis of ['ptm', 'hsh']) {
  test(`${basis}: fit of a synthetic Lambertian surface relights closely and recovers normals`, async () => {
    const lights = parseLP(readFileSync(join(here, '../assets/DomeDefault.lp'), 'utf8')).directions;
    const W = 32, H = 24;
    // smooth bump field: normal per pixel, albedo varies per channel
    const normal = (x, y) => {
      const nx = 0.3 * Math.sin(x / 5), ny = 0.3 * Math.cos(y / 4);
      const l = Math.hypot(nx, ny, 1);
      return [nx / l, ny / l, 1 / l];
    };
    const albedo = (x, y) => [0.5 + 0.3 * (x / W), 0.6, 0.4 + 0.3 * (y / H)];
    const shade = (x, y, L) => {
      const n = normal(x, y);
      const d = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      return albedo(x, y).map((a) => a * d);
    };
    const frame = (L) => {
      const data = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const c = shade(x, y, L);
        const i = (y * W + x) * 4;
        data[i] = c[0] * 255; data[i + 1] = c[1] * 255; data[i + 2] = c[2] * 255; data[i + 3] = 255;
      }
      return { data };
    };
    const res = await buildRTI({ count: lights.length, lights, basis, width: W, height: H, loadFrame: async (i) => frame(lights[i]) });
    assert.equal(res.planes.length, basis === 'ptm' ? 6 : 9);
    assert.equal(res.info.nplanes, res.planes.length * 3);
    // relight at one of the capture lights: should reproduce that photo closely
    const L = lights[13];
    const out = renderRTI(res.info, res.planes, L[0], L[1]);
    const ref = frame(L).data;
    let err = 0;
    for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) err = Math.max(err, Math.abs(out[i + c] - ref[i + c]));
    assert.ok(err <= (basis === 'ptm' ? 12 : 8), `max error ${err}`);
    // normals: decode and compare angle
    let worst = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const n = [0, 1, 2].map((c) => res.normals[i + c] / 255 * 2 - 1);
      const t = normal(x, y);
      const cos = (n[0] * t[0] + n[1] * t[1] + n[2] * t[2]) / Math.hypot(...n);
      worst = Math.max(worst, Math.acos(Math.min(1, cos)) * 180 / Math.PI);
    }
    assert.ok(worst < 3, `worst normal error ${worst.toFixed(2)}°`);
  });
}

test('zip is valid for the system unzip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  const f = join(dir, 't.zip');
  const chunks = zipChunks([{ name: 'a/info.json', data: '{"x":1}' }, { name: 'a/b.bin', data: new Uint8Array([1, 2, 3]) }]);
  writeFileSync(f, Buffer.concat(chunks.map((c) => Buffer.from(c))));
  const out = execFileSync('unzip', ['-t', f]).toString();
  assert.match(out, /No errors detected/);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});
