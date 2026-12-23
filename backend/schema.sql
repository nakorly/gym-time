-- Gym Time: the whole backend, in one file.
--
-- How to use: Supabase dashboard -> SQL Editor -> paste all of this -> Run.
-- It is safe to run again after an update; nothing is deleted.
--
-- What lives here:
--   profiles      who you are to other people (a username)
--   backups       your private copy of everything on your phone
--   workouts      finished workouts, one row each
--   workout_sets  every set of those workouts (what leaderboards are made of)
--   follows       who follows whom
--   proof_lines   per exercise, the weight above which a lift needs a video
--   lift_proofs   the videos people attached to their big lifts
--   proof_reports "this video looks wrong", for you to review
--   kudos         a tap of respect on someone's workout
--   blocks        people you never want to see or be seen by
--   admins        who may referee proof videos (you add yourself, see README)
--
-- Who can see what (enforced by the database itself, not by the app):
--   - Your backup: only you.
--   - Your workouts: you, plus the people who follow you while "sharing" is on.
--   - Leaderboards: your best lift per exercise, while "sharing" is on.
--     Among friends every logged lift counts. On the "everyone" board a lift
--     at or above the exercise's proof line only counts with a video.
--   - Proof videos: any signed-in user (that is the point of them).
--   - Usernames: any signed-in user (so people can find each other).

-- ---------------------------------------------------------------- tables

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  sharing     boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.backups (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.workouts (
  user_id       uuid not null references auth.users (id) on delete cascade,
  id            text not null check (length(id) between 1 and 64),
  name          text not null check (length(name) between 1 and 120),
  started_at    timestamptz not null,
  ended_at      timestamptz not null,
  allotted_min  integer check (allotted_min between 0 and 1440),
  locked        boolean not null default false,  -- stayed in locked mode to the end
  sets_planned  integer check (sets_planned between 0 and 1000),
  created_at    timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists workouts_started_at on public.workouts (started_at desc);

create table if not exists public.workout_sets (
  user_id       uuid not null,
  workout_id    text not null,
  position      integer not null,
  exercise      text not null check (length(exercise) between 1 and 120),
  exercise_key  text not null,   -- "Bench Press" and "bench presses" share a key
  reps          numeric not null check (reps between 0 and 10000),
  weight_kg     numeric not null default 0 check (weight_kg between 0 and 2000),
  timed         boolean not null default false,  -- reps are seconds (planks)
  primary key (user_id, workout_id, position),
  foreign key (user_id, workout_id) references public.workouts (user_id, id) on delete cascade
);

create index if not exists workout_sets_by_exercise on public.workout_sets (exercise_key, weight_kg desc);

create table if not exists public.follows (
  follower    uuid not null references auth.users (id) on delete cascade,
  followee    uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);

create index if not exists follows_by_followee on public.follows (followee);

-- Lifts at or above these weights need a video to count on the "everyone"
-- leaderboard. They sit around where a strong, experienced lifter tops out,
-- so ordinary numbers never get asked for anything. Edit them freely in
-- Table Editor; exercises not listed here use 200 kg (see proof_line below).
create table if not exists public.proof_lines (
  exercise_key  text primary key,
  exercise      text not null,
  min_kg        numeric not null check (min_kg > 0)
);

create table if not exists public.lift_proofs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  exercise_key  text not null,
  weight_kg     numeric not null check (weight_kg between 0 and 2000),  -- vouches for lifts up to this weight
  video_path    text not null,                                          -- file in the "proof" storage bucket
  status        text not null default 'submitted' check (status in ('submitted', 'approved', 'rejected')),
  created_at    timestamptz not null default now()
);

create index if not exists lift_proofs_lookup on public.lift_proofs (user_id, exercise_key, weight_kg desc);

create table if not exists public.proof_reports (
  proof_id    uuid not null references public.lift_proofs (id) on delete cascade,
  reporter    uuid not null references auth.users (id) on delete cascade,
  reason      text check (length(reason) <= 500),
  created_at  timestamptz not null default now(),
  primary key (proof_id, reporter)
);

create table if not exists public.kudos (
  workout_user  uuid not null,
  workout_id    text not null,
  giver         uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (workout_user, workout_id, giver),
  foreign key (workout_user, workout_id) references public.workouts (user_id, id) on delete cascade
);

create table if not exists public.blocks (
  blocker     uuid not null references auth.users (id) on delete cascade,
  blocked     uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

-- Referees. The app can never add to this; you do, in the SQL Editor:
--   insert into admins select id from profiles where username = 'yourname';
create table if not exists public.admins (
  user_id  uuid primary key references auth.users (id) on delete cascade
);

-- --------------------------------------------------------------- helpers

-- One spelling per exercise: lower case, punctuation dropped, plurals folded.
create or replace function public.exercise_key(name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(
             trim(regexp_replace(lower(coalesce(name, '')), '[^a-z0-9]+', ' ', 'g')),
             '(ss|x|ch|sh)es\M', '\1', 'g'),   -- presses -> press, crunches -> crunch
           's\M', '', 'g');                      -- squats -> squat
$$;

-- May the signed-in user see this person's workouts?
-- (Runs with the owner's rights so it can read follows and profiles without
-- tripping over their own rules.)
create or replace function public.can_see(owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select owner = (select auth.uid())
      or (
        exists (
          select 1
          from public.follows f
          join public.profiles p on p.id = f.followee
          where f.follower = (select auth.uid()) and f.followee = owner and p.sharing
        )
        and not exists (select 1 from public.blocks b where b.blocker = owner and b.blocked = (select auth.uid()))
      );
$$;

-- Has either of the two blocked the other? Blocked people do not meet
-- anywhere: not in feeds, not on leaderboards, not on profiles.
create or replace function public.blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.blocks x
    where (x.blocker = a and x.blocked = b) or (x.blocker = b and x.blocked = a)
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins a where a.user_id = (select auth.uid()));
$$;

-- ------------------------------------------------------ row level security

alter table public.profiles     enable row level security;
alter table public.backups      enable row level security;
alter table public.workouts     enable row level security;
alter table public.workout_sets enable row level security;
alter table public.follows      enable row level security;

drop policy if exists "usernames are visible to signed-in users" on public.profiles;
create policy "usernames are visible to signed-in users" on public.profiles
  for select to authenticated using (true);

drop policy if exists "you create your own profile" on public.profiles;
create policy "you create your own profile" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));

