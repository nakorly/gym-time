// The server side, tested for real: sign-in by emailed code, backups, the
// friends feed, leaderboards, and above all who is allowed to see what.
//
// Needs the local backend running (Docker):
//   cd backend && npx supabase start && psql "$DB_URL" -f schema.sql
// See backend/README.md. Then: npm run test:backend

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LOCAL, emailedCode } from './local-backend.mjs';

// Each "phone" is its own copy of the app's cloud module with its own session.
globalThis.GYMTIME_CONFIG = LOCAL;
// (The library is a browser script that defines a global called `supabase`.)
const library = new Function(`${readFileSync(new URL('../www/vendor/supabase.js', import.meta.url), 'utf8')}; return supabase;`)();
globalThis.window = { supabase: library };
let phones = 0;
async function phone(name) {
  const { cloud } = await import(`../www/js/cloud.js?phone=${++phones}`);
  const email = `${name}-${Date.now().toString(36)}@example.com`;
  const username = `${name}_${Date.now().toString(36)}`.slice(0, 20);
  await cloud.sendCode(email);
  const user = await cloud.verifyCode(email, await emailedCode(email));
  return { cloud, email, username, id: user.id };
}

const workout = (id, name, sets, startedAt = Date.now() - 3_600_000) => ({
  id,
  name,
  startedAt,
  endedAt: startedAt + 50 * 60_000,
  allottedMin: 60,
  locked: true,
  unlockedEarly: false,
  setsPlanned: sets.length,
  sets: sets.map(([n, reps, weight, timed = false], i) => ({ name: n, setIndex: i, reps, weight, timed, seconds: 120 })),
});

let ana;
let ben;
let cat;
let benRaw; // Ben again, but talking to the server directly instead of through the app

test('sign in with an emailed code, wrong codes are refused', async () => {
  ana = await phone('ana');
  assert.match(ana.id, /^[0-9a-f-]{36}$/);
  assert.equal((await ana.cloud.me()).email, ana.email);

  const { cloud } = await import(`../www/js/cloud.js?phone=${++phones}`);
  const email = `nobody-${Date.now()}@example.com`;
  await cloud.sendCode(email);
  await emailedCode(email);
  await assert.rejects(cloud.verifyCode(email, '000000'), /wrong or has expired/);
  assert.equal(await cloud.me(), null);
});

test('usernames: one each, checked by the database', async () => {
  assert.equal(await ana.cloud.profile(), null);
  await ana.cloud.createProfile(ana.username, true);
  assert.deepEqual(await ana.cloud.profile(), { username: ana.username, sharing: true });

  ben = await phone('ben');
  await assert.rejects(ben.cloud.createProfile(ana.username, true), /taken/);
  await assert.rejects(ben.cloud.createProfile('No Spaces!', true), /3 to 20/);
  await ben.cloud.createProfile(ben.username, true);
});

test('your backup comes back, and nobody else can read it', async () => {
  const data = { version: 1, workouts: [{ id: 'w1', name: 'Leg day', exercises: [] }], history: [] };
  await ana.cloud.saveBackup(data);
  await ana.cloud.saveBackup({ ...data, week: ['w1'] }); // saving again replaces it
  assert.deepEqual((await ana.cloud.loadBackup()).data, { ...data, week: ['w1'] });
  assert.equal(await ben.cloud.loadBackup(), null);
});

test('workouts are private until someone follows you', async () => {
  await ana.cloud.saveWorkout(workout('a1', 'Leg day', [['Squats', 8, 100], ['Squats', 8, 110], ['Plank', 45, 0, true]]), 'kg');
  await ben.cloud.saveWorkout(workout('b1', 'Legs', [['squat', 5, 200]]), 'lb'); // 200 lb = 90.72 kg

  const mine = await ana.cloud.feed();
  assert.equal(mine.length, 1);
  assert.deepEqual(
    [mine[0].username, mine[0].name, mine[0].minutes, mine[0].sets, Number(mine[0].volume_kg), mine[0].locked, mine[0].is_me],
    [ana.username, 'Leg day', 50, 3, 8 * 100 + 8 * 110, true, true],
  );
  assert.deepEqual(mine[0].top.map((t) => [t.exercise, Number(t.weight_kg)]), [['Squats', 110]]);

  assert.deepEqual((await ben.cloud.feed()).map((w) => w.id), ['b1'], 'Ben sees only his own');

  await assert.rejects(ben.cloud.follow('nobody_here_xyz'), /Nobody is called/);
  await assert.rejects(ben.cloud.follow(ben.username), /That is you/);
  await ben.cloud.follow(`@${ana.username}`);
  await ben.cloud.follow(ana.username); // following twice is harmless
  assert.deepEqual((await ben.cloud.following()).map((p) => p.username), [ana.username]);

  assert.deepEqual((await ben.cloud.feed()).map((w) => w.id).sort(), ['a1', 'b1']);
  assert.deepEqual((await ana.cloud.feed()).map((w) => w.id), ['a1'], 'following is one-way');
});

