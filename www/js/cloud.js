// Everything the app says to the server, in one place.
//
// The server is a Supabase project (see backend/schema.sql). Each function
// here is one request; the rest of the app never talks to Supabase directly.
// Functions throw an Error with a message fit to show the user.

import { config } from './config.js';

export const cloudEnabled = () => !!(config.supabaseUrl && config.supabaseKey);

export const MAX_VIDEO_MB = 50;

const KG_PER_LB = 0.45359237;
export const toKg = (weight, unit) => Math.round(weight * (unit === 'lb' ? KG_PER_LB : 1) * 100) / 100;
export const fromKg = (kg, unit) => (unit === 'lb' ? Math.round((kg / KG_PER_LB) * 2) / 2 : Math.round(kg * 100) / 100);

// The Supabase library is only downloaded once an account feature is used.
let clientPromise = null;
function client() {
  clientPromise ??= new Promise((resolve, reject) => {
    const ready = () =>
      resolve(
        window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'gymtime:auth' },
        }),
      );
    if (window.supabase?.createClient) return ready();
    const script = document.createElement('script');
    script.src = 'vendor/supabase.js';
    script.onload = ready;
    script.onerror = () => {
      clientPromise = null;
      reject(new Error('Could not load. Check your connection.'));
    };
    document.head.append(script);
  });
  return clientPromise;
}

// Turn a server error into something a person can act on.
function check({ data, error }, messages = {}) {
  if (!error) return data;
  const known = messages[error.code] || messages[error.status];
  if (known) throw new Error(known);
  if (/fetch|network/i.test(error.message || '')) throw new Error('No connection. Try again in a moment.');
  throw new Error(error.message || 'Something went wrong.');
}

async function me() {
  const sb = await client();
  const { data } = await sb.auth.getSession(); // read from the phone, no request
  return data.session?.user ?? null;
}

async function requireMe() {
  const user = await me();
  if (!user) throw new Error('Sign in first.');
  return user;
}

