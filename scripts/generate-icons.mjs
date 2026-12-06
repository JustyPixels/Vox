import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ICONS_DIR = path.resolve("apps/desktop/src-tauri/icons");
fs.mkdirSync(ICONS_DIR, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function renderVoxRgba(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const bg = [11, 14, 20, 255]; // #0B0E14 Obsidian
  const card = [30, 38, 58, 255]; // #1E263A Elevated
  const teal = [20, 184, 166, 255]; // #14B8A6 Vivid Teal
  const cornerRadius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;

      // Rounded rect mask
      const dx = Math.max(cornerRadius - x, 0, x - (size - 1 - cornerRadius));
      const dy = Math.max(cornerRadius - y, 0, y - (size - 1 - cornerRadius));
      const inCard = dx * dx + dy * dy <= cornerRadius * cornerRadius;

      let color = inCard ? card : bg;

      // Draw a crisp geometric V
      const leftDist = Math.abs(ny - (0.28 + (nx - 0.27) * 1.95));
      const rightDist = Math.abs(ny - (0.28 + (0.73 - nx) * 1.95));
      const inY = ny >= 0.28 && ny <= 0.75;
      const isLeftStroke = inY && nx >= 0.25 && nx <= 0.52 && leftDist < 0.085;
      const isRightStroke = inY && nx >= 0.48 && nx <= 0.75 && rightDist < 0.085;

      if (inCard && (isLeftStroke || isRightStroke)) {
        color = teal;
      }

      pixels[idx] = color[0];
      pixels[idx + 1] = color[1];
      pixels[idx + 2] = color[2];
      pixels[idx + 3] = color[3];
    }
  }
  return pixels;
}

function encodePng(size, rgba) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter type 0
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function encodeIco(pngEntries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(pngEntries.length, 4);

  let offset = 6 + pngEntries.length * 16;
  const dir = [];
  const payloads = [];

  for (const { size, png } of pngEntries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dir.push(entry);
    payloads.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dir, ...payloads]);
}

const png32 = encodePng(32, renderVoxRgba(32));
const png128 = encodePng(128, renderVoxRgba(128));
const png256 = encodePng(256, renderVoxRgba(256));

fs.writeFileSync(path.join(ICONS_DIR, "32x32.png"), png32);
fs.writeFileSync(path.join(ICONS_DIR, "128x128.png"), png128);
fs.writeFileSync(path.join(ICONS_DIR, "128x128@2x.png"), png256);
fs.writeFileSync(path.join(ICONS_DIR, "icon.png"), png256);
fs.writeFileSync(
  path.join(ICONS_DIR, "icon.ico"),
  encodeIco([
    { size: 32, png: png32 },
    { size: 128, png: png128 },
    { size: 256, png: png256 },
  ]),
);

console.log("Generated Vox icons in", ICONS_DIR);
