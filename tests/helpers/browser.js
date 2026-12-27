/**
 * Install the ProgressEvent shim required by Three's FileLoader under Node.
 *
 * @returns {void}
 */
export function installProgressEvent() {
  if (typeof globalThis.ProgressEvent !== 'undefined') return;
  globalThis.ProgressEvent = class ProgressEvent extends Event {
    constructor(type, init = {}) {
      super(type);
      this.lengthComputable = Boolean(init.lengthComputable);
      this.loaded = init.loaded ?? 0;
      this.total = init.total ?? 0;
    }
  };
}

/**
 * Install a minimal document.createElementNS('img') shim for ImageLoader tests.
 *
 * @returns {void}
 */
export function installImageElement() {
  globalThis.document = {
    createElementNS() {
      const listeners = new Map();
      return {
        complete: true,
        addEventListener(type, callback) {
          listeners.set(type, callback);
        },
        removeEventListener(type) {
          listeners.delete(type);
        },
        set src(value) {
          this._src = value;
          const callback = listeners.get('load');
          if (callback !== undefined) queueMicrotask(() => callback.call(this));
        },
        get src() {
          return this._src;
        },
      };
    },
  };
}
