import assert from 'node:assert/strict';
import {
  acquireCachedPreview,
  clearTexturePreviewCache,
  getCachedPreview,
  previewCacheBudget,
  previewCacheKey,
  releaseCachedPreview,
  setCachedPreview,
} from '../../src/ui/texture/texture-preview-cache.js';

const image = (bytes) => ({ data: { byteLength: bytes } });
const key = (name, maxDimension = 4096) => previewCacheKey(
  `dsh-resource://file/session/s/C:/workspace/${name}`,
  1,
  'exr',
  maxDimension,
);

assert.equal(previewCacheBudget({ deviceMemory: 4 }), 64 * 1024 * 1024);
assert.equal(previewCacheBudget({ deviceMemory: 8 }), 128 * 1024 * 1024);

const a = { image: image(4), width: 1, height: 1, bits: 16 };
const b = { image: image(4), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('a.exr'), a), true);
assert.equal(setCachedPreview(key('b.exr'), b), true);
assert.equal(getCachedPreview(key('a.exr')), a);
assert.equal(getCachedPreview(key('b.exr')), b);
const limitedPreview = { image: image(4), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('resolution.exr', 4096), limitedPreview), true);
assert.equal(
  getCachedPreview(key('resolution.exr', 2048)),
  null,
  'the effective resolution limit must be part of the preview cache key',
);
assert.equal(getCachedPreview(key('resolution.exr', 4096)), limitedPreview);

const oversized = { image: image(256 * 1024 * 1024 + 1), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('huge.exr'), oversized), false);
assert.equal(getCachedPreview(key('huge.exr')), null);

assert.equal(
  setCachedPreview(key('missing-image.exr'), { image: undefined, width: 1, height: 1, bits: 16 }),
  false,
  'a missing ImageData must not poison the cache',
);

for (let index = 0; index < 5; index += 1) {
  setCachedPreview(key(`evict-${index}.exr`), {
    image: image(4),
    width: 1,
    height: 1,
    bits: 16,
  });
}
assert.equal(getCachedPreview(key('evict-0.exr')), null, 'the oldest entry is evicted');
assert.notEqual(getCachedPreview(key('evict-4.exr')), null);

let disposed = 0;
const leased = {
  image: image(4),
  width: 1,
  height: 1,
  bits: 16,
  dispose() {
    disposed += 1;
  },
};
assert.equal(setCachedPreview(key('leased.exr'), leased), true);
const firstLease = acquireCachedPreview(key('leased.exr'));
const secondLease = acquireCachedPreview(key('leased.exr'));
assert.equal(firstLease, leased);
assert.equal(secondLease, leased);
setCachedPreview(key('leased.exr'), {
  image: image(4),
  width: 1,
  height: 1,
  bits: 16,
});
assert.equal(disposed, 0, 'eviction must not close a leased bitmap');
releaseCachedPreview(firstLease);
assert.equal(disposed, 0, 'a second viewer still holds the bitmap');
releaseCachedPreview(secondLease);
assert.equal(disposed, 1, 'the last lease releases the evicted bitmap');

let clearedDisposed = 0;
const cleared = {
  image: image(4),
  width: 1,
  height: 1,
  bits: 16,
  dispose() {
    clearedDisposed += 1;
  },
};
setCachedPreview(key('cleared.exr'), cleared);
const clearedLease = acquireCachedPreview(key('cleared.exr'));
clearTexturePreviewCache();
assert.equal(clearedDisposed, 0, 'clearing the cache must not close a leased bitmap');
assert.equal(getCachedPreview(key('evict-4.exr')), null, 'cache cleanup clears every entry');
releaseCachedPreview(clearedLease);
assert.equal(clearedDisposed, 1);

const disabledPreview = { image: image(1024), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('disabled.exr'), disabledPreview, 0), false);
assert.equal(getCachedPreview(key('disabled.exr'), 0), null);
const smallBudgetPreview = { image: image(1024), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('budget.exr'), smallBudgetPreview, 512), false);
const exactBudgetPreview = { image: image(1024), width: 1, height: 1, bits: 16 };
assert.equal(setCachedPreview(key('exact.exr'), exactBudgetPreview, 1024), true);
assert.equal(acquireCachedPreview(key('exact.exr'), 512), null);

console.log('Texture preview cache verified:', {
  highBudget: previewCacheBudget({ deviceMemory: 8 }),
  lowBudget: previewCacheBudget({ deviceMemory: 4 }),
});