drop policy if exists "you edit your own profile" on public.profiles;
create policy "you edit your own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

drop policy if exists "your backup is yours alone" on public.backups;
create policy "your backup is yours alone" on public.backups
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "workouts: yours, and those shared with you" on public.workouts;
create policy "workouts: yours, and those shared with you" on public.workouts
  for select to authenticated using (public.can_see(user_id));

drop policy if exists "you write your own workouts" on public.workouts;
create policy "you write your own workouts" on public.workouts
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "sets: yours, and those shared with you" on public.workout_sets;
create policy "sets: yours, and those shared with you" on public.workout_sets
  for select to authenticated using (public.can_see(user_id));

drop policy if exists "you write your own sets" on public.workout_sets;
create policy "you write your own sets" on public.workout_sets
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "you see follows you are part of" on public.follows;
create policy "you see follows you are part of" on public.follows
  for select to authenticated using (follower = (select auth.uid()) or followee = (select auth.uid()));

drop policy if exists "you follow as yourself" on public.follows;
create policy "you follow as yourself" on public.follows
  for insert to authenticated
  with check (follower = (select auth.uid()) and not public.blocked_between(follower, followee));

drop policy if exists "you unfollow as yourself" on public.follows;
create policy "you unfollow as yourself" on public.follows
  for delete to authenticated using (follower = (select auth.uid()));

alter table public.kudos  enable row level security;
alter table public.blocks enable row level security;
alter table public.admins enable row level security;  -- no rules at all: only the dashboard can touch it

drop policy if exists "kudos are visible with the workout" on public.kudos;
create policy "kudos are visible with the workout" on public.kudos
  for select to authenticated using (public.can_see(workout_user));

drop policy if exists "you give kudos as yourself, to workouts you can see" on public.kudos;
create policy "you give kudos as yourself, to workouts you can see" on public.kudos
  for insert to authenticated with check (giver = (select auth.uid()) and public.can_see(workout_user));

drop policy if exists "you take back your own kudos" on public.kudos;
create policy "you take back your own kudos" on public.kudos
  for delete to authenticated using (giver = (select auth.uid()));

drop policy if exists "you see who you blocked" on public.blocks;
create policy "you see who you blocked" on public.blocks
  for select to authenticated using (blocker = (select auth.uid()));

alter table public.proof_lines   enable row level security;
alter table public.lift_proofs   enable row level security;
alter table public.proof_reports enable row level security;

