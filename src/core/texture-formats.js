/**
 * Standalone texture formats rendered by the texture preview.
 *
 * Kept separate from the model formats so the 3D viewer's format normalization
 * and material pipeline never receive a texture id.
 */

/**
 * @typedef {{
 *   id: string,
 *   format: 'tga' | 'dds' | 'exr' | 'hdr' | 'png' | 'jpeg' | 'webp' | 'bmp' | 'tiff',
 *   extensions: readonly string[],
 *   titleKey: string,
 *   badgeKey: string,
 *   label: string,
 * }} TextureFormatDefinition
 */

/** @type {Readonly<Record<string, TextureFormatDefinition>>} */
export const TEXTURE_FORMATS = Object.freeze({
  png: Object.freeze({
    id: 'dsh-3d-viewer/png',
    format: 'png',
    extensions: Object.freeze(['png']),
    titleKey: 'pngRendererTitle',
    badgeKey: 'pngBadge',
    label: 'PNG',
  }),
  jpeg: Object.freeze({
    id: 'dsh-3d-viewer/jpeg',
    format: 'jpeg',
    extensions: Object.freeze(['jpg', 'jpeg']),
    titleKey: 'jpegRendererTitle',
    badgeKey: 'jpegBadge',
    label: 'JPEG',
  }),
  webp: Object.freeze({
    id: 'dsh-3d-viewer/webp',
    format: 'webp',
    extensions: Object.freeze(['webp']),
    titleKey: 'webpRendererTitle',
    badgeKey: 'webpBadge',
    label: 'WebP',
  }),
  bmp: Object.freeze({
    id: 'dsh-3d-viewer/bmp',
    format: 'bmp',
    extensions: Object.freeze(['bmp']),
    titleKey: 'bmpRendererTitle',
    badgeKey: 'bmpBadge',
    label: 'BMP',
  }),
  tga: Object.freeze({
    id: 'dsh-3d-viewer/tga',
    format: 'tga',
    extensions: Object.freeze(['tga']),
    titleKey: 'tgaRendererTitle',
    badgeKey: 'tgaBadge',
    label: 'TGA',
  }),
  dds: Object.freeze({
    id: 'dsh-3d-viewer/dds',
    format: 'dds',
    extensions: Object.freeze(['dds']),
    titleKey: 'ddsRendererTitle',
    badgeKey: 'ddsBadge',
    label: 'DDS',
  }),
  exr: Object.freeze({
    id: 'dsh-3d-viewer/exr',
    format: 'exr',
    extensions: Object.freeze(['exr']),
    titleKey: 'exrRendererTitle',
    badgeKey: 'exrBadge',
    label: 'EXR',
  }),
  hdr: Object.freeze({
    id: 'dsh-3d-viewer/hdr',
    format: 'hdr',
    extensions: Object.freeze(['hdr']),
    titleKey: 'hdrRendererTitle',
    badgeKey: 'hdrBadge',
    label: 'HDR',
  }),
  tiff: Object.freeze({
    id: 'dsh-3d-viewer/tiff',
    format: 'tiff',
    extensions: Object.freeze(['tif', 'tiff']),
    titleKey: 'tiffRendererTitle',
    badgeKey: 'tiffBadge',
    label: 'TIFF',
  }),
});

/** Registration order in the sidebar preview list. */
const TEXTURE_FORMAT_IDS = Object.freeze(Object.keys(TEXTURE_FORMATS));

/** Extension-to-format index shared by loaders and header validation. */
const TEXTURE_FORMAT_BY_EXTENSION = new Map();
for (const entry of Object.values(TEXTURE_FORMATS)) {
  for (const extension of entry.extensions) {
    TEXTURE_FORMAT_BY_EXTENSION.set(extension, entry.format);
  }
}

/**
 * Resolve a known texture format from a file name, path, or URL.
 *
 * @param {unknown} value Path-like value.
 * @returns {'tga' | 'dds' | 'exr' | 'hdr' | 'png' | 'jpeg' | 'webp' | 'bmp' | 'tiff' | null} Texture format.
 */
export function textureFormatFromPath(value) {
  if (typeof value !== 'string') return null;
  const suffix = value.search(/[?#]/u);
  const clean = (suffix === -1 ? value : value.slice(0, suffix)).toLowerCase();
  const extension = clean.slice(clean.lastIndexOf('.') + 1);
  return TEXTURE_FORMAT_BY_EXTENSION.get(extension) ?? null;
}

/** @type {readonly TextureFormatDefinition[]} */
export const TEXTURE_FORMAT_ENTRIES = Object.freeze(
  TEXTURE_FORMAT_IDS.map((id) => TEXTURE_FORMATS[id]),
);

/** MIME types for formats the browser decodes into an ImageBitmap. */
const RASTER_MIME_TYPES = Object.freeze({
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  bmp: 'image/bmp',
});

/**
 * Whether a texture format is decoded natively by the browser.
 *
 * @param {unknown} format Texture format.
 * @returns {boolean} True for PNG, JPEG, WebP, and BMP.
 */
export function isRasterTextureFormat(format) {
  return typeof format === 'string' && Object.hasOwn(RASTER_MIME_TYPES, format);
}

/**
 * Resolve the MIME type of a browser-decoded raster format.
 *
 * @param {'png' | 'jpeg' | 'webp' | 'bmp'} format Raster format.
 * @returns {string} Image MIME type.
 */
export function rasterMimeType(format) {
  return RASTER_MIME_TYPES[format];
}