test('saving the same workout again replaces it instead of doubling it', async () => {
  await ana.cloud.saveWorkout(workout('a1', 'Leg day', [['Squats', 8, 100], ['Squats', 6, 115]]), 'kg');
  const [w] = await ana.cloud.feed();
  assert.equal(w.sets, 2);
  assert.equal(Number(w.top[0].weight_kg), 115);
});

test('leaderboards: best lift each, spelling folded, pounds converted', async () => {
  cat = await phone('cat');
  await cat.cloud.createProfile(cat.username, true);
  await cat.cloud.saveWorkout(workout('c1', 'Heavy', [['SQUAT', 3, 140]]), 'kg');

  const everyone = await ana.cloud.leaderboard('Squat', false);
  const ours = everyone.filter((r) => [ana.username, ben.username, cat.username].includes(r.username));
  assert.deepEqual(
    ours.map((r) => [r.username, Number(r.weight_kg), Number(r.reps), r.is_me]),
    [[cat.username, 140, 3, false], [ana.username, 115, 6, true], [ben.username, 90.72, 5, false]],
  );

  // Ben follows Ana only, so his friends board is the two of them.
  const friends = await ben.cloud.leaderboard('squats', true);
  assert.deepEqual(friends.map((r) => r.username), [ana.username, ben.username]);

  assert.deepEqual(await ana.cloud.leaderboard('Plank', false), [], 'timed holds are not ranked by weight');
});

test('switching sharing off hides you from followers and leaderboards at once', async () => {
  await ana.cloud.setSharing(false);
  assert.deepEqual((await ben.cloud.feed()).map((w) => w.id), ['b1']);
  const board = await ben.cloud.leaderboard('Squat', false);
  assert.ok(!board.some((r) => r.username === ana.username));
  // She still sees herself.
  assert.ok((await ana.cloud.leaderboard('Squat', false)).some((r) => r.is_me));
  await ana.cloud.setSharing(true);
  assert.equal((await ben.cloud.feed()).length, 2);
});

test('nobody can write as someone else, and signed-out visitors get nothing', async () => {
  const sb = globalThis.window.supabase.createClient(LOCAL.supabaseUrl, LOCAL.supabaseKey, { auth: { persistSession: false } });

  // Signed out: every table is closed and every function refuses.
  for (const table of ['profiles', 'backups', 'workouts', 'workout_sets', 'follows']) {
    const { data, error } = await sb.from(table).select('*').limit(1);
    assert.ok(error || data.length === 0, `${table} leaked to a signed-out visitor`);
  }
  assert.ok((await sb.rpc('leaderboard', { p_exercise: 'Squat' })).error);
  assert.ok((await sb.rpc('feed')).error);

  // Signed in as Ben, trying to act as Ana through the raw API.
  benRaw = globalThis.window.supabase.createClient(LOCAL.supabaseUrl, LOCAL.supabaseKey, { auth: { persistSession: false } });
  await benRaw.auth.signInWithOtp({ email: ben.email });
  await benRaw.auth.verifyOtp({ email: ben.email, token: await emailedCode(ben.email), type: 'email' });

  assert.ok((await benRaw.from('backups').upsert({ user_id: ana.id, data: {} })).error, 'wrote to her backup');
  assert.equal((await benRaw.from('backups').select('*').eq('user_id', ana.id)).data.length, 0, 'read her backup');
  assert.ok((await benRaw.from('workouts').insert({ user_id: ana.id, id: 'fake', name: 'x', started_at: new Date().toISOString(), ended_at: new Date().toISOString() })).error, 'forged a workout');
  assert.ok((await benRaw.from('follows').insert({ follower: ana.id, followee: ben.id })).error, 'made her follow him');
  assert.equal((await benRaw.from('profiles').update({ username: 'hacked_name' }).eq('id', ana.id).select()).data.length, 0, 'renamed her');
  assert.equal((await benRaw.from('workouts').delete().eq('user_id', ana.id).select()).data.length, 0, 'deleted her workouts');
  // Cat does not share with Ben (he does not follow her): her rows stay invisible.
  assert.equal((await benRaw.from('workout_sets').select('*').eq('user_id', cat.id)).data.length, 0, 'read sets of someone he does not follow');
});

