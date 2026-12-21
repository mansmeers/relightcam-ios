// Light-dependent basis functions, identical to relight's Rti::lightWeightsPtm / lightWeightsHsh
// (and to ios/RelightCam/Core/RTIBasis.swift), so the planes we write render in relight.js / OpenLIME.

export const BASES = {
  ptm: { nCoeffs: 6, title: 'PTM (6 coeff.)' },
  hsh: { nCoeffs: 9, title: 'HSH (9 coeff.)' },
};

export function weights(basis, lx, ly) {
  if (basis === 'ptm') return [1, lx, ly, lx * lx, lx * ly, ly * ly];
  if (basis !== 'hsh') throw new Error(`Unknown basis ${basis}`);
  const lz = Math.sqrt(Math.max(0, 1 - lx * lx - ly * ly));
  let phi = Math.atan2(ly, lx);
  if (phi < 0) phi += 2 * Math.PI;
  const theta = Math.min(Math.acos(Math.min(1, lz)), Math.PI / 2 - 0.01);
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  const cosT = Math.cos(theta);
  const cosT2 = cosT * cosT;
  const s = Math.sqrt(Math.max(0, cosT - cosT2));
  const PI = Math.PI;
  return [
    1 / Math.sqrt(2 * PI),
    Math.sqrt(6 / PI) * cosP * s,
    Math.sqrt(3 / (2 * PI)) * (-1 + 2 * cosT),
    Math.sqrt(6 / PI) * s * sinP,
    Math.sqrt(30 / PI) * Math.cos(2 * phi) * (-cosT + cosT2),
    Math.sqrt(30 / PI) * cosP * (-1 + 2 * cosT) * s,
    Math.sqrt(5 / (2 * PI)) * (1 - 6 * cosT + 6 * cosT2),
    Math.sqrt(30 / PI) * (-1 + 2 * cosT) * s * sinP,
    Math.sqrt(30 / PI) * (-cosT + cosT2) * Math.sin(2 * phi),
  ];
}

/** Gauss-Jordan inverse of a small square matrix (array of rows); null when singular. */
export function invert(m) {
  const n = m.length;
  const a = m.map((r) => r.slice());
  const inv = m.map((_, i) => m.map((_, j) => (i === j ? 1 : 0)));
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) < 1e-12) return null;
    [a[c], a[piv]] = [a[piv], a[c]];
    [inv[c], inv[piv]] = [inv[piv], inv[c]];
    const d = a[c][c];
    for (let k = 0; k < n; k++) { a[c][k] /= d; inv[c][k] /= d; }
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f === 0) continue;
      for (let k = 0; k < n; k++) { a[r][k] -= f * a[c][k]; inv[r][k] -= f * inv[c][k]; }
    }
  }
  return inv;
}

/** P = (AᵀA + λI)⁻¹ Aᵀ (cols × rows): the least-squares solve operator, with a small ridge. */
export function pseudoInverse(A, ridge = 1e-6) {
  const m = A.length;
  if (!m) return null;
  const n = A[0].length;
  const ata = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    let s = 0;
    for (let r = 0; r < m; r++) s += A[r][i] * A[r][j];
    ata[i][j] = s;
  }
  let trace = 0;
  for (let i = 0; i < n; i++) trace += ata[i][i];
  for (let i = 0; i < n; i++) ata[i][i] += (ridge * trace) / n;
  const inv = invert(ata);
  if (!inv) return null;
  const P = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let i = 0; i < n; i++) for (let r = 0; r < m; r++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += inv[i][k] * A[r][k];
    P[i][r] = s;
  }
  return P;
}
