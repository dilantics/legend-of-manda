// Headless tests for Legend of Manda: loads index.html, fakes the screen and audio,
// and plays the game through every animal, item, active, stage reward, shop, swap screen and game over.
// Run with: npm test   (Node 22 or newer, no installs needed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

function boot() {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({ createRadialGradient: () => grad }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const canvasL = {}, winL = {};
  const canvas = { getContext: () => ctx, addEventListener: (t, f) => (canvasL[t] = f), focus() {}, getBoundingClientRect: () => ({ top: 0, left: 0, width: 768, height: 432 }), setPointerCapture() {} };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), type: '', buffer: null, connect: x => x, start() {}, stop() {}, setPeriodicWave() {} });
  let clock = 0, now = 0;
  const frames = [];
  const store = {};
  const g = {
    document: { getElementById: () => canvas, addEventListener() {}, fonts: null, hidden: false },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (t, f) => (winL[t] = f),
    window: { AudioContext: function () { return { get currentTime() { return clock }, state: 'running', sampleRate: 8000, destination: {}, resume: () => Promise.resolve(), createGain: node, createOscillator: node, createBufferSource: node, createBiquadFilter: node, createPeriodicWave: () => ({}), createBuffer: (c, l) => ({ getChannelData: () => new Float32Array(l) }) } } },
    performance: { now: () => now },
    requestAnimationFrame: f => frames.push(f),
    __MANDA_TEST__: true
  };
  new Function(...Object.keys(g), 'globalThis.__MANDA_TEST__=true;' + code)(...Object.values(g));
  const T = globalThis.__MANDA__;
  const key = (k, up) => (up ? winL.keyup : winL.keydown)({ key: k, preventDefault() {}, repeat: false });
  const step = n => { for (let i = 0; i < n; i++) { const f = frames.shift(); now += 16.7; clock += 0.0167; f && f(now) } };
  const heal = () => { if (T.P) T.P.hp = T.P.max };
  return { T, key, step, heal };
}
const LANES = [56, 92, 128, 164, 200];

test('title screen starts a run', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  assert.equal(T.st, 'title');
  for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'play');
  assert.equal(T.G.stage, 1);
});

test('every animal weapon attacks without errors', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  for (const w of T.WEAPONS) {
    if (!T.P.own.includes(w.id)) T.P.own.push(w.id);
    T.equip(w.id);
    for (let i = 0; i < 200 && T.st === 'play'; i++) { heal(); step(1); if (i % 40 === 0) key(i % 80 ? 'w' : 's') }
    assert.equal(T.st, 'play', w.id);
    if (T.finite(w.id)) assert.ok(T.P.ammo[w.id] >= 0, w.id + ' ammo');
  }
});

test('every item, synergy and active works', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  // hold every animal first, so picking up each item can complete its synergy
  for (const w of T.WEAPONS) if (!T.P.own.includes(w.id)) T.P.own.push(w.id);
  for (const it of T.ITEMS) { T.addItem(it.id); for (let i = 0; i < 40; i++) { heal(); step(1) } }
  assert.equal(T.P.list.length, T.ITEMS.length);
  for (const w of T.WEAPONS) { T.equip(w.id); for (let i = 0; i < 60; i++) { heal(); step(1) } }
  assert.equal(T.G.syn.size, 7);
  for (const a of T.ACTIVES) { T.P.act = a.id; T.P.actC = a.charge; T.P.hp = T.P.max - 1; step(5); key(' '); step(5) }
  assert.equal(T.st, 'play');
});

test('stage rewards rotate animal chest, item chest, shop', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  const seen = [];
  const toChest = () => { if (T.chest) { T.P.lane = T.chest.lane; T.P.y = LANES[T.chest.lane]; T.P.to = T.P.from = T.chest.lane } };
  for (let s = 0; s < 6; s++) {
    let n = 0;
    while (T.G.phase === 'fight' && n++ < 6000) { heal(); step(1); for (const e of T.en.slice()) if (!e.fed && !e.dead) T.befriend(e, true) }
    seen.push(T.chest ? T.chest.kind : 'shop');
    key('d'); n = 0;
    while (T.st === 'play' && n++ < 4000) { heal(); toChest(); step(1) }
    key('d', true);
    if (T.st === 'slot') { key('Enter'); key('Enter') }
    if (T.st === 'swap') key('Enter');
    if (T.st === 'shop') { T.P.coins += 100; for (let i = 0; i < T.shop.rows.length - 1; i++) { key('Enter'); if (T.st === 'swap') key('Enter'); key('s') } key('Enter') }
    assert.equal(T.st, 'play', 'stage ' + (s + 1));
  }
  assert.deepEqual(seen, ['gun', 'item', 'shop', 'gun', 'item', 'shop']);
  assert.equal(T.G.stage, 7);
});

test('ammo runs out, switches animal, and boxes refill', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish');
  let n = 0; while (T.P.w === 'archerfish' && n++ < 4000) { heal(); step(1) }
  assert.notEqual(T.P.w, 'archerfish');
  assert.equal(T.P.ammo.archerfish, 0);
  T.takePickup({ x: 100, lane: 2, kind: 'brown' });
  assert.ok(T.P.ammo.archerfish > 0);
});

test('a full hand opens the swap screen, then game over returns to title', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  while (T.P.own.length < 10) T.P.own.push(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id);
  T.addWeapon(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id, 'shop');
  assert.equal(T.st, 'swap');
  key('Enter'); assert.equal(T.st, 'shop');
  T.st = 'play'; T.P.items.clear(); T.P.hp = 1; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  key('Enter'); assert.equal(T.st, 'title');
});

test('every music theme can play and transition', () => {
  const { T, key, step } = boot();
  step(2); key('x');
  for (const k of ['s', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'music');
  for (let i = 0; i < T.SONG_IDS.length; i++) {
    T.MUS.pick = i; let n = 0;
    while (T.MUS.cur !== T.SONG_IDS[i] && n++ < 600) step(1);
    assert.equal(T.MUS.cur, T.SONG_IDS[i]);
  }
});
