import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const outDir = path.join(root, 'assets');
mkdirSync(outDir, { recursive: true });

type RGBA = [number, number, number, number];

function render(size: number): Uint8Array {
  const buf = new Uint8Array(size * size * 4);
  const radius = size * 0.18;
  const cx = size / 2, cy = size / 2;

  function inRoundedRect(x: number, y: number): boolean {
    // rounded square covering most of canvas
    const m = size * 0.06;
    const x0 = m, y0 = m, x1 = size - m, y1 = size - m;
    const r = radius;
    if (x < x0 || x > x1 || y < y0 || y > y1) return false;
    // corners
    if (x < x0 + r && y < y0 + r) {
      const dx = x - (x0 + r), dy = y - (y0 + r);
      if (dx * dx + dy * dy > r * r) return false;
    } else if (x > x1 - r && y < y0 + r) {
      const dx = x - (x1 - r), dy = y - (y0 + r);
      if (dx * dx + dy * dy > r * r) return false;
    } else if (x < x0 + r && y > y1 - r) {
      const dx = x - (x0 + r), dy = y - (y1 - r);
      if (dx * dx + dy * dy > r * r) return false;
    } else if (x > x1 - r && y > y1 - r) {
      const dx = x - (x1 - r), dy = y - (y1 - r);
      if (dx * dx + dy * dy > r * r) return false;
    }
    return true;
  }

  function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax, dy = by - ay;
    const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1);
    const cl = Math.max(0, Math.min(1, t));
    const cx2 = ax + cl * dx, cy2 = ay + cl * dy;
    return Math.hypot(px - cx2, py - cy2);
  }

  const thick = size * 0.12;
  // V endpoints
  const topY = size * 0.22, botY = size * 0.78, midX = size * 0.5;
  const leftX = size * 0.22, rightX = size * 0.78;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      if (!inRoundedRect(x, y)) {
        buf[idx + 3] = 0;
        continue;
      }
      // Crimson-red gradient matching the Voxa brand theme
      const t = Math.max(0, Math.min(1, (x * 0.45 + y * 0.55) / size));
      const r = t < 0.52
        ? Math.round(255 + (220 - 255) * (t / 0.52))
        : Math.round(220 + (136 - 220) * ((t - 0.52) / 0.48));
      const g = t < 0.52
        ? Math.round(77 + (38 - 77) * (t / 0.52))
        : Math.round(38 + (19 - 38) * ((t - 0.52) / 0.48));
      const b = t < 0.52
        ? Math.round(94 + (38 - 94) * (t / 0.52))
        : Math.round(38 + (29 - 38) * ((t - 0.52) / 0.48));
      let R = r, G = g, B = b, A = 255;

      // Crisp rounded white V emblem
      const d1 = segDist(x, y, size * 0.265, size * 0.285, midX, size * 0.725);
      const d2 = segDist(x, y, size * 0.735, size * 0.285, midX, size * 0.725);
      if (Math.min(d1, d2) <= (size * 0.118) / 2) {
        R = 255; G = 255; B = 255; A = 255;
      }
      buf[idx] = R; buf[idx + 1] = G; buf[idx + 2] = B; buf[idx + 3] = A;
    }
  }
  return buf;
}

function makeIco(sizes: number[]): Uint8Array {
  const images = sizes.map((s) => ({ size: s, pixels: render(s) }));
  // build ICO
  const headerSize = 6;
  const dirSize = 16 * images.length;
  let offset = headerSize + dirSize;
  const parts: Uint8Array[] = [];
  // header
  const header = new Uint8Array(headerSize);
  // reserved 0, type 1, count
  header[2] = 1; header[3] = 0;
  header[4] = images.length & 0xff; header[5] = (images.length >> 8) & 0xff;
  parts.push(header);

  const dirEntries: Uint8Array[] = [];
  const imgBlobs: Uint8Array[] = [];

  for (const img of images) {
    const s = img.size;
    const w = s >= 256 ? 0 : s;
    const h = s >= 256 ? 0 : s;
    // build BMP DIB
    const rowBytes = s * 4;
    const xorSize = rowBytes * s;
    const andRowBytes = Math.ceil(s / 32) * 4;
    const andSize = andRowBytes * s;
    const dibHeaderSize = 40;
    const imageSize = dibHeaderSize + xorSize + andSize;
    const dib = new Uint8Array(imageSize);
    const dv = new DataView(dib.buffer);
    // BITMAPINFOHEADER
    dv.setUint32(0, 40, true); // biSize
    dv.setInt32(4, s, true); // width
    dv.setInt32(8, s * 2, true); // height (x2 for mask)
    dv.setUint16(12, 1, true); // planes
    dv.setUint16(14, 32, true); // bitCount
    dv.setUint32(16, 0, true); // compression BI_RGB
    dv.setUint32(20, xorSize + andSize, true); // sizeImage
    dv.setInt32(24, 0, true); // xPelsPerMeter
    dv.setInt32(28, 0, true); // yPelsPerMeter
    dv.setUint32(32, 0, true); // clrUsed
    dv.setUint32(36, 0, true); // clrImportant

    // XOR pixels: bottom-up, BGRA
    let p = dibHeaderSize;
    for (let y = s - 1; y >= 0; y--) {
      for (let x = 0; x < s; x++) {
        const si = (y * s + x) * 4;
        dib[p++] = img.pixels[si + 2]; // B
        dib[p++] = img.pixels[si + 1]; // G
        dib[p++] = img.pixels[si]; // R
        dib[p++] = img.pixels[si + 3]; // A
      }
    }
    // AND mask zeros (already zero)

    imgBlobs.push(dib);

    const entry = new Uint8Array(16);
    entry[0] = w; entry[1] = h; entry[2] = 0; entry[3] = 0;
    // planes at 4-5, bitcount 6-7
    entry[4] = 1; entry[5] = 0;
    entry[6] = 32; entry[7] = 0;
    const sz = imageSize;
    entry[8] = sz & 0xff; entry[9] = (sz >> 8) & 0xff; entry[10] = (sz >> 16) & 0xff; entry[11] = (sz >> 24) & 0xff;
    const off = offset;
    entry[12] = off & 0xff; entry[13] = (off >> 8) & 0xff; entry[14] = (off >> 16) & 0xff; entry[15] = (off >> 24) & 0xff;
    dirEntries.push(entry);
    offset += imageSize;
  }

  // assemble
  const totalSize = offset;
  const out = new Uint8Array(totalSize);
  out.set(parts[0], 0);
  let cur = headerSize;
  for (const e of dirEntries) { out.set(e, cur); cur += 16; }
  for (const b of imgBlobs) { out.set(b, cur); cur += b.length; }
  return out;
}

const ico = makeIco([16, 32, 48, 64, 128, 256]);
writeFileSync(path.join(outDir, 'icon.ico'), ico);
console.log('wrote', path.join(outDir, 'icon.ico'), ico.length);
