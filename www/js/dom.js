// Tiny DOM toolkit: h() builds elements, plus icons, sheets and toasts.
// Text always goes in as text nodes, so names typed by the user are safe.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set(['svg', 'path', 'circle', 'rect']);
const AS_PROPERTY = new Set(['value', 'checked', 'disabled', 'selected', 'textContent']);

export function h(tag, props, ...kids) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (AS_PROPERTY.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (kid) => {
    if (kid == null || kid === false || kid === '') return;
    if (Array.isArray(kid)) kid.forEach(add);
    else el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  };
  kids.forEach(add);
  return el;
}

const ICONS = {
  lock: [['rect', { x: 5, y: 11, width: 14, height: 10, rx: 2.5 }], ['path', { d: 'M8 11V7.5a4 4 0 0 1 8 0V11' }]],
  unlock: [['rect', { x: 5, y: 11, width: 14, height: 10, rx: 2.5 }], ['path', { d: 'M8 11V7.5a4 4 0 0 1 7.6-1.7' }]],
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
  chevron: [['path', { d: 'M9 6l6 6-6 6' }]],
  back: [['path', { d: 'M15 6l-6 6 6 6' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  minus: [['path', { d: 'M5 12h14' }]],
  x: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  up: [['path', { d: 'M6 15l6-6 6 6' }]],
  calendar: [['rect', { x: 4, y: 5, width: 16, height: 16, rx: 2.5 }], ['path', { d: 'M8 3v4M16 3v4M4 10h16' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7.5V12l3 2' }]],
  sliders: [['path', { d: 'M4 7h9M19 7h1M4 17h1M11 17h9' }], ['circle', { cx: 16, cy: 7, r: 2.5 }], ['circle', { cx: 8, cy: 17, r: 2.5 }]],
  spark: [['path', { d: 'M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9zM19 15.5v4M17 17.5h4' }]],
  undo: [['path', { d: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10h-4' }]],
  skip: [['path', { d: 'M6 5.5l9 6.5-9 6.5zM18.5 5.5v13' }]],
  prev: [['path', { d: 'M18 5.5L9 12l9 6.5zM5.5 5.5v13' }]],
  play: [['path', { d: 'M7.5 5l11 7-11 7z' }]],
  share: [['path', { d: 'M12 15V4M8 8l4-4 4 4M5 12v7h14v-7' }]],
  camera: [['path', { d: 'M4 8h3l1.5-2.5h7L17 8h3v11H4z' }], ['circle', { cx: 12, cy: 13, r: 3.5 }]],
  bolt: [['path', { d: 'M13 3L5 13.5h6L10 21l9-11.5h-6z' }]],
  users: [['circle', { cx: 9, cy: 8, r: 3.5 }], ['path', { d: 'M2.5 20c.6-3.5 3.2-5.5 6.5-5.5s5.9 2 6.5 5.5M15.5 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.8 3.1 2.6 3.5 5.2' }]],
  trophy: [['path', { d: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.5 20h7' }]],
  cloud: [['path', { d: 'M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 11a3.75 3.75 0 0 1-.5 7.5z' }]],
  pause: [['path', { d: 'M8 5v14M16 5v14' }]],
  trash: [['path', { d: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }]],
  music: [['path', { d: 'M9 17.5V6l10-2v11.5' }], ['circle', { cx: 6.5, cy: 17.5, r: 2.5 }], ['circle', { cx: 16.5, cy: 15.5, r: 2.5 }]],
  dumbbell: [['path', { d: 'M7.5 7.5v9M4.5 10v4M16.5 7.5v9M19.5 10v4M7.5 12h9' }]],
  list: [['path', { d: 'M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01' }]],
};

export function icon(name, size = 24) {
  return h(
    'svg',
    { class: 'icon', viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    (ICONS[name] || []).map(([tag, attrs]) => h(tag, attrs)),
  );
}

export const iconButton = (name, label, onclick, cls = '') =>
  h('button', { class: `icon-btn ${cls}`, type: 'button', 'aria-label': label, onclick }, icon(name, 22));

// Header with an optional back arrow.
export const topbar = (title, onBack, right) =>
  h('header', { class: 'topbar' }, onBack ? iconButton('back', 'Back', onBack) : h('span', { class: 'topbar-gap' }), h('h1', {}, title), right || h('span', { class: 'topbar-gap' }));

// A panel that slides up from the bottom. build(close) returns its content.
// It closes by tapping outside it or by dragging its handle down.
export function openSheet(build, { dismissable = true, full = false, onClose } = {}) {
  const overlay = h('div', { class: `overlay ${full ? 'overlay-full' : ''}`, 'data-transient': !full });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    overlay.remove();
    onClose?.();
  };
  const panel = h('div', { class: full ? 'fullpanel' : 'sheet', role: 'dialog', 'aria-modal': 'true' });
  if (dismissable && !full) panel.append(sheetHandle(panel, close));
  const content = build(close);
  [content].flat(Infinity).forEach((kid) => kid != null && kid !== false && panel.append(kid));
  overlay.append(panel);
  if (dismissable) {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
  }
  document.body.append(overlay);
  return close;
}

// The little bar at the top of a sheet: drag it down to put the sheet away.
function sheetHandle(panel, close) {
  const handle = h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }, h('span', {}));
  let startY = null;
  let pulled = 0;
  handle.addEventListener('pointerdown', (e) => {
    startY = e.clientY;
    handle.setPointerCapture?.(e.pointerId);
    panel.style.transition = 'none';
  });
  handle.addEventListener('pointermove', (e) => {
    if (startY == null) return;
    pulled = Math.max(0, e.clientY - startY);
    panel.style.transform = `translateY(${pulled}px)`;
  });
  const release = () => {
    if (startY == null) return;
    startY = null;
    if (pulled > 90) return close();
    pulled = 0;
    panel.style.transition = 'transform 0.2s ease';
    panel.style.transform = '';
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  return handle;
}

// A round badge with someone's initial, always the same colour for the same name.
const AVATAR_COLOURS = ['#1d4dff', '#7c3aed', '#be185d', '#b45309', '#047857', '#0e7490', '#b91c1c', '#4d5563'];
export function avatar(username, size = 36) {
  const name = String(username || '?');
  let sum = 0;
  for (const ch of name) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0;
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.44)}px;background:${AVATAR_COLOURS[sum % AVATAR_COLOURS.length]}` }, name[0].toUpperCase());
}

// Grey placeholder cards shown while something loads, so the screen does not jump.
export const skeleton = (rows = 3) =>
  h('div', { class: 'stack', role: 'status', 'aria-label': 'Loading' }, Array.from({ length: rows }, () => h('div', { class: 'skeleton' })));

// A tap you can feel: 'light' for ordinary taps, 'success' for a finished set.
// The installed app uses the phone's own haptics; browsers that can, vibrate.
export function buzz(kind = 'light') {
  try {
    const bridge = window.Capacitor;
    if (bridge?.isNativePlatform?.()) return void bridge.nativePromise('GymTime', 'haptic', { kind }).catch(() => {});
    navigator.vibrate?.(kind === 'success' ? 35 : 10);
  } catch {
    /* not available here */
  }
}

// Resolves to the `value` of the tapped option, or null if dismissed.
export function chooseSheet({ title, body, options }) {
  return new Promise((resolve) => {
    let result = null;
    openSheet(
      (close) => [
        h('h2', {}, title),
        body && h('p', { class: 'muted' }, body),
        h(
          'div',
          { class: 'stack' },
          options.map((o) =>
            h(
              'button',
              {
                class: `btn ${o.kind || 'btn-quiet'}`,
                type: 'button',
                onclick: () => {
                  result = o.value;
                  close();
                },
              },
              o.label,
            ),
          ),
        ),
      ],
      { onClose: () => resolve(result) },
    );
  });
}

let toastTimer = null;
export function toast(message) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = h('div', { class: 'toast', role: 'status' });
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

export const toggle = (checked, onchange, label) =>
  h('button', { class: `switch ${checked ? 'on' : ''}`, type: 'button', role: 'switch', 'aria-checked': String(!!checked), 'aria-label': label, onclick: onchange }, h('span', { class: 'switch-knob' }));