const clip = () => new File([new Uint8Array(2048)], 'lift.mp4', { type: 'video/mp4' });

test('big lifts need a video on the everyone board, but not among friends', async () => {
  assert.equal(await ana.cloud.proofLine('Squats'), 200);
  assert.equal(await ana.cloud.proofLine('Some new machine'), 200, 'unlisted exercises use the default line');
  assert.equal(await ana.cloud.proofLine('bench press'), 140);

  await ana.cloud.saveWorkout(workout('a2', 'Record day', [['Squat', 1, 250]]), 'kg');

  // Everyone: Ben sees Ana at her best lift that counts (115), not 250.
  const rowFor = (board, who) => board.find((r) => r.username === who.username);
  let everyone = await ben.cloud.leaderboard('Squat', false);
  assert.deepEqual([Number(rowFor(everyone, ana).weight_kg), rowFor(everyone, ana).counts, rowFor(everyone, ana).proof_id], [115, true, null]);
  assert.ok(everyone.every((r) => r.counts), 'other people never see lifts that are waiting');

  // Ana sees the same ranking, plus one extra row: her 250 waiting for a video.
  const hers = await ana.cloud.leaderboard('Squat', false);
  const waiting = hers.filter((r) => !r.counts);
  assert.deepEqual(waiting.map((r) => [Number(r.weight_kg), r.is_me]), [[250, true]]);
  assert.equal(Number(hers.find((r) => r.counts && r.is_me).weight_kg), 115);

  // Friends: trust. Ben follows Ana and sees the 250.
  const friends = await ben.cloud.leaderboard('Squat', true);
  assert.equal(Number(rowFor(friends, ana).weight_kg), 250);
});

test('attaching a video makes the lift count; it must be your own lift and your own file', async () => {
  await assert.rejects(ben.cloud.addProof('Squat', 250, clip()), /not logged that lift/); // Ben never squatted 250
  await assert.rejects(ana.cloud.addProof('Squat', 300, clip()), /not logged that lift/); // nor has Ana done 300
  await assert.rejects(ana.cloud.addProof('Squat', 250, new File(['x'], 'notes.txt', { type: 'text/plain' })), /Pick a video/);

  const proofId = await ana.cloud.addProof('Squat', 250, clip());
  assert.match(proofId, /^[0-9a-f-]{36}$/);

  const everyone = await ben.cloud.leaderboard('Squat', false);
  const row = everyone.find((r) => r.username === ana.username);
  assert.deepEqual([Number(row.weight_kg), row.counts, row.proof_id], [250, true, proofId]);
  assert.ok(!(await ana.cloud.leaderboard('Squat', false)).some((r) => !r.counts), 'nothing left waiting');

  // Anyone signed in can watch it; the link really serves the file.
  const url = await ben.cloud.proofUrl(proofId);
  const served = await fetch(url);
  assert.equal(served.status, 200);
  assert.equal((await served.arrayBuffer()).byteLength, 2048);
});

test('videos: nobody uploads into your folder, signed-out visitors see nothing, reports are recorded', async () => {
  const lib = globalThis.window.supabase;
  const anon = lib.createClient(LOCAL.supabaseUrl, LOCAL.supabaseKey, { auth: { persistSession: false } });
  assert.ok((await anon.storage.from('proof').upload(`${ana.id}/sneaky.mp4`, clip())).error, 'signed-out upload');
  assert.equal((await anon.storage.from('proof').list(ana.id)).data?.length ?? 0, 0, 'signed-out listing');
  assert.equal((await anon.from('lift_proofs').select('*')).data?.length ?? 0, 0);

  assert.ok((await benRaw.storage.from('proof').upload(`${ana.id}/sneaky.mp4`, clip())).error, "uploaded into Ana's folder");
  const [proof] = (await benRaw.from('lift_proofs').select('id, video_path')).data;
  assert.ok((await benRaw.from('lift_proofs').insert({ user_id: ben.id, exercise_key: 'squat', weight_kg: 999, video_path: proof.video_path })).error, 'forged a proof row');
  assert.ok((await benRaw.from('lift_proofs').update({ status: 'approved' }).eq('id', proof.id).select()).error, 'changed a status');
  assert.equal((await benRaw.from('lift_proofs').delete().eq('id', proof.id).select()).data.length, 0, "deleted Ana's proof");
  assert.equal((await benRaw.storage.from('proof').remove([proof.video_path])).data?.length ?? 0, 0, "deleted Ana's video file");

  await ben.cloud.reportProof(proof.id);
  await ben.cloud.reportProof(proof.id); // reporting twice is one report
});