export const cloud = {
  me,

  // --- signing in: email, then the 6-digit code from that email ---
  async sendCode(email) {
    const sb = await client();
    check(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }), {
      429: 'Too many tries. Wait a minute and try again.',
      over_email_send_rate_limit: 'Too many emails sent. Wait a minute and try again.',
    });
  },

  async verifyCode(email, code) {
    const sb = await client();
    const data = check(await sb.auth.verifyOtp({ email, token: code, type: 'email' }), {
      otp_expired: 'That code is wrong or has expired.',
      403: 'That code is wrong or has expired.',
    });
    return data.user;
  },

  async signOut() {
    const sb = await client();
    await sb.auth.signOut({ scope: 'local' });
  },

  async deleteAccount() {
    const sb = await client();
    const user = await requireMe();
    // Videos are files, not database rows, so they are removed by hand first.
    const files = check(await sb.storage.from('proof').list(user.id, { limit: 1000 }));
    if (files.length) check(await sb.storage.from('proof').remove(files.map((f) => `${user.id}/${f.name}`)));
    check(await sb.rpc('delete_account'));
    await sb.auth.signOut({ scope: 'local' });
  },

  // --- profile ---
  async profile() {
    const sb = await client();
    const user = await requireMe();
    return check(await sb.from('profiles').select('username, sharing').eq('id', user.id).maybeSingle());
  },

  async createProfile(username, sharing) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('profiles').insert({ id: user.id, username, sharing }), {
      23505: 'That name is taken. Try another.',
      23514: 'Use 3 to 20 letters, numbers or underscores.',
    });
  },

  async setSharing(sharing) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('profiles').update({ sharing }).eq('id', user.id));
  },

  // --- your data ---
  async saveWorkout(entry, unit) {
    const sb = await client();
    check(await sb.rpc('save_workout', { w: entry, unit }));
  },

  async removeWorkout(id) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('workouts').delete().eq('user_id', user.id).eq('id', id));
  },

  async saveBackup(data) {
    const sb = await client();
    const user = await requireMe();
    const stamp = new Date().toISOString();
    check(await sb.from('backups').upsert({ user_id: user.id, data, updated_at: stamp }));
    return stamp;
  },

  // When the account's copy was last written (by any phone), or null.
  async backupStamp() {
    const sb = await client();
    const user = await requireMe();
    return check(await sb.from('backups').select('updated_at').eq('user_id', user.id).maybeSingle())?.updated_at ?? null;
  },

  async loadBackup() {
    const sb = await client();
    const user = await requireMe();
    return check(await sb.from('backups').select('data, updated_at').eq('user_id', user.id).maybeSingle());
  },

  // --- friends ---
  async follow(username) {
    const sb = await client();
    const user = await requireMe();
    const name = username.trim().replace(/^@/, '').toLowerCase();
    const found = check(await sb.from('profiles').select('id, username').eq('username', name).maybeSingle());
    if (!found) throw new Error(`Nobody is called @${name}.`);
    if (found.id === user.id) throw new Error('That is you.');
    await cloud.followById(found.id);
    return found;
  },

  async followById(userId) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('follows').upsert({ follower: user.id, followee: userId }, { ignoreDuplicates: true }), {
      42501: 'You cannot follow that account.',
    });
  },

  async unfollow(userId) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('follows').delete().eq('follower', user.id).eq('followee', userId));
  },

  async following() {
    const sb = await client();
    const user = await requireMe();
    const rows = check(await sb.from('follows').select('followee').eq('follower', user.id));
    if (!rows.length) return [];
    return check(await sb.from('profiles').select('id, username').in('id', rows.map((r) => r.followee)).order('username'));
  },

  // People who follow you: [{ id, username, i_follow }]
  async followers() {
    const sb = await client();
    const user = await requireMe();
    const rows = check(await sb.from('follows').select('follower').eq('followee', user.id));
    if (!rows.length) return [];
    const mine = new Set(check(await sb.from('follows').select('followee').eq('follower', user.id)).map((r) => r.followee));
    const people = check(await sb.from('profiles').select('id, username').in('id', rows.map((r) => r.follower)).order('username'));
    return people.map((p) => ({ ...p, i_follow: mine.has(p.id) }));
  },

  // Everything about one person for their profile screen, or null if there is
  // no such person (or they blocked you). See profile_page in schema.sql.
  async profilePage(username) {
    const sb = await client();
    return check(await sb.rpc('profile_page', { p_username: username }));
  },

  async block(userId) {
    const sb = await client();
    check(await sb.rpc('block_user', { p_user: userId }));
  },

  async unblock(userId) {
    const sb = await client();
    check(await sb.rpc('unblock_user', { p_user: userId }));
  },

  async blocked() {
    const sb = await client();
    const user = await requireMe();
    const rows = check(await sb.from('blocks').select('blocked').eq('blocker', user.id));
    if (!rows.length) return [];
    return check(await sb.from('profiles').select('id, username').in('id', rows.map((r) => r.blocked)).order('username'));
  },

  // --- kudos: one tap of respect per workout ---
  async giveKudos(workout) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('kudos').upsert({ workout_user: workout.user_id, workout_id: workout.id, giver: user.id }, { ignoreDuplicates: true }));
  },

  async takeKudos(workout) {
    const sb = await client();
    const user = await requireMe();
    check(await sb.from('kudos').delete().eq('workout_user', workout.user_id).eq('workout_id', workout.id).eq('giver', user.id));
  },

  async feed() {
    const sb = await client();
    return check(await sb.rpc('feed', { p_limit: 30 }));
  },

  // Rows: { username, weight_kg, reps, achieved_at, is_me, counts, proof_id }.
  // counts = false is at most one row: your own lift that still needs a video.
  async leaderboard(exercise, friendsOnly) {
    const sb = await client();
    return check(await sb.rpc('leaderboard', { p_exercise: exercise, p_friends: friendsOnly, p_limit: 50 }));
  },

  // --- video proof for the big lifts ---
  // The weight (kg) from which this exercise needs a video on the everyone board.
  async proofLine(exercise) {
    const sb = await client();
    return Number(check(await sb.rpc('proof_line', { p_exercise: exercise })));
  },

  // Every exercise's proof line at once, as { exercise key: kg }.
  async proofLines() {
    const sb = await client();
    const rows = check(await sb.from('proof_lines').select('exercise_key, min_kg'));
    return Object.fromEntries(rows.map((r) => [r.exercise_key, Number(r.min_kg)]));
  },

  async addProof(exercise, weightKg, file) {
    const sb = await client();
    const user = await requireMe();
    if (!file.type.startsWith('video/')) throw new Error('Pick a video.');
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`That video is over ${MAX_VIDEO_MB} MB. Trim it to just the lift.`);
    const extension = (file.name.match(/\.([a-z0-9]{2,5})$/i)?.[1] || 'mp4').toLowerCase();
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    check(await sb.storage.from('proof').upload(path, file, { contentType: file.type }), {
      413: `That video is over ${MAX_VIDEO_MB} MB. Trim it to just the lift.`,
      415: 'That kind of video is not supported. Try an MP4.',
    });
    const added = await sb.rpc('add_proof', { p_exercise: exercise, p_weight_kg: weightKg, p_video_path: path });
    if (added.error) await sb.storage.from('proof').remove([path]); // do not leave a stray file behind
    return check(added);
  },

  // A link to watch someone's proof video, good for ten minutes.
  async proofUrl(proofId) {
    const sb = await client();
    const proof = check(await sb.from('lift_proofs').select('video_path').eq('id', proofId).maybeSingle());
    if (!proof) throw new Error('That video is no longer available.');
    return check(await sb.storage.from('proof').createSignedUrl(proof.video_path, 600)).signedUrl;
  },

  async reportProof(proofId) {
    const sb = await client();
    check(await sb.rpc('report_proof', { p_proof: proofId }));
  },

  // --- refereeing (only for accounts listed in the admins table) ---
  async isReferee() {
    const sb = await client();
    return check(await sb.rpc('is_admin')) === true;
  },

  // Videos waiting for a verdict: [{ proof_id, username, exercise, weight_kg, video_path, reports }]
  async reviewQueue() {
    const sb = await client();
    return check(await sb.rpc('review_queue'));
  },

  async reviewProof(proofId, verdict) {
    const sb = await client();
    check(await sb.rpc('review_proof', { p_proof: proofId, p_status: verdict }));
  },

  async videoUrl(path) {
    const sb = await client();
    return check(await sb.storage.from('proof').createSignedUrl(path, 600)).signedUrl;
  },
};
