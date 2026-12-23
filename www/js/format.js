// How things are worded and formatted on screen.

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const num = (n) => String(Number((Number(n) || 0).toFixed(2)));

// "20 × 20 kg", "12 reps", "45 sec"
export function targetLabel(step, unit) {
  if (step.timed) return `${num(step.reps)} sec`;
  if (step.weight > 0) return `${num(step.reps)} × ${num(step.weight)} ${unit}`;
  return `${num(step.reps)} reps`;
}

// "3×10", "3×45s"
export const exSummary = (ex) => `${num(ex.sets)}×${num(ex.reps)}${ex.timed ? 's' : ''}`;

export function clock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// Rounded to 5 minutes: an estimate should not pretend to be exact.
export const roughMinutes = (seconds) => Math.max(5, Math.round(seconds / 300) * 5);

export function niceDate(ts, now = new Date()) {
  const d = new Date(ts);
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export const bigNumber = (n) => Math.round(n).toLocaleString();

// For things that just happened: "Just now", "25 min ago", "3 h ago", then dates.
export function ago(ts, now = Date.now()) {
  const minutes = Math.floor((now - new Date(ts).getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60 && new Date(ts).toDateString() === new Date(now).toDateString()) return `${Math.floor(minutes / 60)} h ago`;
  return niceDate(ts, new Date(now));
}