test('a rejected video stops counting', async () => {
  // Rejecting is done by the owner in the dashboard; here, straight in the database.
  assert.equal(await sql(`select count(*) from public.proof_reports r join public.lift_proofs p on p.id = r.proof_id where p.user_id = '${ana.id}'`), '1');
  await sql(`update public.lift_proofs set status = 'rejected' where user_id = '${ana.id}'`);

  const everyone = await ben.cloud.leaderboard('Squat', false);
  assert.equal(Number(everyone.find((r) => r.username === ana.username).weight_kg), 115);
  await assert.rejects(ben.cloud.proofUrl(await sql(`select id from public.lift_proofs where user_id = '${ana.id}'`)), /no longer available/);
  assert.equal((await ana.cloud.leaderboard('Squat', false)).filter((r) => !r.counts).length, 1, 'back to waiting for a video');
});

const sql = async (q) => {
  const { execFileSync } = await import('node:child_process');
  return execFileSync('psql', ['-h', '127.0.0.1', '-p', '54322', '-U', 'postgres', '-d', 'postgres', '-Atc', q], { env: { ...process.env, PGPASSWORD: 'postgres' } }).toString().trim();
};

test('kudos: one each, only on workouts you can see', async () => {
  const anas = (await ben.cloud.feed()).find((w) => w.username === ana.username && w.id === 'a1');
  assert.deepEqual([anas.kudos, anas.i_gave], [0, false]);
  await ben.cloud.giveKudos(anas);
  await ben.cloud.giveKudos(anas); // tapping twice is still one
  const after = (await ben.cloud.feed()).find((w) => w.id === 'a1');
  assert.deepEqual([after.kudos, after.i_gave], [1, true]);
  // Ana sees it on her own workout, but she did not give it.
  const hers = (await ana.cloud.feed()).find((w) => w.id === 'a1');
  assert.deepEqual([hers.kudos, hers.i_gave], [1, false]);

  await ben.cloud.takeKudos(anas);
  assert.equal((await ana.cloud.feed()).find((w) => w.id === 'a1').kudos, 0);

  // Ana does not follow Ben, so his workout is not hers to see or to cheer.
  await assert.rejects(ana.cloud.giveKudos({ user_id: ben.id, id: 'b1' }));
  // And nobody can hand out kudos in someone else's name.
  assert.ok((await benRaw.from('kudos').insert({ workout_user: ana.id, workout_id: 'a1', giver: ana.id })).error);
});

test('profiles show bests and recent workouts only to people allowed to see them', async () => {
  const mine = await ana.cloud.profilePage(ana.username);
  assert.deepEqual([mine.is_me, mine.visible, mine.followers, mine.following, mine.workouts], [true, true, 1, 0, 2]);
  // Her squat: the video was rejected in the test above, so 250 shows as not verified.
  assert.deepEqual(mine.bests.map((b) => [b.exercise, Number(b.weight_kg), b.verified]), [['Squat', 250, false]]);
  assert.deepEqual(mine.recent.map((r) => r.id).sort(), ['a1', 'a2']);

  // Ben follows her: he sees the same lifts.
  const seenByBen = await ben.cloud.profilePage(`@${ana.username}`);
  assert.deepEqual([seenByBen.is_me, seenByBen.i_follow, seenByBen.follows_me, seenByBen.visible], [false, true, false, true]);
  assert.equal(seenByBen.bests.length, 1);

  // Ana does not follow Ben: she sees that he exists, and nothing he lifted.
  const seenByAna = await ana.cloud.profilePage(ben.username);
  assert.deepEqual([seenByAna.visible, seenByAna.follows_me, seenByAna.bests, seenByAna.recent, seenByAna.workouts], [false, true, null, null, null]);
  assert.equal(await ana.cloud.profilePage('nobody_here_xyz'), null);

  assert.deepEqual((await ana.cloud.followers()).map((p) => [p.username, p.i_follow]), [[ben.username, false]]);
  await ana.cloud.followById(ben.id);
  assert.deepEqual((await ana.cloud.followers()).map((p) => p.i_follow), [true]);
  await ana.cloud.unfollow(ben.id);
});

