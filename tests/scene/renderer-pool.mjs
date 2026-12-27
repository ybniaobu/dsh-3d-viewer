import assert from 'node:assert/strict';
import { RendererPool, configureViewerRenderer } from '../../src/scene/renderer-pool.js';

/** A renderer stand-in that records the pool's lifecycle calls. */
function fakeRenderer() {
  return {
    calls: { removed: 0, disposed: 0, lost: 0, renderTargets: 0 },
    contextLost: false,
    shadowMap: {},
    domElement: {
      remove() {
        this.calls.removed += 1;
      },
      listeners: new Map(),
      addEventListener(type, callback) {
        this.listeners.set(type, callback);
      },
      removeEventListener(type) {
        this.listeners.delete(type);
      },
      dispatch(type) {
        this.listeners.get(type)?.({ preventDefault() {} });
      },
      calls: null,
    },
    getContext() {
      const renderer = this;
      return {
        isContextLost() {
          return renderer.contextLost;
        },
      };
    },
    setRenderTarget() {
      this.calls.renderTargets += 1;
    },
    dispose() {
      this.calls.disposed += 1;
    },
    forceContextLoss() {
      this.calls.lost += 1;
    },
    setClearColor() {},
  };
}

const configured = fakeRenderer();
configureViewerRenderer(configured);
assert.equal(configured.shadowMap.autoUpdate, false, 'shadow maps should be cached between scene changes');
assert.equal(configured.shadowMap.needsUpdate, true, 'the next frame must build the initial shadow map');

const created = [];
const pool = new RendererPool(() => {
  const renderer = fakeRenderer();
  renderer.domElement.calls = renderer.calls;
  created.push(renderer);
  return renderer;
}, 1);

const first = pool.acquire();
const second = pool.acquire();
assert.equal(created.length, 2);
assert.notEqual(first, second);
assert.equal(first.inUse, true);

const cachedTarget = {
  disposed: 0,
  dispose() {
    this.disposed += 1;
  },
};
first.environment.targets.set('nature', cachedTarget);
let retainedDisposed = 0;
first.postprocessing.material = {
  dispose() {
    retainedDisposed += 1;
  },
};
first.postprocessing.blueNoise = {
  dispose() {
    retainedDisposed += 1;
  },
};

pool.release(first);
assert.equal(first.inUse, false);
assert.equal(first.renderer.calls.removed, 1);
assert.equal(first.renderer.calls.renderTargets, 1);

const reused = pool.acquire();
assert.equal(reused, first, 'the most recently released renderer is reused');
assert.equal(created.length, 2);

pool.release(reused);
pool.release(second);
assert.equal(reused.renderer.calls.disposed, 1, 'the oldest idle renderer is trimmed');
assert.equal(reused.renderer.calls.lost, 1);
assert.equal(cachedTarget.disposed, 1, 'its PMREM cache is disposed with it');
assert.equal(retainedDisposed, 2, 'its retained output material and blue noise are disposed with it');
assert.equal(reused.environment.disposed, true);
assert.equal(second.renderer.calls.disposed, 0, 'the remaining idle renderer stays warm');

pool.dispose();
assert.equal(second.renderer.calls.disposed, 1);
assert.equal(pool.entries.size, 0);

const contextPool = new RendererPool(() => {
  const renderer = fakeRenderer();
  renderer.domElement.calls = renderer.calls;
  return renderer;
}, 1);
const lostWhileIdle = contextPool.acquire();
contextPool.release(lostWhileIdle);
lostWhileIdle.renderer.contextLost = true;
const replacement = contextPool.acquire();
assert.notEqual(replacement, lostWhileIdle, 'a context-lost idle renderer is not reused');
assert.equal(lostWhileIdle.renderer.calls.disposed, 1);
assert.equal(lostWhileIdle.renderer.calls.lost, 1);

const restoredWhileIdle = contextPool.acquire();
const idleTarget = {
  disposed: 0,
  dispose() {
    this.disposed += 1;
  },
};
restoredWhileIdle.environment.targets.set('nature', idleTarget);
contextPool.release(restoredWhileIdle);
restoredWhileIdle.renderer.contextLost = true;
restoredWhileIdle.renderer.domElement.dispatch('webglcontextlost');
assert.equal(idleTarget.disposed, 1, 'context loss invalidates the shared PMREM cache');
restoredWhileIdle.renderer.contextLost = false;
restoredWhileIdle.renderer.domElement.dispatch('webglcontextrestored');
const afterRestore = contextPool.acquire();
assert.notEqual(
  afterRestore,
  restoredWhileIdle,
  'an idle renderer must not be reused after its context was lost and restored',
);
assert.equal(restoredWhileIdle.renderer.calls.disposed, 1);
assert.equal(restoredWhileIdle.renderer.calls.lost, 1);
assert.equal(restoredWhileIdle.environment.targets.size, 0);
contextPool.dispose();

console.log('Renderer pool verified:', {
  created: created.length,
  reused: reused === first,
  idleAfterTrim: 1,
  contextLostDiscarded: replacement !== lostWhileIdle,
});
