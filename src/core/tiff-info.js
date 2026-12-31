/**
 * Minimal baseline-TIFF IFD reader shared by header checks and the decoder.
 * It reads only the first IFD and keeps integer-valued tags.
 */

const TIFF_TYPE_SIZE = Object.freeze({
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4,
});

/**
 * @param {Uint8Array | ArrayBuffer} data Complete TIFF bytes.
 * @returns {{
 *   littleEndian: boolean,
 *   width: number,
 *   height: number,
 *   tags: Map<number, number[]>,
 * }} Parsed first-IFD metadata.
 */
export function readTiffTags(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < 8) throw new Error('Invalid TIFF header.');
  let littleEndian;
  if (bytes[0] === 0x49 && bytes[1] === 0x49) littleEndian = true;
  else if (bytes[0] === 0x4d && bytes[1] === 0x4d) littleEndian = false;
  else throw new Error('Invalid TIFF byte-order marker.');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint16(2, littleEndian);
  if (magic === 43) throw new Error('BigTIFF is not supported.');
  if (magic !== 42) throw new Error('Invalid TIFF header.');
  const ifdOffset = view.getUint32(4, littleEndian);
  if (ifdOffset < 8 || ifdOffset + 2 > bytes.length) {
    throw new Error('Invalid TIFF IFD offset.');
  }
  const count = view.getUint16(ifdOffset, littleEndian);
  const entriesStart = ifdOffset + 2;
  if (entriesStart + count * 12 > bytes.length) {
    throw new Error('The TIFF IFD is truncated.');
  }

  const tags = new Map();
  for (let index = 0; index < count; index += 1) {
    const entry = entriesStart + index * 12;
    const tag = view.getUint16(entry, littleEndian);
    const type = view.getUint16(entry + 2, littleEndian);
    const length = view.getUint32(entry + 4, littleEndian);
    const size = TIFF_TYPE_SIZE[type];
    if (size === undefined || length === 0) continue;
    const total = size * length;
    let offset;
    if (total <= 4) {
      offset = entry + 8;
    } else {
      offset = view.getUint32(entry + 8, littleEndian);
      if (offset > bytes.length || total > bytes.length - offset) {
        throw new Error('The TIFF tag data is truncated.');
      }
    }

    const values = [];
    if (type === 1 || type === 7) {
      for (let item = 0; item < length; item += 1) values.push(view.getUint8(offset + item));
    } else if (type === 6) {
      for (let item = 0; item < length; item += 1) values.push(view.getInt8(offset + item));
    } else if (type === 3) {
      for (let item = 0; item < length; item += 1) {
        values.push(view.getUint16(offset + item * 2, littleEndian));
      }
    } else if (type === 8) {
      for (let item = 0; item < length; item += 1) {
        values.push(view.getInt16(offset + item * 2, littleEndian));
      }
    } else if (type === 4 || type === 13) {
      for (let item = 0; item < length; item += 1) {
        values.push(view.getUint32(offset + item * 4, littleEndian));
      }
    } else if (type === 9) {
      for (let item = 0; item < length; item += 1) {
        values.push(view.getInt32(offset + item * 4, littleEndian));
      }
    } else {
      continue;
    }
    tags.set(tag, values);
  }
  return {
    littleEndian,
    tags,
    width: tags.get(256)?.[0] ?? 0,
    height: tags.get(257)?.[0] ?? 0,
  };
}
