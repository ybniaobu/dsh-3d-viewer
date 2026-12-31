// Partition and anchor tables from the BPTC/BC7 specification.
const PARTITION_TABLE_2 = [
  '0011001100110011',
  '0001000100010001',
  '0111011101110111',
  '0001001100110111',
  '0000000100010011',
  '0011011101111111',
  '0001001101111111',
  '0000000100110111',
  '0000000000010011',
  '0011011111111111',
  '0000000101111111',
  '0000000000010111',
  '0001011111111111',
  '0000000011111111',
  '0000111111111111',
  '0000000000001111',
  '0000100011101111',
  '0111000100000000',
  '0000000010001110',
  '0111001100010000',
  '0011000100000000',
  '0000100011001110',
  '0000000010001100',
  '0111001100110001',
  '0011000100010000',
  '0000100010001100',
  '0110011001100110',
  '0011011001101100',
  '0001011111101000',
  '0000111111110000',
  '0111000110001110',
  '0011100110011100',
  '0101010101010101',
  '0000111100001111',
  '0101101001011010',
  '0011001111001100',
  '0011110000111100',
  '0101010110101010',
  '0110100101101001',
  '0101101010100101',
  '0111001111001110',
  '0001001111001000',
  '0011001001001100',
  '0011101111011100',
  '0110100110010110',
  '0011110011000011',
  '0110011010011001',
  '0000011001100000',
  '0100111001000000',
  '0010011100100000',
  '0000001001110010',
  '0000010011100100',
  '0110110010010011',
  '0011011011001001',
  '0110001110011100',
  '0011100111000110',
  '0110110011001001',
  '0110001100111001',
  '0111111010000001',
  '0001100011100111',
  '0000111100110011',
  '0011001111110000',
  '0010001011101110',
  '0100010001110111',
];

const PARTITION_TABLE_3 = [
  '0011001102212222',
  '0001001122112221',
  '0000200122112211',
  '0222002200110111',
  '0000000011221122',
  '0011001100220022',
  '0022002211111111',
  '0011001122112211',
  '0000000011112222',
  '0000111111112222',
  '0000111122222222',
  '0012001200120012',
  '0112011201120112',
  '0122012201220122',
  '0011011211221222',
  '0011200122002220',
  '0001001101121122',
  '0111001120012200',
  '0000112211221122',
  '0022002200221111',
  '0111011102220222',
  '0001000122212221',
  '0000001101220122',
  '0000110022102210',
  '0122012200110000',
  '0012001211222222',
  '0110122112210110',
  '0000011012211221',
  '0022110211020022',
  '0110011020022222',
  '0011012201220011',
  '0000200022112221',
  '0000000211221222',
  '0222002200120011',
  '0011001200220222',
  '0120012001200120',
  '0000111122220000',
  '0120120120120120',
  '0120201212010120',
  '0011220011220011',
  '0011112222000011',
  '0101010122222222',
  '0000000021212121',
  '0022112200221122',
  '0022001100220011',
  '0220122102201221',
  '0101222222220101',
  '0000212121212121',
  '0101010101012222',
  '0222011102220111',
  '0002111200021112',
  '0000211221122112',
  '0222011101110222',
  '0002111211120002',
  '0110011001102222',
  '0000000021122112',
  '0110011022222222',
  '0022001100110022',
  '0022112211220022',
  '0000000000002112',
  '0002000100020001',
  '0222122202221222',
  '0101222222222222',
  '0111201122012220',
];

const ANCHOR_TABLE_2 = [15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 2, 8, 2, 2, 8, 8, 15, 2, 8, 2, 2, 8, 8, 2, 2, 15, 15, 6, 8, 2, 8, 15, 15, 2, 8, 2, 2, 2, 15, 15, 6, 6, 2, 6, 8, 15, 15, 2, 2, 15, 15, 15, 15, 15, 2, 2, 15];
const ANCHOR_TABLE_3A = [3, 3, 15, 15, 8, 3, 15, 15, 8, 8, 6, 6, 6, 5, 3, 3, 3, 3, 8, 15, 3, 3, 6, 10, 5, 8, 8, 6, 8, 5, 15, 15, 8, 15, 3, 5, 6, 10, 8, 15, 15, 3, 15, 5, 15, 15, 15, 15, 3, 15, 5, 5, 5, 8, 5, 10, 5, 10, 8, 13, 15, 12, 3, 3];
const ANCHOR_TABLE_3B = [15, 8, 8, 3, 15, 15, 3, 8, 15, 15, 15, 15, 15, 15, 15, 8, 15, 8, 15, 3, 15, 8, 15, 8, 3, 15, 6, 10, 15, 15, 10, 8, 15, 3, 15, 10, 10, 8, 9, 10, 6, 15, 8, 15, 3, 6, 6, 8, 15, 3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 3, 15, 15, 8];

