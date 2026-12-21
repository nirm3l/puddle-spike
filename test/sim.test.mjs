// Runs the page's own rules in Node: node --test test/
import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.match(/<script id="sim">([\s\S]*?)<\/script>/)[1];
const sim = new Function(src + ';return{newGame,step,newBot,runBot,award,W,BR,InputLog,InputPlayer}')();

// Small seeded generator so results repeat.
const seeded = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

function match(l0, l1, seed) {
  const S = sim.newGame(11), bots = [sim.newBot(l0, 0), sim.newBot(l1, 1)], rnd = seeded(seed);
  let t = 0;
  for (; S.phase !== 'over' && t < 3600; t += 1 / 120) {
    sim.step(S, bots.map(b => sim.runBot(b, S, 1 / 120, rnd)), 1 / 120);
    assert.ok(Number.isFinite(S.ball.x) && S.ball.x >= sim.BR - 40 && S.ball.x <= sim.W, 'ball stays in court');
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

test('needs a two point lead to win', () => {
  const S = sim.newGame(7), idle = [{ m: 0, j: 0 }, { m: 0, j: 0 }];
  S.score = [6, 6]; sim.award(S, 0);
  for (let i = 0; i < 200; i++) sim.step(S, idle, 1 / 120);
  assert.equal(S.phase, 'serve');
  sim.award(S, 0);
  for (let i = 0; i < 200; i++) sim.step(S, idle, 1 / 120);
  assert.equal(S.phase, 'over');
});

test('host replays guest ticks in order despite loss, delay and reordering', () => {
  const log = new sim.InputLog(), player = new sim.InputPlayer(), rnd = seeded(7), sent = [], played = [], wire = [];
  for (let t = 0; t < 2400; t++) {
    const i = { m: Math.floor(t / 37) % 3 - 1, j: t % 50 < 12 };
    log.add(i); sent[log.k] = i;
    if (t % 4 === 0 && rnd() > .1) wire.push({ at: t + 6 + rnd() * 8, k: log.k, h: log.runs() });
    for (let n = wire.length; n--;) if (wire[n].at <= t) { const [d] = wire.splice(n, 1); player.feed(d.k, d.h); }
    const v = player.next();
    if (player.k > 0) { played.push(player.k); assert.deepEqual(v, sent[player.k]); }
    log.ack(player.k);
  }
  assert.ok(played.every((k, n) => !n || k - played[n - 1] >= 0 && k - played[n - 1] <= 2));
  assert.ok(log.k - player.k < 40, `behind by ${log.k - player.k} ticks`);
});

test('bad guest packets are ignored', () => {
  const p = new sim.InputPlayer();
  for (const [k, h] of [[NaN, []], [5, 'x'], [5, [[1, 0, 1e9]]], [5, [['a', 0, 1]]], [5, [null]]]) p.feed(k, h);
  assert.equal(p.k, -1);
});