drop policy if exists "proof lines are public knowledge" on public.proof_lines;
create policy "proof lines are public knowledge" on public.proof_lines
  for select to authenticated using (true);

-- Rejected videos disappear for everyone but their owner. Only you (in the
-- dashboard) can change a status; the app cannot.
drop policy if exists "proof videos can be watched by signed-in users" on public.lift_proofs;
create policy "proof videos can be watched by signed-in users" on public.lift_proofs
  for select to authenticated using (status <> 'rejected' or user_id = (select auth.uid()));

drop policy if exists "you remove your own proof" on public.lift_proofs;
create policy "you remove your own proof" on public.lift_proofs
  for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "you report as yourself" on public.proof_reports;
create policy "you report as yourself" on public.proof_reports
  for insert to authenticated with check (reporter = (select auth.uid()));

drop policy if exists "you see your own reports" on public.proof_reports;
create policy "you see your own reports" on public.proof_reports
  for select to authenticated using (reporter = (select auth.uid()));

-- Signed-out visitors get nothing at all.
revoke all
  on public.profiles, public.backups, public.workouts, public.workout_sets, public.follows,
     public.proof_lines, public.lift_proofs, public.proof_reports,
     public.kudos, public.blocks, public.admins
  from anon, authenticated;
grant select, insert, update, delete
  on public.profiles, public.backups, public.workouts, public.workout_sets, public.follows
  to authenticated;
grant select on public.proof_lines to authenticated;
grant select, delete on public.lift_proofs to authenticated;   -- adding one goes through add_proof()
grant select, insert on public.proof_reports to authenticated;
grant select, insert, delete on public.kudos to authenticated;
grant select on public.blocks to authenticated;                  -- blocking goes through block_user()

-- Where the videos themselves are kept: a private bucket, 50 MB per file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proof', 'proof', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp', 'video/x-matroska'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "proof: upload into your own folder" on storage.objects;
create policy "proof: upload into your own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proof' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "proof: signed-in users can watch" on storage.objects;
create policy "proof: signed-in users can watch" on storage.objects
  for select to authenticated using (bucket_id = 'proof');

drop policy if exists "proof: delete your own" on storage.objects;
create policy "proof: delete your own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'proof' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ------------------------------------------------------------- functions
-- The app talks to the database through these.

-- Store one finished workout exactly as the app records it. `unit` is the
-- unit the phone is set to; weights are kept in kilograms.
create or replace function public.save_workout(w jsonb, unit text default 'kg')
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  factor numeric := case when unit = 'lb' then 0.45359237 else 1 end;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;

  insert into public.workouts (user_id, id, name, started_at, ended_at, allotted_min, locked, sets_planned)
  values (
    me,
    w ->> 'id',
    coalesce(nullif(trim(w ->> 'name'), ''), 'Workout'),
    to_timestamp((w ->> 'startedAt')::double precision / 1000),
    to_timestamp((w ->> 'endedAt')::double precision / 1000),
    (w ->> 'allottedMin')::integer,
    coalesce((w ->> 'locked')::boolean, false) and not coalesce((w ->> 'unlockedEarly')::boolean, false),
    (w ->> 'setsPlanned')::integer
  )
  on conflict (user_id, id) do update
    set name = excluded.name,
        started_at = excluded.started_at,
        ended_at = excluded.ended_at,
        allotted_min = excluded.allotted_min,
        locked = excluded.locked,
        sets_planned = excluded.sets_planned;

  delete from public.workout_sets s where s.user_id = me and s.workout_id = w ->> 'id';

  insert into public.workout_sets (user_id, workout_id, position, exercise, exercise_key, reps, weight_kg, timed)
  select
    me,
    w ->> 'id',
    t.ord::integer,
    trim(t.s ->> 'name'),
    public.exercise_key(t.s ->> 'name'),
    coalesce((t.s ->> 'reps')::numeric, 0),
    round(coalesce((t.s ->> 'weight')::numeric, 0) * factor, 2),
    coalesce((t.s ->> 'timed')::boolean, false)
  from jsonb_array_elements(coalesce(w -> 'sets', '[]'::jsonb)) with ordinality as t (s, ord)
  where trim(coalesce(t.s ->> 'name', '')) <> '';
end;
$$;

