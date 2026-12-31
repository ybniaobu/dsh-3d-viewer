const TYPE_BYTE = 1;
const TYPE_SHORT = 3;
const TYPE_LONG = 4;

function concat(parts) {
  const output = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

/**
 * Build a small baseline TIFF for decoder tests.
 *
 * @param {{
 *   width: number,
 *   height: number,
 *   littleEndian?: boolean,
 *   bitsPerSample?: number,
 *   samplesPerPixel?: number,
 *   sampleFormat?: number,
 *   photometric?: number,
 *   compression?: number,
 *   predictor?: number,
 *   planar?: number,
 *   orientation?: number,
 *   fillOrder?: number,
 *   rowsPerStrip?: number,
 *   tileWidth?: number,
 *   tileLength?: number,
 *   segments: Uint8Array[],
 *   includeByteCounts?: boolean,
 *   byteCounts?: number[],
 *   extraSamples?: number[],
 *   palette?: number[],
 * }} options TIFF layout.
 * @returns {Uint8Array} TIFF bytes.
 */
export function makeTiff({
  width,
  height,
  littleEndian = true,
  bitsPerSample = 8,
  samplesPerPixel = 3,
  sampleFormat = 1,
  photometric = 2,
  compression = 1,
  predictor = 1,
  planar = 1,
  orientation = 1,
  fillOrder = 1,
  rowsPerStrip = height,
  tileWidth = 0,
  tileLength = 0,
  segments,
  includeByteCounts = true,
  byteCounts,
  extraSamples,
  palette,
}) {
  const tiled = tileWidth > 0 || tileLength > 0;
  const pixelData = concat(segments);
  const pixelOffsets = [];
  let cursor = 8;
  for (const segment of segments) {
    pixelOffsets.push(cursor);
    cursor += segment.length;
  }
  let ifdOffset = cursor;
  if (ifdOffset % 2 !== 0) ifdOffset += 1;
  const counts = byteCounts ?? segments.map((segment) => segment.length);

  const tags = [];
  const add = (tag, type, values) => {
    if (values !== undefined) tags.push({ tag, type, values });
  };
  add(256, TYPE_LONG, [width]);
  add(257, TYPE_LONG, [height]);
  add(258, TYPE_SHORT, Array.from({ length: samplesPerPixel }, () => bitsPerSample));
  add(259, TYPE_SHORT, [compression]);
  add(262, TYPE_SHORT, [photometric]);
  add(266, TYPE_SHORT, [fillOrder]);
  add(274, TYPE_SHORT, [orientation]);
  add(277, TYPE_SHORT, [samplesPerPixel]);
  add(284, TYPE_SHORT, [planar]);
  add(317, TYPE_SHORT, [predictor]);
  add(339, TYPE_SHORT, Array.from({ length: samplesPerPixel }, () => sampleFormat));
  if (tiled) {
    add(322, TYPE_LONG, [tileWidth]);
    add(323, TYPE_LONG, [tileLength]);
    add(324, TYPE_LONG, pixelOffsets);
    if (includeByteCounts) add(325, TYPE_LONG, counts);
  } else {
    add(273, TYPE_LONG, pixelOffsets);
    add(278, TYPE_LONG, [rowsPerStrip]);
    if (includeByteCounts) add(279, TYPE_LONG, counts);
  }
  if (extraSamples !== undefined) add(338, TYPE_SHORT, extraSamples);
  if (palette !== undefined) add(320, TYPE_SHORT, palette);
  tags.sort((left, right) => left.tag - right.tag);

  const ifdSize = 2 + tags.length * 12 + 4;
  let externalOffset = ifdOffset + ifdSize;
  if (externalOffset % 2 !== 0) externalOffset += 1;
  for (const tag of tags) {
    const size = tag.type === TYPE_BYTE ? 1 : tag.type === TYPE_SHORT ? 2 : 4;
    const total = size * tag.values.length;
    if (total > 4) {
      tag.offset = externalOffset;
      externalOffset += total;
      if (externalOffset % 2 !== 0) externalOffset += 1;
    }
  }

  const bytes = new Uint8Array(externalOffset);
  const view = new DataView(bytes.buffer);
  bytes[0] = littleEndian ? 0x49 : 0x4d;
  bytes[1] = littleEndian ? 0x49 : 0x4d;
  view.setUint16(2, 42, littleEndian);
  view.setUint32(4, ifdOffset, littleEndian);
  bytes.set(pixelData, 8);
  view.setUint16(ifdOffset, tags.length, littleEndian);

  const writeValues = (offset, type, values) => {
    for (let index = 0; index < values.length; index += 1) {
      if (type === TYPE_BYTE) view.setUint8(offset + index, values[index]);
      else if (type === TYPE_SHORT) view.setUint16(offset + index * 2, values[index], littleEndian);
      else view.setUint32(offset + index * 4, values[index], littleEndian);
    }
  };

  for (let index = 0; index < tags.length; index += 1) {
    const tag = tags[index];
    const entry = ifdOffset + 2 + index * 12;
    const size = tag.type === TYPE_BYTE ? 1 : tag.type === TYPE_SHORT ? 2 : 4;
    view.setUint16(entry, tag.tag, littleEndian);
    view.setUint16(entry + 2, tag.type, littleEndian);
    view.setUint32(entry + 4, tag.values.length, littleEndian);
    if (size * tag.values.length <= 4) {
      writeValues(entry + 8, tag.type, tag.values);
    } else {
      view.setUint32(entry + 8, tag.offset, littleEndian);
      writeValues(tag.offset, tag.type, tag.values);
    }
  }
  return bytes;
}
