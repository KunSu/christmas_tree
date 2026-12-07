// Regenerates the tiny upload fixtures in this folder (no real photos):
//   node e2e/fixtures/images/make-images.mjs
// Needs macOS `sips` (JPEG, HEIC) and `cwebp`. Every picture is a 96x64
// landscape: gold top half, green bottom half, a red bar at the left edge, so
// a test can tell which way up an uploaded file came out.
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const W = 96;
const H = 64;

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};

function png() {
  const row = 1 + W * 3;
  const raw = Buffer.alloc(row * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = y * row + 1 + x * 3;
      const [r, g, b] = x < 12 ? [220, 30, 30] : y < H / 2 ? [240, 200, 40] : [30, 140, 70];
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A minimal EXIF APP1 segment: Orientation, plus a GPS tag pointer the upload must not keep. */
function exifApp1(orientation) {
  // TIFF header, little endian, IFD0 at offset 8 with two entries.
  const tiff = Buffer.alloc(8 + 2 + 2 * 12 + 4 + 2 + 4);
  tiff.write('II', 0, 'ascii');
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(2, 8);
  // 0x0112 Orientation, SHORT, 1 value.
  tiff.writeUInt16LE(0x0112, 10);
  tiff.writeUInt16LE(3, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt16LE(orientation, 18);
  // 0x8825 GPSInfo IFD pointer, LONG, to an empty IFD right after IFD0.
  const gpsIfd = 8 + 2 + 2 * 12 + 4;
  tiff.writeUInt16LE(0x8825, 22);
  tiff.writeUInt16LE(4, 24);
  tiff.writeUInt32LE(1, 26);
  tiff.writeUInt32LE(gpsIfd, 30);
  tiff.writeUInt32LE(0, 34); // no next IFD
  tiff.writeUInt16LE(0, gpsIfd); // GPS IFD: no entries
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), len, payload]);
}

const tmpPng = join(here, '_source.png');
writeFileSync(tmpPng, png());
writeFileSync(join(here, 'landscape.png'), png());

const plainJpg = join(here, '_plain.jpg');
execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '85', tmpPng, '--out', plainJpg], { stdio: 'ignore' });
/** The JPEG without its own APP1 (EXIF) segments, so ours is the only one. */
function withoutApp1(jpg) {
  const parts = [jpg.subarray(0, 2)];
  let i = 2;
  while (jpg[i] === 0xff && jpg[i + 1] !== 0xda) {
    const len = jpg.readUInt16BE(i + 2);
    if (jpg[i + 1] !== 0xe1) parts.push(jpg.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  parts.push(jpg.subarray(i));
  return Buffer.concat(parts);
}
const jpg = withoutApp1(readFileSync(plainJpg));
// Stored landscape, Orientation 6 = shown rotated 90° clockwise, i.e. portrait.
writeFileSync(join(here, 'rotated-exif6.jpg'), Buffer.concat([jpg.subarray(0, 2), exifApp1(6), jpg.subarray(2)]));

execFileSync('sips', ['-s', 'format', 'heic', tmpPng, '--out', join(here, 'landscape.heic')], { stdio: 'ignore' });
execFileSync('cwebp', ['-quiet', '-q', '80', tmpPng, '-o', join(here, 'landscape.webp')]);

rmSync(tmpPng);
rmSync(plainJpg);