-- Recent workouts from you and the people you follow, newest first.
drop function if exists public.feed(integer, timestamptz);
create function public.feed(p_limit integer default 30, p_before timestamptz default null)
returns table (
  user_id uuid, username text, is_me boolean,
  id text, name text, started_at timestamptz, minutes integer,
  sets integer, volume_kg numeric, locked boolean, top jsonb,
  kudos integer, i_gave boolean
)
language sql
stable
security invoker   -- the visibility rules above decide which rows come back
set search_path = ''
as $$
  select
    w.user_id,
    p.username,
    w.user_id = (select auth.uid()),
    w.id,
    w.name,
    w.started_at,
    greatest(1, round(extract(epoch from (w.ended_at - w.started_at)) / 60))::integer,
    (select count(*) from public.workout_sets s where s.user_id = w.user_id and s.workout_id = w.id)::integer,
    (select coalesce(sum(s.reps * s.weight_kg) filter (where not s.timed), 0)
       from public.workout_sets s where s.user_id = w.user_id and s.workout_id = w.id),
    w.locked,
    (select coalesce(jsonb_agg(jsonb_build_object('exercise', x.exercise, 'weight_kg', x.weight_kg) order by x.weight_kg desc), '[]'::jsonb)
       from (
         select min(s.exercise) as exercise, max(s.weight_kg) as weight_kg
         from public.workout_sets s
         where s.user_id = w.user_id and s.workout_id = w.id and not s.timed and s.weight_kg > 0
         group by s.exercise_key
         order by max(s.weight_kg) desc
         limit 3
       ) x),
    (select count(*) from public.kudos k where k.workout_user = w.user_id and k.workout_id = w.id)::integer,
    exists (select 1 from public.kudos k where k.workout_user = w.user_id and k.workout_id = w.id and k.giver = (select auth.uid()))
  from public.workouts w
  join public.profiles p on p.id = w.user_id
  where p_before is null or w.started_at < p_before
  order by w.started_at desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

-- The weight at which this exercise starts needing a video.
create or replace function public.proof_line(p_exercise text)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select l.min_kg from public.proof_lines l where l.exercise_key = public.exercise_key(p_exercise)),
    200);
$$;

