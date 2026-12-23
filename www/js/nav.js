// Screen navigation. Each screen is a function (params, ctx) -> DOM node.
//
// The app keeps its own stack of screens and mirrors it into the browser
// history, so the phone's back button works like in any app. If the browser
// refuses history changes, the on-screen back arrows still work.

import { state } from './store.js';
import { buzz } from './dom.js';

const HOME = { name: 'home', params: {} };
const WORKOUT = { name: 'workout', params: {} };

const views = {};
let stack = [HOME];
let cleanups = [];

export function registerViews(map) {
  Object.assign(views, map);
}

const top = () => stack[stack.length - 1];

function pushHistory() {
  try {
    history.pushState({ i: stack.length - 1 }, '');
  } catch {
    /* history unavailable: the in-app stack carries on alone */
  }
}

function historyIndex() {
  try {
    return history.state?.i ?? null;
  } catch {
    return null;
  }
}

// A workout in progress owns the screen until it is finished or ended.
function guard(route) {
  if (state.session) return WORKOUT;
  if (route.name === 'workout' || !views[route.name]) return HOME;
  return route;
}

let shown = null;

// If a screen fails to draw, say so and offer a way out instead of leaving a
// blank page. The details are shown small so they can be passed on.
function errorScreen(error) {
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const screen = el('div', 'screen error-screen');
  const restart = el('button', 'btn btn-primary', 'Back to the start');
  restart.type = 'button';
  restart.addEventListener('click', () => {
    stack = [HOME];
    show('fade');
  });
  screen.append(
    el('h1', '', 'Something went wrong on this screen.'),
    el('p', 'muted', 'Your workouts are safe. Going back to the start usually fixes it.'),
    restart,
    el('p', 'hint error-detail', String(error?.stack || error).split('\n').slice(0, 3).join(' · ')));
  return screen;
}

// motion: how the new screen arrives ('forward', 'back', 'fade' or none).
function show(motion) {
  const route = guard(top());
  shown = route.name;
  for (const fn of cleanups) {
    try {
      fn();
    } catch {
      /* a screen failing to tidy up must not block the next one */
    }
  }
  cleanups = [];
  document.querySelectorAll('.overlay[data-transient]').forEach((n) => n.remove());
  const ctx = { onCleanup: (fn) => cleanups.push(fn) };
  let screen;
  try {
    screen = views[route.name](route.params || {}, ctx);
  } catch (error) {
    console.error(error);
    screen = errorScreen(error);
  }
  if (motion && screen.classList) screen.classList.add(`enter-${motion}`);
  document.getElementById('app').replaceChildren(screen);
}

export function go(name, params = {}) {
  stack.push({ name, params });
  pushHistory();
  show('forward');
  window.scrollTo(0, 0);
}

export function replace(name, params = {}) {
  const sameScreen = top().name === name;
  stack[stack.length - 1] = { name, params };
  show(sameScreen ? undefined : 'fade');
  window.scrollTo(0, 0);
}

export function back() {
  if (stack.length <= 1) return replace('home');
  if (historyIndex() === stack.length - 1) return history.back(); // popstate does the rest
  stack.pop();
  show('back');
  window.scrollTo(0, 0);
}

// Back to the first screen with nothing behind it (after finishing a workout,
// choosing a plan, erasing everything).
export function goHome() {
  stack = [HOME];
  show('fade');
  window.scrollTo(0, 0);
}

// Redraw, but only if that screen is still the one showing. For code that
// finishes later (after a request): the user may have moved on meanwhile.
export function refreshIf(name) {
  if (shown === name) refresh();
}

// Redraw the current screen in place (after data changed).
export function refresh() {
  const y = window.scrollY;
  show();
  window.scrollTo(0, y);
}

// For a screen that cannot render (e.g. its workout was deleted).
export function redirect(name, params = {}) {
  queueMicrotask(() => replace(name, params));
  return document.createElement('div');
}

// What the phone's back button should do, decided here rather than by the
// browser's own history (the installed Android app calls this). Returns true
// if the app dealt with it, false if there is nothing left to go back to.
function hardwareBack() {
  const sheets = [...document.querySelectorAll('.overlay')];
  const top = sheets[sheets.length - 1];
  if (top) {
    top.click(); // same as tapping outside: closes it, unless it is a wall
    return true;
  }
  if (state.session) return true; // nothing leaves a workout but finishing or ending it
  if (stack.length <= 1) return false;
  back(); // the same path as the on-screen arrow, so the two never disagree
  return true;
}

// Swipe in from the left edge to go back, as on most phones. The back arrow
// on each screen does the same thing for anyone who prefers to tap.
function watchEdgeSwipe() {
  let from = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    from = e.touches.length === 1 && t.clientX < 28 ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!from) return;
    const t = e.changedTouches[0];
    const across = t.clientX - from.x;
    const drift = Math.abs(t.clientY - from.y);
    from = null;
    if (across < 70 || drift > 50) return;
    if (state.session || stack.length <= 1 || document.querySelector('.overlay')) return;
    buzz();
    back();
  }, { passive: true });
}

export function start() {
  window.gymTimeBack = hardwareBack;
  watchEdgeSwipe();
  window.addEventListener('popstate', (e) => {
    if (state.session) {
      // Back does nothing during a workout: put the entry straight back.
      pushHistory();
      if (shown !== 'workout') show();
      return;
    }
    const i = e.state?.i;
    // Back always means "one screen back in the app". Browser history is only
    // the messenger: if it has drifted from the app's own stack (it can, after
    // jumping home), trust the stack.
    if (Number.isInteger(i) && i >= 0 && i < stack.length - 1) stack.length = i + 1;
    else if (stack.length > 1) stack.pop();
    show('back');
    window.scrollTo(0, 0);
  });

  try {
    history.replaceState({ i: 0 }, '');
  } catch {
    /* fine without it */
  }
  if (state.session) pushHistory(); // something for the back button to bounce off
  show();
}
