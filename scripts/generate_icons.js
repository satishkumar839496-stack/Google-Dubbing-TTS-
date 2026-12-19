import fs from 'fs';
import zlib from 'zlib';

function createPNG(width, height, r, g, b) {
  // PNG signature
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  // IHDR chunk
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // 8 bits per channel
  ihdrData[9] = 2; // Truecolor (RGB)
  ihdrData[10] = 0; // Deflate
  ihdrData[11] = 0; // Filter
  ihdrData[12] = 0; // No interlace

  const ihdrChunk = createChunk('IHDR', ihdrData);

  // Raw image data with scanline filter bytes
  const rowSize = 1 + width * 3;
  const rawData = Buffer.alloc(height * rowSize);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    rawData[rowOffset] = 0; // No filter

    // Radial gradient / studio styling
    const cy = y - height / 2;
    for (let x = 0; x < width; x++) {
      const cx = x - width / 2;
      const dist = Math.sqrt(cx * cx + cy * cy) / (width / 2);
      const pixelOffset = rowOffset + 1 + x * 3;

      if (dist < 0.85) {
        // Gradient between purple (#6366f1) and orange (#f59e0b)
        const t = (x + y) / (width + height);
        rawData[pixelOffset] = Math.floor(99 * (1 - t) + 245 * t);
        rawData[pixelOffset + 1] = Math.floor(102 * (1 - t) + 158 * t);
        rawData[pixelOffset + 2] = Math.floor(241 * (1 - t) + 11 * t);
      } else {
        // Dark studio background #090d16
        rawData[pixelOffset] = 9;
        rawData[pixelOffset + 1] = 13;
        rawData[pixelOffset + 2] = 22;
      }
    }
  }

  const compressedData = zlib.deflateSync(rawData);
  const idatChunk = createChunk('IDAT', compressedData);
  const iendChunk = createChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

function createChunk(type, data) {
  const length = data.length;
  const chunk = Buffer.alloc(4 + 4 + length + 4);
  chunk.writeUInt32BE(length, 0);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);

  const crc = crc32(chunk.subarray(4, 8 + length));
  chunk.writeUInt32BE(crc, 8 + length);
  return chunk;
}

// Standard CRC32
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xff];
  }
  return (c ^ ~0) >>> 0;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c;
}

// Generate PWA icons in /public
if (!fs.existsSync('./public')) {
  fs.mkdirSync('./public', { recursive: true });
}

fs.writeFileSync('./public/pwa-192x192.png', createPNG(192, 192, 99, 102, 241));
fs.writeFileSync('./public/pwa-512x512.png', createPNG(512, 512, 99, 102, 241));
fs.writeFileSync('./public/pwa-maskable-512x512.png', createPNG(512, 512, 99, 102, 241));
fs.writeFileSync('./public/apple-touch-icon.png', createPNG(180, 180, 99, 102, 241));
console.log('Successfully generated PWA icon PNGs in /public');
