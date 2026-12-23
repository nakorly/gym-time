// The "clever" progress bar.
//
// Sets are not equal. The first set of an exercise includes walking over and
// setting up; later sets need longer rests because you are tired; big leg and
// back lifts take longer than curls; and the end of a workout runs slower than
// the start. Each set gets an expected duration from that model, and once you
// have done an exercise before, your own real timings are blended in.
//
// Progress is then "expected seconds finished / expected seconds in total",
// which is compared with the clock to say whether you will finish on time.

const BIG_MUSCLES = new Set(['quads', 'hamstrings', 'glutes', 'back', 'chest']);

export const timingKey = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Expected seconds from the previous tap to the tap that ends this set.
//   position: 0..1, how far through the whole workout this set sits.
export function modelSeconds(ex, setIndex, setCount, position = 0, firstExercise = false) {
  const reps = Number(ex.reps) || 10;
  const work = ex.timed ? reps : Math.min(90, reps * 3.5);
  const big = (ex.muscles || []).some((m) => BIG_MUSCLES.has(m));
  const rest = big ? 120 : 80;
  const t = setCount > 1 ? setIndex / (setCount - 1) : 0; // 0 on the first set, 1 on the last
  const fatigue = 1 + 0.15 * position;

  // Before the first set there is no rest, just getting to the station
  // (and a warm-up if it is the first thing you do).
  const before = setIndex === 0 ? (firstExercise ? 150 : 90) : rest * (1 + 0.6 * t * t);
  return Math.round((before + work * (1 + 0.25 * t)) * fatigue);
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function estimate(ex, setIndex, setCount, position, firstExercise, timing) {
  const model = modelSeconds(ex, setIndex, setCount, position, firstExercise);
  const samples = timing?.[timingKey(ex.name)]?.[setIndex];
  if (!samples?.length) return model;
  // Trust your own history more the more of it there is (up to 75%).
  const trust = Math.min(0.75, 0.35 + 0.1 * samples.length);
  return Math.round(model * (1 - trust) + median(samples) * trust);
}

// session: { startedAt, allottedMin, steps: [{ est, doneAt, skipped }], lastTapAt }
export function progress(session, now = Date.now()) {
  const allotted = session.allottedMin * 60;
  const elapsed = Math.max(0, (now - session.startedAt) / 1000);

  let total = 0;
  let done = 0; // expected seconds behind you (finished or skipped)
  let worked = 0; // expected seconds of the sets you really did
  let current = 0; // expected seconds of the set you are on now
  for (const st of session.steps) {
    total += st.est;
    if (st.skipped) done += st.est;
    else if (st.doneAt) {
      done += st.est;
      worked += st.est;
    } else if (!current) current = st.est;
  }
  const remaining = total - done;

  // How fast are you really going compared with the estimate? Starts at 1
  // and leans on the evidence as sets get ticked off.
  const lastTap = session.lastTapAt ? (session.lastTapAt - session.startedAt) / 1000 : 0;
  const PRIOR = 600;
  const speed = Math.max(0.6, Math.min(1.8, (lastTap + PRIOR) / (worked + PRIOR)));

  // Finish time: the sets left at your pace, counted from the last tap. If the
  // current set is dragging on, the best case is that it ends right now.
  const projected =
    remaining <= 0
      ? elapsed
      : Math.max(lastTap + remaining * speed, elapsed + (remaining - current) * speed);
  const deltaMin = Math.round((projected - allotted) / 60);

  let status;
  let label;
  if (remaining <= 0) {
    status = 'ahead';
    label = 'All done';
  } else if (elapsed > allotted) {
    status = 'over';
    label = `${Math.max(1, Math.round((elapsed - allotted) / 60))} min past your time`;
  } else if (deltaMin >= 2) {
    status = 'behind';
    label = `About ${deltaMin} min over at this pace`;
  } else if (deltaMin <= -2) {
    status = 'ahead';
    label = `On track, about ${-deltaMin} min to spare`;
  } else {
    status = 'on';
    label = 'Right on pace';
  }

  return {
    workFrac: total ? done / total : 0,
    timeFrac: allotted ? Math.min(1, elapsed / allotted) : 0,
    elapsed,
    allotted,
    projected,
    deltaMin,
    status,
    label,
  };
}
