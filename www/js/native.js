// The bridge to the phone itself.
//
// In the browser these all quietly do nothing (isNative() is false). Inside
// the installed app they reach the phone's own code, which can pin the phone,
// check a fingerprint, and work the music buttons:
//   Android: android/app/src/main/java/com/nakorly/gymtime/GymTimePlugin.java
//   iPhone:  ios/App/App/GymTimePlugin.swift

const bridge = () => (typeof window !== 'undefined' ? window.Capacitor : null);

export const isNative = () => !!bridge()?.isNativePlatform?.();

// 'android', 'ios' or 'web'. The two phones lock in different ways, so the
// wording on screen differs.
export const nativePlatform = () => bridge()?.getPlatform?.() ?? 'web';

async function call(method, options = {}) {
  if (!isNative()) return null;
  try {
    return (await bridge().nativePromise('GymTime', method, options)) ?? {};
  } catch {
    return null; // a native hiccup must never break a workout
  }
}

export const native = {
  // { pinned, canAuthenticate, playing, nowPlayingAccess, title?, artist? } or null
  status: () => call('status'),

  // Ask Android to pin the phone to Gym Time (it shows its own confirmation).
  pin: () => call('pin'),
  unpin: () => call('unpin'),
  openPinSettings: () => call('openPinSettings'),

  keepAwake: (on) => call('keepAwake', { on }),

  // Fingerprint, face or the phone's PIN / pattern. Resolves true or false.
  authenticate: async () => (await call('authenticate'))?.ok === true,

  // action: 'toggle' | 'next' | 'previous'
  media: (action) => call('media', { action }),
  openMusicApp: () => call('openMusicApp'),
  openNowPlayingSettings: () => call('openNowPlayingSettings'),

  shareFile: (name, text) => call('shareFile', { name, text }),
  // A picture, as base64 (no "data:" prefix), through the phone's share sheet.
  shareImage: (name, base64, title) => call('shareFile', { name, base64, mime: 'image/png', title }),

  // A tap you can feel. kind: 'light' | 'success'
  haptic: (kind) => call('haptic', { kind }),
};
