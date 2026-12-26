/**
 * This phone's localStorage, or undefined where the browser won't allow one.
 * With "Block all cookies" just reading `window.localStorage` throws, so a
 * default argument naming it throws before the function's own try can catch
 * it. Use this as the default instead.
 */
export function phoneStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}
