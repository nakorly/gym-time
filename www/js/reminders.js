// "Is it gym time?", asked by the phone itself on the days you planned to go.
// Only in the installed app: a web page cannot schedule notifications.

import { state, workoutById, isRunnable } from './store.js';
import { isNative } from './native.js';

const plugin = (method, options = {}) => window.Capacitor.nativePromise('LocalNotifications', method, options);

// The notifications plugin counts weekdays from Sunday = 1; the app's week
// starts on Monday = 0.
export const pluginWeekday = (dayIndex) => ((dayIndex + 1) % 7) + 1;

// What should be scheduled right now, given the plan and the settings.
export function plannedReminders(settings = state.settings, week = state.week) {
  if (!settings.reminders) return [];
  const [hour, minute] = String(settings.reminderTime || '18:00').split(':').map(Number);
  return week
    .map((id, day) => {
      const workout = workoutById(id);
      if (!isRunnable(workout)) return null;
      return {
        id: 100 + day,
        title: 'Is it gym time?',
        body: `${workout.name} is on your plan today.`,
        schedule: { on: { weekday: pluginWeekday(day), hour, minute }, allowWhileIdle: true },
        isExactNotification: false, // a few minutes either way is fine; "exact" would need another permission screen
      };
    })
    .filter(Boolean);
}

// Replace whatever is scheduled with what the plan says now.
// Resolves 'ok', 'off', 'denied' (notifications are blocked) or 'unsupported'.
export async function scheduleReminders() {
  if (!isNative()) return 'unsupported';
  try {
    const pending = (await plugin('getPending'))?.notifications ?? [];
    if (pending.length) await plugin('cancel', { notifications: pending.map((n) => ({ id: n.id })) });
    const notifications = plannedReminders();
    if (!notifications.length) return 'off';
    await plugin('schedule', { notifications }); // asks for permission the first time
    return 'ok';
  } catch {
    return 'denied';
  }
}

// Keep reminders in step with the plan: when the app opens and when it is put away.
export function watchReminders() {
  if (!isNative()) return;
  scheduleReminders();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') scheduleReminders();
  });
}
