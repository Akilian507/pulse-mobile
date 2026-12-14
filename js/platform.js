export function isNative() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

export function platform() {
  return window.Capacitor?.getPlatform?.() || (isNative() ? 'native' : 'web');
}

export async function tryPlugin(name, fn, fallback = null) {
  try {
    const plugin = window.Capacitor?.Plugins?.[name];
    if (!plugin) return fallback;
    return await fn(plugin);
  } catch {
    return fallback;
  }
}
