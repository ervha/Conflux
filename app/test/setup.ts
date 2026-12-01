import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
}

if (typeof globalThis.DOMMatrixReadOnly === 'undefined') {
  class PolyfillDOMMatrixReadOnly {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;
    m11 = 1;
    m12 = 0;
    m21 = 0;
    m22 = 1;
    m41 = 0;
    m42 = 0;
    constructor(init?: string | number[]) {
      if (Array.isArray(init) && init.length >= 6) {
        this.a = this.m11 = init[0] ?? 1;
        this.b = this.m12 = init[1] ?? 0;
        this.c = this.m21 = init[2] ?? 0;
        this.d = this.m22 = init[3] ?? 1;
        this.e = this.m41 = init[4] ?? 0;
        this.f = this.m42 = init[5] ?? 0;
      }
    }
  }
  globalThis.DOMMatrixReadOnly = PolyfillDOMMatrixReadOnly as unknown as typeof DOMMatrixReadOnly;
}

if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = globalThis.DOMMatrixReadOnly as unknown as typeof DOMMatrix;
}

if (typeof Element !== 'undefined') {
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
}

if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

beforeEach(() => {
  if (typeof window !== 'undefined') window.localStorage.setItem('conflux.editor-tour.seen', '1');
});

afterEach(() => {
  cleanup();
});
