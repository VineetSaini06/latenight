const fs = require('fs');
const fsp = fs.promises;

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'udta', 'mvex']);

function readBoxes(buf, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) throw new Error('Truncated MP4 box');
      size = Number(buf.readBigUInt64BE(offset + 8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) throw new Error('Invalid MP4 box');
    boxes.push({ type, offset, size, headerSize });
    offset += size;
  }
  if (offset !== end) throw new Error('MP4 boxes do not fill the file');
  return boxes;
}

async function readRange(fd, offset, size) {
  const buf = Buffer.alloc(size);
  let done = 0;
  while (done < size) {
    const { bytesRead } = await fd.read(buf, done, size - done, offset + done);
    if (!bytesRead) throw new Error('Unexpected end of video file');
    done += bytesRead;
  }
  return buf;
}

async function topLevelBoxes(fd, fileSize) {
  const boxes = [];
  let offset = 0;
  while (offset + 8 <= fileSize) {
    const head = await readRange(fd, offset, Math.min(16, fileSize - offset));
    let size = head.readUInt32BE(0);
    const type = head.toString('ascii', 4, 8);
    let headerSize = 8;
    if (size === 1) {
      if (head.length < 16) throw new Error('Truncated MP4 box');
      size = Number(head.readBigUInt64BE(8));
      headerSize = 16;
    } else if (size === 0) {
      size = fileSize - offset;
    }
    if (size < headerSize || offset + size > fileSize) throw new Error('Invalid MP4 box');
    boxes.push({ type, offset, size, headerSize });
    offset += size;
  }
  if (offset !== fileSize) throw new Error('MP4 boxes do not fill the file');
  return boxes;
}

function patchOffsets(buf, start, end, mapOffset) {
  for (const box of readBoxes(buf, start, end)) {
    if (box.type === 'cmov') throw new Error('Compressed MP4 metadata cannot be moved');
    if (box.type === 'stco' || box.type === 'co64') {
      const countAt = box.offset + box.headerSize + 4;
      if (countAt + 4 > box.offset + box.size) throw new Error('Invalid chunk table');
      const count = buf.readUInt32BE(countAt);
      const width = box.type === 'stco' ? 4 : 8;
      let entry = countAt + 4;
      if (entry + count * width > box.offset + box.size) throw new Error('Invalid chunk table');
      for (let i = 0; i < count; i += 1) {
        const current = width === 4 ? buf.readUInt32BE(entry) : Number(buf.readBigUInt64BE(entry));
        const next = mapOffset(current);
        if (width === 4) {
          if (next > 0xffffffff) throw new Error('Chunk offset is too large');
          buf.writeUInt32BE(next, entry);
        } else {
          buf.writeBigUInt64BE(BigInt(next), entry);
        }
        entry += width;
      }
    } else if (CONTAINERS.has(box.type)) {
      patchOffsets(buf, box.offset + box.headerSize, box.offset + box.size, mapOffset);
    }
  }
}

function mapChunkOffset(offset, placed) {
  for (const box of placed) {
    if (offset >= box.offset && offset < box.offset + box.size) {
      return box.nextOffset + (offset - box.offset);
    }
  }
  return offset;
}

async function copyRange(fd, out, offset, size) {
  let left = size;
  let pos = offset;
  const chunk = Buffer.alloc(1024 * 1024);
  while (left > 0) {
    const want = Math.min(chunk.length, left);
    const { bytesRead } = await fd.read(chunk, 0, want, pos);
    if (!bytesRead) throw new Error('Unexpected end of video file');
    await out.write(chunk, 0, bytesRead);
    pos += bytesRead;
    left -= bytesRead;
  }
}

async function fastStartFile(filePath) {
  const stat = await fsp.stat(filePath);
  if (!stat.isFile() || stat.size < 16) return false;
  const fd = await fsp.open(filePath, 'r');
  let tmp = '';
  try {
    const boxes = await topLevelBoxes(fd, stat.size);
    const moovIndex = boxes.findIndex((box) => box.type === 'moov');
    const mdatIndex = boxes.findIndex((box) => box.type === 'mdat');
    if (moovIndex === -1 || mdatIndex === -1 || moovIndex < mdatIndex) return false;

    const moov = boxes[moovIndex];
    const moovBuf = await readRange(fd, moov.offset, moov.size);
    const prefix = [];
    for (const box of boxes) {
      if (box.type === 'moov') continue;
      if (box.type === 'mdat') break;
      prefix.push(box);
    }
    const rest = boxes.filter((box) => box.type !== 'moov' && !prefix.includes(box));
    const ordered = [...prefix, moov, ...rest];
    let next = 0;
    const placed = ordered.map((box) => {
      const item = { ...box, nextOffset: next };
      next += box.size;
      return item;
    });
    patchOffsets(moovBuf, moov.headerSize, moov.size, (offset) => mapChunkOffset(offset, placed));

    tmp = `${filePath}.faststart`;
    const out = await fsp.open(tmp, 'w');
    try {
      for (const box of placed) {
        if (box.type === 'moov') await out.write(moovBuf);
        else await copyRange(fd, out, box.offset, box.size);
      }
    } finally {
      await out.close();
    }
  } catch (err) {
    await fd.close();
    if (tmp) await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  await fd.close();

  const backup = `${filePath}.bak`;
  await fsp.rm(backup, { force: true }).catch(() => {});
  await fsp.rename(filePath, backup);
  try {
    await fsp.rename(tmp, filePath);
  } catch (err) {
    await fsp.rename(backup, filePath).catch(() => {});
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
  await fsp.rm(backup, { force: true }).catch(() => {});
  return true;
}

module.exports = { fastStartFile };
