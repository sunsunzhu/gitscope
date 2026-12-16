import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(buf, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return;
  const idx = (y * size + x) * 4;
  const srcA = Math.min(1, a);
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const out = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return out + inside - r;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / len2));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function renderGitScopeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 1.2 / size;

  // Sample Bezier branch curve into polyline segments in normalized [0,1] coords
  const curvePts = [];
  const steps = 40;
  const p0 = [0.34, 0.72];
  const p1 = [0.34, 0.48];
  const p2 = [0.68, 0.56];
  const p3 = [0.68, 0.34];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0[0] +
      3 * mt * mt * t * p1[0] +
      3 * mt * t * t * p2[0] +
      t * t * t * p3[0];
    const y =
      mt * mt * mt * p0[1] +
      3 * mt * mt * t * p1[1] +
      3 * mt * t * t * p2[1] +
      t * t * t * p3[1];
    curvePts.push([x, y]);
  }

  for (let y = 0; y < size; y++) {
    const ny = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;

      // 1. Rounded square dark background with subtle indigo/slate gradient
      const dRect = sdRoundedRect(nx, ny, 0.5, 0.5, 0.45, 0.45, 0.19);
      const bgAlpha = Math.max(0, Math.min(1, 0.5 - dRect / aa));
      if (bgAlpha > 0) {
        const t = (nx * 0.4 + ny * 0.6);
        const r = Math.round(18 + t * 14);
        const g = Math.round(25 + t * 16);
        const b = Math.round(42 + t * 24);
        blendPixel(buf, size, x, y, r, g, b, bgAlpha);

        // Subtle inner rim highlight
        const borderDist = Math.abs(dRect + 0.015);
        const rimAlpha = Math.max(0, Math.min(1, (0.014 - borderDist) / aa)) * 0.55 * bgAlpha;
        if (rimAlpha > 0) {
          blendPixel(buf, size, x, y, 88, 166, 255, rimAlpha);
        }
      }

      // 2. Main trunk vertical line (x=0.34, y: 0.27 -> 0.73) in vibrant blue (#58a6ff)
      const dTrunk = distToSegment(nx, ny, 0.34, 0.27, 0.34, 0.73);
      const trunkAlpha = Math.max(0, Math.min(1, (0.036 - dTrunk) / aa));
      if (trunkAlpha > 0) {
        blendPixel(buf, size, x, y, 88, 166, 255, trunkAlpha);
      }

      // 3. Curved feature branch line in bright emerald (#3fb950)
      let dBranch = Infinity;
      for (let i = 0; i < curvePts.length - 1; i++) {
        const d = distToSegment(
          nx,
          ny,
          curvePts[i][0],
          curvePts[i][1],
          curvePts[i + 1][0],
          curvePts[i + 1][1]
        );
        if (d < dBranch) dBranch = d;
      }
      const branchAlpha = Math.max(0, Math.min(1, (0.035 - dBranch) / aa));
      if (branchAlpha > 0) {
        blendPixel(buf, size, x, y, 63, 185, 80, branchAlpha);
      }

      // 4. Three commit nodes (rings with dark center)
      const nodes = [
        { cx: 0.34, cy: 0.27, r: 0.095, ir: 0.044, color: [88, 166, 255] },
        { cx: 0.34, cy: 0.73, r: 0.095, ir: 0.044, color: [188, 140, 255] },
        { cx: 0.68, cy: 0.34, r: 0.095, ir: 0.044, color: [63, 185, 80] },
      ];
      for (const n of nodes) {
        const d = Math.hypot(nx - n.cx, ny - n.cy);
        const outerA = Math.max(0, Math.min(1, (n.r - d) / aa));
        if (outerA > 0) {
          blendPixel(buf, size, x, y, n.color[0], n.color[1], n.color[2], outerA);
        }
        const innerA = Math.max(0, Math.min(1, (n.ir - d) / aa));
        if (innerA > 0) {
          blendPixel(buf, size, x, y, 16, 22, 34, innerA);
        }
      }
    }
  }

  return encodePNG(size, size, buf);
}

function encodeICO(pngEntries) {
  const count = pngEntries.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(count, 4);

  const dirEntries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngEntries.map((e) => e.png)]);
}

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const entries = sizes.map((size) => ({ size, png: renderGitScopeIcon(size) }));

fs.writeFileSync(path.join(outDir, 'icon.png'), entries[entries.length - 1].png);
fs.writeFileSync(path.join(outDir, 'icon.ico'), encodeICO(entries));
console.log('Generated build/icon.png and build/icon.ico successfully.');
