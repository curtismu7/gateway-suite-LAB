import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

// The Real-or-mock modal remembers a dismissal per mode in sessionStorage; start every test with none.
afterEach(() => { try { sessionStorage.clear(); localStorage.clear(); window.location.hash = ""; } catch { /* blocked */ } });

// React Flow measures the DOM; jsdom has no layout, so give it the few browser APIs it reads.
class RO { observe() {} unobserve() {} disconnect() {} }
globalThis.ResizeObserver = globalThis.ResizeObserver || RO;
globalThis.DOMMatrixReadOnly = globalThis.DOMMatrixReadOnly || class { constructor() { this.m22 = 1; } };
Object.defineProperties(HTMLElement.prototype, {
  offsetWidth: { configurable: true, get() { return 200; } },
  offsetHeight: { configurable: true, get() { return 80; } },
});

if (typeof globalThis.localStorage?.clear !== "function") {
  const store = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
  });
}

if (typeof Element.prototype.scrollTo !== "function") {
  Element.prototype.scrollTo = function () {};
}