const PARTITION_COUNTS = [16, 64, 64, 64, 1, 1, 1, 64];

/**
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Offset.
 * @returns {number} Little-endian uint32.
 */
function readU32(bytes, offset) {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)
  ) >>> 0;
}

/**
 * Read bits from a 128-bit BC7 block, least-significant bit first.
 *
 * @param {Uint8Array} bytes Source bytes.
 * @param {number} offset Block offset.
 * @returns {{ read: (count: number) => number }} Bit reader.
 */
function createBitReader(bytes, offset) {
  const words = [
    readU32(bytes, offset),
    readU32(bytes, offset + 4),
    readU32(bytes, offset + 8),
    readU32(bytes, offset + 12),
  ];
  let position = 0;
  return {
    read(count) {
      if (count === 0) return 0;
      const wordIndex = position >>> 5;
      const bitIndex = position & 31;
      let value = words[wordIndex] >>> bitIndex;
      if (bitIndex + count > 32) {
        value |= words[wordIndex + 1] << (32 - bitIndex);
      }
      position += count;
      return value & ((1 << count) - 1);
    },
  };
}

const MODE_INFO = [
  { subsets: 3, partitionBits: 4, colorBits: 4, alphaBits: 0, endpointPbits: true, sharedPbits: false, indexBits: 3, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
  { subsets: 2, partitionBits: 6, colorBits: 6, alphaBits: 0, endpointPbits: false, sharedPbits: true, indexBits: 3, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
  { subsets: 3, partitionBits: 6, colorBits: 5, alphaBits: 0, endpointPbits: false, sharedPbits: false, indexBits: 2, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
  { subsets: 2, partitionBits: 6, colorBits: 7, alphaBits: 0, endpointPbits: true, sharedPbits: false, indexBits: 2, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
  { subsets: 1, partitionBits: 0, colorBits: 5, alphaBits: 6, endpointPbits: false, sharedPbits: false, indexBits: 2, secondaryBits: 3, rotationBits: 2, indexSelectionBits: 1 },
  { subsets: 1, partitionBits: 0, colorBits: 7, alphaBits: 8, endpointPbits: false, sharedPbits: false, indexBits: 2, secondaryBits: 2, rotationBits: 2, indexSelectionBits: 0 },
  { subsets: 1, partitionBits: 0, colorBits: 7, alphaBits: 7, endpointPbits: true, sharedPbits: false, indexBits: 4, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
  { subsets: 2, partitionBits: 6, colorBits: 5, alphaBits: 5, endpointPbits: true, sharedPbits: false, indexBits: 2, secondaryBits: 0, rotationBits: 0, indexSelectionBits: 0 },
];

const WEIGHTS = [
  null,
  null,
  [0, 21, 43, 64],
  [0, 9, 18, 27, 37, 46, 55, 64],
  [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64],
];

/**
 * @param {number} first First endpoint value.
 * @param {number} second Second endpoint value.
 * @param {number[]} weights Interpolation weights.
 * @param {number} index Palette index.
 * @returns {number} Interpolated 8-bit component.
 */
function interpolate(first, second, weights, index) {
  return ((64 - weights[index]) * first + weights[index] * second + 32) >> 6;
}

/**
 * @param {number} subsets Number of subsets.
 * @param {number} partition Partition index.
 * @param {number} pixel Pixel index inside the 4x4 block.
 * @returns {number} Subset index.
 */
function subsetOf(subsets, partition, pixel) {
  if (subsets === 1) return 0;
  const table = subsets === 3 ? PARTITION_TABLE_3 : PARTITION_TABLE_2;
  return table[partition].charCodeAt(pixel) - 48;
}

/**
 * @param {number} subsets Number of subsets.
 * @param {number} partition Partition index.
 * @param {number} subset Subset index.
 * @returns {number} Anchor pixel index.
 */
function anchorOf(subsets, partition, subset) {
  if (subset === 0) return 0;
  if (subsets === 2) return ANCHOR_TABLE_2[partition];
  return subset === 1 ? ANCHOR_TABLE_3A[partition] : ANCHOR_TABLE_3B[partition];
}

/**
 * Decode one 16-byte BC7 block into the RGBA output.
 *
 * @param {Uint8Array} bytes DDS bytes.
 * @param {number} offset Block offset.
 * @param {Uint8Array} out RGBA output.
 * @param {number} width Output width.
 * @param {number} height Output height.
 * @param {number} blockX Block column.
 * @param {number} blockY Block row.
 * @returns {void}
 */
export function decodeBc7Block(bytes, offset, out, width, height, blockX, blockY) {
  const reader = createBitReader(bytes, offset);
  let mode = 0;
  while (mode < 8 && reader.read(1) === 0) mode += 1;
  if (mode === 8) return;

  const info = MODE_INFO[mode];
  const partition = info.partitionBits === 0 ? 0 : reader.read(info.partitionBits);
  if (partition >= PARTITION_COUNTS[mode]) return;

  let rotation = 0;
  let indexSelection = 0;
  if (info.rotationBits > 0) rotation = reader.read(info.rotationBits);
  if (info.indexSelectionBits > 0) indexSelection = reader.read(info.indexSelectionBits);

  const endpointCount = info.subsets * 2;
  const endpoints = Array.from({ length: endpointCount }, () => [0, 0, 0, 0]);
  for (let channel = 0; channel < 3; channel += 1) {
    for (let endpoint = 0; endpoint < endpointCount; endpoint += 1) {
      endpoints[endpoint][channel] = reader.read(info.colorBits);
    }
  }
  if (info.alphaBits > 0) {
    for (let endpoint = 0; endpoint < endpointCount; endpoint += 1) {
      endpoints[endpoint][3] = reader.read(info.alphaBits);
    }
  }

  const hasPbits = info.endpointPbits || info.sharedPbits;
  if (hasPbits) {
    for (const endpoint of endpoints) {
      for (let channel = 0; channel < 4; channel += 1) endpoint[channel] <<= 1;
    }
    if (info.sharedPbits) {
      const pbit0 = reader.read(1);
      const pbit1 = reader.read(1);
      for (let endpoint = 0; endpoint < 2; endpoint += 1) {
        for (let channel = 0; channel < 3; channel += 1) endpoints[endpoint][channel] |= pbit0;
      }
      for (let endpoint = 2; endpoint < 4; endpoint += 1) {
        for (let channel = 0; channel < 3; channel += 1) endpoints[endpoint][channel] |= pbit1;
      }
    } else {
      for (const endpoint of endpoints) {
        const pbit = reader.read(1);
        for (let channel = 0; channel < 4; channel += 1) endpoint[channel] |= pbit;
      }
    }
  }

  const colorPrecision = info.colorBits + (hasPbits ? 1 : 0);
  const alphaPrecision = info.alphaBits + (info.endpointPbits ? 1 : 0);
  for (const endpoint of endpoints) {
    for (let channel = 0; channel < 3; channel += 1) {
      let value = endpoint[channel] << (8 - colorPrecision);
      value |= value >> colorPrecision;
      endpoint[channel] = value;
    }
    if (info.alphaBits > 0) {
      let value = endpoint[3] << (8 - alphaPrecision);
      value |= value >> alphaPrecision;
      endpoint[3] = value;
    } else {
      endpoint[3] = 255;
    }
  }

  const primaryIndices = new Uint8Array(16);
  const secondaryIndices = new Uint8Array(16);
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const subset = subsetOf(info.subsets, partition, pixel);
    const bits = info.indexBits - (pixel === anchorOf(info.subsets, partition, subset) ? 1 : 0);
    primaryIndices[pixel] = reader.read(bits);
  }
  if (info.secondaryBits > 0) {
    for (let pixel = 0; pixel < 16; pixel += 1) {
      secondaryIndices[pixel] = reader.read(info.secondaryBits - (pixel === 0 ? 1 : 0));
    }
  }

  const primaryWeights = WEIGHTS[info.indexBits];
  const secondaryWeights = info.secondaryBits > 0 ? WEIGHTS[info.secondaryBits] : null;
  for (let pixel = 0; pixel < 16; pixel += 1) {
    const subset = subsetOf(info.subsets, partition, pixel);
    const first = endpoints[subset * 2];
    const second = endpoints[subset * 2 + 1];
    const primary = primaryIndices[pixel];
    const secondary = secondaryIndices[pixel];
    let colorIndex = primary;
    let colorWeights = primaryWeights;
    let alphaIndex = primary;
    let alphaWeights = primaryWeights;
    if (info.secondaryBits > 0) {
      if (indexSelection === 1) {
        colorIndex = secondary;
        colorWeights = secondaryWeights;
        alphaIndex = primary;
        alphaWeights = primaryWeights;
      } else {
        alphaIndex = secondary;
        alphaWeights = secondaryWeights;
      }
    }
    let red = interpolate(first[0], second[0], colorWeights, colorIndex);
    let green = interpolate(first[1], second[1], colorWeights, colorIndex);
    let blue = interpolate(first[2], second[2], colorWeights, colorIndex);
    let alpha = info.alphaBits > 0
      ? interpolate(first[3], second[3], alphaWeights, alphaIndex)
      : 255;
    if (rotation === 1) [alpha, red] = [red, alpha];
    else if (rotation === 2) [alpha, green] = [green, alpha];
    else if (rotation === 3) [alpha, blue] = [blue, alpha];

    const x = blockX * 4 + (pixel & 3);
    const y = blockY * 4 + (pixel >> 2);
    if (x >= width || y >= height) continue;
    const target = (y * width + x) * 4;
    out[target] = red;
    out[target + 1] = green;
    out[target + 2] = blue;
    out[target + 3] = alpha;
  }
}
