// A short burst of confetti for a finished workout. Purely decorative: it
// sits above the page, ignores taps, and is skipped for people who have
// asked their phone for less motion.

const COLOURS = ['#2a58f5', '#7d9cff', '#ffffff', '#f2a011', '#13151a'];

export function celebrate() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  canvas.setAttribute('aria-hidden', 'true');
  const scale = Math.min(2, window.devicePixelRatio || 1);
  const W = (canvas.width = window.innerWidth * scale);
  const H = (canvas.height = window.innerHeight * scale);
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');

  // Two cannons, one from each bottom corner, firing up and inwards.
  const bits = Array.from({ length: 90 }, (_, i) => {
    const fromLeft = i % 2 === 0;
    const angle = (fromLeft ? -Math.PI / 3 : (-2 * Math.PI) / 3) + (Math.random() - 0.5) * 0.9;
    const speed = (0.9 + Math.random() * 0.9) * H * 0.022;
    return {
      x: fromLeft ? 0 : W,
      y: H * 0.92,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: (6 + Math.random() * 7) * scale,
      spin: Math.random() * Math.PI,
      turn: (Math.random() - 0.5) * 0.4,
      colour: COLOURS[i % COLOURS.length],
    };
  });

  const started = performance.now();
  const LIFE = 1900;
  (function frame(now) {
    const age = now - started;
    if (age > LIFE) return canvas.remove();
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = Math.min(1, (LIFE - age) / 500);
    for (const b of bits) {
      b.vy += H * 0.0007; // gravity
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.spin += b.turn;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.spin);
      ctx.fillStyle = b.colour;
      ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
      ctx.restore();
    }
    requestAnimationFrame(frame);
  })(started);
}
