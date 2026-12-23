// Where the app's online side lives.
//
// Leave these empty and Gym Time is a purely on-your-phone app: no sign-in,
// no Friends tab, nothing leaves the device.
//
// Fill them in (from the Supabase dashboard: Project Settings -> API) to turn
// on accounts, cloud backup, the friends feed and leaderboards. Both values
// are meant to be public; the database's own rules decide who can see what.
// Never put the "service_role" / secret key here.

const settings = {
  supabaseUrl: '',
  supabaseKey: '',
};

// Tests point the app at a local backend by setting this before it loads.
export const config = { ...settings, ...(globalThis.GYMTIME_CONFIG || {}) };
