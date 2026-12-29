// Bound both the compressed file and the pixel surface the browser will decode.
const maxFileBytes = 6 * 1024 * 1024;
const maxPixels = 16_777_216;

function fits(width: number, height: number) {
  return width > 0 && height > 0 && width * height <= maxPixels;
}

async function fitsJpeg(file: File, cancelled: () => boolean) {
  // Follow segment lengths to the first frame header. Skip metadata without
  // decoding it or copying the whole file into a JavaScript buffer.
  const read = async (start: number) =>
    new DataView(await file.slice(start, start + 4096).arrayBuffer());
  let start = 0;
  let bytes = await read(start);
  if (bytes.byteLength < 2 || bytes.getUint16(0) !== 0xffd8) return false;
  let offset = 2;
  while (offset + 9 <= file.size && !cancelled()) {
    if (offset + 9 > start + bytes.byteLength) {
      start = offset;
      bytes = await read(start);
    }
    const at = offset - start;
    if (bytes.getUint8(at) !== 0xff) return false;
    const marker = bytes.getUint8(at + 1);
    if (marker === 0xff) {
      offset++;
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return false;
    const length = bytes.getUint16(at + 2);
    if (length < 2 || offset + 2 + length > file.size) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return length >= 8 && fits(bytes.getUint16(at + 7), bytes.getUint16(at + 5));
    offset += 2 + length;
  }
  return false;
}

async function fitsImage(file: File, cancelled: () => boolean) {
  if (file.size > maxFileBytes) return false;
  if (file.type === "image/jpeg") return fitsJpeg(file, cancelled);
  if (file.type !== "image/png") return false;
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  return (
    header.byteLength === 24 &&
    header.getUint32(0) === 0x89504e47 &&
    header.getUint32(4) === 0x0d0a1a0a &&
    header.getUint32(8) === 13 &&
    header.getUint32(12) === 0x49484452 && // IHDR
    fits(header.getUint32(16), header.getUint32(20))
  );
}

export async function prepareImage(file: File, cancelled: () => boolean) {
  if (!(await fitsImage(file, cancelled)) || cancelled()) return null;
  const bitmap = await createImageBitmap(file);
  let canvas: HTMLCanvasElement | undefined;
  try {
    // A decode already in progress cannot be aborted. Drop its result on exit.
    if (cancelled() || !fits(bitmap.width, bitmap.height)) return null;
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    if (!width || !height) return null;
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height);
  } finally {
    bitmap.close();
    if (canvas) canvas.width = 0;
  }
}
