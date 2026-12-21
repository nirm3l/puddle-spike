// Runs the page's own rules in Node: node --test test/
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="sim">([\s\S]*?)<\/script>/)[1];
const sim = new Function(src + ';return{newGame,step,newBot,runBot,award,W,BR,Session,packGame}')();

// Small seeded generator so results repeat.
const seeded = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function match(l0, l1, seed) {
  const S = sim.newGame(11), bots = [sim.newBot(l0, 0), sim.newBot(l1, 1)], rnd = seeded(seed);
  let t = 0;
  for (; S.phase !== 'over' && t < 3600; t += 1 / 120) {
    sim.step(S, bots.map(b => sim.runBot(b, S, 1 / 120, rnd)), 1 / 120);
    assert.ok(Number.isFinite(S.ball.x) && S.ball.x >= sim.BR && S.ball.x <= sim.W - sim.BR, 'ball stays in court');
  }
  return { S, t, winner: S.score[0] > S.score[1] ? 0 : 1 };
}
function rate(a, b, n = 40) {
  let w = 0, t = 0, h = 0, p = 0;
  for (let i = 0; i < n; i++) {
    const flip = i % 2, r = flip ? match(b, a, i + 1) : match(a, b, i + 1);
    assert.equal(r.S.phase, 'over', 'match finishes');
    w += r.winner === flip; t += r.t; h += r.S.hits; p += r.S.points;
  }
  console.log(`level ${a} beats ${b}: ${w}/${n}, ${(t / n).toFixed(0)}s a match, ${(h / p).toFixed(1)} touches a point`);
  return w / n;
}

test('bot levels are ordered', () => {
  assert.ok(rate(1, 0) >= .8);
  assert.ok(rate(2, 1) >= .8);
  rate(0, 0); rate(2, 2);
});

test('a fourth touch gives the point away', () => {
  const S = sim.newGame(11);
  S.phase = 'rally'; S.side = 0; S.touch = 3;
  Object.assign(S.ball, { x: 250, y: 370, vx: 0, vy: 50 });
  for (let i = 0; i < 30 && S.phase === 'rally'; i++) sim.step(S, [{ m: 0, j: 0 }, { m: 0, j: 0 }], 1 / 120);
  assert.deepEqual(S.score, [0, 1]);
});

test('a blob cannot push the ball through the net', () => {
  const S = sim.newGame(11);
  S.phase = 'rally'; S.b[0].x = 440;
  Object.assign(S.ball, { x: 463, y: 440, vx: 0, vy: 100 });
  for (let i = 0; i < 40; i++) { sim.step(S, [{ m: 1, j: 0 }, { m: 0, j: 0 }], 1 / 120); assert.ok(S.ball.y < 290 || S.ball.x <= 463); }
});

test('needs a two point lead to win', () => {
  const S = sim.newGame(7), idle = [{ m: 0, j: 0 }, { m: 0, j: 0 }];
  S.score = [6, 6]; sim.award(S, 0);
  for (let i = 0; i < 200; i++) sim.step(S, idle, 1 / 120);
  assert.equal(S.phase, 'serve');
  sim.award(S, 0);
  for (let i = 0; i < 200; i++) sim.step(S, idle, 1 / 120);
  assert.equal(S.phase, 'over');
});

