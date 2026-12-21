// Streaming least-squares RTI fit, port of ios/RelightCam/Core/RTIBuilder.swift.
// Every pixel shares the same light directions, so the solve operator P = (AᵀA)⁻¹Aᵀ is computed once
// and each photo is added into the coefficient planes as soon as it is decoded: memory is
// O(planes × pixels), not O(photos × pixels).
//
// The core is platform-neutral: `loadFrame(i)` returns { data: RGBA Uint8(Clamped)Array, width, height }
// already scaled to W×H. Encoding the planes to JPEG/PNG is up to the caller.

import { BASES, weights, pseudoInverse } from './basis.js';

export function fitSize(width, height, maxSide) {
  const s = Math.min(1, maxSide / Math.max(width, height));
  return [Math.max(1, Math.round(width * s)), Math.max(1, Math.round(height * s))];
}

/** 0.02 % / 99.98 % percentiles from a subsample, so 8 bits aren't wasted on a few outliers. */
export function robustRange(p) {
  const step = Math.max(1, Math.floor(p.length / 250000));
  const s = new Float32Array(Math.ceil(p.length / step));
  for (let i = 0, j = 0; i < p.length; i += step, j++) s[j] = p[i];
  s.sort();
  return [s[Math.floor((s.length - 1) * 0.0002)], s[Math.floor((s.length - 1) * 0.9998)]];
}

/**
 * @param {object} o
 * @param {number} o.count            number of photos
 * @param {number[][]} o.lights       unit light direction per photo
 * @param {'ptm'|'hsh'} o.basis
 * @param {number} o.width, o.height  output size (all frames are delivered at this size)
 * @param {(i:number)=>Promise<{data:ArrayLike<number>}>} o.loadFrame
 * @param {boolean} [o.computeNormals=true]
 * @param {(f:number,msg:string)=>void} [o.progress]
 * @returns {Promise<{info:object, planes:Uint8ClampedArray[], normals:Uint8ClampedArray|null}>}
 *          planes[j] is RGBA for coefficient j (R, G, B channels), normals is RGBA.
 */
export async function buildRTI(o) {
  const { count: N, lights, basis, width: W, height: H, loadFrame } = o;
  const computeNormals = o.computeNormals !== false;
  const progress = o.progress || (() => {});
  const k = BASES[basis].nCoeffs;
  if (lights.length !== N) throw new Error('Frames and lights mismatch');
  if (N < k + 2) throw new Error(`${basis.toUpperCase()} needs at least ${k + 2} photos with a known light (have ${N}).`);
  const npx = W * H;
  const nplanes = 3 * k;

  const P = pseudoInverse(lights.map((l) => weights(basis, l[0], l[1])), 1e-7);
  if (!P) throw new Error('Light directions are degenerate: spread the light around more.');
  const Q = computeNormals ? pseudoInverse(lights.map((l) => [l[0], l[1], l[2]]), 1e-7) : null;

  const coef = new Float32Array(nplanes * npx);
  const nrm = computeNormals ? new Float32Array(3 * npx) : null;
  const wp = new Float32Array(k);

  for (let i = 0; i < N; i++) {
    const { data } = await loadFrame(i);
    if (data.length < npx * 4) throw new Error(`Photo ${i + 1} has the wrong size`);
    for (let j = 0; j < k; j++) wp[j] = P[j][i] / 255;
    const q0 = Q ? Q[0][i] / 255 : 0, q1 = Q ? Q[1][i] / 255 : 0, q2 = Q ? Q[2][i] / 255 : 0;
    for (let p = 0, b = 0; p < npx; p++, b += 4) {
      const r = data[b], g = data[b + 1], bl = data[b + 2];
      for (let j = 0; j < k; j++) {
        const w = wp[j];
        const base = j * 3 * npx + p;
        coef[base] += w * r;
        coef[base + npx] += w * g;
        coef[base + 2 * npx] += w * bl;
      }
      if (nrm) {
        const lum = 0.299 * r + 0.587 * g + 0.114 * bl;
        nrm[p] += q0 * lum;
        nrm[npx + p] += q1 * lum;
        nrm[2 * npx + p] += q2 * lum;
      }
    }
    progress((0.85 * (i + 1)) / N, `Fitting photo ${i + 1} of ${N}`);
    // let the event loop breathe (UI updates, cancellation)
    await new Promise((r) => setTimeout(r, 0));
  }

  // Quantise each coefficient plane to 8 bits with its own scale/bias, three planes per image.
  const scale = new Array(nplanes).fill(1);
  const bias = new Array(nplanes).fill(0);
  const planes = [];
  for (let j = 0; j < k; j++) {
    const out = new Uint8ClampedArray(npx * 4);
    for (let c = 0; c < 3; c++) {
      const p = j * 3 + c;
      const src = coef.subarray(p * npx, (p + 1) * npx);
      const [lo, hi] = robustRange(src);
      const sc = Math.max(hi - lo, 1e-6);
      scale[p] = sc;
      bias[p] = -lo / sc;
      const m = 255 / sc;
      for (let i = 0; i < npx; i++) out[i * 4 + c] = Math.round((src[i] - lo) * m); // clamped
    }
    for (let i = 0; i < npx; i++) out[i * 4 + 3] = 255;
    planes.push(out);
    progress(0.85 + (0.1 * (j + 1)) / k, `Quantising plane ${j + 1} of ${k}`);
  }

  let normals = null;
  if (nrm) {
    normals = new Uint8ClampedArray(npx * 4);
    for (let i = 0; i < npx; i++) {
      const x = nrm[i], y = nrm[npx + i], z = nrm[2 * npx + i];
      const l = Math.hypot(x, y, z);
      if (l > 1e-8) {
        normals[i * 4] = Math.round((x / l * 0.5 + 0.5) * 255);
        normals[i * 4 + 1] = Math.round((y / l * 0.5 + 0.5) * 255);
        normals[i * 4 + 2] = Math.round((z / l * 0.5 + 0.5) * 255);
      } else {
        normals[i * 4] = 128; normals[i * 4 + 1] = 128; normals[i * 4 + 2] = 255;
      }
      normals[i * 4 + 3] = 255;
    }
  }

  const info = {
    width: W, height: H, format: 'jpg', type: basis, colorspace: 'rgb',
    lights: lights.flat().map((v) => Math.round(v * 1000) / 1000),
    nplanes, quality: 100,
    materials: [{ scale, bias }],
  };
  if (o.pixelSizeInMM) info.pixelSizeInMM = o.pixelSizeInMM;
  return { info, planes, normals };
}

/** CPU reference renderer (tests, thumbnails): RGBA relit at (lx, ly). */
export function renderRTI(info, planes, lx, ly) {
  const w = weights(info.type, lx, ly);
  const { scale: sc, bias: bi } = info.materials[0];
  const npx = info.width * info.height;
  const out = new Uint8ClampedArray(npx * 4);
  const mul = [], add = [0, 0, 0];
  for (let j = 0; j < w.length; j++) {
    mul.push([0, 1, 2].map((c) => (w[j] * sc[j * 3 + c]) / 255));
    for (let c = 0; c < 3; c++) add[c] -= w[j] * sc[j * 3 + c] * bi[j * 3 + c];
  }
  for (let i = 0; i < npx; i++) {
    for (let c = 0; c < 3; c++) {
      let v = add[c];
      for (let j = 0; j < w.length; j++) v += mul[j][c] * planes[j][i * 4 + c];
      out[i * 4 + c] = Math.round(v * 255);
    }
    out[i * 4 + 3] = 255;
  }
  return out;
}