-- Attach a video to one of your lifts. The file must already be uploaded to
-- your own folder in the "proof" bucket, and you must really have logged a
-- set of that exercise at that weight or more.
create or replace function public.add_proof(p_exercise text, p_weight_kg numeric, p_video_path text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  new_id uuid;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  if split_part(p_video_path, '/', 1) <> me::text then
    raise exception 'That video is not yours';
  end if;
  if not exists (
    select 1 from public.workout_sets s
    where s.user_id = me and s.exercise_key = public.exercise_key(p_exercise)
      and not s.timed and s.weight_kg >= p_weight_kg
  ) then
    raise exception 'You have not logged that lift';
  end if;

  insert into public.lift_proofs (user_id, exercise_key, weight_kg, video_path)
  values (me, public.exercise_key(p_exercise), p_weight_kg, p_video_path)
  returning id into new_id;
  return new_id;
end;
$$;

-- The heaviest set each person has logged for an exercise.
--
-- p_friends = true: you and the people you follow, and every lift counts.
-- p_friends = false: everyone who shares, and a lift at or above the proof
--   line only counts if it has a video that was not rejected. Someone whose
--   biggest lift has no video still appears, at their best lift that counts.
--
-- Rows with counts = false are never other people's: it is at most one extra
-- row, for you, showing your heaviest lift that is waiting for a video.
--
-- (Runs with the owner's rights because it looks across everyone who shares;
-- it only ever returns a username and their best lift.)
drop function if exists public.leaderboard(text, boolean, integer);
create function public.leaderboard(p_exercise text, p_friends boolean default false, p_limit integer default 50)
returns table (
  username text, weight_kg numeric, reps numeric, achieved_at timestamptz,
  is_me boolean, counts boolean, proof_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  with lifts as (
    select
      s.user_id, s.weight_kg, s.reps, w.started_at,
      (select pr.id from public.lift_proofs pr
        where pr.user_id = s.user_id and pr.exercise_key = s.exercise_key
          and pr.status <> 'rejected' and pr.weight_kg >= s.weight_kg
        order by pr.weight_kg desc limit 1) as proof_id
    from public.workout_sets s
    join public.workouts w on w.user_id = s.user_id and w.id = s.workout_id
    join public.profiles p on p.id = s.user_id
    where (select auth.uid()) is not null
      and s.exercise_key = public.exercise_key(p_exercise)
      and not s.timed
      and s.weight_kg > 0
      and s.reps >= 1
      and (s.user_id = (select auth.uid()) or p.sharing)
      and not public.blocked_between(s.user_id, (select auth.uid()))
      and (
        not coalesce(p_friends, false)
        or s.user_id = (select auth.uid())
        or exists (select 1 from public.follows f where f.follower = (select auth.uid()) and f.followee = s.user_id)
      )
  ),
  judged as (
    select l.*,
           (coalesce(p_friends, false) or l.proof_id is not null or l.weight_kg < public.proof_line(p_exercise)) as counts
    from lifts l
  ),
  best as (
    select distinct on (j.user_id) j.*
    from judged j
    where j.counts
    order by j.user_id, j.weight_kg desc, j.reps desc, j.started_at asc
  ),
  ranked as (
    select b.* from best b
    order by b.weight_kg desc, b.reps desc, b.started_at asc
    limit least(greatest(coalesce(p_limit, 50), 1), 200)
  ),
  waiting as (  -- your own heaviest lift that does not count yet
    select j.*
    from judged j
    where j.user_id = (select auth.uid()) and not j.counts
    order by j.weight_kg desc, j.reps desc, j.started_at asc
    limit 1
  )
  select p.username, x.weight_kg, x.reps, x.started_at, x.user_id = (select auth.uid()), x.counts, x.proof_id
  from (select * from ranked union all select * from waiting) x
  join public.profiles p on p.id = x.user_id
  order by x.counts desc, x.weight_kg desc, x.reps desc, x.started_at asc;
$$;

-- "This video does not show that lift." Lands in proof_reports for review.
create or replace function public.report_proof(p_proof uuid, p_reason text default null)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.proof_reports (proof_id, reporter, reason)
  values (p_proof, (select auth.uid()), left(p_reason, 500))
  on conflict (proof_id, reporter) do nothing;
$$;

-- Block someone: they can no longer follow you or see your workouts, and the
-- two of you disappear from each other's feeds, leaderboards and profiles.
create or replace function public.block_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null or p_user is null or p_user = me then
    raise exception 'Cannot block that account';
  end if;
  insert into public.blocks (blocker, blocked) values (me, p_user) on conflict do nothing;
  delete from public.follows f
   where (f.follower = me and f.followee = p_user) or (f.follower = p_user and f.followee = me);
  delete from public.kudos k
   where (k.giver = p_user and k.workout_user = me) or (k.giver = me and k.workout_user = p_user);
end;
$$;

create or replace function public.unblock_user(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.blocks b where b.blocker = (select auth.uid()) and b.blocked = p_user;
$$;

-- Everything the profile screen shows about one person, in one answer.
-- Their lifts and workouts are only included if you are allowed to see them
-- (it is you, or you follow them while they share).
create or replace function public.profile_page(p_username text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  them public.profiles;
  visible boolean;
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  select * into them from public.profiles p where p.username = lower(trim(leading '@' from trim(p_username)));
  if them.id is null or exists (select 1 from public.blocks b where b.blocker = them.id and b.blocked = me) then
    return null;  -- no such person, as far as you can tell
  end if;
  visible := public.can_see(them.id);

  return jsonb_build_object(
    'id', them.id,
    'username', them.username,
    'is_me', them.id = me,
    'i_follow', exists (select 1 from public.follows f where f.follower = me and f.followee = them.id),
    'follows_me', exists (select 1 from public.follows f where f.follower = them.id and f.followee = me),
    'i_blocked', exists (select 1 from public.blocks b where b.blocker = me and b.blocked = them.id),
    'followers', (select count(*) from public.follows f where f.followee = them.id),
    'following', (select count(*) from public.follows f where f.follower = them.id),
    'visible', visible,
    'workouts', case when visible then (select count(*) from public.workouts w where w.user_id = them.id) end,
    'bests', case when visible then coalesce((
      select jsonb_agg(to_jsonb(b) order by b.weight_kg desc)
      from (
        select distinct on (s.exercise_key)
               s.exercise, s.weight_kg, s.reps,
               exists (select 1 from public.lift_proofs pr
                        where pr.user_id = s.user_id and pr.exercise_key = s.exercise_key
                          and pr.status <> 'rejected' and pr.weight_kg >= s.weight_kg) as verified
        from public.workout_sets s
        where s.user_id = them.id and not s.timed and s.weight_kg > 0 and s.reps >= 1
        order by s.exercise_key, s.weight_kg desc, s.reps desc
      ) b), '[]'::jsonb) end,
    'recent', case when visible then coalesce((
      select jsonb_agg(to_jsonb(r) order by r.started_at desc)
      from (
        select w.id, w.name, w.started_at, w.locked,
               greatest(1, round(extract(epoch from (w.ended_at - w.started_at)) / 60))::integer as minutes,
               (select count(*) from public.workout_sets s where s.user_id = w.user_id and s.workout_id = w.id)::integer as sets
        from public.workouts w
        where w.user_id = them.id
        order by w.started_at desc
        limit 5
      ) r), '[]'::jsonb) end
  );
end;
$$;

-- For referees: every video still waiting for a verdict, most-reported first.
create or replace function public.review_queue()
returns table (
  proof_id uuid, username text, exercise text, weight_kg numeric,
  video_path text, reports integer, created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select pr.id, p.username,
         coalesce((select l.exercise from public.proof_lines l where l.exercise_key = pr.exercise_key), pr.exercise_key),
         pr.weight_kg, pr.video_path,
         (select count(*) from public.proof_reports r where r.proof_id = pr.id)::integer,
         pr.created_at
  from public.lift_proofs pr
  join public.profiles p on p.id = pr.user_id
  where public.is_admin() and pr.status = 'submitted'
  order by 6 desc, pr.created_at asc
  limit 100;
$$;

-- A referee's verdict: 'approved' or 'rejected'.
create or replace function public.review_proof(p_proof uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only referees can do that';
  end if;
  if p_status not in ('approved', 'rejected') then
    raise exception 'Unknown verdict';
  end if;
  update public.lift_proofs set status = p_status where id = p_proof;
end;
$$;

-- Removes the signed-in user and, through the cascades above, everything
-- they stored. App stores require that people can delete their account.
create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Sign in first';
  end if;
  delete from auth.users where id = (select auth.uid());
end;
$$;

revoke execute on function
  public.exercise_key(text),
  public.can_see(uuid),
  public.save_workout(jsonb, text),
  public.feed(integer, timestamptz),
  public.leaderboard(text, boolean, integer),
  public.proof_line(text),
  public.add_proof(text, numeric, text),
  public.report_proof(uuid, text),
  public.blocked_between(uuid, uuid),
  public.is_admin(),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.profile_page(text),
  public.review_queue(),
  public.review_proof(uuid, text),
  public.delete_account()
from public, anon;

grant execute on function
  public.exercise_key(text),
  public.can_see(uuid),
  public.save_workout(jsonb, text),
  public.feed(integer, timestamptz),
  public.leaderboard(text, boolean, integer),
  public.proof_line(text),
  public.add_proof(text, numeric, text),
  public.report_proof(uuid, text),
  public.blocked_between(uuid, uuid),
  public.is_admin(),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.profile_page(text),
  public.review_queue(),
  public.review_proof(uuid, text),
  public.delete_account()
to authenticated;

-- ------------------------------------------------------------ proof lines
-- Starting values, in kilograms. Running this file again does not overwrite
-- changes you made in the dashboard.
insert into public.proof_lines (exercise_key, exercise, min_kg)
select public.exercise_key(v.name), v.name, v.kg
from (values
  ('Bench press', 140), ('Incline bench press', 120), ('Close-grip bench press', 120),
  ('Dumbbell bench press', 55), ('Incline dumbbell press', 50), ('Chest press machine', 150),
  ('Squat', 200), ('Front squat', 160), ('Goblet squat', 60), ('Leg press', 400),
  ('Bulgarian split squat', 100), ('Lunges', 120), ('Leg extension', 150), ('Leg curl', 120),
  ('Deadlift', 240), ('Romanian deadlift', 200), ('Hip thrust', 250), ('Glute bridge', 250),
  ('Overhead press', 90), ('Dumbbell shoulder press', 45), ('Arnold press', 40),
  ('Lateral raises', 25), ('Front raises', 25), ('Rear delt fly', 25), ('Shrugs', 200),
  ('Barbell row', 140), ('Dumbbell row', 70), ('T-bar row', 140), ('Seated cable row', 130),
  ('Lat pulldown', 130), ('Pull-ups', 60), ('Chin-ups', 60), ('Dips', 80),
  ('Barbell curl', 70), ('Dumbbell curl', 30), ('Hammer curl', 35), ('Preacher curl', 60), ('Cable curl', 60),
  ('Triceps pushdown', 80), ('Skull crushers', 70), ('Overhead triceps extension', 60),
  ('Calf raises', 250), ('Seated calf raises', 150)
) as v (name, kg)
on conflict (exercise_key) do nothing;