test('blocking: the two of you stop existing for each other', async () => {
  await ben.cloud.giveKudos({ user_id: ana.id, id: 'a1' });
  await ana.cloud.block(ben.id);
  assert.deepEqual((await ana.cloud.blocked()).map((p) => p.username), [ben.username]);

  assert.deepEqual(await ben.cloud.following(), [], 'his follow is gone');
  assert.deepEqual((await ben.cloud.feed()).map((w) => w.id), ['b1']);
  assert.equal((await ana.cloud.feed()).find((w) => w.id === 'a1').kudos, 0, 'his kudos went too');
  await assert.rejects(ben.cloud.follow(ana.username), /cannot follow/);
  assert.equal(await ben.cloud.profilePage(ana.username), null, 'to him she no longer exists');
  assert.ok(!(await ben.cloud.leaderboard('Squat', false)).some((r) => r.username === ana.username));
  assert.ok(!(await ana.cloud.leaderboard('Squat', false)).some((r) => r.username === ben.username));
  assert.equal((await benRaw.from('blocks').select('*')).data.length, 0, 'he cannot see that he was blocked');
  assert.ok((await benRaw.from('blocks').delete().eq('blocked', ben.id).select()).error, 'nor lift the block himself');

  await ana.cloud.unblock(ben.id);
  await ben.cloud.follow(ana.username);
  assert.equal((await ben.cloud.feed()).length, 3);
});

test('referees review videos in the app; nobody else can', async () => {
  // Ana uploads a fresh video for her 250 (the first one was rejected).
  const proofId = await ana.cloud.addProof('Squat', 250, clip());
  await ben.cloud.reportProof(proofId);

  assert.equal(await ben.cloud.isReferee(), false);
  assert.deepEqual(await ben.cloud.reviewQueue(), [], 'the queue is empty for non-referees');
  await assert.rejects(ben.cloud.reviewProof(proofId, 'rejected'), /Only referees/);
  assert.ok((await benRaw.from('admins').insert({ user_id: ben.id })).error, 'made himself a referee');

  // The owner adds a referee in the dashboard.
  await sql(`insert into public.admins values ('${cat?.id ?? ben.id}') on conflict do nothing`);
  const referee = cat ?? ben;
  assert.equal(await referee.cloud.isReferee(), true);
  const queue = await referee.cloud.reviewQueue();
  const row = queue.find((q) => q.proof_id === proofId);
  assert.deepEqual([row.username, row.exercise, Number(row.weight_kg), row.reports], [ana.username, 'Squat', 250, 1]);
  assert.equal((await fetch(await referee.cloud.videoUrl(row.video_path))).status, 200);

  await assert.rejects(referee.cloud.reviewProof(proofId, 'banana'), /Unknown verdict/);
  await referee.cloud.reviewProof(proofId, 'approved');
  assert.ok(!(await referee.cloud.reviewQueue()).some((q) => q.proof_id === proofId), 'judged videos leave the queue');
  const board = await ben.cloud.leaderboard('Squat', false);
  assert.equal(Number(board.find((r) => r.username === ana.username).weight_kg), 250);
  assert.equal((await ana.cloud.profilePage(ana.username)).bests[0].verified, true);
});

test('unfollow, and deleting an account removes everything', async () => {
  const followees = await ben.cloud.following();
  await ben.cloud.unfollow(followees[0].id);
  assert.deepEqual(await ben.cloud.following(), []);
  assert.deepEqual((await ben.cloud.feed()).map((w) => w.id), ['b1']);

  await cat.cloud.deleteAccount();
  assert.equal(await cat.cloud.me(), null);
  const board = await ana.cloud.leaderboard('Squat', false);
  assert.ok(!board.some((r) => r.username === cat.username));

  await ana.cloud.deleteAccount();
  await ben.cloud.deleteAccount();

  // Her video file went with her.
  const admin = globalThis.window.supabase.createClient(LOCAL.supabaseUrl, LOCAL.serviceKey, { auth: { persistSession: false } });
  assert.deepEqual((await admin.storage.from('proof').list(ana.id)).data, []);
});