// Two devices on a simulated network. Times are in ms; each device has its own frame rate and clock drift.
function online({ ping, jitter = 0, loss = 0, drift = 0, freezes = [], seconds = 60, seed = 1, corrupt = -1 }) {
  const rnd = seeded(seed), wire = [], dev = [0, 1].map(i => ({ s: new sim.Session(i, 9, 11), acc: 0, next: i * 7, busy: 0, fps: i ? 60 : 50, keys: { m: 0, j: false, r: false }, change: 0 }));
  const lag = [], ahead = [], pending = [null, null];
  for (let t = 0; t < seconds * 1000; t++) for (const [i, d] of dev.entries()) {
    for (const f of freezes) if (f.who === i && t === f.at) d.busy = t + f.ms;
    if (t < d.busy || t < d.next) continue;
    const dt = t - (d.last ?? t); d.last = t; d.next = t + 1000 / d.fps;
    if (t >= d.change) { const j = rnd() < .5; d.keys = { m: Math.floor(rnd() * 3) - 1, j, r: false }; d.change = t + 80 + rnd() * 400; pending[i] = { t, k: d.s.k + 1 }; }
    for (let n = wire.length; n--;) if (wire[n].to === i && wire[n].at <= t) { d.s.receive(JSON.parse(wire[n].p)); wire.splice(n, 1); }
    const o = pending[1 - i]; if (o && d.s.got >= o.k && t > 5000) { lag.push(t - o.t); pending[1 - i] = null; }
    d.acc += Math.min(300, dt) / 1000 * d.s.speed * (1 + (i ? drift : 0));
    while (d.acc >= 1 / 120) { d.acc -= 1 / 120; if (!d.s.advance(d.keys)) d.acc = 0; }
    if (corrupt === t) d.s.S.ball.x += 5;
    if (rnd() >= loss) wire.push({ to: 1 - i, at: t + ping / 2 + rnd() * jitter, p: JSON.stringify(d.s.packet()) });
    if (t > 5000) ahead.push(d.s.T - d.s.got - 1);
  }
  const [a, b] = dev.map(d => d.s), c = Math.min(a.confirmedTick, b.confirmedTick), at = s => sim.packGame(c === s.T ? s.S : s.saved.get(c)).join();
  const med = v => v.sort((x, y) => x - y)[v.length >> 1];
  return { a, b, equal: at(a) === at(b), apart: Math.abs(a.T - b.T), ahead: med(ahead), lag: med(lag), p95: lag[lag.length * .95 | 0] };
}
const NETS = {
  'same wifi': { ping: 10, jitter: 5 },
  'city': { ping: 40, jitter: 15, loss: .02 },
  'mobile data': { ping: 90, jitter: 40, loss: .05, drift: .002 },
  'bad mobile': { ping: 180, jitter: 60, loss: .1, drift: -.002 },
  'freezing phone': { ping: 40, jitter: 15, loss: .02, freezes: [8, 15, 22, 30, 40, 48].map((s, n) => ({ at: s * 1000, who: n % 2, ms: 500 })) },
};
for (const [name, o] of Object.entries(NETS)) test('online, ' + name, () => {
  const r = online(o);
  console.log(`${name}: guesses ${r.ahead} ticks ahead, input known to friend after ${r.lag} ms (p95 ${r.p95}), clocks ${r.apart} ticks apart, ${r.a.S.points} points`);
  assert.ok(r.equal, 'both devices hold the same game');
  assert.equal(r.b.fixes, 0, 'no state had to be corrected');
  assert.ok(r.a.S.points > 5);
  assert.ok(r.apart <= 6);
  assert.ok(r.lag < o.ping / 2 + (o.jitter || 0) + 45);
});
test('a diverged device is repaired from the host', () => {
  const r = online({ ping: 40, seconds: 12, corrupt: 6004 });
  assert.ok(r.equal);
});
test('bad packets are ignored', () => {
  const s = new sim.Session(0, 9, 11), ok = { s: 9, n: 1, t: 0, k: 1, a: -1, v: 0, h: [[0, 0, 2]] };
  for (const bad of [null, {}, { ...ok, s: 8 }, { ...ok, k: 1e9 }, { ...ok, h: [[0, 0, 1e9]] }, { ...ok, h: [[5, 0, 1]] }, { ...ok, h: [null] }, { ...ok, v: 'x' }]) assert.equal(s.receive(bad), false);
  assert.equal(s.receive(ok), true);
  assert.equal(s.receive(ok), false);
});
