# Gym Time backend

Accounts, cloud backup, the friends feed and leaderboards. It is one Supabase
project: a Postgres database plus sign-in. There is no server code to run;
everything is in `schema.sql`, and the database itself enforces who can see
what.

The app works without any of this. It only switches on when the project's
address and key are filled into `www/js/config.js`.

## Setting up the real one (about 20 minutes)

1. Create a project at supabase.com.
2. **SQL Editor** → paste all of `schema.sql` → **Run**. Running it again
   after an update is safe.
3. **Connect an email account first** (Authentication → SMTP Settings).
   Without one, Supabase only sends email to the project's own team members,
   and on the free plan it does not let you change the email text, which
   step 4 needs. A Gmail account made for the app works: host
   `smtp.gmail.com`, port `465`, username the full Gmail address, password an
   *app password* (Google Account → Security → 2-Step Verification must be
   on). A service such as Resend or Brevo is better for a public launch.
4. **Authentication → Email Templates.** The app signs people in with a
   6-digit code, but Supabase's default emails contain a link instead. Change
   **two** templates, "Confirm signup" (a person's first email) and
   "Magic Link" (every later one), to the text below. Also check that the
   email code length (Authentication → Providers → Email) is 6.

   Subject:

   ```
   Your Gym Time code
   ```

   Body:

   ```html
   <h2>Your Gym Time code</h2>
   <p>Enter this code in the app to sign in:</p>
   <p style="font-size: 32px; font-weight: bold; letter-spacing: 4px">{{ .Token }}</p>
   <p>It works once and expires in an hour. If you did not ask for it, you can ignore this email.</p>
   ```

5. **Project Settings → API**: copy the **Project URL** and the
   **publishable key** (older projects call it `anon`) into
   `www/js/config.js`. Both are meant to be public. Never use the
   `service_role` / secret key in the app.

Before letting real users in:

- **Email sending.** Gmail is fine for a few friends. For more people, move to
  an email service (Resend, Postmark, Amazon SES...) with your own domain.
- **Free projects pause** after about a week without activity.
- **File storage.** Proof videos live in Supabase Storage. The free plan
  holds 1 GB in total, about 40 to 100 short clips; the app caps each video
  at 50 MB.

## Keeping the leaderboards honest

Among friends, every logged lift counts: you know each other.

On the **Everyone** board a lift at or above the exercise's *proof line* only
counts once its owner attaches a video of it. Until then they still appear,
at their heaviest lift that does count, and only they are told a video is
needed. The lines sit about where a strong, experienced lifter tops out
(bench press 140 kg, squat 200 kg, deadlift 240 kg...), so ordinary numbers
are never asked for anything. Exercises without a line use 200 kg.

Anyone signed in can watch a proof video and tap "This does not show that
lift". You are the referee, and you can do it from the app: make yourself
one, once, in the SQL Editor (use your own username):

```sql
insert into admins select id from profiles where username = 'yourname';
```

After that, Friends → People shows **Referee the proof videos**: a list of
videos waiting for a verdict, reported ones first, each with Watch, Approve
and Reject. Add other people you trust the same way. Everything can also be
done in the dashboard:

- **Change a line:** Table Editor → `proof_lines` → edit `min_kg` (or add a
  row; the `exercise_key` is the lower-case name without plural "s", as the
  existing rows show).
- **See what was reported:** SQL Editor →

  ```sql
  select p.id, pr.username, p.exercise_key, p.weight_kg, p.video_path, count(*) as reports
  from proof_reports r
  join lift_proofs p on p.id = r.proof_id
  join profiles pr on pr.id = p.user_id
  where p.status = 'submitted'
  group by 1, 2, 3, 4, 5
  order by reports desc;
  ```

  Watch a video under Storage → `proof` → the path shown.
- **Reject a fake:** Table Editor → `lift_proofs` → set `status` to
  `rejected`. The lift stops counting at once and the video can no longer be
  watched. Set it to `approved` to mark one you have checked.

A video is accepted as soon as it is uploaded and stays until you reject it.
Requiring your approval first is a one-line change if cheating becomes a
problem.

## What is in the database

| Table | Holds | Who can read it |
| --- | --- | --- |
| `profiles` | username, whether you share | any signed-in user |
| `backups` | your private copy of the phone's data | only you |
| `workouts` | one row per finished workout | you; your followers while you share |
| `workout_sets` | every set (exercise, reps, kg) | same as workouts |
| `follows` | who follows whom | the two people involved |
| `proof_lines` | the weight per exercise that needs a video | any signed-in user |
| `lift_proofs` | which video backs which lift | any signed-in user (not rejected ones) |
| `proof_reports` | "this video looks wrong" | the reporter, and you |
| `kudos` | a tap of respect on a workout | whoever can see that workout |
| `blocks` | who blocked whom | only the person who blocked |
| `admins` | who may referee videos | nobody through the app |

The app calls these functions: `save_workout`, `feed`, `leaderboard`,
`profile_page`, `proof_line`, `add_proof`, `report_proof`, `block_user`,
`unblock_user`, `review_queue`, `review_proof` and `delete_account`.

Blocking is total: the two people disappear from each other's feeds,
leaderboards and profiles, existing follows and kudos between them are
removed, and the blocked person is not told and cannot see that it happened. Weights are stored in kilograms; phones set to pounds
convert on the way in and out.

## Running it on your own computer (for tests)

Needs Docker. From the `gym-time` folder:

```bash
npm run backend                  # starts a local Supabase (first run downloads a few GB)
psql postgresql://postgres:postgres@127.0.0.1:54322/postgres -f backend/schema.sql
npm run test:backend             # server rules, then two people using the real app
npx supabase stop --workdir backend
```

`tests/backend.test.mjs` checks the rules directly (sign-in by code, private
backups, the feed, leaderboards, that nobody can read or write someone else's
data, account deletion). `tests/cloud.e2e.mjs` drives the app's own screens
for two people on three phones against that same local backend. Emails land
in a local test mailbox at http://127.0.0.1:54324 instead of being sent.
