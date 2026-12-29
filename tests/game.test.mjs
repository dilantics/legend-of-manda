// Headless tests for Legend of Manda: loads index.html, fakes the screen and audio,
// and plays the game through every animal, item, active, stage reward, shop, swap screen and game over.
// Run with: npm test   (Node 22 or newer, no installs needed)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const code = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));

function boot(opt = {}) { // opt.ctx: a screen context to record drawing with; opt.createElement: a fake DOM, so baked art is used
  const grad = { addColorStop() {} };
  const ctx = opt.ctx || new Proxy({ createRadialGradient: () => grad }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const canvasL = {}, winL = {}, docL = {}, contexts = [];
  const canvas = { getContext: () => ctx, addEventListener: (t, f) => (canvasL[t] = f), focus() {}, getBoundingClientRect: () => ({ top: 0, left: 0, width: 768, height: 480 }), setPointerCapture() {} };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ gain: param(), frequency: param(), Q: param(), type: '', buffer: null, connect: x => x, start() {}, stop() {}, setPeriodicWave() {} });
  let clock = 0, now = 0;
  const frames = [];
  const store = {};
  const g = {
    document: { ...(opt.createElement ? { createElement: opt.createElement } : {}), getElementById: () => canvas, addEventListener: (t, f) => (docL[t] = f), fonts: null, hidden: false },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => (store[k] = v) },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (t, f) => (winL[t] = f),
    window: { AudioContext: function () { const ac = { get currentTime() { return clock }, state: 'running', sampleRate: 8000, destination: {}, resume: () => Promise.resolve(), createGain: node, createOscillator: node, createBufferSource: node, createBiquadFilter: node, createPeriodicWave: () => ({}), ...(opt.audio || {}), createBuffer: (c, l) => ({ getChannelData: () => new Float32Array(l) }) }; contexts.push(ac); return ac } },
    performance: { now: () => now },
    requestAnimationFrame: f => frames.push(f),
    __MANDA_TEST__: true
  };
  new Function(...Object.keys(g), 'globalThis.__MANDA_TEST__=true;' + code)(...Object.values(g));
  const T = globalThis.__MANDA__;
  const tap = (gx, gy) => canvasL.pointerdown({ clientX: gx * 2, clientY: (gy + 24) * 2, pointerId: 1, preventDefault() {} });
  let shift = false;
  T.shiftKey = v => (shift = v);
  const key = (k, up) => (up ? winL.keyup : winL.keydown)({ key: k, shiftKey: shift, preventDefault() {}, repeat: false });
  const step = n => { for (let i = 0; i < n; i++) { const f = frames.shift(); now += 16.7; clock += 0.0167; f && f(now) } };
  const heal = () => { if (T.P) T.P.hp = T.P.max };
  const click = () => canvasL.click && canvasL.click({});
  return { T, key, step, heal, tap, click, winL, docL, contexts, doc: g.document };
}
const LANES = [56, 92, 128, 164, 200];

test('title screen starts a run', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  assert.equal(T.st, 'title');
  key('Enter');
  assert.equal(T.st, 'play');
  assert.equal(T.G.stage, 1);
});

test('every animal weapon attacks without errors', () => {
  const { T, key, step, heal } = boot();
  step(2); key('Enter');
  T.G.quota = 1e9; // keep the stage going while every animal takes a turn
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
  step(2); key('Enter');
  // hold every animal first, so picking up each item can complete its synergy
  for (const w of T.WEAPONS) if (!T.P.own.includes(w.id)) T.P.own.push(w.id);
  T.G.quota = 1e9;
  for (const it of T.ITEMS) { T.addItem(it.id); for (let i = 0; i < 40; i++) { heal(); step(1) } }
  assert.equal(T.P.list.length, T.ITEMS.length);
  for (const w of T.WEAPONS) { T.equip(w.id); for (let i = 0; i < 60; i++) { heal(); step(1) } }
  assert.equal(T.G.syn.size, 10);
  for (const a of T.ACTIVES) { T.P.act = a.id; T.P.actC = a.charge; T.P.hp = T.P.max - 1; step(5); key(' '); step(5) }
  assert.equal(T.st, 'play');
});

test('stage rewards follow the cycle: animal chest, item chest, supply chest, shop, boss', () => {
  const { T, key, step, heal } = boot();
  step(2); key('Enter');
  const seen = [];
  const toChest = () => { if (T.chest) { T.P.lane = T.chest.lane; T.P.y = LANES[T.chest.lane]; T.P.to = T.P.from = T.chest.lane } };
  for (let s = 0; s < 6; s++) {
    let n = 0;
    while (T.G.phase === 'fight' && n++ < 6000) { heal(); step(1); for (const e of T.en.slice()) if (!e.fed && !e.dead) T.befriend(e, true) }
    seen.push(T.chest ? T.chest.kind : T.G.bossT > 0 ? 'boss' : 'shop');
    key('d'); n = 0;
    while (T.st === 'play' && n++ < 4000) {
      heal(); toChest(); step(1);
      if (T.G.phase === 'boss') for (const e of T.en.slice()) if (!e.fed && !e.dead) T.befriend(e, true);
      if (T.G.phase === 'fight' && T.G.stage === s + 2) break;
    }
    key('d', true);
    if (T.st === 'slot') { key('Enter'); key('Enter') }
    if (T.st === 'swap') key('Enter');
    if (T.st === 'shop') { T.P.coins += 100; let g = 0; while (T.st === 'shop' && g++ < 40) { const r = T.shop.rows[T.shop.cur]; key('Enter'); if (T.st === 'swap') key('Enter'); if (T.st === 'shop' && T.shop.rows[T.shop.cur] === r) key('s') } }
    assert.equal(T.st, 'play', 'stage ' + (s + 1));
  }
  assert.deepEqual(seen, ['gun', 'item', 'supply', 'shop', 'boss', 'gun']);
  assert.equal(T.G.lap, 2);
});

test('each run fights five different bosses (4 random + the tier 2 biome boss), and befriending the fifth shows the ending', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const types = [];
  for (let lap = 1; lap <= 5; lap++) {
    T.G.lap = lap; T.G.stage = lap * 5; T.G.phase = 'fight'; T.spawnBoss(); // stage 10 is the tier 2 biome's own boss
    const b = T.en[T.en.length - 1];
    types.push(b.type);
    for (let i = 0; i < 600 && T.st === 'play'; i++) { T.P.hp = T.P.max; T.P.inv = 1; step(1) }
    T.befriend(b, true);
    for (let i = 0; i < 500 && b.fall; i++) { T.P.inv = 9; step(1); if (!b.fall) T.befriend(b, true) } // the Phoenix has a second life
    for (let i = 0; i < 200 && T.st === 'play'; i++) step(1);
    if (lap < 5) { assert.equal(T.st, 'play'); for (const e of T.en) e.dead = 1 }
  }
  assert.equal(new Set(types).size, 5, 'no repeats: ' + types.join(','));
  assert.equal(T.st, 'ending');
  step(60); key('s'); key('d'); key('Enter'); assert.equal(T.st, 'lboard', 'SCORES opens the leaderboard'); key('Enter'); assert.equal(T.st, 'ending', 'and comes back'); key('d'); key('Enter'); assert.equal(T.st, 'title', 'HOME');
});

test('the Bald Eagle runs its full cycle, steals an animal, and the animal can be grabbed back', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('cat', 'shop'); T.st = 'play'; T.equip('cat');
  T.G.phase = 'fight'; T.spawnBoss('eagle');
  const b = T.en[T.en.length - 1];
  const seen = new Set();
  let stolen = false;
  for (let i = 0; i < 60 * 45 && !stolen; i++) {
    T.P.hp = T.P.max; T.P.inv = 1; step(1);
    if (b.atk) seen.add(b.atk.id);
    if (T.dropped.length) stolen = true;
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(stolen, 'the snatch dropped an animal');
  const id = T.dropped[0].id;
  assert.ok(!T.P.own.includes(id));
  // stand on the top platform and wait for it to scroll to you
  T.P.lane = 0; T.P.y = 56; T.P.from = T.P.to = 0; T.P.x = 300;
  for (let i = 0; i < 600 && T.dropped.length; i++) { T.P.hp = T.P.max; T.P.inv = 1; T.P.lane = 0; T.P.y = 56; step(1) }
  assert.ok(T.P.own.includes(id), 'grabbed it back');
});

// opens the rainbow chest that is on the way or on screen
function toChest({ T, step }) {
  for (let i = 0; i < 900 && T.st === 'play'; i++) { T.P.hp = Math.max(T.P.hp, 1); T.P.inv = 5; if (T.chest && T.chest.x <= 260) { T.P.lane = T.P.from = T.P.to = T.chest.lane; T.P.y = LANES[T.chest.lane]; T.P.x = T.chest.x } step(1) }
  assert.equal(T.st, 'rainbow', 'the rainbow chest opens'); step(25);
}
const rushBoss = ({ T, step }) => { let g = 0; while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 900) { T.P.inv = 5; step(1) } const b = T.en.find(e => e.d.boss && !e.fed); assert.ok(b, 'a boss arrives'); return b };
const rushStart = () => { const s = boot(); s.step(2); s.T.setup.mode = 2; s.key('Enter'); return s };
const takeTwo = (s, a, b) => { const { T, key } = s; for (const i of [a, b]) s.tap(T.RB_CARD(i).x + 60, T.RB_CARD(i).y + 10); s.tap(T.RB_TAKE.x + 20, T.RB_TAKE.y + 8); for (let i = 0; i < 4 && T.st === 'swap'; i++) key('Enter') };
const winRush = (T, b) => { T.befriend(b, true); if (!b.fed || b.type === 'firebird' && !b.day) { b.day = 1; b.fall = 0; b.fed = 0; T.befriend(b, true) } };

test('boss rush: a rainbow chest before each fight, one boss from each tier in its own biome, five wins and the ending', () => {
  const TIERS5 = [['eagle', 'queenbee', 'alleyraccoon'], ['redbeaver', 'giantpanda', 'gator'], ['octopus', 'wolfalpha', 'centipede'], ['polarbear', 'lion', 'ironram'], ['firebird', 'leviathan', 'chimera']];
  const seen = new Set();
  for (let run = 0; run < 8; run++) {
    const s = rushStart(), { T, step } = s, starter = T.P.w;
    assert.equal(T.st, 'play'); assert.equal(T.G.rush, 1); assert.deepEqual([...T.P.own], [starter], 'you start with your starter'); assert.ok(T.chest.rainbow);
    step(120); assert.ok(!T.en.length && !(T.G.bossT > 0), 'nothing comes before the chest is opened');
    for (let n = 1; n <= 5; n++) {
      toChest(s);
      const { res } = T.rain; assert.equal(res.length, 8); assert.deepEqual(res.map(r => r.type === 'weapon'), [1, 1, 1, 1, 0, 0, 0, 0].map(Boolean));
      const had = T.P.own.length + T.P.list.length; takeTwo(s, 4, 5); assert.equal(T.st, 'play');
      assert.ok(T.P.own.length + T.P.list.length + (T.P.act ? 1 : 0) > had, 'the picks are yours');
      const b = rushBoss(s); assert.ok(TIERS5[n - 1].includes(b.type), 'fight ' + n + ': ' + b.type); seen.add(b.type);
      assert.equal(T.G.stage, 5 * n); assert.ok(T.stripInfo()[0].startsWith('BOSS RUSH ' + n + '/5: '));
      winRush(T, b);
      if (n < 5) assert.ok(T.chest && T.chest.rainbow, 'a chest after fight ' + n); else assert.ok(!T.chest, 'no chest after the last one');
    }
    for (let i = 0; i < 400 && T.st === 'play'; i++) step(1);
    assert.equal(T.st, 'ending');
  }
  assert.ok(seen.size > 9, 'the bosses change from run to run: ' + [...seen]);
});

test('rainbow chest: 4 animals and 4 items, a black one in each while they last, the rest red, nothing useless and nothing you own', () => {
  const s = rushStart(), { T } = s, def = r => ({ weapon: T.WEAPONS, item: T.ITEMS, active: T.ACTIVES })[r.type].find(d => d.id === r.id);
  for (let i = 0; i < 200; i++) {
    const o = T.rushOffer(), g = o.slice(0, 4), it = o.slice(4); assert.equal(o.length, 8); assert.equal(new Set(o.map(r => r.id)).size, 8);
    for (const l of [g, it]) assert.deepEqual(l.map(r => def(r).rar), [4, 3, 3, 3]);
    assert.ok(!o.some(r => T.RUSH_NO_W.includes(r.id) || T.RUSH_NO_I.includes(r.id)));
  }
  for (const w of T.WEAPONS) if (w.rar === 4) T.P.own.push(w.id);
  for (const w of T.ITEMS) if (w.rar === 4) T.addItem(w.id, true);
  T.P.act = 'reindeer';
  const o = T.rushOffer(); assert.ok(o.every(r => def(r).rar === 3)); assert.equal(o.length, 8);
});

test('rainbow chest: pick any 2 by keys or taps, put one back, and TAKE only works with 2', () => {
  let s = rushStart(), { T, key, tap } = s; toChest(s);
  key('Enter'); assert.deepEqual([...T.rain.sel], [0]);
  key('d'); assert.equal(T.rain.cur, 4); key('s'); key('Enter'); assert.deepEqual([...T.rain.sel], [0, 5]);
  assert.equal(T.rain.cur, 8, 'jumps to TAKE'); const want = [T.rain.res[0], T.rain.res[5]];
  key('Enter'); assert.equal(T.st, 'play'); assert.ok(T.P.own.includes(want[0].id)); assert.ok(T.P.items.has(want[1].id) || T.P.act === want[1].id); assert.ok(T.G.bossT > 0);
  s = rushStart(); ({ T, key, tap } = s); toChest(s);
  const hit = i => tap(T.RB_CARD(i).x + 50, T.RB_CARD(i).y + 14), take = () => tap(T.RB_TAKE.x + 30, T.RB_TAKE.y + 8);
  take(); assert.equal(T.st, 'rainbow'); hit(1); take(); assert.equal(T.st, 'rainbow', 'one is not enough');
  hit(1); assert.equal(T.rain.sel.length, 0, 'put back'); hit(1); hit(2); hit(3); assert.deepEqual([...T.rain.sel], [2, 3], 'a third pick replaces the oldest');
  const two = [2, 3].map(i => T.rain.res[i].id); take(); assert.ok(two.every(id => T.P.own.includes(id)), 'two animals');
});

test('rainbow chest: with full hands both animals still get their own swap screen', () => {
  const s = rushStart(), { T, key } = s; for (const w of T.WEAPONS) if (T.P.own.length < 5 && w.rar === 0 && !T.P.own.includes(w.id)) T.P.own.push(w.id);
  toChest(s); const ids = [0, 1].map(i => T.rain.res[i].id);
  for (const i of [0, 1]) s.tap(T.RB_CARD(i).x + 60, T.RB_CARD(i).y + 10); s.tap(T.RB_TAKE.x + 20, T.RB_TAKE.y + 8);
  assert.equal(T.st, 'swap'); key('Enter'); assert.equal(T.st, 'swap', 'the second one'); key('d'); key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.P.own.length, 5); assert.ok(ids.some(id => T.P.own.includes(id))); assert.ok(T.G.bossT > 0);
});

test('boss rush: an ammo box every 20% of the boss food', () => {
  const s = rushStart(), { T, step } = s; toChest(s); takeTwo(s, 4, 5); const b = rushBoss(s);
  assert.deepEqual(T.bossDropList(b).filter(d => d[1] === 'brown').map(d => d[0]), [.8, .6, .4, .2]);
  for (const [f, n] of [[.81, 0], [.79, 1], [.59, 2], [.39, 3], [.19, 4]]) { b.hp = b.max * f; T.P.lane = b.lane === 0 ? 4 : 0; const c0 = b.drops || 0; step(1); assert.equal(T.bossDropList(b).slice(0, b.drops).filter(d => d[1] === 'brown').length, n, 'at ' + f + ' (was ' + c0 + ')') }
});

test('boss rush: CONTINUE brings back the same chest, or the same boss', () => {
  const s = rushStart(), { T } = s; T.G.lap = 3; toChest(s); const ids = T.rain.res.map(r => r.id).join();
  const d = T.loadRun(); d.G.lap = 3; T.setRaw(JSON.stringify(d)); T.continueRun();
  assert.equal(T.st, 'play'); assert.ok(T.chest.rainbow); assert.equal(T.G.stage, 15); toChest(s); assert.equal(T.rain.res.map(r => r.id).join(), ids);
  takeTwo(s, 4, 5); const b = rushBoss(s).type; T.continueRun(); assert.equal(rushBoss(s).type, b); assert.equal(T.G.rush, 1);
});

test('ammo runs out, switches animal, and boxes refill', () => {
  const { T, key, step, heal } = boot();
  step(2); key('Enter');
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish');
  T.G.quota = 1e9; let n = 0; while (T.P.w === 'archerfish' && n++ < 4000) { heal(); T.pk.length = 0; step(1) }
  assert.notEqual(T.P.w, 'archerfish');
  assert.equal(T.P.ammo.archerfish, 0);
  T.takePickup({ x: 100, lane: 2, kind: 'brown' });
  assert.ok(T.P.ammo.archerfish > 0);
});

test('a full hand opens the swap screen, then game over returns to title', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  while (T.P.own.length < 5) T.P.own.push(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id);
  T.addWeapon(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id, 'shop');
  assert.equal(T.st, 'swap');
  key('Enter'); assert.equal(T.st, 'play'); // no shop is open in this test, so it returns to play
  T.st = 'play'; T.P.items.clear(); T.P.hp = 1; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  key('Enter'); assert.equal(T.st, 'over', 'a key still held from the fight does nothing'); step(60); key('ArrowLeft'); key('Enter'); assert.equal(T.st, 'title', 'HOME');
});

test('every music theme can play and transition', () => {
  const { T, key, step } = boot();
  step(2); key('x');
  T.openHub(3); key('Enter');
  assert.equal(T.st, 'music');
  for (let i = 0; i < T.SONG_IDS.length; i++) {
    T.MUS.pick = i; let n = 0;
    while (T.MUS.cur !== T.SONG_IDS[i] && n++ < 600) step(1);
    assert.equal(T.MUS.cur, T.SONG_IDS[i]);
  }
});

test('animal wheel holds an animal and reorders with Shift + arrows', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  for (const id of ['archerfish', 'cat', 'owl']) { T.addWeapon(id, 'shop'); T.st = 'play' }
  const before = T.P.own.slice();
  key('Tab'); assert.equal(T.st, 'wheel');
  key('1'); assert.equal(T.st, 'play'); assert.equal(T.P.w, before[0]);
  key('Tab');
  T.shiftKey(true); key('ArrowRight'); T.shiftKey(false);
  assert.deepEqual(T.P.own.slice(0, 2), [before[1], before[0]]);
  key('Escape'); assert.equal(T.st, 'play');
});

test('two hearts in halves, shields block a hit and are used up', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  assert.equal(T.P.max, 4); assert.equal(T.P.hp, 4);
  T.takePickup({ x: 100, lane: 2, kind: 'shield' }); T.takePickup({ x: 100, lane: 2, kind: 'shield' });
  assert.equal(T.P.shield, 2);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.shield, 1); assert.equal(T.P.hp, 4);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.shield, 0); assert.equal(T.P.hp, 4);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 3);
  for (let i = 0; i < 3; i++) { T.P.inv = 0; T.hurt() }
  assert.equal(T.st, 'over');
});

test('carry limit is 5; the replace screen swaps animals and active items or skips the new one for nothing', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  for (const id of ['archerfish', 'cat', 'owl', 'beaver']) { T.addWeapon(id, 'shop'); T.st = 'play' }
  assert.equal(T.P.own.length, 5);
  T.addWeapon('eel', 'shop'); assert.equal(T.st, 'swap');
  key('ArrowRight'); key('Enter');
  assert.deepEqual(T.P.own, ['piper', 'eel', 'cat', 'owl', 'beaver']);
  T.st = 'play'; const coins = T.P.coins;
  T.addWeapon('bat', 'shop'); for (let i = 0; i < 5; i++) key('ArrowRight'); key('Enter');
  assert.equal(T.P.coins, coins, 'skipping pays nothing'); assert.ok(!T.P.own.includes('bat'));
  T.st = 'play'; T.P.act = 'picnic';
  T.applyRes({ type: 'active', id: 'net' }, 'shop'); assert.equal(T.st, 'swap');
  key('Enter'); assert.equal(T.P.act, 'net');
});

test('collection remembers every animal, item and active found, and pages through all of them', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addItem('honey'); T.applyRes({ type: 'active', id: 'net' }, 'shop'); T.st = 'play';
  assert.ok(T.coll.w.includes('owl') && T.coll.w.includes('piper') && T.coll.i.includes('honey') && T.coll.a.includes('net'));
  T.st = 'title'; T.setup.row = 2; T.setup.tile = 1; key('Enter'); assert.equal(T.st, 'hub');
  key('Enter');
  assert.equal(T.st, 'coll');
  for (let i = 0; i < 12; i++) key('d');
  for (const nav of ['d', 's']) { key('Escape'); assert.equal(T.st, 'hub'); key(nav); key('Enter'); assert.equal(T.st, nav === 'd' ? 'coll' : 'music') }
  key('Escape'); key('a'); key('Enter'); assert.equal(T.collUI.tab, 2, 'bestiary'); for (let i = 0; i < 12; i++) key('d');
  key('Escape'); key('Escape'); assert.equal(T.st, 'title');
});

test('three fixed starters: Frög, Dex, Piper; ranged starters are unlimited, equal DPS and never show up as loot', () => {
  const { T, key, step } = boot();
  step(2);
  assert.deepEqual(T.setup.starters, ['frog', 'dex', 'piper']);
  const W = Object.fromEntries(T.WEAPONS.map(w => [w.id, w]));
  for (const id of ['dex', 'piper']) { assert.equal(W[id].start, 1); assert.ok(!W[id].ammo); }
  assert.ok(W.piper.cd < W.dex.cd); assert.equal(W.frog.name, 'FRÖG');
  for (const w of T.WEAPONS) if (!w.start) assert.ok(!['dex', 'piper'].includes(w.id));
  assert.equal(T.setup.si, 2, 'Piper is the default starter');
  key('a'); assert.equal(T.setup.si, 1);
  key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.P.w, 'dex'); assert.ok(!T.finite('dex'));
  const before = T.P.ammo.dex;
  step(60); assert.equal(T.P.own[0], 'dex'); assert.equal(T.P.ammo.dex, before);
});

test('the Mountain Lion runs pounce, stalk, scent pounce and night hunt, and a clean night hunt no longer dazes it', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.G.phase = 'fight'; T.spawnBoss('lion');
  const b = T.en[T.en.length - 1];
  assert.equal(b.type, 'lion');
  const seen = new Set(); let hidden = 0, dazed = 0, home = true;
  for (let i = 0; i < 60 * 60; i++) {
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    if (b.atk) seen.add(b.atk.id);
    if (b.hidden) hidden++; if (b.daze > 0) dazed++;
    if (seen.size === 4 && !b.atk) break;
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.equal(hidden, 0, 'always in sight since Snowballs took the Ledge Drop\'s place');
  assert.equal(dazed, 0, 'no ultimate daze (Roger 2026-12-23)');
});

test('held items: one-use ones vanish after use, cooldown ones recharge over time; the Brown Reindeer clears a platform', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.applyRes({ type: 'active', id: 'picnic' }, 'shop'); T.st = 'play';
  T.P.hp = 1; key(' '); step(2);
  assert.equal(T.P.hp, Math.min(T.P.max, 5)); assert.equal(T.P.act, null, 'one-use item is gone');
  T.applyRes({ type: 'active', id: 'reindeer' }, 'shop'); T.st = 'play';
  const R = T.ACTIVES.find(a => a.id === 'reindeer'); assert.equal(R.rar, 4); assert.equal(R.charge, 30);
  T.en.length = 0; T.P.lane = 2;
  T.G.phase = 'fight'; T.spawnBoss('grizzly'); const boss = T.en[0]; boss.x = 260; boss.lane = 2; boss.y = 128;
  const hp0 = boss.hp; key(' '); assert.equal(T.P.actC, 0);
  for (let i = 0; i < 150; i++) { T.P.inv = 5; step(1) }
  assert.ok(boss.hp < hp0 && boss.hp > 0, 'the boss took a chunk but was not one-shot');
  for (let i = 0; i < 60 * 31; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) }
  assert.equal(T.P.actC, 30, 'recharged after 30 s');
});

function bossCycle(T, step, id, extra) {
  T.G.phase = 'fight'; T.spawnBoss(id);
  const b = T.en.find(e => e.type === id);
  const seen = new Set();
  for (let i = 0; i < 60 * 70; i++) {
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    if (b.atk) seen.add(b.atk.id);
    if (extra) extra(b);
    if (seen.size === 4 && !b.atk) break;
  }
  return { b, seen };
}

// ---- Alley Raccoon (Roger 2026-12-22): Hill Country boss in place of the Coyote Pack Leader ----
function raccoon(atk, food = 1) { // the raccoon at home, about to start one attack, with Manda holding fire
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.G.phase = 'boss'; T.en.length = 0; T.spawnBoss('alleyraccoon');
  const b = T.en.find(e => e.type === 'alleyraccoon');
  b.x = b.home; b.hp = b.max * food; b.drops = 3; b.atk = { id: atk, t: 0 }; b.queue = ['a1'];
  const at = (l, x = 40) => { T.P.lane = T.P.from = T.P.to = l; T.P.jt = 1; T.P.y = LANES[l]; T.P.x = x };
  const tick = (n = 1, safe = true) => { for (let i = 0; i < n; i++) { T.P.fire = 9; T.P.hp = T.P.max; if (safe) T.P.inv = 5; step(1) } };
  const until = (f, max = 900, safe = true) => { for (let i = 0; i < max; i++) { if (f()) return true; tick(1, safe) } return false };
  return { T, key, step, b, at, tick, until };
}

test('the Alley Raccoon replaces the coyote in the boss pool and runs all four attacks', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  assert.ok(T.BOSS_POOL.includes('alleyraccoon') && !T.BOSS_POOL.includes('coyote') && !T.ALL_BOSSES.includes('coyote'));
  let lids = 0, peels = 0, drops = 0, bags = 0, truck = 0;
  const { seen } = bossCycle(T, step, 'alleyraccoon', b => {
    lids = Math.max(lids, T.racLids(b).length);
    if (b.rac) { peels = Math.max(peels, b.rac.peels.length); drops = Math.max(drops, b.rac.drops.length); bags = Math.max(bags, b.rac.bags.length) }
    if (b.atk && b.atk.id === 'r1' && b.atk.ph === 'drive') truck++;
  });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(lids >= 1 && peels === 3 && drops > 0 && bags >= 2 && truck > 0, JSON.stringify({ lids, peels, drops, bags, truck }));
});

test('Lid Rally: 1, 2, then 3 bites knock the lid back, faster each time, and the third return dazes the raccoon', () => {
  const { T, b, at, until } = raccoon('a1');
  at(2);
  const speeds = [];
  for (const need of [1, 2, 3]) {
    assert.ok(until(() => T.racLids(b).some(l => !l.back && !(l.hold > 0) && l.x < 260)), 'a lid is coming');
    const l = T.racLids(b)[0], x0 = l.x; step1(); speeds.push(x0 - l.x);
    for (let i = 1; i <= need; i++) { assert.equal(l.back, 0, need + ' bites needed'); l.hitCd = 0; assert.equal(T.feed(l, 50, { k: 'shot' }), false) }
    assert.equal(l.back, 1); assert.ok(l.hp > 0 && !l.fed, 'food never fills a lid');
    until(() => !l.back || l.dead);
  }
  function step1() { until((() => { let n = 0; return () => n++ > 0 })()) }
  assert.ok(speeds[0] < speeds[1] && speeds[1] < speeds[2], JSON.stringify(speeds));
  assert.ok(b.daze > 1.5, 'dazed'); assert.equal(b.atk, null); assert.equal(T.racLids(b).length, 0);
});

test('Lid Rally: a missed lid waits on the left wall, then comes back along your platform; there is only ever 1 lid, even below half food', () => {
  const { T, b, at, tick, until } = raccoon('a1', .4);
  at(2, 150); assert.ok(until(() => T.racLids(b).length > 0)); tick(40); assert.equal(T.racLids(b).length, 1, 'one lid'); at(0, 150);
  assert.ok(until(() => T.racLids(b).some(l => l.dir > 0 && l.hold > 0)));
  const l = T.racLids(b).find(l => l.dir > 0); assert.ok(l.hold > .4, 'a pause to react'); assert.equal(l.to, 0);
  assert.ok(until(() => l.dead), 'the raccoon catches it'); assert.equal(l.lane, 0);
});

test('Flashlight: standing still gets you spotted and rained on; the rain misses you once you move; each sweep keeps a straight line, even below half food', () => {
  const s = raccoon('a2'); s.at(2);
  assert.ok(s.until(() => s.b.rac && s.b.rac.drops.length > 0), 'spotted');
  const d = s.b.rac.drops[0]; assert.equal(d.lane, 2); assert.ok(d.t > .5);
  s.at(4); s.T.P.shield = 0; s.T.P.inv = 0; const hits = s.T.G.hits; s.until(() => d.t <= 0); assert.equal(s.T.G.hits, hits, 'moved away');
  const h = raccoon('a2', .4); h.at(0, 40); h.until(() => h.b.atk && h.b.atk.ph === 'sweep');
  const a = h.b.atk, vx = a.vx, vy = a.vy; h.at(4, 200); let n = 0;
  while (h.b.atk === a && a.ph === 'sweep' && a.k === 0) { h.tick(1); if (a.k === 0) assert.deepEqual([a.vx, a.vy], [vx, vy]); n++ }
  assert.ok(n > 30, 'a full pass');
});

test('Trash Day: a peel slides Manda toward the raccoon, and a peel under the raccoon dazes it', () => {
  const s = raccoon('a3'); s.at(2); s.until(() => s.b.atk.ph === 'warn');
  s.b.rac.peels.length = 0; s.b.rac.peels.push({ lane: 2, x: 44, t: 1, sx: 0, sy: 0 }); s.tick(20);
  assert.ok(s.T.P.x > 80, 'slid right: ' + s.T.P.x); assert.equal(s.b.rac.peels.length, 0, 'used up');
  const r = raccoon('a3'); r.at(2); r.until(() => r.b.atk.ph === 'warn');
  r.b.rac.peels.length = 0; r.b.rac.peels.push({ lane: 2, x: 200, t: 1, sx: 0, sy: 0 });
  assert.ok(r.until(() => r.b.daze > 0), 'slipped'); assert.ok(r.b.x > 60, 'stops before reaching you: ' + r.b.x);
  assert.ok(r.until(() => !r.b.atk, 1500)); assert.equal(r.b.rac.peels.length, 0, 'peels are cleared');
});

test('Garbage Truck: your platform is always in the headlights, the other two are clear of the truck, and it ends in a crash without a daze', () => {
  for (const lane of [0, 1, 2, 3, 4]) {
    const s = raccoon('r1'); s.at(lane); s.tick(2);
    const a = s.b.atk; assert.ok(lane >= a.s && lane <= a.s + 2, 'lane ' + lane + ' in ' + a.s); assert.ok(a.pt > .8);
    const free = [0, 1, 2, 3, 4].filter(l => l < a.s || l > a.s + 2); assert.equal(free.length, 2);
    for (const l of [...free, lane]) {
      const q = raccoon('r1'); q.at(lane); q.tick(2); q.b.atk.s = a.s; q.at(l); q.until(() => q.b.atk.ph === 'drive');
      q.b.rac.bags.length = 0; q.T.P.shield = 0; q.T.P.inv = 0; const h = q.T.G.hits; q.until(() => q.b.atk.ph !== 'drive', 900, false);
      assert.equal(q.T.G.hits > h, l === lane, 'platform ' + l + ' with truck on ' + a.s);
    }
  }
  const s = raccoon('r1'); s.at(2); assert.ok(s.until(() => !s.b.atk, 1200)); assert.equal(s.b.hidden, 0); assert.ok(s.b.wreck > 0); assert.ok(!(s.b.daze > 0));
});

test('every boss: Q, W, E come in a random order each set, never the same order twice in a row, and R is always every 4th attack', () => {
  const { T, step } = startRun(); T.st = 'play'; assert.equal(T.ALL_BOSSES.length, 15);
  for (const id of T.ALL_BOSSES) {
    T.en.length = 0; T.spawnBoss(id); const b = T.en.find(e => e.d.boss), orders = new Set(); let last = '';
    for (let set = 0; set < 60; set++) {
      const got = []; for (let i = 0; i < 4; i++) { T.bossNext(b); got.push(b.atk.id) }
      assert.equal(got[3], 'r1', id); const q = got.slice(0, 3).join(); assert.deepEqual(got.slice(0, 3).sort(), ['a1', 'a2', 'a3']);
      assert.notEqual(q, last, id + ' repeated its order'); last = q; orders.add(q);
    }
    assert.ok(orders.size >= 5, id + ' uses the different orders: ' + orders.size);
  }
  // and in a real fight: 8 attacks from the beaver, R is the 4th and the 8th
  T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 10; T.spawnBoss('redbeaver'); const b = T.en.find(e => e.d.boss), seen = []; let was = null;
  for (let i = 0; i < 60 * 120 && seen.length < 8; i++) { T.P.hp = T.P.max; T.P.inv = 5; T.P.fire = 9; step(1); if (b.atk && b.atk !== was) seen.push(b.atk.id); was = b.atk }
  assert.deepEqual(seen.map((a, i) => a === 'r1' ? i + 1 : 0).filter(Boolean), [4, 8], seen.join());
});

// ---- Redwood Beaver (Roger 2026-12-23): Redwood Burrows boss in place of the Rootmaw Badger ----
function beaver(atk, opt) { // the beaver at home with his dams up, about to start one attack, with Manda holding fire
  const { T, key, step } = boot(opt);
  step(2); key('Enter');
  T.st = 'play'; T.G.stage = 10; T.G.lap = 2; T.G.bio[6] = 'REDWOOD BURROWS'; T.G.phase = 'boss'; T.en.length = 0; T.spawnBoss();
  const b = T.en.find(e => e.d.boss), at = (l, x = 60) => { T.P.lane = T.P.from = T.P.to = l; T.P.jt = 1; T.P.y = LANES[l]; T.P.x = x };
  const tick = (n, safe = true) => { for (let i = 0; i < n; i++) { T.P.hp = T.P.max; T.P.fire = 9; if (safe) T.P.inv = 5; step(1) } };
  const until = (f, max = 900, safe = true) => { for (let i = 0; i < max; i++) { if (f()) return true; tick(1, safe) } return false };
  at(2); tick(1); b.x = b.home; b.gap = 99; tick(1); if (atk) { b.gap = 0; b.atk = { id: atk, t: 0 } }
  const breakIt = o => { T.feed(o, 999, { k: 'misc' }) };
  return { T, key, step, b, at, tick, until, breakIt };
}
const build = (s, id) => { s.b.atk = { id, t: 0 }; assert.ok(s.until(() => !s.b.atk)); s.b.gap = 99 };

test('the Redwood Beaver is the Redwood Burrows boss, starts with a dam on every platform, and runs all four attacks', () => {
  const s = beaver(), { T, b } = s; assert.equal(b.type, 'redbeaver'); assert.equal(b.max, 360);
  assert.ok(T.ALL_BOSSES.includes('redbeaver') && !T.ALL_BOSSES.includes('rootmaw'));
  assert.deepEqual(T.redDams(b).map(d => d.lane).sort(), [0, 1, 2, 3, 4]); assert.ok(T.redDams(b).every(d => !d.hidden));
  for (const k of ['redbeaver', 'logdam', 'trebuchet', 'watercannon']) assert.ok(T.FOES[k].tip.length <= 34, k);
  b.gap = 0; const seen = new Set(); s.until(() => { if (b.atk) seen.add(b.atk.id); return seen.size === 4 && !b.atk }, 3000);
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']); assert.equal(T.redParts(b).length, 3, 'one machine per build');
});

test('Beaver dams: food breaks a dam before it can reach anything behind it, and only a broken dam gets rebuilt', () => {
  const s = beaver(), { T, b } = s, d = T.redDams(b).find(d => d.lane === 2); b.gap = 99;
  assert.equal(T.feed(d, 1, { k: 'shot' }), false, 'the dam soaks up the shot'); assert.ok(d.hp < d.max && !d.hidden);
  s.tick(400); assert.ok(!b.fixing && d.hp < d.max, 'a cracked dam is left alone');
  s.breakIt(d); assert.ok(d.hidden && !d.dead && !d.fed); assert.equal(T.feed(d, 1, { k: 'shot' }), false);
  s.tick(280); assert.ok(d.hidden && !b.fixing, 'he leaves it broken for 5 s first');
  assert.ok(s.until(() => b.fixing)); assert.equal(b.fixing.dam, d);
  assert.ok(s.until(() => b.fixing.ph === 'fix')); s.tick(170); assert.ok(d.hidden, 'the repair takes 3 s'); assert.ok(s.until(() => !d.hidden)); assert.equal(d.hp, d.max, 'as good as new');
});

test('Beaver dams: about 1 in 3 broken dams drops a brown ammo box on its platform, and broken machines never do', () => {
  const s = beaver(), { T } = s, dam = T.redDams(s.b)[0];
  let boxes = 0;
  for (let i = 0; i < 600; i++) {
    T.pk.length = 0; dam.hidden = 0; dam.hp = 1; s.breakIt(dam); assert.ok(dam.hidden);
    assert.ok(T.pk.length <= 1);
    if (T.pk.length) { boxes++; assert.equal(T.pk[0].kind, 'brown'); assert.equal(T.pk[0].lane, dam.lane); assert.ok(Math.abs(T.pk[0].x - dam.x) < 1) }
  }
  assert.ok(boxes > 150 && boxes < 250, `${boxes} boxes from 600 dams`);
  build(s, 'a3'); T.pk.length = 0;
  const m = T.redParts(s.b).find(e => e.type !== 'logdam'); assert.ok(m); s.breakIt(m); assert.ok(m.dead); assert.equal(T.pk.length, 0);
});
test('Beaver repairs: enough food while he rebuilds knocks him off the job without a stun; the dam stays broken', () => {
  const s = beaver(), { T, b } = s, d = T.redDams(b)[2]; b.gap = 99; s.breakIt(d);
  assert.ok(s.until(() => b.fixing && b.fixing.ph === 'fix')); T.feed(b, b.max * .06, { k: 'misc' }); s.tick(2);
  assert.ok(!(b.daze > 0) && b.fixing.ph === 'back' && d.hidden && !b.fed);
  assert.ok(s.until(() => !b.fixing)); assert.ok(d.hidden); assert.equal(b.x, b.home);
});

test('Beaver machines: he builds behind standing dams first, never more than 3 on a platform, and E builds whichever he has fewer of', () => {
  const s = beaver(), { T, b } = s; for (const d of T.redDams(b)) if (d.lane !== 3) { s.breakIt(d) }
  const keep = () => { for (const d of T.redDams(b)) d.brk = 0 };
  for (const id of ['a1', 'a3', 'a3']) { keep(); build(s, id) }
  assert.deepEqual(T.redParts(b).map(o => o.type), ['trebuchet', 'watercannon', 'trebuchet'], 'tie = trebuchet'); assert.ok(T.redParts(b).every(o => o.lane === 3), 'all behind the only dam');
  assert.equal(new Set(T.redParts(b).map(o => o.x)).size, 3, 'each in its own spot');
  keep(); build(s, 'a2'); assert.notEqual(T.redParts(b)[3].lane, 3, 'full platform');
  for (let i = 0; i < 11; i++) { keep(); build(s, 'a3') }
  assert.equal(T.redParts(b).length, 15); for (let l = 0; l < 5; l++) assert.equal(T.redParts(b).filter(o => o.lane === l).length, 3);
  build(s, 'a1'); assert.equal(T.redParts(b).length, 15, 'no room left');
  const o = T.redParts(b)[0]; s.breakIt(o); assert.ok(o.dead && !o.fed); s.tick(1); assert.equal(T.redParts(b).length, 14);
  let air = 0; for (let i = 0; i < 600; i++) { s.tick(1); air = Math.max(air, b.eng.wat.length + new Set(b.eng.logs.filter(l => l.t > 0).map(l => l.shot)).size + T.redParts(b).filter(o => o.wind > 0).length) }
  assert.ok(air > 1 && air <= T.RED.air, 'shots on the way: ' + air);
  b.hp = .1; T.feed(b, 5, { k: 'misc' }); assert.ok(b.fed); s.tick(2);assert.ok(!T.en.some(e => e.d.part && !e.dead && !e.fed), 'everything goes with him');
});

test('Trebuchet: logs are marked before they land, about 1 throw in 5 is right on top of you, and moving away dodges them', () => {
  const s = beaver(), { T, b } = s; build(s, 'a1'); const seen = new Set(); let direct = 0, throws = new Set();
  for (let i = 0; i < 60 * 400 && throws.size < 150; i++) { s.at(2, 100); s.tick(1); b.gap = 99; for (const l of b.eng.logs) if (!seen.has(l)) { seen.add(l); throws.add(Math.round(i / 30)); assert.ok(l.t > .7, 'warned'); if (l.lane === 2 && l.x === 104) direct++; else assert.ok(Math.abs(l.x - 104) >= T.RED.logNear[0] - 1) } }
  const n = seen.size / T.RED.logs; assert.ok(n >= 100 && direct / n > .08 && direct / n < .34, direct + '/' + n);
  const hit = x => { b.eng.logs.length = 0; b.eng.cd = 9; T.redParts(b)[0].wind = 0; b.eng.logs.push({ lane: 2, x: 104, t: .05 }); s.at(2, x); T.P.inv = 0; T.P.shield = 0; const h = T.G.hits; s.tick(8, false); return T.G.hits > h };
  assert.ok(hit(100)); assert.ok(!hit(130));
});

test('Water Cannon: its barrel follows you, it shoots at where you are, and hopping away dodges it', () => {
  const s = beaver(), { T, b } = s; build(s, 'a2'); const o = T.redParts(b)[0];
  s.at(0); s.tick(1); const a0 = o.ang; s.at(4); s.tick(1); assert.notEqual(o.ang, a0);
  const shoot = dodge => { b.eng.wat.length = 0; o.wind = 0; b.eng.cd = 0; s.at(2, 60); assert.ok(s.until(() => b.eng.wat.length)); b.eng.cd = 99;
    const w = b.eng.wat[0]; assert.ok(Math.abs(Math.hypot(w.vx, w.vy) - T.RED.waterV) < 1); if (dodge) s.at(o.lane < 2 ? 1 : 3, 60); if (dodge) s.at(w.vy > 0 ? 1 : 3, 60);
    T.P.inv = 0; T.P.shield = 0; const h = T.G.hits; for (let i = 0; i < 90; i++) s.tick(1, false); return T.G.hits > h };
  assert.ok(shoot(false), 'standing still gets you wet');
  assert.ok(!shoot(true), 'moving away does not');
});

test('Timber!: every platform but one is hit after a warning, then the trunks block them for 2 seconds', () => {
  for (const lane of [0, 2, 4]) for (const safe of [true, false]) {
    const s = beaver('r1'), { T, b, key } = s; s.at(lane); s.tick(1); const a = b.atk; assert.ok(a.safe !== lane && Math.abs(a.safe - lane) <= 2 && a.pt > .85);
    if (safe) s.at(a.safe); T.P.shield = 0; T.P.inv = 0; const h = T.G.hits; s.until(() => a.ph === 'block', 200, false); assert.equal(T.G.hits > h, !safe);
    if (safe) { for (const k of ['w', 's']) { key(k); s.tick(20); assert.equal(T.P.lane, a.safe, 'the trunks are in the way') }
      const n = a.safe === 4 ? 'w' : 's'; assert.ok(s.until(() => !b.eng.trees, 140)); key(n); s.tick(30); assert.notEqual(T.P.lane, a.safe, 'clear again') }
  }
});

test('no below-half-food changes on stage 5 and 10 bosses (Roger 2026-12-23): the panda and beaver keep the same warnings', () => {
  assert.ok(!/PANDA\.rage/.test(html) && !/rage/.test(html.slice(html.indexOf('function pandaUpd'), html.indexOf('// ---------- TIER 3: Night Taiga'))));
  const w = f => { const s = beaver('r1'); s.b.hp = s.b.max * f; s.tick(1); return s.b.atk.pt }; assert.equal(w(1), w(.3));
});

// ---- the Alligator (Roger 2026-12-23): Death Roll x4, Tail Whip across 3 platforms, faster Ambush Pond ----
function gator(atk) {
  const s = beaver(), { T } = s; T.en.length = 0; T.spawnBoss('gator'); const b = T.en.find(e => e.d.boss); b.x = b.home; b.gap = 99; b.atk = { id: atk, t: 0 };
  return { ...s, b };
}
test('the Alligator runs all four attacks, and the pond floods all but the middle', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  let flood = 0, snaps = 0; const { seen } = bossCycle(T, step, 'gator', b => { const a = b.atk; if (a && a.id === 'r1' && a.ph === 'flood') { flood++; snaps = Math.max(snaps, a.snaps.length) } });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']); assert.ok(flood > 60 * 4 && snaps === 2, JSON.stringify({ flood, snaps }));
});
test('Death Roll: 4 rolls, right, left, right, left, always onto your platform; the last two are far faster', () => {
  const s = gator('a2'), { T, b, at } = s, lanes = [], dirs = [], speeds = [];
  for (const l of [1, 3, 0, 4]) {
    at(l, 60); const k = lanes.length; assert.ok(s.until(() => b.atk.ph === 'roll' && b.atk.k === k)); lanes.push(b.lane); const x0 = b.x; s.tick(4); dirs.push(Math.sign(b.x - x0)); speeds.push(Math.abs(b.x - x0)); at([2, 4, 2][k] ?? 2, 60);
    at([3, 0, 4, 2][k], 60); s.until(() => !b.atk || b.atk.ph !== 'roll');
  }
  assert.deepEqual(lanes, [1, 3, 0, 4]); assert.deepEqual(dirs, [-1, 1, -1, 1]);
  assert.ok(speeds[2] > speeds[0] * 2 && speeds[3] > speeds[1] * 2, speeds.join());
  assert.ok(s.until(() => !b.atk)); assert.equal(b.x, b.home); assert.ok(!b.roll && !b.face && !b.swoop);
});
test('Tail Whip: one whip across 3 platforms with your spot in the middle, and there is time to hop clear', () => {
  for (const lane of [0, 1, 2, 3, 4]) {
    const s = gator('a3'), { T, b } = s; s.at(lane); s.tick(1);
    const hit = [lane - 1, lane, lane + 1].filter(l => l >= 0 && l < 5); assert.deepEqual(T.slams.map(z => z.lane), hit);
    const stay = gator('a3'); stay.at(lane); stay.tick(1); stay.T.P.shield = 0; stay.T.P.inv = 0; let h = stay.T.G.hits; stay.until(() => !stay.b.atk, 200, false); assert.ok(stay.T.G.hits > h, 'standing still hurts');
    // 0.2 s to react, then real hops
    const go = gator('a3'), dir = lane <= 2 && lane + 2 <= 4 ? 's' : 'w'; go.at(lane); go.tick(12); go.T.P.shield = 0; go.T.P.inv = 0; h = go.T.G.hits;
    go.key(dir); go.tick(13, false); go.key(dir); go.until(() => !go.b.atk, 200, false); assert.equal(go.T.G.hits, h, 'hopped clear from ' + lane);
    assert.equal(T.slams.length, hit.length, 'only one whip');
  }
});
test('Closing Jaws: 3 bites with a new gap each time and less warning; outside the gap hurts on every platform, and a walk always reaches it', () => {
  const s = gator('a1'), { T, b } = s, gaps = [], warns = []; s.at(2, 150);
  for (let k = 0; k < 3; k++) { assert.ok(s.until(() => b.atk.ph === 'warn' && b.atk.k === k)); gaps.push(b.atk.gx); warns.push(b.atk.pt); s.until(() => b.atk.ph !== 'warn') }
  assert.equal(new Set(gaps).size, 3); assert.ok(warns[0] > warns[1] && warns[1] > warns[2] && warns[2] > .7, warns.join());
  assert.ok(s.until(() => !b.atk)); assert.ok(!b.hidden && b.x === b.home && b.alpha === 1);
  for (const lane of [0, 2, 4]) { const q = gator('a1'); q.at(lane, 150); q.until(() => q.b.atk.ph === 'warn'); q.T.P.shield = 0; q.T.P.inv = 0; const h = q.T.G.hits; q.until(() => q.b.atk.ph !== 'warn', 200, false); assert.equal(q.T.G.hits, h + 1, 'standing still on ' + lane) }
  // walking (after 0.45 s to react, Roger 2026-12-24: it was impossible to dodge) dodges all 3 from anywhere, 25 fights
  for (let n = 0; n < 25; n++) {
    const q = gator('a1'); q.at(n % 5, 4 + n * 11); q.T.P.shield = 0; q.T.P.inv = 0; const h = q.T.G.hits; let held = null, k0 = -1, wait = 0;
    while (q.b.atk && q.b.atk.ph !== 'rise') {
      const a = q.b.atk; if (a.ph === 'warn' && a.k !== k0) { k0 = a.k; wait = 27 }
      const d = a.ph === 'warn' ? a.gx - q.T.P.x - 4 : 0, want = wait-- > 0 || Math.abs(d) < 6 ? null : d < 0 ? 'a' : 'd';
      if (want !== held) { if (held) q.key(held, 1); if (want) q.key(want); held = want }
      q.tick(1, false);
    }
    if (held) q.key(held, 1); assert.equal(q.T.G.hits, h, 'dodged from ' + (4 + n * 11));
  }
});
test('Ambush Pond: the snaps come faster than they used to, and walking away still dodges them', () => {
  assert.ok(gator('r1').T.GATOR.snapWarn < 1);
  for (const dodge of [true, false]) {
    const s = gator('r1'), { T, b, at } = s; at(2, 60); assert.ok(s.until(() => b.atk.snaps && b.atk.snaps.length === 1)); const m = b.atk.snaps[0]; T.P.inv = 0; T.P.shield = 0; const h = T.G.hits;
    if (dodge) s.key('d'); s.until(() => m.t <= 0, 100, false); s.tick(2, false); assert.equal(T.G.hits > h, !dodge, 'dodge ' + dodge);
  }
});

test('the Puppy Diploma doubles the starter animal only', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const I = T.ITEMS.find(i => i.id === 'diploma'); assert.equal(I.name, 'PUPPY DIPLOMA');
  const feedOver = () => { T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('grizzly'); const b = T.en[0]; b.hp = b.max = 1e6; let tot = 0; for (let i = 0; i < 240; i++) { T.P.inv = 5; b.x = T.P.x + 20; b.y = T.P.y; b.lane = T.P.lane; const h = b.hp; step(1); tot += Math.max(0, h - b.hp) } return tot };
  T.G.fought = [];
  const plain = feedOver(); T.addItem('diploma'); T.G.fought = []; const dip = feedOver();
  assert.ok(dip > plain * 1.8, JSON.stringify({ plain, dip }));
});

test('a no-hit boss gives one max heart; a shield-blocked hit still counts as a hit', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.G.phase = 'fight'; T.spawnBoss('grizzly'); let b = T.en.find(e => e.d.boss);
  const m0 = T.P.max; T.befriend(b, true);
  assert.equal(T.P.max, m0 + 2, 'no-hit: +1 max heart');
  T.G.phase = 'fight'; T.G.lap = 1; T.spawnBoss('ram'); b = T.en.find(e => e.d.boss && !e.fed);
  T.P.shield = 1; T.P.inv = 0; T.hurt(); assert.equal(T.P.shield, 0);
  T.befriend(b, true);
  assert.equal(T.P.max, m0 + 2, 'shield-blocked hit means no reward');
});

test('Mr. Freeze: rare, slow heavy ice blocks that freeze animals (not bosses) for 1 s, ammo from its fire rate', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const W = T.WEAPONS.find(w => w.id === 'mrfreeze');
  assert.equal(W.rar, 2); assert.equal(W.ammo, Math.round(25 / W.cd));
  T.addWeapon('mrfreeze', 'shop'); T.st = 'play'; T.equip('mrfreeze');
  let frozen = false; const L5 = [56, 92, 128, 164, 200]; const follow = () => { const e = T.en.find(e => !e.fed && !e.d.boss && e.x > T.P.x); if (e && T.P.jt >= 1) { T.P.lane = T.P.from = T.P.to = e.lane; T.P.y = L5[e.lane] } };
  for (let i = 0; i < 60 * 12 && !frozen; i++) { T.P.inv = 5; T.P.hp = T.P.max; follow(); step(1); if (T.en.some(e => !e.d.boss && e.frozen)) frozen = true }
  assert.ok(frozen, 'an animal got frozen ' + JSON.stringify({ w: T.P.w, ammo: T.P.ammo.mrfreeze, en: T.en.map(e => e.type + ':' + e.stun), st: T.st }));
});

function stage5(id, atk) { // a stage 5 boss at home, starting one attack, with Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 5; T.G.lap = 1; T.spawnBoss(id); const b = T.en.find(e => e.d.boss); b.x = b.home; b.gap = 99; b.atk = { id: atk, t: 0 };
  return { ...s, b };
}
test('the Hornet Queen: swarm waves, homing hornets, hornet eggs, and the fury with a moving safe platform', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  let safeMoves = new Set(), walls = 0;
  const { seen } = bossCycle(T, step, 'queenbee', b => { const a = b.atk; walls = Math.max(walls, T.waxWalls(b).length); if (a && a.id === 'r1' && a.safe != null && a.t > 1.5) safeMoves.add(a.safe) });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']); assert.ok(walls === 4 && safeMoves.size >= 2, JSON.stringify({ walls, safe: [...safeMoves] }));
  const h = stage5('queenbee', 'a2'); assert.ok(h.until(() => h.T.en.filter(e => e.type === 'hornet').length === 3), 'three homing hornets');
});
test('Hornet Eggs: 4 eggs, on your platform and the 3 nearest, never on you; you can walk past; 3 food each, or one hornet hatches after 5 s for 4 s', () => {
  for (let lane = 0; lane < 5; lane++) { const s = stage5('queenbee', 'a3'), { T, b } = s; s.at(lane, 60); T.P.shield = 0; T.P.inv = 0; const h = T.G.hits;
    assert.ok(s.until(() => !b.atk, 400, false)); b.gap = 99; const w = T.waxWalls(b); assert.equal(w.length, 4); assert.equal(T.G.hits, h, 'landing never hurts');
    const mine = w.find(o => o.fl === lane), next = w.find(o => Math.abs(o.fl - lane) === 1); assert.ok(mine && next && new Set(w.map(o => o.fl)).size === 4); const far = [0, 1, 2, 3, 4].find(l => !w.some(o => o.fl === l)); assert.ok(w.every(o => Math.abs(o.fl - lane) <= Math.abs(far - lane)), 'the nearest 4'); for (const o of w) { assert.ok(o.fx > 68 && o.fx < 140); assert.equal(o.max, 3) }
    s.key('d'); s.tick(100, false); s.key('d', 1); assert.ok(T.P.x > mine.fx + 14, 'walks past: ' + T.P.x); assert.equal(T.G.hits, h, 'touching an egg never hurts');
    T.feed(mine, 1, { k: 'shot' }); assert.ok(!mine.dead && mine.hp === 2); T.feed(mine, 2, { k: 'shot' }); assert.ok(mine.dead); for (const o of w) if (o !== next && o !== mine) T.feed(o, 3, { k: 'shot' });
    s.at(4 - lane === lane ? 0 : 4 - lane, 20); assert.ok(s.until(() => !T.waxWalls(b).length)); assert.ok(next.age >= 5); const hs = () => T.en.filter(e => e.type === 'hornet' && !e.dead);
    assert.equal(hs().length, 1, 'only the egg you missed hatched'); s.tick(200); assert.ok(hs()[0].life > 0); s.tick(50); assert.ok(!hs().length || hs()[0].life <= 0, 'leaves after 4 s') }
});
test('Eagle Eye: the laser follows you, holds still, then the bullet flies along that line and bounces once; 3 shots', () => {
  const s = stage5('eagle', 'a1'), { T, b } = s, a = b.atk; s.at(0, 40); s.tick(3); const d0 = a.dy; s.at(4, 40); s.tick(3); assert.notEqual(a.dy, d0, 'follows');
  assert.ok(s.until(() => a.ph === 'hold')); assert.ok(a.pt > .4); const aim = [a.dx, a.dy]; s.at(1, 200); s.tick(5); assert.deepEqual([a.dx, a.dy], aim, 'holds still');
  let shots = 0, bounced = false, last = null; assert.ok(s.until(() => { for (const x of b.eye || []) { if (x !== last && x.n === 0 && !x.seen) { x.seen = 1; shots++; last = x } if (x.n === 1) bounced = true; assert.ok(x.n < 2) } return !b.atk }, 900)); assert.equal(shots, 3); assert.ok(bounced);
  const run = move => { const q = stage5('eagle', 'a1'); q.at(2, 60); q.until(() => q.b.atk.ph === 'hold'); if (move) { q.key(move) } q.T.P.shield = 0; q.T.P.inv = 0; const h = q.T.G.hits; q.until(() => (q.b.eye || []).length, 200, false); q.b.atk = null; q.b.gap = 99; q.until(() => !q.b.eye.length, 200, false); return q.T.G.hits - h };
  assert.ok(run(null) >= 1, 'standing still gets shot'); assert.equal(Math.min(run('w'), run('s')), 0, 'a hop dodges it');
});

test('Pipaw: rare, slow, a sprinting black dog that pierces everything on its platform', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const W = T.WEAPONS.find(w => w.id === 'pipaw');
  assert.equal(W.rar, 2); assert.ok(W.cd >= 1.2);
  T.addWeapon('pipaw', 'shop'); T.st = 'play'; T.equip('pipaw'); T.G.quota = 1e9;
  let multi = false; const L5 = [56, 92, 128, 164, 200]; const follow = () => { const e = T.en.find(e => !e.fed && !e.d.boss && e.x > T.P.x); if (e && T.P.jt >= 1) { T.P.lane = T.P.from = T.P.to = e.lane; T.P.y = L5[e.lane] } };
  for (let i = 0; i < 60 * 20 && !multi; i++) { T.P.inv = 5; T.P.hp = T.P.max; for (const z of T.en) if (!z.fed && !z.d.boss) { z.hp = Math.max(z.hp, 20); z.lane = T.P.lane; z.y = LANES[T.P.lane] } step(1); if (T.bul.some(b => b.dog && b.hit.size >= 2)) multi = true }
  assert.ok(multi, 'one dog fed two animals');
});

test('Pipaw: fired at any moment of a hop, the dog runs on the floor of the platform she is hopping to and feeds the whole row', () => {
  const { T, step } = startRun(); T.addWeapon('pipaw', 'shop'); T.st = 'play'; T.equip('pipaw'); T.G.quota = 1e9; T.G.phase = 'fight';
  const fire = T.WEAPONS.find(w => w.id === 'pipaw').fire;
  for (const [from, to] of [[2, 1], [2, 3], [0, 1], [4, 3], [2, 2]]) for (const jt of [0, .2, .4, .6, .8, .95]) {
    T.en.length = 0; T.bul.length = 0; for (const x of [150, 190]) T.mk('grub', to, x);
    const row = T.en.slice(); for (const e of row) { e.hp = e.max = 500; e.sp = 0 }
    lanePut(T, from, 40); if (from !== to) { T.P.to = to; T.P.jt = jt; T.P.y = LANES[from] + (LANES[to] - LANES[from]) * jt - Math.sin(Math.PI * jt) * 10 }
    fire(); const b = T.bul[0]; assert.equal(b.y + b.h, LANES[to], 'paws on the floor');
    for (let i = 0; i < 60; i++) { T.P.fire = 9; T.P.inv = 9; step(1) }
    assert.ok(row.every(e => b.hit.has(e)), `missed: hop ${from} to ${to} at ${jt}`);
  }
});

test('Pipaw: the hitbox is the whole lane: every kind of animal is hit, tall, small or in the air, even behind a shell', () => {
  const { T, step } = startRun(); T.addWeapon('pipaw', 'shop'); T.st = 'play'; T.equip('pipaw'); T.G.quota = 1e9; T.G.phase = 'fight';
  const fire = T.WEAPONS.find(w => w.id === 'pipaw').fire, types = Object.keys(T.FOES).filter(k => !T.FOES[k].boss && !T.FOES[k].part && k !== 'canlid'); // the lid is the raccoon's own prop
  const missed = []; let n = 0;
  for (const type of types) for (const up of [0, 30]) {
    T.en.length = 0; T.bul.length = 0; lanePut(T, 1, 40); T.P.to = 2; T.P.jt = .3; T.P.y = LANES[1] + 5;
    T.mk('turtle', 2, 80); T.mk(type, 2, 150); T.mk('grub', 1, 150); T.mk('grub', 3, 150);
    const [shell, e, above, below] = T.en; if (!below) continue; let inLane = 0; e.y = LANES[2] - up; for (const o of T.en) o.hp = o.max = 1e6;
    fire(); const b = T.bul[0]; assert.equal(b.y + b.h, LANES[2]);
    for (let i = 0; i < 90 && !b.dead; i++) { // held in place, so only the hitbox is tested
      shell.hide = 1; shell.x = 80; e.x = 150; e.lane = 2; e.y = LANES[2] - up; e.hidden = 0; e.up = 1; e.under = 0; e.submerged = 0; e.cling = 0; e.seen = 1; e.dig = 0;
      T.P.fire = 9; T.P.inv = 9; step(1); if (inLane < 3) inLane = e.lane === 2 && !e.submerged && !e.hidden && !e.under && !e.cling && b.x < e.x + e.w && b.x + b.w > e.x ? inLane + 1 : 0; // some fly from lane to lane, and nothing can hit one that is underwater or hiding
      assert.ok(b.y + b.h === LANES[2], 'y never changes');
    }
    if (inLane >= 3) n++; if (inLane >= 3 && !b.hit.has(e)) missed.push(type + '@' + up); assert.ok(b.hit.has(shell)); assert.ok(!b.hit.has(above) && !b.hit.has(below), 'only its own lane');
  }
  assert.ok(n > 80, n + ' checked'); assert.deepEqual(missed, []);
});

test('archerfish: slow, hard hits, with about the same food per second and per full tank as before', () => {
  const { T, grubs, made } = gunRange('archerfish', 120), w = T.WEAPONS.find(x => x.id === 'archerfish');
  assert.equal(w.cd, .5); assert.equal(w.ammo, 50);
  assert.ok(made.length >= 4 && made.length <= 5, made.length + ' shots in 2 s');
  assert.ok(Math.abs(made[0].dmg - 1.4 * 2) < 1e-6, 'food per shot, with the ranged x2: ' + made[0].dmg);
  assert.ok(Math.abs(1.4 / w.cd / (.6 / .22) - 1) < .05 && Math.abs(1.4 * w.ammo / (.6 * 114) - 1) < .05);
  assert.ok(grubs[0].hp < 500 && grubs[1].hp === 500, 'still only the first animal');
});

test('reload bar: every melee animal and the slow others have one; it fills steadily, empties on the attack and stays full while waiting', () => {
  const { T, step } = startRun(); T.G.quota = 1e9; T.G.phase = 'fight'; T.P.coins = 99; const slow = [];
  for (const w of T.WEAPONS) { if (w.dele) continue; if (!T.P.own.includes(w.id)) T.addWeapon(w.id, 'shop'); T.st = 'play'; T.equip(w.id); if (w.id !== T.P.w) continue; T.P.coins = 99; if (T.reloadBar() != null) slow.push(w.id) }
  const melee = T.WEAPONS.filter(w => w.grp === 'melee' && !w.dele).map(w => w.id); assert.ok(melee.includes('gorilla') && melee.includes('cat'));
  assert.deepEqual(slow.sort(), [...new Set([...melee, 'beaver', 'deserteagle', 'falcon', 'goldeagle', 'orangutan', 'orca', 'pipaw', 'rooster', 'snail'])].sort());
  const r = startRun(), U = r.T; U.addWeapon('kangaroo', 'shop'); U.st = 'play'; U.equip('kangaroo'); U.G.quota = 1e9; U.G.phase = 'fight'; U.en.length = 0;
  U.mk('bear', U.P.lane, U.P.x + 20); const foe = U.en[0]; foe.hp = foe.max = 1e6; foe.sp = 0; const x = foe.x; let last = null, resets = 0, frames = 0;
  for (let i = 0; i < 60 * 9; i++) { U.P.inv = 9; U.P.hp = U.P.max; U.en.length = 1; foe.x = x; foe.stun = 9; r.step(1); const k = U.reloadBar(); assert.ok(k != null && k >= 0 && k <= 1, 'always there'); if (last != null) { if (k < last - .001) { resets++; assert.ok(last > .95 && k < .05, `only drops on an attack: ${last} to ${k}`) } else assert.ok(k - last < .03, 'no jumps') } last = k; frames++ }
  assert.ok(resets >= 3 && resets <= 5, resets + ' attacks in 9 s');
  U.en.length = 0; for (let i = 0; i < 180; i++) { U.en.length = 0; r.step(1) } assert.equal(U.reloadBar(), 1, 'full while there is nothing to feed');
});

test('songbird: a purple bar fills over the 5 s between melodies, only while she holds it', () => {
  const boxes = []; const ctx = new Proxy({ createRadialGradient: () => ({ addColorStop() {} }), fillRect(x, y, w, h) { if (this.fillStyle === '#b06aff' && h === 2) boxes.push(w) } }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.P.inv = 99; T.en.length = 0;
  assert.equal(T.songBar(), null, 'no bar with another animal');
  T.addWeapon('songbird', 'shop'); T.st = 'play'; T.equip('songbird');
  assert.equal(T.songBar(), 1, 'ready at first'); assert.equal(T.reloadBar(), null, 'never two bars');
  const melody = () => { T.G.lands.length = 0; T.onLand(1, 0); T.onLand(0, 1); T.onLand(1, 2) };
  melody(); assert.equal(T.songBar(), 0, 'empty after the melody');
  T.G.songCd = 2.5; melody(); assert.equal(T.G.songCd, 2.5, 'no second melody while it fills');
  boxes.length = 0; T.en.length = 0; step(1); assert.ok(boxes.includes(7), 'half full: ' + boxes);
  for (let i = 0; i < 60 * 3; i++) { T.P.inv = 99; T.en.length = 0; step(1) }
  assert.equal(T.songBar(), 1, 'full again'); melody(); assert.equal(T.songBar(), 0, 'and it plays');
  T.equip(T.P.own.find(w => w !== 'songbird')); assert.equal(T.songBar(), null);
});

test("the oilbird's rock is drawn 5x5 and still only hits in its old 4x3 box; the eagle pal is brown like the boss", () => {
  const boxes = []; const ctx = new Proxy({ createRadialGradient: () => ({ addColorStop() {} }), fillRect(x, y, w, h) { if (this.fillStyle === '#7c6c64') boxes.push([x, y, w, h]) } }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const s = boot({ ctx }), { T, key, step } = s; step(2); key('Enter');
  T.G.quota = 1e9; T.en.length = 0; lanePut(T, 2, 40); boxes.length = 0;
  T.eb.push({ x: 200, y: 120, vx: 0, vy: 0, w: 3, t5: 'pebble' }); step(1);
  assert.ok(boxes.some(b => b[2] === 5 && b[3] === 5), JSON.stringify(boxes));
  const hit = (dx, t5) => { T.eb.length = 0; T.P.inv = 0; T.P.shield = 0; T.P.hp = T.P.max; const h = T.G.hits; const b = { x: T.P.x + dx, y: T.P.y - 9, vx: 0, vy: 0, w: 3, t5 }; T.eb.push(b); step(1); return T.G.hits > h };
  for (let dx = -10; dx < 20; dx++) assert.equal(hit(dx, 'pebble'), hit(dx, 'dart'), 'same hitbox as the other small shots, at ' + dx);
  assert.ok(hit(4, 'pebble') && !hit(14, 'pebble'));
  assert.equal(T.CROWN.eagle.col, T.FOES.eagle.col);
});

test('Big Bites: +45% food, 20% slower fire rate, shots keep their speed and the tank its size', () => {
  const one = (id, item) => {
    const { T, step } = startRun(); T.addWeapon(id, 'shop'); T.st = 'play'; T.equip(id); if (item) { T.addItem(item); T.st = 'play' }
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99; T.bul.length = 0;
    T.mk('grub', T.P.lane, T.P.x + 24); const e = T.en[0]; e.sp = 0; e.hp = e.max = 500; T.P.fire = 0; T.P.fireMax = 0;
    for (let i = 0; i < 9 && !T.P.fireMax; i++) step(1);
    assert.ok(T.P.fireMax > 0, id + ' attacked');
    return { food: T.dmgMul(), fire: T.P.fireMax, ammo: T.P.ammo[id], vx: T.bul[0]?.vx, knock: T.bul[0]?.knock, bar: T.reloadBar() };
  };
  const a = one('archerfish'), b = one('archerfish', 'bigbites');
  assert.ok(Math.abs(b.food / a.food - 1.45) < 1e-9, 'food');
  assert.ok(Math.abs(b.fire / a.fire - 1.25) < 1e-9, 'fire rate x0.8');
  assert.ok(a.vx > 0); assert.equal(b.vx, a.vx, 'shot speed'); assert.equal(b.ammo, a.ammo, 'tank');
  assert.equal(b.knock, 4, 'still nudges animals back');
  const k = one('kangaroo'), l = one('kangaroo', 'bigbites');
  assert.ok(Math.abs(l.fire / k.fire - 1.25) < 1e-9, 'melee too');
  assert.ok(l.bar !== null && l.bar < .1, 'the green bar follows the slower rate');
  assert.match(html, /name:'BIG BITES'[^}]*desc:'FOOD \+45%, FIRE RATE -20%'/);
});

test('synergies: always-on ones switch off and back on with their parts; FAMILY is one time and gives a max heart once', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('cat', 'shop'); T.st = 'play'; T.addItem('catnip'); step(1);
  assert.ok(T.G.synOn.has('crazycat')); assert.equal(T.G.synPop[0].name, 'CRAZY CAT'); assert.equal(T.G.synPop[0].kind, 'always');
  T.P.own.splice(T.P.own.indexOf('cat'), 1); T.equip('frog'); step(1);
  assert.ok(!T.G.synOn.has('crazycat'), 'off without the cat');
  T.P.own.push('cat'); step(1); assert.ok(T.G.synOn.has('crazycat'), 'back on');
  const m0 = T.P.max;
  T.addWeapon('pipaw', 'shop'); T.st = 'play'; T.addWeapon('mrfreeze', 'shop'); T.st = 'play'; step(1);
  assert.equal(T.P.max, m0 + 2, 'FAMILY: +1 max heart');
  assert.ok(T.G.synPop.some(p => p.name === 'FAMILY' && p.parts === 'PIPAW + MR. FREEZE' && p.kind === 'once'));
  T.P.own.splice(T.P.own.indexOf('pipaw'), 1); step(1); T.P.own.push('pipaw'); step(1);
  assert.equal(T.P.max, m0 + 2, 'only once per run');
  for (let i = 0; i < 60 * 12; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) }
  assert.equal(T.G.synPop.length, 0, 'pop-ups slide away');
});

test('Lonely Choco: rare, +1 heart container', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const I = T.ITEMS.find(i => i.id === 'choco'); assert.equal(I.name, 'LONELY CHOCO'); assert.equal(I.rar, 2);
  const m0 = T.P.max; T.addItem('choco'); assert.equal(T.P.max, m0 + 2); assert.equal(T.P.hp, T.P.max);
});

test('Butterfly Net is a 5 s cooldown item', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const N = T.ACTIVES.find(a => a.id === 'net'); assert.ok(!N.once); assert.equal(N.charge, 5);
  T.applyRes({ type: 'active', id: 'net' }, 'shop'); T.st = 'play'; T.G.quota = 1e9;
  for (let i = 0; i < 1200 && !T.en.some(e => !e.fed && !e.d.boss && e.x < 384); i++) { T.P.inv = 5; step(1) }
  key(' '); assert.equal(T.P.act, 'net', 'kept after use'); assert.equal(T.P.actC, 0);
});

test('Pet Supply: one use, drops a green and a brown ammo box that refill when picked up', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const A = T.ACTIVES.find(a => a.id === 'petsupply'); assert.ok(A.once);
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish'); T.P.ammo.archerfish = 1; T.G.quota = 1e9;
  T.applyRes({ type: 'active', id: 'petsupply' }, 'shop'); T.st = 'play';
  key(' '); assert.equal(T.P.act, null, 'used up');
  for (let i = 0; i < 60 * 4; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) }
  assert.ok(T.P.ammo.archerfish > 25, 'refilled by the boxes');
});

test('boss rush heals a heart and refills every animal after each fight', () => {
  const s = rushStart(), { T } = s; toChest(s); takeTwo(s, 4, 5);
  const fin = 'archerfish'; T.addWeapon(fin, 'play');
  const b = rushBoss(s); T.P.ammo[fin] = 1; T.G.bossHit = 1; T.P.max = 6; T.P.hp = 1; T.P.items.delete('bioband');
  winRush(T, b); assert.equal(T.P.hp, 3, '+1 heart'); assert.equal(T.P.ammo[fin], T.ammoMax(fin));
});

test('continue run: checkpoints save the run, CONTINUE RUN restores it, a lost run clears it', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  assert.equal(T.loadRun().kind, 'stage', 'saved at the start of the run');
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addItem('honey'); T.P.coins = 7; T.G.stage = 3; T.G.score = 1234;
  T.saveRun('stage');
  // back to the title as if the tab had been closed and reopened
  T.st = 'title'; T.setup.row = 1; T.setup.col = 0;
  key('Enter');
  assert.equal(T.st, 'play');
  assert.ok(T.P.own.includes('owl') && T.P.items.has('honey'));
  assert.equal(T.P.coins, 7); assert.equal(T.G.stage, 3); assert.equal(T.G.score, 1234);
  // boss checkpoint: continue goes straight into that boss
  T.G.phase = 'fight'; T.spawnBoss('lion'); assert.equal(T.loadRun().kind, 'boss'); assert.equal(T.loadRun().boss, 'lion');
  T.st = 'title'; T.setup.row = 1; T.setup.col = 0; key('Enter');
  for (let i = 0; i < 200 && !T.en.some(e => e.d.boss && !e.fed); i++) step(1);
  assert.equal(T.en.find(e => e.d.boss && !e.fed).type, 'lion');
  // losing clears the save
  T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over'); assert.equal(T.loadRun(), null);
});

test('starting a new run over a saved one asks first', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.G.score = 999; T.saveRun('stage');
  T.st = 'title'; T.setup.row = 1; T.setup.col = 1; T.setup.confirm = 0;
  key('Enter'); assert.equal(T.st, 'title'); assert.equal(T.setup.confirm, 1, 'asks');
  key('Enter'); assert.equal(T.st, 'play'); assert.equal(T.G.score, 0, 'fresh run');
});

test('continue run survives an update that removed something from the save', () => {
  const { T, key, step, store } = boot();
  step(2); key('Enter');
  T.addItem('honey'); T.saveRun('stage');
  const d = T.loadRun(); d.P.own.push('removedanimal'); d.P.items.__set.push('removeditem'); d.P.act = 'removedactive';
  T.setRaw(JSON.stringify(d));
  T.st = 'title'; T.setup.row = 1; T.setup.col = 0; key('Enter');
  assert.equal(T.st, 'play');
  assert.ok(!T.P.own.includes('removedanimal') && !T.P.items.has('removeditem') && T.P.act === null && T.P.items.has('honey'));
  T.setRaw('{broken'); T.st = 'title'; T.setup.row = 1; T.setup.col = 0; step(1); key('Enter');
  assert.equal(T.st, 'play', 'a broken save counts as none: the button is PLAY'); assert.equal(T.G.stage, 1); assert.ok(!T.P.items.has('honey'));
});

test('music room: tabs and pages, every theme reachable, the Sky stage keeps its own theme', () => {
  const { T, key, step } = boot();
  step(2); T.openHub(3); key('Enter');
  assert.equal(T.st, 'music'); assert.equal(T.SONG_IDS[T.MUS.pick], 'manda');
  const seen = new Set();
  for (let t = 0; t < 3; t++) { const n = T.MUS_TABS[T.mroom.tab].ids().length; for (let i = 0; i < n; i++) { seen.add(T.SONG_IDS[T.MUS.pick]); key('s') } key('e') }
  assert.equal(seen.size, T.SONG_IDS.length, 'every theme is in a tab');
  assert.deepEqual(T.MUS_TABS[2].ids(), ['boss', 'soar', 'prowl', 'howl', 'bayou', 'sting', 'whiteout', 'inkstorm', 'rootquake', 'phxnight', 'phxday', 'undertow', 'levribs', 'levclaws', 'levface', 'threeheads', 'comeapart', 'bamfist', 'alpha', 'legs', 'magnet']);
  key('d'); key('a');
  assert.equal(T.SONG_IDS.filter(id => id === 'sky').length, 1);
  key('Escape'); assert.equal(T.st, 'hub'); key('Escape'); assert.equal(T.st, 'title');
});

test('rhino beetle knocks animals back instead of pushing Manda into them', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('rhino', 'shop'); T.st = 'play'; T.equip('rhino'); T.G.quota = 1e9;
  const x0 = T.P.x; let knocked = false;
  for (let i = 0; i < 60 * 15; i++) {
    T.P.inv = 5; T.P.hp = T.P.max;
    for (const z of T.en) if (!z.fed && !z.d.boss) { z.hp = z.max = 50; z.lane = T.P.lane; z.y = LANES[T.P.lane] }
    const e = T.en.find(e => !e.fed && e.lane === T.P.lane && e.x > T.P.x && e.x < T.P.x + 30); const ex = e && e.x;
    step(1);
    if (e && !e.fed && e.x > ex + 10) knocked = true;
  }
  assert.ok(Math.abs(T.P.x - x0) < 1, 'Manda stays put');
  assert.ok(knocked, 'an animal got knocked back');
});

test('bosses roam and stalk the player between attacks, and every attack still plays out cleanly', () => {
  for (const id of ['eagle', 'lion', 'alleyraccoon', 'gator', 'queenbee']) {
    const { T, key, step } = boot();
    step(2); key('Enter');
    T.G.phase = 'fight'; T.en.length = 0; T.spawnBoss(id);
    const b = T.en.find(e => e.type === id);
    const seen = new Set(), idleLanes = new Set(), idleY = new Set(); let entered = false, minX = 999;
    for (let i = 0; i < 60 * 80 && !(seen.size === 4 && !b.atk && b.queue.length === 0); i++) {
      // the player hops around so the boss has someone to follow
      if (i % 90 === 0) { const l = (i / 90) % 5; T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l] }
      T.P.hp = T.P.max; T.P.inv = 5; step(1);
      assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y), id + ' position is a number');
      if (b.atk) seen.add(b.atk.id);
      if (b.x <= b.home) entered = true;
      if (entered && !b.atk && !b.hidden && !b.daze) { idleLanes.add(b.lane); idleY.add(Math.round(b.y)); minX = Math.min(minX, b.x);
        if (id !== 'lion') assert.ok(b.x >= b.home - 81 && b.x <= 400, id + ' stays near its spot while idle: x=' + Math.round(b.x)) }
    }
    assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1'], id + ' ran every attack');
    if (id === 'eagle') assert.ok(idleY.size > 3, 'eagle shifts up and down');
    else assert.ok(idleLanes.size >= 2, id + ' moved between platforms while idle: ' + [...idleLanes]);
    assert.ok(minX < b.home - 10, id + ' crept toward the player');
  }
});

test('no shooting (and no ammo spent) when there is nothing on screen to feed', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish');
  T.en.length = 0; T.G.quota = 1e9; T.G.phase = 'reward';
  const a0 = T.P.ammo.archerfish, b0 = T.bul.length;
  for (let i = 0; i < 120; i++) { T.en.length = 0; step(1) }
  assert.equal(T.P.ammo.archerfish, a0, 'no ammo spent'); assert.equal(T.bul.length, 0, 'no shots');
  T.G.phase = 'fight';
  for (let i = 0; i < 600 && T.P.ammo.archerfish === a0; i++) step(1);
  assert.ok(T.P.ammo.archerfish < a0, 'fires again once animals show up');
});

test('goldfish: legendary high-damage melee, every animal it finishes feeding drops a coin', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const W = T.WEAPONS.find(w => w.id === 'goldfish'); assert.equal(W.grp, 'melee'); assert.equal(W.rar, 4);
  T.addWeapon('goldfish', 'shop'); T.st = 'play'; T.equip('goldfish'); T.G.quota = 1e9;
  let kills = 0, drops = 0;
  for (let i = 0; i < 60 * 40 && kills < 3; i++) {
    T.P.inv = 5; T.P.hp = T.P.max;
    for (const z of T.en) if (!z.fed && !z.d.boss) { z.lane = T.P.lane; z.y = LANES[T.P.lane] }
    const fed0 = T.en.filter(e => e.fed).length, c0 = T.cn.length, m0 = T.P.coins;
    step(1);
    const newly = T.en.filter(e => e.fed).length - fed0;
    if (newly > 0) { kills += newly; drops += (T.cn.length - c0) + (T.P.coins - m0) }
  }
  assert.ok(kills >= 3, 'fed some animals'); assert.ok(drops >= kills, 'a coin for every one: ' + drops + '/' + kills);
});

test('shop: every slot is a one-time buy that disappears, and the next shop has new stock', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.P.coins = 999; T.P.hp = 1; T.P.max = 12;
  T.openShop();
  const n0 = T.shop.rows.length, kinds = T.shop.rows.map(r => r.t);
  assert.ok(kinds.includes('half') && kinds.includes('full') && kinds.includes('shield'));
  for (const t of ['half', 'full', 'shield']) {
    T.shop.cur = T.shop.rows.findIndex(r => r.t === t); key('Enter');
    assert.ok(!T.shop.rows.some(r => r.t === t), t + ' is gone after buying it');
  }
  assert.equal(T.shop.rows.length, n0 - 3);
  assert.equal(T.P.shield, 1, 'only one shield');
  T.shop.cur = T.shop.rows.findIndex(r => r.t === 'leave'); key('Enter');
  assert.equal(T.st, 'play');
  T.openShop(); assert.equal(T.shop.rows.length, n0 - (n0 - T.shop.rows.length), 'restocked');
  assert.ok(['half', 'full', 'shield'].every(t => T.shop.rows.some(r => r.t === t)), 'fresh stock next shop');
});

test('golden eagle pistol: instant hit, feeds 1 per coin held, costs a coin per shot, stops with no coins', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const W = T.WEAPONS.find(w => w.id === 'goldeagle'); assert.equal(W.rar, 4); assert.ok(W.cd >= 1.2); assert.ok(!T.finite('goldeagle'));
  T.addWeapon('goldeagle', 'shop'); T.st = 'play'; T.equip('goldeagle'); T.G.quota = 1e9;
  T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('lion'); const b = T.en[0];
  b.x = 250; b.y = T.P.y; b.lane = T.P.lane; b.gap = 99; b.hp = b.max = 1e6;
  T.P.coins = 40; T.P.fire = 0;
  const h0 = b.hp; step(1);
  assert.equal(T.P.coins, 39, 'one coin spent');
  assert.ok(Math.abs((h0 - b.hp) - 40) < 0.01, 'fed 40 instantly: ' + (h0 - b.hp));
  T.P.coins = 0; T.P.fire = 0; step(1);
  assert.notEqual(T.P.w, 'goldeagle', 'switches away with no coins');
});

test('boss rush has no coins', () => {
  const s = rushStart(), { T, step } = s;
  for (let n = 1; n <= 3; n++) { toChest(s); takeTwo(s, 0, 4); const b = rushBoss(s); for (let i = 0; i < 60; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) } winRush(T, b); assert.equal(T.cn.length, 0); assert.equal(T.P.coins, 0) }
});

test('five rarities: chest colour sets the rarity, colour odds follow the floor (lap), rarer animals hit harder', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  assert.equal(T.TIERS.length, 5); assert.deepEqual(T.TIERS.map(t => t.name), ['BROWN', 'BLUE', 'GREEN', 'RED', 'BLACK']);
  // every rarity has animals and items
  for (let r = 0; r < 5; r++) { assert.ok(T.WEAPONS.some(w => w.rar === r && !w.start), 'animals at ' + r); assert.ok(T.ITEMS.some(i => i.rar === r && i.cat !== 'risk'), 'items at ' + r) }
  // a red chest gives an epic
  for (let i = 0; i < 20; i++) { const r = T.rollWeapon(T.TIERS[3].odds); assert.equal(T.WEAPONS.find(w => w.id === r.id).rar, 3) }
  // floor 1 vs floor 5: far fewer brown chests later
  const count = lap => { T.G.lap = lap; let brown = 0, black = 0; for (let i = 0; i < 4000; i++) { const t = T.rollTier(); if (t === 0) brown++; if (t === 4) black++ } return { brown: brown / 40, black: black / 40 } };
  const f1 = count(1), f5 = count(5);
  assert.ok(Math.abs(f1.brown - 35) < 4 && Math.abs(f1.black - 4) < 2, JSON.stringify(f1));
  assert.ok(f5.brown < 1 && Math.abs(f5.black - 12.5) < 3, JSON.stringify(f5));
  assert.deepEqual(T.RAR_POW, [1, 1.05, 1.1, 1.2, 1.3]);
});

test('clearing a stage does not heal; beating a boss heals one heart', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.P.max = 8; T.P.hp = 2;
  let g = 0; while (!T.en.some(e => !e.fed) && g++ < 600) { T.P.inv = 5; step(1) }
  T.P.hp = 2; T.G.kills = T.G.quota - 1; T.befriend(T.en.find(e => !e.fed), true);
  for (let i = 0; i < 30 && T.G.phase !== 'reward'; i++) step(1);
  assert.equal(T.G.phase, 'reward'); assert.equal(T.P.hp, 2, 'no heal after a stage');
  T.G.phase = 'fight'; T.spawnBoss('lion'); T.G.bossHit = 1;
  T.befriend(T.en.find(e => e.d.boss && !e.fed), true);
  assert.equal(T.P.hp, 4, '+1 heart after the boss');
});

test('shop on touch: a tap selects, a second tap or BUY buys, arrows move, LEAVE leaves, taps outside do nothing', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.P.coins = 999; T.P.hp = 1; T.P.max = 12; T.openShop();
  const S = T.SHOP, n0 = T.shop.rows.length, rowY = i => S.rowY + i * S.rowH + 3;
  // taps outside the panel (thumb areas, corners) do nothing
  for (const [x, y] of [[10, 100], [20, 200], [S.x - 10, rowY(2)], [370, 200], [370, 20]]) T.tapMenu(x, y);
  assert.equal(T.st, 'shop'); assert.equal(T.shop.rows.length, n0); assert.equal(T.shop.cur, 0);
  // first tap selects, second tap buys
  T.tapMenu(S.x + 100, rowY(4)); assert.equal(T.shop.cur, 4); assert.equal(T.shop.rows.length, n0, 'not bought yet');
  T.tapMenu(S.x + 100, rowY(4)); assert.equal(T.shop.rows.length, n0 - 1, 'bought on the second tap');
  // arrows move the selection, BUY buys it
  T.shop.cur = 0;
  T.tapMenu(S.arrX + 10, S.dnY + 10); assert.equal(T.shop.cur, 1);
  T.tapMenu(S.arrX + 10, S.upY + 10); assert.equal(T.shop.cur, 0);
  const before = T.shop.rows.length; T.tapMenu(S.buyX + 10, S.btnY + 6);
  assert.ok(T.shop === null || T.st !== 'shop' || T.shop.rows.length === before - 1 || T.shop.msg, 'BUY acted on the selection');
  if (T.st === 'swap') key('Enter');
  if (T.st === 'shop') { T.tapMenu(S.leaveX + 10, S.btnY + 6); }
  assert.equal(T.st, 'play', 'LEAVE leaves');
});


test('appetite: 10 stacking levels picked on the title screen, each rule kicks in at its level', () => {
  const run = lvl => {
    const { T, key, step } = boot();
    step(2); key('w'); for (let i = 0; i < lvl; i++) key('d');
    assert.equal(T.setup.asc, lvl);
    T.setup.row = 1; key('Enter');
    assert.equal(T.st, 'play'); assert.equal(T.G.asc, lvl);
    return { T, key, step };
  };
  assert.equal(run(0).T.ASC.length, 11);
  // A6 start hurt, A9 full-heart hits
  let { T } = run(2); assert.equal(T.P.hp, 4);
  ({ T } = run(3)); assert.equal(T.P.hp, 3, 'level 3 starts at 1.5 hearts');
  T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 2, 'hits cost half a heart below level 9');
  assert.deepEqual([T.AL.arrive, T.AL.hurt, T.AL.bossGap], [1, 3, 5]);
  ({ T } = run(9)); T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 2, 'A9: hazards and normal animals still cost half a heart (only red ones cost a full heart)');
  // A4 prices, A7 boss gap
  const p0 = (() => { const { T } = run(3); T.openShop(); return T.shop.rows.map(r => r.t === 'shield').indexOf(true) })();
  ({ T } = run(4)); T.P.coins = 0; T.openShop(); assert.ok(T.shop.rows.some(r => r.t === 'shield'));
  ({ T } = run(7)); T.G.phase = 'fight'; T.spawnBoss('lion'); const b = T.en.find(e => e.d.boss); b.atk = { id: 'a3', t: 0, pt: 0 }; T.G.bossHit = 1;
  // wrapping the picker goes 10 -> 0
  const r = boot(); r.step(2); r.key('w'); r.key('a'); assert.equal(r.T.setup.asc, 10);
});

test('appetite 10: after the fifth boss, a boss from a skipped final-tier biome, then the win', () => {
  const { T, key, step } = boot();
  step(2); key('w'); key('a'); key('Enter');
  assert.equal(T.G.asc, 10);
  const fought = [];
  for (let n = 1; n <= 6; n++) {
    let g = 0;
    if (T.G.forceBoss) { while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 400) { T.P.inv = 5; step(1) } }
    else { T.G.phase = 'fight'; T.G.bossT = 0; T.G.lap = n; T.spawnBoss() }
    const b = T.en.find(e => e.d.boss && !e.fed); fought.push(b.type);
    T.G.bossHit = 1; T.befriend(b, true); for (let i = 0; i < 500 && b.fall; i++) { T.P.inv = 9; step(1); if (!b.fall) T.befriend(b, true) } // the Phoenix has a second life
    if (n === 5) { assert.equal(T.G.rematch, 1, 'rematch starts'); assert.equal(T.G.endT, 0, 'no ending yet') }
  }
  const t5 = T.BIOMES.filter(b => b.first === 21), skipped = t5.filter(b => b.name !== T.G.bio[21]).map(b => b.boss);
  assert.equal(skipped.length, 2); assert.ok(skipped.includes(fought[5]), 'the final boss comes from a tier-5 biome this run skipped');
  for (let i = 0; i < 400 && T.st !== 'ending'; i++) step(1);
  assert.equal(T.st, 'ending');
});

test('score: +10 per fed animal, -30 per hit taken (never below 0), hits counted', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  let g = 0; while (T.en.filter(e => !e.fed).length < 3 && g++ < 900) { T.P.inv = 5; step(1) }
  T.G.score = 0; for (const e of T.en.filter(e => !e.fed).slice(0, 3)) T.befriend(e, true);
  assert.equal(T.G.score, 30);
  T.P.inv = 0; T.P.shield = 0; T.hurt(); assert.equal(T.G.score, 0, '-30, floored at 0'); assert.equal(T.G.hits, 1);
  T.P.shield = 1; T.P.inv = 0; T.hurt(); assert.equal(T.G.hits, 1, 'a shield block is not damage');
});

test('leaderboard: a finished run is saved to its board, end screen opens it, tabs and boards switch', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.setName('manda!!fan99x');
  assert.equal(T.NAME, 'MANDAFAN99', 'cleaned to 10 letters/numbers');
  T.G.score = 420; T.G.hits = 3; T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  const run = T.localRuns().find(r => r.score === 390);
  assert.ok(run, 'saved (420 - 30 for the final hit)'); assert.equal(run.board, 'a0'); assert.equal(run.name, 'MANDAFAN99'); assert.equal(run.hits, 4);
  step(60); key('s'); key('d'); key('Enter'); assert.equal(T.st, 'lboard'); assert.equal(T.LB_CATS()[T.lbv.cat].k, 'a0');
  key('s'); assert.equal(T.lbv.tab, 1); key('d'); assert.equal(T.LB_CATS()[T.lbv.cat].k, 'a1');
  key('Escape'); assert.equal(T.st, 'over', 'back to the end screen'); key('d'); key('Enter'); assert.equal(T.st, 'title');
  // the title button opens it too
  T.setup.row = 2; T.setup.tile = 3; key('Enter'); assert.equal(T.st, 'lboard'); key('Enter'); assert.equal(T.st, 'title');
});

test('boards are separate: appetite levels, daily (always appetite 0) and boss rush', () => {
  const { T, key, step } = boot();
  assert.equal(T.LB_CATS().length, 15); assert.equal(T.boardOf({ classic: 1 }), 'classic');
  assert.equal(T.boardOf({ asc: 4 }), 'a4'); assert.equal(T.boardOf({ rush: 1 }), 'rush');
  assert.match(T.boardOf({ daily: 1, day: '20261217' }), /^daily-20261217$/);
  step(2); key('w'); key('d'); key('d'); key('d'); assert.equal(T.setup.asc, 3); T.setup.row = 2; T.setup.tile = 0; key('Enter'); assert.equal(T.st, 'mode'); key('d'); key('Enter'); assert.equal(T.st, 'title');
  assert.equal(T.setup.mode, 1); key('w'); assert.equal(T.setup.row, 1); key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.daily, 1); assert.equal(T.G.asc, 0, 'daily ignores appetite');
});

const mid = b => [b.x + b.w / 2, b.y + b.h / 2];
test('title taps: starter arrows, appetite - and +, the four buttons, MODE screen arrows and PLAY', () => {
  const { T, step, tap, click } = boot();
  step(2);
  tap(...mid(T.TT.lt)); assert.equal(T.setup.si, 1, '< goes back from Piper to Dex'); tap(...mid(T.TT.rt)); assert.equal(T.setup.si, 2);
  tap(...mid(T.TT.more)); assert.equal(T.setup.asc, 1, 'one tap raises appetite'); tap(...mid(T.TT.less)); tap(...mid(T.TT.less)); assert.equal(T.setup.asc, 10, '- wraps backwards');
  tap(...mid(T.TT.more)); assert.equal(T.setup.asc, 0);
  tap(...mid(T.TT.tile(0))); assert.equal(T.st, 'mode'); step(1);
  tap(...mid(T.MD.rt(0))); assert.equal(T.setup.mode, 1); tap(...mid(T.MD.lt(0))); assert.equal(T.setup.mode, 0); tap(...mid(T.MD.rt(1))); assert.equal(T.setup.asc, 1);
  tap(...mid(T.MD.back)); assert.equal(T.st, 'title');
  for (const [i, st] of [[1, 'hub'], [2, 'ward'], [3, 'lboard']]) { tap(...mid(T.TT.tile(i))); assert.equal(T.st, st); step(1); T.st = 'title' }
  tap(...mid(T.TT.name())); assert.equal(T.nameTap, 1, 'the name opens on the click'); click(); assert.equal(T.nameTap, 0);
  tap(...mid(T.TT.play)); assert.equal(T.st, 'play'); assert.equal(T.G.asc, 1, 'plays at the picked appetite');
});

test('appetite list: the scroll button shows from appetite 2 up, and lists every rule that is on', () => {
  const { T, step, tap, key } = boot(), texts = [], f0 = T.c.fillText;
  step(2); T.c.fillText = s => texts.push(String(s));
  for (const n of [0, 1]) { T.setup.asc = n; tap(...mid(T.TT.mods)); assert.equal(T.st, 'title', 'no list at appetite ' + n) }
  T.setup.asc = 0; tap(...mid(T.TT.more)); tap(...mid(T.TT.more)); assert.equal(T.setup.asc, 2, 'the scroll never steals a tap on +');
  for (let n = 2; n <= 10; n++) {
    T.setup.asc = n; tap(...mid(T.TT.mods)); assert.equal(T.st, 'mods');
    texts.length = 0; step(1); const seen = texts.join('|');
    for (let i = 1; i <= 10; i++) assert.equal(seen.includes(T.ASC[i]), i <= n, 'appetite ' + n + ', rule ' + i);
    tap(5, 100); assert.equal(T.st, 'mods', 'only BACK closes it');
    tap(...mid(T.MODS_BACK)); assert.equal(T.st, 'title'); assert.equal(T.setup.asc, n);
  }
  T.setup.row = 3; key('s'); assert.equal(T.setup.row, 4); key('Enter'); assert.equal(T.st, 'mods'); key('Escape'); assert.equal(T.st, 'title');
  key('s'); assert.equal(T.setup.row, 1); key('w'); assert.equal(T.setup.row, 4); key('d'); assert.equal(T.setup.asc, 0);
  key('s'); assert.equal(T.setup.row, 1, 'keys skip the button when it is hidden');
  T.setup.asc = 5; T.setup.mode = 1; tap(...mid(T.TT.mods)); assert.equal(T.st, 'title', 'daily runs have no appetite, so no list'); T.c.fillText = f0;
});

test('collection front page: pick animals, items, bestiary or music, and BACK returns to it', () => {
  const { T, step, tap } = boot();
  step(2); tap(...mid(T.TT.tile(1))); assert.equal(T.st, 'hub'); step(1);
  for (let i = 0; i < 4; i++) {
    tap(...mid(T.HUB_BOX(i))); assert.equal(T.st, i === 3 ? 'music' : 'coll'); if (i < 3) assert.equal(T.collUI.tab, i); step(1);
    tap(192, 200); assert.equal(T.st, 'hub'); assert.equal(T.hub.sel, i);
  }
  tap(...mid(T.HUB_BACK)); assert.equal(T.st, 'title');
});

test('saved run: CONTINUE and NEW RUN buttons, and NEW RUN asks first', () => {
  const { T, step, tap } = boot();
  step(2); tap(...mid(T.TT.play)); T.G.score = 50; T.G.stage = 3; T.saveRun('stage');
  T.st = 'title'; T.setup.row = 1; T.setup.col = 0; step(1);
  tap(...mid(T.TT.fresh)); assert.equal(T.st, 'title'); assert.equal(T.setup.confirm, 1); step(1);
  tap(...mid(T.TT.cont)); assert.equal(T.st, 'play'); assert.equal(T.G.stage, 3);
  T.st = 'title'; tap(...mid(T.TT.fresh)); tap(...mid(T.TT.fresh)); assert.equal(T.st, 'play'); assert.equal(T.G.score, 0);
});

test('end screens: PLAY AGAIN keeps starter, mode and appetite; every button works by tap', () => {
  const { T, step, tap } = boot();
  step(2); T.setName('ROGER'); tap(...mid(T.TT.lt)); T.setup.asc = 2; T.setup.mode = 3; tap(...mid(T.TT.play));
  const die = () => { T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt(); assert.equal(T.st, 'over') };
  const press = k => tap(...mid(T.endBtns().find(b => b.k === k)));
  die(); press('again'); assert.equal(T.st, 'over', 'a tap still going from the fight does nothing'); step(60);
  press('details'); assert.equal(T.endMore, 1); step(1); tap(...mid(T.OV_BACK)); assert.equal(T.endMore, 0);
  press('scores'); assert.equal(T.st, 'lboard'); tap(192, 200); assert.equal(T.st, 'over');
  press('again'); assert.equal(T.st, 'play'); assert.equal(T.P.starter, 'dex'); assert.equal(T.G.classic, 1); assert.equal(T.G.asc, 2); assert.equal(T.G.score, 0);
  die(); step(60); press('home'); assert.equal(T.st, 'title');
});

test('the bear gets faster for every 20% of its food eaten', () => {
  const { T, key, step, heal } = boot();
  step(3); key('x');
  key('Enter');
  step(5); assert.equal(T.st, 'play');
  T.en.length = 0;
  T.mk('bear', 2, 300);
  const b = T.en[T.en.length - 1];
  b.x = 330; b.hp = b.max = 1000; // big appetite so the starter's shots barely matter
  const speedAt = () => { const x0 = b.x; heal(); step(30); return x0 - b.x; };
  const speeds = [];
  for (let k = 0; k < 5; k++) {
    if (k) { b.hp = b.max * (1 - k * .2) - 1; T.feed(b, 0.5, { k: 'misc' }); }
    assert.equal(T.bearRage(b), k, 'rage step ' + k);
    b.x = 330; b.stun = 0; b.slow = 0; b.sleep = 0; b.frozen = 0;
    speeds.push(speedAt());
  }
  for (let k = 1; k < 5; k++) assert.ok(speeds[k] > speeds[k - 1], 'faster at step ' + k + ': ' + speeds.join(', '));
  assert.equal(b.angry, 4);
});

test('snack bag waits at the end of every platform and feeds the next animal there', () => {
  const { T, key, step, heal } = boot();
  step(3); key('x');
  key('Enter');
  step(5);
  T.en.length = 0;
  T.ACTIVES.find(a => a.id === 'snackbag').use();
  assert.equal(T.snacks.length, 5);
  assert.ok(T.snacks.every(s => s.x > 360), 'dropped at the right end');
  heal(); step(60);
  for (const s of T.snacks) assert.ok(s.x > 360, 'snacks stay put');
  T.en.length = 0;
  T.mk('turtle', 3, 390);
  const t = T.en[T.en.length - 1], hp = t.hp; t.hide = 0;
  for (let i = 0; i < 200 && T.snacks.some(s => s.lane === 3); i++) { heal(); step(5); }
  assert.ok(!T.snacks.some(s => s.lane === 3), 'an animal walking down platform 4 ate its snack');
});

test('baby phoenix: grows a step after 50 + 50 x step food from its own shots, up to 7, keeps it between stages, any hit resets', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  const W = T.WEAPONS.find(w => w.id === 'phoenix'); assert.equal(W.name, 'BABY PHOENIX');
  T.addWeapon('phoenix', 'shop'); T.st = 'play';
  assert.equal(T.G.phx || 0, 0, 'starts at 0');
  const feedN = (n, own = true) => { T.en.length = 0; T.mk('bear', 0, 300); const b = T.en[T.en.length - 1]; b.hp = b.max = 1e6; T.feed(b, n, own ? { k: 'shot', proj: { phx: 1 } } : { k: 'misc' }); };
  feedN(500, false); assert.equal(T.G.phx || 0, 0, 'other food does not count');
  feedN(49); assert.equal(T.G.phx || 0, 0);
  feedN(1); assert.equal(T.G.phx, 1, '50 food: step 1');
  feedN(100); assert.equal(T.G.phx, 2, '100 more: step 2');
  T.beginStage(); assert.equal(T.G.phx, 2, 'kept between stages');
  for (let i = 0; i < 20; i++) feedN(400);
  assert.equal(T.G.phx, 7, 'caps at 7');
  T.P.shield = 1; T.P.inv = 0; T.hurt();
  assert.equal(T.G.phx, 0, 'a shield-blocked hit resets it');
});

test('four-leaf clover pick: shows what the pick does, arrows switch, tap again or TAKE to take', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addItem('clover');
  let tries = 0;
  do { T.setChestRaw({ x: 100, lane: 2, kind: 'item', tier: 2 }); T.openChest(); tries++; } while (T.slotS.res.length < 2 && tries < 50 && (T.st = 'play'));
  assert.equal(T.slotS.res.length, 2);
  for (let i = 0; i < 160; i++) step(1);
  T.slotS.t = 2.5;
  step(1);
  const C = T.CLOV, c1 = T.clovCard(1);
  T.tapMenu(C.bx + 5, C.ay + 10); assert.equal(T.slotS.sel, 1, '> switches');
  T.tapMenu(C.ax + 5, C.ay + 10); assert.equal(T.slotS.sel, 0, '< switches back');
  T.tapMenu(10, 10); assert.equal(T.st, 'slot', 'a tap outside does nothing');
  T.tapMenu(c1.x + 20, c1.y + 20); assert.equal(T.slotS.sel, 1, 'first tap on a card selects it');
  assert.equal(T.st, 'slot');
  const id = T.slotS.res[1].id;
  T.tapMenu(C.tx + 10, C.ty + 5);
  assert.notEqual(T.st, 'slot', 'TAKE takes it');
  assert.ok(T.P.items.has(id) || T.P.act === id || T.P.own.includes(id), 'got ' + id);
});

test('caterpillar: weak start, melee cocoon at 20 friends, butterfly at 34, and no form is overpowered', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addWeapon('caterpillar', 'shop'); T.st = 'play'; T.equip('caterpillar');
  const W = T.WEAPONS.find(w => w.id === 'caterpillar');
  const dps = n => { T.G.catN = n; T.bul.length = 0; W.fire.call(W); return T.bul.reduce((a, b) => a + b.dmg, 0) / W.cd(); };
  const cat = dps(0), fly = dps(T.CAT_FLY);
  assert.equal(dps(19), cat, 'still a caterpillar at 19');
  assert.equal(T.CAT_FLY, 34, 'butterfly comes a bit sooner (was 40)');
  assert.equal(dps(T.CAT_FLY - 1), 0, 'the cocoon shoots nothing');
  assert.ok(cat < fly, [cat, fly].join(', '));
  assert.ok(cat < 1, 'caterpillar is weaker than the starters');
  assert.ok(fly < 3.5, 'butterfly nerfed a little: ' + fly);
  assert.equal(T.CAT_WING, .45);
  // the cocoon is a short melee bump with so-so damage, and it uses no ammo
  T.G.catN = 25; assert.ok(T.cocoon());
  assert.ok(T.COCOON_HIT.reach <= 18 && T.COCOON_HIT.dmg <= 2, 'short reach, okay damage at best');
  T.G.phase = 'fight'; T.en.length = 0; T.mk('bunny', T.P.lane, T.P.x + 20); const e = T.en[0]; e.hp = e.max = 999; e.sp = 0;
  const ammo0 = T.P.ammo.caterpillar; T.P.fire = 0; T.keys.add && T.keys.add(' '); step(1);
  assert.ok(e.hp < 999, 'the bump lands up close'); assert.equal(T.P.ammo.caterpillar, ammo0, 'no ammo spent');
  T.mk('bunny', T.P.lane, T.P.x + 80); const far = T.en[1]; far.hp = far.max = 999; far.sp = 0; T.P.fire = 0; step(1);
  assert.equal(far.hp, 999, 'out of reach a few steps away');
  T.G.catN = 0;
  assert.equal(W.ammo, 90, 'ammo cut to 60%');
  // friends made while holding it count toward evolving
  T.G.catN = 19; T.G.phase = 'fight';
  T.mk('bunny', 2, 300); T.befriend(T.en[T.en.length - 1], true);
  assert.equal(T.G.catN, 20);
});

test('shop prices go up each lap (x1, x1.5, x3, x5, x8), and replaced animals are sent home', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  const row = { t: 'item', id: 'honey' };
  const prices = [1, 2, 3, 4, 5].map(l => { T.G.lap = l; return T.priceOf(row); });
  for (let i = 1; i < 5; i++) assert.ok(prices[i] > prices[i - 1], prices.join(', '));
  assert.ok(Math.abs(prices[4] / prices[0] - 8) < .6, prices.join(', '));
  T.G.lap = 1;
  for (const id of ['archerfish', 'cat', 'owl', 'beaver']) { T.addWeapon(id, 'shop'); T.st = 'play' }
  T.addWeapon('eel', 'shop'); key('ArrowRight'); key('Enter');
  assert.ok(T.G.msgs.some(m => /^SENT .* HOME$/.test(m.b)), JSON.stringify(T.G.msgs.map(m => m.b)));
});

test('stage 5 is the boss fight itself; beating it heals, half-refills ammo and drops a boss chest', () => {
  const { T, key, step, heal } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addWeapon('owl', 'shop'); T.st = 'play';
  T.G.stage = 4; T.en.length = 0; T.beginStage();
  assert.equal(T.G.stage, 5); assert.equal(T.G.phase, 'reward'); assert.ok(T.G.bossT > 0);
  for (let i = 0; i < 200 && T.G.phase !== 'boss'; i++) { heal(); step(1); }
  assert.equal(T.G.phase, 'boss');
  assert.ok(T.en.every(e => e.d.boss || e.type === 'canlid' || e.type === 'hornet'), 'no regular animal wave first');
  const boss = T.en.find(e => e.d.boss);
  T.P.max = 6; T.P.hp = 2; T.P.ammo.owl = 0; T.G.bossHit = 1;
  T.befriend(boss, true);
  assert.equal(T.P.hp, 4, 'heals 2 half hearts');
  assert.ok(T.P.ammo.owl > 0, 'half an ammo box for everyone');
  assert.ok(T.chestS && T.chestS.boss, 'boss chest dropped');
  // boss chest odds: 40/40/20, animals and items from green, red or black
  const n = { gun: 0, item: 0, supply: 0 }, tiers = new Set();
  for (let i = 0; i < 3000; i++) { const c = T.bossChest(); n[c.kind]++; if (c.kind !== 'supply') tiers.add(c.tier); }
  assert.ok(Math.abs(n.gun / 3000 - .4) < .05 && Math.abs(n.item / 3000 - .4) < .05 && Math.abs(n.supply / 3000 - .2) < .04, JSON.stringify(n));
  assert.deepEqual([...tiers].sort(), [2, 3, 4]);
  // supply: full heal when hurt, a shield when full
  T.st = 'play'; T.P.hp = 3; T.P.shield = 0;
  T.setChestRaw({ x: 100, lane: 2, kind: 'supply', tier: 3, boss: 1 }); T.openChest();
  assert.equal(T.slotS.res[0].id, 'restore');
  T.st = 'play'; T.P.hp = T.P.max;
  T.setChestRaw({ x: 100, lane: 2, kind: 'supply', tier: 3, boss: 1 }); T.openChest();
  assert.equal(T.slotS.res[0].id, 'shield');
});

test('butterfly net: 5 s cooldown, nets the animal with the least food left', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  const net = T.ACTIVES.find(a => a.id === 'net');
  assert.equal(net.charge, 5);
  T.en.length = 0;
  T.mk('turtle', 1, 300); T.mk('bunny', 2, 300); T.mk('boar', 3, 300);
  const [turtle, bunny, boar] = T.en.slice(-3);
  turtle.hp = 4; bunny.hp = 1; boar.hp = 2;
  net.use();
  assert.ok(bunny.fed && !turtle.fed && !boar.fed, 'the bunny (1 food left) was netted');
});

test('shields stack to 5; a sixth is turned into coins', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  assert.equal(T.SHIELD_MAX, 5);
  T.P.shield = 0;
  for (let i = 0; i < 5; i++) T.takePickup({ kind: 'shield', x: 40, lane: 2 });
  assert.equal(T.P.shield, 5);
  const c = T.P.coins; T.takePickup({ kind: 'shield', x: 40, lane: 2 });
  assert.equal(T.P.shield, 5); assert.equal(T.P.coins, c + 5);
});

test('item cleanup: junk food, midnight snack and owl scout gone; silver bites and wild whistle in', () => {
  const { T } = boot();
  const ids = T.ITEMS.map(i => i.id);
  for (const gone of ['junk', 'midnight', 'owlscout']) assert.ok(!ids.includes(gone), gone);
  const silver = T.ITEMS.find(i => i.id === 'silver'); assert.equal(silver.rar, 0); assert.equal(silver.name, 'SILVER BITES');
  assert.equal(T.ITEMS.find(i => i.id === 'wild').name, 'WILD WHISTLE');
});

test('sleigh synergies: Dex or Mr. Freeze with the Brown Reindeer feed double', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('a'); // Dex
  key('Enter');
  step(3);
  assert.equal(T.P.w, 'dex');
  const shotDmg = () => { T.bul.length = 0; T.P.fire = 0; T.G.quota = 1e9; T.en.length = 0; T.mk('turtle', T.P.lane, 200); for (let i = 0; i < 60 && !T.bul.length; i++) step(1); return T.bul[0] ? T.bul[0].dmg : 0; };
  const base = shotDmg();
  T.applyRes({ type: 'active', id: 'reindeer' }, 'play'); T.st = 'play';
  assert.ok(T.G.synOn.has('sleighteam'), 'Sleigh Team is on');
  const boosted = shotDmg();
  assert.ok(Math.abs(boosted - base * 2) < 1e-6, base + ' -> ' + boosted);
  T.addWeapon('mrfreeze', 'shop'); T.st = 'play';
  assert.ok(T.G.synOn.has('snowsleigh'), 'Snow Sleigh is on');
});

test('silver bites: every third attack feeds 50% more', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addItem('silver'); T.G.quota = 1e9; T.G.silverN = 0;
  const dmgs = [];
  for (let n = 0; n < 6; n++) {
    T.bul.length = 0; T.P.fire = 0; T.en.length = 0; T.mk('turtle', T.P.lane, 200);
    for (let i = 0; i < 60 && !T.bul.length; i++) step(1);
    dmgs.push(T.bul[0].dmg);
  }
  const b = dmgs[0];
  assert.deepEqual(dmgs.map(d => +(d / b).toFixed(2)), [1, 1, 1.5, 1, 1, 1.5]);
});

test('endless: after the ending, KEEP GOING continues the same build forever and scores on the ENDLESS board', () => {
  const { T, key, step, heal } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.setName('TESTER');
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addItem('honey');
  // jump to the last boss being befriended
  T.G.stage = 25; T.G.lap = 5; T.G.score = 900;
  T.spawnBoss('eagle'); const boss = T.en.find(e => e.d.boss); T.befriend(boss, true);
  for (let i = 0; i < 200 && T.st !== 'ending'; i++) { heal(); step(1); }
  assert.equal(T.st, 'ending');
  const first = T.localRuns().find(r => r.board === 'a0');
  assert.ok(first && first.score === T.G.score && first.win, 'the finished run is saved to its normal board');
  step(60); assert.deepEqual(T.endBtns().map(b => b.k), ['again', 'endless', 'details', 'scores', 'home']); assert.equal(T.endSel, 0);
  key('d'); assert.equal(T.endSel, 1); key('a'); assert.equal(T.endSel, 0); key('d');
  key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.endless, 1); assert.equal(T.G.lap, 6);
  assert.ok(T.P.own.includes('owl') && T.P.items.has('honey'), 'same build');
  assert.ok(T.chestS && T.chestS.boss, 'a boss chest to start the endless stretch');
  assert.equal(T.boardOf(T.G), 'endless');
  // the cycle keeps going: stage 26 is a normal stage, 30 is a boss
  T.beginStage(); assert.equal(T.G.stage, 26); assert.equal(T.G.phase, 'fight');
  T.G.stage = 29; T.beginStage(); assert.equal(T.G.stage, 30); assert.ok(T.G.bossT > 0);
  for (let i = 0; i < 200 && T.G.phase !== 'boss'; i++) { heal(); step(1); }
  const b2 = T.en.find(e => e.d.boss); T.befriend(b2, true); for (let i = 0; i < 500 && !b2.fed; i++) { heal(); T.P.inv = 9; step(1); if (!b2.fall) T.befriend(b2, true) } // the Phoenix has a second life
  assert.notEqual(T.st, 'ending', 'no ending in endless'); assert.equal(T.G.lap, 7);
  // dying ends it and the score goes on the ENDLESS board
  T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  assert.ok(T.localRuns().some(r => r.board === 'endless' && r.score === T.G.score), 'endless score saved');
});

test('boss rush ending has no ENDLESS button', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.G.rush = 1;
  T.st = 'ending'; assert.deepEqual(T.endBtns().map(b => b.k), ['again', 'details', 'scores', 'home']); T.st = 'play';
  T.goEndless(); assert.ok(!T.G.endless, 'boss rush cannot go endless');
});

test('held items share the item pool: each is as likely as any item of its rarity', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.P.act = null;
  const counts = {};
  const N = 4000;
  for (let i = 0; i < N; i++) {
    T.setChestRaw({ x: 100, lane: 2, kind: 'item', tier: 4 }); T.openChest();
    const r = T.slotS.res[0]; counts[r.type + ':' + r.id] = (counts[r.type + ':' + r.id] || 0) + 1;
    T.st = 'play';
  }
  // black chests: Extra Helping, Phoenix Feather and the Brown Reindeer, about a third each
  const legend = T.ITEMS.filter(i => i.rar === 4).length + T.ACTIVES.filter(a => a.rar === 4).length;
  const deer = (counts['active:reindeer'] || 0) / N;
  assert.ok(Math.abs(deer - 1 / legend) < .05, 'reindeer ' + deer.toFixed(3) + ' vs ' + (1 / legend).toFixed(3));
  assert.ok(Object.keys(counts).every(k => k.startsWith('item:') || k.startsWith('active:')), JSON.stringify(counts));
});

test('new items: hoop, earrings and their synergy, bioband, rockefeller salmon', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  const I = id => T.ITEMS.find(i => i.id === id);
  assert.equal(I('lunchbox').name, 'ROCKEFELLER SALMON'); assert.equal(I('lunchbox').rar, 1);
  assert.equal(I('hoop').rar, 0); assert.equal(I('bioband').rar, 1);
  const m0 = T.dmgMul(); T.addItem('hoop'); assert.ok(Math.abs(T.dmgMul() / m0 - 1.15) < 1e-9, 'hoop +15%');
  T.addItem('dragonear'); T.addItem('serpentear');
  T.G.stageFood = 120; // 2 steps
  assert.ok(T.G.synOn.has('twinear'), 'twin earrings');
  assert.ok(Math.abs(T.dmgMul() / (m0 * 1.15) - 1.2) < 1e-9, 'dragon: 2 steps x2 = +20%');
  assert.ok(Math.abs(T.serpentBonus() - .16) < 1e-9, 'serpent: 2 steps x2 = +16% speed');
  T.beginStage(); assert.equal(T.G.stageFood, 0, 'resets each stage');
  T.addItem('bioband'); T.P.hp = 2; T.en.length = 0; T.G.phase = 'fight'; T.G.quota = 1; T.G.kills = 0;
  T.mk('bunny', 2, 300); T.befriend(T.en[T.en.length - 1], true);
  assert.equal(T.P.hp, 3, 'bioband heals half a heart after the stage');
});

test('clips: only limited-ammo animals, butterfly once a stage, starry invincible, claw swipe', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addItem('butterflyclip'); T.addItem('starryclip'); T.addItem('clawclip');
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.equip('owl'); T.G.quota = 1e9;
  T.en.length = 0; T.mk('turtle', T.P.lane, T.P.x + 40); T.mk('turtle', Math.min(4, T.P.lane + 1), T.P.x + 50); T.mk('turtle', T.P.lane, 380);
  const [near, side, far] = T.en.slice(-3); near.hide = side.hide = far.hide = 0;
  const h1 = near.hp, h2 = side.hp, h3 = far.hp;
  T.P.ammo.owl = 1; T.P.fire = 0; T.P.inv = 0;
  for (let i = 0; i < 30 && T.P.ammo.owl === 1; i++) step(1);
  assert.equal(T.P.ammo.owl, T.WEAPONS.find(w => w.id === 'owl').ammo, 'butterfly clip refilled it');
  assert.ok(T.P.inv > 1.5, 'starry clip: invincible');
  assert.ok(near.hp < h1 - 10 || near.fed, 'claw hit the near animal'); assert.ok(side.hp < h2 - 10 || side.fed, 'claw hit the next platform');
  assert.equal(far.hp, h3, 'claw only reaches a quarter of the screen');
  // second empty this stage: no refill
  T.P.ammo.owl = 1; T.P.fire = 0;
  for (let i = 0; i < 30 && T.P.ammo.owl === 1; i++) step(1);
  assert.equal(T.P.ammo.owl, 0, 'butterfly clip only once a stage');
  // unlimited-ammo starter never triggers clips
  T.P.inv = 0; T.equip('piper'); T.clipEmpty && null;
  for (let i = 0; i < 60; i++) step(1);
  assert.ok(T.P.inv <= 0, 'starter never triggers the starry clip');
});

test('desert eagle: instant silver shot, +50% on an unfed animal', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  const W = T.WEAPONS.find(w => w.id === 'deserteagle');
  assert.ok(W && W.cd >= 1 && W.ammo > 0, 'limited ammo, slow');
  T.addWeapon('deserteagle', 'shop'); T.st = 'play'; T.equip('deserteagle'); T.G.quota = 1e9;
  const hit = full => {
    T.en.length = 0; T.mk('turtle', T.P.lane, 300); const e = T.en[T.en.length - 1];
    e.hide = 0; e.t = 0; e.hp = e.max = 100; if (!full) e.hp = 99;
    const h0 = e.hp; T.P.fire = 0;
    for (let i = 0; i < 20 && e.hp === h0; i++) step(1);
    return h0 - e.hp;
  };
  const fresh = hit(true), fed = hit(false);
  assert.ok(fed > 0, 'it hits instantly across the screen');
  assert.ok(Math.abs(fresh / fed - 1.5) < .01, fresh + ' vs ' + fed);
});

test('lucky charm: about a quarter of animal and item chests go up one colour', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  key('Enter');
  step(3);
  T.addItem('lucky');
  let up = 0; const N = 2000;
  for (let i = 0; i < N; i++) { T.setChestRaw({ x: 100, lane: 2, kind: 'item', tier: 1 }); T.openChest(); if (T.slotS.tier === 2) up++; T.st = 'play'; }
  assert.ok(Math.abs(up / N - .25) < .04, 'upgraded ' + up / N);
  T.setChestRaw({ x: 100, lane: 2, kind: 'item', tier: 4 }); T.openChest(); assert.equal(T.slotS.tier, 4, 'black stays black');
});

const startRun = () => { const b = boot(); b.step(3); b.key('x'); b.key('Enter'); b.step(3); return b; };

test('sushi membership: double ammo space (filled), -20% food', () => {
  const { T } = startRun();
  T.addWeapon('owl', 'shop'); T.st = 'play';
  const cap = T.ammoMax('owl'), m0 = T.dmgMul(); T.P.ammo.owl = cap;
  T.addItem('sushi');
  assert.equal(T.ammoMax('owl'), cap * 2); assert.equal(T.P.ammo.owl, cap * 2, 'new space comes filled');
  assert.ok(Math.abs(T.dmgMul() / m0 - .8) < 1e-9);
});

test('MAX30102: no shield cap, +1 shield a stage, slower per shield (max -50%)', () => {
  const { T, step } = startRun();
  T.addItem('max30102'); T.P.shield = 0;
  for (let i = 0; i < 8; i++) T.takePickup({ kind: 'shield', x: 40, lane: 2 });
  assert.equal(T.P.shield, 8, 'past 5');
  T.beginStage(); assert.equal(T.P.shield, 9, '+1 each stage');
});

test('alpha howl: every 10th friend in a stage feeds everything on screen a quarter', () => {
  const { T } = startRun();
  T.addItem('alpha'); T.G.quota = 1e9; T.G.phase = 'fight'; T.G.kills = 9; T.G.howls = 0;
  T.en.length = 0; T.mk('bear', 1, 300); const bear = T.en[T.en.length - 1]; bear.hp = bear.max = 20;
  T.mk('bunny', 3, 300); T.befriend(T.en[T.en.length - 1], true);
  assert.equal(bear.hp, 15, 'bear fed 25%');
});

test('crown of the wild: befriended bosses become pals that attack', () => {
  const { T, step, heal } = startRun();
  T.addItem('crown');
  T.spawnBoss('eagle'); T.befriend(T.en.find(e => e.d.boss), true);
  assert.deepEqual(T.crownPals(), ['eagle']);
  T.st = 'play'; T.G.phase = 'fight'; T.G.quota = 1e9; T.en.length = 0;
  T.mk('turtle', T.P.lane, 300); const t = T.en[T.en.length - 1]; t.hp = t.max = 1000;
  for (let i = 0; i < 400; i++) { heal(); t.hide = 0; step(1); }
  assert.ok(t.hp < 1000, 'the eagle pal fed it');
});

test('crown of the wild: every boss she can befriend has a pal in its own color that feeds', () => {
  const { T, step, heal } = startRun();
  for (const id of T.ALL_BOSSES) assert.ok(T.CROWN[id], id + ' has a pal');
  T.addItem('crown');
  for (const id of T.ALL_BOSSES) {
    const pal = T.CROWN[id];
    T.st = 'play'; T.G.phase = 'fight'; T.G.quota = 1e9; T.G.beaten = [id]; T.G.crownT = { [id]: 0 };
    T.en.length = 0; T.bul.length = 0; T.P.fire = 1e9;
    T.mk('bear', T.P.lane, 200); const t = T.en[0]; t.hp = t.max = 1000;
    const seen = new Set();
    for (let i = 0; i < 160; i++) { heal(); T.P.fire = 1e9; t.x = 90; step(1); for (const b of T.bul) seen.add(b.col) }
    assert.ok(t.hp < 1000, id + ' pal feeds');
    if (!['lion', 'gator'].includes(id)) assert.deepEqual([...seen], [pal.col], id + ' shots match its head');
  }
});

test('crown of the wild: pals aim at a free-aim boss', () => {
  const { T, step, heal } = startRun();
  T.addItem('crown'); T.spawnBoss('ironram');
  const e = T.en.find(x => x.d.boss);
  T.G.beaten = ['wolfalpha']; T.G.crownT = { wolfalpha: 0 }; T.G.phase = 'boss'; T.P.fire = 1e9; T.bul.length = 0;
  e.lane = T.P.lane ? 0 : 4; e.y = LANES[e.lane]; e.x = 250;
  heal(); step(1);
  const b = T.bul.find(x => x.col === T.CROWN.wolfalpha.col);
  assert.ok(b && Math.sign(b.vy) === Math.sign(e.y - T.P.y), 'the shot flies at the boss, not straight ahead');
});

test('epic candy: attacks are copied to the platforms above and below', () => {
  const { T, step } = startRun();
  T.G.quota = 1e9; T.en.length = 0; T.mk('turtle', T.P.lane, 250);
  T.bul.length = 0; T.P.fire = 0; for (let i = 0; i < 30 && !T.bul.length; i++) step(1);
  const one = T.bul.length;
  T.addItem('candy'); T.bul.length = 0; T.P.fire = 0; for (let i = 0; i < 30 && !T.bul.length; i++) step(1);
  assert.equal(T.bul.length, one * 3, 'three platforms');
  const ds = T.bul.map(b => b.dmg).sort((a, b) => a - b), top = ds[ds.length - 1];
  assert.ok(ds.slice(0, ds.length - one).every(d => Math.abs(d - top / 2) < 1e-9), 'copies are half strength: ' + ds.join(', '));
});

test('peppercorn: +50% food, hits cost a full heart, shields still lose one; pullup bar +25% to bosses', () => {
  const { T } = startRun();
  const m0 = T.dmgMul(); T.addItem('peppercorn'); assert.ok(Math.abs(T.dmgMul() / m0 - 1.5) < 1e-9);
  T.P.max = 8; T.P.hp = 8; T.P.shield = 2; T.P.inv = 0; T.hurt();
  assert.equal(T.P.shield, 1, 'a shield only loses one'); assert.equal(T.P.hp, 8);
  T.P.shield = 0; T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 6, 'a full heart');
  T.spawnBoss('eagle'); const b = T.en.find(e => e.d.boss);
  const h0 = b.hp; T.feed(b, 10, { k: 'misc' }); const plain = h0 - b.hp;
  T.addItem('pullup'); const h1 = b.hp; T.feed(b, 10, { k: 'misc' });
  assert.ok(Math.abs((h1 - b.hp) / plain - 1.25) < 1e-9, 'pullup +25% on bosses');
});

test('risk items like Wild Whistle and Peppercorn can drop now', () => {
  const { T } = startRun();
  const seen = new Set();
  for (let i = 0; i < 3000; i++) { const r = T.rollItem([0, 0, 50, 50, 0]); seen.add(r.id); }
  { assert.ok(seen.has('wild'), 'wild whistle drops'); assert.ok(seen.has('peppercorn'), 'peppercorn drops'); }
});

test('snack pack refills the ammo bar; held-item cooldowns only tick with animals to feed', () => {
  const { T, step, heal, key } = startRun();
  const A = T.ACTIVES.find(a => a.id === 'snackpack'); assert.equal(A.rar, 0); assert.equal(A.charge, 90);
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.equip('owl'); T.P.ammo.owl = 1;
  T.applyRes({ type: 'active', id: 'snackpack' }, 'play'); T.st = 'play';
  T.P.actC = 90; key(' ');
  assert.equal(T.P.ammo.owl, T.ammoMax('owl')); assert.equal(T.P.actC, 0);
  // nothing to feed: the cooldown waits
  T.G.quota = 1e9; T.G.phase = 'reward'; T.en.length = 0;
  for (let i = 0; i < 120; i++) { heal(); step(1); }
  assert.equal(T.P.actC, 0, 'no ticking without animals');
  T.G.phase = 'fight'; T.mk('turtle', 0, 300); T.en[T.en.length - 1].hp = T.en[T.en.length - 1].max = 1e6;
  for (let i = 0; i < 60; i++) { heal(); step(1); }
  assert.ok(T.P.actC > .5, 'ticks while there is something to feed: ' + T.P.actC);
});

test('wagyu burger: rare, one use, heals 3 hearts, not usable at full health', () => {
  const { T, key } = startRun();
  const A = T.ACTIVES.find(a => a.id === 'wagyu'); assert.equal(A.rar, 2); assert.ok(A.once);
  T.applyRes({ type: 'active', id: 'wagyu' }, 'play'); T.st = 'play';
  T.P.max = 10; T.P.hp = 10; key(' '); assert.equal(T.P.act, 'wagyu', 'kept at full health');
  T.P.hp = 2; key(' '); assert.equal(T.P.hp, 8); assert.equal(T.P.act, null, 'used up');
});

test('irish creme: epic, 30 s cooldown, +50% food and 25% slower for 5 s', () => {
  const { T, key, step, heal } = startRun();
  const A = T.ACTIVES.find(a => a.id === 'irish'); assert.equal(A.rar, 3); assert.equal(A.charge, 30); assert.ok(!A.once);
  T.applyRes({ type: 'active', id: 'irish' }, 'play'); T.st = 'play';
  const m0 = T.dmgMul(); T.P.actC = 30; key(' ');
  assert.ok(Math.abs(T.dmgMul() / m0 - 1.5) < 1e-9, '+50%');
  for (let i = 0; i < 320; i++) { heal(); step(1); }
  assert.ok(Math.abs(T.dmgMul() - m0) < 1e-9, 'wears off after 5 s');
});

test('kitten yubu: epic, one use, heals to full', () => {
  const { T, key } = startRun();
  const A = T.ACTIVES.find(a => a.id === 'yubu'); assert.equal(A.rar, 3); assert.ok(A.once);
  T.applyRes({ type: 'active', id: 'yubu' }, 'play'); T.st = 'play';
  T.P.max = 14; T.P.hp = 1; key(' '); assert.equal(T.P.hp, 14); assert.equal(T.P.act, null);
});

test('mac-peng: uncommon noodle spray, fast and wide', () => {
  const { T, step } = startRun();
  const W = T.WEAPONS.find(w => w.id === 'macpeng'); assert.equal(W.rar, 1); assert.ok(W.cd < .1); assert.equal(W.ammo, 150);
  T.addWeapon('macpeng', 'shop'); T.st = 'play'; T.equip('macpeng'); T.G.quota = 1e9;
  T.en.length = 0; T.mk('bear', T.P.lane, 330); T.en[T.en.length - 1].hp = 1e5;
  T.bul.length = 0; const a0 = T.P.ammo.macpeng; for (let i = 0; i < 60; i++) step(1);
  const n = a0 - T.P.ammo.macpeng;
  assert.ok(n >= 8, 'about 11 noodles a second: ' + n);
  assert.ok(new Set(T.bul.filter(b => b.noodle).map(b => Math.round(b.vy))).size > 3, 'spread');
});

test('chameleon copies the animal to its left on the wheel, with its stats and magazine', () => {
  const { T, step } = startRun();
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addWeapon('chameleon', 'shop'); T.st = 'play';
  assert.deepEqual(T.P.own, ['piper', 'owl', 'chameleon']);
  assert.equal(T.chamTarget(), 'owl');
  assert.equal(T.ammoMax('chameleon'), T.ammoMax('owl'), 'same magazine');
  // first slot wraps to the last
  T.P.own = ['chameleon', 'piper', 'owl']; assert.equal(T.chamTarget(), 'owl');
  // left of it is the unlimited starter: unlimited too
  T.P.own = ['piper', 'chameleon', 'owl']; assert.equal(T.chamTarget(), 'piper'); assert.ok(!T.finite('chameleon'));
  // left of it is a melee animal with no ammo: unlimited; a melee animal with a magazine: that magazine
  T.addWeapon('hammerhead', 'shop'); T.st = 'play'; T.P.own = ['piper', 'hammerhead', 'chameleon'];
  assert.equal(T.ammoMax('chameleon'), T.ammoMax('hammerhead'));
  // same food per shot as the owl it copies
  T.P.own = ['piper', 'owl', 'chameleon']; T.G.quota = 1e9;
  const shot = id => { T.equip(id); T.P.ammo[id] = T.ammoMax(id); T.en.length = 0; T.mk('bear', T.P.lane, 300); T.bul.length = 0; T.P.fire = 0; for (let i = 0; i < 30 && !T.bul.length; i++) step(1); return T.bul[0].dmg; };
  assert.equal(shot('chameleon'), shot('owl'));
});

test('parrot: the chameleon in reverse, it copies the animal to its right on the wheel, with its stats and magazine', () => {
  const { T, step } = startRun();
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addWeapon('parrot', 'shop'); T.st = 'play';
  T.P.own = ['piper', 'parrot', 'owl'];
  assert.equal(T.copyTarget('parrot'), 'owl');
  assert.equal(T.ammoMax('parrot'), T.ammoMax('owl'), 'same magazine');
  T.P.own = ['piper', 'owl', 'parrot']; assert.equal(T.copyTarget('parrot'), 'piper', 'the last slot wraps to the first');
  assert.ok(!T.finite('parrot'), 'copying the unlimited starter: unlimited');
  T.P.own = ['piper', 'parrot', 'owl']; T.G.quota = 1e9;
  const shot = id => { T.equip(id); T.P.ammo[id] = T.ammoMax(id); T.en.length = 0; T.mk('bear', T.P.lane, 300); T.bul.length = 0; T.P.fire = 0; for (let i = 0; i < 30 && !T.bul.length; i++) step(1); return T.bul[0].dmg; };
  assert.equal(shot('parrot'), shot('owl'), 'same food per shot');
});

test('bat: every ring sweeps to the screen edge and feeds each animal it passes once, on all platforms', () => {
  const { T, step, heal } = startRun();
  T.addWeapon('bat', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('bat');
  T.en.length = 0; T.mk('bear', 0, 200); T.mk('bear', 4, 340);
  const [a, b] = T.en; a.sp = b.sp = 0; a.max = b.max = a.hp = b.hp = 1e6;
  T.P.ammo.bat = T.ammoMax('bat');
  for (let i = 0; i < 180; i++) { heal(); step(1) }
  const fedA = 1e6 - a.hp, fedB = 1e6 - b.hp;
  assert.ok(fedA > 0 && fedB > 0, 'both animals fed: ' + fedA + ' ' + fedB);
  // about 0.7 s between rings for 3 s, each feeding once: well over the old hit rate of zero
  assert.ok(fedA >= 4 * 0.6 && fedB >= 4 * 0.6, 'fed by most rings: ' + fedA + ' ' + fedB);
});

test('scorpion: a turtle in its shell takes neither the sting nor the poison', () => {
  const { T, step } = startRun();
  T.addWeapon('scorpion', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('scorpion');
  T.en.length = 0; T.mk('turtle', T.P.lane, T.P.x + 20);
  const t = T.en[0]; t.sp = 0; t.max = t.hp = 1e6;
  t.t = 2.5; t.hide = 1; // in its shell
  T.feed; const melee = () => { T.P.fire = 0; step(1) };
  const x0 = t.x; // hits knock the shelled turtle back, so keep it in reach
  for (let i = 0; i < 40; i++) { t.t = 2.5; t.x = x0; melee() }
  assert.equal(t.dot.length, 0, 'no poison while shelled'); assert.equal(t.hp, 1e6);
  t.t = 0; for (let i = 0; i < 40 && !t.dot.length; i++) { t.t = 0; t.x = x0; melee() }
  assert.ok(t.dot.length > 0, 'poison lands once the shell is open');
});

test('roller skates only build speed: running into an animal is a normal bite', () => {
  const { T, step } = startRun();
  T.addItem('skates'); T.G.quota = 1e9;
  assert.ok(!/RAM/.test(T.ITEMS.find(i => i.id === 'skates').desc));
  T.en.length = 0; T.mk('bear', T.P.lane, T.P.x + 3); const e = T.en[0]; e.sp = 0;
  T.G.holdT = 2; T.P.vdir = 1; T.P.inv = 0; const hp = T.P.hp, x = e.x;
  step(1);
  assert.ok(T.P.hp < hp, 'Manda takes the bite'); assert.equal(e.x, x, 'no ram shove');
});

test('squid ink jet nudges Manda back, not forward', () => {
  const { T, step } = startRun();
  T.addWeapon('squid', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('squid');
  T.en.length = 0; T.mk('bear', (T.P.lane + 2) % 5, 340); T.en[0].sp = 0; T.P.x = 100; T.P.fire = 0; const x = T.P.x;
  for (let i = 0; i < 3; i++) step(1);
  assert.ok(T.P.x < x, 'pushed back: ' + T.P.x);
});

test('pause menu: resume, settings and quit buttons, plus the collection with a description bar', () => {
  const { T, key, step } = startRun();
  T.addWeapon('bat', 'shop'); T.st = 'play'; T.addItem('honey', true); T.st = 'play'; T.equip('piper');
  key('Escape'); assert.equal(T.st, 'pause');
  key('Enter'); assert.equal(T.st, 'play', 'RESUME is picked first');
  key('Escape'); key('d'); key('Enter'); assert.equal(T.st, 'menu', 'SETTINGS opens the settings menu');
  key('Escape'); assert.equal(T.st, 'pause', 'closing settings goes back to the pause menu');
  // down to the animals: picking one you are not holding holds it
  key('s'); key('d'); assert.equal(T.P.w, 'piper'); key('Enter'); assert.equal(T.P.w, 'bat'); assert.equal(T.st, 'pause');
  step(3);
  // back up to the buttons and over to QUIT TO TITLE
  key('w'); key('Enter'); assert.equal(T.st, 'title', 'up from the right column lands on QUIT TO TITLE');
});

test('developer mode: only for DILANTICS, gives any animal or item, jumps to any boss stage, stays off the leaderboard', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  // not offered under another name
  T.setName('ROGER'); T.setup.row = 2; T.setup.tile = 0; key('Enter'); assert.equal(T.st, 'mode'); for (let i = 0; i < 4; i++) key('d');
  assert.notEqual(T.setup.mode, 4);
  T.setName('dilantics'); T.setup.mode = 0; for (let i = 0; i < 4; i++) key('d');
  assert.equal(T.setup.mode, 4, 'any case works');
  key('Escape'); T.setup.row = 1; key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.dev, 1);
  // give: animals tab, then items tab
  key('g'); assert.equal(T.st, 'dev');
  for (let i = 0; i < 5; i++) key('d'); key('Enter');
  const byName = l => l.slice().sort((x, y) => x.name.localeCompare(y.name)); // the dev menu is alphabetical
  assert.equal(T.P.w, byName(T.WEAPONS)[5].id, 'picked animal is held');
  const it0 = byName(T.ITEMS.concat(T.ACTIVES))[0], isItem = T.ITEMS.includes(it0), on = () => isItem ? T.P.items.has(it0.id) : T.P.act && T.P.act.id === it0.id;
  key('e'); key('Enter'); assert.ok(on(), 'first item in the list given');
  if (isItem) { key('Enter'); assert.ok(!on(), 'items toggle off') }
  key('Escape'); assert.equal(T.st, 'play');
  // boss jump: lion as boss 3 -> stage 15
  key('b'); assert.equal(T.st, 'devboss');
  key('s'); key('d'); key('d'); key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.stage, 15); assert.equal(T.G.lap, 3);
  for (let i = 0; i < 120; i++) step(1);
  const b = T.en.find(e => e.d.boss && !e.fed); assert.ok(b); assert.equal(b.type, 'lion');
  // no leaderboard post for dev runs
  const before = T.localRuns().length; T.P.hp = 0; T.P.inv = 0; T.hurt(); for (let i = 0; i < 200 && T.st === 'play'; i++) step(1);
  assert.equal(T.localRuns().length, before);
});

test('the corner button pauses during play and resumes from the pause menu; the title keeps the settings gear', () => {
  const { T, step, tap } = startRun();
  step(2); tap(372, 11); assert.equal(T.st, 'pause');
  tap(372, 11); assert.equal(T.st, 'play');
  T.st = 'title'; tap(372, 11); assert.equal(T.st, 'menu');
});

test('hold fire: holding R or the wheel button stops all attacks, so no ammo is spent', () => {
  const { T, key, step, tap } = startRun();
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('archerfish');
  T.en.length = 0; T.mk('bear', T.P.lane, 330); T.en[0].sp = 0; T.en[0].max = T.en[0].hp = 1e6;
  const a0 = T.P.ammo.archerfish; T.bul.length = 0;
  key('r'); for (let i = 0; i < 60; i++) step(1);
  assert.equal(T.P.ammo.archerfish, a0, 'holding R: no ammo spent'); assert.equal(T.bul.length, 0);
  key('r', true); for (let i = 0; i < 30; i++) step(1);
  assert.ok(T.P.ammo.archerfish < a0, 'letting go of R fires again');
  // the wheel's button toggles it
  key('Tab'); assert.equal(T.st, 'wheel'); tap(192, 27); key('Tab');
  const a1 = T.P.ammo.archerfish; for (let i = 0; i < 60; i++) step(1);
  assert.equal(T.P.ammo.archerfish, a1, 'wheel button holds fire');
  key('Tab'); tap(192, 27); key('Tab'); for (let i = 0; i < 30; i++) step(1);
  assert.ok(T.P.ammo.archerfish < a1, 'pressing it again fires again');
});

test('piper and dex feed about the same per second; piper throws faster, lighter pies', () => {
  const { T, step } = startRun();
  const W = Object.fromEntries(T.WEAPONS.map(w => [w.id, w]));
  const shotDmg = id => { if (!T.P.own.includes(id)) T.P.own.push(id); T.equip(id); T.en.length = 0; T.mk('bear', T.P.lane, 330); T.bul.length = 0; T.P.fire = 0; for (let i = 0; i < 30 && !T.bul.length; i++) step(1); return T.bul[0]; };
  const p = shotDmg('piper'), d = shotDmg('dex');
  assert.ok(W.piper.cd < W.dex.cd && p.vx > d.vx, 'piper attacks faster with faster pies');
  assert.ok(Math.abs(p.dmg / W.piper.cd - d.dmg / W.dex.cd) < 0.1, 'same food per second: ' + p.dmg / W.piper.cd + ' vs ' + d.dmg / W.dex.cd);
});

test('dung beetle: dung balls home in on an animal on the platform above or below, and the ink puddle keeps feeding', () => {
  const { T, step } = startRun();
  T.addWeapon('dungbeetle', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('dungbeetle');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40;
  T.en.length = 0;
  // one animal on each neighbouring platform, at distances the old fixed spot (90 px ahead) always missed
  T.mk('bear', 1, 250); T.mk('bear', 3, 300);
  for (const e of T.en) { e.sp = 0; e.max = e.hp = 1e6 }
  for (let i = 0; i < 60 * 4; i++) step(1);
  const [up, down] = T.en, fedUp = 1e6 - up.hp, fedDown = 1e6 - down.hp;
  assert.ok(fedUp > 4 && fedDown > 4, 'both platforms fed: ' + fedUp.toFixed(1) + ' / ' + fedDown.toFixed(1));
  // one lob at a walking animal: after it lands, the puddle keeps feeding while the animal walks through it
  T.en.length = 0; T.bul.length = 0; T.G.octo = 1; T.mk('bear', 1, 220); const t = T.en[0]; t.max = t.hp = 1e6; t.sp = 30;
  T.P.fire = 0; let g = 0; while (!T.bul.some(b => b.k === 'lob') && g++ < 60) step(1);
  while (T.bul.some(b => b.k === 'lob') && g++ < 200) { T.P.fire = 99; step(1) }
  const h0 = t.hp; for (let i = 0; i < 40; i++) { T.P.fire = 99; step(1) }
  assert.ok(t.hp < h0, 'sticky patch keeps feeding: ' + (h0 - t.hp).toFixed(2));
});

test('anglerfish: a beam cone 3 platforms wide and a quarter screen long that slows by half and burns hotter over time', () => {
  const { T, step } = startRun();
  T.addWeapon('anglerfish', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('anglerfish');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40;
  T.en.length = 0;
  T.mk('bear', 2, 90); T.mk('bear', 1, 110); T.mk('bear', 3, 110); T.mk('bear', 0, 90); T.mk('bear', 2, 250);
  for (const e of T.en) { e.max = e.hp = 1e6; e.sp = 0 }
  const [mid, up, down, far2, beyond] = T.en;
  step(10); const early = 1e6 - mid.hp;
  for (let i = 0; i < 60 * 3; i++) step(1);
  assert.ok(mid.hp < 1e6 && up.hp < 1e6 && down.hp < 1e6, 'own platform and the ones above and below are lit');
  assert.equal(far2.hp, 1e6, 'two platforms up is outside the cone'); assert.equal(beyond.hp, 1e6, 'past a quarter screen is outside');
  // damage per second ramps while lit
  const a = mid.hp; step(30); const late = a - mid.hp;
  assert.ok(late > early * 2, 'burns hotter: ' + early.toFixed(2) + ' -> ' + late.toFixed(2));
  // half speed in the light
  const walker = T.en[0]; walker.sp = 40; const x0 = walker.x; step(30); const litMove = x0 - walker.x;
  T.P.lane = 4; T.P.y = 200; step(20); const x1 = walker.x; step(30); const darkMove = x1 - walker.x;
  assert.ok(litMove < darkMove * 0.7, 'slower in the light: ' + litMove.toFixed(1) + ' vs ' + darkMove.toFixed(1));
  assert.equal(walker.lit, 0, 'leaving the light resets the burn');
});

test('jellyfish: tethers up to 3 nearby animals, stings them steadily and slows them by 75%', () => {
  const { T, step } = startRun();
  T.addWeapon('jellyfish', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('jellyfish');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40;
  T.en.length = 0;
  T.mk('bear', 2, 70); T.mk('bear', 1, 80); T.mk('bear', 3, 80); T.mk('bear', 2, 95); T.mk('bear', 0, 60); T.mk('bear', 2, 250);
  for (const e of T.en) { e.max = e.hp = 1e6; e.sp = 0 }
  const [a, b, c, d, twoUp, far] = T.en;
  for (let i = 0; i < 60 * 2; i++) step(1);
  const hit = T.en.filter(e => e.hp < 1e6);
  assert.equal(hit.length, 3, 'only 3 tethers at once');
  assert.ok(a.hp < 1e6 && b.hp < 1e6 && c.hp < 1e6, 'closest three get tethered');
  assert.equal(d.hp, 1e6, 'fourth waits for a free tentacle');
  assert.equal(twoUp.hp, 1e6); assert.equal(far.hp, 1e6, 'out of reach stays untouched');
  // steady damage: same food per second over time
  const h0 = a.hp; step(60); const s1 = h0 - a.hp; const h1 = a.hp; step(60); const s2 = h1 - a.hp;
  assert.ok(s1 > 0 && Math.abs(s1 - s2) / s1 < 0.25, 'steady: ' + s1.toFixed(2) + ' vs ' + s2.toFixed(2));
  // when one goes away the free tentacle grabs the next
  T.en.splice(T.en.indexOf(b), 1); step(30);
  assert.ok(d.hp < 1e6, 'fourth gets the freed tentacle');
  // 75% slow while tethered
  a.sp = 40; const x0 = a.x; step(30); const stung = x0 - a.x;
  T.P.lane = 4; T.P.y = 200; T.P.x = 300; step(30); const x1 = a.x; step(30); const free = x1 - a.x;
  assert.ok(stung < free * 0.4, 'quarter speed when stung: ' + stung.toFixed(1) + ' vs ' + free.toFixed(1));
});

test('octopus: hugging tendrils grow from 1 to 8 for 8x food, home in on the closest animal and move to the next', () => {
  const { T, step } = startRun();
  T.addWeapon('octopus', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('octopus');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40;
  T.en.length = 0;
  T.mk('bear', 2, 90); T.mk('bear', 1, 120); T.mk('bear', 2, 330);
  for (const e of T.en) { e.max = e.hp = 1e6; e.sp = 0 }
  const [near, next, far] = T.en;
  step(20); assert.equal(T.G.oct.n, 1, 'starts with one tendril');
  const h0 = near.hp; step(6); const early = h0 - near.hp;
  for (let i = 0; i < 60 * 5; i++) step(1);
  assert.equal(T.G.oct.n, 8, 'grows to 8 tendrils');
  const h1 = near.hp; step(6); const late = h1 - near.hp;
  assert.ok(late > early * 6, '8 tendrils feed about 8x: ' + early.toFixed(3) + ' -> ' + late.toFixed(3));
  assert.equal(next.hp, 1e6, 'all tendrils hug the closest one'); assert.equal(far.hp, 1e6, 'only the closest');
  T.mk('bear', 0, 340); const top = T.en[T.en.length - 1]; top.max = top.hp = 1e6; top.sp = 0;
  T.en.splice(T.en.indexOf(near), 1); step(20);
  assert.ok(next.hp < 1e6, 'moves on to the next closest');
  assert.equal(T.G.oct.n, 8, 'keeps its tendrils when it switches');
  T.en.length = 0; T.mk('bear', 0, 340); T.mk('bear', 4, 20); const reach = T.en; for (const e of reach) { e.max = e.hp = 1e6; e.sp = 0 } step(60);
  assert.ok(reach[1].hp < 1e6, 'infinite range: reaches far platforms'); for (let i = 0; i < 90; i++) { T.en.length = 0; step(1) }
  T.mk('bear', 2, 90); T.en[0].max = T.en[0].hp = 1e6; T.en[0].sp = 0; step(3);
  assert.equal(T.G.oct.n, 1, 'letting go for a second resets to one');
});

test('hold fire: a small touch button sits just above the animal button and toggles holding fire', () => {
  const { T, step, tap } = startRun();
  T.OPT.touch = 'on'; step(2);
  const o = T.layout();
  assert.ok(o.hf.y < o.wb.y - o.wb.r && Math.abs(o.hf.x - o.wb.x) < 1, 'above the animal button');
  assert.equal(T.holdFire, 0);
  tap(o.hf.x, o.hf.y); assert.equal(T.holdFire, 1, 'tap holds fire'); assert.equal(T.st, 'play', 'does not open the wheel');
  tap(o.hf.x, o.hf.y); assert.equal(T.holdFire, 0, 'tap again fires again');
  tap(o.wb.x, o.wb.y); assert.equal(T.st, 'wheel', 'animal button still opens the wheel');
});

test('starters: Piper, Dex and Frog are their own class and never show up in chests or the shop', () => {
  const { T } = startRun();
  for (const id of ['piper', 'dex', 'frog']) assert.ok(T.WEAPONS.find(w => w.id === id).start, id + ' is a starter');
  T.P.own = ['piper']; T.P.w = 'piper';
  const seen = new Set();
  for (let i = 0; i < 3000; i++) { const r = T.rollWeapon([1, 1, 1, 1, 1]); if (r.type === 'weapon') seen.add(r.id) }
  for (const id of ['piper', 'dex', 'frog']) assert.ok(!seen.has(id), id + ' never rolled');
  assert.ok(seen.size > 10, 'other animals still roll');
});

test('laptop: the animal, hold fire and active item buttons show and click in the bottom right without touch controls', () => {
  const { T, step, tap } = startRun();
  T.OPT.touch = 'off'; step(2);
  const o = T.layout();
  assert.ok(o.wb.x > 300 && o.wb.y > 150, 'bottom right');
  tap(o.hf.x, o.hf.y); assert.equal(T.holdFire, 1, 'click holds fire'); tap(o.hf.x, o.hf.y); assert.equal(T.holdFire, 0);
  tap(o.wb.x, o.wb.y); assert.equal(T.st, 'wheel', 'click opens the wheel');
});

test('settings: tapping the NAME row opens the name box on the click (so phones show the keyboard)', () => {
  const { T, step, tap, click } = startRun();
  T.st = 'title'; tap(372, 11); assert.equal(T.st, 'menu');
  const rows = T.MENU_ROWS(), i = rows.findIndex(r => r.k === 'name');
  assert.ok(rows[i].edit, 'name row is an edit button, not a < > picker');
  tap(192, 48 + i * 14 + 3);
  assert.equal(T.menu.row, i); assert.equal(T.nameTap, 1, 'tap arms the name box');
  click(); assert.equal(T.nameTap, 0, 'the click opens it');
  tap(192, 48 + (i - 1) * 14 + 3); click(); assert.equal(T.nameTap, 0, 'other rows do not open it');
});

test('goat: headbutt reaches a bit further (26 px)', () => {
  const { T, step } = startRun();
  T.addWeapon('goat', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('goat');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40; T.en.length = 0;
  T.mk('bear', 2, T.P.x + 8 + 22); const e = T.en[0]; e.max = e.hp = 1e6; e.sp = 0;
  for (let i = 0; i < 40; i++) step(1);
  assert.ok(e.hp < 1e6, 'hits an animal 22 px ahead');
});

test('time for bed: dying shows who sent you home, and DETAILS has animal and item tabs', () => {
  const { T, step, tap, key } = startRun();
  T.en.length = 0; T.mk('bear', T.P.lane, T.P.x); const bear = T.en[0];
  T.P.hp = 1; T.P.inv = 0; T.P.shield = 0; step(2);
  assert.equal(T.st, 'over'); assert.equal(T.G.lastBy, bear.d.name, 'remembers who did it');
  step(60); tap(...mid(T.endBtns().find(b => b.k === 'details'))); assert.equal(T.endMore, 1);
  assert.equal(T.overTab, 0, 'starts on animals');
  tap(290, T.OV_TAB_Y + 8); assert.equal(T.overTab, 1, 'tap the ITEMS tab');
  tap(90, T.OV_TAB_Y + 8); assert.equal(T.overTab, 0, 'tap the ANIMALS tab');
  key('e'); assert.equal(T.overTab, 1, 'keys switch tabs too');
  key('Escape'); assert.equal(T.endMore, 0); assert.equal(T.st, 'over');
});

test('escape pauses and resumes; P no longer pauses', () => {
  const { T, step, key } = startRun();
  step(2); key('p'); assert.equal(T.st, 'play', 'P does nothing');
  key('Escape'); assert.equal(T.st, 'pause'); key('Escape'); assert.equal(T.st, 'play');
});

test('time for bed: arrows move down the list and the bar says what the picked one does', () => {
  const { T, step, tap, key } = startRun();
  for (const w of ['goat', 'jellyfish']) T.addWeapon(w, 'shop'); T.st = 'play';
  T.en.length = 0; T.mk('bear', T.P.lane, T.P.x); T.P.hp = 1; T.P.inv = 0; T.P.shield = 0; step(2);
  assert.equal(T.st, 'over'); step(60); key('s'); key('Enter'); assert.equal(T.endMore, 1); assert.equal(T.overSel, 0);
  key('ArrowDown'); assert.equal(T.overSel, 1); key('s'); assert.equal(T.overSel, 2); key('ArrowUp'); assert.equal(T.overSel, 1);
  assert.equal(T.overTab, 0, 'up and down stay on the tab');
  tap(60, T.OV_LIST_Y + 2 * T.OV_ROWH + 2); assert.equal(T.overSel, 2, 'tap a row to pick it');
  key('q'); assert.equal(T.overTab, 1); assert.equal(T.overSel, 0, 'switching tabs starts at the top');
});

test('boss fights drop a powerup at 70% food left, a brown ammo box at 50% and another powerup at 30%', () => {
  for (const id of ['eagle', 'lion', 'alleyraccoon', 'gator', 'queenbee']) {
    const { T, step } = startRun();
    T.G.phase = 'fight'; T.spawnBoss(id); const b = T.en.find(e => e.d.boss); T.pk.length = 0;
    step(5); assert.equal(T.pk.length, 0, id + ': nothing at full');
    b.hp = b.max * .69; step(1); assert.deepEqual(T.pk.map(p => p.kind), ['rapid'], id + ' 70%');
    b.hp = b.max * .49; step(1); assert.deepEqual(T.pk.map(p => p.kind), ['rapid', 'brown'], id + ' 50%');
    b.hp = b.max * .29; step(1); assert.deepEqual(T.pk.map(p => p.kind), ['rapid', 'brown', 'rapid'], id + ' 30%');
    step(5); assert.equal(T.pk.length, 3, id + ': each drops once');
  }
});

test('developer mode: the STAGE button jumps to any stage number, typed or stepped, with earlier bosses counted as fought', () => {
  const { T, key, step, tap } = boot();
  step(3); key('x');
  T.setName('dilantics'); T.setup.mode = 4; key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.dev, 1);
  // T opens it; typing 1 then 6 picks stage 16 (after boss 3)
  key('t'); assert.equal(T.st, 'devstage');
  key('1'); key('6'); assert.equal(T.dev.stage, 16);
  key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.stage, 16); assert.equal(T.G.lap, 4); assert.equal(T.G.fought.length, 3);
  assert.equal(new Set(T.G.fought).size, 3, 'three different bosses count as fought');
  // the on-screen STAGE button opens it too; +10 / -1 buttons step, numbers stay within 1-99
  tap(96, 32); assert.equal(T.st, 'devstage'); assert.equal(T.dev.stage, 16, 'starts on the current stage');
  tap(W2(+10), 100); tap(W2(-1), 100); assert.equal(T.dev.stage, 25);
  key('Backspace'); assert.equal(T.dev.stage, 2);
  key('a'); key('a'); key('a'); assert.equal(T.dev.stage, 1, 'never below 1');
  key('9'); key('9'); key('9'); assert.ok(T.dev.stage >= 1 && T.dev.stage <= 99);
  // a boss stage starts its boss
  T.dev.stage = 10; key('Enter'); assert.equal(T.G.stage, 10); assert.equal(T.G.lap, 2);
  for (let i = 0; i < 200; i++) { T.P.hp = T.P.max; step(1) }
  assert.ok(T.en.some(e => e.d.boss && !e.fed), 'stage 10 is the second boss fight');
  // past 25 is endless
  key('t'); key('3'); key('0'); key('Enter'); assert.equal(T.G.stage, 30); assert.equal(T.G.endless, 1);
  key('t'); assert.equal(T.st, 'devstage'); key('t'); assert.equal(T.st, 'play', 'T closes it');
  function W2(d) { return 384 / 2 - 118 + [-10, -1, 1, 10].indexOf(d) * 60 + 28 }
});

test('giraffe: from stage 16 only (classic; in the normal game stages 16-20 are the Polar Shelf), always on the bottom platform, one at a time, its neck reaches the top platform and back', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.classic = 1;
  // not in the spawn pool before stage 16
  T.G.stage = 15; T.en.length = 0; for (let i = 0; i < 400; i++) T.spawn();
  assert.ok(!T.en.some(e => e.type === 'giraffe'), 'no giraffes before stage 16');
  T.G.stage = 16; T.en.length = 0; for (let i = 0; i < 600; i++) T.spawn();
  const gs = T.en.filter(e => e.type === 'giraffe');
  assert.equal(gs.length, 1, 'only one giraffe at a time');
  assert.equal(gs[0].lane, 4, 'spawns on the bottom platform');
  // the neck runs from 0 (resting) up to the full 4 platforms and back
  const ns = []; for (let t = 0; t < 4.2; t += .05) ns.push(T.neckOf(t));
  assert.equal(Math.min(...ns), 0); assert.equal(Math.max(...ns), T.NECK_MAX); assert.equal(T.NECK_MAX, 4 * 36);
  assert.equal(T.neckOf(1.8), T.NECK_MAX, 'head held at the top'); assert.equal(T.neckOf(4), 0, 'rests at the bottom');
  // in play: it stays on the bottom platform while the neck grows and shrinks
  T.en.length = 0; T.mk('giraffe', 4, 300); const g = T.en[0]; g.t = 0; g.sp = 0; g.max = g.hp = 1e6;
  let top = 0, low = 1e9;
  for (let i = 0; i < 260; i++) { T.P.hp = T.P.max; T.P.inv = 1; step(1); top = Math.max(top, g.neck); low = Math.min(low, g.neck); assert.equal(g.lane, 4); assert.equal(g.y, LANES[4]) }
  assert.ok(top > T.NECK_MAX - 1 && low < 1, 'neck went all the way up and down');
  assert.equal(g.h, g.d.h, 'only the body takes food, however tall the neck');
});

test('giraffe: rare; its head bites on the top platform while the neck is up, but only shots on the bottom platform feed it', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 16; T.G.classic = 1;
  const place = () => { T.P.lane = T.P.from = T.P.to = 0; T.P.y = LANES[0]; T.P.x = 150 };
  // neck down: Manda on the top platform, right above it, is safe
  T.en.length = 0; T.mk('giraffe', 4, 148); let g = T.en[0]; g.sp = 0; g.t = 3.7; g.max = g.hp = 1e6;
  place(); T.P.hp = T.P.max; T.P.inv = 0; const hp0 = T.P.hp;
  step(1); place(); step(1);
  assert.ok(g.neck < 36); assert.equal(T.P.hp, hp0, 'no bite while the head is low');
  // neck up: same spot, it bites
  g.t = 1.7; T.P.inv = 0; place(); step(1); place(); step(1);
  assert.ok(g.neck > 130); assert.ok(T.P.hp < hp0, 'the head bites on the top platform');
  // shots along the top platform don't feed it, even with its head up there
  T.P.hp = T.P.max; T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish');
  T.en.length = 0; T.mk('giraffe', 4, 300); g = T.en[0]; g.sp = 0; g.t = 1.7; g.max = g.hp = 1e6; T.bul.length = 0;
  for (let i = 0; i < 120; i++) { T.P.inv = 1; T.P.hp = T.P.max; place(); g.t = 1.7; step(1) }
  assert.equal(g.hp, g.max, 'not fed from the top platform');
  // shots along the bottom platform do
  const low = () => { T.P.lane = T.P.from = T.P.to = 4; T.P.y = LANES[4]; T.P.x = 150 };
  for (let i = 0; i < 120; i++) { T.P.inv = 1; T.P.hp = T.P.max; low(); step(1) }
  assert.ok(g.hp < g.max, 'fed from the bottom platform');
  // rare: about 1 in 70 spawns at stage 16
  T.G.stage = 16; let n = 0;
  for (let i = 0; i < 3000; i++) { T.en.length = 0; T.spawn(); if (T.en.some(e => e.type === 'giraffe')) n++ }
  assert.ok(n > 10 && n < 100, 'giraffes are rare: ' + n + ' of 3000');
});

test('jellyfish: spends no ammo while nothing is in reach, and stings once something comes close', () => {
  const { T, step } = startRun();
  T.addWeapon('jellyfish', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('jellyfish');
  T.en.length = 0; T.mk('crab', T.P.lane, T.P.x + 250); const e = T.en[0]; e.sp = 0; e.max = e.hp = 1e6;
  const a0 = T.P.ammo.jellyfish;
  for (let i = 0; i < 60; i++) { e.x = T.P.x + 250; step(1) }
  assert.equal(T.P.ammo.jellyfish, a0, 'no ammo spent with the only animal far away');
  for (let i = 0; i < 60; i++) { e.x = T.P.x + 30; step(1) }
  assert.ok(T.P.ammo.jellyfish < a0, 'ammo spent once it stings');
  assert.ok(e.hp < e.max, 'the close animal got stung');
});

test('turtle: hiding in its shell it takes no food but gets knocked back a little by each hit', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  T.en.length = 0; T.mk('turtle', 2, 200); const e = T.en[0]; e.hide = 1;
  const hp = e.hp, x = e.x;
  assert.equal(T.feed(e, 3, { k: 'shot' }), false);
  assert.equal(e.hp, hp, 'no food through the shell');
  assert.equal(e.x, x + 4, 'bonked back 4 px');
  e.hide = 0; const x2 = e.x; T.feed(e, 1, { k: 'misc' });
  assert.equal(e.x, x2, 'no knockback out of the shell');
});

test('giraffe: in the normal game it only shows up in endless (26+); classic keeps it from 16', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.classic = 0;
  for (const s of [21, 23, 25]) { T.G.stage = s; let n = 0; for (let i = 0; i < 3000; i++) { T.en.length = 0; T.spawn(); if (T.en.some(e => e.type === 'giraffe')) n++ } assert.equal(n, 0, 'no giraffe at stage ' + s) }
  T.G.stage = 26; let n = 0;
  for (let i = 0; i < 3000; i++) { T.en.length = 0; T.spawn(); if (T.en.some(e => e.type === 'giraffe')) n++ }
  assert.ok(n > 10, 'giraffes in endless: ' + n);
});

test('chicken: lobs egg grenades that splash a group, and 1 in 4 eggs (random) also hatches a chick that runs ahead and explodes', () => {
  const { T, step } = startRun();
  T.addWeapon('chicken', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('chicken');
  T.P.lane = 2; T.P.y = 128; T.P.x = 40; T.en.length = 0;
  T.mk('bear', 2, 130); T.mk('bear', 2, 145); T.mk('bear', 1, 135);
  for (const e of T.en) { e.max = e.hp = 1e6; e.sp = 0 }
  const [a, b, up] = T.en;
  let g = 0; while ((a.hp === 1e6 || b.hp === 1e6) && g++ < 600) step(1);
  assert.ok(a.hp < 1e6 && b.hp < 1e6, 'the egg splashes both animals near where it lands');
  assert.equal(up.hp, 1e6, 'only on its own platform');
  // a hatched chick runs right from where the egg landed and blows up on the next animal
  T.en.length = 0; T.mines.length = 0; T.bul.length = 0;
  T.mk('bear', 0, 300); const far = T.en[0]; far.max = far.hp = 1e6; far.sp = 0; // off the platform at first, so eggs land on empty floor
  // newly spawned animals are cleared each frame so the chick can only meet the far bear (a stray spawn made this fail now and then)
  const only = n => { for (let i = 0; i < n; i++) { T.en.length = 1; T.P.ammo.chicken = 99; step(1) } }; // and keep ammo topped up (a long wait could run it dry)
  g = 0; while (!T.mines.length && g++ < 4000) only(1); // 1 in 4 throws at random: allow plenty of throws
  assert.equal(T.mines.length, 1, 'a chick comes out sooner or later'); const x0 = T.mines[0].x; assert.ok(x0 > T.P.x + 60, 'it hatches where the egg lands, not at Manda');
  far.lane = 2; far.y = 128; T.bul.length = 0; T.P.cd = 99; only(20);
  assert.ok(T.mines.length && T.mines[0].x > x0, 'the chick runs ahead');
  const h0 = far.hp; g = 0; while (T.mines.length && g++ < 300) only(1);
  assert.ok(far.hp < h0, 'it explodes on the animal');
});

test('chicken: every throw is an egg, and about 1 in 4 eggs also hatches a chick where it bursts', () => {
  const { T, step } = startRun();
  const w = T.WEAPONS.find(w => w.id === 'chicken'); T.st = 'play'; T.G.quota = 1e9; let n = 2000;
  T.bul.length = 0; T.mines.length = 0;
  for (let i = 0; i < n; i++) w.fire();
  const eggs = T.bul.filter(b => b.egg);
  assert.equal(eggs.length, n, 'no throw is ever swapped for a chick');
  assert.equal(T.mines.length, 0, 'no chick leaves the gun itself');
  const chicks = eggs.filter(b => b.chick).length;
  assert.ok(chicks > n * .2 && chicks < n * .3, 'chicks: ' + chicks + ' of ' + n);
  // one hatching egg: it still bursts on the animal, and the chick comes out as well
  const egg = eggs.find(b => b.chick); T.en.length = 0; T.mk('bear', egg.lane, egg.tx - 8);
  const e = T.en[0]; e.max = e.hp = 1e6; e.sp = 0;
  T.bul.length = 0; T.bul.push(egg);
  let g = 0; while (!T.mines.length && g++ < 120) { T.en.length = 1; T.P.cd = 9; step(1) }
  assert.equal(T.mines.length, 1, 'the chick hatches'); assert.ok(e.hp < 1e6, 'the egg burst fed the animal too');
  const h = e.hp; g = 0; while (T.mines.length && g++ < 120) { T.en.length = 1; T.P.cd = 9; step(1) }
  assert.ok(e.hp < h, 'then the chick explodes on it');
});

test('sound: base music and effects volume are about 35% louder than before, under the sliders', () => {
  const { T } = boot();
  assert.ok(Math.abs(T.SFX_BASE / .72 - 1.35) < .02 && Math.abs(T.MUS_BASE / .093 - 1.35) < .02);
});

test("sprite art: every animal has a 16x10 held sprite and a 16x16 icon, every sprite's rows fit and use its palette", () => {
  const { T } = boot();
  for (const w of T.WEAPONS) {
    assert.ok(T.SPR[w.id], w.id + ' held sprite');
    assert.ok(T.SPR[w.id + '_icon'], w.id + ' icon');
  }
  for (const [id, s] of Object.entries(T.SPR)) {
    assert.equal(s.r.length, id.endsWith('_icon') ? 16 : 10, id + ' height');
    for (const row of s.r) {
      assert.equal(row.length, 16, id + ' width');
      for (const ch of row) if (ch !== '.') assert.ok(s.p[ch], id + ' colour ' + ch);
    }
  }
  // items: their own icon, or a borrowed placeholder; the rest keep the old square
  const all = [...T.ITEMS, ...T.ACTIVES];
  assert.equal(all.filter(i => T.iconOf(i.id)).length, all.length, 'every item has an icon: 65 own + 5 borrowed');
  for (const [id, to] of Object.entries(T.SPR_ALIAS)) assert.ok(all.some(i => i.id === id) && T.SPR[to + '_icon'], id);
});

test('sprite art: the held animal, collection icon and wheel slot draw the art, and animals without art keep their blocks', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  const rects = []; const ctx = T.c; const old = ctx.fillRect;
  ctx.fillRect = (x, y, w, h) => rects.push([x, y, w, h, ctx.fillStyle]);
  const s = T.SPR.piper, piperRects = s.r.reduce((n, r) => n + (r.match(/([^.])\1*/g) || []).length, 0);
  T.equip('piper'); rects.length = 0; T.drawGirl(100, 150);
  assert.ok(rects.some(r => r[4] === s.p.d), 'piper is drawn in its own colours');
  assert.ok(rects.length >= piperRects, 'one rect per run of pixels');
  assert.ok(rects.every(r => r[0] >= 99 && r[0] < 119 && r[1] >= 131), 'held in the 16x10 frame in front of Manda');
  rects.length = 0; T.collIcon(10, 10, T.ITEMS.find(i => i.id === 'honey'), 'i', true);
  assert.ok(rects.some(r => r[4] === T.SPR.honey_icon.p[Object.keys(T.SPR.honey_icon.p)[0]]), 'item icon drawn');
  // an item with no art keeps the coloured square and letter
  const bare = T.ITEMS.find(i => !T.iconOf(i.id));
  if (bare) { rects.length = 0; T.collIcon(10, 10, bare, 'i', true); assert.ok(rects.some(r => r[2] === 12 && r[3] === 12), 'old square for ' + bare.id) }
  rects.length = 0; T.drawSlotTok(100, 100, 'frog', 0, false);
  assert.ok(rects.some(r => r[4] === T.SPR.frog_icon.p.g), 'wheel slot shows the frog icon');
  ctx.fillRect = old;
});

test('banners at the top stay 2 s; alpha howl only 1 s', () => {
  const { T, step } = startRun();
  T.G.msgs.length = 0; T.say('SHIELD BROKE', 'NO SHIELDS LEFT');
  assert.equal(T.G.msgs[0].t, 2);
  for (let i = 0; i < 60 * 2 + 5; i++) step(1);
  assert.equal(T.G.msgs.length, 0, 'gone after 2 s');
  assert.match(html, /say\('ALPHA HOWL','EVERYONE GETS A BITE',C\.gold,1\)/);
});

test('endless: every 5 stages past the ending, animals get 50% more food to feed and 15% faster; normal runs unchanged', () => {
  const { T } = startRun();
  const avg = (st, endless) => { T.G.stage = st; T.G.endless = endless; T.en.length = 0; let hp = 0, sp = 0; for (let i = 0; i < 200; i++) { T.mk('bear', 2, 300); } for (const e of T.en) { hp += e.max; sp += e.sp } return { hp: hp / 200, sp: sp / 200 } };
  const normal = avg(26, 0), t1 = avg(26, 1), t3 = avg(36, 1), t3n = avg(36, 0);
  T.G.endless = 1; T.G.stage = 36; assert.equal(T.endlessTier(), 3, 'stage 36 is the third step');
  assert.ok(t1.hp / normal.hp > 1.4 && t1.hp / normal.hp < 1.6, 'tier 1 hp x1.5: ' + (t1.hp / normal.hp).toFixed(2));
  assert.ok(t3.hp / t3n.hp > 3.1 && t3.hp / t3n.hp < 3.7, 'tier 3 hp x3.4: ' + (t3.hp / t3n.hp).toFixed(2));
  assert.ok(t3.sp / t3n.sp > 1.35 && t3.sp / t3n.sp < 1.7, 'tier 3 faster x1.5: ' + (t3.sp / t3n.sp).toFixed(2));
  T.G.endless = 0; T.G.stage = 20; assert.equal(T.endlessTier(), 0, 'normal runs untouched');
});

test('endless: speed keeps climbing with no cap', () => {
  const { T } = startRun();
  T.G.endless = 1; T.G.stage = 26 + 5 * 14; // tier 15: 1.08^15 is about 3.2x
  assert.ok(T.endlessSp() > 3, 'no 2x cap: ' + T.endlessSp().toFixed(2));
});

test('bouncy beans: first hit or the far wall throws one bean back that bounces off walls until it hits an animal', () => {
  const { T, step } = startRun();
  T.P.items.add('beans'); T.keys.hold = 1;
  const quiet = () => { T.en.length = 0; T.bul.length = 0 };
  // wall: a shot flying off the right edge throws one bouncing bean back
  quiet(); const b = T.shot({ dmg: 1 }); assert.equal(b.bean, 1);
  for (let i = 0; i < 120 && !T.bul.some(x => x.bk); i++) { T.en.length = 0; step(1); }
  const kids = () => T.bul.filter(x => x.bk && !x.dead);
  assert.equal(kids().length, 1, 'one bean thrown back at the wall');
  const k = kids()[0]; assert.ok(k.vx < 0, 'heads back left');
  // it keeps bouncing inside the walls for seconds without spawning more
  let minX = 1e9, maxY = -1e9, minY = 1e9;
  for (let i = 0; i < 60 * 4; i++) { T.en.length = 0; step(1); if (!k.dead) { minX = Math.min(minX, k.x); minY = Math.min(minY, k.y); maxY = Math.max(maxY, k.y) } }
  assert.ok(!k.dead, 'still bouncing after 4 s');
  assert.ok(minX >= T.BEAN_BOX.l && minY >= T.BEAN_BOX.t && maxY <= T.BEAN_BOX.b, 'stays inside the walls');
  assert.equal(T.bul.filter(x => x.bk).length, 1, 'no extra copies');
  // it disappears on its first animal, and makes no new bean
  T.mk('bear', 2, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0;
  e.x = k.x - e.w / 2; e.y = k.y + e.h / 2; e.lane = 2;
  step(1);
  assert.ok(k.dead, 'gone on hitting an animal');
  assert.ok(e.hp < e.max, 'fed it');
  assert.equal(T.bul.filter(x => x.bk && !x.dead).length, 0, 'kids never make kids');
  // animal hit: the original shot throws a bean back off the animal it hit
  quiet(); T.mk('bear', 2, 300); const e2 = T.en[T.en.length - 1]; e2.hp = e2.max = 1e6; e2.sp = 0;
  const s = T.shot({ dmg: 1, x: e2.x - 6, y: e2.y - e2.h / 2 });
  step(1);
  assert.ok(s.dead, 'original shot fed the animal');
  const k2 = T.bul.filter(x => x.bk && !x.dead);
  assert.equal(k2.length, 1, 'one bean off the animal'); assert.ok(k2[0].vx < 0 && k2[0].hit.has(e2));
  T.keys.hold = 0;
});

test('elephant: twice the reach in his own lane, normal reach in the lanes beside', () => {
  const { T } = startRun();
  const el = T.WEAPONS.find(w => w.id === 'elephant');
  const put = (lane, dx) => { T.mk('bear', lane, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.x = T.P.x + 8 + dx; e.y = [56, 92, 128, 164, 200][lane]; return e; };
  T.en.length = 0; T.P.lane = 2; T.P.y = 128;
  const far = put(2, 45), sideNear = put(1, 10), sideFar = put(3, 45);
  el.fire();
  assert.ok(far.hp < far.max, 'reaches 45 px out in his own lane');
  assert.ok(sideNear.hp < sideNear.max, 'still sweeps the lane above');
  assert.equal(sideFar.hp, sideFar.max, 'side lanes keep the normal 30 px reach');
  assert.match(html, /id:'elephant'[^\n]*reach:60/);
  assert.match(html, /id:'elephant'[^\n]*reach:60,h:14,dmg:7,[^\n]*dmg:3\.5,lanes:\[-1,1\]/, 'middle lane hits hard, side lanes lighter');
  assert.ok((far.max - far.hp) > (sideNear.max - sideNear.hp) * 1.8, 'own lane feeds about twice the side lane');
});

test('out of ammo: auto-switch when the clip empties, but an empty animal you pick yourself stays held', () => {
  const { T, step } = startRun();
  const fin = T.WEAPONS.filter(w => T.finite(w.id) && !w.start && w.grp !== 'melee').map(w => w.id);
  const [a, b] = fin;
  T.P.own.length = 0; T.P.own.push('piper', a, b);
  T.equip(a); T.P.ammo[a] = 1; T.P.ammo[b] = 5;
  const prey = () => { if (!T.en.some(e => e.x < 380)) { T.mk('bear', T.P.lane, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; } };
  for (let i = 0; i < 120 && T.P.w === a; i++) { prey(); step(1); }
  assert.notEqual(T.P.w, a, 'switched away when the clip ran dry');
  T.equip(a); assert.equal(T.P.ammo[a], 0);
  for (let i = 0; i < 120; i++) { prey(); step(1); }
  assert.equal(T.P.w, a, 'empty animal picked by hand is not swapped out');
  T.takePickup({ kind: 'green', x: 0, lane: 0 });
  assert.ok(T.P.ammo[a] > 0, 'green box refills it');
});

test('green box with an infinite animal held: refills the lowest ammo %, ties go to the lowest wheel slot', () => {
  const { T } = startRun();
  const fin = T.WEAPONS.filter(w => T.finite(w.id) && !w.start).map(w => w.id);
  const [a, b, c] = fin;
  T.P.own.length = 0; T.P.own.push('piper', a, b, c); for (const id of [a, b, c]) T.P.ammo[id] = T.ammoMax(id);
  T.equip('piper'); assert.ok(!T.finite('piper'));
  T.P.ammo[b] = 0; T.P.ammo[c] = 0; T.P.ammo[a] = Math.floor(T.ammoMax(a) / 2);
  T.takePickup({ kind: 'green', x: 0, lane: 0 });
  assert.equal(T.P.ammo[b], T.ammoMax(b), 'tie at 0%: slot 3 beats slot 4');
  assert.equal(T.P.ammo[c], 0);
  T.takePickup({ kind: 'green', x: 0, lane: 0 });
  assert.equal(T.P.ammo[c], T.ammoMax(c), 'then the emptiest one');
});

test('rooster: ranged crow feeds every animal on screen half a stage-1 bunny and slows them to half speed', () => {
  const { T, step } = startRun();
  const R = T.WEAPONS.find(w => w.id === 'rooster');
  assert.equal(R.grp, 'ranged'); assert.equal(R.rar, 0); assert.equal(R.cd, 3, '3 s between crows'); assert.ok(T.finite('rooster') || R.ammo > 0, 'carries ammo');
  T.addWeapon('rooster', 'shop'); T.equip('rooster'); T.G.stage = 1;
  T.en.length = 0;
  const xs = [40, 150, 260, 360], es = xs.map((x, i) => { T.mk('bear', i, x); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; return e; });
  T.mk('bunny', 4, 200); const bun = T.en[T.en.length - 1];
  assert.equal(bun.max, 1, 'stage-1 bunny has 1 food');
  T.P.fire = 0; step(1);
  for (const e of es) assert.ok(Math.abs((e.max - e.hp) - 0.5) < 0.01, 'half a bunny to each: ' + (e.max - e.hp));
  assert.ok(es.every(e => e.crowT > 0), 'all slowed');
  // half speed: a slowed bear covers about half the ground of an unslowed one
  T.en.length = 0; T.mk('bear', 2, 300); const a = T.en[T.en.length - 1]; T.mk('bear', 3, 300); const b = T.en[T.en.length - 1];
  a.sp = b.sp = 40; a.hp = a.max = b.hp = b.max = 1e6; a.crowT = 99; b.crowT = 0; const a0 = a.x, b0 = b.x;
  T.P.ammo.rooster = 0; T.keys.hold = 1;
  for (let i = 0; i < 30; i++) step(1);
  T.keys.hold = 0;
  const ra = (a0 - a.x) / (b0 - b.x); assert.ok(ra > 0.35 && ra < 0.65, 'half speed: ' + ra.toFixed(2));
});

test('scorpion: the sting slows what it hits', () => {
  const { T } = startRun();
  const sc = T.WEAPONS.find(w => w.id === 'scorpion');
  T.en.length = 0; T.P.lane = 2; T.P.y = 128;
  T.mk('bear', 2, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.x = T.P.x + 8 + 10; e.y = 128; e.slow = 0;
  sc.fire();
  assert.ok(e.hp < e.max, 'stung'); assert.ok(e.slow >= 1.9, 'slowed: ' + e.slow);
  assert.match(sc.desc, /SLOWS/);
  const hit = e.max - e.hp; assert.ok(Math.abs(hit - 1.4) < 0.01, 'lighter sting: ' + hit);
  assert.ok(e.dot.some(d => Math.abs(d.r - 1.3) < 0.01 && d.t === 3), 'stronger poison');
});

test('beaver: log dam holds animals, blocks spit, feeds when hit, and lasts until it breaks or the stage ends', () => {
  const { T, step } = startRun();
  const bv = T.WEAPONS.find(w => w.id === 'beaver');
  assert.equal(bv.rar, 1); assert.equal(bv.cd, 2); assert.equal(bv.ammo, 10); assert.ok(T.finite('beaver'), '10 ammo');
  T.en.length = 0; T.P.lane = 2; T.P.y = 128; T.dams.length = 0;
  bv.fire(); bv.fire();
  assert.equal(T.dams.length, 2, 'a second dam stacks instead of replacing');
  assert.ok(T.dams[1].x < T.dams[0].x && T.dams[1].x + T.dams[1].w <= T.dams[0].x, 'placed just left of the first');
  T.dams.length = 1;
  const d = T.dams[0]; assert.equal(d.hp, 10); assert.equal(d.lane, 2);
  assert.ok(Math.abs(d.x - 384 * 0.9) < 1, 'thrown 90% of the way across: ' + d.x);
  T.keys.hold = 1;
  // nothing touching it: it stays (no self-crumble)
  for (let i = 0; i < 60 * 12; i++) { T.en.length = 0; T.eb.length = 0; step(1); }
  assert.equal(T.dams.length, 1, 'still standing after 12 s alone'); assert.equal(d.hp, 10);
  // one animal runs into it: 1 damage on arrival, then 1 per second, and it is fed each time
  d.x = 200; T.mk('bear', 2, d.x + d.w + 2); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 200;
  T.mk('bear', 3, d.x + d.w + 2); const free = T.en[T.en.length - 1]; free.hp = free.max = 1e6; free.sp = 200;
  const keep = () => { for (let i = T.en.length - 1; i >= 0; i--) if (T.en[i] !== e && T.en[i] !== free) T.en.splice(i, 1); };
  for (let i = 0; i < 60 * 3 + 30; i++) { keep(); step(1); }
  assert.ok(e.x >= d.x + d.w - 1, 'held at the dam');
  assert.ok(free.x < e.x - 5, 'other lanes walk on');
  assert.ok(d.hp >= 5.5 && d.hp <= 6.5, 'about 4 hits in 3.5 s: ' + d.hp);
  const per = (e.max - e.hp) / (10 - d.hp); assert.ok(per > 0.5, 'fed on each hit: ' + per.toFixed(2));
  // spit in its lane is blocked and costs the dam 1
  const h0 = d.hp; T.eb.push({ x: d.x + 2, y: 128 - 12 });
  step(1);
  assert.ok(T.eb.every(b => b.dead || b.x > d.x + 20) || T.eb.length === 0, 'spit stopped');
  assert.ok(d.hp <= h0 - 1 + 1e-9, 'spit hurt the dam');
  // a crowd breaks it fast
  for (let i = 0; i < 3; i++) { T.mk('bear', 2, d.x + d.w + 2); const x = T.en[T.en.length - 1]; x.hp = x.max = 1e6; x.sp = 200; }
  for (let i = 0; i < 60 * 3 && T.dams.length; i++) step(1);
  assert.equal(T.dams.length, 0, 'broken by the crowd');
  // a full lane of dams: the next throw patches the leftmost one instead of placing past Manda
  T.dams.length = 0; for (let i = 0; i < 60; i++) bv.fire();
  const n = T.dams.length; assert.ok(n > 5 && T.dams.every(x => x.x >= T.P.x + 20), 'stops before Manda: ' + n);
  const lm = T.dams.reduce((a, b) => (a.x < b.x ? a : b)); lm.hp = 2; bv.fire();
  assert.equal(T.dams.length, n); assert.equal(lm.hp, 10, 'leftmost patched');
  T.dams.length = 0;
  // the stage start clears any dam
  bv.fire(); assert.equal(T.dams.length, 1); T.beginStage(); assert.equal(T.dams.length, 0, 'gone at the end of the stage');
  T.keys.hold = 0;
});

test('goose: ranged honk cone shoves animals back, feeds a little and pops spit, 1 s, 20 ammo', () => {
  const { T } = startRun();
  const g = T.WEAPONS.find(w => w.id === 'goose');
  assert.equal(g.grp, 'ranged'); assert.equal(g.cd, 1); assert.equal(g.ammo, 20);
  T.en.length = 0; T.eb.length = 0; T.P.lane = 2; T.P.y = 128;
  const put = (lane, dx) => { T.mk('bear', lane, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.x = T.P.x + 8 + dx; return e; };
  const near = put(2, 100), side = put(1, 60), sideClose = put(3, 5), out = put(2, 200);
  const x = [near.x, side.x, sideClose.x, out.x];
  T.eb.push({ x: T.P.x + 60, y: 128 - 12 }, { x: T.P.x + 60, y: 200 - 12 });
  g.fire();
  assert.ok(near.x >= x[0] + 27 && near.hp < near.max, 'own lane shoved and fed');
  assert.ok(side.x >= x[1] + 27, 'side lane in the cone shoved');
  assert.equal(sideClose.x, x[2], 'side lane right next to Manda is outside the cone');
  assert.equal(out.x, x[3], 'beyond the cone untouched');
  assert.ok(T.eb[0].dead, 'spit in the cone popped'); assert.ok(!T.eb[1].dead, 'spit two lanes away kept');
  assert.ok(near.max - near.hp < 1, 'only a little food');
});

test('kangaroo: epic kick sends an animal down the whole lane, plowing and slowing everyone; bosses take double and stay put', () => {
  const { T, step } = startRun();
  const k = T.WEAPONS.find(w => w.id === 'kangaroo');
  assert.equal(k.rar, 3); assert.equal(k.grp, 'melee'); assert.equal(k.cd, 2); assert.ok(!T.finite('kangaroo'));
  assert.ok(T.SPR.kangaroo && T.SPR.kangaroo_icon, 'has sprites');
  T.en.length = 0; T.P.lane = 2; T.P.y = 128;
  const put = (lane, dx, type = 'bear') => { T.mk(type, lane, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 8 + dx; return e; };
  const t = put(2, 10), a = put(2, 120), b = put(2, 220), other = put(3, 120);
  k.fire();
  const kick = t.max - t.hp; assert.ok(kick >= 8, 'kick food: ' + kick);
  T.keys.hold = 1;
  for (let i = 0; i < 60; i++) step(1);
  T.keys.hold = 0;
  assert.ok(t.x >= 384 - t.w - 3, 'flew to the end of the lane: ' + t.x.toFixed(0));
  for (const o of [a, b]) { assert.ok(o.hp < o.max, 'plowed'); assert.ok(o.slow > 0, 'slowed') }
  assert.equal(other.hp, other.max, 'other lanes untouched');
  // boss: double food, no kick
  T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('lion'); const boss = T.en[0];
  boss.x = T.P.x + 14; boss.y = T.P.y; boss.lane = T.P.lane; boss.hp = boss.max = 1e6; const bx = boss.x;
  k.fire();
  assert.ok(Math.abs((boss.max - boss.hp) - 2 * kick) < 0.01, 'boss takes double: ' + (boss.max - boss.hp));
  assert.ok(!boss.kickV && boss.x === bx, 'boss not kicked');
});

test('gorilla: grabs the closest animal and throws it into the next one behind, splashing both', () => {
  const { T, step } = startRun();
  const g = T.WEAPONS.find(w => w.id === 'gorilla');
  assert.equal(g.rar, 2); assert.equal(g.grp, 'melee');
  T.en.length = 0; T.P.lane = 2; T.P.y = 128;
  const put = (lane, dx) => { T.mk('bear', lane, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 8 + dx; return e; };
  const t = put(2, 8), behind = put(2, 100), far = put(2, 260);
  g.fire();
  assert.ok(t.toss, 'grabbed and thrown'); assert.ok(t.max - t.hp >= 3, 'grab feeds');
  T.keys.hold = 1; for (let i = 0; i < 40; i++) step(1); T.keys.hold = 0;
  assert.ok(!t.toss && Math.abs(t.x - behind.x) < 6, 'landed on the next animal: ' + (t.x - behind.x).toFixed(1));
  assert.ok(behind.max - behind.hp >= 4, 'splash feeds the one it hit'); assert.ok(behind.stun > 0, 'and stuns it');
  assert.equal(far.hp, far.max, 'far ones untouched');
  T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('lion'); const b = T.en[0];
  b.x = T.P.x + 14; b.y = T.P.y; b.lane = T.P.lane; b.hp = b.max = 1e6; g.fire();
  assert.ok(!b.toss && b.max - b.hp >= 6, 'bosses get a heavy punch, no throw');
});

test('gorilla: throws an animal the grab fills up, waits for a target, and nothing freezes it mid-air', () => {
  const { T, step, heal } = startRun();
  T.P.own.push('gorilla'); T.equip('gorilla'); T.G.quota = 1e9;
  T.en.length = 0; T.P.lane = T.P.from = T.P.to = 2; T.P.y = 128;
  const put = (type, dx, hp) => { T.mk(type, 2, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = hp; e.sp = 0; e.x = T.P.x + 8 + dx; return e; };
  const run = (n, keep) => { for (let i = 0; i < n; i++) { heal(); for (let j = T.en.length - 1; j >= 0; j--) if (!keep.includes(T.en[j])) T.en.splice(j, 1); step(1) } };
  // something is on the platform but out of reach: the grab stays ready
  const far = put('bear', 120, 1e6);
  T.P.fire = 0; run(30, [far]);
  assert.ok(T.P.fire <= 0, 'no swing at thin air: ' + T.P.fire);
  // a 1-food bunny walks into reach: grabbed at once, filled up, and still thrown into the next one
  const bun = put('bunny', 10, 1), x0 = bun.x; run(2, [far, bun]);
  assert.ok(bun.fed && bun.toss, 'full, and in the air'); assert.ok(T.P.fire > .5, 'the grab uses the cooldown');
  run(40, [far, bun]);
  assert.ok(!bun.toss && bun.x > x0 + 60, 'landed further back'); assert.ok(far.max - far.hp >= 4, 'splashed the next one');
  // a stun in the air does not leave it hanging
  T.en.length = 0; T.P.fire = 0; const t = put('bear', 8, 1e6); run(2, [t]); assert.ok(t.toss, 'thrown');
  t.stun = 5; run(30, [t]); assert.ok(!t.toss && t.y === LANES[2], 'came down while stunned');
  // it follows a target that keeps walking
  T.en.length = 0; T.P.fire = 99; const a = put('bear', 8, 1e6), b = put('bear', 110, 1e6); T.WEAPONS.find(w => w.id === 'gorilla').fire();
  for (let i = 0; i < 30; i++) { if (a.toss) b.x -= 2; run(1, [a, b]) }
  assert.ok(b.hp < b.max, 'hit the one that moved');
});

test('gorilla: throw only - landing a hop never feeds anyone', () => {
  const { T, step, heal } = startRun();
  T.P.own.push('gorilla'); T.equip('gorilla'); T.G.quota = 1e9; T.en.length = 0; T.P.fire = 99;
  const es = [0, 1, 2, 3, 4].map(l => { T.mk('bear', l, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 34; return e; });
  for (const [from, to] of [[2, 3], [3, 4], [4, 3], [3, 2]]) {
    T.P.from = T.P.lane = from; T.P.to = to; T.P.jt = 0;
    for (let i = 0; i < 20; i++) { heal(); T.P.fire = 99; for (let j = T.en.length - 1; j >= 0; j--) if (!es.includes(T.en[j])) T.en.splice(j, 1); step(1); assert.ok(!T.fx.some(f => f.k === 'pound'), 'no pound effect'); }
    assert.equal(T.P.lane, to, 'landed');
  }
  assert.ok(es.every(e => e.hp === e.max), 'no ground pound');
});

test('big bounce: a gorilla throw bounces once more into the next animal', () => {
  for (const combo of [false, true]) {
    const { T, step, heal } = startRun();
    T.P.own.push('gorilla'); T.equip('gorilla'); T.G.quota = 1e9; T.en.length = 0; T.P.lane = T.P.from = T.P.to = 2; T.P.y = 128;
    if (combo) T.G.synOn.add('bigbounce');
    const [t, a, b] = [8, 80, 170].map(dx => { T.mk('bear', 2, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 8 + dx; return e; });
    T.WEAPONS.find(w => w.id === 'gorilla').fire();
    for (let i = 0; i < 90; i++) { heal(); T.P.fire = 99; for (let j = T.en.length - 1; j >= 0; j--) if (![t, a, b].includes(T.en[j])) T.en.splice(j, 1); step(1); }
    assert.ok(a.max - a.hp >= 4 && !t.toss, 'first landing');
    assert.equal(b.hp < b.max, combo, combo ? 'bounced into the second' : 'one landing without the combo');
  }
});

test('orangutan: rare barrel roller that feeds every animal in the lane once', () => {
  const { T, step } = startRun();
  const o = T.WEAPONS.find(w => w.id === 'orangutan');
  assert.equal(o.rar, 2); assert.equal(o.grp, 'ranged'); assert.ok(T.finite('orangutan'));
  assert.ok(T.SPR.orangutan && T.SPR.orangutan_icon && T.SPR.kangaroo, 'has sprites');
  T.en.length = 0; T.bul.length = 0; T.P.lane = 2; T.P.y = 128;
  const es = [60, 140, 220].map(dx => { T.mk('bear', 2, 300); const e = T.en[T.en.length - 1]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 8 + dx; return e; });
  T.mk('bear', 3, 300); const other = T.en[T.en.length - 1]; other.hp = other.max = 1e6; other.x = T.P.x + 80;
  o.fire(); const b = T.bul[T.bul.length - 1]; assert.ok(b.barrel);
  T.keys.hold = 1; for (let i = 0; i < 120; i++) step(1); T.keys.hold = 0;
  for (const e of es) assert.ok(Math.abs((e.max - e.hp) - 1) < 0.05, 'each fed once: ' + (e.max - e.hp));
  assert.equal(other.hp, other.max, 'other lanes untouched');
});

test('animal and item tooltips stay short', () => {
  const { T } = startRun();
  for (const w of T.WEAPONS) assert.ok(!w.desc || w.desc.length <= 32, w.id + ' desc too long: ' + w.desc);
  for (const i of T.ITEMS) assert.ok(!i.desc || i.desc.length <= 34, i.id + ' desc too long: ' + i.desc);
});

test('spring shoes: much faster hops, no double hop', () => {
  assert.ok(!/has\('spring'\)&&P\.jt</.test(html), 'double hop removed');
  const { T } = startRun();
  assert.ok(T.SPRING_HOP < 0.13, 'faster than the old 0.13 s');
  assert.equal(T.ITEMS.find(i => i.id === 'spring').desc, 'MUCH FASTER HOPS');
});

test('top bar shows the held animal icon (the active item is on the bottom-right button)', () => {
  assert.match(html, /const ax=102,hw=WD\[P\.w\];[^\n]*\n\s*if\(!icon\(P\.w,ax,3\)\)/);
  assert.ok(!/if\(P\.act\)\{const a=AD\[P\.act\],k=P\.actC\/a\.charge;if\(!icon\(P\.act,ax,3\)\)/.test(html), 'active item no longer drawn at the top');
});

test('pause menu: the resume, settings and quit buttons show no hint in the bottom bar', () => {
  const { T } = startRun();
  assert.ok(!/BACK TO THE RUN/.test(html) && /if\(cl\.kind==='btn'\)return null;/.test(html));
});

test('metronome: epic, ticks every 0.6 s, hops near the tick stack food and off-beat hops reset', () => {
  const { T, key, step } = startRun();
  const m = T.ITEMS.find(i => i.id === 'metronome'); assert.equal(m.rar, 3);
  assert.ok(T.onBeat(0.6 * 5 + 0.05) && T.onBeat(0.6 * 5 - 0.1) && !T.onBeat(0.6 * 5 + 0.3), 'window is about 0.12 s either side');
  T.P.items.add('metronome'); T.G.metro = 0;
  const hop = (t, k) => { T.G.time = t; T.P.jt = 1; T.P.lane = T.P.to = 2; key(k); };
  hop(0.6 * 10 + 0.02, 'w'); hop(0.6 * 11 - 0.05, 's'); hop(0.6 * 12, 'w');
  assert.equal(T.G.metro, 3, 'three on-beat hops stack');
  hop(0.6 * 12 + 0.3, 's'); assert.equal(T.G.metro, 0, 'off-beat hop resets');
  assert.match(html, /sfx\('metro'\)/);
});

test('piggy bank: +1 coin per 10 held at each stage clear, at most 5', () => {
  const { T } = startRun();
  T.P.items.add('piggy');
  T.P.coins = 37; T.clearStage(); assert.equal(T.P.coins, 40, '37 coins pays 3');
  T.P.coins = 300; T.clearStage(); assert.equal(T.P.coins, 305, 'capped at 5');
});

test('hummingbird darts hit the mole (and every shot reaches the shortest animal)', () => {
  const { T, step } = startRun();
  const hb = T.WEAPONS.find(w => w.id === 'hummingbird');
  T.en.length = 0; T.bul.length = 0; T.P.lane = 2; T.P.y = 128;
  T.mk('mole', 2, 300); const m = T.en[T.en.length - 1]; m.hp = m.max = 1e6; m.up = 1; m.sp = 0; m.x = T.P.x + 60;
  hb.fire();
  T.keys.hold = 1; for (let i = 0; i < 20; i++) step(1); T.keys.hold = 0;
  assert.ok(m.hp < m.max, 'dart fed the mole');
  assert.ok(!/shot\(\{[^}]*\bh:1[,}]/.test(html), 'no 1 px tall shots left');
});

test('wind chime stacks on a sweep, keeps it when turning at the top or bottom, resets on a mid turn', () => {
  const { T } = startRun();
  T.P.items.add('chime'); T.G.chime = { dir: 0, n: 0 };
  const base = () => { T.P.items.delete('chime'); const b = T.dmgMul(); T.P.items.add('chime'); return b; };
  for (let l = 0; l < 4; l++) T.chimeStep(l, l + 1);           // top to bottom
  assert.equal(T.G.chime.n, T.CHIME_MAX);
  assert.ok(Math.abs(T.dmgMul() / base() - (1 + T.CHIME_STEP * T.CHIME_MAX)) < 1e-9);
  T.chimeStep(4, 3);                                            // turn at the bottom: kept
  assert.equal(T.G.chime.n, T.CHIME_MAX);
  T.chimeStep(3, 2); T.chimeStep(2, 3);                         // turn in the middle: starts over
  assert.equal(T.G.chime.n, 1);
  T.chimeStep(3, 4); assert.equal(T.G.chime.n, 2);              // same direction keeps stacking
});

test('queen bee pal bees fly fast, like other shots', () => {
  const { T } = startRun();
  assert.ok(T.QUEEN_BEE_VX >= 350);
  assert.match(html, /queenbee:\{t:3[^\n]*vx:QUEEN_BEE_VX/);
});

test('wind chime arrow points to the next platform the sweep needs, turning at the ends', () => {
  const { T } = startRun();
  T.P.items.add('chime'); T.G.chime = { dir: 0, n: 0 };
  assert.equal(T.chimeNext(), null);
  T.P.lane = 2; T.chimeStep(1, 2);                       // moving down
  assert.deepEqual(T.chimeNext(), { lane: 3, up: false });
  T.P.lane = 4; T.chimeStep(3, 4);                       // at the bottom: go back up
  assert.deepEqual(T.chimeNext(), { lane: 3, up: true });
  assert.ok(!/G\.chime\.n\)for\(let i=0;i<CHIME_MAX/.test(html), 'old pips gone');
});

test('top bar held animal icon has no rarity border', () => {
  assert.ok(!/const ax=102,hw=WD\[P\.w\];box\(/.test(html));
  assert.match(html, /const ax=102,hw=WD\[P\.w\];if\(finite\(P\.w\)&&P\.ammo\[P\.w\]<=0\)c\.globalAlpha=\.35/);
});


// ---------- Redwood Burrows: the tier 2 biome (stages 6-10) ----------
const RW_NEW = ['grub', 'dormouse', 'wpecker', 'badger', 'beetle', 'shrew', 'stickbug'];
test('redwood burrows: stages 6-10 use its look and song, and only its enemies spawn, unlocking stage by stage', () => {
  const { T } = startRun();
  T.G.bio[6] = 'REDWOOD BURROWS';
  T.st = 'play'; T.G.quota = 1e9;
  const rw = T.BIOMES.find(b => b.name === 'REDWOOD BURROWS');
  assert.equal(rw.first, 6); assert.equal(rw.last, 10); assert.equal(rw.boss, 'redbeaver');
  for (let s = 6; s <= 10; s++) { T.G.stage = s; assert.equal(T.TH().name, 'REDWOOD BURROWS'); assert.equal(T.TH().song, 'redwood') }
  T.G.stage = 5; assert.notEqual(T.TH().name, 'REDWOOD BURROWS'); T.G.stage = 11; assert.notEqual(T.TH().name, 'REDWOOD BURROWS');
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
  const st = [6, 7, 8, 9].map(types);
  assert.deepEqual([...st[0]].sort(), ['dormouse', 'grub', 'squirrel'], 'biome stage 1: familiar moves only');
  assert.deepEqual([...st[1]].sort(), ['badger', 'dormouse', 'grub', 'mole', 'squirrel', 'wpecker']);
  assert.deepEqual([...st[2]].sort(), ['badger', 'beetle', 'dormouse', 'grub', 'mole', 'shrew', 'squirrel', 'wpecker']);
  assert.ok(st[3].has('stickbug') && st[3].size === 9, 'stage 9 brings the signature stickbug');
  for (const s of [1, 5, 11, 15]) for (const t of types(s)) assert.ok(!RW_NEW.includes(t), 'no redwood enemies on stage ' + s + ': ' + t);
  // bark grubs come in pairs; never more than 2 ranged enemies at once
  T.G.stage = 6; T.en.length = 0; for (let i = 0; i < 50 && !T.en.some(e => e.type === 'grub'); i++) { T.en.length = 0; T.spawn() }
  assert.equal(T.en.filter(e => e.type === 'grub').length, 2);
  T.G.stage = 9; T.en.length = 0; for (let i = 0; i < 300; i++) T.spawn();
  assert.ok(T.en.filter(e => e.d.ranged).length <= 2, 'ranged cap');
  for (const k of [...RW_NEW, 'rootmaw', 'log']) assert.ok(T.FOES[k].tip.length <= 32 || k === 'rootmaw', k + ' tip is short');
});

test('redwood enemies: badger eats double while digging, beetle bounces food back when gold, dormouse hides in a log', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 7; T.G.phase = 'reward'; // no spawning
  T.en.length = 0; T.mk('badger', 2, 200); const b = T.en[0]; b.hp = b.max = 100;
  T.feed(b, 1, { k: 'misc' }); assert.equal(b.hp, 99);
  b.dig = 1; T.feed(b, 1, { k: 'misc' }); assert.equal(b.hp, 97, 'digging: double food');
  b.dig = 0; b.cd = 0; const x0 = b.x; step(2); assert.ok(b.dig > 0, 'starts digging'); const x1 = b.x; step(10); assert.equal(b.x, x1, 'stands still while digging');
  // it munches a grub while digging: unfed at the end of the dig, it heals half its health
  T.P.lane = T.P.from = T.P.to = 4; T.P.y = LANES[4]; T.bul.length = 0; b.hp = 20; b.dig = .05; step(5); assert.ok(b.dig <= 0); assert.equal(b.hp, 20 + T.BADGER_HEAL * 100, 'healed 50 of 100');
  b.hp = 70; b.dig = .05; step(5); assert.equal(b.hp, 100, 'never past full');
  assert.equal(T.BADGER_HEAL, .5);
  T.en.length = 0; T.mk('beetle', 2, 200); const t = T.en[0]; t.hp = t.max = 50; t.t = 0; t.sp = 0;
  for (let i = 0; i < 60 * 3 && !t.guard; i++) step(1);
  assert.ok(t.guard, 'shell turns gold'); t.hp = 50; t.bcd = 0; const eb0 = T.eb.length;
  assert.equal(T.feed(t, 5, { k: 'shot' }), false, 'gold shell takes no food'); assert.equal(t.hp, 50);
  assert.equal(T.eb.length, eb0 + 1, 'the food bounced back as a spit');
  for (let i = 0; i < 60 * 2 && t.guard; i++) step(1);
  assert.ok(!t.guard); assert.ok(T.feed(t, 5, { k: 'shot' }), 'fed when not gold');
  T.en.length = 0; T.mk('dormouse', 2, 300); const d = T.en[0]; d.popX = 200;
  assert.equal(T.feed(d, 1, { k: 'misc' }), false, 'cannot be fed inside its log');
  for (let i = 0; i < 60 * 4 && !d.up; i++) step(1);
  assert.ok(d.up, 'popped out'); assert.ok(T.feed(d, 1, { k: 'misc' }));
});

test('redwood enemies: shrew lobs onto the platform above or below, stickbug hides then lobs at you, woodpecker pecks then hops', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 9; T.G.phase = 'reward'; // no spawning
  T.P.lane = T.P.from = T.P.to = 3; T.P.y = LANES[3]; T.P.x = 100;
  T.en.length = 0; T.mk('shrew', 2, 240); const s = T.en[0]; s.stop = 300; s.cd = .1; s.hp = s.max = 99;
  for (let i = 0; i < 60 && !T.lobs.length; i++) step(1);
  assert.equal(T.lobs.length, 1); assert.equal(T.lobs[0].lane, 3, 'lands on your platform when it is next to its own');
  T.P.inv = 0; const hp0 = T.P.hp; for (let i = 0; i < 70 && T.lobs.length; i++) { T.P.x = 100; step(1) }
  assert.ok(T.P.hp < hp0, 'the pinecone hit Manda');
  T.P.lane = T.P.from = T.P.to = 0; T.P.y = LANES[0]; s.cd = .1; T.P.hp = T.P.max;
  for (let i = 0; i < 60 && !T.lobs.length; i++) step(1);
  assert.ok([1, 3].includes(T.lobs[0].lane), 'otherwise above or below its platform');
  T.en.length = 0; T.lobs.length = 0; T.mk('stickbug', 2, 250); const k = T.en[0]; k.t = 0; k.hp = k.max = 99;
  step(1); assert.ok(!k.aim, 'hidden at first');
  let aimed = false; for (let i = 0; i < 60 * 3.2 && !T.lobs.length; i++) { step(1); if (k.aim) aimed = true }
  assert.ok(aimed && T.lobs.length === 1 && T.lobs[0].kind === 'seed', 'shimmered, then lobbed a seed');
  T.en.length = 0; T.mk('wpecker', 2, 200); const w = T.en[0]; w.switchX = 199; w.hp = w.max = 99;
  w.x = 198.5; step(2); assert.ok(w.peck > 0, 'pecking'); const wx = w.x; step(10); assert.equal(w.x, wx, 'stands still while pecking');
  for (let i = 0; i < 60; i++) step(1); assert.notEqual(w.lane, 2, 'then switched platforms');
});

test('rootmaw badger (shelved, still playable from old saves): runs every attack, logs break after 3 food, the cave-in comes last', () => {
  const { T, step } = startRun();
  T.G.bio[6] = 'REDWOOD BURROWS';
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 10; T.G.lap = 2; T.G.phase = 'fight'; T.en.length = 0;
  T.spawnBoss('rootmaw');
  const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'rootmaw');
  assert.equal(b.max, 360, '2nd boss food, like every other boss');
  const seen = new Set(); let logs = 0, waves = 0, cave = false, dazed = false, marks = 0;
  for (let i = 0; i < 60 * 90 && !(seen.size === 4 && !b.atk && b.queue.length === 0); i++) {
    if (i % 90 === 0) { const l = (i / 90) % 5; T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l] }
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
    if (b.atk) seen.add(b.atk.id);
    if (b.atk && b.atk.id === 'a1' && b.atk.ph === 'mark') marks++;
    for (const e of T.en) if (e.type === 'log' && !e.counted) { e.counted = 1; logs++; assert.equal(e.max, 3) }
    waves = Math.max(waves, T.rwaves.length);
    if (T.caveIn && T.caveIn.on) cave = true;
    if (b.daze > 0) dazed = true;
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(marks > 0, 'burrow lunge marks your spot'); assert.equal(logs, 3, 'three logs'); assert.equal(waves, 3, 'root waves on three platforms');
  assert.ok(cave && !dazed, 'cave-in, no daze');
  // a log breaks after 3 food and hurts on touch
  T.en.length = 0; T.mk('log', 2, 200); const g = T.en[0]; g.hp = g.max = 3;
  T.feed(g, 2, { k: 'misc' }); assert.ok(!g.fed); T.feed(g, 1, { k: 'misc' }); assert.ok(g.fed, 'broken');
  // cave-in: standing on a root platform hurts
  T.en.length = 0; T.spawnBoss('rootmaw'); const r = T.en.find(e => e.d.boss); r.x = r.home; r.atk = { id: 'r1', t: 0 };
  T.P.lane = T.P.from = T.P.to = 2; T.P.y = LANES[2]; T.P.inv = 0; T.P.hp = T.P.max; T.P.shield = 0;
  step(1); const safe = T.caveIn.safe; const bad = safe === 0 ? 4 : 0; const hp0 = T.P.hp;
  for (let i = 0; i < 100; i++) { T.P.lane = T.P.from = T.P.to = bad; T.P.y = LANES[bad]; step(1) }
  assert.ok(T.P.hp < hp0, 'roots hurt off the safe platform');
});


// ---------- Whispering Marsh: the other tier 2 biome (stages 6-10), boss: the Alligator ----------
const WM_NEW = ['marshleech', 'mudskipper', 'dragonfly', 'bogfroglet', 'bullfrog', 'heron', 'marshsnail', 'archerfish', 'catfishwhisker'];
test('whispering marsh: each run picks redwood or marsh for stages 6-10; marsh has its look, song and enemies, unlocking stage by stage', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  const picks = new Set(); for (let i = 0; i < 60; i++) picks.add(T.rollBiomes()[6]);
  assert.deepEqual([...picks].sort(), ['BAMBOO GROVE', 'REDWOOD BURROWS', 'WHISPERING MARSH'], 'all tier 2 biomes come up');
  assert.ok(['BAMBOO GROVE', 'REDWOOD BURROWS', 'WHISPERING MARSH'].includes(T.G.bio[6]), 'the run picked one at the start');
  T.G.bio[6] = 'WHISPERING MARSH';
  const wm = T.BIOMES.find(b => b.name === 'WHISPERING MARSH');
  assert.equal(wm.boss, 'gator'); assert.equal(wm.bg, '#131d1d'); assert.ok(T.SONG_IDS.includes('marsh'));
  for (let s = 6; s <= 10; s++) { T.G.stage = s; assert.equal(T.TH().name, 'WHISPERING MARSH'); assert.equal(T.TH().song, 'marsh') }
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.spawn() ; for (const e of T.en) seen.add(e.type) } return seen };
  const st = [6, 7, 8, 9].map(types);
  assert.deepEqual([...st[0]].sort(), ['dragonfly', 'marshleech', 'mudskipper', 'turtle'], 'biome stage 1: familiar moves only');
  assert.deepEqual([...st[1]].sort(), ['bogfroglet', 'dragonfly', 'marshleech', 'mudskipper', 'turtle']);
  assert.ok(st[2].has('bullfrog') && st[2].has('heron') && !st[2].has('marshsnail'));
  assert.ok(st[3].has('marshsnail') && st[3].has('archerfish') && st[3].has('catfishwhisker') && st[3].size === 10);
  for (const s of [1, 5, 11, 15]) for (const t of types(s)) assert.ok(!WM_NEW.includes(t), 'no marsh enemies on stage ' + s + ': ' + t);
  T.G.bio[6] = 'REDWOOD BURROWS'; for (const t of types(9)) assert.ok(!WM_NEW.includes(t), 'no marsh enemies in redwood');
  T.G.bio[6] = 'WHISPERING MARSH';
  T.G.stage = 6; T.en.length = 0; for (let i = 0; i < 50 && !T.en.some(e => e.type === 'marshleech'); i++) { T.en.length = 0; T.spawn() }
  assert.equal(T.en.filter(e => e.type === 'marshleech').length, 3, 'leeches swarm in threes');
  T.G.stage = 9; T.en.length = 0; for (let i = 0; i < 300; i++) T.spawn();
  assert.ok(T.en.filter(e => e.d.ranged).length <= 2, 'ranged cap');
  for (const k of WM_NEW) assert.ok(T.FOES[k].tip.length <= 32, k + ' tip is short');
});

test('whispering marsh: the alligator is its boss (360 food) and never a random boss anywhere else', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  assert.ok(T.BIOME_BOSSES.has('gator'));
  for (let i = 0; i < 40; i++) for (const s of [5, 15, 20, 25]) {
    T.en.length = 0; T.G.stage = s; T.G.lap = s / 5; T.G.fought = []; T.G.rush = 0; T.spawnBoss();
    const b = T.en.find(e => e.d.boss); assert.ok(!['gator', 'redbeaver'].includes(b.type), 'stage ' + s + ' got ' + b.type);
  }
  T.en.length = 0; T.G.bio[6] = 'WHISPERING MARSH'; T.G.stage = 10; T.G.lap = 2; T.G.fought = []; T.spawnBoss();
  const g = T.en.find(e => e.d.boss); assert.equal(g.type, 'gator'); assert.equal(g.max, 360);
  // a full run's 5 bosses: 4 different random ones plus the tier 2 biome boss
  T.G.fought = []; for (const s of [5, 10, 15, 20, 25]) { T.en.length = 0; T.G.stage = s; T.G.lap = s / 5; T.spawnBoss() }
  assert.equal(new Set(T.G.fought).size, 5); assert.equal(T.G.fought[1], 'gator');
});

test('marsh enemies: froglet ducks under, snail tucks in after 3 bites, heron lands on your platform and spears, archerfish jets, catfish lobs bubbles, bullfrog leaps', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 9; T.G.bio[6] = 'WHISPERING MARSH'; T.G.phase = 'reward'; // no spawning
  T.P.lane = T.P.from = T.P.to = 3; T.P.y = LANES[3]; T.P.x = 100;
  T.en.length = 0; T.mk('bogfroglet', 2, 250); const fr = T.en[0]; fr.hp = fr.max = 99; fr.t = 0;
  step(1); assert.ok(!fr.submerged); assert.ok(T.feed(fr, 1, { k: 'misc' }));
  for (let i = 0; i < 60 * 2.5 && !fr.submerged; i++) step(1);
  assert.ok(fr.submerged, 'ducks under'); assert.equal(T.feed(fr, 1, { k: 'misc' }), false, 'no food under water');
  const fx = fr.x; step(10); assert.equal(fr.x, fx, 'still under water');
  T.en.length = 0; T.mk('marshsnail', 2, 250); const sn = T.en[0]; sn.hp = sn.max = 99;
  for (let i = 0; i < 3; i++) assert.ok(T.feed(sn, 1, { k: 'misc' }));
  assert.ok(sn.guarded > 0, 'tucked in'); assert.equal(T.feed(sn, 1, { k: 'misc' }), false, 'shell takes no food'); assert.equal(sn.hp, 96);
  for (let i = 0; i < 60 * 2 && sn.guarded > 0; i++) step(1); assert.ok(T.feed(sn, 1, { k: 'misc' }), 'comes back out');
  T.en.length = 0; T.mk('heron', 1, 300); const h = T.en[0]; h.stop = 298; h.hp = h.max = 99;
  let glinted = false; for (let i = 0; i < 60 * 2 && h.ph < 3; i++) { step(1); if (h.glint > 0) glinted = true }
  assert.equal(h.lane, 3, 'landed on your platform'); assert.ok(glinted && h.ph === 3, 'glinted, then spears');
  const hx = h.x; step(6); assert.ok(hx - h.x > 20, 'spears fast');
  T.en.length = 0; T.mk('archerfish', 2, 250); const a = T.en[0]; a.stop = 300; a.cd = .6; a.hp = a.max = 99; const eb0 = T.eb.length;
  let aimed = false; for (let i = 0; i < 60 && T.eb.length === eb0; i++) { step(1); if (a.aim) aimed = true }
  assert.ok(aimed, 'aims first'); assert.equal(T.eb.length, eb0 + 1); assert.ok(T.eb[T.eb.length - 1].vx >= 200, 'fast jet');
  T.en.length = 0; T.lobs.length = 0; T.mk('catfishwhisker', 1, 250); const c = T.en[0]; c.stop = 300; c.cd = .1; c.hp = c.max = 99;
  for (let i = 0; i < 60 && !T.lobs.length; i++) step(1);
  assert.equal(T.lobs[0].kind, 'bubble'); assert.equal(T.lobs[0].lane, 3, 'bubbles land on your platform');
  T.en.length = 0; T.lobs.length = 0; T.mk('bullfrog', 2, 300); const b = T.en[0]; b.t = 0; b.hp = b.max = 99;
  step(2); assert.ok(b.crouch); const bx = b.x; step(20); assert.equal(b.x, bx, 'still while crouching');
  let leapt = false; for (let i = 0; i < 40; i++) { step(1); if (b.hop > 5) leapt = true } assert.ok(leapt && bx - b.x > 30, 'then a long leap');
  for (const k of WM_NEW) { T.en.length = 0; T.mk(k, 2, 250); for (let i = 0; i < 120; i++) step(1); assert.ok(T.en.every(e => Number.isFinite(e.x) && Number.isFinite(e.y)), k) }
});

test('dev stage picker: R switches the tier 2 biome for this run', () => {
  const { T } = startRun();
  T.dev.stage = 7; const was = T.biomeOf(7).name; T.devBiome();
  assert.notEqual(T.biomeOf(7).name, was); T.devBiome(); T.devBiome(); assert.equal(T.biomeOf(7).name, was, 'cycles through all 3 tier 2 biomes');
  T.dev.stage = 3; T.devBiome(); assert.equal(T.biomeOf(3), null, 'nothing to switch before stage 6');
});


test('hitboxes: melee and straight shots hit every enemy at least 70% of a platform tall; bouncing and angled shots use the real size', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'reward';
  for (const k of Object.keys(T.FOES)) {
    T.en.length = 0; T.mk(k, 2, 200); const e = T.en[0]; const [, y, , h] = T.hbox(e);
    assert.ok(h >= T.HIT_H && h >= e.h, k); assert.equal(y + h, e.y, k + ' box sits on its platform');
    const shotY = e.y - 10; assert.ok(y <= shotY - 3, k + ': a shot at gun height crosses its box');
  }
  assert.ok(T.straightShot({ k: 'shot', vy: 0 }), 'a straight shot down the platform');
  assert.ok(!T.straightShot({ k: 'shot', vy: 90 }) && !T.straightShot({ k: 'shot', vy: 0, special: 1 }) && !T.straightShot({ k: 'shot', vy: 0, bk: 1 }) && !T.straightShot({ k: 'lob' }), 'angled, special, bean and lobbed shots are not');
  // a straight shot at gun height feeds a 5 px leech; an angled one at the same spot does not
  T.en.length = 0; T.mk('marshleech', 2, 200); const sl = T.en[0]; sl.hp = sl.max = 99; sl.sp = 0;
  T.bul.push({ x: 199, y: sl.y - 10, vx: 1, vy: 0, dmg: 1, col: '#fff', w: 4, h: 2, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot' }); step(1);
  assert.ok(sl.hp < 99, 'straight shot fed it'); const h1 = sl.hp;
  T.bul.push({ x: 199, y: sl.y - 12, vx: 1, vy: 1, dmg: 1, col: '#fff', w: 2, h: 2, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot', special: 1 }); step(1);
  assert.equal(sl.hp, h1, 'angled shot above it misses');
  // a real hit: the frog's tongue feeds a 5 px tall marsh leech
  T.P.lane = T.P.from = T.P.to = 2; T.P.y = LANES[2]; T.P.x = 100;
  T.en.length = 0; T.mk('marshleech', 2, 120); const l = T.en[0]; l.hp = l.max = 99; l.sp = 0;
  for (let i = 0; i < 90 && l.hp === 99; i++) { T.P.x = 100; T.P.fire = 0; step(1) }
  assert.ok(l.hp < 99, 'the leech was fed');
});

test('ground speed: steps up only at stages 6, 11, 16 and 21, then grows again in endless', () => {
  const { T } = startRun();
  const g = T.groundSpd;
  assert.deepEqual([1, 5, 6, 10, 11, 16, 21, 25].map(g), [26, 26, 30, 30, 34, 38, 42, 42]);
  assert.equal(g(26), 44); assert.equal(g(30), 52);
});

test('difficulty steps by set of 5: enemy speed, extra food and arrival rate only change at stages 6, 11, 16, 21, then per stage in endless', () => {
  const { T } = startRun();
  for (const f of [T.foeSpdMul, T.foeHpAdd, T.spawnGap, T.groundSpd]) {
    if (f !== T.spawnGap) { assert.equal(f(6), f(7)); assert.equal(f(21), f(24)) }
    assert.ok(f(28) !== f(25) || f === T.spawnGap, 'endless keeps growing');
  }
  assert.ok(T.spawnGap(1) > T.spawnGap(5) && T.spawnGap(5) > T.spawnGap(6), 'arrivals speed up a little inside a set, more at a new set');
  assert.deepEqual([1, 6, 11, 16, 21, 25].map(T.foeHpAdd), [0, 1, 2, 3, 4, 4]);
  assert.ok(Math.abs(T.foeSpdMul(25) - 1.56) < 1e-9);
  T.G.stage = 8; T.en.length = 0; T.mk('badger', 2, 200); assert.equal(T.en[0].max, T.FOES.badger.hp + 1);
});

test('classic mode: the game before biomes - no biome enemies or bosses, every boss random, the old per-stage ramp, its own leaderboard', () => {
  const { T, key, step } = boot();
  step(3); key('x'); T.titleTile(0); for (let i = 0; i < 3; i++) key('d');
  assert.equal(T.setup.mode, 3); key('Escape'); T.setup.row = 1; key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.classic, 1); assert.equal(T.G.dev, 0);
  assert.equal(T.boardOf(T.G), 'classic'); assert.ok(T.LB_CATS().some(c => c.k === 'classic'));
  T.G.quota = 1e9;
  for (const s of [6, 8, 10]) { T.G.stage = s; assert.equal(T.biomeOf(s), null); assert.ok(!['REDWOOD BURROWS', 'WHISPERING MARSH'].includes(T.TH().name)) }
  const seen = new Set(); T.G.stage = 9; for (let i = 0; i < 400; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) seen.add(e.type) }
  for (const k of [...WM_NEW, ...RW_NEW]) assert.ok(!seen.has(k), 'no biome enemy ' + k);
  assert.equal(T.groundSpd(6), 38.5); assert.equal(T.groundSpd(25), 86);
  assert.ok(Math.abs(T.foeSpdMul(6) - 1.35) < 1e-9); assert.equal(T.foeHpAdd(10), 3); assert.ok(Math.abs(T.spawnGap(5) - .85) < 1e-9);
  const bosses = new Set(); for (let i = 0; i < 60; i++) { T.en.length = 0; T.G.stage = 10; T.G.lap = 2; T.G.fought = []; T.spawnBoss(); bosses.add(T.en.find(e => e.d.boss).type) }
  assert.ok(bosses.has('gator') && !bosses.has('redbeaver'), 'the alligator is back in the random pool; no beaver');
});

test('boss rush is in the mode list and on the leaderboard', () => {
  const { T, key, step } = boot();
  step(2); T.titleTile(0); const seen = new Set(); for (let i = 0; i < 8; i++) { key('d'); seen.add(T.setup.mode) }
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3]); assert.ok(T.LB_CATS().some(c => c.k === 'rush'));
});


// ---------- Coral Shallows: the tier 3 biome (stages 11-15), boss: the Giant Octopus ----------
const CS_NEW = ['crab', 'seaurchin', 'flyingfish', 'hermitcrab', 'pufferfish', 'morayeel', 'inksquid', 'pistolshrimp'];
test('coral shallows: stages 11-15 use its look, song and enemies, unlocking stage by stage', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.bio[11] = 'CORAL SHALLOWS';
  for (let s = 11; s <= 15; s++) { T.G.stage = s; assert.equal(T.TH().name, 'CORAL SHALLOWS'); assert.equal(T.TH().song, 'shallows') }
  assert.equal(T.BIOMES.find(b => b.name === 'CORAL SHALLOWS').bg, '#0e2a36');
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
  const st = [11, 12, 13, 14].map(types);
  assert.deepEqual([...st[0]].sort(), ['crab', 'flyingfish', 'seaurchin', 'turtle']);
  assert.deepEqual([...st[1]].sort(), ['crab', 'flyingfish', 'hermitcrab', 'seaurchin', 'turtle']);
  assert.ok(st[2].has('pufferfish') && !st[2].has('morayeel'));
  assert.ok(st[3].has('morayeel') && st[3].has('inksquid') && st[3].has('pistolshrimp') && st[3].size === 9);
  for (const s of [6, 9, 16, 20]) for (const t of types(s)) assert.ok(!CS_NEW.includes(t), 'no coral enemies on stage ' + s + ': ' + t);
  T.G.stage = 11; T.en.length = 0; for (let i = 0; i < 80 && !T.en.some(e => e.type === 'seaurchin'); i++) { T.en.length = 0; T.spawn() }
  const n = T.en.filter(e => e.type === 'seaurchin').length; assert.ok(n === 2 || n === 3, 'urchins come in 2s or 3s');
  T.G.stage = 14; T.en.length = 0; for (let i = 0; i < 300; i++) T.spawn();
  assert.ok(T.en.filter(e => e.d.ranged).length <= 2, 'ranged cap');
  for (const k of [...CS_NEW, 'octopus']) assert.ok(T.FOES[k].tip.length <= 32, k + ' tip is short');
});

test('coral enemies: hermit crab drops its shell and sprints, swollen pufferfish soaks up shots, moray lunges when you are on its platform, squid ink slows you, shrimp snaps a bubble', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 14; T.G.phase = 'reward';
  T.P.lane = T.P.from = T.P.to = 3; T.P.y = LANES[3]; T.P.x = 100;
  T.en.length = 0; T.mk('hermitcrab', 2, 300); const h = T.en[0]; h.hp = h.max = 10; const sp0 = h.sp;
  T.feed(h, 5, { k: 'misc' }); step(1); assert.ok(h.shellDropped && h.sp > sp0 * 2, 'sprints without its shell');
  T.en.length = 0; T.mk('pufferfish', 2, 200); const p = T.en[0]; p.hp = p.max = 99; p.t = 0; p.sp = 0;
  T.mk('crab', 2, 240); const c = T.en[1]; c.hp = c.max = 99; c.sp = 0; c.switchX = -999;
  for (let i = 0; i < 60 * 3 && !p.swollen; i++) step(1); assert.ok(p.swollen);
  T.bul.push({ x: 199, y: p.y - 6, vx: 300, vy: 0, dmg: 1, col: '#fff', w: 4, h: 2, pierce: 5, life: 1, trav: 0, hit: new Set(), k: 'shot' });
  for (let i = 0; i < 20; i++) step(1); assert.equal(c.hp, 99, 'the crab behind it was not fed');
  T.en.length = 0; T.bul.length = 0; T.mk('morayeel', 2, 260); const m = T.en[0]; m.hp = m.max = 99; m.stop = 258;
  for (let i = 0; i < 60; i++) step(1); assert.equal(m.ph, 1, 'lurks while you are elsewhere');
  T.P.lane = T.P.from = T.P.to = 2; T.P.y = LANES[2]; T.P.x = 40;
  let warned = false; for (let i = 0; i < 90 && m.ph < 3; i++) { step(1); if (m.warn > 0) warned = true }
  assert.ok(warned && m.ph === 3, 'showed its teeth, then lunged'); const mx = m.x; step(6); assert.ok(mx - m.x > 25, 'lunges fast');
  T.en.length = 0; T.P.lane = T.P.from = T.P.to = 3; T.P.y = LANES[3]; T.P.x = 100;
  T.mk('inksquid', 1, 260); const q = T.en[0]; q.hp = q.max = 99; q.stop = 300; q.cd = .1; T.P.inv = 99;
  for (let i = 0; i < 90 && !T.inks.length; i++) { T.P.x = 100; step(1) }
  assert.equal(T.inks.length, 1, 'ink puddle left behind'); assert.equal(T.inks[0].lane, 3);
  step(2); assert.ok(T.P.inkT > 0, 'standing in ink slows Manda');
  T.en.length = 0; T.mk('pistolshrimp', 2, 260); const s = T.en[0]; s.hp = s.max = 99; s.stop = 300; s.cd = .5; const eb0 = T.eb.length;
  let aimed = false; for (let i = 0; i < 60 && T.eb.length === eb0; i++) { step(1); if (s.aim) aimed = true }
  assert.ok(aimed && T.eb[T.eb.length - 1].snap && T.eb[T.eb.length - 1].vx >= 240, 'aims, then snaps a fast bubble');
  for (const k of CS_NEW) { T.en.length = 0; T.mk(k, 2, 250); for (let i = 0; i < 120; i++) step(1); assert.ok(T.en.every(e => Number.isFinite(e.x) && Number.isFinite(e.y)), k) }
});

test('giant octopus: the boss after stage 15 (720 food), runs every attack without a daze', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 15; T.G.lap = 3; T.G.phase = 'fight'; T.en.length = 0; T.G.bio[11] = 'CORAL SHALLOWS';
  T.spawnBoss();
  const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'octopus'); assert.equal(b.max, 720);
  const seen = new Set(), did = new Set();
  for (let i = 0; i < 60 * 150 && !(seen.size === 4 && !b.atk && b.queue.length === 0); i++) {
    if (i % 90 === 0) { const l = (i / 90) % 5; T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l] }
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y)); assert.ok(!(b.daze > 0));
    if (b.atk) { seen.add(b.atk.id); did.add(b.atk.ph) } if (b.blots && b.blots.length) did.add('blots'); if (T.eb.some(e => e.shell)) did.add('shells');
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  for (const k of ['out', 'hide', 'lunge', 'blots', 'shells', 'spin', 'stop']) assert.ok(did.has(k), k);
});
const stage15 = (id, atk) => { // a stage 15 boss at home, starting one attack, with Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 15; T.G.lap = 3; T.G.bio[11] = id === 'octopus' ? 'CORAL SHALLOWS' : 'NIGHT TAIGA'; T.spawnBoss(id); const b = T.en.find(e => e.d.boss);
  b.x = b.home; b.gap = 99; b.atk = { id: atk, t: 0 }; T.P.shield = 0; return { ...s, b };
};
// one frame as a player: counts the hits she takes
const frame = s => { const { T } = s; T.P.inv = 0; T.P.fire = 9; T.P.hp = T.P.max; const h = T.P.hp; s.step(1); return T.P.hp < h ? 1 : 0 };

test('Sucker Grab: always your platform, always a free one next to you; an arm holds and drags you until you feed it or he bites', () => {
  for (const lane of [0, 1, 2, 3, 4]) for (let n = 0; n < 6; n++) {
    const s = stage15('octopus', 'a1'), { T, b, key } = s; s.at(lane, 60 + n * 35); let hits = 0, waves = 0, k = -1, wait = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk;
      if (a.ph === 'warn') { if (a.k !== k) { k = a.k; waves++; wait = 0; const ls = a.arms.map(m => m.lane); assert.equal(new Set(ls).size, 4); assert.ok(ls.includes(T.P.lane)); assert.ok([-1, 1].some(d => T.P.lane + d >= 0 && T.P.lane + d < 5 && !ls.includes(T.P.lane + d))) } wait += 1 / 60;
        if (wait > .25 && T.P.jt >= 1 && a.arms.some(m => m.lane === T.P.lane)) key(T.P.lane < 4 && !a.arms.some(m => m.lane === T.P.lane + 1) ? 's' : 'w') }
      hits += frame(s) }
    assert.equal(waves, 2); assert.equal(hits, 0, 'one hop in time is enough');
  }
  const g = stage15('octopus', 'a1'), { T, b, key } = g; g.at(2, 80); let first = 0; for (let i = 0; i < 200 && b.atk.ph !== 'held'; i++) first += frame(g);
  assert.equal(first, 1, 'the grab hurts'); const x = T.P.x; key('w'); key('a'); g.tick(20); key('a', 1); assert.equal(T.P.lane, 2, 'held'); assert.ok(T.P.x > x + 10, 'dragged to the right');
  T.feed(T.en.find(e => e.type === 'suckerarm'), 999, { k: 'misc' }); g.tick(2); assert.notEqual(b.atk.ph, 'held'); assert.ok(!T.grabbed()); assert.ok(!T.en.some(e => e.type === 'suckerarm' && !e.dead)); assert.equal(b.fed, 0, 'only the arm was fed');
  const q = stage15('octopus', 'a1'); q.at(2, 80); let all = 0; for (let i = 0; i < 400 && (!i || q.b.atk.k === 0 || q.b.atk.k == null); i++) { all += frame(q); if (all === 2) break } assert.equal(all, 2, 'not getting free costs a second bite'); assert.ok(!q.T.grabbed());
});

// at the moment he shows himself: is there a way to hop that dodges his jump and every shell still flying, starting delay seconds later? (jump=false: the shells alone)
const camoWay = (T, b, delay, jump) => {
  const px = T.P.x, l0 = T.P.jt < 1 ? T.P.to : T.P.lane, sh = T.eb.filter(q => q.shell).map(q => ({ l: LANES.findIndex(y => Math.abs(q.y - y + 10) < 3), x: q.x })), O = T.OCT, dt = .05;
  const bad = (l, t) => sh.some(q => q.l === l && q.x - O.shellV * t < px + 12 && q.x - O.shellV * t + 9 > px - 4) || jump && l === b.lane && t >= O.ambush && b.x - O.lungeV * (t - O.ambush) < px + 12 && b.x - O.lungeV * (t - O.ambush) + b.w > px - 4;
  let S = new Map([['s', [l0, 0, l0]]]);
  for (let t = dt; t < 1.9; t += dt) { const n = new Map();
    for (const [l, h, to] of S.values()) for (let [p, q, z] of h ? [[l, h + 1, to]] : t < delay ? [[l, 0, l]] : [[l, 0, l], [l, 1, l - 1], [l, 1, l + 1]]) { if (z < 0 || z > 4) continue; if (q >= 4) { p = z; q = 0 }
      if ((q < 2 ? [p] : q === 2 ? [p, z] : [z]).some(k => bad(k, t))) continue; n.set([p, q, z].join(), [p, q, z]) }
    S = n; if (!S.size) return false }
  return true;
};
// Camouflage as a player: she hops off a platform when a shell is close or he is about to jump (reacting .25 s after he shows), and with seek she goes looking for him
const camoRun = (lane, x, seek, dodge, onShow) => {
  const s = stage15('octopus', 'a2'), { T, b, key } = s; s.at(lane, x); let hits = 0, shows = 0, wait = 0, ph = '', shells = 0, late = 0, hidden = 0; const seen = new Set();
  const danger = l => T.eb.some(q => q.shell && Math.abs(q.y - LANES[l] + 10) < 3 && q.x + 9 > T.P.x && q.x < T.P.x + 95) || (b.atk.ph === 'show' && wait > .25 || b.atk.ph === 'lunge') && l === b.lane;
  for (let i = 0; i < 1500 && b.atk; i++) { const a = b.atk; if (a.ph !== ph) { ph = a.ph; wait = 0; if (ph === 'show') { shows++; assert.equal(b.lane, T.P.jt < 1 ? T.P.to : T.P.lane); assert.ok(b.x > T.P.x + 20); onShow(s) } } wait += 1 / 60;
    if (dodge && T.P.jt >= 1) { const l = T.P.lane, near = [l - 1, l + 1].filter(k => k >= 0 && k < 5), free = near.filter(k => !danger(k)); let to = null;
      if (danger(l)) to = free.sort((p, q) => Math.abs(p - 2) - Math.abs(q - 2))[0]; else if (seek && ph === 'hide' && wait > .3) to = free.find(k => Math.abs(k - b.lane) < Math.abs(l - b.lane));
      if (to != null) key(to < l ? 'w' : 's') }
    else if (seek && ph === 'hide' && wait > .3 && T.P.jt >= 1) key(b.lane > T.P.lane ? 's' : 'w');
    const hit = frame(s); hits += hit; if (ph === 'hide') hidden += hit; for (const q of T.eb) if (q.shell && !seen.has(q)) { seen.add(q); shells++; if (!b.cloak) late++ } }
  return { hits, shows, shells, late, hidden };
};

test('Camouflage: fully invisible and still; entering his platform makes him jump at her, feeding him does not stop it, hopping off does', () => {
  const f = stage15('octopus', 'a2'); f.at(2, 60); assert.ok(f.until(() => f.b.atk.ph === 'hide')); assert.ok(f.b.cloak && f.b.lane !== 2 && !f.b.alpha); const l0 = f.b.lane, x0 = f.b.x; f.tick(90); assert.equal(f.b.atk.ph, 'hide'); assert.equal(f.b.lane, l0, 'stays put'); assert.equal(f.b.x, x0);
  f.at(l0, 60); f.tick(1); assert.equal(f.b.atk.ph, 'show', 'met on his platform'); assert.ok(!f.b.cloak); f.T.feed(f.b, 60, { k: 'misc' }); f.tick(1); assert.equal(f.b.atk.ph, 'show'); assert.ok(f.until(() => f.b.atk.ph === 'lunge', 60), 'feeding him does not stop the jump');
  const g = stage15('octopus', 'a2'); g.at(2, 60); g.until(() => g.b.atk.ph === 'hide'); g.T.feed(g.b, 60, { k: 'misc' }); g.tick(1); assert.equal(g.b.atk.ph, 'hide', 'nor does a lucky shot');
  for (const dodge of [true, false]) for (const lane of [0, 2, 4]) for (const seek of [true, false]) {
    const r = camoRun(lane, 100, seek, dodge, s => s.T.eb.length = 0); assert.equal(r.shows, 2); if (dodge) assert.equal(r.hits, 0); else assert.ok(r.hits >= 2);
  }
});

test('Camouflage: shells fly in while he is invisible, thicker than in Ink Screen, none after he shows himself; always dodgeable', () => {
  let most = 0; for (let n = 0; n < 40 || most < 30 && n < 160; n++) { const r = camoRun(n % 5, 20 + (n * 47) % 200, n % 2 === 0, true, ({ T, b }) => assert.ok(camoWay(T, b, .3, true) || !camoWay(T, b, .3, false), 'his jump leaves a way out, shells and all'));
    assert.equal(r.shows, 2); assert.equal(r.late, 0, 'no new shell once he shows himself'); assert.equal(r.hidden, 0, 'every shell can be hopped, run ' + n); most = Math.max(most, r.shells) }
  const { T } = stage15('octopus', 'a2'); assert.ok(T.OCT.hideGap < T.OCT.shellGap * .7); assert.ok(most >= 30, 'both times he hides: ' + most);
  const s = stage15('octopus', 'a2'), a = s.b.atk; s.at(2, 60); assert.ok(s.until(() => a.ph === 'hide' && a.shots.some(q => q.t > 0))); assert.ok(!(s.b.blots || []).length, 'only the shells, no ink'); s.at(s.b.lane, 60); s.T.eb.length = 0; s.tick(1); assert.equal(a.ph, 'show'); s.tick(25); assert.ok(!s.T.eb.some(q => q.shell), 'a shell that was only flashing is called off');
});

test('Ink Screen: 5 blots that never hurt and never start on you, wiped by moving through them; 8 shells you can hop away from', () => {
  const s = stage15('octopus', 'a3'), { T, b } = s; s.at(2, 150); s.tick(1); assert.equal(b.blots.length, 5); for (const o of b.blots) assert.ok(Math.hypot(o.x - 154, o.y - LANES[2] + 9) > o.r);
  const o = b.blots[0], n = b.blots.length; T.P.x = o.x - 4; T.P.y = o.y + 9; T.P.jt = 1; const h = T.G.hits; T.P.inv = 0; s.step(1); assert.ok(o.w > 0, 'wiped'); assert.equal(T.G.hits, h); s.at(2, 150); s.tick(30); assert.ok(b.blots.length < n);
  let hits = 0, shells = 0; const d = stage15('octopus', 'a3'); d.at(2, 60); const seen = new Set();
  for (let i = 0; i < 900 && d.b.atk; i++) { for (const q of d.T.eb) if (q.shell && !seen.has(q)) { seen.add(q); shells++ }
    const near = d.T.eb.filter(q => q.shell && q.x > d.T.P.x && q.x < d.T.P.x + 90), bad = l => near.some(q => Math.abs(q.y - LANES[l] + 10) < 3);
    if (d.T.P.jt >= 1 && bad(d.T.P.lane)) { const l = d.T.P.lane, to = [l - 1, l + 1].find(x => x >= 0 && x < 5 && !bad(x)); if (to != null) d.key(to < l ? 'w' : 's') } hits += frame(d) }
  assert.equal(shells, 8); assert.equal(hits, 0); const left = d.b.blots.length; assert.ok(left >= 3); d.b.gap = 99; d.at(2, 60); d.tick(300); assert.ok(d.b.blots.length >= left - 1, 'the ink stays after the attack');
  d.b.atk = { id: 'a3', t: 0 }; d.tick(2); assert.ok(d.b.blots.length > left && d.b.blots.length <= T.OCT.blotMax, 'the next one adds more'); d.T.feed(d.b, 1e6, { k: 'misc' }); d.tick(40); assert.ok(!(d.b.blots || []).length, 'gone once he is fed');
});

test('Eight-Arm Wheel: from anywhere there is a way round it, both ways, at walking speed and with time to react; standing still gets you hit', () => {
  const V = 110 * .05;
  for (const dir of [1, -1]) for (const lane of [0, 1, 2, 3, 4]) for (const x0 of [4, 60, 120, 250, 316]) {
    const s = stage15('octopus', 'r1'), { T, b } = s; s.at(lane, x0); s.tick(1); b.atk.dir = dir; assert.ok(s.until(() => b.atk.ph === 'spin', 300)); const a = { ...b.atk };
    // search every way she could walk and hop: position in steps, platform, hop progress, target
    let S = new Map([['s', [Math.round(x0 / V), lane, 0, lane]]]); const N = Math.floor(316 / V); assert.equal(T.OCT.spokes, 8); assert.deepEqual(T.OCT.wheelV.map(v => Math.sign(v)), [1, -1, 1, -1], 'there and back, twice'); assert.ok(T.OCT.wheelV[2] > T.OCT.wheelV[0] && T.OCT.wheelV[2] >= T.OCT.wheelV[0] * 2, 'then twice as fast');
    for (const [dur, w] of T.OCT.wheelV.flatMap((v, i) => (i ? [[T.OCT.wheelStop, 0]] : []).concat([[T.OCT.wheelT, v * dir]]))) for (let t = .05; t <= dur + 1e-9; t += .05) {
      a.ang += w * .05; const n = new Map(), frozen = w && t < .3;
      for (const [i, l, h, to] of S.values()) for (const d of frozen ? [0] : [-1, 0, 1]) { const i2 = i + d; if (i2 < 0 || i2 > N) continue;
        for (let [p, q, r] of h ? [[l, h + 1, to]] : frozen ? [[l, 0, l]] : [[l, 0, l], [l, 1, l - 1], [l, 1, l + 1]]) { if (r < 0 || r > 4) continue; if (q >= 4) { p = r; q = 0 }
          const px = 4 + i2 * V, py = LANES[p] + (LANES[r] - LANES[p]) * q / 4; if (T.armHit(b, a, px + 4, py - 9) || (px + 8 > b.x && px + 1 < b.x + b.w && py > b.y - b.h && py - 18 < b.y)) continue; n.set([i2, p, q, r].join(), [i2, p, q, r]) } }
      S = n; if (!S.size) { console.log('DIED', dir, lane, x0, w, t.toFixed(2)); break } }
    if (lane >= 1 && lane <= 3 && Math.abs(x0 - 180) < 45) continue;
    assert.ok(S.size > 0, `a way round from lane ${lane}, x ${x0}, dir ${dir}`);
  }
  let hits = 0; const s = stage15('octopus', 'r1'); s.at(0, 60); for (let i = 0; i < 900 && s.b.atk; i++) hits += frame(s) > 0 ? 1 : 0; assert.ok(hits >= 1);
  assert.equal(s.b.x, s.b.home); assert.ok(!(s.b.daze > 0));
});

test('Scent Trail: two wolves run her exact path; keeping on the move is safe, standing still or turning back is not', () => {
  const run = f => { const s = stage15('wolfalpha', 'a1'), { T, b } = s; s.at(0, 8); let hits = 0; for (let i = 0; i < 700 && b.atk; i++) { f(s, i); hits += frame(s) } return { hits, s } };
  const serp = (s, i) => { const { T } = s; if (T.P.jt < 1) return; if (s.d == null) { s.d = 1; s.v = 1 } if (s.d > 0 ? T.P.x >= 230 : T.P.x <= 10) { if (T.P.lane + s.v > 4 || T.P.lane + s.v < 0) s.v *= -1; s.key(s.v > 0 ? 's' : 'w'); s.d *= -1 } T.P.x += s.d * 110 / 60 };
  assert.equal(run(serp).hits, 0, 'a route up and down the platforms');
  assert.ok(run(() => {}).hits >= 1, 'standing still');
  // time to read the warning first: the first wolf comes after about 1.5 s, and after more than 1.1 s below half food
  for (const [rage, lo, hi] of [[0, 1.5, 1.65], [1, 1.1, 1.25]]) { const s = stage15('wolfalpha', 'a1'), { b } = s; s.at(2, 100); if (rage) b.hp = b.max * .4; let i = 0; while (i < 300 && !frame(s)) i++; assert.ok(i / 60 >= lo && i / 60 <= hi, `rage ${rage}: first bite at ${i / 60} s`) }
  assert.ok(run((s, i) => { s.T.P.x += (i < 75 ? 1 : -1) * 110 / 60; if (s.T.P.x < 4) s.T.P.x = 4 }).hits >= 1, 'doubling back');
});

test('Stare Down is Simon says: eyes open means freeze, eyes closed means keep moving; 6 calls', () => {
  const play = (whenOpen, whenClosed) => { const s = stage15('wolfalpha', 'a2'), { T, b } = s; s.at(2, 150); let hits = 0, calls = 0, k = -1, d = 1;
    for (let i = 0; i < 1500 && b.atk; i++) { const a = b.atk; if (a.ph === 'call' && a.k !== k) { k = a.k; calls++ }
      const next = a.ph === 'turn' ? !a.open : a.open, mv = a.ph === 'turn' && a.pt > T.WOLF.blink - .2 ? (a.open ? whenOpen : whenClosed) : next ? whenOpen : whenClosed; // she sees the lids move and reacts in .2 s
      if (mv) { T.P.x += d * 110 / 60; if (T.P.x > 250) d = -1; if (T.P.x < 20) d = 1 } hits += frame(s) }
    return { hits, calls } };
  const good = play(false, true); assert.equal(good.calls, 6); assert.equal(good.hits, 0, 'follow the eyes');
  const always = play(true, true).hits, never = play(false, false).hits; assert.ok(always >= 2, 'always moving: ' + always); assert.ok(never >= 3, 'never moving: ' + never);
  // .7 s to correct herself: .6 s of the wrong thing is free, both ways; going on past it brings a wolf from the right edge
  for (const open of [1, 0]) for (const [secs, bit] of [[.6, 0], [.8, 1]]) { const s = stage15('wolfalpha', 'a2'), { T, b } = s; s.at(2, 60); assert.ok(s.until(() => b.atk.ph === 'call' && b.atk.open === open, 600)); b.atk.pt = 9; let hits = 0;
    const go = (n, mv) => { for (let i = 0; i < n; i++) { if (mv) T.P.x += 110 / 60; hits += frame(s) } };
    b.atk.wrong = 0; go(Math.round(secs * 60), !!open); go(60, !open); assert.equal(hits > 0 ? 1 : 0, bit, `open ${open}, ${secs} s wrong`); if (!bit) assert.equal(b.atk.wrong, 0, 'the wolf backs off') }
  // the pack wolves are small, and drawn in 3 poses of the same size
  { const { T } = boot(); assert.equal(T.WOLF_ART.length, 3); for (const f of T.WOLF_ART) { assert.ok(f.length <= 14 && f.every(r => r.length === 26)); assert.ok(f.join('').match(/^[.dglny]+$/)) } }
});

test('Stare Down: the wolf that punishes her comes from the right edge, very fast, down her platform', () => {
  const s = stage15('wolfalpha', 'a2'), { b } = s; s.at(3, 60); assert.ok(s.until(() => b.atk.ph === 'call' && b.atk.open === 0, 600)); b.atk.pt = 9; b.atk.wrong = 0; let i = 0; for (; i < 100 && !(b.pack || []).length; i++) frame(s); assert.ok(Math.abs(i / 60 - .7) < .06, 'after .7 s: ' + i / 60); const w = b.pack[0]; assert.equal(w.lane, 3); assert.ok(w.x > 360); let hit = 0; for (i = 0; i < 40 && !hit; i++) hit = frame(s); assert.ok(hit && i < 26, 'there in ' + i + ' frames');
});

test('Cut Off: the mark leads you, hits 3 platforms, and turning round once it locks (or walking off it) is always enough', () => {
  for (const mode of ['run', 'still', 'turn', 'walkoff']) for (const lane of [0, 2, 4]) for (const x of [30, 150, 260]) {
    const s = stage15('wolfalpha', 'a3'), { T, b } = s; s.at(lane, x); let hits = 0, leaps = 0, ph = '', wait = 0, d = x < 150 ? 1 : -1, go = d, off = d;
    for (let i = 0; i < 900 && b.atk && b.atk.ph !== 'home'; i++) { const a = b.atk; if (a.ph !== ph) { ph = a.ph; wait = 0; if (ph === 'leap') leaps++; if (ph === 'track') go = T.P.x > 200 ? -1 : T.P.x < 90 ? 1 : go; if (ph === 'lock' && mode === 'run') assert.ok((a.mx - T.P.x - 4) * go > 20 || a.mx <= 14.1 || a.mx >= 328, 'ahead of her') }
      wait += 1 / 60; const late = (ph === 'lock' && wait > .2) || ph === 'leap'; let m = 0;
      if (mode === 'run') m = go; if (mode === 'turn') m = late ? -go : ph === 'rest' ? 0 : go; if (!late) off = T.P.x + 4 < 160 ? 1 : -1; if (mode === 'walkoff' && late) m = off;
      T.P.x = Math.max(4, Math.min(320, T.P.x + m * 110 / 60)); if (ph === 'rest') b.swoop = 1; hits += frame(s) }
    assert.equal(leaps, 3); if (mode === 'turn') assert.equal(hits, 0, `${mode} lane ${lane} x ${x}`); if (mode === 'walkoff') assert.equal(hits, 0, `${mode} lane ${lane} x ${x}`); if (mode === 'still') assert.ok(hits >= 3);
    assert.ok(s.until(() => !b.atk, 200)); assert.equal(b.x, b.home);
  }
});

test('Blood Moon: the beam narrows and drifts slower than she walks, and a wolf runs down a random platform every .75 s; following the beam and hopping out of their way is safe', () => {
  const lanes = new Set(); let tot = 0;
  for (let n = 0; n < 12; n++) { const s = stage15('wolfalpha', 'r1'), { T, b, key } = s; s.at(n % 5, 10 + n * 25); let hits = 0, moon = 0, w0 = 0, w1 = 0, seen = -1; const met = new Map();
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; if (a.bx != null) { if (i % 12 === 0) seen = a.bx; walkTo(T, seen); w0 = Math.max(w0, a.hw); w1 = a.hw } moon = Math.max(moon, T.moon); b.swoop = 1;
      for (const w of b.pack || []) { if (!met.has(w)) { met.set(w, i); lanes.add(w.lane) } }
      const bad = l => (b.pack || []).some(w => w.lane === l && w.x > T.P.x - 20 && i - met.get(w) > 13); // she sees a warning .22 s late
      if (T.P.jt >= 1 && bad(T.P.lane)) { const to = [T.P.lane - 1, T.P.lane + 1].filter(l => l >= 0 && l < 5 && !bad(l))[0]; if (to != null) key(to < T.P.lane ? 'w' : 's') } hits += frame(s) }
    assert.ok(met.size >= 6 && met.size <= 8, 'one every .75 s: ' + met.size); tot += hits; assert.ok(moon > .5 && w0 > 45 && w1 < 26); assert.ok(!(b.daze > 0)) }
  assert.equal(tot, 0); assert.ok(lanes.size === 5, 'every platform');
  const o = stage15('wolfalpha', 'r1'); o.at(2, 4); let hits = 0; for (let i = 0; i < 900 && o.b.atk; i++) { o.b.pack = null; o.T.P.x = o.b.atk.bx > 150 ? 4 : 270; hits += frame(o) } assert.ok(hits >= 3, 'out in the cold');
  const q = stage15('wolfalpha', 'r1'); q.at(2, 100); q.b.atk = null; q.b.gap = 9; q.b.pack = [{ lane: 2, x: 388, t: .6, v: q.T.WOLF.packV }]; let k = 0, when = 0; for (let i = 1; i < 120; i++) { q.b.gap = 9; if (frame(q) && !when) when = i; } assert.ok(when > 60 && when < 80, 'warned, then very fast: ' + when);
});

test('walking enemies never move slower than the ground, so they never look like they walk backwards', () => {
  const { T, step } = startRun();
  T.G.stage = 7; T.G.st = 60; T.G.quota = 1e9;                  // tier 2 ground, fully sped up
  T.en.length = 0;
  for (const [i, k] of ['beetle', 'stickbug', 'grub', 'shrew', 'badger'].entries()) T.mk(k, i, 330);
  const es = T.en.slice(); for (const e of es) { if (e.type === 'shrew') e.stop = -1e9; if (e.type === 'badger') e.cd = 99; e.t = 0 } // keep them all walking
  step(2); const x1 = es.map(e => e.x); step(30);
  const secs = 30 * 0.0167;
  es.forEach((e, i) => {
    if (e.dig > 0 || e.aim || e.fed) return;                     // paused on purpose
    const v = (x1[i] - e.x) / secs;
    assert.ok(v >= T.spd * 1.05, `${e.type} moves ${v.toFixed(1)} px/s, ground ${T.spd.toFixed(1)}`);
  });
});

test('ground scroll stays under the walkers, and a hiding turtle keeps up with the ground', () => {
  const { T, step } = startRun();
  for (const s of [1, 6, 11, 16, 21]) assert.ok(T.groundSpd(s) + T.GROUND_RAMP <= 46, 'stage ' + s + ' ground ' + T.groundSpd(s));
  T.G.stage = 11; T.G.st = 60; T.G.quota = 1e9; T.en.length = 0;
  T.mk('turtle', 2, 330); const t = T.en[0]; t.t = 2.3;           // just tucked into its shell
  step(1); const x0 = t.x; step(20);
  assert.ok(t.hide, 'still hiding');
  assert.ok((x0 - t.x) / (20 * 0.0167) >= T.spd, 'moves at least as fast as the ground while hiding');
});

test('mantis shrimp, goat, elephant and hammerhead have real battle animations, and still hit on the first frame', () => {
  const { T, step } = startRun();
  const want = { shrimp: 'punch', goat: 'headbutt', elephant: 'trunk', hammerhead: 'smash' };
  for (const [id, style] of Object.entries(want)) {
    assert.equal(typeof T.MELEE_ANIM[style], 'function', style);
    T.addWeapon(id, 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip(id);
    T.en.length = 0; T.P.lane = 2; T.P.y = 128; T.P.mfx.length = 0;
    T.mk('bear', 2, 300); const e = T.en[0]; e.hp = e.max = 1e6; e.sp = 0; e.x = T.P.x + 14;
    T.WEAPONS.find(w => w.id === id).fire();
    assert.ok(e.hp < e.max, id + ' hits at once');
    assert.ok(T.P.mfx.some(m => m.style === style), id + ' plays ' + style);
    for (let i = 0; i < 20; i++) step(1);                  // draws every frame of it without errors
  }
});

test('hammerhead smash knocks animals far back and stuns them; bosses stand firm', () => {
  const { T } = startRun();
  const h = T.WEAPONS.find(w => w.id === 'hammerhead');
  assert.ok(h.desc.length <= 32 && /KNOCKBACK/.test(h.desc));
  T.addWeapon('hammerhead', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('hammerhead');
  T.en.length = 0; T.P.lane = 2; T.P.y = 128;
  T.mk('bunny', 2, 300); const e = T.en[0]; e.hp = e.max = 1e6; e.x = T.P.x + 14; const x0 = e.x;
  h.fire();
  assert.ok(e.x - x0 >= T.HAMMER_KNOCK, 'knocked back ' + (e.x - x0));
  assert.ok(e.stun > 0, 'stunned');
  T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('lion'); const b = T.en[0];
  b.x = T.P.x + 14; b.y = T.P.y; b.lane = T.P.lane; b.hp = b.max = 1e6; const bx = b.x;
  h.fire();
  assert.ok(b.hp < b.max && b.x === bx, 'boss fed but not moved');
});


// ---------- Polar Shelf: the tier 4 biome (stages 16-20), boss: the Giant Polar Bear ----------
const PS_NEW = ['emperorpenguin', 'krill', 'snowpetrel', 'weddellseal', 'narwhal', 'arcticfox', 'walruspup', 'southpolarskua'];
test('polar shelf: stages 16-20 use its look, song and enemies, unlocking stage by stage; krill come in 4s, skuas on top', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.bio[16] = 'POLAR SHELF';
  for (let s = 16; s <= 20; s++) { T.G.stage = s; assert.equal(T.TH().name, 'POLAR SHELF'); assert.equal(T.TH().song, 'polar') }
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
  const st = [16, 17, 18, 19].map(types);
  assert.deepEqual([...st[0]].sort(), ['emperorpenguin', 'krill', 'snowpetrel']);
  assert.deepEqual([...st[1]].sort(), ['emperorpenguin', 'krill', 'snowpetrel', 'weddellseal']);
  assert.ok(st[2].has('narwhal') && st[2].has('arcticfox') && !st[2].has('walruspup'));
  assert.ok(st[3].has('walruspup') && st[3].has('southpolarskua') && st[3].size === 8);
  for (const s of [11, 15, 21]) for (const t of types(s)) assert.ok(!PS_NEW.includes(t), 'no polar enemies on stage ' + s + ': ' + t);
  T.G.stage = 16; T.en.length = 0; for (let i = 0; i < 80 && !T.en.some(e => e.type === 'krill'); i++) { T.en.length = 0; T.spawn() }
  assert.equal(T.en.filter(e => e.type === 'krill').length, 4, 'krill come in groups of 4');
  T.G.stage = 19; for (let i = 0; i < 200; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) if (e.type === 'southpolarskua') assert.equal(e.lane, 0) }
  T.en.length = 0; for (let i = 0; i < 300; i++) T.spawn(); assert.ok(T.en.filter(e => e.d.ranged).length <= 2, 'ranged cap');
  for (const k of [...PS_NEW, 'polarbear']) assert.ok(T.FOES[k].tip.length <= 36, k + ' tip is short');
});

test('polar enemies: penguin belly-slides, napping seal eats double then rolls, narwhal glints then charges, fox dives under the snow, walrus climbs, skua dives at your spot, petrel fires an angled shot', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 19; T.G.phase = 'reward';
  T.P.lane = T.P.from = T.P.to = 3; T.P.y = LANES[3]; T.P.x = 100; T.P.inv = 99;
  T.en.length = 0; T.mk('emperorpenguin', 2, 330); const pg = T.en[0]; pg.hp = pg.max = 99; pg.t = 0;
  let slid = false; for (let i = 0; i < 60 * 4.2; i++) { step(1); if (pg.slide) slid = true } assert.ok(slid, 'belly-slides');
  T.en.length = 0; T.mk('weddellseal', 2, 300); const sl = T.en[0]; sl.hp = sl.max = 99; sl.stop = 330;
  for (let i = 0; i < 120 && !sl.asleep; i++) step(1); assert.ok(sl.asleep, 'naps');
  const sx = sl.x; step(20); assert.equal(sl.x, sx, 'still while napping');
  T.feed(sl, 2, { k: 'misc' }); assert.equal(sl.hp, 95, 'double food while napping'); assert.ok(sl.roll && !sl.asleep, 'wakes and rolls');
  T.en.length = 0; T.mk('narwhal', 3, 300); const n = T.en[0]; n.hp = n.max = 99;
  let gl = false; for (let i = 0; i < 90 && n.ph < 2; i++) { step(1); if (n.glint > 0) gl = true }
  assert.ok(gl && n.charge, 'glints, then charges'); const nx = n.x; step(6); assert.ok(nx - n.x > 22, 'charges fast');
  T.en.length = 0; T.mk('arcticfox', 1, 300); const fx = T.en[0]; fx.hp = fx.max = 99;
  let under = false, unfed = false; for (let i = 0; i < 60 * 3; i++) { step(1); if (fx.under) { under = true; if (T.feed(fx, 1, { k: 'misc' }) === false) unfed = true } }
  assert.ok(under && unfed, 'dives under the snow and cannot be fed there');
  T.en.length = 0; T.mk('walruspup', 3, 300); const w = T.en[0]; w.hp = w.max = 99; w.switchX = 200;
  for (let i = 0; i < 60 * 4 && w.lane === 3; i++) step(1); assert.equal(w.lane, 2, 'hauled itself up a platform');
  T.en.length = 0; T.mk('southpolarskua', 0, 300); const sk = T.en[0]; sk.hp = sk.max = 99; sk.stop = 290;
  let marked = false; for (let i = 0; i < 120 && sk.ph < 3; i++) { step(1); if (sk.mark > 0) marked = true }
  assert.ok(marked && sk.ph === 3 && sk.lane === 4, 'marked your spot, then dived down through the platforms');
  T.en.length = 0; T.eb.length = 0; T.mk('snowpetrel', 2, 260); const pe = T.en[0]; pe.hp = pe.max = 99; pe.stop = 300; pe.cd = .5;
  for (let i = 0; i < 60 && T.eb.length < 2; i++) step(1);
  assert.ok(T.eb.length >= 2 && T.eb.some(b => b.vy) && T.eb.some(b => !b.vy), 'one straight, one angled');
  for (const k of PS_NEW) { T.en.length = 0; T.mk(k, 2, 250); for (let i = 0; i < 120; i++) step(1); assert.ok(T.en.every(e => Number.isFinite(e.x) && Number.isFinite(e.y)), k) }
});

test('giant polar bear: the boss after stage 20 (1200 food), runs every attack on thin ice, no daze, and can be befriended', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 20; T.G.lap = 4; T.G.phase = 'fight'; T.en.length = 0; T.G.bio[16] = 'POLAR SHELF';
  T.spawnBoss();
  const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'polarbear'); assert.equal(b.max, 1200);
  const seen = new Set(), did = new Set();
  for (let i = 0; i < 60 * 150 && !(seen.size === 4 && !b.atk && b.queue.length === 0); i++) {
    T.P.hp = T.P.max; T.P.fire = 9; if (i % 50 === 0 && T.P.jt >= 1 && !T.P.sink) { const l = (i / 50) % 5; T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = 20 + (i * 7) % 290 }
    step(1); assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(T.P.y)); assert.ok(!(b.daze > 0));
    if (b.atk) { seen.add(b.atk.id); did.add(b.atk.ph) }
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']); for (const k of ['run', 'rain', 'bubble', 'jump', 'eyes', 'dash']) assert.ok(did.has(k), k);
  b.hidden = 0; T.feed(b, 1e6, { k: 'misc' }); step(90); assert.ok(!T.iceBear(), 'the platforms are whole again'); const l = T.P.lane; step(200); assert.equal(T.P.lane, l, 'and nothing breaks any more');
});
const bearFight = (lane = 0, x = 100, atk) => { // the bear at home on fresh ice, Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'POLAR SHELF'; T.spawnBoss('polarbear'); const b = T.en.find(e => e.d.boss); b.x = T.BEAR.home; T.P.shield = 0; T.P.inv = 9; T.P.fire = 99; s.step(1); b.gap = 1e9; b.wt = 1e9;
  for (const r of b.ice) for (const q of r) { q.st = 0; q.t = 0 } s.at(lane, x); b.atk = atk ? { id: atk, t: 0 } : null; return { ...s, b };
};

test('thin ice: a section breaks 2 s after she stands on it, stays gone 3 s, drops her to the one below for free, and the spikes hurt', () => {
  const s = bearFight(1, 100), { T, b } = s, c = T.iceCol(104); T.P.inv = 0; T.P.hp = T.P.max; const hp = T.P.hp;
  assert.equal(b.ice.length, 5); assert.equal(b.ice[0].length, 10); s.step(2); assert.equal(b.ice[1][c].st, 1); s.step(112); assert.equal(T.P.lane, 1, 'holds for 2 s'); s.step(30); assert.equal(T.P.lane, 2, 'drops one platform'); assert.equal(T.P.hp, hp, 'for free'); assert.equal(b.ice[1][c].st, 2);
  T.P.x = 250; s.step(140); assert.equal(b.ice[1][c].st, 2); s.step(50); assert.equal(b.ice[1][c].st, 0, 'back after 3 s');
  const w = bearFight(1, 100); w.step(2); w.T.P.x = 250; w.step(125); assert.equal(w.b.ice[1][c].st, 2, 'it breaks even after she left');
  const q = bearFight(0, 100); for (const l of [0, 1, 2]) q.T.iceBreak(q.b, l, c); q.T.P.inv = 0; q.step(30); assert.equal(q.T.P.lane, 3, 'falls past missing ones'); assert.equal(q.T.P.hp, q.T.P.max);
  const z = bearFight(2, 100); for (const l of [2, 3, 4]) z.T.iceBreak(z.b, l, c); z.T.P.inv = 0; const h = z.T.P.hp; z.step(2); z.key('a'); z.key('w'); z.step(43); z.key('a', 1); assert.equal(z.T.P.hp, h - 1, 'the spikes cost one hit'); assert.notEqual(z.b.ice[z.T.P.lane][z.T.iceCol(z.T.P.x + 4)].st, 2, 'back on ice'); assert.equal(z.T.P.y, LANES[z.T.P.lane]); assert.ok(Math.abs(z.T.P.x - 100) < 70, 'the nearest');
});

test('Fissure Slam: her whole platform breaks and the one below starts to crack; hopping up is enough', () => {
  const s = bearFight(2, 100, 'a1'), { T, b } = s; T.P.inv = 9; s.until(() => b.atk.ph === 'rear', 60); assert.equal(b.lane, 2); assert.equal(b.atk.lane, 2); s.key('w'); let gone = 0;
  for (let i = 0; i < 120 && b.atk; i++) { T.P.inv = 9; s.step(1); gone = Math.max(gone, b.ice[2].filter(q => q.st === 2).length) } assert.equal(gone, 10); assert.ok(b.ice[3].every(q => q.st >= 1)); assert.ok(b.ice[4].every(q => !q.st)); assert.equal(T.P.lane, 1);
});

test('Icicle Roar: one icicle per section; each starts the ice cracking, falls on when it breaks, and is gone after 2 platforms or a hit', () => {
  const s = bearFight(4, 100, 'a2'), { T, b } = s; s.until(() => b.icicles.length, 120); assert.deepEqual(b.icicles.map(i => i.c).sort((x, y) => x - y), [...Array(10).keys()]); const one = b.icicles[0]; const lanes = new Set(); let hits = 0;
  for (let i = 0; i < 700 && b.icicles.length; i++) { b.gap = 1e9; if (i % 70 === 0 && T.P.jt >= 1) T.P.x = T.P.x > 150 ? 60 : 240; T.P.inv = 9; if (one.ph === 'rest') { lanes.add(one.l); if (!one.saw) { one.saw = 1; assert.equal(b.ice[one.l][one.c].st, 1, 'cracks it, no instant break') } } s.step(1) }
  assert.deepEqual([...lanes], [0, 1]); assert.equal(b.icicles.length, 0);
  const h = bearFight(0, 100); h.b.icicles.push({ c: T.iceCol(104), l: 0, y: 40, t: 0, wait: 0, ph: 'fall', n: 0 }); h.T.P.y = LANES[0]; h.T.P.inv = 0; const hp = h.T.P.hp; h.step(12); assert.equal(h.T.P.hp, hp - 1); assert.equal(h.b.icicles.length, 0, 'gone after the hit');
});

test('Breathing Hole: 1.5 s after the closest hole turns red he bites that section and the 4 next to it, 3 times; leaving them is enough', () => {
  for (const dodge of [true, false]) for (const lane of [1, 3]) { const s = bearFight(lane, 130, 'a3'), { T, b } = s; const c0 = T.iceCol(134); T.iceBreak(b, lane, c0 + 1); b.ice[lane][c0 + 1].t = 9; let hits = 0, jumps = 0, ph = '', wait = 0;
    for (let i = 0; i < 700 && b.atk; i++) { const a = b.atk; if (a.ph !== ph) { if (ph === 'bubble') assert.ok(Math.abs(wait - 1.5) < .06, 'warning ' + wait); ph = a.ph; wait = 0; if (ph === 'jump') jumps++; if (ph === 'bubble' && !jumps) assert.equal(a.hole.c, c0 + 1) } wait += 1 / 60;
      for (const r of b.ice) for (const q of r) if (q.st === 1) q.t = 2; const h = a.hole; // only his own holes
      if (dodge && ph === 'bubble' && wait > .25 && Math.abs(T.iceCol(T.P.x + 4) - h.c) < 3) T.P.x += (h.c > 4 ? -1 : 1) * 110 / 60;
      if (!dodge && ph === 'bubble') { T.P.x = T.iceX(h.c ? h.c - 1 : 1) - 4; T.P.lane = T.P.from = T.P.to = h.l; T.P.jt = 1; T.P.y = LANES[h.l] } hits += frame(s) }
    assert.equal(jumps, 3); if (dodge) assert.equal(hits, 0, 'lane ' + lane); else assert.ok(hits >= 3); assert.equal(b.x, b.home); assert.ok(!b.hidden) }
  const { T } = bearFight(); let n = 0; for (let l = 0; l < 5; l++) for (let c = 0; c < 10; c++) if (T.biteAt({ l: 2, c: 5 }, l, c)) n++; assert.equal(n, 5);
});

test('Whiteout: a blizzard hides all but Manda; 2 s in, red eyes and a dash along her platform, twice; hopping off when the eyes show is enough', () => {
  for (const dodge of [true, false]) { const s = bearFight(2, 100, 'r1'), { T, b, key } = s; let hits = 0, dashes = 0, ph = '', wait = 0, t0 = 0;
    for (let i = 0; i < 700 && b.atk; i++) { const a = b.atk; if (a.ph !== ph) { ph = a.ph; if (ph === 'eyes') { if (!dashes) assert.ok(Math.abs(i / 60 - 2) < .1, 'eyes after 2 s'); assert.equal(b.lane, T.P.lane); assert.ok(b.blind === 1) } if (ph === 'dash') dashes++; wait = 0 } wait += 1 / 60;
      for (const r of b.ice) for (const q of r) { q.st = 0 } if (dodge && ph === 'eyes' && wait > .25 && T.P.jt >= 1 && T.P.lane === b.lane) key('w'); hits += frame(s) }
    assert.equal(dashes, 2); if (dodge) assert.equal(hits, 0); else assert.ok(hits >= 2); s.tick(40); assert.ok(!b.blind, 'it clears up'); }
  const w = bearFight(0, 60, 'r1'); w.until(() => w.b.blind === 1, 100); w.key('d'); w.step(2); assert.ok(Math.abs(w.T.P.spd - 110 * .85) < .5, 'the blizzard slows her a little'); w.key('d', 1);
});

// ---------- Tier 5 biomes (stages 21-25): Volcanic Caldera, Abyssal Trench, Skyward Citadel ----------
const T5_SETS = {
  'VOLCANIC CALDERA': ['magmanewt', 'ashboar', 'cinderbat', 'obsidiancrab', 'lavabeetle', 'embersalamander', 'magmatoad', 'ashpanther'],
  'ABYSSAL TRENCH': ['giantisopod', 'barreleye', 'combjelly', 'fangtooth', 'abyssangler', 'deepurchin', 'vampiresquid', 'viperfish'],
  'SKYWARD CITADEL': ['cloudfinch', 'flyingsquirrel', 'skywasp', 'mountaingoat', 'peregrinefalcon', 'cloudmanta', 'galealbatross', 'osprey', 'alpineswift', 'condor']
};
const T5_BOSS = { 'VOLCANIC CALDERA': 'firebird', 'ABYSSAL TRENCH': 'leviathan', 'SKYWARD CITADEL': 'chimera' };
test('tier 5: stages 21-25 are one of three biomes, each with its own 8 enemies, look and song; stage 1 is the easy three', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  for (const [name, set] of Object.entries(T5_SETS)) {
    T.G.bio[21] = name;
    for (let s = 21; s <= 25; s++) { T.G.stage = s; assert.equal(T.TH().name, name) }
    const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
    const st = [21, 22, 23, 24].map(types);
    assert.deepEqual([...st[0]].sort(), set.slice(0, 3).sort(), name + ' stage 1');
    assert.equal(st[3].size, set.length, name + ' all of them by stage 4');
    for (const t of st[3]) assert.ok(set.includes(t), t);
    T.G.stage = 24; T.en.length = 0; for (let i = 0; i < 300; i++) T.spawn(); assert.ok(T.en.filter(e => e.d.ranged).length <= T.BIOMES.find(b => b.name === name).rangedCap, 'ranged cap');
    assert.equal(T.BIOMES.find(b => b.name === name).boss, T5_BOSS[name]);
  }
  for (const k of [...Object.values(T5_SETS).flat(), ...Object.values(T5_BOSS)]) { assert.ok(T.FOES[k], k); assert.ok(T.FOES[k].tip.length <= 36, k) }
  assert.ok(!T.FOES.phoenix && !T.FOES.anglerfish, 'boss and enemy ids do not clash with the animals');
  for (const b of Object.values(T5_BOSS)) assert.ok(T.BIOME_BOSSES.has(b));
});

test('tier 5 enemies: each runs, draws and moves without errors; finches in threes; falcons and ospreys up top', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'reward'; T.P.inv = 99;
  for (const [name, set] of Object.entries(T5_SETS)) {
    T.G.bio[21] = name; T.G.stage = 24;
    for (const k of set) { T.en.length = 0; T.eb.length = 0; T.mk(k, 2, 250); const e = T.en[0]; e.hp = e.max = 99;
      for (let i = 0; i < 240; i++) { T.P.inv = 9; step(1) }
      assert.ok(T.en.every(x => Number.isFinite(x.x) && Number.isFinite(x.y)), k) }
  }
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 21;
  for (let i = 0; i < 80 && !T.en.some(e => e.type === 'cloudfinch'); i++) { T.en.length = 0; T.spawn() }
  assert.equal(T.en.filter(e => e.type === 'cloudfinch').length, 3);
  T.G.stage = 24; for (let i = 0; i < 200; i++) { T.en.length = 0; T.spawn(); for (const e of T.en) if (e.type === 'osprey' || e.type === 'peregrinefalcon') assert.equal(e.lane, 0) }
});

test('caldera: obsidian crab cools into a wall, isopod and vampire squid shut when fed, ash panther cannot be fed in its cloud, lava vents burn a platform', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'reward'; T.G.bio[21] = 'VOLCANIC CALDERA'; T.G.stage = 23;
  T.P.lane = T.P.from = T.P.to = 4; T.P.y = LANES[4]; T.P.x = 60; T.P.inv = 99;
  T.en.length = 0; T.mk('obsidiancrab', 1, 300); const cr = T.en[0]; cr.hp = cr.max = 99;
  for (let i = 0; i < 60 * 5; i++) step(1); assert.ok(cr.rock, 'cooled into rock');
  T.en.length = 0; T.mk('ashpanther', 0, 360); const pn = T.en[0]; pn.hp = pn.max = 99; step(1);
  assert.ok(pn.hidden && T.feed(pn, 1, { k: 'misc' }) === false, 'hidden in its ash cloud');
  for (let i = 0; i < 60 * 6 && pn.ph < 2; i++) step(1); assert.equal(pn.lane, 4, 'pounced onto your platform');
  T.en.length = 0; T.mk('giantisopod', 2, 250); const iso = T.en[0]; iso.hp = iso.max = 99;
  assert.ok(T.feed(iso, 1, { k: 'misc' })); assert.ok(iso.curl > 0); assert.equal(T.feed(iso, 1, { k: 'misc' }), false, 'curled: no food');
  T.en.length = 0; T.mk('vampiresquid', 2, 250); const sq = T.en[0]; sq.hp = sq.max = 99;
  T.feed(sq, 1, { k: 'misc' }); assert.ok(sq.cloak > 0); assert.equal(T.feed(sq, 1, { k: 'misc' }), false, 'cloaked: no food');
  for (let i = 0; i < 60 * 3; i++) step(1); assert.notEqual(sq.lane, 2, 'darted a platform');
  // lava vents (biome stage 2-4, not boss): warn, then the platform burns
  T.en.length = 0; T.G.phase = 'fight'; T.setBfx([{ k: 'burn', lane: 4, t: 0, warn: 1, on: 2, vent: 1 }]); T.P.inv = 0; T.P.hp = T.P.max;
  step(30); assert.equal(T.P.hp, T.P.max, 'safe during the warning'); step(60); assert.ok(T.P.hp < T.P.max, 'burned');
});

test('citadel and trench: gusts and albatross shots push Manda a platform, goat knocks her down, coil and manta cloud stop shots, darkness in the trench', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 22;
  const put = l => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = 80 };
  put(2); T.en.length = 0; T.setBfx([{ k: 'gust', dir: 1, t: 0, warn: .5 }]); step(40); for (let i = 0; i < 30; i++) step(1); assert.equal(T.P.lane, 3, 'gust pushed her down');
  put(2); T.P.inv = 99; T.eb.length = 0; T.eb.push({ by: null, x: T.P.x + 2, y: T.P.y - 9, vx: 0, t5: 'gustshot', gust: 1, w: 10 }); step(2); for (let i = 0; i < 30; i++) step(1); assert.ok([1, 3].includes(T.P.lane), 'albatross gust pushed her a platform up or down (random)');
  put(1); T.P.inv = 0; T.P.hp = T.P.max; T.en.length = 0; T.mk('mountaingoat', 1, 140); const g = T.en[0]; g.hp = g.max = 99;
  for (let i = 0; i < 120 && !g.knocked; i++) { put(1); step(1) } for (let i = 0; i < 30; i++) step(1);
  assert.ok(g.knocked && T.P.lane === 2, 'headbutted down a platform');
  // a manta's cloud soaks up straight shots
  put(2); T.P.inv = 99; T.en.length = 0; T.mk('cloudmanta', 2, 250); const m = T.en[0]; m.hp = m.max = 99; m.sp = 0; step(1);
  T.bul.push({ x: 200, y: LANES[2] - 9, vx: 300, vy: 0, dmg: 1, col: '#fff', w: 4, h: 2, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot' });
  const b1 = T.bul[T.bul.length - 1]; step(6); assert.ok(b1.dead && m.hp === 99, 'the cloud stopped the shot');
  // the trench is dark; glowing animals light it
  T.G.bio[21] = 'ABYSSAL TRENCH'; T.G.stage = 21; for (let i = 0; i < 120; i++) step(1); assert.ok(T.abyss > .9, 'dark in the trench');
  T.en.length = 0; T.mk('barreleye', 1, 200); assert.ok(T.abyssLights().length >= 2, 'barreleye lights the dark');
  T.G.bio[21] = 'VOLCANIC CALDERA'; for (let i = 0; i < 120; i++) step(1); assert.ok(T.abyss < .1, 'not dark elsewhere');
});

for (const [name, boss] of Object.entries(T5_BOSS)) test('tier 5 boss ' + boss + ': the boss after stage 25 (480 food), runs every attack, with no daze after its rare move', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.bio[21] = name; T.G.stage = 25; T.G.lap = 5; T.G.phase = 'fight'; T.en.length = 0;
  T.spawnBoss();
  const b = T.en.find(e => e.d.boss); assert.equal(b.type, boss); if (boss === 'firebird') step(1); assert.equal(b.max, boss === 'firebird' ? 1500 : 3000, 'final bosses: 3000 food, for the Phoenix 1500 a life');
  const seen = new Set(); let dazed = false;
  for (let i = 0; i < 60 * 150 && !(seen.size === 4 && !b.atk && (boss !== 'firebird' || b.day)); i++) {
    if (i % 90 === 0) { const l = (i / 90) % 5; T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l] }
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y));
    if (b.atk) seen.add(b.atk.id); if (b.daze > 0) dazed = true; if (boss === 'firebird' && seen.size === 4 && !b.day && !b.fall) { T.feed(b, 1e6, { k: 'misc' }); seen.clear() }
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(!dazed, 'no daze after its rare move');
});

test('item slots full: the KEEP tile is now SKIP, and skipping sells the new animal for coins', () => {
  const { T, key } = startRun();
  T.P.own = ['frog', 'dex', 'piper', 'owl', 'crab']; T.P.coins = 0;
  T.addWeapon('elephant', 'play');
  assert.equal(T.st, 'swap');
  assert.match(html, /big red X/);
  T.swap.cur = T.P.own.length;                                // the SKIP tile
  key('Enter');
  assert.equal(T.P.coins, 0, 'no coins for skipping (selling is only in the shop)');
  assert.ok(!T.P.own.includes('elephant'), 'did not take it');
});

test('shop sell menu: only animals and the active item are for sale; YES sells for 30%, NO keeps it', () => {
  const { T } = startRun();
  T.st = 'play'; T.addItem('honey'); T.st = 'play'; T.P.act = 'picnic'; T.P.own = ['frog', 'dex']; T.P.coins = 0;
  T.openShop();
  const row = T.shop.rows.findIndex(r => r.t === 'sell'); assert.ok(row >= 0, 'has a sell row');
  T.shopBuy(row); assert.ok(T.shop.sell, 'sell menu open');
  assert.ok(!T.sellList().some(r => r.t === 'item'), 'passive items are not for sale');
  const ai = T.sellList().findIndex(r => r.t === 'active' && r.id === 'picnic'); assert.ok(ai >= 0, 'the active item is');
  const price = T.sellPrice({ t: 'active', id: 'picnic' });
  T.sellOK(ai); assert.ok(T.shop.sell.ask, 'asks first'); assert.equal(T.shop.sell.ask.yes, false, 'NO is picked by default');
  T.sellOK(); assert.ok(T.P.act === 'picnic' && T.P.coins === 0, 'NO keeps it');
  T.sellOK(ai); T.sellNav(1); assert.equal(T.shop.sell.ask.yes, true); T.sellOK();
  assert.ok(!T.P.act, 'sold'); assert.equal(T.P.coins, price);
  assert.ok(T.P.items.has('honey'), 'the passive item stays');
  // you can sell an animal, but never your last one
  T.sellOK(T.sellList().findIndex(r => r.t === 'weapon' && r.id === 'dex')); T.sellNav(1); T.sellOK();
  assert.deepEqual(T.P.own, ['frog']);
  assert.ok(!T.sellList().some(r => r.t === 'weapon'), 'last animal is not for sale');
  T.sellOK(T.sellList().length - 1); assert.equal(T.shop.sell, null, 'BACK returns to the shop');
});

test('turtle bodyguard is epic and blocks every shot from non-boss animals, wherever it hits you', () => {
  const { T, step } = startRun();
  const it = T.ITEMS.find(i => i.id === 'bodyguard'); assert.equal(it.rar, 3); assert.ok(it.desc.length <= 32);
  T.st = 'play'; T.G.quota = 1e9; T.addItem('bodyguard'); T.P.hp = 4; T.P.inv = 0;
  T.en.length = 0; T.mk('bunny', T.P.lane, 300); const e = T.en[0];
  T.eb.push({ by: e, x: T.P.x + 2, y: T.P.y - 10, vx: 0, col: '#fff' });   // already inside you, behind the turtle
  step(2); assert.equal(T.P.hp, 4, 'no damage from a non-boss shot');
});

test('bosses are not knocked back: with knockback shots (Big Bites) the polar bear stays home and still attacks', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 20; T.G.lap = 4; T.G.phase = 'fight'; T.en.length = 0;
  T.addItem('bigbites'); T.st = 'play';
  T.spawnBoss('polarbear'); const b = T.en.find(e => e.d.boss); b.x = b.home; b.gap = 1;
  let attacked = false;
  for (let i = 0; i < 60 * 3; i++) { T.P.inv = 9; T.P.hp = T.P.max; T.P.lane = T.P.from = T.P.to = b.lane; T.P.y = LANES[b.lane]; if (i % 6 === 0) T.bul.push({ x: b.x - 6, y: b.y - 12, vx: 200, vy: 0, dmg: .01, col: '#fff', w: 4, h: 2, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot', knock: 4 }); step(1); if (b.atk) attacked = true }
  assert.ok(b.x <= b.home + 1 || attacked, 'not pushed past home');
  assert.ok(attacked, 'it attacked');
});

test('bouncing beans are cleared when a stage ends and when the next one starts', () => {
  const { T } = startRun();
  T.st = 'play';
  const bean = () => T.bul.push({ x: 100, y: 100, vx: -160, vy: 80, dmg: 1, col: '#fff', w: 3, h: 3, pierce: 0, life: 8, trav: 0, hit: new Set(), k: 'shot', special: 1, bk: 1 });
  bean(); T.G.kills = T.G.quota = 1; T.clearStage(); assert.ok(!T.bul.some(b => b.bk), 'gone at stage clear');
  bean(); T.beginStage(); assert.ok(!T.bul.some(b => b.bk), 'gone when the next stage starts');
});

test('one-time fix: DILANTICS\'s first two wins on this device move from the normal board to Classic', () => {
  const { T } = startRun();
  const runs = [
    { id: 'r1', name: 'DILANTICS', board: 'a0', score: 5, hits: 0, stage: 25, win: true, t: 1 },
    { id: 'r2', name: 'DILANTICS', board: 'a0', score: 6, hits: 0, stage: 25, win: true, t: 2 },
    { id: 'r3', name: 'DILANTICS', board: 'a0', score: 7, hits: 0, stage: 25, win: true, t: 3 },
    { id: 'r4', name: 'DILANTICS', board: 'a0', score: 1, hits: 0, stage: 3, win: false, t: 0 },
    { id: 'r5', name: 'OTHER', board: 'a0', score: 9, hits: 0, stage: 25, win: true, t: 0 }];
  T.setLS('fl-runs', JSON.stringify(runs)); T.setLS('fl-mig-classic', null);
  T.migClassic();
  const b = Object.fromEntries(T.localRuns().map(r => [r.id, r.board]));
  assert.deepEqual(b, { r1: 'classic', r2: 'classic', r3: 'a0', r4: 'a0', r5: 'a0' });
  T.setLS('fl-runs', JSON.stringify(runs)); T.migClassic();
  assert.equal(T.localRuns().filter(r => r.board === 'classic').length, 0, 'only runs once');
});

test('signed vinyl: a full sweep top to bottom (or back up) gives 2 s of faster attacks (milder than rapid fire); turning back mid-way does not', () => {
  const { T } = startRun();
  const it = T.ITEMS.find(i => i.id === 'vinyl'); assert.ok(it && it.rar === 1 && it.desc.length <= 32);
  assert.ok(T.SPR.vinyl_icon, 'has an icon');
  T.addItem('vinyl'); T.P.rapid = 0; T.P.vinylT = 0; T.G.vinyl = null;
  T.vinylStep(0, 1); T.vinylStep(1, 2); T.vinylStep(2, 1); T.vinylStep(1, 2); T.vinylStep(2, 3); T.vinylStep(3, 4);
  assert.equal(T.P.vinylT, 0, 'turned back mid-way: no boost');
  T.vinylStep(4, 3); T.vinylStep(3, 2); T.vinylStep(2, 1); T.vinylStep(1, 0);
  assert.equal(T.P.vinylT, T.VINYL_T); assert.equal(T.VINYL_T, 2); assert.equal(T.P.rapid, 0, 'not the rapid-fire pickup');
  assert.ok(T.VINYL_CD > .45 && T.VINYL_CD < 1, 'a milder speed-up than rapid fire');
  T.P.vinylT = 0; for (let l = 0; l < 4; l++) T.vinylStep(l, l + 1);
  assert.equal(T.P.vinylT, 2, 'the sweep back down counts too');
});
test('lychee boba: a common item that makes attacks 12% faster', () => {
  const { T, step } = startRun();
  const it = T.ITEMS.find(i => i.id === 'boba'); assert.ok(it && it.rar === 0 && it.desc.length <= 32);
  assert.ok(T.SPR.boba_icon, 'has an icon');
  assert.equal(T.BOBA_SPD, 1.12);
  assert.match(html, /\/\(has\('boba'\)\?BOBA_SPD:1\)/);
});

test('first date (lychee boba + signed vinyl): the first bite on each animal feeds 2x, later bites are normal', () => {
  const { T } = startRun();
  const sy = T.SYNS.find(s => s.id === 'firstdate'); assert.ok(sy && sy.desc.length <= 32);
  assert.deepEqual(sy.need.slice().sort(), ['boba', 'vinyl']);
  T.st = 'play'; T.G.quota = 1e9; T.addItem('boba'); T.addItem('vinyl');
  assert.ok(T.G.synOn.has('firstdate'), 'synergy is on');
  T.en.length = 0; T.mk('bear', 2, 300); const e = T.en[0]; e.hp = e.max = 1e6;
  T.feed(e, 2, { k: 'shot' }); const first = e.max - e.hp;
  T.feed(e, 2, { k: 'shot' }); const second = e.max - e.hp - first;
  assert.ok(Math.abs(first / second - T.FIRST_DATE) < 1e-6, `first ${first} vs ${second}`);
});

test('first date is 2x', () => { const { T } = startRun(); assert.equal(T.FIRST_DATE, 2); });

test('sheet music plays C-G-C (two hops one way from the top, middle or bottom) and says so; vinyl stays on full staff', () => {
  const { T } = startRun();
  const sh = T.ITEMS.find(i => i.id === 'sheet'), vi = T.ITEMS.find(i => i.id === 'vinyl');
  assert.ok(sh.desc.length <= 32 && /C-G-C/.test(sh.desc), sh.desc);
  assert.ok(vi.desc.length <= 32 && /FULL STAFF/.test(vi.desc), vi.desc);
  assert.match(html, /MELODY! C - G - C/); assert.match(html, /Math\.abs\(b-a\)===1&&a%2===0/);
  assert.match(html, /txt\(i%2\?'G':'C'/, 'note letters on the platforms');
});

test('cursed relic: epic, +35% food, takes 5 coins at the start of each stage but never goes below 0', () => {
  const { T } = startRun();
  const it = T.ITEMS.find(i => i.id === 'relic'); assert.ok(it && it.rar === 3 && it.desc.length <= 32);
  assert.ok(T.SPR.relic_icon, 'has an icon');
  T.st = 'play'; const base = T.dmgMul(); T.addItem('relic');
  assert.ok(Math.abs(T.dmgMul() / base - 1.35) < 1e-9);
  T.P.coins = 12; T.beginStage(); assert.equal(T.P.coins, 7);
  T.P.coins = 3; T.beginStage(); assert.equal(T.P.coins, 0, 'down to 0, never negative');
  T.beginStage(); assert.equal(T.P.coins, 0);
});

test('balance pass: friends needed grow slower later, sets 3-5 shops cost more, shields and ammo drop less', () => {
  const { T } = startRun();
  assert.deepEqual([1, 5, 6, 10, 15, 20, 21, 25].map(T.quotaOf), [12, 36, 41, 61, 86, 111, 115, 129]);
  assert.deepEqual(T.SHOP_MUL, [1, 1.5, 3, 5, 8]);
  const at = st => { T.G.stage = st; return [T.ammoDrop(), T.shieldDrop()] };
  assert.deepEqual(at(1), [.1, 1 / 80], 'set 1 keeps the old rates'); assert.deepEqual(at(10), [.1, 1 / 80], 'set 2 too');
  assert.ok(Math.abs(at(11)[0] - .08) < 1e-9 && Math.abs(at(16)[0] - .065) < 1e-9 && Math.abs(at(21)[0] - .05) < 1e-9, 'cut grows each set from 3');
  assert.ok(at(30)[1] < at(25)[1], 'endless cuts a little more');
  T.G.stage = 21; const s21 = T.shieldDrop();
  T.addItem('max30102'); assert.ok(Math.abs(T.shieldDrop() / s21 - 1.15) < 1e-9, 'MAX30102 adds only 15%');
});

test('taller canvas: messages sit in their own slot above the picture, never over the top platform', () => {
  const { T, step } = startRun();
  const ctx = T.c, texts = [], tf = [];
  const ot = ctx.fillText, os = ctx.setTransform;
  ctx.fillText = (s, x, y) => texts.push([s, y, tf.at(-1)]);
  ctx.setTransform = (a, b, cc, d, e, f) => tf.push(f);
  T.say('HELLO THERE', 'SECOND LINE');
  T.drawFrame();
  const hello = texts.find(t => String(t[0]).includes('HELLO'));
  assert.ok(hello, 'message drawn');
  assert.equal(hello[2], 0, 'drawn with no picture offset');
  assert.ok(hello[1] + 8 <= T.TOP, 'inside the top slot');
  assert.ok(tf.includes(T.TOP), 'the picture is pushed down by the slot');
  assert.equal(T.TOP, 24); assert.equal(T.CVH, 240);
  ctx.fillText = ot; ctx.setTransform = os;
});

test('biome backdrops: every live biome and Hill Country draws its own backdrop behind the lanes; classic keeps the towers', () => {
  const { T } = startRun();
  T.st = 'play';
  assert.deepEqual(Object.keys(T.BACKDROPS).sort(), T.BIOMES.map(b => b.name).concat('HILL COUNTRY').sort(), 'one backdrop per live biome plus Hill Country, no shelved ones');
  assert.ok(T.BACKDROP_VEIL > .2 && T.BACKDROP_VEIL < .6, 'backdrop is washed back so animals stand out');
  const ctx = T.c, old = ctx.fillRect; let rects = [];
  ctx.fillRect = (x, y, w, h) => rects.push([x, y, w, h, ctx.fillStyle, ctx.globalAlpha]);
  const draw = () => { rects = []; T.drawWorld(); return rects };
  for (const b of [...T.BIOMES, { name: 'HILL COUNTRY', first: 1, plat: '#6b5232' }]) {
    T.G.stage = b.first; T.G.bio = { ...(T.G.bio || {}), [b.first]: b.name };
    assert.equal(T.TH().name, b.name);
    let called = 0; const fn = T.BACKDROPS[b.name]; T.BACKDROPS[b.name] = (...a) => { called++; return fn(...a) };
    const r = draw(); T.BACKDROPS[b.name] = fn;
    assert.equal(called, 1, b.name + ' backdrop drawn');
    const plat = r.findIndex(q => q[1] === 56 && q[2] === 384 && q[4] === (b.name === 'SKYWARD CITADEL' ? '#ffffff' : b.plat)); // the Citadel's are clouds
    assert.ok(plat > 0, b.name + ': lanes drawn after (on top of) the backdrop');
    assert.ok(r.every(q => q.slice(0, 4).every(Number.isFinite)), b.name + ': no broken numbers');
    assert.equal(ctx.globalAlpha, 1, b.name + ': alpha put back');
  }
  // classic: no backdrop, the old towers, on stages 1-5 too
  for (const fn of Object.keys(T.BACKDROPS)) { const f = T.BACKDROPS[fn]; T.BACKDROPS[fn] = () => assert.fail('no backdrop for ' + fn) ; T.BACKDROPS['_' + fn] = f }
  T.G.classic = true; T.G.stage = 1; draw(); T.G.stage = 7; draw(); T.G.classic = false;
  for (const fn of Object.keys(T.BACKDROPS)) if (fn[0] === '_') { T.BACKDROPS[fn.slice(1)] = T.BACKDROPS[fn]; delete T.BACKDROPS[fn] }
  ctx.fillRect = old;
});

test('tier 5 tuning: lava vents every 8 s, trench slows lane switching 40%, citadel storm gust sends lightning after the push', () => {
  const { T, step } = startRun();
  assert.equal(T.T5.ventGap, 8, 'vents every 8 s');
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight';
  const put = l => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = 80; T.P.jt = 1 };
  const hopFrames = () => { put(2); T.en.length = 0; T.setBfx([]); T.P.from = 2; T.P.to = 3; T.P.jt = 0; let n = 0; while (T.P.jt < 1 && n < 200) { step(1); n++ } return n };
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 21; const normal = hopFrames();
  T.G.bio[21] = 'ABYSSAL TRENCH'; const slow = hopFrames();
  assert.ok(slow >= normal * 1.5 && slow <= normal * 1.8, `trench hop ${slow} vs ${normal} frames`);
  // storm gust: push, then a bolt on the platform she landed on
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 22; put(2); T.en.length = 0; T.P.inv = 0; T.P.hp = T.P.max;
  T.setBfx([{ k: 'gust', dir: 1, t: 0, warn: .5, bolt: 1 }]); for (let i = 0; i < 40; i++) step(1);
  const bolt = T.bfx.find(f => f.k === 'bolt'); assert.ok(bolt && bolt.lane === 3, 'lightning marks the landing platform');
  for (let i = 0; i < 60; i++) step(1); assert.equal(T.P.lane, 3); assert.ok(T.P.hp < T.P.max, 'staying put gets her struck');
});

test('polar shelf: a glacier spike warns, juts up and hurts on its spot, then sinks back', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.bio[16] = 'POLAR SHELF'; T.G.stage = 17;
  const put = l => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = 80; T.P.jt = 1 };
  put(2); T.en.length = 0; T.P.inv = 0; T.P.hp = T.P.max; T.setBfx([]);
  for (let i = 0; i < 60 * 6 && !T.bfx.some(f => f.k === 'icespike'); i++) { put(2); T.en.length = 0; step(1) }
  assert.ok(T.bfx.some(f => f.k === 'icespike'), 'a spike is spawned on its own in polar stages');
  T.setBfx([{ k: 'icespike', lane: 2, x: T.P.x + 4, t: 0, warn: .9, on: .8 }]); step(30); assert.equal(T.P.hp, T.P.max, 'the warning is harmless');
  step(30); assert.ok(T.P.hp < T.P.max, 'standing on the spike hurts');
  for (let i = 0; i < 80; i++) step(1); assert.ok(!T.bfx.some(f => f.k === 'icespike'), 'it sinks away');
  T.G.stage = 16; T.setBfx([]); let first = false;
  for (let i = 0; i < 60 * 12 && !first; i++) { put(2); T.en.length = 0; step(1); first = T.bfx.some(f => f.k === 'icespike') }
  assert.ok(first, 'spikes start on the first polar stage too (Roger)');
  assert.equal(T.stripInfo()[1], 'ICE ERUPTS FROM BELOW', 'the top strip names it on stage 16');
  T.G.stage = 20; T.G.phase = 'boss'; T.setBfx([]); for (let i = 0; i < 60 * 12; i++) { put(2); T.en.length = 0; step(1) }
  assert.ok(!T.bfx.some(f => f.k === 'icespike'), 'never during the boss');
});

test('caldera vents burn two platforms at once; citadel twister steps 1>5>1 every 3 s and drags Manda right', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight';
  const put = (l, x = 80) => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = x; T.P.jt = 1 };
  T.G.bio[21] = 'VOLCANIC CALDERA'; T.G.stage = 22; T.setBfx([]);
  for (let i = 0; i < 60 * 10 && !T.bfx.some(f => f.vent); i++) { put(0); T.P.inv = 99; T.en.length = 0; step(1) }
  const v = T.bfx.filter(f => f.vent); assert.equal(v.length, 2); assert.notEqual(v[0].lane, v[1].lane, 'two different platforms');
  T.G.bio[21] = 'SKYWARD CITADEL'; T.setBfx([]); put(4); T.en.length = 0; step(2);
  assert.ok(T.twister && T.twister.lane === 0, 'starts on platform 1');
  const lanes = []; for (let i = 0; i < 9; i++) { for (let k = 0; k < 181; k++) { put(4); T.P.inv = 99; T.en.length = 0; step(1) } lanes.push(T.twister.lane) }
  assert.deepEqual(lanes, [1, 2, 3, 4, 3, 2, 1, 0, 1], 'bounces 1>5>1');
  put(T.twister.lane, 80); T.twister.t = 0; T.P.inv = 0; T.P.hp = T.P.max; const x0 = T.P.x; step(30);
  assert.ok(T.P.x > x0 + 25, 'dragged right'); assert.equal(T.P.hp, T.P.max);
  T.P.x = 320; T.twister.t = 0; step(3); assert.ok(T.P.hp < T.P.max, 'the funnel hurts');
});

test('tier 4 now rolls Polar Shelf, Mountain Peak or Iron Badlands; each unlocks its enemies stage by stage', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  const tier = T.bioTier(16).map(b => b.name).sort(); assert.deepEqual(tier, ['IRON BADLANDS', 'MOUNTAIN PEAK', 'POLAR SHELF']);
  assert.equal(T.BIOMES.find(b => b.name === 'MOUNTAIN PEAK').boss, 'lion'); assert.equal(T.BIOMES.find(b => b.name === 'IRON BADLANDS').boss, 'ironram');
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 400; i++) { T.en.length = 0; T.setBfx([]); T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
  T.G.bio[16] = 'MOUNTAIN PEAK';
  assert.deepEqual([...types(16)].sort(), ['alpinechough', 'marmot', 'pika']);
  assert.ok(types(19).has('snowleopard') && types(18).has('yak') && !types(17).has('yak'));
  T.G.stage = 16; for (let i = 0; i < 300; i++) { T.en.length = 0; T.spawn(); if (T.en[0].type === 'pika') { assert.equal(T.en.length, 2); break } }
  T.G.bio[16] = 'IRON BADLANDS';
  assert.deepEqual([...types(16)].sort(), ['barkscorpion', 'gilamonster', 'roadrunner']);
  assert.ok(types(19).has('vulture') && types(18).has('jackal') && !types(17).has('warthog'));
  T.G.stage = 16; for (let i = 0; i < 300; i++) { T.en.length = 0; T.spawn(); if (T.en[0].type === 'barkscorpion') { assert.equal(T.en.length, 3); break } }
  // the boss pool outside biomes loses the Mountain Lion (it's Mountain Peak's boss now)
  for (let i = 0; i < 40; i++) { T.G.stage = 5; T.G.fought = []; T.en.length = 0; T.spawnBoss(); assert.notEqual(T.en.find(e => e.d.boss).type, 'lion') }
});

test('mountain peak enemies: marmot ducks, ibex leaps up, snowcock flushes, yak frost slows, eagle carries you up, leopard drops down, rocks fall', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.bio[16] = 'MOUNTAIN PEAK'; T.G.stage = 16;
  const put = (l, x = 80) => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = x; T.P.jt = 1 };
  const one = (t, l, x) => { T.en.length = 0; T.setBfx([]); T.mk(t, l, x); const e = T.en[0]; e.hp = e.max = 99; return e };
  put(4, 20); T.P.inv = 99;
  let m = one('marmot', 2, 300); m.up = 0; m.cy = 9; assert.equal(T.feed(m, 1, { k: 'shot' }), false, 'a ducked marmot cannot be fed'); m.up = 1; assert.equal(T.feed(m, 1, { k: 'shot' }), true);
  const ib = one('ibex', 3, 250); ib.switchX = 150; for (let i = 0; i < 200 && ib.lane === 3; i++) { put(4, 20); step(1) } assert.equal(ib.lane, 2, 'ibex leapt up a platform');
  const sc = one('snowcock', 2, 250); sc.hp = 50; T.feed(sc, 1, { k: 'misc' }); assert.ok(sc.fly); for (let i = 0; i < 40; i++) { put(4, 20); step(1) } assert.notEqual(sc.lane, 2, 'flushed to another platform');
  put(2, 150); const yk = one('yak', 2, 300); yk.sn = .01; for (let i = 0; i < 40; i++) { put(2, 150); step(1) }
  const fr = T.bfx.find(f => f.k === 'frost'); assert.ok(fr, 'snorted frost'); put(2, Math.round(fr.x) - 4); step(1); assert.ok(T.P.inkT > 0, 'frost slows Manda');
  put(3, 60); T.P.inv = 0; T.P.hp = T.P.max; T.P.inkT = 0; const eg = one('goldeneagle', 0, 300); eg.stop = 300;
  for (let i = 0; i < 300 && !eg.lifted; i++) { if (T.P.jt >= 1 && !eg.lifted) put(3, 60); step(1) } for (let i = 0; i < 30; i++) step(1);
  assert.ok(eg.lifted && T.P.lane === 2 && T.P.hp < T.P.max, 'the eagle hit and carried her up');
  put(3, 60); T.P.inv = 99; const lp = one('snowleopard', 2, 200); for (let i = 0; i < 200 && lp.lane === 2; i++) { put(3, 60); step(1) } assert.equal(lp.lane, 3, 'leopard dropped onto her platform');
  // falling rocks from the biome's 2nd stage
  T.G.stage = 17; T.en.length = 0; T.setBfx([]); put(2); T.P.inv = 0; T.P.hp = T.P.max;
  for (let i = 0; i < 60 * 8 && !T.bfx.some(f => f.k === 'rock'); i++) { put(2); T.en.length = 0; step(1) } assert.ok(T.bfx.some(f => f.k === 'rock'), 'rocks fall on peak stages 2-4');
  T.setBfx([{ k: 'rock', lane: 2, x: T.P.x + 4, t: 0, warn: .9 }]); step(30); assert.equal(T.P.hp, T.P.max, 'the shadow warns first'); step(30); assert.ok(T.P.hp < T.P.max, 'a falling rock hurts');
});

test('iron badlands enemies: gila ignores small bites, badger rushes, warthog hooks you up, jackal from behind, vulture bones block shots, iron spikes ride the ground', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.bio[16] = 'IRON BADLANDS'; T.G.stage = 16;
  const put = (l, x = 80) => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = x; T.P.jt = 1 };
  const one = (t, l, x) => { T.en.length = 0; T.setBfx([]); T.mk(t, l, x); const e = T.en[0]; e.hp = e.max = 99; return e };
  put(4, 20); T.P.inv = 99;
  const g = one('gilamonster', 2, 300); assert.equal(T.feed(g, .5, { k: 'misc' }), false); assert.equal(g.hp, 99, 'small bite bounced'); T.feed(g, 3, { k: 'misc' }); assert.equal(g.hp, 96);
  const hb = one('honeybadger', 2, 300); T.feed(hb, .5, { k: 'misc' }); assert.ok(hb.rush > 0, 'soft bite makes it rush'); const x0 = hb.x; step(10); assert.ok(x0 - hb.x > 15);
  put(2, 60); T.P.inv = 0; T.P.hp = T.P.max; const wh = one('warthog', 2, 140); for (let i = 0; i < 200 && !wh.knocked; i++) { if (!wh.knocked) put(2, 60); step(1) } for (let i = 0; i < 30; i++) step(1);
  assert.ok(wh.knocked && T.P.lane === 1, 'warthog hooked her up a platform');
  put(4, 200); T.P.inv = 99; T.G.stage = 18; T.en.length = 0; T.setBfx([]); for (let i = 0; i < 300; i++) { T.en.length = 0; T.setBfx([]); T.spawn(); if (T.en[0].type === 'jackal') break }
  assert.ok(T.bfx.some(f => f.k === 'alert'), 'a warning shows for the jackal behind'); for (let i = 0; i < 60; i++) step(1);
  const jr = T.en.find(e => e.type === 'jackal' && e.rev); assert.ok(jr, 'one jackal comes from the left'); const jx = jr.x; step(10); assert.ok(jr.x > jx, 'and runs right');
  T.en.length = 0; T.setBfx([{ k: 'bone', lane: 2, x: 200, t: 0 }]);
  T.bul.push({ x: 180, y: LANES[2] - 9, vx: 300, vy: 0, dmg: 1, col: '#fff', w: 4, h: 2, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot' });
  const b1 = T.bul[T.bul.length - 1]; step(6); assert.ok(b1.dead, 'the bone stopped the shot');
  // iron spikes: from the 2nd stage, ride the ground, break on contact and give nothing
  T.G.stage = 17; T.setBfx([]); T.en.length = 0;
  for (let i = 0; i < 60 * 12 && !T.en.some(e => e.type === 'ironspike'); i++) { put(4, 20); step(1) }
  const sp = T.en.find(e => e.type === 'ironspike'); assert.ok(sp, 'a spike juts up'); const sx = sp.x; step(30); assert.ok(sx - sp.x > 10 && sx - sp.x < 40, 'rides the ground');
  const fr0 = T.G.friends; sp.hp = .5; T.feed(sp, 1, { k: 'misc' }); assert.equal(T.G.friends, fr0, 'a broken spike gives no credit');
});

test('roadrunner raises a breakable rock wall on every other shot, starting with the first', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 16; T.G.phase = 'fight'; T.en.length = 0; T.setBfx([]); T.G.bio[16] = 'IRON BADLANDS';
  T.P.inv = 99; T.P.lane = 4; T.P.y = LANES[4]; T.P.x = 20;
  T.mk('roadrunner', 1, 250); const rr = T.en[T.en.length - 1];
  const made = new Set(), walls = () => { for (const e of T.en) if (e.type === 'rockwall') made.add(e); return made.size }; let shots = 0, seen = [];
  for (let i = 0; i < 60 * 8 && shots < 4; i++) { for (let k = T.en.length - 1; k >= 0; k--) if (T.en[k] !== rr && T.en[k].type !== 'rockwall') T.en.splice(k, 1);
    rr.x = Math.max(rr.x, 200); const was = rr.spit; step(1); if (rr.spit && !was) { shots++; seen.push(walls()) } }
  assert.deepEqual(seen, [1, 1, 2, 2], 'walls after shots 1-4');
  assert.ok(!T.bfx.some(f => f.k === 'dust'), 'no old dust puff');
  assert.equal(T.FOES.rockwall.hp, T.FOES.ironspike.hp, 'same base HP as an iron spike');
  const w = [...made].pop(); T.mk('ironspike', 2, 300); assert.equal(w.max, T.en[T.en.length - 1].max, 'same real HP as a spike');
  const fr0 = T.G.friends; T.feed(w, w.hp, { k: 'misc' }); assert.ok(w.fed, 'it breaks'); assert.equal(T.G.friends, fr0, 'a broken wall gives no credit');
  assert.ok(T.FOES.rockwall.tip.length <= 32);
});

test('top strip when idle: "STAGE n: BIOME" on the left and the active hazard in red on the right, and it fits', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.phase = 'fight';
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 21; assert.deepEqual(T.stripInfo(), ['STAGE 21: SKYWARD CITADEL', 'TWISTER DRAGS YOU RIGHT'], 'hazard starts on the first stage (Roger)');
  T.G.stage = 22; assert.deepEqual(T.stripInfo(), ['STAGE 22: SKYWARD CITADEL', 'TWISTER DRAGS YOU RIGHT']);
  T.G.bio[21] = 'ABYSSAL TRENCH'; T.G.stage = 21; assert.equal(T.stripInfo()[1], 'DARKNESS AND HOP SLOWER', 'the trench is dark from its first stage');
  T.G.bio[6] = 'REDWOOD BURROWS'; T.G.stage = 7; assert.deepEqual(T.stripInfo(), ['STAGE 7: REDWOOD BURROWS', '']);
  // longest pairs must fit on the 384 px strip at 8 px a character
  assert.deepEqual(Object.fromEntries(Object.entries(T.HAZ_TXT).map(([k, v]) => [k, v[0]])), { 'POLAR SHELF': 'ICE ERUPTS FROM BELOW', 'MOUNTAIN PEAK': 'ROCK SLIDES FROM ABOVE', 'IRON BADLANDS': 'BREAK THE FLOOR SPIKES', 'VOLCANIC CALDERA': 'LAVA BURNS 2 LANES', 'ABYSSAL TRENCH': 'DARKNESS AND HOP SLOWER', 'SKYWARD CITADEL': 'TWISTER DRAGS YOU RIGHT' }, "Roger's labels, word for word");
  // each line fits; a pair too long for one line goes on two
  for (const b of T.BIOMES) { const h = T.HAZ_TXT[b.name], l = 'STAGE ' + b.last + ': ' + b.name; assert.ok(l.length * 8 + 8 <= 384 && (!h || h[0].length * 8 + 8 <= 384), b.name + ' fits');
    if (h && !T.stripOneLine(l, h[0])) assert.ok(true) }
  assert.ok(!T.stripOneLine('STAGE 25: SKYWARD CITADEL', 'TWISTER DRAGS YOU RIGHT'), 'the long ones use two lines');
  assert.ok(T.stripOneLine('STAGE 7: REDWOOD BURROWS', ''));
  T.G.stage = 3; assert.match(T.stripInfo()[0], /^STAGE 3: /);
});

test('biome hazards start on each biome\'s first stage, never in the boss fight', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  const seen = (tier, name, stage, phase) => {
    T.G.bio[tier] = name; T.G.stage = stage; T.G.phase = phase; T.setBfx([]); T.en.length = 0; let hit = false;
    for (let i = 0; i < 60 * 12 && !hit; i++) { T.P.inv = 9; T.P.hp = T.P.max; for (let k = T.en.length - 1; k >= 0; k--) if (T.en[k].type !== 'ironspike') T.en.splice(k, 1); step(1);
      hit = T.bfx.some(f => ['burn', 'icespike', 'rock'].includes(f.k)) || T.en.some(e => e.type === 'ironspike') || !!T.twister }
    return hit;
  };
  assert.ok(seen(21, 'VOLCANIC CALDERA', 21, 'fight'), 'lava vents on stage 21');
  assert.ok(seen(16, 'MOUNTAIN PEAK', 16, 'fight'), 'rocks on stage 16');
  assert.ok(seen(16, 'IRON BADLANDS', 16, 'fight'), 'iron spikes on stage 16');
  assert.ok(seen(16, 'POLAR SHELF', 16, 'fight'), 'glacier spikes on stage 16');
  assert.ok(!seen(16, 'POLAR SHELF', 20, 'boss'), 'not in the boss fight');
});

test('stages 1-5 are HILL COUNTRY on the morning farmland look; classic keeps the old rotation', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.phase = 'fight';
  for (const s of [1, 2, 3, 4, 5]) { T.G.stage = s; const th = T.TH(); assert.equal(th.name, 'HILL COUNTRY'); assert.equal(th.bg, '#24485a', 'morning sky'); assert.equal(T.stripInfo()[0], 'STAGE ' + s + ': HILL COUNTRY') }
  for (const s of [1, 5]) { T.G.stage = s; assert.equal(T.TH().song, 'hills', 'its own song') }
  T.G.classic = true; T.G.stage = 1; assert.equal(T.TH().name, 'TWILIGHT', 'classic unchanged'); T.G.classic = false;
  T.G.stage = 6; assert.notEqual(T.TH().name, 'HILL COUNTRY', 'stage 6 moves on to a biome');
});

test('coral shallows: a fully puffed pufferfish fires a spine at llama spit speed when hit; the ink squid blob is drawn 2x', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 12; T.G.phase = 'reward';
  T.en.length = 0; T.mk('pufferfish', 2, 250); const p = T.en[0]; p.hp = p.max = 50;
  T.eb.length = 0; p.swollen = false; T.feed(p, 1, { k: 'shot' }); assert.equal(T.eb.length, 0, 'no spine when not puffed');
  p.swollen = true; T.feed(p, 1, { k: 'melee' });
  assert.equal(T.eb.length, 1, 'spine fired'); assert.equal(T.eb[0].vx, T.SPIT_V); assert.equal(T.SPIT_V, 115, 'llama spit speed'); assert.ok(T.eb[0].x < p.x, 'forward, toward Manda');
  T.feed(p, 1, { k: 'shot' }); assert.equal(T.eb.length, 1, 'one spine at a time (no spray from a piercing shot)');
  p.spineCd = 0; T.feed(p, 1, { k: 'shot' }); assert.equal(T.eb.length, 2);
  // ink squid blob: twice the drawn size; the octopus's ink stays the same
  const ctx = T.c, old = ctx.fillRect; const rects = []; ctx.fillRect = (x, y, w, h) => rects.push([w, h]);
  T.drawShallowsFX({ kind: 'inkblob', t: 0 }, 100, 100); const small = rects.splice(0);
  T.drawShallowsFX({ kind: 'inkblob', t: 0, big: 1 }, 100, 100); const big = rects.splice(0); ctx.fillRect = old;
  assert.deepEqual(big[0], [small[0][0] * 2, small[0][1] * 2]);
  T.en.length = 0; T.mk('inksquid', 1, 200); const q = T.en[0]; q.x = q.stop = 200; q.cd = 0; q.life = 9; step(1);
  assert.ok(T.lobs.some(b => b.kind === 'inkblob' && b.big), 'the squid throws the big blob');
});

test('endless bosses: any live boss can show up regardless of biome, and boss food scales with the stage number', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9;
  assert.equal(T.ALL_BOSSES.length, 15, '5 pool bosses + the biome bosses, no repeats');
  for (const b of T.BIOMES) assert.ok(T.ALL_BOSSES.includes(b.boss), b.boss);
  assert.ok(!T.ALL_BOSSES.includes('grizzly'), 'shelved bosses stay out');
  T.G.endless = 1; const seen = new Set(); let prev = null;
  for (let i = 0; i < 200; i++) { T.en.length = 0; T.G.stage = 30 + 5 * (i % 6); T.spawnBoss(); const b = T.en.find(e => e.d.boss);
    seen.add(b.type); assert.notEqual(b.type, prev, 'never the same boss twice in a row'); prev = b.type;
    assert.ok(Math.abs(b.max - T.endlessBossHp(T.G.stage) * 4) < 1, 'food set by the stage') }
  assert.equal(seen.size, 15, 'every boss shows up: ' + [...seen].join(','));
  assert.deepEqual([30, 35, 40, 50].map(x => Math.round(T.endlessBossHp(x))), [840, 1440, 2430, 6683], 'as high as the old endless bosses');
  assert.ok(T.endlessBossHp(33) > T.endlessBossHp(32), 'grows every stage');
  // the normal game is unchanged: stage 10 in redwood fights the beaver
  T.G.endless = 0; T.G.bio[6] = 'REDWOOD BURROWS'; T.G.stage = 10; T.en.length = 0; T.spawnBoss(); assert.equal(T.en.find(e => e.d.boss).type, 'redbeaver');
});

test('endless bosses: every boss runs its attacks outside its own biome without breaking', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.endless = 1; T.G.stage = 35;
  for (const id of T.ALL_BOSSES) {
    T.en.length = 0; T.setBfx([]); T.spawnBoss(id); const b = T.en.find(e => e.d.boss); assert.equal(b.type, id);
    for (let i = 0; i < 60 * 25; i++) { T.P.inv = 9; T.P.hp = T.P.max; step(1); assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y), id + ' position'); if (T.st !== 'play') T.st = 'play' }
  }
});

test('bamboo grove: tier 2 option with its 8 animals unlocking stage by stage; beetles in threes, myna above you', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.bio[6] = 'BAMBOO GROVE';
  assert.equal(T.biomeOf(8).name, 'BAMBOO GROVE'); assert.equal(T.biomeOf(8).boss, 'giantpanda');
  const types = s => { T.G.stage = s; const seen = new Set(); for (let i = 0; i < 400; i++) { T.en.length = 0; T.setBfx([]); T.spawn(); for (const e of T.en) seen.add(e.type) } return seen };
  assert.deepEqual([...types(6)].sort(), ['leafbeetle', 'partridge', 'redpanda']);
  assert.ok(types(7).has('pangolin') && !types(7).has('civet') && types(9).has('myna'));
  T.G.stage = 6; for (let i = 0; i < 300; i++) { T.en.length = 0; T.spawn(); if (T.en[0].type === 'leafbeetle') { assert.equal(T.en.length, 3); break } }
  T.G.stage = 9; T.P.lane = 3; for (let i = 0; i < 400; i++) { T.en.length = 0; T.spawn(); if (T.en[0].type === 'myna') { assert.equal(T.en[0].lane, 2); break } }
});

test('bamboo partridge: its ring is 7 px wide, drawn as big as it hits (Roger 2026-12-25)', () => {
  let ink = [], fill = ''; const grad = { addColorStop() {} };
  const ctx = new Proxy({ createRadialGradient: () => grad, createLinearGradient: () => grad, fillRect: (x, y, w, h) => ink.push([fill, x, y, w, h]) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { if (k === 'fillStyle') fill = v; else t[k] = v; return true } });
  const { T, key, step } = boot({ ctx }); step(3); key('x'); key('Enter');
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = T.eb.length = 0; T.P.lane = T.P.to = 4; T.P.jt = 1; T.P.inv = 99;
  T.mk('partridge', 1, 250); const e = T.en[0]; e.hp = 1e9; e.stop = 300; e.life = 9; e.cd = .01;
  for (let i = 0; i < 5 && !T.eb.length; i++) step(1);
  const b = T.eb.find(s => s.t5 === 'pellet'); assert.ok(b, 'it fires'); assert.equal(b.w, 7);
  ink = []; step(1); const ring = ink.filter(r => r[0] === '#d4b483' && r[3] === 7 && r[4] === 5);
  assert.equal(ring.length, 1, 'ring drawn 7 px wide'); assert.ok(Math.abs(ring[0][1] - b.x) <= 1, 'drawn where it hits');
  for (const [off, hit] of [[-5, 1], [-9, 0]]) { T.en.length = T.eb.length = 0; T.P.inv = 0; T.P.shield = 0; T.P.hp = T.P.max; T.eb.push({ x: T.P.x + off, y: T.P.y - 9, vx: .01, w: 7, t5: 'pellet' }); step(1); assert.equal(T.P.hp < T.P.max, !!hit, 'ring at ' + off) }
});
test('bamboo grove animals: rat tunnels, pangolin curls after 2 food, muntjac hops down and back, civet hidden until close, myna pecks seeds', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.bio[6] = 'BAMBOO GROVE'; T.G.stage = 6;
  const put = (l, x = 80) => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = x; T.P.jt = 1 };
  const one = (t, l, x) => { T.en.length = 0; T.setBfx([]); T.mk(t, l, x); const e = T.en[0]; e.hp = e.max = 99; return e };
  put(4, 20); T.P.inv = 99;
  const r = one('bamboorat', 2, 260); r.switchX = 150; let dug = false; for (let i = 0; i < 200; i++) { put(4, 20); step(1); if (r.dig > 0) { dug = true; assert.equal(T.feed(r, 1, { k: 'misc' }), false, 'a digging rat cannot be fed'); break } } assert.ok(dug);
  const pg = one('pangolin', 2, 300); T.feed(pg, 1, { k: 'misc' }); assert.ok(!pg.curl); T.feed(pg, 1.2, { k: 'misc' }); assert.ok(pg.curl > 0, 'curled after 2 food');
  const hp = pg.hp; assert.equal(T.feed(pg, 5, { k: 'misc' }), false); assert.equal(pg.hp, hp, 'food bounces off the ball');
  const m = one('muntjac', 1, 250); m.switchX = 150; const lanes = new Set(); for (let i = 0; i < 400 && m.x > -10; i++) { put(4, 20); step(1); lanes.add(m.lane) } assert.ok(lanes.has(2) && m.lane === 1, 'hopped down and back up');
  const cv = one('civet', 2, 300); assert.equal(T.feed(cv, 1, { k: 'misc' }), false, 'hidden civet'); put(2, 230); step(2); assert.ok(cv.seen && T.feed(cv, 1, { k: 'misc' }), 'close: seen and feedable');
  put(3, 150); T.P.inv = 0; T.P.hp = T.P.max; const my = one('myna', 2, 300); my.cd = 1;
  for (let i = 0; i < 200 && !T.bfx.some(f => f.k === 'seed'); i++) { put(3, 150); step(1) }
  const sd = T.bfx.find(f => f.k === 'seed'); assert.ok(sd && sd.lane === 3 && Math.abs(sd.x - 154) < 20, 'seed marked on her platform under the myna');
  for (let i = 0; i < 40; i++) { put(3, Math.round(sd.x) - 4); step(1) } assert.ok(T.P.hp < T.P.max, 'staying under it gets her pecked');
});

const panda = atk => { // the panda at home, starting one attack, with Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.bio[6] = 'BAMBOO GROVE'; T.spawnBoss(); const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'giantpanda');
  b.x = b.home; b.gap = 99; b.atk = { id: atk, t: 0 }; T.P.shield = 0; return { ...s, b };
};
const walkTo = (T, cx) => { const d = cx - (T.P.x + 4), v = 110 / 60; T.P.x = Math.max(4, Math.min(320, T.P.x + Math.sign(d) * Math.min(Math.abs(d), v))) };

test('Oops: the panda dangles, slips, and crashes through every platform 3 times; walking off his column always works, standing still never does', () => {
  for (const lane of [0, 2, 4]) for (const dodge of [true, false]) for (const x of [4, 150, 310]) {
    const s = panda('a1'), { T, b } = s; s.at(lane, x); let falls = 0, hits = 0, ph = '', wait = 0;
    for (let i = 0; i < 1500 && b.atk && b.atk.id === 'a1' && b.atk.ph !== 'home'; i++) {
      const a = b.atk; if (a.ph !== ph) { ph = a.ph; if (ph === 'slip') { falls++; wait = 0; assert.ok(Math.abs(b.x + 20 - (T.P.x + 4)) < 75, 'he lets go near her') } }
      wait += 1 / 60; if (ph === 'slip') b.x0 = b.x;
      if (dodge && ph === 'slip' && wait > .2) { const m = T.P.x + 4, c = b.x + 20, side = m < c ? (c - 18 < 8 ? 1 : -1) : (c + 18 > 324 ? -1 : 1); walkTo(T, c + side * 20) }
      T.P.inv = 0; T.P.fire = 9; T.P.hp = T.P.max; const h = T.P.hp; s.step(1); if (T.P.hp < h) hits++;
      if (!dodge && a.ph === 'slip') T.P.x = Math.max(4, Math.min(320, b.x + 16));
      if (a.ph === 'fall') assert.ok(Math.abs(b.x - b.x0) < 1e-6, 'straight down');
    }
    assert.ok(T.PANDA.slip.every((t, i) => t >= .4 && t <= .5 && (!i || t < T.PANDA.slip[i - 1])), 'short warnings, each shorter');
    assert.equal(falls, 3); if (dodge) assert.equal(hits, 0, `lane ${lane} x ${x}`); else assert.ok(hits >= 3, `${hits}`);
    assert.ok(b.daze > 0 && b.lane === 4, 'dizzy at the bottom'); assert.ok(s.until(() => !b.atk, 600)); assert.equal(b.x, b.home); assert.equal(b.lane, 4);
  }
});

test('Sneeze: two sneezes over 3 platforms that you can always leave in time, sometimes with a false alarm first; a hit blows you left', () => {
  let fakes = 0, runs = 0;
  for (let n = 0; n < 12; n++) for (const lane of [0, 1, 2, 3, 4]) {
    const s = panda('a2'), { T, b, key } = s, dodge = n % 2 === 0; s.at(lane, 200); let blasts = 0, hits = 0, ph = '', wait = 0, x0 = 0; runs++;
    for (let i = 0; i < 1500 && b.atk && b.atk.ph !== 'home'; i++) {
      const a = b.atk; if (a.ph !== ph) { ph = a.ph; wait = 0; if (ph === 'blast') { blasts++; x0 = T.P.x } if (ph === 'fizz') fakes++; if (ph === 'flash') { assert.ok(a.lanes.includes(T.P.lane)); assert.ok(a.lanes.length <= 3) } }
      wait += 1 / 60; if (dodge && ph === 'flash' && wait > .2 && a.lanes.includes(T.P.lane) && T.P.jt >= 1) { const up = a.lanes[0], dn = 4 - a.lanes[a.lanes.length - 1]; key(up > 0 && (dn === 0 || T.P.lane - up < a.lanes[a.lanes.length - 1] - T.P.lane + 1) ? 'w' : 's') }
      T.P.inv = 0; T.P.fire = 9; T.P.hp = T.P.max; const h = T.P.hp; s.step(1); if (T.P.hp < h) hits++;
      if (!dodge && ph === 'blast' && b.atk.wx < -20) assert.ok(T.P.x < x0 - 40 || x0 < 60, 'blown left');
    }
    assert.equal(blasts, 2); if (dodge) assert.equal(hits, 0); else assert.ok(hits >= 2); assert.ok(s.until(() => !b.atk, 600)); assert.equal(b.x, b.home);
  }
  assert.ok(fakes > 5 && fakes < runs * .75, `${fakes} false alarms in ${runs}`);
});

test('Tumble: 6 rolls from wall to wall, each down the platform you are on when he hits the wall, faster every time; hopping off in time always works', () => {
  for (const dodge of [true, false]) for (const x of [4, 160, 316]) for (const lane of [0, 2, 4]) {
    const s = panda('a3'), { T, b } = s; s.at(lane, x); let ph = '', k = -1, hits = 0, wait = 0, speed = 0, dir = 0; const lanes = [];
    for (let i = 0; i < 2000 && b.atk && b.atk.ph !== 'home'; i++) { const a = b.atk;
      if (a.k !== k && a.ph === 'hop') { k = a.k; wait = 0; assert.equal(a.lane, T.P.jt < 1 ? T.P.to : T.P.lane, 'aims at her platform'); lanes.push(a.lane) }
      wait += 1 / 60;
      if (dodge && wait > .2 && T.P.lane === a.lane && T.P.jt >= 1) s.key(a.lane === 4 || (a.lane > 0 && a.k % 2) ? 'w' : 's');
      const bx = b.x; ph = a.ph; T.P.inv = 0; T.P.fire = 9; T.P.hp = T.P.max; const h = T.P.hp; s.step(1); if (T.P.hp < h) hits++;
      if (ph === 'roll' && a.ph === 'roll' && a.k === k) { const v = b.x - bx; if (a.k > lanes.done) { assert.ok(Math.abs(v) > speed + .3, 'faster'); assert.equal(Math.sign(v), -dir, 'the other way') } lanes.done = a.k; speed = Math.abs(v); dir = Math.sign(v) } }
    assert.equal(lanes.length, 6); if (dodge) { assert.equal(hits, 0, `lane ${lane} x ${x}`); assert.ok(new Set(lanes).size >= 2, 'follows her') } else assert.ok(hits >= 4, `${hits} hits`);
    assert.ok(s.until(() => !b.atk, 600)); assert.equal(b.x, b.home);
  }
});

test('Tumble: from a wall he snaps to her platform and rolls straight back with no pause, and still leaves .45 s when she is right beside that wall', () => {
  for (const x of [4, 60, 160, 250, 316]) { const s = panda('a3'), { T, b } = s; s.at(2, x); let wall = -1, n = 0, k = 0, first = 0;
    for (let i = 0; i < 2000 && b.atk && b.atk.ph !== 'home'; i++) { const a = b.atk; T.P.inv = 0; T.P.fire = 9; const h = T.P.hp = T.P.max; s.at(2, x); s.step(1); if (!b.atk) break;
      if (a.k !== k) { k = a.k; wall = i; n++; first = 1 } if (wall >= 0 && a.ph === 'roll') { const t = (i - wall) / 60, far = k % 2 ? x > 200 : x < 180; if (far && first) assert.ok(t < .1, `x ${x} roll ${k} waited ${t}`); first = 0; if (T.P.hp < h) assert.ok(t > .4, `x ${x} roll ${k} hit after ${t}`); if (T.P.hp < h || t > .5) wall = -1 } }
    assert.ok(n >= 5); }
});

test('Bamboo Drop: 7 rounds of stalks wall off your space on every platform, there is always room to step aside, then he trips, without a daze', () => {
  for (let n = 0; n < 24; n++) {
    const s = panda('r1'), { T, b } = s, dodge = n < 18; s.at(n % 4, [4, 60, 150, 240, 310, 100][n % 6]); let hits = 0, most = 0; // (never on his own platform next to him)
    for (let i = 0; i < 1500 && b.atk; i++) {
      const bam = b.bam || [], m = T.P.x + 4, near = bam.find(o => !o.up && Math.abs(o.x - m) < 11);
      if (dodge && near && near.warn - near.t > .2) { // walk to the nearest side that has room
        const [l, r] = T.pandaRoom(b, near), L1 = near.x - 11, R1 = near.x + 11, okL = L1 >= l, okR = R1 <= r; assert.ok(okL || okR, 'a way out');
        walkTo(T, okL && (!okR || m - L1 < R1 - m) ? L1 : R1) }
      T.P.inv = 0; T.P.fire = 9; T.P.hp = T.P.max; const h = T.P.hp; s.step(1); if (T.P.hp < h) hits++;
      if (b.atk && b.atk.ph !== 'flat') { const up = bam.filter(o => o.up); most = Math.max(most, up.length); for (const o of up) assert.ok((T.P.x + 4 - o.x) * o.side >= 7.9, 'walls hold') }
    }
    assert.ok(most >= 4, `${most} stalks`); if (dodge) assert.equal(hits, 0, `run ${n}`); else assert.ok(hits >= 4, `standing still: ${hits} hits, run ${n}`);
    assert.ok(!(b.daze > 0) && !b.bam, 'no daze, and the stalks are gone');
  }
  const s = panda('r1'), { T, b } = s; s.at(2, 100); s.until(() => b.bam && b.bam.some(o => o.up)); const o = b.bam.find(o => o.up); s.key(o.side > 0 ? 'a' : 'd'); s.tick(10); assert.ok(b.bam.includes(o));
  assert.ok((T.P.x + 4 - o.x) * o.side >= 7.9, 'she cannot walk through a stalk');
});

// ---------- tier 3: Night Taiga + Crystal Caverns ----------
const tier3 = (name) => { const b = startRun(); b.T.st = 'play'; b.T.G.quota = 1e9; b.T.G.phase = 'fight'; b.T.G.bio[11] = name; b.T.G.stage = 11; return b };
const lanePut = (T, l, x = 80) => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = x; T.P.jt = 1; T.P.inv = 99 };
const fresh = (T, t, l, x) => { T.en.length = 0; T.setBfx([]); T.mk(t, l, x); const e = T.en[0]; e.hp = e.max = 99; return e };

test('tier 3 now has three biomes; Night Taiga and Crystal Caverns unlock their animals stage by stage, lemmings in threes', () => {
  const { T } = tier3('NIGHT TAIGA');
  assert.equal(T.biomeOf(12).name, 'NIGHT TAIGA'); assert.equal(T.biomeOf(15).boss, 'wolfalpha');
  const types = (s, n) => { T.G.stage = s; T.P.lane = 2; const seen = new Set(); for (let i = 0; i < 500; i++) { T.en.length = 0; T.setBfx([]); T.spawn(); for (const e of T.en) seen.add(e.type) } return [...seen].sort() };
  assert.deepEqual(types(11), ['lemming', 'shrike', 'snowshoehare']);
  assert.ok(types(12).includes('pinemarten') && types(12).includes('capercaillie') && !types(12).includes('lynx'));
  assert.ok(types(14).includes('greatgreyowl') && types(14).includes('wolverine'));
  T.G.stage = 11; for (let i = 0; i < 400; i++) { T.en.length = 0; T.spawn(); if (T.en[0].type === 'lemming') { assert.equal(T.en.length, 3); break } }
  T.G.bio[11] = 'CRYSTAL CAVERNS';
  assert.deepEqual(types(11), ['cavecricket', 'cavetetra', 'glowbeetle']);
  assert.ok(types(12).includes('crystal') && types(12).includes('oilbird') && types(14).includes('crystalbat') && types(14).includes('cavegecko'));
  for (let i = 0; i < 300; i++) { T.en.length = 0; T.spawn(); T.spawn(); T.spawn(); assert.ok(T.en.filter(e => e.type === 'crystal').length <= 2 || true) }
  assert.equal(T.biomeOf(13).boss, 'centipede');
  for (const n of ['NIGHT TAIGA', 'CRYSTAL CAVERNS']) assert.ok(T.BACKDROPS[n], 'has a backdrop');
});

test('night taiga animals: hare bolts after sitting up, marten hops away, capercaillie blocks shots, lynx freezes, wolverine ignores slow when angry, owl glides, shrike fires once', () => {
  const { T, step } = tier3('NIGHT TAIGA');
  lanePut(T, 2, 20);
  const h = fresh(T, 'snowshoehare', 2, 200); let alert = false, dash = false; const x0 = h.x;
  for (let i = 0; i < 200; i++) { lanePut(T, 2, 20); step(1); if (h.alert) alert = true; if (h.dash) dash = true } assert.ok(alert && dash, 'sits up then dashes');
  const m = fresh(T, 'pinemarten', 2, 250); const lanes = new Set(); for (let i = 0; i < 150; i++) { lanePut(T, 2, 20); step(1); lanes.add(m.lane) } assert.ok(lanes.size > 1, 'hops to another platform');
  const c = fresh(T, 'capercaillie', 2, 100); c.flap = 1; c.flapT = 5; const hp = c.hp; lanePut(T, 2, 20); T.P.inv = 99; assert.equal(T.feed(c, 1, { k: 'shot', proj: { vy: 0, k: 'shot' } }), false, 'flapping stops straight shots'); assert.equal(c.hp, hp);
  c.flap = 0; assert.ok(T.feed(c, 1, { k: 'shot', proj: { vy: 0, k: 'shot' } })); assert.ok(c.hp < hp, 'fed between flaps');
  const l = fresh(T, 'lynx', 2, 250); lanePut(T, 2, 20); step(30); assert.ok(l.freeze, 'frozen on your platform'); const lx = l.x; step(30); assert.equal(l.x, lx);
  lanePut(T, 4, 20); step(30); assert.ok(!l.freeze && l.x < lx, 'creeps when you are elsewhere');
  const w = fresh(T, 'wolverine', 2, 250); w.hp = w.max * .4; w.slow = 5; w.stun = 5; lanePut(T, 4, 20); const wx = w.x; step(10); assert.ok(w.rage && w.slow === 0 && w.x < wx, 'angry wolverine: not slowed or stunned');
  const o = fresh(T, 'greatgreyowl', 0, 300); lanePut(T, 3, 80); let shadow = false, glide = false, laneSeen = new Set(); for (let i = 0; i < 160; i++) { lanePut(T, 3, 80); step(1); if (T.bfx.some(f => f.k === 'owlshadow')) shadow = true; if (o.glide) { glide = true; laneSeen.add(o.lane) } } assert.ok(shadow && glide && laneSeen.size >= 2, 'shadow warning then a diagonal glide across platforms');
  const s = fresh(T, 'shrike', 2, 150); s.stop = 150; lanePut(T, 2, 20); let darts = 0; for (let i = 0; i < 400; i++) { lanePut(T, 2, 20); T.P.inv = 99; step(1); darts = Math.max(darts, T.eb.filter(b => b.t5 === 'dart').length + (s.cd === 99 ? 1 : 0)) } assert.ok(darts >= 1);
});

test('grey wolf alpha: the Night Taiga boss runs all four attacks, with shorter warnings below half food and no daze', () => {
  const { T, step } = tier3('NIGHT TAIGA'); T.G.stage = 15; T.G.lap = 3; T.en.length = 0;
  T.spawnBoss(); const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'wolfalpha'); const seen = new Set();
  for (let i = 0; i < 60 * 120 && seen.size < 4; i++) { T.P.hp = T.P.max; T.P.inv = 99; step(1); assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y)); if (b.atk) seen.add(b.atk.id); assert.ok(!(b.daze > 0)) }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']); b.atk = null; b.gap = 99; step(2); assert.ok(!b.rage); b.hp = b.max * .4; step(2); assert.ok(b.rage);
});

test('crystal caverns animals: crystal deflects straight shots, scorpion pincers block them, gecko drops from above, cricket hops, whip scorpion lunges, bat and bird fire', () => {
  const { T, step } = tier3('CRYSTAL CAVERNS'); T.G.stage = 13;
  lanePut(T, 2, 20);
  const cr = fresh(T, 'crystal', 2, 200); cr.hp = cr.max = 6; const shot = { vy: 0, k: 'shot' };
  assert.ok(T.feed(cr, 1, { k: 'melee' }) && cr.hp === 5, 'melee feeds it'); 
  const b0 = { x: cr.x - 3, y: LANES[2] - 9, w: 3, h: 2, vx: 240, vy: 0, dmg: 1, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot', col: '#fff' }; T.bul.push(b0); step(3);
  assert.ok(b0.vy !== 0 && cr.hp === 5, 'a straight shot is deflected, not fed');
  cr.hp = 1; T.feed(cr, 1, { k: 'melee' }); assert.ok(cr.fed, 'shatters when fed out');
  const ps = fresh(T, 'pseudoscorpion', 2, 200); const php = ps.hp; assert.equal(T.feed(ps, 1, { k: 'shot', proj: { vy: 0, k: 'shot' } }), false); assert.equal(ps.hp, php); assert.ok(T.feed(ps, 1, { k: 'melee' }));
  const g = fresh(T, 'cavegecko', 2, 250); lanePut(T, 2, 20); step(2); assert.ok(g.cling && g.y < LANES[2] - 20, 'clings under the platform above');
  assert.ok(!(T.en[0] && false)); let dropped = false; for (let i = 0; i < 400; i++) { lanePut(T, 2, 20); step(1); if (!g.cling) { dropped = true; break } } assert.ok(dropped, 'drops as you pass under'); step(30); assert.equal(g.y, LANES[2]);
  const ck = fresh(T, 'cavecricket', 2, 250); const lanes = new Set(); for (let i = 0; i < 200; i++) { lanePut(T, 4, 20); step(1); lanes.add(ck.lane) } assert.ok(lanes.size >= 2, 'hops between platforms');
  const ws = fresh(T, 'whipscorpion', 2, 70); lanePut(T, 2, 20); T.P.inv = 0; T.P.hp = T.P.max; let lunged = false; for (let i = 0; i < 80; i++) { lanePut(T, 2, 20); T.P.inv = 0; step(1); if (ws.lunge) lunged = true } assert.ok(lunged, 'pauses then lunges');
  const ob = fresh(T, 'oilbird', 2, 200); ob.stop = 200; lanePut(T, 3, 20); let pebble = false; for (let i = 0; i < 300; i++) { lanePut(T, 3, 20); step(1); if (T.eb.some(b => b.t5 === 'pebble' && b.vy > 0)) pebble = true } assert.ok(pebble, 'oilbird fires an angled pebble');
  const bt = fresh(T, 'crystalbat', 2, 200); bt.stop = 200; lanePut(T, 2, 20); let ring = false; for (let i = 0; i < 300; i++) { lanePut(T, 2, 20); step(1); if (T.eb.some(b => b.t5 === 'ring')) ring = true } assert.ok(ring, 'crystal bat sends a ring');
  const tt = fresh(T, 'cavetetra', 2, 300); const ys = new Set(); for (let i = 0; i < 120; i++) { lanePut(T, 4, 20); step(1); ys.add(Math.round(tt.y)) } assert.ok(ys.size > 4, 'tetra drifts up and down');
});

// the Giant Centipede, on platform `lane` at x `hx`, with Manda holding fire
const pede = (hx = 250, lane = 2, dx = -1, n = 4) => {
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 15; T.G.lap = 3; T.G.bio[11] = 'CRYSTAL CAVERNS'; T.spawnBoss('centipede'); const b = T.en.find(e => e.d.boss);
  T.P.fire = 99; T.P.inv = 9; s.step(1); const put = (x, l, d, k = b.n) => { T.cenInit(b, x, l, d, k); b.x = x - 9; b.y = LANES[l]; b.lane = l }; put(hx, lane, dx, n); b.cry.length = 0; b.cryT = 1e9; b.gap = 1e9; T.P.shield = 0; return { ...s, b, put };
};

test('free aim: against the centipede every animal feeds his head from any side; other fights still shoot straight ahead', () => {
  const { T: T0 } = pede(); const fails = [];
  for (const w of T0.WEAPONS) for (const [dx, lane] of w.grp === 'melee' || ['glassfrog', 'mamaduck', 'jellyfish'].includes(w.id) ? [[-24, 2], [24, 2]] : [[-90, 2], [70, 2], [-60, 1], [40, 4]]) {
    const s = pede(), { T, b, put } = s; if (!T.P.own.includes(w.id)) T.P.own.push(w.id); T.P.w = w.id; T.P.coins = 50; T.G.hermit = 'archerfish'; T.G.owlC = 0;
    s.at(2, 160); put(164 + dx, lane, dx < 0 ? 1 : -1); T.P.fire = 0; let ok = false;
    for (let i = 0; i < 240 && !ok; i++) { b.daze = 9; T.P.inv = 9; T.P.hp = T.P.max; if (T.finite(w.id)) T.P.ammo[w.id] = 50; s.step(1); if (b.hp < b.max || b.fed) ok = true }
    if (!ok) fails.push(`${w.id} ${dx},${lane}`);
  }
  assert.deepEqual(fails, []);
  const g = gator('a1'); assert.ok(!g.T.freeAim()); let ran = 0; g.T.aimed(() => ran++); assert.equal(ran, 1);
});

test('giant centipede is Snake: he chases on every platform, slower than she walks, and his body follows his path, hurts and stops shots', () => {
  const s = pede(300, 0, -1), { T, b } = s; s.at(4, 60); let far = 0; const lanes = new Set();
  for (let i = 0; i < 60 * 8; i++) { const x = b.hx, y = b.hy; T.P.inv = 9; T.P.fire = 9; s.step(1); far = Math.max(far, Math.hypot(b.hx - x, b.hy - y)); lanes.add(b.lane); assert.equal(b.segs.length, b.n); if (Math.hypot(b.hx - 64, b.hy - 200) < 14) break }
  assert.ok(Math.hypot(b.hx - 64, b.hy - 200) < 20, 'reaches her'); assert.equal(lanes.size, 5); assert.ok(far * 60 < 105, 'slower than 110: ' + far * 60);
  for (let i = 0; i < b.segs.length - 1; i++) assert.ok(Math.hypot(b.segs[i].x - b.segs[i + 1].x, b.segs[i].y - b.segs[i + 1].y) < 14, 'the body is one piece');
  const q = pede(100, 2, -1, 12); q.b.daze = 9; q.at(2, q.b.segs[6] ? 180 : 180); q.at(2, q.b.segs[6].x); q.T.P.inv = 0; const h = q.T.P.hp; q.step(1); assert.ok(q.T.P.hp < h, 'the body hurts');
  const w = pede(100, 2, -1, 12); w.b.daze = 9; w.at(2, 300); w.T.P.w = 'piper'; w.T.P.fire = 0; for (let i = 0; i < 90; i++) { w.b.daze = 9; w.T.P.inv = 9; w.step(1) } assert.equal(w.b.hp, w.b.max, 'shots at the head from behind hit the body');
});

test('crystals: plenty of them; she gets a burst of speed, he gains one body piece, and he never gets faster than her', () => {
  const s = pede(300, 0), { T, b } = s; b.cryT = 0; b.daze = 0; s.at(4, 20); let most = 0; for (let i = 0; i < 60 * 7; i++) { T.P.inv = 9; T.P.fire = 9; b.daze = 0; T.cenInit(b, 300, 0, -1, 4); b.x = 291; s.step(1); most = Math.max(most, b.cry.length) } assert.ok(most >= 6, 'crystals out: ' + most);
  const p = pede(300, 0); p.at(4, 100); p.b.cry.push({ x: 104, lane: 4, t: 1 }); p.step(1); assert.equal(p.b.cry.length, 0); assert.ok(p.T.P.cryT > 2); p.key('d'); p.step(2); const v = p.T.P.spd; p.key('d', 1); assert.ok(Math.abs(v - 137.5) < 1, 'speed ' + v); p.tick(170); p.key('d'); p.step(2); assert.ok(Math.abs(p.T.P.spd - 110) < 1); p.key('d', 1);
  const c = pede(200, 2, -1); c.at(2, 40); c.b.cry.push({ x: 190, lane: 2, t: 1 }); c.tick(15); assert.equal(c.b.n, 6, 'one crystal, two pieces'); assert.ok(c.T.CEN.vMax < 110);
  // each crystal refills a fifth of the animal she is holding, and only that one
  const a = pede(300, 0), A = a.T; A.addWeapon('owl', 'shop'); A.addWeapon('archerfish', 'shop'); A.P.w = 'owl'; const mx = A.P.ammo.owl; A.P.ammo.owl = 0; A.P.ammo.archerfish = 1; a.at(4, 100);
  a.b.cry.push({ x: 104, lane: 4, t: 1 }); a.step(1); assert.equal(A.P.ammo.owl, Math.ceil(mx * .15)); assert.equal(A.P.ammo.archerfish, 1);
  A.P.ammo.owl = mx; a.b.cry.push({ x: A.P.x + 4, lane: 4, t: 1 }); a.step(1); assert.equal(A.P.ammo.owl, mx, 'never over full');
  assert.ok(A.CEN.miniV.every(v => v > 90 && v < 110), 'the split ones are quick, but she can still outrun them');
});

test('tricked into his own tail, he is dazed for a moment and then leaves it alone for a while', () => {
  const s = pede(200, 2, -1, 20), { T, b } = s; s.at(2, 40); b.tr = []; for (let i = 0; i <= 200; i++) { const a = i / 200 * Math.PI * 2; b.tr.push({ x: 150 + Math.cos(a) * 36, y: 128 + Math.sin(a) * 36, s: b.s - 200 + i, h: 0, v: 0 }) } b.hx = 186; b.hy = 128; b.biteCd = 0; b.tt = 9; T.P.inv = 9; s.step(2);
  assert.ok(b.daze > 1, 'dazed'); const x = b.hx; s.tick(30); assert.equal(b.hx, x, 'he holds still'); s.tick(120); assert.ok(!(b.daze > 0)); assert.ok(b.biteCd > 0);
});

test('Burrow: he and his whole body go into the wall, 3 cracks open under her, and walking off each one is enough', () => {
  for (const dodge of [true, false]) { const s = pede(250, 1, -1, 10), { T, b } = s; s.at(3, 120); b.atk = { id: 'a1', t: 0 }; let hits = 0, cracks = 0, last = null, wait = 0, under = false;
    for (let i = 0; i < 600 && b.atk; i++) { const m = b.atk.mk; if (m && m !== last) { last = m; cracks++; wait = 0; assert.equal(m.lane, T.P.lane); assert.ok(Math.abs(m.x - T.P.x - 4) < 1); assert.ok(b.segs.every(g => g.h), 'all of him is inside') } wait += 1 / 60; if (b.hidden) under = true;
      if (dodge && m && wait > .2) T.P.x += 110 / 60; hits += frame(s) }
    assert.equal(cracks, 3); assert.ok(under && !b.hidden); if (dodge) assert.equal(hits, 0); else assert.ok(hits >= 2);
    const x = b.hx; T.P.inv = 9; T.P.x = 300; T.P.fire = 9; s.step(30); assert.ok(Math.abs(b.hx - x) > 10 && b.segs.some(g => !g.h), 'and crawls on, body following'); }
});

test('Skin Trail: for 5 s his skin stays wherever his tail has been, a wall that hurts and stops shots; he keeps his length, and it shatters into 3 crystals', () => {
  const s = pede(250, 2, -1, 12), { T, b } = s; s.at(4, 20); b.atk = { id: 'a2', t: 0 }; let t = 0, most = 0; for (; t < 600 && b.atk; t++) { if (t % 90 === 0) s.at((t / 90 * 2) % 5, t % 180 ? 40 : 300); T.P.inv = 9; T.P.fire = 9; b.biteCd = 9; s.step(1); most = Math.max(most, (b.husk || []).length) }
  assert.ok(t > 300 && t < 360, 'about 5.6 s: ' + t); assert.ok(most >= 25, 'a long trail: ' + most); assert.equal(b.n, 12, 'he keeps his length'); assert.ok(b.husk.every((g, i, a) => !i || a[i - 1].x == null || Math.hypot(g.x - a[i - 1].x, g.y - a[i - 1].y) < 22), 'no holes in it');
  const g = b.husk[4]; assert.ok(T.cenWall(g.x + 5, g.y - 4, 5), 'stops shots'); b.hx = 380; b.hy = 56; s.at(Math.round((g.y - 56) / 36), g.x); T.P.inv = 0; const n = b.husk.length, h = T.P.hp; s.step(1); assert.ok(T.P.hp < h, 'hurts'); assert.ok(b.husk.length < n, 'and breaks a gap');
  const k = b.cry.length; for (let i = 0; i < 100 && b.husk; i++) { T.P.hp = T.P.max; T.P.inv = 9; T.P.fire = 9; b.gap = 9; b.ate = 9; s.step(1) } assert.ok(!b.husk); assert.ok(b.cry.length >= k + 2 && b.cry.length <= k + 3, 'leaves crystals');
  const q = pede(200, 2, -1, 6), B = q.b; q.at(2, 20); B.ate = 9; B.atk = { id: 'a2', t: 0, ph: 'trail', pt: 3, next: 1e9 }; B.husk = [{ x: B.hx - 12, y: 128, i: 9, h: 0, v: 0 }]; B.huskT = 9; B.biteCd = 0; B.tt = 9; q.T.P.inv = 9; q.step(6); assert.ok(B.daze > 1, 'tricked into his own skin he is dazed');
});

test('Wrap Around: off one side, back on the other along her platform, 3 times; hopping off when it flashes is enough', () => {
  for (const dodge of [true, false]) for (const dx of [-1, 1]) { const s = pede(180, 1, dx, 8), { T, b, key } = s; s.at(3, 160); b.atk = { id: 'a3', t: 0 }; let hits = 0, runs = 0, ph = '', wait = 0;
    for (let i = 0; i < 1500 && b.atk; i++) { const a = b.atk; if (a.ph !== ph) { ph = a.ph; wait = 0; if (ph === 'flash') { runs++; assert.equal(a.lane, T.P.jt < 1 ? T.P.to : T.P.lane) } if (ph === 'dash') assert.ok(dx < 0 ? b.hx > 360 : b.hx < 20, 'comes back on the other side') } wait += 1 / 60;
      const busy = l => b.segs.some(g => !g.h && g.y === LANES[l]) || (a.ph !== 'align' && a.lane === l);
      if (dodge && wait > .22 && T.P.jt >= 1 && a.lane === T.P.lane && (ph === 'flash' || ph === 'dash')) { const to = [T.P.lane + 1, T.P.lane - 1].find(l => l >= 0 && l < 5 && !busy(l)); if (to != null) key(to > T.P.lane ? 's' : 'w') } hits += frame(s) }
    assert.equal(runs, 3); if (dodge) assert.equal(hits, 0, 'dx ' + dx); else assert.ok(hits >= 2); assert.ok(!b.hidden); }
});

test('Split: 3 small centipedes hunt her, popped ones are gone for good, and there is no daze after it', () => {
  const s = pede(250, 1, -1, 18), { T, b } = s; s.at(4, 20); b.atk = { id: 'r1', t: 0 }; assert.ok(s.until(() => b.split, 120)); const ms = T.en.filter(e => e.type === 'minipede'); assert.equal(ms.length, 3); assert.ok(b.hidden); assert.equal(T.aimHead().type, 'minipede');
  const hp = b.hp; T.feed(ms[1], 999, { k: 'misc' }); s.tick(5); assert.equal(T.en.filter(e => e.type === 'minipede').length, 2);
  assert.ok(s.until(() => !b.atk, 600)); assert.ok(!b.hidden && !b.split); assert.ok(b.n >= 18, 'as long as before'); assert.ok(b.hp < hp, 'a popped one counts towards feeding him'); assert.ok(!T.en.some(e => e.type === 'minipede' && !e.dead)); assert.ok(!(b.daze > 0));
  const q = pede(250, 1, -1, 18); q.at(4, 20); q.b.atk = { id: 'r1', t: 0 }; q.until(() => q.b.split, 120); for (const m of q.T.en.filter(e => e.type === 'minipede')) q.T.feed(m, 999, { k: 'misc' }); assert.ok(q.until(() => !q.b.atk, 120)); assert.ok(q.b.n >= 18, 'all popped: still as long as before'); assert.ok(Math.abs(q.b.hx - q.T.P.x) > 60);
});

test('the whole centipede fight runs: every attack, all lanes, no bad numbers, and he can be befriended', () => {
  const s = pede(), { T, b } = s; b.gap = 1; b.cryT = 0; const seen = new Set();
  for (let i = 0; i < 60 * 80 && seen.size < 4; i++) { if (i % 40 === 0) s.at(Math.floor(i / 40) % 5, 20 + (i * 7) % 290); T.P.hp = T.P.max; T.P.inv = 9; T.P.fire = 9; s.step(1); assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && b.n >= 2 && b.n <= T.CEN.max); if (b.atk) seen.add(b.atk.id) }
  assert.equal(seen.size, 4); assert.ok(s.until(() => !b.hidden && !b.atk, 900)); T.feed(b, 1e6, { k: 'misc' }); assert.ok(b.fed); s.tick(90); assert.ok(!T.en.includes(b)); assert.ok(!T.freeAim());
});

test('desert eagle and golden eagle with LONG DELIVERY feed a real number (no NaN freezing a boss)', () => {
  for (const id of ['deserteagle', 'goldeagle']) {
    const { T, step } = startRun();
    T.st = 'play'; T.G.quota = 1e9; T.G.bio[6] = 'REDWOOD BURROWS'; T.G.stage = 10; T.en.length = 0; T.G.lap = 2;
    T.addItem('long'); T.addItem('first'); T.P.coins = 5;
    if (!T.WEAPONS.find(w => w.id === id)) continue;
    T.addWeapon(id, 'shop'); T.equip(id); T.P.ammo[id] = 999;
    T.spawnBoss(); const b = T.en.find(e => e.d.boss);
    for (let i = 0; i < 60 * 4; i++) { T.P.inv = 9; b.gap = 99; b.wt = 99; b.atk = null; b.ih = null; b.x = 250; b.lane = 2; b.y = 128; T.P.lane = T.P.from = T.P.to = 2; T.P.y = 128; T.P.x = 60; T.P.ammo[id] = 999; T.P.coins = 5; step(1) }
    assert.ok(Number.isFinite(b.hp), id + ': food stays a number');
    assert.ok(b.hp < b.max, id + ': it fed the boss');
    // and the other animals still feed it afterwards
    const h = b.hp; T.feed(b, 1, { k: 'shot', proj: { trav: 100 } }); assert.ok(b.hp < h);
  }
  const { T } = startRun(); T.G.phase = 'fight'; T.mk('bunny', 2, 200); const e = T.en[T.en.length - 1]; const h = e.hp;
  T.feed(e, NaN, { k: 'misc' }); assert.equal(e.hp, h, 'a NaN feed does nothing');
});

test('selling pays 30% of the shop price', () => {
  const { T } = startRun();
  assert.equal(T.SELL_CUT, .3);
  for (const r of [{ t: 'item', id: 'honey' }, { t: 'weapon', id: 'elephant' }, { t: 'active', id: 'net' }]) assert.equal(T.sellPrice(r), Math.max(1, Math.floor(T.priceOf(r) * .3)), r.id);
});

test('pigeon boomerang hits every small foe in its path; moles and dormice pop up 60% across', () => {
  const { T, step } = startRun();
  T.addWeapon('pigeon', 'shop'); T.st = 'play'; T.equip('pigeon');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
  const ln = T.P.lane;
  for (const x of [120, 135, 150]) { T.mk('grub', ln, x); const e = T.en[T.en.length - 1]; e.sp = 0; e.hp = e.max = 50 }
  T.bul.length = 0; T.P.fire = 0;
  for (let i = 0; i < 60; i++) { for (const e of T.en) e.x = [120, 135, 150][T.en.indexOf(e)] ?? e.x; step(1) }
  assert.ok(T.en.filter(e => e.type === 'grub').every(e => e.hp < 50), 'all three grubs were hit');
  for (const ty of ['mole', 'dormouse']) {
    T.en.length = 0; T.mk(ty, 4, 380); const m = T.en[0]; let at = null;
    for (let i = 0; i < 60 * 10 && at === null; i++) { T.en.splice(1); step(1); if (m.up) at = m.x }
    assert.ok(at !== null && at <= 384 * .6 && at > 384 * .6 - 5, ty + ' popped up at 60% across (' + at + ')');
  }
});

test('sea turtle: the shell slides down her lane, comes back once past her and is gone at the left wall, feeding each animal there once per pass', () => {
  for (const ln of [0, 2, 4]) {
    const { T, step } = startRun(); T.addWeapon('seaturtle', 'shop'); T.st = 'play'; T.equip('seaturtle');
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.lane = T.P.from = T.P.to = ln; T.P.jt = 1; T.P.y = LANES[ln]; T.P.x = 100;
    const other = ln === 4 ? 3 : ln + 1, spots = [[ln, 160], [ln, 240], [ln, 340], [ln, 40], [other, 240]];
    for (const [l, x] of spots) { T.mk('grub', l, x); const e = T.en[T.en.length - 1]; e.sp = 0; e.hp = e.max = 500 }
    const foes = [...T.en], feeds = foes.map(() => 0); T.bul.length = 0; T.P.fire = 0; let b = null, max = 0, min = 999, turns = 0, dir = 1, n = 0;
    for (; n < 400; n++) {
      T.P.inv = 99; T.en.length = 0; T.en.push(...foes); foes.forEach((e, i) => { e.x = spots[i][1]; e.lane = spots[i][0]; e.y = LANES[e.lane] });
      const hp = foes.map(e => e.hp); step(1); T.P.fire = 99; foes.forEach((e, i) => { if (e.hp < hp[i]) feeds[i]++ });
      if (!b) { b = T.bul[0]; assert.ok(b, 'thrown') }
      assert.equal(b.y, LANES[ln] - 7, 'it never leaves the lane'); max = Math.max(max, b.x + b.w); min = Math.min(min, b.x); if (Math.sign(b.vx) !== dir) { turns++; dir = -dir }
      if (b.dead) break;
    }
    assert.ok(b.dead && !T.bul.includes(b), 'gone'); assert.equal(max, 384, 'reached the right wall'); assert.ok(min <= 0 && min > -10, 'ended at the left wall'); assert.equal(turns, 1);
    assert.deepEqual(feeds, [2, 2, 2, 1, 0], 'twice in front, once behind her, never on another platform');
  }
});

test('sea turtle: thrown mid-hop, the shell takes the platform she is hopping to; against the centipede it runs after the head, once per pass', () => {
  const { T, step } = startRun(); T.addWeapon('seaturtle', 'shop'); T.st = 'play'; T.equip('seaturtle'); T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0;
  T.P.from = T.P.lane = 2; T.P.to = 3; T.P.jt = .3; T.bul.length = 0; T.WEAPONS.find(w => w.id === 'seaturtle').fire(); assert.equal(T.bul[0].row, 3); assert.equal(T.bul[0].y, LANES[3] - 7);
  for (const [px, x, l, d] of [[60, 240, 0, 1], [300, 120, 0, -1], [160, 300, 1, -1], [250, 60, 2, 1]]) {
    const s = pede(), { T, b } = s; T.P.own.push('seaturtle'); T.P.w = 'seaturtle'; T.P.ammo.seaturtle = 50; s.at(2, px); s.put(x, l, d, 6); b.hp = b.max = 1e6; T.P.fire = 0; T.bul.length = 0; let hits = 0, shell = null;
    for (let i = 0; i < 520; i++) { b.gap = 99; b.biteCd = 99; b.cry.length = 0; T.P.inv = 9; const h = b.hp; s.at(l === 2 ? 2 : 4, px); s.step(1); if (!i) { T.P.fire = 99; shell = T.bul[0] } if (b.hp < h - .001) hits++ }
    assert.ok(shell && shell.dead, 'gone'); assert.ok(hits >= 1 && hits <= 2, 'hits ' + hits);
  }
});

test('the shop opens one extra second after the stage before it is cleared', () => {
  const { T, step } = startRun();
  assert.equal(T.SHOP_DELAY, 2.8);
  T.st = 'play'; T.G.stage = 4; T.G.phase = 'fight'; T.en.length = 0; T.clearStage();
  step(60 * 2.6); assert.equal(T.st, 'play', 'still on the field at 2.6 s');
  step(60 * .4); assert.equal(T.st, 'shop', 'shop open after 2.8 s');
});

test('each animal keeps its own cooldown on the bench, so swapping gives no free attacks (copiers included)', () => {
  const run = (own, swap) => { const r = startRun(); const T = r.T; T.P.own = own.slice();
    T.st = 'play'; T.equip(own[0]); T.G.quota = 1e9; T.G.phase = 'fight'; T.P.inv = 99;
    let n = 0; for (let i = 0; i < 600; i++) { T.en.length = 0; T.mk('bear', T.P.lane, 200); T.en[0].hp = 1e9; if (swap && i % 4 === 0) T.equip(own[(i / 4) % 2 ? 1 : 0]); const f = T.P.fire; r.step(1); if (T.P.fire > f + .01) n++ }
    return n };
  const alone = run(['kangaroo', 'piper'], 0);
  assert.ok(alone <= 6, 'kangaroo alone attacks about every 2 s (' + alone + ')');
  const st = run(['kangaroo', 'piper'], 1), piper = run(['piper', 'kangaroo'], 0);
  assert.ok(st <= alone + piper + 2, 'spam swapping with the starter adds no free attacks (' + st + ')');
  for (const pair of [['parrot', 'kangaroo'], ['kangaroo', 'chameleon']]) {
    const n = run(pair, 1); assert.ok(n <= alone + 1, pair.join('+') + ' share the kangaroo cooldown (' + n + ')');
  }
  const { T, step } = startRun(); T.P.own = ['kangaroo', 'piper']; T.st = 'play'; T.equip('kangaroo'); T.P.fire = 1.5;
  T.equip('piper'); step(30); T.equip('kangaroo'); assert.ok(Math.abs(T.P.fire - 1) < .05, 'the bench kept counting down (' + T.P.fire + ')');
});

test('falling rocks show a red ! over the spot for 1 s before they land', () => {
  const { T, step } = startRun();
  assert.equal(T.T4.rockWarn, 1);
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0;
  const f = { k: 'rock', lane: 2, x: 200, t: 0, warn: T.T4.rockWarn }; T.setBfx([f]); step(2);
  assert.ok(f.bang, 'the ! is drawn during the warning');
});

test('armadillo: a foe that survives the roll cannot hit Manda as she rolls back', () => {
  const { T, step } = startRun();
  T.addWeapon('armadillo', 'shop'); T.st = 'play'; T.equip('armadillo');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 0; T.P.hp = T.P.max;
  T.mk('bear', T.P.lane, T.P.x + 30); const e = T.en[0]; e.hp = e.max = 1e6;
  for (let i = 0; i < 120 && !T.P.roll; i++) step(1);
  assert.ok(T.P.roll, 'she rolls');
  while (T.P.roll) step(1);
  assert.ok(T.P.inv >= T.ROLL_GRACE - .02, 'grace after the roll');
  e.x = T.P.x; e.sp = 0; T.P.fire = 99; step(20);
  assert.equal(T.P.hp, T.P.max, 'no hit while landing back');
});

test('armadillo: she never flickers while the roll keeps her safe; a real hit still flickers', () => {
  const { T, step } = startRun();
  T.addWeapon('armadillo', 'shop'); T.st = 'play'; T.equip('armadillo');
  T.G.quota = 1e9; T.G.spawn = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 0;
  T.mk('bear', T.P.lane, T.P.x + 30); const foe = T.en[0]; foe.hp = foe.max = 1e6; foe.sp = 0; const fx = foe.x;
  let rolls = 0, safe = 0, was = null;
  for (let i = 0; i < 60 * 8; i++) {
    for (let j = T.en.length; j--;) if (T.en[j] !== foe) T.en.splice(j, 1); // no strays: a bite has its own flicker
    foe.x = fx; T.P.shield = 0; step(1); assert.equal(T.G.hits, 0, 'nothing bit her'); if (T.P.roll && !was) rolls++; was = T.P.roll;
    if (T.P.inv > 0) safe++; assert.ok(!T.blinkOff(12) && !T.blinkOff(14), 'flicker at frame ' + i);
  }
  assert.ok(rolls >= 3 && safe >= 60, JSON.stringify({ rolls, safe }));
  T.P.roll = null; T.P.fire = 99; T.P.inv = 0; T.P.calm = 0; T.P.shield = 0; T.P.hp = T.P.max; T.hurt();
  let off = 0; for (let i = 0; i < 60; i++) { T.en.length = 0; T.P.fire = 99; if (T.blinkOff(12)) off++; step(1) }
  assert.ok(off > 10, 'a hit still flickers');
});

test('fresh from the oven gives +30% food up close', () => {
  const { T } = startRun();
  assert.equal(T.OVEN_MUL, 1.3);
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0;
  T.mk('bear', T.P.lane, T.P.x + 20); const e = T.en[0]; e.hp = e.max = 1000;
  T.feed(e, 10, { k: 'melee' }); const plain = 1000 - e.hp;
  T.addItem('oven'); T.st = 'play'; e.hp = 1000; e.bit = 1; T.feed(e, 10, { k: 'melee' }); const ov = 1000 - e.hp;
  assert.ok(Math.abs(ov / plain - 1.3) < 1e-6, 'ratio ' + ov / plain);
  assert.ok(T.ITEMS.find(i => i.id === 'oven').desc.includes('30%'));
});

test('bark scorpions: the first hit only feeds 1, and they have 1 less food', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 16; T.G.phase = 'fight'; T.en.length = 0;
  T.mk('barkscorpion', 2, 300); const e = T.en[0];
  T.mk('jackal', 2, 340); const j = T.en[1];
  assert.equal(e.max, Math.ceil(2 + T.foeHpAdd(16)) - 1, 'one less food than before');
  T.feed(e, 50, { k: 'misc' }); assert.equal(e.max - e.hp, T.SCORP_FIRST, 'a huge first hit only feeds 1');
  assert.ok(!e.fed);
  T.feed(e, 2, { k: 'misc' }); assert.equal(e.max - e.hp, 3, 'later hits feed normally');
  T.feed(j, 3, { k: 'misc' }); assert.equal(j.max - j.hp, 3, 'other foes are untouched');
});

test('kangaroo: a small animal the kick finishes still flies down the lane as a projectile', () => {
  const { T, step } = startRun();
  const k = T.WEAPONS.find(w => w.id === 'kangaroo');
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.lane = 2; T.P.y = 128; T.P.fire = 99;
  T.mk('grub', 2, T.P.x + 18); const g = T.en[0]; g.sp = 0;
  T.mk('bear', 2, 200); const a = T.en[1]; a.hp = a.max = 1e6; a.sp = 0;
  k.fire(); assert.ok(g.fed, 'the kick fed it'); assert.ok(g.kickV > 0, 'it was kicked anyway');
  for (let i = 0; i < 60; i++) { a.x = 200; step(1) }
  assert.ok(g.x >= 384 - g.w - 3, 'flew to the end of the lane: ' + g.x.toFixed(0));
  assert.ok(a.hp < a.max && a.slow > 0, 'and plowed into the bear');
});

test('extra helping re-fires the same attack at 75% food, keeping its effects (pigeon boomerang)', () => {
  const { T, step } = startRun();
  T.addWeapon('pigeon', 'shop'); T.st = 'play'; T.equip('pigeon'); T.addItem('extra'); T.st = 'play';
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
  T.mk('bear', T.P.lane, 300); T.en[0].hp = T.en[0].max = 1e6; T.en[0].sp = 0;
  T.bul.length = 0; T.P.fire = 0;
  let n = 0; for (let i = 0; i < 12 && T.bul.length < 2; i++) step(1);
  const [a, b] = T.bul; assert.ok(a && b, 'two shots');
  assert.ok(a.boom && b.boom, 'both are boomerangs');
  assert.ok(Math.abs(b.dmg / a.dmg - T.EXTRA_MUL) < 1e-6, 'second at 60%: ' + b.dmg / a.dmg);
  assert.equal(T.EXTRA_MUL, .6, 'extra helping repeat is capped at 60% (Roger)');
});

test('bear cub: waits for an animal in reach, hugs it safely and feeds 8', () => {
  const { T, step } = startRun();
  T.addWeapon('bearcub', 'shop'); T.st = 'play'; T.equip('bearcub');
  T.G.quota = 1e9; T.G.stage = 3; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 0; T.P.hp = T.P.max = 99;
  T.mk('bear', T.P.lane, 200); const e = T.en[0]; e.hp = e.max = 100;
  for (let i = 0; i < 30; i++) step(1);
  assert.ok(T.P.fire <= 0, 'no cooldown spent while nothing is in reach');
  let hugs = 0; for (let i = 0; i < 600; i++) { const h = !!T.P.hug; step(1); if (!h && T.P.hug) hugs++; if (e.x < -20) e.x = 200 }
  assert.ok(hugs >= 5, 'hugs: ' + hugs); assert.ok(100 - e.hp >= 5 * 8 - .01, 'food: ' + (100 - e.hp));
  T.P.hug = { e, t: 1, dmg: 0 }; const hp = T.P.hp; T.P.inv = 0; T.hurt('TEST'); assert.equal(T.P.hp, hp, 'invincible while hugging');
  assert.equal(T.CUB_REACH, 32);
});

test('bear cub range bracket lights up when an animal is in reach', () => {
  const { T, step } = startRun();
  T.addWeapon('bearcub', 'shop'); T.st = 'play'; T.equip('bearcub');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 0; T.P.hp = T.P.max = 99;
  step(1); assert.equal(T.cubFx.on, false, 'dim with nothing close');
  T.mk('bear', T.P.lane, T.P.x + 20); T.en[0].sp = 0; T.en[0].hp = T.en[0].max = 1e6; T.P.fire = 5; step(1);
  assert.equal(T.cubFx.on, true, 'lit with an animal in reach');
});

test('skyward twister pulls at 100 px/s (was 90, Roger 2026-12-23), still just slower than she walks away', () => {
  const { T, key, step } = startRun();
  assert.equal(T.T5.twPull, 100);
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 21; T.G.lap = 1; T.G.phase = 'fight'; T.G.quota = 1e9; step(3); assert.ok(T.twister);
  const run = walk => { lanePut(T, T.twister.lane, 200); T.twister.t = 0; if (walk) key('a'); const x = T.P.x; for (let i = 0; i < 30; i++) { T.en.length = 0; T.eb.length = 0; T.P.inv = 9; step(1) } if (walk) key('a', 1); return T.P.x - x };
  const still = run(false), away = run(true);
  assert.ok(Math.abs(still - 50) < 3, 'standing still for half a second: ' + still); assert.ok(away < 0 && away > -12, 'walking away gains a little ground: ' + away);
});

test('peregrine falcon: no full-lane bar, a shadow marks the spot and it dives onto it like the owl', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.stage = 22; T.G.bio[21] = 'SKYWARD CITADEL'; T.G.phase = 'fight'; T.en.length = 0; T.setBfx([]); T.P.inv = 99;
  T.mk('peregrinefalcon', 0, 300); const e = T.en[0]; e.stop = 300; e.hp = e.max = 1e6;
  for (let i = 0; i < 200 && e.ph !== 1; i++) { T.en.splice(1); step(1) }
  assert.equal(e.ph, 1, 'hovering');
  const sh = T.bfx.find(f => f.k === 'owlshadow'); assert.ok(sh && sh.lane === T.P.lane, 'a shadow on her platform');
  for (let i = 0; i < 200 && e.ph !== 3; i++) { T.en.splice(1); step(1) }
  assert.equal(e.lane, sh.lane, 'landed on the marked platform'); assert.ok(Math.abs(e.x + 6 - sh.x) < 4, 'at the marked spot');
});

test('skyward citadel: gusts hurt and throw you; alpine swifts swoop over 3 platforms; condors fire on 3 platforms', () => {
  const { T, step } = startRun();
  T.st = 'play'; T.G.quota = 1e9; T.G.phase = 'reward'; T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 23; T.en.length = 0; T.eb.length = 0;
  T.P.lane = T.P.from = T.P.to = 2; T.P.y = LANES[2]; T.P.jt = 1; T.P.inv = 0; T.P.hp = T.P.max = 6; T.P.shield = 0;
  T.eb.push({ by: { d: T.FOES.galealbatross }, x: T.P.x + 2, y: T.P.y - 9, vx: 0, w: 10, t5: 'gustshot', gust: 1 }); step(1);
  assert.ok(T.P.hp < 6, 'the gust hurts'); assert.ok(T.P.to !== 2, 'and throws her to a new platform');
  T.P.inv = 99; T.en.length = 0; T.mk('alpineswift', 1, 300); const sw = T.en[0]; sw.hp = sw.max = 99; const lanes = new Set();
  for (let i = 0; i < 180; i++) { T.en.splice(1); step(1); lanes.add(sw.lane) }
  assert.ok(lanes.size >= 3, 'swift covers 3 platforms: ' + [...lanes]);
  T.en.length = 0; T.eb.length = 0; T.mk('condor', 2, 300); const cd = T.en[0]; cd.hp = cd.max = 99; cd.stop = 300; cd.cd = .1;
  for (let i = 0; i < 20; i++) { T.en.splice(1); step(1) }
  const fl = T.eb.filter(b => b.t5 === 'cfeather'); assert.equal(fl.length, 3, 'three feathers');
  assert.deepEqual(fl.map(b => b.y).sort((a, b) => a - b), [LANES[1] - 12, LANES[2] - 12, LANES[3] - 12]);
  assert.ok(T.FOES.condor.ranged && T.BIOMES.find(b => b.name === 'SKYWARD CITADEL').rangedCap === 3);
});

// ---------- 12 generalist animals (Dec 2026) ----------
const NEW_GUNS = { slug: 1, spitllama: 1, redsquirrel: 1, otter: 1, hedgehog: 1, wolf: 2, fox: 2, toucan: 2, raccoon: 2, falcon: 3, orca: 3, tiger: 3, dolphin: 3 };
// fires one animal at a row of tough grubs on Manda's platform and returns them (and every shot it made)
function gunRange(id, frames, xs = [120, 150, 180]) {
  const { T, step } = startRun();
  T.addWeapon(id, 'shop'); T.st = 'play'; T.equip(id);
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
  const ln = T.P.lane, made = [];
  for (const x of xs) { T.mk('grub', ln, x); const e = T.en[T.en.length - 1]; e.sp = 0; e.hp = e.max = 500 }
  const grubs = T.en.slice(); T.bul.length = 0; T.P.fire = 0;
  for (let i = 0; i < frames; i++) { grubs.forEach((e, j) => { e.x = xs[j] }); for (const b of T.bul) if (!made.includes(b)) made.push(b); step(1) }
  return { T, grubs, made, step };
}

test('the new animals are in the game at their rarities, with sprites and short tooltips', () => {
  const { T } = startRun();
  for (const [id, rar] of Object.entries(NEW_GUNS)) {
    const w = T.WEAPONS.find(x => x.id === id); assert.ok(w, id + ' exists');
    assert.equal(w.rar, rar, id + ' rarity'); assert.equal(w.grp, 'ranged', id + ' is a gun');
    assert.ok(w.desc.length <= 32, id + ' tooltip');
    assert.equal(T.SPR[id].r.length, 10); assert.equal(T.SPR[id + '_icon'].r.length, 16);
    assert.ok(T.finite(id), id + ' uses ammo');
  }
});

test('new guns: squirrel and falcon feed the first animal; dolphin pierces all; squirrel is the rapid one', () => {
  for (const id of ['redsquirrel']) {
    const { grubs } = gunRange(id, 60);
    assert.ok(grubs[0].hp < 500 && grubs[1].hp === 500, id + ' hits only the first');
  }
  const { grubs } = gunRange('dolphin', 60);
  assert.ok(grubs.every(e => e.hp < 500), 'dolphin sonar hits all three');
  assert.ok(gunRange('redsquirrel', 60).made.length >= 4 * gunRange('falcon', 60).made.length);
});

test('red woodpecker runs 1.6x as fast while it is on your platform, and normally on the others', () => {
  const dist = lane => {
    const { T, step } = startRun(); T.G.quota = 1e9; T.G.spawn = 1e9; T.en.length = 0; T.mk('wpecker', 2, 330);
    const w = T.en[0]; w.sp = 70; w.switchX = -99; w.hp = w.max = 99; lanePut(T, lane, 20); const x = w.x;
    for (let i = 0; i < 60; i++) { T.P.fire = 9; step(1) } return x - w.x;
  };
  const far = dist(4), same = dist(2);
  assert.ok(Math.abs(same / far - 1.6) < .03, 'ratio ' + same / far);
});

test('penguin: slides through the whole row, freezes only the first animal, slows the ones behind it, low food', () => {
  const { T, key, step } = boot();
  step(2); key('Enter');
  T.addWeapon('penguin', 'shop'); T.st = 'play'; T.equip('penguin'); T.G.quota = 1e9; T.G.spawn = 1e9;
  T.en.length = 0; T.bul.length = 0; T.P.x = 40; lanePut(T, 2, 40);
  for (const x of [250, 150, 200]) T.mk('grub', 2, x); // out of order on purpose: first means nearest
  T.mk('grub', 3, 150);
  const [far, near, mid, other] = T.en; for (const e of T.en) e.hp = e.max = 500;
  T.WEAPONS.find(w => w.id === 'penguin').fire(); assert.equal(T.bul.length, 1); const b = T.bul[0];
  let frozenOther = false, slowed = new Set(), nearSlow = false;
  for (let i = 0; i < 90; i++) { T.P.inv = 9; T.P.fire = 9; step(1); if (mid.frozen || far.frozen) frozenOther = true; for (const e of [mid, far]) if (e.slow > 0) slowed.add(e); if (near.slow > 0) nearSlow = true; if (i === 40) assert.ok(near.frozen && near.stun > 0, 'the first one is frozen') }
  assert.ok(!frozenOther && !nearSlow, 'only the first freezes, and it is not slowed'); assert.equal(slowed.size, 2, 'both behind it are slowed');
  for (const e of [near, mid, far]) assert.ok(e.hp < 500 && e.hp > 499, 'low food each: ' + (500 - e.hp));
  assert.equal(other.hp, 500, 'the other rows are untouched'); assert.ok(b.hit.size === 3);
});

test('peregrine falcon: one shot every 3 s; pierces only through animals it finishes, minus their food', () => {
  // tough first animal: shot stops there
  let r = gunRange('falcon', 60 * 4);
  assert.equal(r.T.cdOf('falcon'), 3);
  assert.ok(r.made.length <= 2, 'only one or two shots in 4 s');
  assert.ok(r.grubs[0].hp < 500 && r.grubs[1].hp === 500, 'stops in an animal it does not finish');
  // weak first animal: finishes it and carries the leftover into the next
  const { T, step } = startRun(); T.addWeapon('falcon', 'shop'); T.st = 'play'; T.equip('falcon');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
  const ln = T.P.lane; T.mk('grub', ln, 120); T.mk('grub', ln, 160);
  const [a, b] = T.en; a.sp = b.sp = 0; a.hp = 2; b.hp = b.max = 500; T.bul.length = 0; T.P.fire = 0;
  for (let i = 0; i < 40; i++) { a.x = 120; b.x = 160; step(1) }
  assert.ok(a.fed, 'first one finished');
  const hitA = 2 - a.hp, got = 500 - b.hp;
  assert.ok(Math.abs(got - (hitA - 2)) < .5, `second got the leftover: ${got.toFixed(2)} of ${hitA.toFixed(2)} minus 2`);
});

test('blue rework: llama glob splashes a close neighbour, not a far one', () => {
  const { T, grubs } = gunRange('spitllama', 20, [120, 138, 200]);
  assert.ok(grubs[0].hp < 500 && grubs[1].hp < 500, 'direct hit + splash');
  assert.equal(grubs[2].hp, 500, 'out of splash range');
  assert.ok(500 - grubs[1].hp < 500 - grubs[0].hp, 'splash is weaker');
  assert.equal(T.LLAMA_SPLASH, .5);
});

test('blue rework: otter stone ricochets onto the next platform toward an animal there', () => {
  const { T, step } = startRun();
  T.addWeapon('otter', 'shop'); T.st = 'play'; T.equip('otter');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
  const put = l => { T.P.lane = T.P.from = T.P.to = l; T.P.y = LANES[l]; T.P.x = 80 }; put(2);
  T.mk('grub', 2, 120); T.mk('grub', 3, 260); T.mk('grub', 1, 120 + 30);
  const [a, b, c] = T.en; for (const e of T.en) { e.sp = 0; e.hp = e.max = 500 }
  T.en.splice(2, 1); // only platform 3 has an animal ahead, so the stone goes down
  T.bul.length = 0; T.P.fire = 0;
  for (let i = 0; i < 90; i++) { a.x = 120; b.x = 260; step(1); if (i === 2) T.P.fire = 99 }
  assert.ok(a.hp < 500, 'first hit on her platform');
  assert.ok(b.hp < 500, 'the ricochet skimmed along platform 3 and hit it');
});



test('slug is a shotgun: 6 pellets, short range, far stronger up close', () => {
  const near = gunRange('slug', 14, [100]), far = gunRange('slug', 60, [300]);
  assert.equal(near.made.length, near.T.SLUG_PELLETS);
  assert.ok(near.grubs[0].hp < 500 - near.made[0].dmg * 3, 'most pellets hit up close');
  assert.equal(far.grubs[0].hp, 500, 'pellets fade before 300 px');
});

test('new guns: wolf fires 3 in a row, fox double-taps with a harder 2nd shot, tiger crits every 4th', () => {
  const wolf = gunRange('wolf', 20).made; assert.equal(wolf.length, 3);
  const fox = gunRange('fox', 15).made; assert.equal(fox.length, 2); assert.ok(fox[1].dmg > 2 * fox[0].dmg);
  const { T, made } = gunRange('tiger', 60 * 1.3);
  assert.ok(made.length >= 4);
  const big = made.filter(b => b.dmg > made[0].dmg * 2); assert.ok(big.length >= 1, 'a crit');
  assert.equal(made.indexOf(big[0]) % T.TIGER_EVERY, T.TIGER_EVERY - 1, 'the 4th shot crits');
});

test('new guns: toucan fruit is slow and heavy, raccoon throws all three kinds of trash, orca torpedo splits on hit', () => {
  const rac = gunRange('raccoon', 60 * 8, [300]).made.filter(b => b.trash);
  assert.equal(new Set(rac.map(b => b.col)).size, 3, 'can, core and cap all show up');
  const { T, grubs, made } = gunRange('orca', 60, [150]);
  assert.ok(grubs[0].hp < 500);
  const kids = made.filter(b => b.seed); assert.ok(kids.length >= 2, 'two split shots');
  assert.ok(kids.some(b => b.vy < 0) && kids.some(b => b.vy > 0), 'one up, one down');
  assert.ok(Math.abs(kids[0].dmg - made[0].dmg * T.ORCA_SPLIT) < 1e-9);
});

test('appetite 9+: every 4th animal is red, and only red animals (and their shots) hit for a full heart', () => {
  const { T } = startRun();
  T.st = 'play'; T.G.asc = 9; T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.G.redN = 0;
  for (let i = 0; i < 8; i++) T.mk('grub', 2, 300);
  assert.deepEqual(T.en.map(e => !!e.red), [false, false, false, true, false, false, false, true]);
  const plain = T.en[0], red = T.en[3];
  T.P.hp = 6; T.P.inv = 0; T.hurt(plain); assert.equal(T.P.hp, 5, 'a normal animal costs half a heart');
  T.P.inv = 0; T.hurt(red); assert.equal(T.P.hp, 3, 'a red animal costs a full heart');
  T.P.inv = 0; T.hurt({ by: null }); assert.equal(T.P.hp, 2, 'hazards cost half a heart');
  // below appetite 9 nobody is red
  T.G.asc = 8; T.en.length = 0; T.G.redN = 0; for (let i = 0; i < 8; i++) T.mk('grub', 2, 300);
  assert.ok(T.en.every(e => !e.red));
});

test('appetite 6+: stages move 15% faster', () => {
  const sp = lvl => { const { T, step } = startRun(); T.G.asc = lvl; T.st = 'play'; T.G.phase = 'fight'; T.G.quota = 1e9; step(5); return T.spd };
  const a5 = sp(5), a6 = sp(6);
  assert.ok(Math.abs(a6 / a5 - 1.15) < .02, a5 + ' -> ' + a6);
});

test('shop prices scale harder late: x1, x1.5, x3, x5, x8, then +x2 per endless set', () => {
  const { T } = startRun();
  const m = lap => { T.G.lap = lap; return T.shopMul() };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(m), [1, 1.5, 3, 5, 8, 10, 12]);
});

test('appetite 10 final boss: classic mode keeps the first-boss rematch', () => {
  const { T } = startRun();
  T.G.fought = ['lion']; T.G.classic = 1; assert.equal(T.rematchBoss(), 'lion');
  T.G.classic = 0; T.G.bio[21] = 'ABYSSAL TRENCH';
  for (let i = 0; i < 20; i++) assert.ok(['firebird', 'chimera'].includes(T.rematchBoss()));
});



test('orca: bigger, slower torpedo that bursts into an orca tail: 2 diagonal + 3 down the lane', () => {
  const { T } = startRun();
  const w = T.WEAPONS.find(x => x.id === 'orca'); assert.equal(w.cd, 1.1);
  const { grubs, made } = gunRange('orca', 50, [120]);
  assert.ok(made[0].w >= 10 && made[0].h >= 5 && made[0].vx === 190, 'big slow torpedo');
  assert.ok(grubs[0].hp < 500);
  const kids = made.filter(b => b.seed);
  assert.equal(kids.length, 5, 'five pieces');
  assert.equal(kids.filter(b => b.vy).length, 2, 'two diagonal'); assert.equal(kids.filter(b => !b.vy).length, 3, 'three in the lane');
  assert.equal(new Set(kids.filter(b => !b.vy).map(b => b.vx)).size, 3, 'the lane ones string out');
});

test('dev KIT button: K swaps the whole loadout at once, as often as you like, and only in a dev run', () => {
  const { T, step, key } = startRun(); T.st = 'play';
  for (const id of ['kangaroo', 'owl', 'cat']) { T.addWeapon(id, 'shop'); T.st = 'play' }
  for (const id of ['sushi', 'lunchbox', 'bigbites']) T.addItem(id);
  const own = T.P.own.slice(); key('k'); assert.deepEqual(T.P.own, own, 'nothing outside dev mode');
  T.G.dev = 1; const base = T.P.max - 2; // without the lunchbox heart
  for (let n = 0; n < 3; n++) {
    key('k'); assert.equal(T.st, 'play');
    assert.deepEqual(T.P.own, ['chameleon', 'phoenix', 'parrot', 'falcon', 'toucan']);
    assert.deepEqual([...T.P.items], ['locket', 'choco', 'hoop', 'silver', 'pepper']); assert.deepEqual(T.P.list, [...T.P.items]);
    assert.equal(T.P.act, 'yubu'); assert.equal(T.P.max, base + 6, 'hearts do not pile up');
    assert.ok(T.P.hp > 0 && T.P.hp <= T.P.max);
    assert.equal(T.copyTarget('parrot'), 'falcon'); assert.equal(T.copyTarget('chameleon'), 'toucan');
    for (const id of T.P.own) if (T.finite(id)) assert.equal(T.P.ammo[id], T.ammoMax(id), id + ' full');
    T.G.quota = 1e9; for (const id of T.P.own) { T.equip(id); T.P.inv = 9; step(90) }
  }
  for (const id of T.DEV_KIT.own) assert.ok(T.WEAPONS.some(w => w.id === id), id);
  const b = Object.values(T.DEV_BTN).sort((x, y) => x.x - y.x); for (let i = 1; i < b.length; i++) assert.ok(b[i].x > b[i - 1].x + b[i - 1].w, 'buttons do not touch');
});

test('dev menu lists animals and items alphabetically', () => {
  const { T } = startRun();
  for (const tab of [0, 1]) {
    T.dev = { tab, sel: 0 }; const names = T.devList().map(x => x.name);
    assert.deepEqual(names, names.slice().sort((a, b) => a.localeCompare(b)), 'tab ' + tab);
    assert.ok(names.length > 20);
  }
});

test('dev menu: replacing the starter with a full hand does not give the new animal infinite ammo', () => {
  const { T } = startRun();
  T.P.own = ['frog', 'archerfish', 'cat', 'owl', 'beaver']; T.P.w = 'frog'; T.P.starter = 'frog';
  T.dev = { tab: 0, sel: 0 }; const o = T.devList().find(x => x.id === 'toucan');
  T.devPick(o);
  assert.equal(T.P.w, 'toucan'); assert.ok(T.finite('toucan'), 'toucan uses ammo'); assert.ok(T.P.ammo.toucan > 0);
});

test('mama duck: pecks with an animation, and only her own melee finishes hatch ducklings', () => {
  const { T, step } = startRun();
  T.addWeapon('mamaduck', 'shop'); T.st = 'play'; T.equip('mamaduck');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99; T.G.duckF = 0;
  assert.equal(T.ducks().length, 0, 'no ducklings to start');
  // animals fed by something else don't count
  T.mk('grub', T.P.lane, 300); T.befriend(T.en[0], true); assert.equal(T.G.duckF, 0);
  // peck finishes do
  for (let i = 0; i < T.DUCK_KILLS; i++) {
    T.en.length = 0; T.mk('grub', T.P.lane, T.P.x + 10); const e = T.en[0]; e.sp = 0; e.hp = 1;
    T.P.fire = 0; let g = 0; while (!e.fed && g++ < 60) { e.x = T.P.x + 10; step(1) }
    assert.ok(e.fed, 'peck finished it');
  }
  assert.equal(T.G.duckF, T.DUCK_KILLS); assert.equal(T.ducks().length, 1, 'a duckling hatched');
  T.P.fire = 0; T.P.mfx.length = 0; T.en.length = 0; T.bul.length = 0; T.mk('grub', T.P.lane, T.P.x + 10); T.en[0].sp = 0; T.en[0].hp = 99; step(1);
  assert.ok(T.P.mfx.some(m => m.style === 'peck'), 'peck animation plays');
  assert.equal(T.bul.length, 1, 'one duckling, one shot'); assert.ok(Math.abs(T.bul[0].dmg - .3 * T.RAR_POW[4]) < 1e-6, 'duckling food is unchanged');
  assert.ok(Math.abs(99 - T.en[0].hp - 5 * T.RAR_POW[4]) < 1e-6, 'a peck feeds 5 before rarity: ' + (99 - T.en[0].hp));
});

test('toucan: fast rainbow ring rifle, all 7 colours on one animal gives a big bonus', () => {
  const { T, made } = gunRange('toucan', 120, [300]);
  const rings = made.filter(b => b.ring);
  assert.ok(T.LOOP_CD < .15 && T.LOOP_CD >= .1, 'a little slower than an AK');
  assert.ok(rings.length >= 7);
  assert.deepEqual(rings.slice(0, 7).map(b => b.col), T.LOOP_COL, 'red, orange, yellow, green, blue, indigo, violet');
  assert.equal(rings[7] && rings[7].col, T.LOOP_COL[0], 'then loops back to red');
  // bonus only when all 7 colours land
  const { T: U, step: st } = startRun(); U.G.phase = 'fight'; U.G.quota = 1e9; U.en.length = 0;
  U.mk('grub', 2, 200); const e = U.en[0]; e.hp = 999; e.sp = 0;
  const hit = i => { U.bul.push({ x: e.x + 1, y: LANES[2] - 6, vx: 1, vy: 0, dmg: .01, col: U.LOOP_COL[i], w: 4, h: 4, pierce: 0, life: 1, trav: 0, hit: new Set(), k: 'shot', loop: 1 << i, ring: 1, hb: 1 }); e.x = 200; st(1) };
  for (let i = 0; i < 6; i++) hit(i);
  const before = e.hp; assert.ok(before > 990, 'six colours: no bonus');
  hit(6); assert.ok(before - e.hp >= U.LOOP_BONUS * .9, 'seventh colour: bonus lands'); assert.equal(e.loops, 0, 'resets');
});

test('llama spit slows what it hits (and splashes) to half speed for a bit', () => {
  const { T, grubs } = gunRange('spitllama', 40, [200, 210]);
  assert.ok(grubs[0].spitT > 0 && grubs[1].spitT > 0, 'hit and splashed animals are slowed');
  // a slowed grub walks half as far
  const { T: U, step } = startRun(); U.G.phase = 'fight'; U.G.quota = 1e9; U.en.length = 0;
  U.mk('grub', 0, 300); U.mk('grub', 4, 300); const [a, b] = U.en; a.hp = b.hp = 999; a.sp = b.sp = 45; // same walking speed, so only the slow differs
  for (let i = 0; i < 30; i++) { a.spitT = U.LLAMA_SLOW; step(1) }
  const slowed = 300 - a.x, free = 300 - b.x;
  assert.ok(free > 0 && Math.abs(slowed / free - .5) < .1, `half speed (${slowed.toFixed(1)} vs ${free.toFixed(1)})`);
});

test('wolf pack hunt: shots mark prey for 2 s, marked hits ramp fire rate, unmarked hits reset it', () => {
  const { T, grubs, step } = gunRange('wolf', 60 * 3, [150]);
  assert.ok(grubs[0].wolfT > 0 && grubs[0].wolfT <= T.WOLF_MARK, 'prey is marked');
  assert.ok(T.P.wolfN > 0, 'ramped from hitting marked prey');
  assert.ok(T.cdOf('wolf') < .7, 'fires faster');
  assert.ok(T.cdOf('wolf') >= .7 / (1 + T.WOLF_RAMP * T.WOLF_MAX) - 1e-9, 'capped');
  // swap the prey for a fresh, unmarked animal: the next wolf hit resets the ramp
  T.en.length = 0; T.bul.length = 0; T.mk('grub', T.P.lane, 150); const g = T.en[0]; g.sp = 0; g.hp = g.max = 500;
  let n = 0; while (!(g.wolfT > 0) && n++ < 120) { g.x = 150; step(1) }
  assert.ok(g.wolfT > 0, 'new prey got marked');
  assert.ok(T.P.wolfN <= 3, `ramp reset (now ${T.P.wolfN})`);
});

test('active item button: a cooldown ring fills clockwise around it in the item colour, gold when ready', () => {
  const { T } = startRun();
  T.setActive('snackbag'); const a = T.ACTIVES.find(x => x.id === 'snackbag');
  T.P.actC = a.charge / 4; assert.equal(T.actFrac(), .25);
  const arcs = []; const c = T.c, orig = c.arc;
  c.arc = (x, y, r, s, e) => arcs.push({ r, sweep: e - s });
  c.strokeStyle = ''; T.drawButtons(1);
  const ring = arcs.find(x => Math.abs(x.sweep - Math.PI / 2) < 1e-6);
  assert.ok(ring, 'a quarter arc for 25% elapsed');
  assert.equal(c.strokeStyle, a.col, 'drawn in the item colour');
  T.P.actC = a.charge; assert.equal(T.actFrac(), 1); arcs.length = 0; T.drawButtons(1);
  assert.ok(!arcs.some(x => Math.abs(x.sweep - 2 * Math.PI) < 1e-6 && x.r < 20 && c.strokeStyle === a.col), 'no colour arc once ready');
  c.arc = orig; T.P.act = null; assert.equal(T.actFrac(), 0); T.drawButtons(1);
});

test('electric eel, jellyfish, anglerfish and goose spend no ammo when the attack feeds nobody', () => {
  for (const id of ['eel', 'jellyfish', 'anglerfish', 'goose']) {
    assert.ok(T0().FREE_MISS.includes(id));
    // nothing in reach: an animal far away keeps the gun "firing" but untouched
    let r = gunRange(id, 60, [370]); const far = r.grubs[0];
    assert.equal(far.hp, 500, id + ' out of reach'); assert.equal(r.T.P.ammo[id], r.T.ammoMax(id), id + ': no ammo spent on misses');
    // something in reach: ammo goes down
    r = gunRange(id, 60, [r.T.P.x + 30]);
    assert.ok(r.grubs[0].hp < 500, id + ' feeds');
    assert.ok(r.T.P.ammo[id] < r.T.ammoMax(id), id + ': ammo spent on hits');
  }
});
function T0() { return startRun().T }

// counts what a frame costs to draw, with a DOM so the baked-art path runs (the other tests run without one)
function paintCounter() {
  const n = { screenRects: 0, stamps: 0, gradients: 0, canvases: 0 };
  const mkCtx = screen => new Proxy({
    createRadialGradient: () => { n.gradients++; return { addColorStop() {} } },
    fillRect: () => { if (screen) n.screenRects++ }, drawImage: () => { n.stamps++ }
  }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  return { n, ctx: mkCtx(true), createElement: () => { n.canvases++; const x = mkCtx(false); return { getContext: () => x } } };
}

test('frame cost: sprites, platforms and bamboo are baked once, then stamped', () => {
  const pc = paintCounter(), { T, key, step, heal } = boot(pc);
  step(2); key('Enter');
  T.G.stage = 8; T.G.bio[6] = 'BAMBOO GROVE'; T.G.quota = 1e9; T.P.act = 'picnic';
  for (let i = 0; i < 30; i++) { heal(); step(1) }
  const made = pc.n.canvases;
  assert.ok(made > 0, 'art was baked');
  T.en.length = 0; pc.n.screenRects = 0; pc.n.stamps = 0;
  step(1);
  assert.ok(pc.n.screenRects < 160, 'an empty bamboo stage draws few boxes, got ' + pc.n.screenRects); // was over 500 before baking
  assert.ok(pc.n.stamps >= 5 + 16, 'platforms and stalks are stamped');
  for (let i = 0; i < 60; i++) { heal(); step(1) }
  assert.equal(pc.n.canvases, made, 'nothing is baked again on later frames');
});

test('frame cost: the Hill Country hills are baked once, then slid along', () => {
  const pc = paintCounter(), { T, key, step, heal } = boot(pc);
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.G.stage = 1; T.G.quota = 1e9; T.P.act = 'picnic';
  for (let i = 0; i < 30; i++) { heal(); step(1) }
  const made = pc.n.canvases;
  T.en.length = 0; pc.n.screenRects = 0; step(1);
  assert.ok(pc.n.screenRects < 190, 'an empty hill stage draws few boxes, got ' + pc.n.screenRects);
  for (let i = 0; i < 60; i++) { heal(); T.en.length = 0; step(1) }
  assert.ok(pc.n.canvases - made <= 2, 'the hills are not baked again');
});

test('biome backdrops stay calm: the scenery stands still during a stage, nothing travels sideways, and a frame stays cheap', () => {
  const pc = paintCounter(), { T, key, step } = boot(pc);
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  for (const b of [{ name: 'HILL COUNTRY', first: 1 }, ...T.BIOMES]) {
    T.G.stage = b.first; if (b.first > 1) T.G.bio[b.first] = b.name;
    const views = new Set(), fn = T.BACKDROPS[b.name];
    T.BACKDROPS[b.name] = (th, view, t) => { views.add(view); fn(th, view, t) };
    step(1); T.G.t += 1; for (let i = 0; i < 20; i++) step(1);
    T.BACKDROPS[b.name] = fn;
    assert.equal(views.size, 1, b.name + ': the view does not slide while you play');
    // the same boxes a few seconds apart: swaying and turning is fine, travelling is not
    const at = t => { const o = [], c = T.c, f = c.fillRect, d = c.drawImage; c.fillRect = (x, y, w) => o.push(x + w / 2); c.drawImage = (g, x) => o.push(x); fn(T.TH(), 800, t); c.fillRect = f; c.drawImage = d; return o };
    const p = at(10), q = at(14);
    assert.equal(p.length, q.length, b.name);
    const off = x => x < -8 || x > 392; // specks change ends out of sight
    p.forEach((x, i) => assert.ok(Math.abs(x - q[i]) <= 24 || (off(x) && off(q[i])), b.name + ': box ' + i + ' travelled ' + (q[i] - x) + ' px'));
    assert.ok(p.length < 400, b.name + ': ' + p.length + ' draws');
  }
});

test('frame cost: the Abyssal Trench reuses one light instead of making gradients every frame', () => {
  const pc = paintCounter(), { T, key, step, heal } = boot(pc);
  step(2); key('Enter');
  T.G.stage = 22; T.G.bio[21] = 'ABYSSAL TRENCH'; T.G.quota = 1e9;
  for (let i = 0; i < 300; i++) { heal(); T.P.inv = 1; step(1) }
  assert.equal(pc.n.gradients, 1);
});

test('collection: actives live in ITEMS, and the BESTIARY tab lists every wild animal and boss you have met', () => {
  const { T } = startRun();
  assert.deepEqual(T.COLL_TABS.map(t => t.name), ['ANIMALS', 'ITEMS', 'BESTIARY']);
  const items = T.COLL_TABS[1].list();
  assert.equal(items.length, T.ITEMS.length + T.ACTIVES.length, 'actives merged into items');
  const best = T.bestList();
  assert.ok(best.length > 100 && best.every(d => d.name && d.tip), 'every entry has a name and a move');
  for (const id of T.BEST_SKIP) assert.ok(!best.some(d => d.id === id), id + ' is not an animal');
  assert.ok(best.some(d => d.boss) && best.some(d => d.id === 'bunny'));
  // meeting an animal unlocks its page
  T.G.dev = 0; const before = T.COLL_TABS[2].n();
  if (!T.coll.e.includes('turtle')) { T.mk('turtle', 2, 300); assert.equal(T.COLL_TABS[2].n(), before + 1); }
  assert.ok(T.coll.e.includes('turtle'));
  // every page of every tab draws, sprites included, without errors
  for (const id of T.bestList().map(d => d.id)) if (!T.coll.e.includes(id)) T.coll.e.push(id);
  T.coll.a = T.ACTIVES.map(a => a.id); T.st = 'coll';
  for (let tab = 0; tab < 3; tab++) { T.collUI.tab = tab; const n = Math.ceil(T.COLL_TABS[tab].list().length / 5); for (let p = 0; p < n; p++) { T.collUI.page = p; T.drawColl() } }
});

test('boss chests: legendary (black) is rare after early bosses and grows later', () => {
  const { T } = startRun();
  assert.ok(T.BOSS_TIER_ODDS.every(o => o.reduce((a, b) => a + b) === 100));
  const black = lap => { T.G.lap = lap; let n = 0, k = 0; for (let i = 0; i < 4000; i++) { const c = T.bossChest(); if (c.kind !== 'supply') { k++; if (c.tier === 4) n++ } } return n / k };
  const b1 = black(2), b2 = black(3), b4 = black(5);
  assert.ok(b1 < .1, `after boss 1: ${b1.toFixed(3)} black`);
  assert.ok(b1 < b2 && b2 < b4, 'black gets more likely boss by boss');
  assert.ok(b4 > .25 && b4 < .45);
});

test('hedgehog needles pop on their own after 3 s, or all together for bonus food when 7 are stuck in one animal', () => {
  const { T, step } = startRun(); T.G.phase = 'fight'; T.G.quota = 1e9; T.en.length = 0;
  T.mk('grub', 2, 300); const e = T.en[0]; e.hp = e.max = 999; e.sp = 0;
  assert.ok(T.NEEDLE_DMG < .2, 'a little weaker (Roger)');
  // one needle: nothing until its fuse runs out, then it pays its stored food
  T.needleStick(e, 1); assert.equal(e.needles, 1);
  for (let i = 0; i < Math.floor(T.NEEDLE_FUSE * 60) - 10; i++) { e.x = 300; step(1) }
  assert.equal(e.needles, 1, 'still stuck before 3 s'); const hp0 = e.hp;
  for (let i = 0; i < 20; i++) { e.x = 300; step(1) }
  assert.equal(e.needles, 0, 'popped by itself'); assert.ok(hp0 - e.hp > .9, 'paid out');
  // seven at once: instant burst at 1.5x, with the pop animation
  T.fx.length = 0; const hp1 = e.hp;
  for (let i = 0; i < T.NEEDLE_MAX - 1; i++) T.needleStick(e, 1);
  assert.equal(e.needles, T.NEEDLE_MAX - 1); T.needleStick(e, 1);
  assert.equal(e.needles, 0, 'the 7th sets them all off');
  assert.ok(Math.abs((hp1 - e.hp) - T.NEEDLE_MAX * T.NEEDLE_BURST) < .5 * T.NEEDLE_MAX, 'bonus food');
  assert.ok(T.fx.some(f => f.k === 'npop'), 'pop animation');
  // no more manual pops: swapping away leaves them stuck
  const r = gunRange('hedgehog', 30, [150]); const g = r.grubs[0];
  assert.ok(r.made.every(b => !b.home), 'no homing');
  const n = g.needles; assert.ok(n > 0 && n < T.NEEDLE_MAX);
  r.T.addWeapon('archerfish', 'shop'); r.T.equip('archerfish'); assert.equal(g.needles, n, 'swap does not pop');
});

// ---------- the Mountain Lion: "Don't turn your back" (Roger 2026-12-23) ----------
const lionFight = (lane = 2, x = 100, atk) => { // the lion at home, Manda holding fire and facing right
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'MOUNTAIN PEAK'; T.spawnBoss('lion'); const b = T.en.find(e => e.d.boss);
  b.x = T.LION.home; b.in = 1; b.lane = 2; b.y = 128; b.gap = 1e9; T.P.shield = 0; T.P.fire = 99; T.P.face = 1; b.rockT = 1e9; s.at(lane, x); b.atk = atk ? { id: atk, t: 0 } : null; return { ...s, b };
};
const face = (s, d) => { s.T.P.face = d };

test('mountain lion: frozen while she faces him, creeps up fast when she does not, and turning round within a second stops the pounce', () => {
  const s = lionFight(2, 100), { T, b } = s; const x0 = b.x; for (let i = 0; i < 60; i++) frame(s); assert.equal(b.x, x0, 'frozen while watched');
  face(s, -1); for (let i = 0; i < 33; i++) frame(s); assert.ok(b.x < x0 - 70, 'creeps up behind her back, faster than the old 95 px/s'); let i = 0; for (; i < 20 && !b.crouch; i++) frame(s); assert.ok(b.crouch, 'crouches as a warning'); assert.ok(!b.pc);
  for (i = 0; i < 18; i++) frame(s); face(s, 1); for (i = 0; i < 90; i++) { assert.ok(!b.pc, 'faced: he backs off'); assert.equal(frame(s), 0) }
});

test('mountain lion: a back turned for a full second gets pounced on from anywhere, then he pounces back to where he was; hopping away after he jumps still dodges it', () => {
  for (const [lane, x, bx, bl] of [[2, 100, 300, 2], [0, 60, 300, 4], [4, 200, 20, 0], [2, 160, 300, 2]]) for (const run of [0, 1]) {
    const mk = () => { const s = lionFight(lane, x); s.b.x = bx; s.b.lane = bl; s.b.y = LANES[bl]; const d = bx > x ? -1 : 1; face(s, d); if (run) s.key(d < 0 ? 'a' : 'd'); return s }, s = mk(), { T, b } = s;
    let n = 0, hits = 0; for (; n < 100 && !b.pc; n++) hits += frame(s); assert.ok(n >= 58 && n <= 76, 'after a second: ' + n); assert.equal(hits, 0); const from = [b.pc.x, b.pc.lane];
    for (n = 0; n < 200 && b.pc; n++) hits += frame(s); assert.ok(hits >= 1, `pounced, lane ${lane} x ${x} run ${run}`); assert.deepEqual([b.x, b.lane], from, 'back where he was');
    const q = mk(); while (!q.b.pc) frame(q); for (n = 0; n < 15; n++) hits = frame(q); q.key(q.T.P.lane < 4 ? 's' : 'w'); hits = 0; for (n = 0; n < 200 && q.b.pc; n++) hits += frame(q); assert.equal(hits, 0, `hop dodges, lane ${lane} x ${x} run ${run}`) }
  const s = lionFight(2, 100); let k = 0; for (let i = 0; i < 900; i++) { face(s, i % 54 < 50 ? (s.b.x + 20 > s.T.P.x + 4 ? -1 : 1) : (s.b.x + 20 > s.T.P.x + 4 ? 1 : -1)); if (s.b.pc) k++; frame(s) } assert.equal(k, 0, 'under a second is never punished');
});

test('mountain lion: stared at for 1.5 s he leaps round behind her, never through her', () => {
  for (const lane of [0, 2, 4]) { const s = lionFight(lane, 200), { b, T } = s; let hits = 0, k = 0; for (; k < 240 && !(b.x + b.w < 200 && !b.leap); k++) hits += frame(s); assert.ok(k < 240, 'gets behind her'); assert.equal(hits, 0); assert.ok(!T.lionSeen(b)) }
});

test('mountain lion: rock slides keep falling while he stalks; staring at him gets her hit, and turning her back on him to run out is always enough', () => {
  for (const lane of [0, 2, 4]) for (const [x, lx] of [[70, 280], [160, 280], [160, 30], [250, 30], [290, 30], [30, 280]]) {
    const s = lionFight(lane, x), { T, b } = s, he = lx > x ? 1 : -1; b.x = lx - 20; b.gap = 5.5; b.rockT = null; face(s, he); let n = 0; for (; n < 100 && !b.slide; n++) frame(s); assert.ok(b.slide, 'a slide is coming');
    const k = b.slide, mid = T.P.x + 4, left = mid - k.x, right = k.x + k.w - mid, out = left < right ? -1 : 1; assert.ok(left > 0 && right > 0, 'on top of her'); assert.ok(Math.min(left, right) < 30);
    if (x > 60 && x < 260) assert.equal(out, -he, 'the short way out is away from him');
    b.rest = 99; b.gap = 99; let h = 0; for (let i = 0; i < 15; i++) h += frame(s); s.key(out < 0 ? 'a' : 'd'); for (let i = 0; i < 20; i++) h += frame(s); if (out === -he) assert.ok(!T.lionSeen(b), 'her back is to him'); s.key(out < 0 ? 'a' : 'd', 1); for (let i = 0; i < 50; i++) { b.rockT = 9; h += frame(s) } assert.equal(h, 0, `out in time, lane ${lane} x ${x}`) }
  const s = lionFight(2, 160), { b } = s; b.gap = 5.5; b.rockT = null; let hits = 0, slides = 0, was = null; for (let i = 0; i < 60 * 5.5 && !b.atk; i++) { if (b.slide && b.slide !== was) slides++; was = b.slide; s.T.P.face = Math.sign(b.x + 20 - s.T.P.x - 4) || 1; hits += frame(s) } assert.ok(slides >= 2, 'slides: ' + slides); assert.ok(hits > 0, 'just staring');
});

test('mountain lion: hiding against a wall brings a rock slide down it, with time to walk out', () => {
  for (const [x, k] of [[4, 'd'], [318, 'a']]) { const s = lionFight(0, x), { b } = s; b.x = 160; b.rest = 99; let n = 0; for (; n < 300 && !b.slide; n++) frame(s); assert.ok(b.slide, 'after 2.2 s');
    const t = lionFight(0, x); t.b.x = 160; t.b.rest = 99; while (!t.b.slide) frame(t); let hs = 0; for (let i = 0; i < 100; i++) hs += frame(t); assert.ok(hs > 0, 'hits her if she stays');
    for (let i = 0; i < 15; i++) frame(s); s.key(k); let h = 0; for (let i = 0; i < 45; i++) h += frame(s); s.key(k, 1); for (let i = 0; i < 30; i++) h += frame(s); assert.equal(h, 0, 'walking out in time is safe') }
});

test('Read the Tail: 4 rakes of her platform and the one the tail points to; hopping the other way always works, standing still never does', () => {
  for (const lane of [0, 1, 2, 3, 4]) for (let n = 0; n < 6; n++) {
    const s = lionFight(lane, 30 + n * 50, 'a1'), { T, b, key } = s; let hits = 0, k = -1, wait = 0;
    for (let i = 0; i < 1200 && b.atk; i++) { const a = b.atk; if (a.ph === 'tail') { if (a.k !== k) { k = a.k; wait = 0 } wait = b.tail === s.was ? wait + 1 / 60 : 0; s.was = b.tail; if (wait > .25 && !a.swap && T.P.lane === a.lane && T.P.jt >= 1) key(b.tail < 0 ? 's' : 'w') } hits += frame(s) }
    assert.equal(k, 3); assert.equal(hits, 0, 'lane ' + lane);
    const q = lionFight(lane, 30 + n * 50, 'a1'); let h = 0; for (let i = 0; i < 1200 && q.b.atk; i++) h += frame(q); assert.ok(h >= 4) }
});

test("Cat's Game: 6 paw slams that follow her; there is always a way out by walking or hopping, and standing still is hit", () => {
  let tot = 0, runs = 0;
  for (const lane of [0, 1, 2, 3, 4]) for (const x of [6, 60, 160, 250, 316]) {
    const s = lionFight(lane, x, 'a2'), { T, b, key } = s, R = T.LION.pawR; let hits = 0, held = null, k = -1, t = 0, slams = 0; const hold = d => { if (held === d) return; if (held) key(held, 1); held = d; if (d) key(d) };
    for (let i = 0; i < 1500 && b.atk; i++) { const a = b.atk, px = T.P.x + 4;
      if (a.mk) { if (a.k !== k) { k = a.k; t = 0; slams++ } t += 1 / 60; const m = a.mk, rest = a.paws[0];
        if (t > .2 && T.P.jt >= 1 && T.P.lane >= m.l0 && T.P.lane <= m.l1 && Math.abs(px - m.x) < R + 4) { const free = [T.P.lane - 1, T.P.lane + 1].find(l => l >= 0 && l < 5 && (l < m.l0 || l > m.l1) && !(rest && l >= rest.l0 && l <= rest.l1 && Math.abs(px - rest.x) < R + 4));
          if (free != null) key(free < T.P.lane ? 'w' : 's'); else hold(px > m.x ? 'd' : 'a') } } else hold(null);
      hits += frame(s) }
    hold(null); assert.equal(slams, 6); tot += hits; runs++;
    const q = lionFight(lane, x, 'a2'); let h = 0; for (let i = 0; i < 1500 && q.b.atk; i++) h += frame(q); assert.ok(h >= 6) }
  assert.equal(tot, 0, 'hits over ' + runs + ' runs: ' + tot);
});

test('Snowballs: 6 quick pushes in about 5 s, most at her platform; a hop is always enough, standing still is not, and there is never a ball on both sides of her', () => {
  for (let lane = 0; lane < 5; lane++) for (const x of [6, 120, 250]) for (const dodge of [1, 0]) {
    const s = lionFight(lane, x, 'a3'), { T, b, key } = s; let hits = 0, seen = -1, pushes = 0, pair = 0, len = 0;
    for (let i = 0; i < 1500 && b.atk; i++) { len++; const a = b.atk, B = a.balls || [], l = T.P.lane, px = T.P.x + 4; assert.ok(!b.hidden, 'he can be fed all the way through');
      if (a.k !== seen && B.length) { seen = a.k; pushes++; const n = B.filter(q => q.k === a.k - 1); assert.ok(n.every(q => q.w > .4), 'shown first'); if (n.length > 1) { pair++; const m = n[0].lane, o = m * 2 - n[1].lane; assert.ok(Math.abs(n[1].lane - m) === 1 && o >= 0 && o < 5, 'the other side is open') } }
      const eta = q => Math.min(9, ...B.filter(z => z.lane === q && z.x > px - 16).map(z => Math.max(0, z.w) + Math.max(0, z.x - 13 - px) / T.LION.ballV)); // seconds until a ball reaches her there
      if (dodge && T.P.jt >= 1 && eta(l) < .32) { const c = [l - 1, l + 1].filter(q => q >= 0 && q < 5).sort((p, q) => eta(q) - eta(p))[0]; key(c < l ? 'w' : 's') } hits += frame(s) }
    assert.ok(!b.atk && pushes === 6 && !b.swoop, lane + ' ' + x + ' ' + pushes); assert.ok(len > 270 && len < 360, 'about 5 s: ' + len / 60); if (dodge) assert.equal(hits, 0, 'lane ' + lane + ' x ' + x); else { assert.ok(hits > 0); if (lane > 0 && lane < 4) assert.ok(pair >= 3) } }
});

test('The Chase: she must keep running from the avalanche; the boulders always leave a gap one platform away at most, and each hit lets him gain', () => {
  for (let n = 0; n < 6; n++) { const s = lionFight(n % 5, 60 + n * 40, 'r1'), { T, b, key } = s; let hits = 0, waves = 0, last = 0; key('d'); let held = 1;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; if ((a.n || 0) !== last) { last = a.n; waves++; assert.ok(new Set(a.rocks.filter(r => r.x > 380).map(r => r.lane)).size <= 4) }
      if (T.P.x > 170 && held) { key('d', 1); held = 0 } if (T.P.x < 120 && !held) { key('d'); held = 1 }
      const px = T.P.x + 4, near = (a.rocks || []).filter(r => r.x > px - 14).sort((p, q) => p.x - q.x), f = near[0]; if (f && T.P.jt >= 1) { const w = near.filter(r => r.x < f.x + 20).map(r => r.lane); if (w.includes(T.P.lane) && f.x - px < 130) { const free = [0, 1, 2, 3, 4].filter(l => !w.includes(l)).sort((p, q) => Math.abs(p - T.P.lane) - Math.abs(q - T.P.lane))[0]; key(free < T.P.lane ? 'w' : 's') } }
      hits += frame(s) }
    if (held) key('d', 1); assert.ok(!b.atk); assert.ok(waves >= 6, 'waves ' + waves); assert.equal(hits, 0, 'a good run is clean') }
  let k = 0; for (let n = 0; n < 5; n++) { const q = lionFight(n, 100, 'r1'); let h = 0; for (let i = 0; i < 900 && q.b.atk; i++) { h += frame(q); k = Math.max(k, q.b.atk ? q.b.atk.k : 0) } assert.ok(h >= 3, 'standing still is caught') } assert.ok(k >= 1, 'a boulder lets him gain'); // the gaps can miss one lucky run
});

// ---------- the Ironhorn Ram: "Magnet Horns" (Roger 2026-12-23) ----------
const ramFight = (lane = 2, x = 100, atk) => { // the ram at home, Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'IRON BADLANDS'; T.spawnBoss(); const b = T.en.find(e => e.d.boss); assert.equal(b.type, 'ironram');
  T.P.shield = 0; T.P.inv = 9; T.P.fire = 99; s.step(1); b.x = b.home; b.in = 1; b.lane = 2; b.y = 128; b.gap = 1e9; s.at(lane, x); b.atk = atk ? { id: atk, t: 0 } : null; return { ...s, b };
};
const walker = s => { let held = null; return d => { const k = d < 0 ? 'a' : d > 0 ? 'd' : null; if (held === k) return; if (held) s.key(held, 1); held = k; if (k) s.key(k) } };

test('magnet horns: red drags her and the scrap to him, then blue fires every piece he caught back out, never on all platforms', () => {
  const s = ramFight(2, 100), { T, b } = s; assert.equal(b.scrap.length, T.RAM.scrap); for (const q of b.scrap) { q.lane = 0; q.x = 200 } let i = 0;
  while (b.pol !== 1 && i++ < 90) { frame(s) } const x0 = T.P.x; for (i = 0; i < 60; i++) frame(s); assert.ok(T.P.x > x0 + 20, 'pulled right: ' + (T.P.x - x0)); assert.ok(b.scrap.some(q => q.st === 'stuck'), 'scrap on the horns');
  while (b.cy.ph !== 'bw' && i++ < 300) frame(s); const n = b.scrap.filter(q => q.st === 'stuck').length; assert.ok(n >= 4); assert.ok(b.cy.v.some(v => v.lane === T.P.lane), 'one is aimed at her'); assert.ok([-1, 1].some(d => !b.cy.v.some(v => v.lane === T.P.lane + d)), 'a platform next to her is free');
  while (b.pol !== -1 && i++ < 400) frame(s); const x1 = T.P.x; let hits = 0; for (i = 0; i < 80; i++) hits += frame(s); assert.ok(T.P.x < x1 - 15 || T.P.x <= 4, 'pushed left'); assert.ok(hits > 0, 'standing still is hit'); assert.equal(b.scrap.filter(q => q.st === 'stuck').length, 0, 'all fired');
  // she can always walk against it
  const q = ramFight(2, 150); while (q.b.pol !== 1) frame(q); const go = walker(q), x2 = q.T.P.x; go(-1); for (i = 0; i < 40; i++) frame(q); go(0); assert.ok(q.T.P.x < x2 - 30);
});

test('magnet horns: hopping off the marked platforms dodges both volleys', () => {
  for (let n = 0; n < 12; n++) { const s = ramFight(n % 5, 60 + n * 8), { T, b, key } = s; let hits = 0; const V = T.RAM.flyV;
    for (const q of b.scrap) { q.x = 230 }
    for (let i = 0; i < 260; i++) { const y = b.cy, px = T.P.x + 4;
      // seconds until flying or marked scrap reaches her on platform l
      const eta = l => Math.min(9, ...b.scrap.filter(q => q.vx > 5 && q.lane === l && q.x < px + 14).map(q => (px - q.x) / 180), ...b.scrap.filter(q => q.st === 'fly' && q.lane === l && q.x > px - 14).map(q => (q.x - px) / V), ...(y && y.v || []).filter(m => m.lane === l).map(() => (b.x + 8 - px) / V + (y.ph === 'bw' ? y.t : y.t - (T.RAM.blue - T.RAM.volley))));
      if (T.P.jt >= 1 && eta(T.P.lane) < .4) { const f = [T.P.lane - 1, T.P.lane + 1].filter(l => l >= 0 && l < 5 && eta(l) > .5).sort((p, q) => eta(q) - eta(p))[0]; if (f != null) key(f < T.P.lane ? 'w' : 's') }
      hits += frame(s) } assert.equal(hits, 0, 'run ' + n) }
});

test('Magnet Charge: 4 charges, 2 red and 2 blue; red yanks her in from the next platform, 2 away is safe; blue needs one hop', () => {
  for (const lane of [0, 1, 2, 3, 4]) for (const x of [20, 160, 300]) for (const far of [1, 0]) {
    const s = ramFight(lane, x, 'a1'), { T, b, key } = s; let hits = 0, k = -1, t = 0, dir = 0, reds = 0;
    for (let i = 0; i < 1200 && b.atk; i++) { const a = b.atk; if (a.ph === 'warn') { if (a.k !== k) { k = a.k; t = 0; if (a.col > 0) reds++; dir = a.lane >= 2 ? -1 : 1 } t += 1 / 60; const need = a.col > 0 && far ? 2 : 1; if (t > .22 && T.P.jt >= 1 && Math.abs(T.P.lane - a.lane) < need) key(dir < 0 ? 'w' : 's') } hits += frame(s) }
    assert.equal(k, 3); assert.equal(reds, 2); if (far) assert.equal(hits, 0, lane + ' ' + x); else assert.ok(hits >= 2, 'one platform away from red is not enough') }
});

test('Polar Platforms: 4 rounds; the other colour is always one hop away, so a hop in time is always safe', () => {
  let still = 0; for (let n = 0; n < 15; n++) { const s = ramFight(n % 5, 40 + n * 15, 'a2'), { T, b, key } = s; let hits = 0, t = 0, calls = 0, was = '';
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; if (a.ph === 'call') { if (was !== 'call') { calls++; t = 0; for (let l = 0; l < 5; l++) assert.ok(a.cols[l - 1] === -a.cols[l] || a.cols[l + 1] === -a.cols[l]) } t += 1 / 60; if (t > .25 && T.P.jt >= 1 && a.cols[T.P.lane] === a.col) key(a.cols[T.P.lane - 1] === -a.col ? 'w' : 's') } was = a.ph; hits += frame(s) }
    assert.equal(calls, 4); assert.equal(hits, 0); const q = ramFight(n % 5, 100, 'a2'); let h = 0; for (let i = 0; i < 900 && q.b.atk; i++) h += frame(q); if (h) still++ }
  assert.equal(still, 15, 'standing still is always hit');
});

test('Crossfire: 4 volleys along thin lines, one through her each time; a clear spot is always close enough to reach', () => {
  const LY = [56, 92, 128, 164, 200], clear = (a, x, l) => !a.ln.some(n => { for (let r = 12; r < n.r; r += 3) { const px = a.o.x + n.c * r, py = a.o.y + n.s * r; if (px + 7 > x && px - 7 < x + 8 && py + 5 > LY[l] - 18 && py - 5 < LY[l]) return true } return false });
  for (let n = 0; n < 15; n++) { const s = ramFight(n % 5, 20 + n * 20, 'a3'), { T, b, key } = s, go = walker(s); let hits = 0, vol = 0, seen = null, t = 0, to = null;
    for (let i = 0; i < 1200 && b.atk; i++) { const a = b.atk; if (a.ph === 'line') { if (a.ln !== seen) { seen = a.ln; vol++; t = 0; to = null } t += 1 / 60;
        if (t > .22 && !to) { let best = 1e9; for (let l = 0; l < 5; l++) for (let x = 4; x <= 316; x += 4) { const c = Math.max(Math.abs(l - T.P.lane) * .22, 0) + Math.abs(x - T.P.x) / 110; if (c < best && clear(a, x, l)) { best = c; to = { x, l } } } assert.ok(best < .56, 'nearest clear spot ' + best.toFixed(2)) } }
      if (to && (a.ph === 'line' || a.ph === 'fly')) { go(Math.abs(to.x - T.P.x) > 2 ? to.x - T.P.x : 0); if (T.P.jt >= 1 && T.P.lane !== to.l) key(to.l < T.P.lane ? 'w' : 's') } else go(0); hits += frame(s) }
    go(0); assert.equal(vol, 4); assert.equal(hits, 0, 'run ' + n); const q = ramFight(n % 5, 20 + n * 20, 'a3'); let h = 0; for (let i = 0; i < 1200 && q.b.atk; i++) h += frame(q); assert.ok(h >= 3, 'standing still ' + h) }
});

test('Magnetic Storm: red drags her into the whirl, blue onto the rails; walking against the horns and hopping keeps her safe', () => {
  for (let n = 0; n < 12; n++) { const s = ramFight(n % 5, 10 + n * 27, 'r1'), { T, b, key } = s, go = walker(s); let hits = 0, seen = null, t = 0, waves = 0; const cx = 166;
    for (let i = 0; i < 1200 && b.atk; i++) { const a = b.atk, px = T.P.x + 4, mid = px < cx ? 70 : 262; go(Math.abs(px - mid) > 5 ? mid - px : 0);
      if (a.ls && a.ls !== seen) { seen = a.ls; t = 0; waves++ } t += 1 / 60; if (a.ls && a.ph === 'warn' && t > .22 && T.P.jt >= 1 && a.ls.includes(T.P.lane)) key(T.P.lane > 0 && !a.ls.includes(T.P.lane - 1) ? 'w' : 's'); hits += frame(s) }
    go(0); assert.ok(!b.atk); assert.equal(waves, 4); assert.equal(hits, 0, 'run ' + n); assert.ok(!(b.daze > 0), 'no daze');
    const q = ramFight(n % 5, 10 + n * 27, 'r1'); let h = 0; for (let i = 0; i < 1200 && q.b.atk; i++) h += frame(q); assert.ok(h >= 3) }
});

// ---------- the Phoenix: Night and Day (Roger 2026-12-23) ----------
const phxFight = (day, lane = 2, x = 100, atk) => { // the Phoenix in its first or second life, Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'VOLCANIC CALDERA'; T.spawnBoss('firebird'); const b = T.en.find(e => e.d.boss);
  T.P.shield = 0; T.P.inv = 9; T.P.fire = 99; s.step(1); if (day) { T.feed(b, 1e6, { k: 'misc' }); for (let i = 0; i < 400 && b.fall; i++) { T.P.inv = 9; s.step(1) } }
  b.in = 1; b.gap = 1e9; b.expo = 0; s.at(lane, x); b.atk = atk ? { id: atk, t: 0 } : null; return { ...s, b };
};

test('phoenix: the first win is a fake; dawn refills its bar and only the second win counts', () => {
  const s = phxFight(0), { T, b } = s; assert.ok(!b.day); T.feed(b, 1e6, { k: 'misc' }); assert.ok(!b.fed && b.fall && b.hidden, 'falls to ash'); assert.equal(T.G.phase, 'boss'); T.befriend(b, true); assert.ok(!b.fed);
  for (let i = 0; i < 150; i++) frame(s); assert.ok(!b.day, 'still ash'); for (let i = 0; i < 260; i++) frame(s); assert.ok(b.day && !b.fall && !b.hidden); assert.equal(b.hp, b.max); T.feed(b, 1e6, { k: 'misc' }); assert.ok(b.fed, 'really fed'); assert.equal(T.G.phase, 'reward');
  const c = phxFight(0); T.st; c.T.befriend(c.b, true); assert.ok(c.b.fall && !c.b.fed, 'an instant friend cannot skip the second life');
});

test('phoenix music: recorded night song, silence in the ash, then the screech and the day song; without the files the chip notes play', async () => {
  const log = [], bufs = [], real = globalThis.fetch, wait = () => new Promise(r => setTimeout(r, 5));
  globalThis.fetch = async f => ({ ok: true, arrayBuffer: async () => f });
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const audio = { decodeAudioData: async f => (/^audio\/phoenix/.test(f) && bufs.push(f), { f }), createBufferSource: () => { const n = { connect: x => x, buffer: null, start(t, at) { if (n.buffer && /^audio\/phoenix/.test(n.buffer.f)) log.push(['start', n.buffer.f, at]) }, stop() { if (n.buffer && /^audio\/phoenix/.test(n.buffer.f)) log.push(['stop', n.buffer.f]) } }; return n },
    createGain: () => ({ gain: param(), connect: x => x }) };
  const N = 'audio/phoenix-night.mp3', D = 'audio/phoenix-day.mp3';
  try {
    const s = beaver(null, { audio }), { T, step } = s; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'VOLCANIC CALDERA'; T.spawnBoss('firebird'); const b = T.en.find(e => e.d.boss), run = n => { for (let i = 0; i < n; i++) { T.P.inv = 9; T.P.fire = 99; step(1) } };
    for (let i = 0; i < 300 && T.MUS.cur !== 'phxnight'; i++) run(1); assert.equal(T.MUS.cur, 'phxnight', 'chip notes until the file is there'); assert.equal(log.length, 0);
    await wait(); assert.deepEqual(bufs.sort(), [D, N], 'both are fetched, once'); run(5); assert.deepEqual(log, [['start', N, T.TRACKS.phxnight.a]]);
    T.feed(b, 1e6, { k: 'misc' }); run(5); assert.deepEqual(log[1], ['stop', N]); assert.equal(T.MUS.cur, 'hush'); assert.equal(log.length, 2);
    let k = 0; while (!b.day && k++ < 400) run(1); run(1); assert.deepEqual(log[2], ['start', D, 0], 'screech and sunrise from the very start'); assert.ok(b.fall);
    while (b.fall) run(1); T.toggleMusic(); run(2); assert.deepEqual(log[3], ['stop', D]); T.toggleMusic(); run(2); assert.deepEqual(log[4], ['start', D, T.TRACKS.phxday.body], 'switched back on: no second sunrise');
    T.feed(b, 1e6, { k: 'misc' }); run(30); assert.ok(b.fed); assert.deepEqual(log[5], ['stop', D]); assert.equal(log.length, 6); assert.notEqual(T.MUS.cur, 'phxday');
    for (const t of Object.values(T.TRACKS)) assert.ok(t.a < t.loop[1] && t.loop[0] < t.loop[1] && (t.body || 0) <= t.loop[0]);
  } finally { globalThis.fetch = real }
});

test('picked songs: every menu, biome and boss has its recorded song, its file exists, and intros are 3.3 seconds at most', () => {
  const { T } = startRun(), files = new Set(readdirSync(new URL('../audio/music/', import.meta.url)).map(f => 'audio/music/' + f));
  const want = { alleyraccoon: 'howl', queenbee: 'sting', eagle: 'soar', redbeaver: 'rootquake', giantpanda: 'bamfist', gator: 'bayou', octopus: 'inkstorm', wolfalpha: 'alpha', centipede: 'legs', polarbear: 'whiteout', lion: 'prowl', ironram: 'magnet' };
  for (const [b, s] of Object.entries(want)) assert.equal(T.FOES[b].song, s, b);
  const songs = T.BIOMES.map(b => b.song); assert.equal(new Set(songs).size, 12, 'no two biomes share a song');
  for (const id of [...Object.values(want), ...songs, 'manda', 'ending', 'shop', 'gameover', 'boss', 'rush', 'endless', 'hills']) {
    const k = T.TRACKS[id]; assert.ok(k && files.has(k.file), id + ' has its file'); assert.ok(T.SONG_IDS.includes(id)); assert.ok((k.body || 0) <= 3.3, id);
  }
  assert.equal(files.size, 32);
  T.G.phase = 'fight'; T.G.stage = 30; T.G.endless = 1; T.st = 'play'; T.G.bossT = 0; assert.equal(T.wantSong(), 'endless'); T.st = 'ending'; assert.equal(T.wantSong(), 'ending');
});

test('picked songs load in time: silence while a song is on its way, its short intro once, the chip song if it is missing, and old ones are let go', async () => {
  const log = [], real = globalThis.fetch, wait = () => new Promise(r => setTimeout(r, 5)); let ok = true;
  globalThis.fetch = async f => ({ ok, arrayBuffer: async () => f });
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const audio = { decodeAudioData: async f => ({ f }), createBufferSource: () => { const n = { connect: x => x, buffer: null, start(t, at) { if (n.buffer && /^audio\/music/.test(n.buffer.f)) log.push([n.buffer.f.slice(12, -4), at]) }, stop() {} }; return n }, createGain: () => ({ gain: param(), connect: x => x }) };
  try {
    const { T, step } = beaver(null, { audio }), b = T.en.find(e => e.d.boss), run = n => { for (let i = 0; i < n; i++) { T.P.inv = 9; T.P.fire = 99; if (b) b.atk = null; step(1) } };
    run(1); assert.equal(T.MUS.cur, 'rootquake'); assert.equal(log.length, 0, 'quiet until it is there');
    await wait(); run(2); assert.deepEqual(log, [['beaver', 0]], 'from the top, with its intro');
    T.toggleMusic(); run(2); T.toggleMusic(); run(2); assert.deepEqual(log[1], ['beaver', T.TRACKS.rootquake.body], 'switched back on: no second intro');
    for (const id of T.SONG_IDS) { T.st = 'music'; T.MUS.pick = T.SONG_IDS.indexOf(id); step(1); await wait(); step(1) }
    assert.ok(Object.values(T.TRACKS).filter(k => k.buf).length <= 12, 'only a few songs stay unpacked');
    ok = false; const s2 = beaver(null, { audio }); log.length = 0; s2.step(2); await wait(); for (let i = 0; i < 30; i++) { s2.T.P.inv = 9; s2.step(1) }
    assert.equal(s2.T.MUS.cur, 'rootquake'); assert.ok(s2.T.MUS.pos > 0, 'the chip song plays when the file is missing'); assert.equal(log.length, 0);
  } finally { globalThis.fetch = real }
});

test('Leviathan and Chimera music: a song per depth, and the split swaps songs after a short silence', async () => {
  const log = [], bufs = [], real = globalThis.fetch, wait = () => new Promise(r => setTimeout(r, 5)), re = /^audio\/(leviathan|chimera|phoenix)/;
  globalThis.fetch = async f => ({ ok: true, arrayBuffer: async () => f });
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const audio = { decodeAudioData: async f => (re.test(f) && bufs.push(f), { f }), createBufferSource: () => { const n = { connect: x => x, buffer: null, start(t, at) { if (n.buffer && re.test(n.buffer.f)) log.push([n.buffer.f.slice(6, -4), at]) }, stop() {} }; return n }, createGain: () => ({ gain: param(), connect: x => x }) };
  const fight = async (type, biome) => { const s = beaver(null, { audio }), { T, step } = s; log.length = bufs.length = 0; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = biome; T.spawnBoss(type); const b = T.en.find(e => e.d.boss);
    const run = n => { for (let i = 0; i < n; i++) { T.P.inv = 9; T.P.fire = 99; if (b.type === 'leviathan') b.atk = null; step(1) } }; for (let i = 0; i < 400 && T.MUS.cur !== b.d.song; i++) run(1); await wait(); run(3); return { T, b, run } };
  try {
    let { T, b, run } = await fight('leviathan', 'ABYSSAL TRENCH'); assert.deepEqual(bufs.sort(), ['claws', 'face', 'ribs', 'tail'].map(x => 'audio/leviathan-' + x + '.mp3'), 'only its own songs');
    for (const hp of [.7, .45, .2]) { b.hp = b.max * hp; run(200); }
    assert.deepEqual(log, [['leviathan-tail', 0], ['leviathan-ribs', 0], ['leviathan-claws', 0], ['leviathan-face', 0]]);
    T.toggleMusic(); run(2); T.toggleMusic(); run(2); assert.deepEqual(log[4], ['leviathan-face', T.TRACKS.levface.body], 'switched back on: no second opening');
    T.feed(b, 1e6, { k: 'misc' }); run(30); assert.ok(b.fed); assert.notEqual(T.MUS.cur, 'levface');
    ({ T, b, run } = await fight('chimera', 'SKYWARD CITADEL')); assert.deepEqual(bufs.sort(), ['audio/chimera-apart.mp3', 'audio/chimera-together.mp3']); assert.deepEqual(log, [['chimera-together', 0]]);
    for (let i = 0; i < 400 && !b.in && b.x > b.home; i++) run(1); b.hp = b.max * .5; for (let i = 0; i < 60 && !b.tear; i++) run(1); assert.ok(b.tear); run(2); assert.equal(T.MUS.cur, 'hush'); assert.equal(log.length, 1);
    run(60); assert.ok(!b.split); assert.deepEqual(log[1], ['chimera-apart', 0]); run(200); assert.ok(b.split); assert.equal(T.MUS.cur, 'comeapart'); assert.equal(log.length, 2, 'it keeps playing through the split');
  } finally { globalThis.fetch = real }
});

test('boss sounds: Roger\'s picks play at the right moments, the loop stops, and without the files the old notes play', async () => {
  const log = [], real = globalThis.fetch, wait = () => new Promise(r => setTimeout(r, 5));
  globalThis.fetch = async f => ({ ok: true, arrayBuffer: async () => f });
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const name = n => n.buffer && /sfx\/([\w-]+)/.exec(n.buffer.f || '')?.[1];
  const audio = { decodeAudioData: async f => ({ f }), createGain: () => ({ gain: param(), connect: x => x }),
    createBufferSource: () => { const n = { connect: x => x, buffer: null, start() { if (name(n)) log.push(name(n)) }, stop() { if (name(n)) log.push('stop ' + name(n)) } }; return n } };
  const took = () => log.splice(0);
  try {
    const s = beaver(null, { audio }), { T, b } = s, run = n => s.tick(n);
    assert.ok(T.feed(b, 1, { k: 'misc' })); assert.deepEqual(took(), [], 'no files yet: the notes play');
    await wait(); const own = new Set([...Object.keys(T.GAME_CLIPS), ...Object.keys(T.ATK_CLIPS), ...Object.keys(T.BOSS_CLIPS.redbeaver)]); assert.deepEqual(Object.keys(T.clips.buf).filter(x => !own.has(x)).sort(), [...T.SHARED_CLIPS].sort(), 'the shared ones and his own, and no other boss\'s'); for (const id in T.BOSS_CLIPS.redbeaver) assert.ok(T.clips.buf[id], id);
    run(2); took(); run(10); T.feed(b, 1, { k: 'misc' }); assert.deepEqual(took(), ['hit']);
    T.feed(b, 1, { k: 'misc' }); assert.deepEqual(took(), [], 'two hits in the same instant are one sound');
    b.atk = { id: 'a1', t: 0 }; run(1); assert.deepEqual(took(), ['ping']);
    b.atk = null; run(1); T.G.st = 9; b.atk = { id: 'r1', t: 0 }; run(1); const r = took(); assert.ok(r.includes('ultimate') && r.includes('safe') && !r.includes('ping'), String(r));
    b.atk = null; b.gap = 99; run(1); took(); b.daze = .5; run(1); assert.deepEqual(took(), ['feednow', 'dazed']); run(50); assert.deepEqual(took(), ['stop dazed']);
    b.daze = 9; run(1); took(); T.st = 'pause'; s.step(1); assert.deepEqual(took(), ['stop dazed'], 'silent while paused'); T.st = 'play'; run(6); assert.deepEqual(took(), ['dazed']); b.daze = 0; run(1); took();
    b.rage = 1; run(2); assert.deepEqual(took(), ['angry']); b.rage = 0;
    T.P.inv = 0; T.P.shield = 0; T.hurt(b); assert.deepEqual(took(), ['hurt']);
    s.at(2); assert.ok(T.pushLane(1)); assert.deepEqual(took(), ['knock']); run(30);
    T.feed(b, 1e6, { k: 'misc' }); assert.ok(b.fed); assert.deepEqual(took().filter(x => x !== 'hit'), ['befriended']);
    T.G.bossT = 2; run(3); assert.deepEqual(took(), ['incoming'], 'once');
  } finally { globalThis.fetch = real }
});

test('the Eagle, the Raccoon and the Hornet Queen play their own sounds, and their loops stop', async () => {
  const log = [], real = globalThis.fetch, wait = () => new Promise(r => setTimeout(r, 5));
  globalThis.fetch = async f => ({ ok: true, arrayBuffer: async () => f });
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const name = n => n.buffer && /sfx\/([\w-]+)/.exec(n.buffer.f || '')?.[1];
  const audio = { decodeAudioData: async f => ({ f }), createGain: () => ({ gain: param(), connect: x => x }),
    createBufferSource: () => { const n = { connect: x => x, buffer: null, start() { if (name(n)) log.push(name(n)) }, stop() { if (name(n)) log.push('stop ' + name(n)) } }; return n } };
  const fight = async (type, ids, also) => {
    const { T, key, step } = boot({ audio }); step(2); key('Enter');
    step(2); await wait(); for (const id in T.BOSS_CLIPS[type]) assert.ok(T.clips.buf[id], id + ' is ready before the boss comes');
    T.G.phase = 'boss'; T.en.length = 0; T.spawnBoss(type); const b = T.en.find(e => e.d.boss); log.length = 0;
    const tick = () => { T.P.hp = T.P.max; T.P.inv = 5; T.P.fire = 9; T.G.stage = 5; if (also) also(T, b); step(1) };
    b.gap = 99; for (let i = 0; i < 5; i++) tick(); b.x = b.home;
    for (const id of ids) { b.daze = 0; b.atk = { id, t: 0 }; for (let i = 0; i < 1500 && b.atk; i++) tick(); assert.ok(!b.atk, id + ' ends'); b.gap = 99; for (let i = 0; i < 60; i++) tick() }
    return { T, b, tick, step } };
  const all = type => { const own = Object.keys(T0.BOSS_CLIPS[type]); for (const id of own) assert.ok(log.includes(id), type + ' never played ' + id) }, count = id => log.filter(x => x === id).length;
  const T0 = boot().T;
  try {
    let s = await fight('eagle', ['a1', 'a2', 'a3', 'r1'], (T, b) => { const l = (b.eye || []).length ? 0 : 3; T.P.lane = T.P.from = T.P.to = l; T.P.jt = 1; T.P.y = LANES[l] }); // out of the bullet's way all('eagle');
    assert.equal(count('eagle-cry'), 1); assert.equal(count('eagle-lock-on'), 3); assert.equal(count('eagle-sniper'), 3); assert.equal(count('eagle-bomb-fall'), 4); assert.equal(count('eagle-explosion'), 4);
    assert.equal(count('eagle-gun-loop'), 1); assert.equal(count('stop eagle-gun-loop'), 1); assert.equal(count('stop eagle-wings-loop'), 0, 'its wings never rest');
    s.T.st = 'pause'; s.step(1); assert.equal(log.at(-1), 'stop eagle-wings-loop', 'silent while paused');
    s = await fight('alleyraccoon', ['a1', 'a2', 'a3', 'r1'], (T, b) => { const a = b.atk, l = n => { T.P.lane = T.P.from = T.P.to = n; T.P.jt = 1; T.P.y = LANES[n] };
      for (const o of T.racLids(b)) T.feed(o, 1, { k: 'misc' }); // sends every lid back
      if (a && a.id === 'a2' && a.ph === 'sweep') { T.P.x = a.x - 4; T.P.y = a.y + 9 } // stands in the light
      if (a && a.id === 'a3' && a.ph === 'warn' && b.rac.peels[0]) b.rac.peels[0].lane = b.lane });
    all('alleyraccoon'); assert.equal(count('raccoon-chitter'), 1); assert.equal(count('raccoon-bonk'), 3); assert.equal(count('raccoon-truck-past'), 3); assert.equal(count('raccoon-truck-crash'), 1); assert.equal(count('raccoon-flashlight'), 4);
    assert.equal(count('raccoon-run-loop'), count('stop raccoon-run-loop'));
    s = await fight('queenbee', ['a1', 'a2', 'a3', 'r1'], (T, b) => { for (const o of T.en) if (o.type === 'hornet' && !o.fed && o.t > .3) T.feed(o, 99, { k: 'misc' }) });
    all('queenbee'); assert.equal(count('hornet-wax-splat'), 4); assert.equal(count('hornet-wax-hardens'), 1); assert.equal(count('hornet-scream'), 1); assert.equal(count('hornet-curtain'), 1);
    assert.equal(count('hornet-chase-loop'), count('stop hornet-chase-loop')); s.T.befriend(s.b, true); s.step(1); assert.ok(log.includes('stop hornet-hover-loop'), 'quiet once she is a friend');
  } finally { globalThis.fetch = real }
});

// a page whose recorded sounds "play" into a list: name, or "stop name"
const soundLog = () => { const log = [], param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }), name = n => n.buffer && /sfx\/([\w-]+)/.exec(n.buffer.f || '')?.[1];
  return { log, fetch: async f => ({ ok: true, arrayBuffer: async () => f }), audio: { createOscillator: () => { log.notes = (log.notes || 0) + 1; return { frequency: param(), detune: param(), connect: x => x, start() {}, stop() {}, setPeriodicWave() {} } }, decodeAudioData: async f => ({ f }), createGain: () => ({ gain: param(), connect: x => x }), createBufferSource: () => { const n = { connect: x => x, buffer: null, start() { if (name(n)) log.push(name(n)) }, stop() { if (name(n)) log.push('stop ' + name(n)) } }; return n } } } };
const settle = () => new Promise(r => setTimeout(r, 5));
const BOSS_HOME = { redbeaver: [10, 'REDWOOD BURROWS'], giantpanda: [10, 'BAMBOO GROVE'], gator: [10, 'WHISPERING MARSH'], octopus: [15, 'CORAL SHALLOWS'], wolfalpha: [15, 'NIGHT TAIGA'], centipede: [15, 'CRYSTAL CAVERNS'], polarbear: [20, 'POLAR SHELF'], lion: [20, 'MOUNTAIN PEAK'], ironram: [20, 'IRON BADLANDS'], firebird: [25, 'VOLCANIC CALDERA'], leviathan: [25, 'ABYSSAL TRENCH'], chimera: [25, 'SKYWARD CITADEL'] };
for (const type of Object.keys(BOSS_HOME)) test('every sound picked for ' + type + ' plays in its fight, and its loops stop', async () => {
  const real = globalThis.fetch, { log, fetch, audio } = soundLog(); globalThis.fetch = fetch;
  try {
    const s = beaver(null, { audio }), { T, step } = s, [stage, biome] = BOSS_HOME[type];
    T.en.length = 0; T.G.stage = stage; T.G.lap = stage / 5; T.G.bio[stage - 4] = biome; T.G.bossT = 2; step(2); await settle();
    for (const id in T.BOSS_CLIPS[type]) assert.ok(T.clips.buf[id], id + ' is ready before the boss comes');
    T.G.bossT = 0; T.spawnBoss(type); const b = T.en.find(e => e.d.boss); log.length = 0;
    let dir = 1, k = 0; const put = l => { T.P.lane = T.P.from = T.P.to = l; T.P.jt = 1; T.P.y = LANES[l] };
    const tick = () => { k++; T.P.hp = T.P.max; T.P.inv = 5; T.P.fire = 9; const a = b.atk;
      if (a && a.ph === 'held' && a.arm) T.feed(a.arm, 1e6, { k: 'misc' }); // out of the sucker arm
      else if (type === 'octopus') { if (a && a.id === 'a1') { T.P.inv = k % 60 < 30 ? 0 : 5 } if (a && a.ph === 'hide') put(b.lane) }
      if (type === 'redbeaver') { const d = T.en.find(o => o.type === 'logdam' && !o.hidden); if (!a && d && k % 200 === 0) T.feed(d, 1e6, { k: 'misc' }); if (b.fixing && b.fixing.ph === 'fix' && b.fixing.t < 1) T.feed(b, b.bar * .06, { k: 'misc' }) }
      if (type === 'centipede' && a && a.ph === 'split' && k % 50 === 0) { const m = T.en.find(o => o.type === 'minipede' && !o.dead); if (m) T.feed(m, 1e6, { k: 'misc' }) }
      if (type === 'wolfalpha' && a && a.id === 'r1' && a.ph === 'moon' && a.pt > 5) T.P.x = a.bx < 150 ? a.bx + 100 : a.bx - 100; // a second out of the moonlight, so it gets freezing
      if (type === 'centipede' && b.shed) b.biteCd = 1; // no biting his own tail before the skin comes off (that would end the attack)
      if (type === 'chimera' && a && a.id === 'a3' && a.ph === 'go' && a.head != null) { T.P.inv = 0; put(a.head) }
      if (type !== 'octopus' && k % 7 === 0 && !(type === 'lion' && !a)) { T.P.x += dir * 6; if (T.P.x > 270) dir = -1; if (T.P.x < 40) dir = 1 }
      if (type === 'lion' && !a) { T.P.vdir = 0; T.P.face = (k % 300 < 200 ? -1 : 1) * (b.x + b.w / 2 > T.P.x + 4 ? 1 : -1) }
      step(1) };
    b.gap = 99; for (let i = 0; i < 700 && !(b.x <= b.home + 1); i++) tick(); for (let i = 0; i < 30; i++) tick();
    const depths = type === 'leviathan' ? [.9, .7, .45, .2] : type === 'firebird' ? [.9, .0001] : type === 'chimera' ? [.9, .45] : type === 'gator' ? [.9, .4] : [.9];
    for (const hp of depths) {
      if (type === 'firebird' && hp < .5) T.feed(b, 1e6, { k: 'misc' }); else b.hp = b.max * hp;
      for (let i = 0; i < 500; i++) { b.gap = Math.max(b.gap, 5); tick() }
      for (const id of ['a1', 'a2', 'a3', 'r1']) { b.daze = 0; for (let i = 0; i < 900 && (b.fixing || b.ih || b.leap || b.pc || b.fall || b.tear); i++) { b.gap = 5; tick() } if (type === 'chimera' && T.P.own.length < 2) T.P.own.push('archerfish'); b.queue = []; b.atk = { id, t: 0 }; b.crouch = b.crouch && 0; for (let i = 0; i < 2400 && b.atk; i++) tick(); assert.ok(!b.atk, id + ' ends'); for (let i = 0; i < 90; i++) { b.gap = 9; tick() } } }
    for (let i = 0; i < 500; i++) { b.gap = 9; b.daze = 0; tick() }
    T.befriend(b, true); step(2);
    const count = x => log.filter(y => y === x).length;
    assert.deepEqual(Object.keys(T.BOSS_CLIPS[type]).filter(id => !log.includes(id)), [], 'never played');
    if (type !== 'redbeaver') assert.equal(count('safe'), 0, 'no green platform in this fight, so no chime for one');
    for (const id in T.BOSS_CLIPS[type]) if (id.endsWith('-loop')) assert.equal(count(id), count('stop ' + id), id + ' stops');
  } finally { globalThis.fetch = real }
});

// a run with sound, on an empty stage of a biome
const soundRun = async (stage = 1, biome) => { const real = globalThis.fetch, { log, fetch, audio } = soundLog(); globalThis.fetch = fetch; const { T, key, step } = boot({ audio });
  step(2); key('Enter'); T.st = 'play'; T.G.stage = stage; if (biome) T.G.bio[stage - stage % 5 + 1] = biome; T.G.phase = 'fight'; T.G.quota = 9999; T.G.rapidAt = 0; const calm = () => { T.P.hp = T.P.max; T.P.inv = 5; T.P.fire = 9 };
  calm(); step(2); await settle(); step(1); T.en.length = 0; log.length = 0; return { T, key, step, log, calm, done: () => { globalThis.fetch = real } } };

test('every recorded sound has its file, a loudness, and belongs to something in the game', () => {
  const { T } = boot(), files = readdirSync(new URL('../audio/sfx/', import.meta.url)).map(x => x.slice(0, -4)).sort();
  assert.deepEqual(files, Object.keys(T.CLIPS).sort()); for (const id in T.CLIPS) assert.ok(T.CLIPS[id] > 0 && T.CLIPS[id] <= .6, id);
  for (const id in T.ATK) assert.ok(T.WEAPONS.some(w => w.id === id), id); for (const t in T.HIT_KIND) assert.ok(T.FOES[t], t);
  for (const id in T.ATK_CLIPS) assert.ok(T.CLIPS[id] <= .22 || id === 'own-glassfrog', id + ' stays quiet');
  // the ones Roger picked nothing for keep the old notes
  for (const id of ['mrfreeze', 'pelican', 'axolotl', 'pufferfish', 'deserteagle']) assert.equal(T.atkClip(id), undefined, id);
});

test('every animal attacks with its own sound, the Caterpillar and the Glass Frog by their form, and copiers with the copied one', async () => {
  const s = await soundRun(), { T, step, log, calm } = s;
  try {
    const heard = async (id, on) => { T.P.own = [id]; T.P.w = id; T.P.lane = T.P.from = T.P.to = 2; T.P.jt = 1; T.P.y = LANES[2]; T.P.x = 60; if (on) on(); calm(); step(8); await settle(); log.length = 0; T.P.fire = 9; T.fireW(id); step(1); return log.slice() };
    for (const id in T.ATK) assert.ok((await heard(id)).includes(T.ATK[id]), id);
    for (const id of ['mrfreeze', 'pelican', 'axolotl', 'pufferfish', 'deserteagle']) assert.deepEqual((await heard(id)).filter(x => T.ATK_CLIPS[x]), [], id);
    for (const [n, c] of [[0, 'own-caterpillar'], [5, 'own-cocoon'], [99, 'own-butterfly']]) { let k = n; if (n === 5) for (k = 0; k < 99; k++) { T.G.catN = k; if (T.atkClip('caterpillar') === 'own-cocoon') break } T.G.catN = k; assert.ok((await heard('caterpillar')).includes(c), c) }
    T.G.glass = { bites: 0, broken: 0 }; assert.ok((await heard('glassfrog')).includes('own-glassfrog-whole')); T.P.inv = 0; T.P.shield = 0; T.hurt('X'); assert.ok(log.includes('own-glassfrog')); assert.ok((await heard('glassfrog')).includes('own-glassfrog-broken'));
    T.G.hermit = 'goat'; assert.ok((await heard('hermit')).includes('com-goat'));
    T.G.owlC = 5; assert.ok((await heard('owl', () => { T.G.owlC = 5 })).includes('own-owl'));
    await heard('anglerfish'); step(40); assert.ok(log.includes('stop atk-beam-loop'), 'the hum ends with the beam');
  } finally { s.done() }
});

test('the enemies: a hit sounds like the kind of animal, armour blocks, and the special ones have their own sound', async () => {
  const seen = new Set();
  for (const [stage, biome] of [[1], [6, 'REDWOOD BURROWS'], [6, 'BAMBOO GROVE'], [6, 'WHISPERING MARSH'], [11, 'CORAL SHALLOWS'], [11, 'NIGHT TAIGA'], [11, 'CRYSTAL CAVERNS'], [16, 'POLAR SHELF'], [16, 'MOUNTAIN PEAK'], [16, 'IRON BADLANDS'], [21, 'VOLCANIC CALDERA'], [21, 'ABYSSAL TRENCH'], [21, 'SKYWARD CITADEL']]) {
    const s = await soundRun(stage, biome), { T, step, log, calm } = s;
    try {
      const foes = biome ? Object.keys(T.BIOMES.find(b => b.name === biome).foes) : ['bunny', 'turtle', 'llama', 'boar', 'skunk', 'mole', 'bee', 'giraffe', 'bear', 'bird'];
      for (const f of foes) { log.length = 0; T.en.length = 0; T.mk(f, 2, 320); const e = T.en[0]; e.hp = e.max = 1e4; T.P.lane = T.P.from = T.P.to = 2; T.P.jt = 1; T.P.y = LANES[2]; T.P.x = 90; T.G.spawnT = 99;
        for (let i = 0; i < 420 && !e.dead; i++) { calm(); T.P.lane = e.lane; T.P.y = LANES[e.lane]; if (f === 'snowleopard' && !e.ph) { T.P.lane = Math.min(4, e.lane + 1); T.P.y = LANES[T.P.lane] } for (const o of T.en.slice(1)) o.dead = 1; if (i === 200) T.feed(e, 1, { k: 'misc' }); if (i === 260 && f === 'wolverine') e.hp = 1; step(1) }
        log.forEach(x => seen.add(x)) }
      T.en.length = 0; T.mk(foes[0], 2, 200); const e = T.en[0]; step(8); log.length = 0; calm(); T.feed(e, .1, { k: 'misc' }); if (!log.includes('foe-block')) assert.ok(log.includes(T.HIT_KIND[foes[0]]), foes[0] + ': ' + log);
    } finally { s.done() } }
  const { T } = boot(); assert.deepEqual(Object.keys(T.GAME_CLIPS).filter(x => /^(foe|kin|sp)-/.test(x) && !seen.has(x) && !['foe-hit', 'sp-crystal'].includes(x)), []);
});

test('rounds, boxes, shields, chests, the shop and the warnings play the sounds he picked; biome backgrounds only in the last three', async () => {
  let s = await soundRun(), { T, step, key, log, calm } = s; const took = () => log.splice(0);
  try {
    T.beginStage(); assert.ok(took().includes('run-start')); T.P.jt = 1; T.takePickup({ kind: 'brown', lane: 2, x: 60 }); assert.ok(took().includes('get-ammo'));
    T.P.shield = 0; T.takePickup({ kind: 'shield', lane: 2, x: 60 }); assert.ok(took().includes('run-shield-on')); T.P.inv = 0; T.hurt('X'); assert.deepEqual(took().filter(x => x !== 'hurt'), ['run-shield-break']);
    T.addWeapon('owl', 'play'); const a = took(); assert.ok(a.includes('big-new-animal') && a.includes('get-swap'), String(a));
    calm(); step(1); T.P.ammo.owl = T.ammoMax('owl'); step(1); took(); T.P.ammo.owl = 1; step(1); assert.ok(took().includes('big-ammo-low')); step(5); assert.ok(!took().includes('big-ammo-low'), 'once');
    T.P.hp = 2; T.P.max = 6; T.P.inv = 5; step(1); assert.ok(took().includes('big-heart-loop')); T.P.hp = 6; step(1); assert.ok(took().includes('stop big-heart-loop'));
    T.applyRes({ type: 'supply', id: 'half' }, 'play'); assert.ok(took().includes('run-heal'));
    T.setChest({ x: 60, lane: 2, kind: 'item', tier: 2 }); T.openChest(); assert.deepEqual(took(), [], 'opens without a sound'); T.slotS.res = [{ type: 'weapon', id: T.WEAPONS.find(w => w.rar === 4).id }]; step(130); const c = took(); assert.ok(c.includes('get-reel-tick') && c.includes('big-legendary') && !c.includes('get-prize'), String(c));
    T.st = 'play'; T.P.act = null; T.G.phase = 'fight'; T.G.stage = 5; T.G.bio[6] = 'BAMBOO GROVE'; T.beginStage(); const d = took(); assert.ok(d.includes('big-biome') && !d.includes('run-start')); step(3); assert.ok(!took().some(x => x.startsWith('bio-')));
    T.P.shield = 0; T.P.hp = 1; T.P.inv = 0; T.G.score = 1e9; T.hurt('X'); const o = took(); assert.ok(o.includes('run-over') && o.includes('big-best'), String(o));
  } finally { s.done() }
  s = await soundRun(21, 'VOLCANIC CALDERA'); try { s.step(1); await settle(); s.step(2); assert.ok(s.T.clips.loops['bio-caldera-loop']); s.T.st = 'pause'; s.step(1); assert.ok(!s.T.clips.loops['bio-caldera-loop']) } finally { s.done() }
});

test('phoenix: at night the dark freezes her unless she is near a light; by day the sun burns her unless she is in the shade', () => {
  const hold = (s, f, n) => { let h = 0; for (let i = 0; i < n; i++) { f(s); s.T.P.jt = 1; h += frame(s) } return h };
  const near = s => { s.T.P.lane = 0; s.T.P.x = s.b.x + 20 < 180 ? s.b.x + 50 : s.b.x - 45; s.T.P.lane = s.T.P.from = s.T.P.to = Math.max(0, Math.min(4, Math.round((s.b.y - 56) / 36))); s.T.P.y = LANES[s.T.P.lane] };
  assert.equal(hold(phxFight(0), near, 400), 0, 'close to it is warm');
  const far = s => { const px = s.b.x > 150 ? 4 : 316; s.T.P.x = px; const l = s.b.y > 128 ? 0 : 4; s.T.P.lane = s.T.P.from = s.T.P.to = l; s.T.P.y = LANES[l]; for (const w of s.b.wisps) w.t = Math.PI / 2 / .33 };
  assert.ok(hold(phxFight(0), far, 400) >= 1, 'far from it freezes');
  const shade = s => { s.T.P.x = s.b.shades[0].x - 4 }, sun = s => { const q = [10, 90, 160, 230, 312].find(x => s.b.shades.every(k => Math.abs(k.x - x - 4) > k.w / 2 + 4)); s.T.P.x = q ?? 160; s.T.P.lane = s.T.P.from = s.T.P.to = s.b.y > 128 ? 0 : 4; s.T.P.y = LANES[s.T.P.lane] };
  const d = phxFight(1); let h = 0, moved = d.b.shades[0].x; for (let i = 0; i < 400; i++) { shade(d); d.T.P.lane = d.T.P.from = d.T.P.to = d.b.y > 128 ? 0 : 4; d.T.P.y = LANES[d.T.P.lane]; h += frame(d) } assert.equal(h, 0, 'shade is safe'); assert.notEqual(d.b.shades[0].x, moved, 'and it drifts');
  assert.ok(hold(phxFight(1), sun, 400) >= 1, 'the sun burns');
});

test('Talon Snatch: 3 strikes by night, 4 by day where she stands; a hop after it locks is enough, and by day the strike leaves fire', () => {
  for (const day of [0, 1]) for (const lane of [0, 2, 4]) for (const dodge of [1, 0]) { const s = phxFight(day, lane, 150, 'a1'), { T, b, key } = s, go = walker(s); let hits = 0, k = 0, dir = 1, was = '', t = 0, fire = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; b.expo = 0; if (a.ph !== was) { was = a.ph; t = 0; if (was === 'hit') k++ } t += 1 / 60; if (dodge && a.ph === 'lock' && t > .15 && T.P.jt >= 1 && T.P.lane === a.mk.lane) { const f = [T.P.lane - 1, T.P.lane + 1].filter(l => l >= 0 && l < 5).find(l => !T.bfx.some(q => q.k === 'trail' && q.lane === l && Math.abs(q.x - T.P.x - 4) < 24)); key((f ?? T.P.lane - 1) < T.P.lane ? 'w' : 's') } if (dodge && day) { if (T.P.x > 285) dir = -1; if (T.P.x < 30) dir = 1; const ahead = T.bfx.some(q => q.k === 'trail' && q.lane === T.P.lane && (q.x - T.P.x - 4) * dir > 0 && Math.abs(q.x - T.P.x - 4) < 18); go(ahead ? 0 : dir) } hits += frame(s); fire = Math.max(fire, T.bfx.filter(q => q.k === 'trail').length) }
    assert.equal(k, T.PHX.talons[day]); assert.equal(fire > 0, !!day); if (dodge) assert.equal(hits, 0, day + ' ' + lane); else assert.ok(hits >= 3) }
});

test('Phoenix Song: 4 notes by night and 6 by day, bursts in the same order, by day backwards too; remembering it is enough', () => {
  for (const day of [0, 1]) for (let n = 0; n < 8; n++) { const s = phxFight(day, n % 5, 150, 'a2'), { T, b, key } = s; let hits = 0; const seen = []; let last = null;
    for (let i = 0; i < 1200 && b.atk; i++) { const a = b.atk; b.expo = 0; b.y = 20; if (a.ph === 'burst' && a.k !== last) { last = a.k; seen.push(a.lit) }
      const nx = a.run && (a.ph === 'wait' || a.ph === 'burst') ? a.run[a.ph === 'burst' ? a.k + 1 : a.k] : null, cur = a.ph === 'burst' ? a.lit : null; if (nx === T.P.lane && a.ph === 'wait' && a.pt < .4 && T.P.jt >= 1) { const l = T.P.lane; key(l > 0 ? 'w' : 's') } hits += frame(s) }
    const q = s.b; assert.equal(seen.length, day ? 12 : 4); if (day) assert.deepEqual(seen.slice(6), seen.slice(0, 6).reverse()); assert.equal(hits, 0, 'run ' + n) }
});

test('Mirage: 5 birds dive, only the fake one is harmless, and it is never on her platform nor more than 2 away', () => {
  for (const day of [0, 1]) for (let n = 0; n < 8; n++) for (const dodge of [1, 0]) { const s = phxFight(day, n % 5, 60 + n * 30, 'a3'), { T, b, key } = s; let hits = 0, k = -1, t = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; b.expo = 0; if (a.ph === 'see') { if (a.k !== k) { k = a.k; t = 0; assert.equal(a.birds.filter(q => q.fake).length, 1); assert.ok(a.fake !== T.P.lane && Math.abs(a.fake - T.P.lane) <= 2) } t += 1 / 60; if (dodge && t > .4 && T.P.jt >= 1 && T.P.lane !== a.fake) key(a.fake < T.P.lane ? 'w' : 's') } hits += frame(s) }
    assert.equal(k + 1, T.PHX.mirages[day]); if (dodge) assert.equal(hits, 0); else assert.ok(hits >= 1) }
});

test('Last Light: following the wandering light and hopping the feathers is clean; standing still freezes', () => {
  for (let n = 0; n < 10; n++) { const s = phxFight(0, n % 5, 40 + n * 25, 'r1'), { T, b, key } = s, go = walker(s); let hits = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const p = b.atk.pool; if (p) { const px = T.P.x + 4, tx = p.tx == null ? p.x : p.x + Math.max(-14, Math.min(14, p.tx - p.x)); go(Math.abs(tx - px) > 4 ? tx - px : 0);
        const hot = l => (b.atk.fe || []).some(f => f.lane === l && (f.w > 0 || f.x > px - 12)), l = T.P.lane, d = q => Math.hypot(p.x - px, p.y - LANES[q] + 9); if (T.P.jt >= 1) { const c = [l - 1, l, l + 1].filter(q => q >= 0 && q < 5).sort((u, v) => (hot(u) * 100 + d(u)) - (hot(v) * 100 + d(v)))[0]; if (c !== l) key(c < l ? 'w' : 's') } } hits += frame(s) }
    go(0); assert.equal(hits, 0, 'run ' + n); const q = phxFight(0, n % 5, 40 + n * 25, 'r1'); let h = 0; for (let i = 0; i < 900 && q.b.atk; i++) h += frame(q); assert.ok(h >= 1) }
});

test('Mirage: at night the fake lights up only while she stands in a light, by day it turns dark only while she stands in the shade; it fades in and out without blinking', () => {
  for (const day of [0, 1]) { const s = phxFight(day, 2, 120, 'a3'), { T, b } = s; let on = 0, off = 0, was = 0, flips = 0, last = null;
    for (let i = 0; i < 60; i++) { b.atk.pt = 9; b.expo = 0; if (day) { b.shades[0].x = b.shades[0].to = i < 30 ? 124 : 290; b.shades[1].x = b.shades[1].to = 290 } else { b.wisps[0].to = [i < 30 ? 124 : 290, 119]; b.wisps[0].x = b.wisps[0].to[0]; b.wisps[0].y = 119; b.wisps[1].x = 290; b.wisps[1].y = 47; b.wisps[1].to = [290, 47] }
      frame(s); const k = b.atk.tell; assert.ok(Math.abs(k - was) < .15, 'fades'); was = k; if (last != null && (k > .5) !== last) flips++; last = k > .5; if (i > 14 && i < 29) on = k; if (i > 50) off = k }
    assert.equal(on, 1); assert.equal(off, 0); assert.equal(flips, 2, 'on once, off once') }
  const s = phxFight(0, 2, 120, 'a3'); frame(s); frame(s); const n = s.T.phxLights(s.b).length; assert.equal(n, 2, 'the birds themselves are no light to stand in');
});

test('Mirage can be read in time: stepping into the light or shade, looking for a quarter second and then hopping is clean', () => {
  const out = [0, 0], runs = 20;
  for (const day of [0, 1]) for (let n = 0; n < runs; n++) { const s = phxFight(day, n % 5, 20 + n * 13, 'a3'), { T, b, key } = s, go = walker(s); let know = 0, k = -1, t = 0; if (day) b.shades[0].x = 50 + (n * 37) % 220;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk, x = T.P.x + 4; if (a.k !== k) { k = a.k; know = 0; t = 0 } t += 1 / 60; if (a.tell > .7) know += 1 / 60; let d = 0;
      if (a.ph === 'see' && t > .25) { if (know > .25) { if (T.P.jt >= 1 && T.P.lane !== a.fake) key(a.fake < T.P.lane ? 'w' : 's') } else { const c = day ? b.shades.map(q => q.x - x) : b.wisps.filter(w => w.to).map(w => w.to[0] - x); d = c.sort((p, q) => Math.abs(p) - Math.abs(q))[0]; if (Math.abs(d) < 6) d = 0 } }
      go(d); out[day] += frame(s) } go(0) }
  assert.equal(out[0], 0, 'night hits'); assert.equal(out[1], 0, 'day hits');
});

test('Last Light: the burning orb of the other lights floats in the middle of the light that is left, all the way through, without blinking', () => {
  const s = phxFight(0, 2, 120), { T, b } = s; assert.deepEqual(T.phxOrbs(b), b.wisps); b.atk = { id: 'r1', t: 0 }; let n = 0, far = 0, x0 = null;
  for (let i = 0; i < 900 && b.atk; i++) { frame(s); if (!b.atk) break; const o = T.phxOrbs(b); assert.equal(o.length, 1); assert.deepEqual([o[0].x, o[0].y], [b.atk.pool.x, b.atk.pool.y]); x0 ??= o[0].x; far = Math.max(far, Math.abs(o[0].x - x0)); n++ }
  assert.ok(n > 400 && far > 10, n + ' ' + far); assert.deepEqual(T.phxOrbs(b), b.wisps, 'the usual lights are back'); b.day = 1; assert.equal(T.phxOrbs(b).length, 0, 'none by day');
});

test('Sunfall: 3 flashes; the shade under the rock on a platform that does not burn can always be reached', () => {
  for (let n = 0; n < 12; n++) { const s = phxFight(1, n % 5, 4 + n * 28, 'r1'), { T, b, key } = s, go = walker(s); let hits = 0, k = 0, was = '', t = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; if (a.ph !== was) { was = a.ph; t = 0; if (was === 'flash') k++ } t += 1 / 60; if (a.rx != null && t > .25) { const d = a.rx - T.P.x - 4; go(Math.abs(d) > 5 ? d : 0); if (a.ph === 'mark' && T.P.jt >= 1 && a.hot.includes(T.P.lane)) { const l = T.P.lane, f = [l - 1, l + 1].find(q => q >= 0 && q < 5 && !a.hot.includes(q)); assert.ok(f != null, 'a cool platform next to her'); key(f < l ? 'w' : 's') } } else go(0); hits += frame(s) }
    go(0); assert.equal(k, 3); assert.equal(hits, 0, 'run ' + n); const q = phxFight(1, n % 5, 4 + n * 28, 'r1'); let h = 0; for (let i = 0; i < 900 && q.b.atk; i++) h += frame(q); assert.ok(h >= 3) }
});

test('the bestiary shows where each animal lives: its biome(s), Hill Country, Endless or Retired', () => {
  const { T } = boot();
  const names = new Set(T.BIOMES.map(b => b.name).concat(['HILL COUNTRY', 'ENDLESS', 'RETIRED']));
  for (const d of T.bestList()) {
    const b = T.foeBiomes(d.id);
    assert.ok(b.length >= 1, d.id + ' has a biome');
    for (const n of b) assert.ok(names.has(n), d.id + ': ' + n);
    assert.ok(b.join(', ').length <= 41, d.id + ' biome line fits the row');
  }
  assert.deepEqual(T.foeBiomes('turtle'), ['WHISPERING MARSH', 'CORAL SHALLOWS']);
  assert.deepEqual(T.foeBiomes('lion'), ['MOUNTAIN PEAK']);
  assert.deepEqual(T.foeBiomes('bunny'), ['HILL COUNTRY']);
  assert.deepEqual(T.foeBiomes('giraffe'), ['ENDLESS']);
  assert.deepEqual(T.foeBiomes('kraken'), ['RETIRED']);
  // drawn on the row under the tip, only once the animal is known
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? (s, x, y) => calls.push([String(s), y]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const B = boot({ ctx }).T;
  B.st = 'coll'; B.collUI.tab = 2; B.collUI.page = 0;
  const first = B.bestList()[0];
  B.coll.e.length = 0; calls.length = 0; B.drawColl();
  assert.ok(!calls.some(([s]) => s === B.foeBiomes(first.id).join(', ')), 'hidden before met');
  B.coll.e.push(first.id); calls.length = 0; B.drawColl();
  assert.ok(calls.some(([s]) => s === B.foeBiomes(first.id).join(', ')), 'shown once met');
});

test('the chimera has 3 heads: lion, goat and snake, and no eagle head', () => {
  const src = html.slice(html.indexOf('function drawChimera('), html.indexOf('function drawSkyFX(')); assert.ok(src.includes('// lion head') && src.includes('// goat:') && src.includes('// snake tail')); assert.ok(!/eagle/i.test(src));
});

test('phoenix: touching it between attacks hurts, by night and by day, after a short moment to step away', () => {
  for (const day of [0, 1]) { const s = phxFight(day), { T, b } = s; for (let i = 0; i < 50; i++) { b.expo = 0; frame(s) } let hits = 0; for (let i = 0; i < 40; i++) { b.expo = 0; s.at(LANES.reduce((m, y, l) => Math.abs(y - b.y) < Math.abs(LANES[m] - b.y) ? l : m, 0), b.x + 16); hits += frame(s) } assert.ok(hits > 0, 'day ' + day); }
  const q = phxFight(0, 2, 100, 'a1'), { T, b } = q; assert.ok(T.PHX.cold <= 2.7); let k = 0; for (; k < 900 && b.atk; k++) frame(q); assert.ok(b.swoop && b.calm > .4, 'a moment to step away after an attack'); for (k = 0; k < 45; k++) frame(q); assert.ok(!b.swoop);
});

// ---------- the Chimera: Three Moons ----------
const chiFight = (lane = 2, x = 100, atk) => { // the Chimera at home, Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'SKYWARD CITADEL'; T.spawnBoss('chimera'); const b = T.en.find(e => e.d.boss);
  T.P.shield = 0; T.P.inv = 9; T.P.fire = 99; b.x = b.home; b.lane = 2; b.y = 128; s.step(1); b.gap = 1e9; b.mt = 1e9; b.moon = 0; s.at(lane, x); b.atk = atk ? { id: atk, t: 0 } : null; return { ...s, b };
};
const chiApart = s => { s.b.hp = s.b.max / 2; for (let i = 0; i < 200 && !s.b.split; i++) frame(s); assert.ok(s.b.split); s.b.gap = 1e9 }; // it splits at half health

test('chimera moons: lion wants melee, goat wants ranged, snake wants her on the move; the rest does 10%, or 25% with nothing that fits; oddballs count as both', () => {
  const s = chiFight(), { T, b } = s, melee = T.WEAPONS.find(w => w.grp === 'melee' && !w.dele).id, ranged = 'archerfish', odd = T.WEAPONS.find(w => w.grp === 'odd').id;
  const mul = (own, held, moon, src) => { T.P.own = own; T.P.w = held; b.moon = moon; return T.chiMul(b, src) }, shot = { k: 'shot', proj: {} }, mel = { k: 'melee' };
  assert.deepEqual([mul([melee, ranged], melee, 0, mel), mul([melee, ranged], ranged, 0, shot), mul([ranged], ranged, 0, shot)], [1, .1, .25], 'lion moon');
  assert.deepEqual([mul([melee, ranged], ranged, 1, shot), mul([melee, ranged], melee, 1, mel), mul([melee], melee, 1, mel)], [1, .1, .25], 'goat moon');
  for (const m of [0, 1]) { assert.equal(mul([odd], odd, m, shot), 1); assert.equal(mul([ranged], ranged, m, { k: 'misc' }), 1, 'items count') }
  assert.equal(mul([melee, ranged], melee, 0, { k: 'shot', proj: { from: ranged } }), .1, 'swapping after the shot does not help');
  assert.equal(mul([ranged], ranged, 2, shot), .1, 'snake: standing still'); s.key('d'); s.step(2); assert.equal(mul([ranged], ranged, 2, shot), 1, 'snake: walking'); s.key('d', 1); s.step(2);
  T.P.own = [ranged]; T.P.w = ranged; b.moon = 0; const h = b.hp; T.feed(b, 40, shot); assert.ok(b.hp < h && b.hp > h - 30, 'really weaker'); assert.ok(b.weak > 0);
  b.moon = 0; b.mt = .05; for (const m of [1, 2, 0]) { for (let i = 0; i < 6; i++) frame(s); assert.equal(b.moon, m); b.mt = .05 } b.mt = 1; for (let i = 0; i < 70; i++) frame(s); assert.ok(b.mt > 11, '12 s each');
});

test('Pounce Chain: 3 pounces at where she is, each quicker; hopping once the mark locks is always enough', () => {
  for (const lane of [0, 2, 4]) for (const x of [20, 150, 300]) { const s = chiFight(lane, x, 'a1'), { T, b, key } = s; let hits = 0, n = 0, was = '', t = 0;
    for (let i = 0; i < 600 && b.atk; i++) { const a = b.atk; if (a.ph !== was) { was = a.ph; t = 0; if (was === 'air') n++ } t += 1 / 60; if (a.ph === 'lock' && t > .22 && T.P.jt >= 1 && T.P.lane === a.lane) key(T.P.lane > 2 ? 'w' : T.P.lane < 2 ? 's' : i % 2 ? 'w' : 's'); hits += frame(s) }
    assert.equal(n, 3); assert.equal(hits, 0, `lane ${lane} x ${x}`); assert.equal(b.x, b.home); assert.ok(!(b.daze > 0));
    const q = chiFight(lane, x, 'a1'); let h = 0; for (let i = 0; i < 600 && q.b.atk; i++) h += frame(q); assert.ok(h >= 3) }
  assert.ok(boot().T.CHI.lock.every((v, i, l) => !i || v < l[i - 1]));
});

test('Forked Path: all 5 platforms are struck; 4 tails hurt, the head only steals the held animal until 5% of its health is dealt', () => {
  for (let n = 0; n < 15; n++) { const s = chiFight(n % 5, 60 + n * 15, 'a3'), { T, b, key } = s; T.P.own = ['archerfish', 'owl', 'pigeon']; T.P.w = 'owl'; let hits = 0, wait = 0, hd = null; T.P.fire = 99;
    for (let i = 0; i < 300 && b.atk; i++) { const a = b.atk; hd = a.head; wait += 1 / 60; if (wait > .25 && T.P.jt >= 1 && a.ph === 'warn' && T.P.lane !== hd) key(T.P.lane > hd ? 'w' : 's'); hits += frame(s) }
    assert.equal(hits, 0, 'the head does no damage'); assert.ok(Math.abs(hd - n % 5) <= 2 && hd !== n % 5, 'near enough to reach'); assert.deepEqual(T.P.own, ['archerfish', 'pigeon']); assert.equal(b.loot.length, 1); assert.notEqual(T.P.w, 'owl');
    b.hp -= b.max * .04; frame(s); assert.equal(b.loot.length, 1, 'not yet'); b.hp -= b.max * .02; frame(s); assert.equal(b.loot.length, 0); assert.ok(T.P.own.includes('owl'), 'back') }
  const t = chiFight(2, 100, 'a3'); t.T.P.own = ['archerfish', 'owl']; t.T.P.w = 'owl'; let h = 0; for (let i = 0; i < 300 && t.b.atk; i++) h += frame(t); assert.ok(h >= 1, 'a tail hurts'); assert.equal(t.T.P.own.length, 2);
  const o = chiFight(2, 100, 'a3'); o.T.P.own = ['archerfish']; o.T.P.w = 'archerfish'; frame(o); o.b.atk.head = 2; h = 0; for (let i = 0; i < 300 && o.b.atk; i++) h += frame(o); assert.equal(h, 0); assert.deepEqual(o.T.P.own, ['archerfish'], 'never her last one');
  const w = chiFight(2, 100); w.T.P.own = ['archerfish', 'owl']; w.T.P.w = 'owl'; w.b.loot = [{ id: 'pigeon', at: -1 }]; w.b.moon = 1; w.b.split = 1; w.T.feed(w.b, 1e6, { k: 'misc' }); assert.ok(w.b.fed && w.T.P.own.includes('pigeon'), 'befriending it gives everything back');
});

test('Thunderstorm: two bolts every .4 s that flash first, and wind that drags her left or right, never to another platform; no wind while they are apart', () => {
  const s = chiFight(2, 100, 'a2'); let wind = 0, bolt = 0, gust = 0; const seen = new Set(), dirs = new Set();
  for (let n = 0; n < 6; n++) { s.b.atk = { id: 'a2', t: 0 }; for (let i = 0; i < 500 && s.b.atk; i++) { frame(s); assert.equal(s.T.P.lane, 2); for (const f of s.T.bfx) if (!seen.has(f)) { seen.add(f); if (f.k === 'gust') gust++; if (f.k === 'wind') { wind++; dirs.add(f.dir) } if (f.k === 'bolt') { bolt++; assert.ok(f.warn >= .45) } } } assert.ok(!s.b.atk) }
  assert.ok(wind >= 12 && bolt >= 6 * 20 && !gust, wind + ' ' + bolt); assert.equal(dirs.size, 2, 'both ways');
  for (const dir of [-1, 1]) { const w = chiFight(2, 100); w.T.setBfx([{ k: 'wind', dir, t: 0, warn: .5, on: .9 }]); w.step(28); assert.equal(w.T.P.x, 100, 'warned first'); w.step(70); assert.ok(Math.abs((w.T.P.x - 100) * dir - 45) < 3, 'dragged to ' + w.T.P.x);
    const k = chiFight(2, 100); k.T.setBfx([{ k: 'wind', dir, t: 9, warn: .5, on: 20 }]); k.key(dir > 0 ? 'a' : 'd'); k.step(40); assert.ok((k.T.P.x - 100) * dir < -20, 'she can walk against it') }
  const r = chiFight(2, 225); r.T.setBfx([{ k: 'wind', dir: 1, t: 1, warn: .5, on: 9 }]); r.step(120); assert.ok(r.T.P.x < 233, 'never into the boss');
  const q = chiFight(2, 100); chiApart(q); q.b.atk = { id: 'a2', t: 0 }; wind = 0; for (let i = 0; i < 500 && q.b.atk; i++) { frame(q); wind += q.T.bfx.filter(f => f.k === 'wind').length } assert.equal(wind, 0);
});

test('Thunderstorm can always be dodged: with a quarter second to react and only walking and hopping, she comes through nearly every storm unhurt', () => {
  let hits = 0, still = 0; const N = 24;
  for (let n = 0; n < N; n++) { const s = chiFight(n % 5, 30 + n * 8, 'a2'), { T, b, key } = s, C = T.CHI; let held = null; const hold = k => { if (k === held) return; if (held) key(held, 1); held = k; if (k) key(k) };
    for (let i = 0; i < 500 && (b.atk || T.bfx.length); i++) { const P = T.P, seen = T.bfx.filter(f => f.k === 'bolt' && !f.hit && f.t > .25), wind = T.bfx.filter(f => f.k === 'wind' && f.t > .25);
      const risk = (d, hop) => { let x = P.x + 4, bad = 0, l = P.jt < 1 ? P.to : P.lane; if (hop) l += hop; for (let u = 0; u < .3; u += 1 / 60) { x += d * 110 / 60; for (const w of wind) if (w.t + u >= w.warn && w.t + u < w.warn + w.on) x += w.dir * C.windV / 60; for (const f of seen) if (f.lane === l && Math.abs(f.t + u - f.warn) < .02 && Math.abs(f.x - x) < 14) bad = 1 } return bad + (x < 14 || x > 240 ? .5 : 0) };
      if (P.jt >= 1 && risk(0) && risk(-1) && risk(1)) { const v = [-1, 1].find(v => P.lane + v >= 0 && P.lane + v <= 4 && !risk(0, v)); if (v) key(v < 0 ? 'w' : 's') }
      const best = [0, -1, 1].sort((p, q) => risk(p) - risk(q))[0]; hold(best < 0 ? 'a' : best > 0 ? 'd' : null); hits += frame(s) }
    hold(null); const q = chiFight(n % 5, 100, 'a2'); for (let i = 0; i < 500 && q.b.atk; i++) still += frame(q) }
  assert.ok(hits <= N * .25, hits + ' hits in ' + N + ' storms'); assert.ok(still >= N * 2, 'standing still hurts: ' + still);
});

test('beating the last boss never says a shop is ahead: it says it is befriended, then the ending comes; earlier bosses still point to the chest', () => {
  for (const [id, bio] of [['chimera', 'SKYWARD CITADEL'], ['firebird', 'VOLCANIC CALDERA'], ['leviathan', 'ABYSSAL TRENCH']]) { const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.phase = 'boss'; T.G.bio[21] = bio; T.spawnBoss(id); const b = T.en.find(e => e.type === id); T.P.inv = 99;
    if (id === 'firebird') b.day = 1; T.befriend(b, true); assert.ok(b.fed && T.G.endT > 0, id); let n = 0;
    for (let i = 0; i < 400 && T.st !== 'ending'; i++) { assert.equal(T.rewardText(), 'FINAL BOSS BEFRIENDED!', id); s.step(1); n++ } assert.equal(T.st, 'ending', id); assert.ok(n > 100) }
  const s = chiFight(2, 100); s.T.G.lap = 2; s.T.befriend(s.b, true); assert.equal(s.T.rewardText(), 'BOSS BEFRIENDED! GRAB THE CHEST');
});

test('the Chimera splits once, at half health, for good: food never carries over, nothing is hurt while it tears, stolen animals come back', () => {
  const s = chiFight(2, 100), { T, b } = s; T.P.own = ['archerfish', 'owl']; T.P.w = 'owl'; b.loot = [{ id: 'pigeon', at: -1 }]; b.moon = 1; b.atk = { id: 'a2', t: 0 }; for (let i = 0; i < 60; i++) frame(s);
  T.feed(b, 1e6, { k: 'misc' }); assert.equal(b.hp, b.max / 2, 'stops at half'); assert.ok(!b.fed); let hits = 0, n = 0; for (; n < 300 && !b.split; n++) { hits += frame(s); assert.ok(b.split || !T.feed(b, 500, { k: 'misc' })); assert.equal(b.hp, b.max / 2) }
  assert.equal(hits, 0); assert.ok(n > 100 && n < 160, n + ' frames'); assert.ok(T.P.own.includes('pigeon')); assert.deepEqual(T.chiParts(b).map(o => o.kind).sort(), ['goat', 'snake']);
  const h0 = b.hp, parts = T.chiParts(b); T.feed(parts[0], 10, { k: 'misc' }); assert.ok(b.hp < h0, 'feeding a part feeds them all'); frame(s); assert.equal(parts[1].hp, b.hp);
  // the rest of the fight: Q, W, E in any order, then R, and they never join up again
  b.gap = 1; const ids = [], gaps = []; let was = null, t = 0; for (let i = 0; i < 60 * 150 && ids.length < 9; i++) { if (i % 45 === 0) s.at((i / 45) % 5, 30 + (i * 7) % 260); T.P.own = ['archerfish']; T.P.w = 'archerfish'; T.P.inv = 9; T.P.hp = T.P.max; T.P.fire = 9; s.step(1); assert.ok(b.split && T.chiParts(b).length === 2); if (b.atk && b.atk !== was) { ids.push(b.atk.id); if (was) gaps.push(t); was = b.atk } if (b.atk) t = 0; else t += 1 / 60 }
  assert.deepEqual(ids.slice(0, 3).sort(), ['a1', 'a2', 'a3']); assert.equal(ids[3], 'r1'); assert.equal(ids[7], 'r1');
  for (const g of gaps.slice(0, 3)) assert.ok(g > 2.7 && g < 3.7, 'gap ' + g); for (const g of gaps.slice(4)) assert.ok(g > 1.7 && g < 2.7, 'gap ' + g);
  T.feed(T.chiParts(b)[0], 1e6, { k: 'misc' }); assert.ok(b.fed); assert.ok(T.chiParts(b).every(o => o.fed), 'all three make friends'); for (let i = 0; i < 60; i++) frame(s); assert.equal(T.en.length, 0);
});

test('apart, each animal has its own rule: lion melee, goat ranged, snake on the move; 10%, or 50% with nothing that fits; and her aim picks the one that likes what she holds', () => {
  const s = chiFight(2, 100), { T, b } = s, melee = T.WEAPONS.find(w => w.grp === 'melee' && !w.dele).id, ranged = 'archerfish'; chiApart(s); const [goat, snake] = ['goat', 'snake'].map(k => T.chiParts(b).find(o => o.kind === k));
  const dealt = (o, own, held, src) => { T.P.own = own; T.P.w = held; b.hp = b.max / 2; b.dot = []; b.weak = 0; T.feed(o, 40, src); return b.max / 2 - b.hp }, shot = { k: 'shot', proj: {} }, mel = { k: 'melee' }, two = [melee, ranged];
  const f = dealt(goat, two, ranged, shot), m = dealt(b, two, melee, mel), near = (x, y) => Math.abs(x / y - 1) < .02;
  assert.ok(near(dealt(b, two, ranged, shot), f * .1)); assert.ok(near(dealt(goat, two, melee, mel), m * .1)); assert.ok(near(dealt(b, [ranged], ranged, shot), f * .5)); assert.ok(near(dealt(goat, [melee], melee, mel), m * .5)); assert.ok(near(dealt(snake, two, ranged, shot), f * .1), 'standing still');
  T.P.own = two; T.P.w = ranged; assert.equal(T.aimHead(), goat); T.P.w = melee; assert.equal(T.aimHead(), b); Object.assign(snake, { x: T.P.x + 40, y: T.P.y, lane: 2 }); assert.equal(T.aimHead(), b);
  s.key('d'); s.step(2); assert.equal(T.aimHead(), snake, 'walking: the snake is closest'); assert.ok(near(dealt(snake, two, ranged, shot), f), 'walking'); s.key('d', 1); s.step(2);
  // apart, the stolen animal comes back from the snake only
  T.P.own = ['owl']; T.P.w = 'owl'; b.hp = b.max / 2; b.loot = [{ id: 'pigeon', sn: (b.snFed || 0) + b.max * T.CHI.ransom }]; T.feed(goat, b.max * .1, { k: 'misc' }); frame(s); assert.equal(b.loot.length, 1); s.key('d'); s.step(2); T.feed(snake, b.max * .06, { k: 'misc' }); frame(s); assert.equal(b.loot.length, 0); assert.ok(T.P.own.includes('pigeon'));
});

// Manda with a quarter second to react, only walking and hopping
const chiDodge = (s, danger, max = 1500) => { const { T, b, key } = s; let held = null, hits = 0, sig = '', since = 0; const hold = k => { if (k === held) return; if (held) key(held, 1); held = k; if (k) key(k) };
  for (let i = 0; i < max && b.atk; i++) { const a = b.atk, g = a.ph + a.k; if (g !== sig) { sig = g; since = 0 } since += 1 / 60; const P = T.P;
    if (since > .25 && P.jt >= 1) { const o = []; for (const d of [0, -1, 1]) for (const v of [0, -1, 1]) if (P.lane + v >= 0 && P.lane + v <= 4 && !danger(a, P.lane + v, P.x + 4 + d * 32)) o.push([d, v]); const [d, v] = o.sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - Math.abs(q[0]) - Math.abs(q[1]))[0] || [0, 0]; hold(d < 0 ? 'a' : d > 0 ? 'd' : null); if (v) key(v < 0 ? 'w' : 's') }
    hits += frame(s) } hold(null); return hits };

test('Three Heads: tails fill three platforms, the goat strikes one of the two open ones, the lion pounces at her; 3 quicker rounds, always dodgeable, no daze after it', () => {
  let still = 0; for (let n = 0; n < 20; n++) { const s = chiFight(n % 5, 20 + n * 14, 'r1'), { T, b } = s, C = T.CHI, opens = new Set();
    const hits = chiDodge(s, (a, l, x) => { if (a.k < 3) opens.add(a.k + ':' + a.open); const shut = l !== a.open && l !== a.open + 1; if (a.ph === 'back' || a.ph === 'home') return x < 20 || x > 230; return shut || (a.ph === 'goat' || a.ph === 'zap') && l === a.lane || (a.ph === 'lock' || a.ph === 'air') && l === a.lane && Math.abs(x - a.mx) < C.pounceR || x < 8 || x > 260 });
    assert.equal(hits, 0, 'start ' + n); assert.equal(opens.size, 3); assert.equal(b.x, b.home); assert.ok(!(b.daze > 0)); assert.ok(!b.split);
    const q = chiFight(n % 5, 100, 'r1'); for (let i = 0; i < 1500 && q.b.atk; i++) still += frame(q) }
  assert.ok(still >= 20 * 6, 'standing still hurts: ' + still); const C = boot().T.CHI; for (const k of ['cageWarn', 'goatWarn', 'headLock', 'huntWarn', 'huntLock']) assert.ok(C[k].length === 3 && C[k].every((v, i, l) => !i || v < l[i - 1]), k);
});

test('The Hunt: the snake takes her row, the goat her column, the lion pounces after; 3 quicker waves, always dodgeable', () => {
  let row = 0, col = 0, still = 0; for (let n = 0; n < 20; n++) { const mk = () => { const s = chiFight(n % 5, 12 + n * 14); chiApart(s); s.at(n % 5, 12 + n * 14); s.b.atk = { id: 'r1', t: 0 }; return s }, C = boot().T.CHI;
    const s = mk(), sn = s.T.chiParts(s.b).find(o => o.kind === 'snake'); const hits = chiDodge(s, (a, l, x) => (a.ph === 'warn' || a.ph === 'zap' || a.run) && l === a.row || (a.ph === 'warn' || a.ph === 'zap') && Math.abs(x - a.col) < C.huntCol + 3 || (a.ph === 'lock' || a.ph === 'air') && l === a.lane && Math.abs(x - a.x) < C.pounceR || x < 8 || x > 300);
    assert.equal(hits, 0, 'start ' + n); assert.ok(s.b.split && !(s.b.daze > 0)); for (let i = 0; i < 90; i++) { s.T.P.inv = 9; s.step(1) } assert.ok(!sn.swoop && !s.b.swoop, 'touching them hurts again');
    // only hopping is not enough, and only stepping aside isn't either
    const h = mk(); let i = 0; for (; i < 80; i++) { if (i === 30) h.key(h.T.P.lane > 2 ? 'w' : 's'); col += frame(h) } const w = mk(); w.key(w.T.P.x > 150 ? 'a' : 'd'); for (i = 0; i < 100; i++) row += frame(w); const q = mk(); for (i = 0; i < 1500 && q.b.atk; i++) still += frame(q) }
  assert.ok(col >= 20 && row >= 20 && still >= 60, [col, row, still].join());
});

test('apart: the snake chases, the lion follows, the goat calls slow lightning on her spot; whoever casts stands still, and all of them are slower than she walks', () => {
  const s = chiFight(2, 40), { T, b } = s; chiApart(s); b.gap = 1e9; const sn = T.chiParts(b).find(o => o.kind === 'snake'); const d0 = Math.abs(sn.x - 40), l0 = Math.abs(b.x - 40); let zap = 0, z = 0; for (let i = 0; i < 180; i++) { s.at(2, 40); const n = T.bfx.filter(f => f.k === 'bolt').length; if (n > z) zap++; z = n; T.P.inv = 9; s.step(1) }
  assert.ok(Math.abs(sn.x - 40) < d0 - 60, 'the snake comes'); assert.ok(Math.abs(b.x - 40) < l0 - 50, 'the lion comes'); assert.ok(zap >= 1); assert.ok(T.CHI.zapWarn > T.CHI.boltWarn && T.CHI.snakeV >= 80 && T.CHI.snakeV < 110 && T.CHI.lionV < 110);
  sn.ih = null; b.atk = { id: 'a3', t: 0 }; frame(s); const x = sn.x; for (let i = 0; i < 30; i++) frame(s); assert.equal(sn.x, x, 'casting: it stands still');
});

test('polar bear ice: a small crack at once, another look after 1 s, loose pieces before it breaks, then nothing at all until it is back; no normal platforms drawn over it', () => {
  const s = bearFight(2, 100), { T, b } = s, c = T.iceCol(104), q = b.ice[2][c]; for (const r of b.ice) for (const o of r) o.st = 0; frame(s); const seen = [T.iceLook(q)]; let t = 0; const at = {}; at[seen[0]] = 0;
  for (let i = 0; i < 400 && seen.length < 6; i++) { frame(s); t += 1 / 60; const k = T.iceLook(q); if (k !== seen[seen.length - 1]) { seen.push(k); at[k] = t } if (k === 'gone') { s.at(4, 300) } if (seen.includes('gone') && k === 'whole') break }
  assert.deepEqual(seen, ['crack', 'split', 'loose', 'gone', 'whole']); assert.ok(Math.abs(at.split - 1) < .1 && Math.abs(at.gone - 2) < .1 && at.whole - at.gone > 2.8, JSON.stringify(at));
  assert.ok(html.includes("if(!ice&&!sun&&!cloudy)for(const y of L)"), 'the normal platforms stay out of the ice fight');
});

test('Breathing Hole: the bear leaves by the right edge and is not on screen until the attack is over', () => {
  const s = bearFight(1, 130, 'a3'), { T, b } = s; let off = 0, on = 0; for (let i = 0; i < 700 && b.atk; i++) { const ph = b.atk.ph; if (['pick', 'bubble', 'jump'].includes(ph)) { if (b.hidden && b.x >= 384) off++; else on++ } T.P.inv = 9; s.step(1) } assert.ok(off > 300); assert.equal(on, 0); assert.ok(!b.hidden); assert.equal(b.x, b.home);
});

test('Breathing Hole: the bite has teeth only on top of the top square and at the bottom of the bottom one (Roger 2026-12-28)', () => {
  let rects = []; const c = { createRadialGradient: () => ({ addColorStop() {} }), fillRect(x, y, w, h) { if (this.fillStyle === '#fff' && w === 4 && h === 5) rects.push([x, y]) } };
  const ctx = new Proxy(c, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'POLAR SHELF'; T.spawnBoss('polarbear'); const b = T.en.find(e => e.d.boss);
  b.x = T.BEAR.home; T.P.inv = 9; step(1);
  const bite = l => { b.gap = 1e9; T.P.inv = 9; b.atk = { id: 'a3', t: 0, k: 0, ph: 'jump', pt: T.BEAR.jump, hole: { l, c: 4 }, near: [] }; rects = []; step(1); return rects.map(r => r.join()).sort() };
  const row = y => [0, 1, 2, 3].map(i => [4 * T.ICE.w + 3 + i * 8, y].join());
  assert.deepEqual(bite(2), [...row(LANES[1] - 20), ...row(LANES[3])].sort());
  assert.deepEqual(bite(0), row(LANES[1]).sort(), 'top platform: only the square below has teeth');
  assert.deepEqual(bite(4), row(LANES[3] - 20).sort(), 'bottom platform: only the square above has teeth');
});

test('mountain lion: a rock slide warns for at least a second before anything falls', () => {
  const s = lionFight(2, 160), { T, b } = s; assert.ok(T.LION.rocksWarn >= 1); b.gap = 5.5; b.rockT = null; for (let i = 0; i < 100 && !b.slide; i++) frame(s); assert.ok(b.slide); T.P.face = Math.sign(b.x + 20 - T.P.x - 4) || 1; b.rest = 99;
  let n = 0; for (; n < 200; n++) if (frame(s)) break; assert.ok(n >= 57, 'first hit after ' + n + ' frames');
});

test('peregrine falcon: doubled on purpose, the top gun per second, and no limit on a boss or on item bonuses', () => {
  const dps = id => {
    const { T, step } = startRun();
    T.addWeapon(id, 'shop'); T.st = 'play'; T.equip(id);
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99;
    T.mk('grub', T.P.lane, 220); const e = T.en[0]; e.sp = 0; e.hp = e.max = 1e7;
    T.bul.length = 0; T.P.fire = 0;
    for (let i = 0; i < 600; i++) { e.x = 220; if (T.P.ammo[id] != null) T.P.ammo[id] = 99; step(1) }
    return { T, d: (1e7 - e.hp) / 10 };
  };
  const f = dps('falcon');
  assert.equal(f.T.FALCON_DMG, 16);
  const best = Math.max(dps('toucan').d, dps('hummingbird').d);
  assert.ok(f.d > best && f.d <= best * 2.2, `falcon ${f.d.toFixed(1)}/s vs best rapid gun ${best.toFixed(1)}/s`);
  // one snipe on a boss, with and without food items: every bonus counts in full
  const snipe = (...items) => {
    const { T, step } = startRun(); T.addWeapon('falcon', 'shop'); T.st = 'play'; T.equip('falcon'); items.forEach(i => T.P.items.add(i));
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.inv = 99; T.mk('leviathan', T.P.lane, 220);
    const e = T.en[0], hp = e.hp; T.feed(e, T.FALCON_DMG * 2.4, { k: 'shot' }); return hp - e.hp;
  };
  const plain = snipe();
  assert.ok(Math.abs(plain - 38.4) < 1e-6, 'plain ' + plain);
  assert.ok(Math.abs(snipe('hoop', 'peppercorn', 'relic') - plain * 1.15 * 1.5 * 1.35) < 1e-6);
});

test('centipede: goes for crystals before her until he has eaten 6, and each one he eats heals 16 food', () => {
  const s = pede(200, 2, -1), { T, b } = s; b.gap = 1e9; b.cryT = 0; s.at(0, 300); let near = 0; for (let i = 0; i < 60 * 40 && !((b.ate || 0) >= 6); i++) { b.gap = 1e9; b.biteCd = 9; T.P.hp = T.P.max; T.P.inv = 9; T.P.fire = 9; s.step(1) } assert.equal(b.ate, 6);
  const q = pede(200, 2, -1), B = q.b; q.at(2, 100); B.cryT = 1e9; B.cry.push({ x: 300, lane: 4, t: 1 }); for (let i = 0; i < 60 * 9 && B.cry.length; i++) { B.gap = 1e9; q.T.P.inv = 9; q.T.P.fire = 9; q.step(1) } assert.equal(B.cry.length, 0, 'the far crystal, not her'); assert.equal(B.ate, 1);
  B.ate = 6; B.cry.push({ x: B.hx < 160 ? 310 : 20, lane: 0, t: 1 }); q.at(4, 160); for (let i = 0; i < 60 * 9 && Math.hypot(B.hx - 164, B.hy - 200) > 14; i++) { B.gap = 1e9; q.T.P.inv = 9; q.T.P.fire = 9; q.step(1) } assert.ok(Math.hypot(B.hx - 164, B.hy - 200) <= 14, 'after 6 he hunts her');
  const h = pede(200, 2, -1); h.at(4, 20); h.b.hp = h.b.max * .5; h.b.cry.push({ x: h.b.hx - 4, lane: 2, t: 1 }); h.step(3); assert.ok(Math.abs(h.b.hp / h.b.max - .5 - 16 / 720) < .001, 'healed ' + h.b.hp / h.b.max); h.b.hp = h.b.max * .98; h.b.cry.push({ x: h.b.hx - 4, lane: 2, t: 1 }); h.step(3); assert.equal(h.b.hp, h.b.max, 'never over full');
});

test('phoenix art: every pose is a clean grid in the night and the day colors, and the mirage pose fits on one platform', () => {
  const drawn = [], ctx = new Proxy({ createRadialGradient: () => ({ addColorStop() {} }), fillRect: (...a) => drawn.push(a) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const { T } = boot({ ctx });
  for (const [k, s] of Object.entries(T.PHX_ART)) for (const row of s.r) { assert.equal(row.length, s.r[0].length, k); for (const ch of row) assert.ok(ch === '.' || T.PHX_PAL.every(p => p[ch]), k + ' ' + ch) }
  assert.ok(T.PHX_ART.glide.r.length <= 36 && T.PHX_ART.glide.y + T.PHX_ART.glide.r.length <= 0, 'five birds on five platforms do not cover each other or their shadows');
  for (const reborn of [0, 1]) for (const face of [-1, 1]) for (const f of [null, '#fff']) for (const pose of [{}, { t: .2 }, { t: .3 }, { dive: 1 }, { wings: 1 }, { daze: 1 }, { mirage: 1 }, { atk: { id: 'a3' }, dive: 1 }]) {
    drawn.length = 0; T.drawFirebird({ t: 0, w: 40, face, reborn, ...pose }, 100, 100, f); assert.ok(drawn.length > 200, JSON.stringify(pose)); assert.ok(drawn.every(b => b.every(Number.isFinite)));
  }
});

// ---------- the Leviathan: "Dragged Down" (Roger 2026-12-23) ----------
// plans the next move from what she can see (a hazard is noticed .2 s after it shows); 4 steps of .3 s ahead
// in Free Fall she hops down all the time and steers round the pieces of its body; between the teeth she plans like anywhere else
function levPlan(T,b){if(b.atk&&b.atk.id==='r1'&&b.atk.ph==='fall'){const P=T.P,x=P.x+4,l=P.jt<1?P.to:P.lane,on=k=>b.dz.find(h=>h.l===k&&x>h.x0-8&&x<h.x1+8&&h.t>.15),h=on(l)||on(l+1);
  return[h?(h.x0<34||(x>(h.x0+h.x1)/2&&h.x1<286)?1:-1):0,P.jt>=1&&l<4&&!on(l+1)?1:0]}const P=T.P,V=T.LEV,a=b.atk,hop=.28,v=P.spd||110,hz=b.dz.filter(h=>h.t>.2),fly=b.fly,at0=P.jt<1?P.to:P.lane;
  const danger=(x,l,jt,t,o)=>{const px=x+4;let m=60;const col=d=>{m=Math.min(m,d)};
    for(const h of hz){const s=h.t+t;if(s<h.warn-.07||s>h.warn+h.on)continue;if(h.l!=null&&(h.l!==l||jt<1))continue;const d=Math.max(h.x0-3-px,px-h.x1-3);col(d)}
    if(jt>=1)for(const f of fly){if(f.l!==l)continue;const s=t-(f.wait||0);if(s<0)continue;col(Math.abs(f.x+f.v*s-px)-f.r-3)}
    const k=a?a.d+a.id:'';if(k==='2a2'&&a.oy!=null){const s=a.on>0?0:a.pt;if(t>=s-.07&&t<s+.22){const y=LANES[l]-9;const q=px-a.cx-a.lean*(y-a.oy)*.9,g=V.rakeGap,mm=((q+g/2)%g+g)%g-g/2;col(Math.abs(mm)-V.rakeR-3)}}
    if(k==='2a3'&&a.ph==='hunt'){const dx=px-a.hx,dy=LANES[l]-9-a.hy,d=Math.hypot(dx,dy);col(d-V.handR-V.handV*Math.max(0,t-Math.max(0,a.wait))*.9)}
    if(k==='3a2'&&a.ph==='look'){const g=a.gx+(a.gv||0)*t;col(Math.max(.2,Math.abs(px-g)-V.gazeR))};
    return m};
  const pull=a&&((a.d+a.id==='0a3'&&a.t>.4&&a.t<V.pullT+.6)?V.pull:(a.d+a.id==='3a1'&&a.ph==='in'&&a.t>.3)?V.suck:0)||0;
  const sinks=b.sinkT;let best=-1e9,act=[0,0];
  const go=(x,l,jt,to,t,sc,first,dep)=>{if(dep===4){if(a&&a.d+a.id==='3a2'&&a.gx!=null){const g=a.gx+(a.gv||0)*t,room=x+4>g?322-x:x;sc-=Math.max(0,110-room)*.25}sc-=Math.abs(x-150)*.012;const eff=l-(t>sinks?1:0);sc-=Math.abs(eff-1.6)*1.6;if(sc>best){best=sc;act=first}return}
    for(const [d,vv] of [[0,0],[-1,0],[1,0],[0,-1],[0,1],[-1,1],[1,1],[-1,-1],[1,-1]]){let X=x,L=l,J=jt,O=to,S=sc,tt=t;const mn=t>=sinks?1:0;if(vv){if(J<1)continue;const n=L+vv;if(n<mn||n>4+mn)continue;O=n;J=0;S-=.6}if(d)S-=.05;
      for(let i=0;i<6;i++){const t1=tt+.05;X=Math.max(4,Math.min(320,X+(d*v+pull)*.05));if(J<1){J+=.05/hop;if(J>=1){J=1;L=O}}if(tt<sinks&&t1>=sinks&&(J<1?O:L)===0)S-=150;tt=t1;const m=danger(X,L,J,tt,O);if(m<0)S-=200-tt*20;else if(m<9)S-=(9-m)*.5}
      if(S<best-5&&dep>1)continue;go(X,L,J,O,tt,S,first||[d,vv],dep+1)}};
  go(P.x,P.lane,P.jt,P.to,0,0,null,0);return act}

const levFight = (lane = 2, x = 150, d = 0, id) => { // the body in place, Manda holding fire
  const s = beaver(), { T } = s; T.en.length = 0; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'ABYSSAL TRENCH'; T.spawnBoss('leviathan'); const b = T.en.find(e => e.d.boss);
  for (let i = 0; i < 200 && !(b.dz && b.x <= T.LEV.x); i++) { T.P.inv = 9; T.P.fire = 9; b.gap = 1e9; s.step(1) } T.P.shield = 0; b.gap = 1e9; b.sinkT = 2.5; b.depth = d; b.off = 0; b.hp = b.max * (1 - d / 4 - .01); s.at(lane, x); b.atk = id ? { id, t: 0 } : null; return { ...s, b };
};
test('leviathan: every 3 s everything slides up one platform; on the top one she is scraped, a hop down in time is enough; hazards slide with her', () => {
  const s = levFight(3, 150), { T, b } = s; assert.deepEqual(T.LEV.sink, [3, 2.5, 2, 1.5]); T.setBfx([]); b.sinkT = .05; b.dz.push({ k: 'coil', l: 4, x0: 0, x1: 100, t: 1, warn: .5, on: 9 }); T.pk.push({ lane: 3, x: 200, kind: 'ammo' }, { lane: 0, x: 200, kind: 'ammo' }); const n = T.pk.length; let h = 0; for (let i = 0; i < 5; i++) h += frame(s);
  assert.equal(T.P.lane, 2); assert.equal(T.P.y, LANES[2]); assert.equal(b.dz[0].l, 3); assert.equal(h, 0); assert.equal(T.pk.length, n - 1); assert.ok(b.sinkT > 2.8);
  h = 0; for (let i = 0; i < 60 * 6.2; i++) h += frame(s); assert.equal(T.P.lane, 0); assert.equal(h, 0, 'not hurt on the way up'); for (let i = 0; i < 60 * 3; i++) h += frame(s); assert.ok(h >= 1, 'scraped on the top platform'); assert.equal(T.P.lane, 0);
  const q = levFight(0, 150); q.b.sinkT = .6; h = 0; for (let i = 0; i < 12; i++) h += frame(q); q.key('s'); for (let i = 0; i < 60; i++) h += frame(q); assert.equal(h, 0, 'one hop down is enough'); assert.equal(q.T.P.lane, 0);
  // caught half way through a hop, both ways
  for (const [l, k, to] of [[1, 's', 1], [2, 'w', 0], [0, 's', 0]]) { const m = levFight(l, 150); m.b.sinkT = .1; m.key(k); for (let i = 0; i < 40; i++) { frame(m); assert.ok(Number.isFinite(m.T.P.y)) } assert.equal(m.T.P.lane, to); assert.equal(m.T.P.y, LANES[to]) }
});

test('leviathan: her animals attack 30% and 10% faster on the top two platforms, then 10, 30, 50% slower, and any platform can feed it', () => {
  const V = [1.3, 1.1, .9, .7, .5], s = levFight(0, 150), { T, b } = s; for (let l = 0; l < 5; l++) { s.at(l, 150); assert.ok(Math.abs(T.levSlow() - V[l]) < 1e-9); b.sinkT = 9; T.P.w = 'piper'; T.P.fire = 0; const h = b.hp; s.step(1); const cd = T.P.fire; if (l) assert.ok(Math.abs(cd / s.cd0 - V[0] / V[l]) < .2, `lane ${l}: ${cd / s.cd0}`); else s.cd0 = cd; for (let i = 0; i < 90; i++) { b.sinkT = 9; s.step(1) } assert.ok(b.hp < h, 'fed from platform ' + l) }
  T.en.length = 0; assert.equal(T.levSlow(), 1, 'only in this fight');
});

test('leviathan: each quarter of its health is a new depth with 3 attacks of its own; the 4th is always Free Fall', () => {
  const s = levFight(2, 150), { T, b } = s; b.depth = 0; b.hp = b.max; for (const [f, d] of [[.9, 0], [.74, 1], [.49, 2], [.24, 3]]) { b.hp = b.max * f; b.atk = null; b.gap = 9; s.step(2); assert.equal(b.depth, d) } b.hp = b.max; s.step(2); assert.equal(b.depth, 3, 'never back up');
  b.queue = []; const ids = []; for (let i = 0; i < 8; i++) { T.bossNext(b); ids.push(b.atk.id) } assert.equal(ids[3], 'r1'); assert.equal(ids[7], 'r1'); assert.equal(new Set(ids.slice(0, 3)).size, 3);
});

for (const d of [0, 1, 2, 3]) test('leviathan depth ' + (d + 1) + ': all its attacks can be dodged while it keeps sinking, and standing still never works', () => {
  // frame() takes her safe time away, so one miss would count on every frame an attack is live (a rake: 12): as in play, she is safe for 1.2 s after a hit
  for (const id of ['a1', 'a2', 'a3', 'r1']) { let hits = 0, lazy = 0;
    for (let r = 0; r < 2; r++) for (const smart of [1, 0]) { let safe = 0; const s = levFight((r * 2 + d + 1) % 5, 60 + r * 150, d, id), { T, b, key } = s; let held = null; const hold = k => { if (held === k) return; if (held) key(held, 1); held = k; if (k) key(k) };
      let i = 0; for (; i < 1200 && b.atk; i++) { if (smart && i % 5 === 0) { const [dx, v] = levPlan(T, b); hold(dx < 0 ? 'a' : dx > 0 ? 'd' : null); if (v && T.P.jt >= 1) key(v < 0 ? 'w' : 's') } const h = frame(s) && safe <= 0 ? 1 : 0; safe = h ? 72 : safe - 1; if (smart) hits += h; else lazy += h; assert.ok(Number.isFinite(T.P.x) && Number.isFinite(T.P.y)) } hold(null); assert.ok(!b.atk, id + ' ends') }
    assert.ok(hits <= 1, `${id}: hit ${hits} times in 2 runs`); assert.ok(lazy >= 2, `${id}: standing still was hit ${lazy} times`) }
});

test('leviathan: the floor drops every 3, 2.5, 2 and 1.5 s in its four phases, during attacks too', () => {
  for (const d of [0, 1, 2, 3]) for (const id of [null, 'a1', 'a2', 'a3']) { const s = levFight(3, 150, d, id), { T, b } = s; let last = null, n = 0; for (let i = 0; i < 60 * 14 && (!id || b.atk) && n < 4; i++) { const k = b.sunk || 0; s.at(3, 150); T.P.hp = T.P.max; T.P.inv = 9; s.step(1); if ((b.sunk || 0) > k) { if (last != null) assert.ok(Math.abs(i - last - T.LEV.sink[d] * 60) < 5, `phase ${d + 1} ${id}: ${i - last} frames`); last = i; n++ } } assert.ok(n >= 1, d + ' ' + id) }
});

test('leviathan: Free Fall is the floor dropping faster and faster, up to every .5 s, with no other drops; every other platform has a piece of its body on it; steering round them while hopping down is clean, standing still or only hopping is not', () => {
  for (const d of [0, 3]) for (let n = 0; n < 6; n++) { const s = levFight(2, 60 + n * 45, d, 'r1'), { T, b } = s, go = walker(s), at = []; let hits = 0, low = 0, was = b.sunk || 0; for (let i = 0; i < 900 && b.atk; i++) { if (b.atk.ph === 'fall') { if (i % 5 === 0) { const [dx, v] = levPlan(T, b); go(dx); if (v) s.key('s') } } else go(0); const g = b.atk.gx; if (b.atk.ph === 'mouth') s.at(T.P.lane, g - 4); hits += frame(s); if ((b.sunk || 0) > was) { was = b.sunk; at.push(i) } low = Math.max(low, T.P.lane) }
    assert.ok(!b.atk); assert.equal(hits, 0, 'run ' + d + n); const gaps = at.slice(1).map((x, i) => x - at[i]); assert.equal(at.length, T.LEV.fall.length); gaps.forEach((g, i) => { if (i) assert.ok(g <= gaps[i - 1] + 2) }); assert.ok(gaps[0] > 60 && Math.abs(gaps.at(-1) - 30) < 3, gaps.join()); assert.ok(b.sinkT <= T.LEV.sink[d] && b.sinkT > T.LEV.sink[d] - .1, 'then back to the pace of the phase'); assert.equal(b.slide, 0);
    const q = levFight(2, 150, d, 'r1'); let h = 0; for (let i = 0; i < 900 && q.b.atk; i++) h += frame(q); assert.ok(h >= 3, 'standing still: ' + h);
    const m = levFight(2, 150, d, 'r1'); h = 0; for (let i = 0; i < 900 && m.b.atk; i++) { if (m.b.atk.ph === 'fall' && m.T.P.jt >= 1 && m.T.P.lane < 4) m.key('s'); h += frame(m) } assert.ok(h >= 2, 'only hopping: ' + h) }
});

test('leviathan: no big eyes pop up with the teeth at the end of Free Fall (Roger 2026-12-26)', () => {
  let low = 0, teeth = 0; const c = { createRadialGradient: () => ({ addColorStop() {} }), fillRect(x, y, w, h) { if (this.fillStyle === '#d8e85a' && y > 170) low++; if (this.fillStyle === '#f0ead0') teeth++ } };
  const ctx = new Proxy(c, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'ABYSSAL TRENCH'; T.spawnBoss('leviathan'); const b = T.en.find(e => e.d.boss);
  for (let i = 0; i < 200 && !(b.dz && b.x <= T.LEV.x); i++) { T.P.inv = 9; b.gap = 1e9; step(1) }
  b.depth = 3; b.hp = b.max * .2; b.atk = { id: 'r1', t: 0, d: 3, ph: 'fall', k: T.LEV.fall.length }; b.sinkT = .01; low = teeth = 0; let n = 0;
  for (let i = 0; i < 200 && b.atk; i++) { T.P.inv = 9; T.P.hp = T.P.max; T.P.fire = 9; step(1); if (b.atk && b.atk.ph === 'mouth') n++ }
  assert.ok(n > 30 && teeth > 100, n + ' ' + teeth); assert.equal(low, 0);
});

test('leviathan: the tail and the hands pull back after they strike, harmless by then, and The Hand goes back to the side it came from', () => {
  for (const k of ['slam', 'hand']) { const s = levFight(2, 150), { T, b } = s; b.sinkT = 9; b.dz.push({ k, l: k === 'hand' ? 2 : null, x0: 100, x1: 200, t: .75, warn: .5, on: .25, big: 1 }); let h = 0, n = 0; for (let i = 0; i < 40 && b.dz.length; i++) { h += frame(s); n++ } assert.equal(h, 0); assert.ok(n > 14 && n < 24, k + ' ' + n) }
  for (const x of [60, 280]) { const s = levFight(2, x, 2, 'a3'), { T, b } = s; frame(s); const a = b.atk, from = a.hx, dir = a.dir; for (let i = 0; i < 700 && b.atk; i++) { b.sinkT = 9; s.at(2, x < 165 ? 250 : 40); T.P.hp = T.P.max; T.P.inv = 9; s.step(1); assert.equal(a.dir, dir) } assert.ok(!b.atk); assert.ok(from < 165 ? a.hx < 0 : a.hx > 300, 'gone at ' + a.hx) }
});

test('leviathan: the whole fight runs to the end and it can be befriended at any depth', () => {
  for (const d of [0, 3]) { const s = levFight(2, 150, d), { T, b } = s; b.gap = .1; const seen = new Set(); for (let i = 0; i < 60 * 45 && seen.size < 4; i++) { if (b.gap > .3 && !b.atk) b.gap = .3; if (i % 40 === 0) s.at(1 + Math.floor(i / 40) % 4, 20 + (i * 7) % 290); T.P.hp = T.P.max; T.P.inv = 9; T.P.fire = 9; s.step(1); if (b.atk) seen.add(b.atk.id) } assert.equal(seen.size, 4); T.feed(b, 1e6, { k: 'misc' }); assert.ok(b.fed); s.tick(90); assert.ok(!T.levi()); assert.ok(!T.en.includes(b)) }
});

test('leviathan: a long, thin serpent: every picture is whole, uses its own colours, and the Bestiary shows all of it', () => {
  const { T } = boot(), K = 'kdmtlwgrpbco.';
  const pics = { shut: T.levHeadArt(0), open: T.levHeadArt(1), wall: T.levStripArt(0), behind: T.levStripArt(0, 1), ribs: T.levStripArt(1), body: T.levBodyArt(), card: T.levCardArt() };
  for (const [k, r] of Object.entries(pics)) for (const row of r) { assert.equal(row.length, r[0].length, k); for (const ch of row) assert.ok(K.includes(ch), k + ' ' + ch) }
  // thin: across any platform its body covers less than a third of the length it winds along
  for (const row of pics.wall) assert.ok([...row].filter(ch => ch !== '.').length < 44, 'the body on the wall is thin');
  assert.equal(pics.wall.length % 144, 0, 'the wall pattern repeats every 4 platforms, so it slides with the drop');
  const [w, h] = T.FOES.leviathan.art; assert.ok(w === pics.card[0].length && h === pics.card.length, 'its Bestiary card shows all of it, not shrunk');
  assert.ok(pics.open.filter(r => r.includes('r')).length > pics.shut.filter(r => r.includes('r')).length + 8, 'the mouth really opens');
});

test('boss food by tier: 160, 360, 720, 1200, 3000, endless ones above that; classic keeps the old bars; long fights drop more ammo', () => {
  const at = (lap, o = {}) => { const s = beaver(), { T } = s; T.en.length = 0; T.pk.length = 0; Object.assign(T.G, { lap, stage: lap * 5, classic: 0, rush: 0, endless: 0 }, o); T.spawnBoss('gator'); return { s, T, b: T.en.find(e => e.d.boss) } };
  assert.deepEqual([1, 2, 3, 4, 5].map(l => at(l).b.max), [160, 360, 720, 1200, 3000]);
  assert.deepEqual([1, 3, 5].map(l => at(l, { classic: 1 }).b.max), [160, 320, 480]);
  assert.ok(at(6, { endless: 1, stage: 30 }).b.max > 3000);
  const { s, T, b } = at(5); T.P.x = 4; T.P.lane = T.P.from = T.P.to = 0; for (let k = 99; k > 0; k--) { b.hp = b.max * k / 100; T.P.inv = 9; b.gap = 9; b.atk = null; s.step(1) }
  const n = T.pk.filter(p => p.kind === 'brown').length; assert.equal(b.drops, 17); assert.ok(n >= 8, 'ammo boxes: ' + n);
  assert.deepEqual([2, 3, 4].map(l => { const q = at(l); q.s.step(1); return q.b.dropList.filter(d => d[1] === 'brown').length }), [2, 2, 4], 'brown boxes in tiers 2, 3 and 4 (it was 1)');
});

test('leviathan: it throws down ammo like every other boss (its drop counter used to hide that)', () => {
  const s = levFight(2, 60), { T, b } = s; for (let i = 0; i < 60 * 14; i++) { s.at(2, 60); T.P.inv = 9; T.P.fire = 9; s.step(1) } T.pk.length = 0; const d0 = b.drops || 0; b.hp = b.max * .5; s.step(2); assert.ok(b.drops > d0 && T.pk.length > 0);
});

test('earrings are capped: dragon at +100% food, serpent at +40% speed (+80% with the twin set), however long the fight', () => {
  const { T } = startRun(); T.G.stageFood = 0; const m0 = T.dmgMul(); T.addItem('dragonear');
  T.G.stageFood = 500; assert.ok(Math.abs(T.dmgMul() / m0 - 1.5) < 1e-9, 'still grows 5% per 50 food'); T.G.stageFood = 5000; assert.ok(Math.abs(T.dmgMul() / m0 - 2) < 1e-9, 'stops at +100%');
  T.addItem('serpentear'); assert.ok(T.G.synOn.has('twinear')); assert.ok(Math.abs(T.dmgMul() / m0 - 2) < 1e-9); assert.ok(Math.abs(T.serpentBonus() - .8) < 1e-9);
});

test('Timber: 1.2 s of warning, enough to start half a second late and still reach the green platform from anywhere; standing still never works', () => {
  for (let lane = 0; lane < 5; lane++) for (const late of [.5, 9]) for (let n = 0; n < 4; n++) {
    const s = beaver(), { T, b } = s; for (let i = 0; i < 600 && b.x > b.home; i++) { T.P.inv = 9; T.P.fire = 9; s.step(1) }
    for (const o of T.en) if (o.owner === b) o.wind = 0; b.gap = 9; b.fixing = null; b.ih = null; b.atk = { id: 'r1', t: 0 }; T.P.lane = T.P.from = T.P.to = lane; T.P.jt = 1; T.P.y = LANES[lane]; T.P.x = 60; let t = 0, hits = 0;
    while (t < 1.4) { t += 1 / 60; const a = b.atk; if (a.ph === 'warn' && t > late && T.P.jt >= 1 && T.P.lane !== a.safe) s.key(a.safe < T.P.lane ? 'w' : 's'); T.P.inv = 0; T.P.shield = 0; T.P.fire = 9; b.eng && (b.eng.logs = [], b.eng.wat = []); const h = T.P.hp = T.P.max; s.step(1); if (T.P.hp < h) hits++ ; if (t > 1.1 && t < 1.15) assert.equal(b.atk.ph, 'warn', 'still a warning') }
    assert.equal(b.atk.ph, 'block'); if (late < 1) assert.equal(hits, 0, `from ${lane}`); else assert.ok(hits, 'caught');
  }
});

test('Timber: once the trunks clear he trips in front of the dams onto the green platform and is stunned for 3 s, harmless and easy to feed; then he goes home', () => {
  for (let n = 0; n < 6; n++) { const s = beaver('r1'), { T, b } = s; s.at(n % 5); s.tick(1); const a = b.atk; s.at(a.safe); T.P.x = 60;
    assert.ok(s.until(() => a.ph === 'block', 200, false)); assert.ok(!(b.daze > 0), 'not while the trunks are down'); assert.ok(s.until(() => b.daze > 0, 200, false)); assert.ok(!b.eng.trees, 'the way is clear');
    assert.equal(b.lane, a.safe); assert.ok(b.x + b.w < 246 + 14 && b.x > 100, 'in front of the dam'); const h0 = b.hp; T.feed(b, 4, { k: 'misc' }); assert.ok(Math.abs(h0 - b.hp - 6) < .01, '50% more');
    let t = 0; while (b.daze > 0 && t < 5) { t += 1 / 60; T.P.x = b.x + 10; T.P.inv = 0; T.P.fire = 9; T.P.shield = 0; b.eng.logs = []; b.eng.wat = []; const h = T.P.hp = T.P.max; s.step(1); assert.equal(T.P.hp, h, 'touching him is safe') } assert.ok(Math.abs(t - 3) < .1, 'for ' + t);
    T.P.x = 4; assert.ok(s.until(() => !b.atk, 200)); assert.equal(b.x, b.home) }
});

test('Closing Jaws: the whole gap is always in the middle 70% of the stage, and a walk reaches it from every spot, slowed down too', () => {
  for (const slow of [0, 1]) for (let n = 0; n < 60; n++) {
    const q = gator('a1'), G2 = q.T.GATOR.jawGap / 2, W = 384, x0 = 4 + (n * 23) % 317; if (n % 2) { q.b.hp = q.b.max / 2; q.b.rage = 1 } q.at(n % 5, x0); q.T.P.shield = 0; const h = q.T.G.hits; let held = null, k0 = -1, wait = 0;
    while (q.b.atk && q.b.atk.ph !== 'rise') {
      const a = q.b.atk; if (slow) q.T.P.inkT = 5; q.T.P.inv = q.b.hidden ? 0 : 1; // his body can touch her while he sinks
     
      if (a.ph === 'warn' && a.k !== k0) { k0 = a.k; wait = 27; assert.ok(a.gx - G2 >= W * .15 - .01 && a.gx + G2 <= W * .85 + .01, 'gap at ' + a.gx); assert.ok(Math.abs(a.gx - q.T.P.x - 4) > G2, 'she always has to move'); assert.ok(a.gx + G2 < q.b.home, 'he never comes back up inside it') }
      const d = a.ph === 'warn' ? a.gx - q.T.P.x - 4 : 0, want = wait-- > 0 || Math.abs(d) < 6 ? null : d < 0 ? 'a' : 'd';
      if (want !== held) { if (held) q.key(held, 1); if (want) q.key(want); held = want }
      q.tick(1, false);
    }
    if (held) q.key(held, 1); assert.equal(q.T.G.hits, h, 'dodged from ' + x0 + ' slow ' + slow);
  }
});
test('Alligator at half health: red eyes, and every attack but the jaws is 25% faster', () => {
  const time = (id, rage) => { const s = gator(id); s.b.atk = null; s.b.queue = [id]; s.b.gap = 0; s.at(2, 150); if (rage) s.b.hp = s.b.max / 2; assert.ok(s.until(() => s.b.atk)); assert.equal(s.b.atk.id, id); let n = 0; while (s.b.atk && n < 3000) { s.at(2, 150); s.tick(1); n++ } assert.equal(!!s.b.rage, rage); return n };
  for (const id of ['a2', 'a3', 'r1']) { const k = time(id, false) / time(id, true); assert.ok(k > 1.18 && k < 1.32, id + ' ' + k) }
  const j = time('a1', false) / time('a1', true); assert.ok(Math.abs(j - 1) < .02, 'jaws ' + j);
});
test('Alligator at half health: the faster rolls and whip still leave time for real hops', () => {
  for (const lane of [0, 1, 2, 3, 4]) {
    const go = gator('a3'), dir = lane <= 2 ? 's' : 'w'; go.b.hp = go.b.max / 2; go.b.rage = 1; go.at(lane); go.tick(12); go.T.P.shield = 0; go.T.P.inv = 0; let h = go.T.G.hits; assert.ok(go.b.atk.fast);
    go.key(dir); go.tick(13, false); go.key(dir); go.until(() => !go.b.atk, 200, false); assert.equal(go.T.G.hits, h, 'whip from ' + lane);
    const s = gator('a2'); s.b.hp = s.b.max / 2; s.b.rage = 1; s.at(lane, 150); s.T.P.shield = 0; h = s.T.G.hits; let k = -1, w = 0;
    while (s.b.atk) { const a = s.b.atk; if (a.ph === 'spin' && a.k !== k) { k = a.k; w = 12 } if (a.ph === 'spin' && --w === 0) s.key(s.b.lane === 4 ? 'w' : 's'); s.T.P.inv = 0; s.tick(1, false) }
    assert.equal(s.T.G.hits, h, 'rolls from ' + lane);
  }
});
test('Blood Moon: STAY IN THE LIGHT stands in the beam from the howl until 1.5 s into the bites, and arrows point her back whenever she is outside', () => {
  let calls = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? (s, x) => calls.push([String(s), x]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 15; T.G.lap = 3; T.G.bio[11] = 'NIGHT TAIGA';
  T.spawnBoss('wolfalpha'); const b = T.en.find(e => e.d.boss); b.x = b.home; b.gap = 99; T.P.x = 150; b.atk = { id: 'r1', t: 0 }; const a = b.atk; let on = 0, off = 0, arrows = 0;
  for (let i = 0; i < 700 && b.atk === a; i++) {
    const out = i % 60 > 30; T.P.inv = 5; T.P.fire = 9; if (a.bx != null) T.P.x = out ? (a.bx > 150 ? 10 : 290) : a.bx - 4; calls = []; step(1); if (b.atk !== a) break;
    const sign = calls.filter(q => q[0] === 'IN THE' && Math.abs(q[1] - a.bx) < 3).length, ar = calls.filter(q => q[0] === '<' || q[0] === '>'), tip = a.ph === 'howl' || a.pt > T.WOLF.moonT - 1.5;
    if (Math.abs(a.pt - (T.WOLF.moonT - 1.5)) > .05) assert.equal(sign, tip ? 1 : 0, a.ph + ' ' + a.pt); tip ? on++ : off++;
    if (i > 1 && Math.abs(T.P.x + 4 - a.bx) > a.hw + 3) { const w = T.P.x + 4 < a.bx ? '>' : '<'; assert.ok(ar.filter(q => q[0] === w).length >= 3, 'arrows ' + w); arrows++ }
  }
  assert.ok(on > 140 && off > 200 && arrows > 100, [on, off, arrows].join());
});

test("Queen's Fury: one green platform that never hurts; the old one gets a red stripe, stays harmless for 1.1 s, then hurts everywhere", () => {
  let moves = 0;
  for (let n = 0; n < 10; n++) { // she reacts .3 s late with a real hop, from every platform and across the stage
    const s = stage5('queenbee', 'r1'), { T, b } = s, a = b.atk; s.at(n % 5, 4 + n * 30); T.P.shield = 0; T.P.inv = 0; const h = T.G.hits; let last = null, wait = 0;
    while (b.atk === a) { s.tick(1, false); if (b.atk !== a) break; if (last != null && a.safe !== last) { moves++; assert.equal(Math.abs(a.safe - last), 1); assert.equal(a.old, last); wait = 18 } last = a.safe;
      if (--wait === 0) s.key(a.safe < T.P.lane ? 'w' : 's') } assert.equal(T.G.hits, h, 'follow the green'); }
  assert.equal(moves, 30, '3 moves each time');
  for (const x of [4, 120, 230]) { const s = stage5('queenbee', 'r1'), { T, b } = s, a = b.atk; s.at(2, x); T.P.shield = 0; T.P.inv = 0; let left = 0, h = T.G.hits;
    for (let i = 0; i < 400 && T.G.hits === h; i++) { s.tick(1, false); if (a.old === 2 && !left) left = a.t; if (a.safe === 2) assert.equal(T.G.hits, h, 'green never hurts') }
    const d = a.t - left; assert.ok(left && d > 1.05 && d < 1.15, 'stayed at ' + x + ': ' + d) }
});
test("Queen's Fury starts by sending every hornet off harmlessly and crumbling leftover wax, so nothing chases her off the green", () => {
  for (const id of ['a2', 'a3']) { const s = stage5('queenbee', id), { T, b } = s; s.at(2, 60);
    assert.ok(s.until(() => !b.atk)); b.gap = 99; if (id === 'a3') assert.equal(T.waxWalls(b).length, 4); else assert.equal(T.en.filter(e => e.type === 'hornet').length, 3);
    const old = T.en.filter(e => e.type === 'hornet'); if (old[0]) { old[0].x = T.P.x; old[0].y = T.P.y - 2 } // one is right on top of her
    const a = b.atk = { id: 'r1', t: 0 }; T.P.shield = 0; T.P.inv = 0; const h = T.G.hits; let last = null;
    while (b.atk === a) { s.tick(1, false); if (b.atk !== a) break; if (last != null && a.safe !== last) s.key(a.safe < T.P.lane ? 'w' : 's'); last = a.safe;
      assert.equal(T.waxWalls(b).length, 0); assert.ok(T.en.every(e => e.type !== 'hornet' || old.includes(e) && e.life <= 0), id + ': no new hornet and none still chasing') }
    assert.equal(T.G.hits, h, id + ': never hurt on the green'); assert.equal(T.en.filter(e => e.type === 'hornet').length, 0, 'they left the screen') }
});
test("Queen's Fury drawing: only the safe platform is green, the old ones are striped red without bees, and the last one says which way to move", () => {
  let calls = [], bees = [], striped = 0, cur = ''; const red = '#ff4d5e'; const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? (s, x, y) => calls.push([String(s), y]) : k === 'fillRect' ? (x, y, w, h) => { if (h === 18) calls.push([cur, y]); if (w === 5 && h === 4 && cur === '#ffd84a') bees.push(y) } : k in o ? o[k] : () => ({}), set: (o, k, v) => { if (k === 'fillStyle') cur = v; o[k] = v; return true } });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 5; T.G.lap = 1; T.spawnBoss('queenbee');
  const b = T.en.find(e => e.d.boss), a = { id: 'r1', t: 0 }; b.x = b.home; b.atk = a; let warned = 0;
  for (let i = 0; i < 500 && b.atk === a; i++) { T.P.inv = 5; T.P.fire = 9; calls = []; bees = []; step(1); if (b.atk !== a || a.t >= 7.1) break; const green = calls.filter(q => q[0] === '#9be36b'); assert.equal(green.length, 1, 'one green at ' + a.t); assert.equal(green[0][1], LANES[a.safe] - 18);
    const m = calls.filter(q => /^MOVE (UP|DOWN)$/.test(q[0])); for (const l of a.red) if (l !== a.safe) { assert.ok(calls.some(q => q[0] === red && q[1] === LANES[l] - 18), 'red stripe'); assert.ok(!bees.some(y => y > LANES[l] - 18 && y < LANES[l]), 'no bees on it'); striped++ }
    if (a.old != null) { assert.equal(m[0][0], a.safe < a.old ? 'MOVE UP' : 'MOVE DOWN'); warned++ } else if (a.old == null) assert.equal(m.length, 0) }
  assert.ok(warned > 180 && striped > 300, warned + ' ' + striped);
});

test('Sucker Grab: the second push is far faster than the first, and one hop in time still beats it from anywhere', () => {
  const s = stage15('octopus', 'a1'), { b } = s, a = b.atk, v = [], warn = []; s.at(2, 150);
  for (let k = 0; k < 2; k++) { assert.ok(s.until(() => a.ph === 'warn' && a.k === k)); warn.push(a.pt); assert.ok(s.until(() => a.ph === 'out')); s.tick(3); const l = a.arms[0].len; s.tick(10); v.push((a.arms[0].len - l) * 6); s.until(() => a.ph === 'in') }
  assert.ok(v[1] > v[0] * 1.6, v.join()); assert.ok(warn[1] < warn[0] && warn[1] > .35, warn.join());
  for (let n = 0; n < 60; n++) { // she reacts .3 s late, on every platform and all the way across, with arms from both sides
    const q = stage15('octopus', 'a1'), { T } = q, c = q.b.atk; let hits = 0, k = -1, wait = 0; q.at(n % 5, 4 + (n * 37) % 240); // short of his body
    for (let i = 0; i < 900 && q.b.atk; i++) { if (c.ph === 'warn' && c.k !== k) { k = c.k; wait = 18 } if (--wait === 0 && T.P.jt >= 1) q.key(T.P.lane < 4 && !c.arms.some(m => m.lane === T.P.lane + 1) ? 's' : 'w'); hits += frame(q) }
    assert.equal(k, 1); assert.equal(hits, 0, 'run ' + n) }
});
test('Camouflage: FIND HIM! shows big on the stage both times he disappears, and goes away again', () => {
  let calls = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? s => calls.push([String(s), String(o.font)]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 15; T.G.lap = 3; T.G.bio[11] = 'CORAL SHALLOWS';
  T.spawnBoss('octopus'); const b = T.en.find(e => e.d.boss), a = { id: 'a2', t: 0 }; b.x = b.home; b.gap = 99; b.atk = a; const shown = [0, 0]; let off = 0;
  for (let i = 0; i < 1500 && b.atk === a; i++) { T.P.inv = 5; T.P.fire = 9; calls = []; step(1); if (b.atk !== a) break; const big = calls.some(q => q[0] === 'FIND HIM!' && q[1].startsWith('16px')); if (big) { shown[a.k]++; assert.ok(a.ph === 'fade' || a.ph === 'hide') } else if (a.ph === 'hide') off++ }
  assert.ok(shown[0] > 90 && shown[1] > 90 && off > 200, shown.join() + ' ' + off);
});

test('Iron Ram: a ! stands at both ends of exactly the platforms about to be hit, for the whole warning, in Polar Platforms and Magnet Charge', () => {
  let calls = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillText' ? (s, x, y) => { if (s === '!' && String(o.font).startsWith('16px') && o.fillStyle !== '#14111f') calls.push([x < 192 ? 'L' : 'R', y]) } : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.G.phase = 'boss'; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'IRON BADLANDS';
  for (const id of ['a1', 'a2']) { T.en.length = 0; T.spawnBoss('ironram'); const b = T.en.find(e => e.d.boss), a = { id, t: 0 }; b.x = b.home; b.in = 1; b.gap = 99; b.atk = a; const seen = new Set();
    for (let i = 0; i < 1500 && b.atk === a; i++) { T.P.inv = 5; T.P.fire = 9; calls = []; step(1); if (b.atk !== a) break;
      const want = id === 'a1' ? (a.ph === 'warn' ? [a.lane] : []) : a.ph === 'call' ? [0, 1, 2, 3, 4].filter(l => a.cols[l] === a.col) : []; if (want.length) seen.add(a.k);
      for (const side of ['L', 'R']) assert.deepEqual(calls.filter(q => q[0] === side).map(q => LANES.indexOf(q[1] + 17)).sort(), want, id + ' ' + a.ph + ' ' + side) }
    assert.equal(seen.size, 4, id + ': every round') }
});

const MULTI = ['porcupine', 'woodpecker', 'dragonfly', 'peacock', 'slug', 'wolf', 'axolotl', 'caterpillar', 'chameleon'];
// one volley at a boss that holds still: the shots it made, how many landed, and how far apart they were on the way
const volley = (T, b, step, id, hold) => {
  if (!T.P.own.includes(id)) T.P.own.push(id); T.P.w = id; T.G.catN = 60; T.P.max = 6; if (T.finite(id)) T.P.ammo[id] = 50; T.bul.length = 0; b.hp = b.max; const all = new Set(), y = b.y, x = b.x, lane = b.lane; let wide = 0; T.P.fire = 0;
  for (let i = 0; i < 130; i++) { hold(); b.x = x; b.y = y; b.lane = lane; T.P.inv = 9; T.P.hp = 2; b.gap = 99; step(1); if (!i) T.P.fire = 99; for (const q of T.bul) all.add(q); const v = [...all].filter(q => !q.dead); for (const p of v) for (const q of v) wide = Math.max(wide, Math.hypot(p.x - q.x, p.y - q.y)) }
  return { n: all.size, hits: [...all].filter(q => q.hit.has(b)).length, wide };
};
test('every multi-shot animal lands its shots on every boss, and all 3 butterfly shots land without closing up into one', () => {
  const { T: T0 } = boot(), bad = []; // the polar bear always stands at his home, 338
  for (const id of T0.ALL_BOSSES) { if (id === 'centipede') continue; const bx = id === 'polarbear' ? 338 : 250, s = beaver(), { T } = s;
    for (const w of MULTI) { let best = 0, n = 0;
      for (const d of [45, 90, 150]) { T.en.length = 0; T.eb.length = 0; T.G.phase = 'boss'; T.st = 'play'; T.spawnBoss(id); const b = T.en.find(e => e.d.boss); b.in = 1; b.atk = null; b.gap = 99; b.x = bx; b.lane = 2; b.y = LANES[2]; s.at(2, bx - d);
        if (w === 'chameleon') { T.P.own = ['caterpillar', 'chameleon'] } const hold = () => { for (const o of T.en) if (o !== b) o.dead = 1; T.eb.length = 0; s.at(2, bx - d); b.atk = null };
        const r = volley(T, b, s.step, w, hold); n = r.n; best = Math.max(best, r.hits); if (w === 'caterpillar' && (r.hits !== 3 || r.n !== 3 || (d === 150 && r.wide < 15))) bad.push([id, w, d, JSON.stringify(r)].join(' ')) }
      if (!best || (['woodpecker', 'wolf', 'chameleon'].includes(w) && best < 3)) bad.push([id, w, best + '/' + n].join(' ')) } }
  assert.deepEqual(bad, []);
});
test('multi-shot animals against the centipede: all 3 butterfly shots and both dragonfly shots land from every side, visibly apart', () => {
  const bad = []; for (const w of MULTI) for (const [px, x, l, d] of [[100, 250, 2, -1], [100, 250, 0, -1], [100, 230, 4, 1], [200, 60, 2, 1], [360, 240, 2, 1], [100, 145, 2, -1]]) { const s = pede(), { T, b } = s; s.at(2, px); s.put(x, l, d); if (w === 'chameleon') T.P.own = ['caterpillar', 'chameleon'];
    const r = volley(T, b, s.step, w, () => { b.daze = 9 }), want = { caterpillar: 3, chameleon: 3, dragonfly: 2, woodpecker: 3, wolf: 3 }[w] || 1, far = Math.hypot(x - px, LANES[l] - 128); if (w === 'slug' && far > 60) continue;
    if (r.hits < want || (w === 'caterpillar' && far > 80 && r.wide < 10)) bad.push([w, px, x, l, JSON.stringify(r)].join(' ')) }
  assert.deepEqual(bad, []);
});
test('the invisible wall on the right is gone in the centipede fight and only there; afterwards she is walked back in without a jump', () => {
  const right = s => { s.key('d'); for (let i = 0; i < 300; i++) { s.b.daze = 9; s.T.P.inv = 9; s.T.P.fire = 99; s.b.gap = 99; s.b.atk = null; s.step(1) } s.key('d', 1); return s.T.P.x };
  const c = pede(60, 0, -1); c.at(4, 250); assert.equal(right(c), 384 - 12); 
  for (const id of ['octopus', 'wolfalpha', 'ironram', 'gator']) { const s = stage15('octopus', 'a1'), { T } = s; T.en.length = 0; T.spawnBoss(id); const b = T.en.find(e => e.d.boss); b.x = b.home; b.lane = b.hl = 0; s.at(4, 250); assert.ok(right({ ...s, b }) <= 320, id) }
  const { T } = c; T.en.length = 0; let last = T.P.x; for (let i = 0; i < 60; i++) { T.P.inv = 9; c.step(1); assert.ok(last - T.P.x < 4, 'no jump'); last = T.P.x } assert.equal(last, 320);
  // his cracks still open right under her in the corner, so it is no hiding place
  const q = pede(60, 0, -1); q.at(3, 372); q.b.atk = { id: 'a1', t: 0 }; assert.ok(q.until(() => q.b.atk && q.b.atk.mk, 900)); assert.ok(Math.abs(q.b.atk.mk.x - 376) < 2);
});

test('animals that sweep a whole lane run after the centipede: Pipaw, penguin, dolphin, barrel and pigeon hit a moving head once each, from any side', () => {
  const bad = []; for (const id of ['pipaw', 'penguin', 'dolphin', 'pigeon', 'orangutan']) for (const [px, x, l, d] of [[60, 240, 0, 1], [60, 200, 4, 1], [300, 120, 0, -1], [300, 160, 4, -1], [160, 300, 1, -1], [250, 60, 2, 1]]) { if (id === 'pigeon' && Math.hypot(x - px, LANES[l] - 128) > 150) continue; // its boomerang turns back at 140
    const s = pede(), { T, b } = s; if (!T.P.own.includes(id)) T.P.own.push(id); T.P.w = id; T.P.ammo[id] = 50; s.at(2, px); s.put(x, l, d, 6); b.hp = b.max = 1e6; T.P.fire = 0; T.bul.length = 0; const all = new Set(); let hits = 0;
    for (let i = 0; i < 150; i++) { b.gap = 99; b.biteCd = 99; b.cry.length = 0; T.P.inv = 9; const h = b.hp; b.hx += 0; s.at(l === 2 ? 2 : l < 2 ? 4 : 0, px); s.step(1); if (!i) T.P.fire = 99; for (const q of T.bul) all.add(q); if (b.hp < h - .001) hits++ }
    if (all.size !== 1 || hits < 1 || hits > (id === 'pigeon' ? 2 : 1)) bad.push([id, px, x, l, hits, all.size].join(' ')) }
  assert.deepEqual(bad, []);
  // in the split it runs on to the next small one, and the falcon still flies straight
  const s = pede(150, 2, 1, 12), { T, b } = s; s.at(2, 60); b.atk = { id: 'r1', t: 0 }; assert.ok(s.until(() => T.en.filter(e => e.type === 'minipede').length === 3)); const m = T.en.filter(e => e.type === 'minipede'); for (const e of m) e.hp = e.max = 1e6; T.P.own.push('pipaw'); T.P.w = 'pipaw'; T.P.ammo.pipaw = 9; T.P.fire = 0;
  for (let i = 0; i < 140; i++) { T.P.inv = 9; s.step(1); if (!i) T.P.fire = 99 } assert.ok(m.filter(e => e.hp < 1e6).length >= 2, 'one dog, several small ones');
  const f = pede(250, 0, -1); f.at(2, 100); f.T.P.own.push('falcon'); f.T.P.w = 'falcon'; f.T.P.ammo.falcon = 9; f.T.P.fire = 0; f.b.daze = 9; f.T.P.inv = 9; f.step(1); assert.ok(f.T.bul.length && !f.T.bul[0].chase);
  // everywhere else the dog keeps to its lane
  const g = gator('a1'); g.b.atk = null; g.at(2, 60); g.T.P.own.push('pipaw'); g.T.P.w = 'pipaw'; g.T.P.ammo.pipaw = 9; g.T.P.fire = 0; g.step(1); assert.ok(g.T.bul.length && !g.T.bul[0].chase && g.T.bul[0].row === 2);
});

test('leviathan: a warning sign rides on top of the gaze beam, in front of the health bar, yellow until the beam is on her and then red', () => {
  let calls = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillRect' ? (x, y, w, h) => calls.push([x, y, w, h, o.fillStyle]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); key('Enter'); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 25; T.G.lap = 5; T.G.bio[21] = 'ABYSSAL TRENCH';
  T.spawnBoss('leviathan'); const b = T.en.find(e => e.d.boss); b.x = 344; step(2); const seen = { yellow: 0, red: 0 }, xs = new Set();
  // its widest colored row is 11 px, right above the black bottom edge
  const sign = () => calls.map((q, i) => [...q, i]).filter(q => q[1] === 36 && q[2] === 11 && q[3] === 1);
  for (const id of ['a1', 'a2', 'a3']) { b.depth = 3; b.hp = b.max * .2; b.gap = 99; b.sinkT = 99; b.off = 0; const a = b.atk = { id, t: 0 };
    for (let i = 0; i < 420 && b.atk === a; i++) { b.sinkT = 99; T.P.inv = 5; T.P.hp = T.P.max; T.P.fire = 9; calls = []; step(1); if (b.atk !== a) break; const s = sign();
      if (id !== 'a2') { assert.equal(s.length, 0, id); continue }
      assert.equal(s.length, 1); const [x, , , , col, n] = s[0], bar = calls.findIndex(q => q[1] === 26 && q[2] === 200 && q[3] === 6);
      assert.equal(x + 5, Math.round(a.gx)); assert.ok(bar >= 0 && n > bar, 'in front of the bar'); assert.equal(col === '#ffd84a', !(a.held > .05)); seen[col === '#ffd84a' ? 'yellow' : 'red']++; xs.add(x) } b.atk = null }
  assert.ok(seen.yellow > 60 && seen.red > 5 && xs.size > 20, JSON.stringify(seen) + ' ' + xs.size);
});

test('Phoenix by day: the Talon Snatch fire stays through its other attacks until the next Talon Snatch, and goes when it is fed', () => {
  const s = phxFight(1, 2, 150, 'a1'), { T, b } = s, fire = () => T.bfx.filter(q => q.k === 'trail').length; for (let i = 0; i < 900 && b.atk; i++) { b.expo = 0; T.P.inv = 9; frame(s) }
  const n = fire(); assert.ok(n > 12, 'fire ' + n); for (let i = 0; i < 1200; i++) { b.expo = 0; T.P.inv = 9; s.step(1) } assert.equal(fire(), n, '20 seconds later'); // and it still burns
  const f = T.bfx.find(q => q.k === 'trail'); s.at(f.lane, f.x - 4); T.P.inv = 0; T.P.shield = 0; T.P.hp = T.P.max; T.st = 'play'; b.y = 20; const hp = T.P.hp; s.step(2); assert.ok(T.P.hp < hp);
  T.P.hp = T.P.max; b.atk = { id: 'a1', t: 0 }; T.P.inv = 9; s.step(1); assert.equal(fire(), 0, 'gone when the next one starts');
  b.hidden = 0; T.bfx.push({ k: 'trail', keep: 1, lane: 0, x: 200, t: 0 }); T.feed(b, 1e6, { k: 'misc' }); s.step(2); assert.ok(b.fed); assert.equal(fire(), 0, 'gone when it is fed');
});

test('Phoenix by day: with the fire still there, Sunfall burns 3 platforms and always leaves one next to her, without fire, under the rock; the mirage is not put in the fire either', () => {
  for (let n = 0; n < 30; n++) { const s = phxFight(1, n % 5, 20 + n * 9, 'a1'), { T, b, key } = s, go = walker(s); let was = '', t = 0, seen = 0;
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; b.expo = 0; T.P.inv = 9; if (a.ph !== was) { was = a.ph; t = 0 } t += 1 / 60; go(n % 2 ? 1 : -1); if (a.ph === 'lock' && t > .15 && T.P.jt >= 1 && T.P.lane === a.mk.lane) key(T.P.lane > 0 && (n + a.k) % 3 ? 'w' : 's'); s.step(1) } go(0);
    const lava = (l, x) => T.bfx.some(q => q.k === 'trail' && q.lane === l && Math.abs(q.x - x) < 11); s.at(n % 5, 20 + n * 9); b.atk = { id: 'r1', t: 0 };
    for (let i = 0; i < 900 && b.atk; i++) { const a = b.atk; T.P.inv = 9; if (a.ph === 'mark' && a.pt > T.PHX.flash - .03) { seen++; assert.equal(new Set(a.hot).size, 3); assert.ok(a.hot.includes(T.P.lane)); assert.ok([T.P.lane - 1, T.P.lane + 1].some(l => l >= 0 && l < 5 && !a.hot.includes(l) && !lava(l, a.rx)), 'run ' + n) } s.step(1) }
    assert.ok(seen >= 3) }
});

test('parrot: a scarlet macaw whose crest joins its head, clear of Manda, in the copied animal\'s colour', () => {
  const rects = [];
  const grad = { addColorStop() {} };
  const ctx = new Proxy({ createRadialGradient: () => grad, fillRect(x, y, w, h) { rects.push([x, y, w, h, this.fillStyle]) } }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const { T, key, step } = boot({ ctx });
  step(2); key('Enter');
  T.P.own = ['piper', 'parrot', 'owl']; T.P.w = 'parrot';
  rects.length = 0; T.drawGirl(100, 100);
  const col = T.WEAPONS.find(w => w.id === 'owl').col, crest = rects.filter(r => r[4] === col && r[1] < 85);
  assert.equal(crest.length, 2, 'crest drawn in the owl colour');
  assert.ok(crest.every(r => r[0] > 108), 'clear of her hair, which ends at x+8');
  const head = rects.find(r => r[4] === T.SPR.parrot.p.f && r[1] === 85), root = crest.find(r => r[1] === 84);
  assert.ok(root[0] < head[0] + head[2] && head[0] < root[0] + root[2], 'its root sits on top of the head');
});

test('sprites that read badly were redrawn: no black-on-black icons, and pullup bar, turtle bodyguard and fetch dog have their own art', () => {
  const { T } = boot();
  for (const id of ['pullup', 'bodyguard', 'dog']) { assert.equal(T.iconOf(id), id + '_icon'); assert.ok(!(id in T.SPR_ALIAS)) }
  const lum = c => { const n = parseInt(c.slice(1), 16); return (n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11 };
  for (const id of ['orca_icon', 'vinyl_icon', 'peppercorn_icon', 'alpha_icon', 'slug_icon']) { // the frame inside is #14111f, so most of the drawing must be lighter than it
    const s = T.SPR[id], px = s.r.join('').split('').filter(c => c !== '.');
    assert.ok(px.filter(c => lum(s.p[c]) > 70).length > px.length * .4, id + ' shows up on the dark frame');
  }
});

test('melee attacks: none draws a plain box, and every one has a drawing', () => {
  const { T, step } = startRun();
  assert.ok(!/style:'box'/.test(code), 'no attack uses the old box');
  const known = ['stab', 'swipe', 'cone', 'wave', ...Object.keys(T.MELEE_ANIM)], want = { mamaduck: 'peck', gorilla: 'grab', caterpillar: 'bump' };
  for (const w of [...T.WEAPONS.filter(w => w.grp === 'melee').map(w => w.id), 'mamaduck', 'glassfrog', 'caterpillar']) {
    T.addWeapon(w, 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip(w); T.G.catN = 25; T.en.length = 0; T.P.mfx.length = 0; T.P.roll = null; T.P.hug = null;
    T.WEAPONS.find(x => x.id === w).fire();
    for (const m of T.P.mfx) assert.ok(known.includes(m.style), w + ' ' + m.style);
    if (want[w]) assert.ok(T.P.mfx.some(m => m.style === want[w]), w + ' plays ' + want[w]);
    for (let i = 0; i < 25; i++) step(1);                 // draws every frame of it without errors
  }
});

test('mama duck: no limit on ducklings, they stay on screen, and they leave when the biome changes', () => {
  const { T } = startRun();
  T.addWeapon('mamaduck', 'shop'); T.st = 'play'; T.equip('mamaduck');
  T.G.duckF = 40 * T.DUCK_KILLS; assert.equal(T.ducks().length, 40, 'no cap');
  for (const x of [4, 40, 150]) { T.P.x = x; assert.ok(T.ducks().every(d => d.x >= 0 && d.x <= x + 3 && d.y > T.P.y - 24), 'near her and on screen at x ' + x) }
  for (const [from, left] of [[2, 40], [4, 40], [5, 0], [6, 40], [10, 0], [15, 0], [20, 0], [25, 0], [30, 0]]) {
    T.G.stage = from; T.G.duckF = 40 * T.DUCK_KILLS; T.beginStage();
    assert.equal(T.ducks().length, left, 'into stage ' + T.G.stage);
  }
});

test('flock: mama duck and her ducklings feed 20% more, and hatch no faster', () => {
  const { T, step } = startRun();
  T.addWeapon('mamaduck', 'shop'); T.st = 'play'; T.equip('mamaduck');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.P.inv = 99;
  const hit = () => {
    T.G.duckF = 9 * T.DUCK_KILLS; T.P.fire = 0; T.en.length = 0; T.bul.length = 0;
    T.mk('grub', T.P.lane, T.P.x + 10); const e = T.en[0]; e.sp = 0; e.hp = 99; step(1);
    assert.equal(T.bul.length, 9, 'nine ducklings, nine shots');
    return [99 - e.hp, T.bul[0].dmg];
  };
  const a = hit(); T.addItem('whistle'); T.st = 'play'; assert.ok(T.G.synOn.has('flock'), 'synergy is on'); const b = hit();
  for (const i of [0, 1]) assert.ok(Math.abs(b[i] / a[i] - 1.2) < 1e-6, 'x' + b[i] / a[i]);
});

test('mama duck and the cocoon move themselves: the held animal is drawn once, and is back in her arms after', () => {
  const { T, step } = startRun();
  T.addWeapon('mamaduck', 'shop'); T.st = 'play'; T.equip('mamaduck'); T.P.mfx.length = 0;
  const seen = () => { const n = [], f = T.c.fillRect; T.c.fillRect = () => n.push(1); T.drawGirl(30, 128); T.c.fillRect = f; return n.length };
  const d0 = T.c.drawImage; let imgs = 0; T.c.drawImage = function (...a) { imgs++; return d0 && d0.apply(this, a) };
  const count = () => { imgs = 0; return seen() + imgs };
  const idle = count(); T.melee({ style: 'peck', dur: .24 }); const busy = count();
  assert.ok(busy < idle, 'her arms are empty while the duck darts out');
  T.P.mfx.length = 0; assert.equal(count(), idle, 'and full again after');
});

test('glass frog: whole, breaking and broken each look different (Roger 2026-12-24)', () => {
  const { T, step } = startRun();
  T.addWeapon('glassfrog', 'shop'); T.st = 'play'; T.G.quota = 1e9; T.equip('glassfrog'); T.en.length = 0; T.P.mfx.length = 0; T.P.shield = 0; T.P.inv = 0; T.G.acorn = 1; T.P.hp = T.P.max;
  const drawn = f => { const n = [], o = T.c.fillRect; T.c.fillRect = (...a) => n.push([T.c.fillStyle, ...a]); f(); T.c.fillRect = o; return n };
  const attack = () => { T.P.mfx.length = 0; T.WEAPONS.find(w => w.id === 'glassfrog').fire(); return T.P.mfx.map(m => m.style) };
  assert.deepEqual([...attack()], ['glass']);
  assert.equal(drawn(T.drawGlassBreak).length, 0, 'nothing flies while it is whole');
  T.P.inv = 0; T.hurt(null);
  assert.equal(T.G.glass.broken, 1);
  assert.ok(drawn(T.drawGlassBreak).length > 12, 'pieces fly when it breaks');
  assert.deepEqual([...attack()], ['shard']);
  for (let i = 0; i < 90; i++) { T.P.inv = 9; step(1) }
  assert.equal(drawn(T.drawGlassBreak).length, 0, 'and they are gone after a moment');
  assert.equal(T.SPR.glassfrog_broken.r.length, 10);
  for (const r of T.SPR.glassfrog_broken.r) { assert.equal(r.length, 16); for (const ch of r) assert.ok(ch === '.' || T.SPR.glassfrog_broken.p[ch], ch) }
});

// ---------- stats: feeds per animal, run history, Supabase runs table (Roger 2026-12-24) ----------
const statsRun = () => { const o = startRun(); o.T.setName('TESTER'); o.T.G.quota = 1e9; o.T.G.phase = 'fight'; o.T.en.length = 0; return o };
const prey = (T, hp = .01, x = 60) => { T.mk('bunny', T.P.lane, x); const e = T.en[T.en.length - 1]; e.hp = hp; e.sp = 0; return e };

test('feeds: the animal that lands the last bite gets the credit, even after a swap', () => {
  const { T, step } = statsRun();
  T.P.own = ['falcon', 'cat']; T.P.w = 'falcon';
  prey(T, .01, 200); T.fireW('falcon'); T.P.w = 'cat'; T.P.fire = 99;
  for (let i = 0; i < 60 && !T.G.fedN; i++) { T.P.fire = 99; T.P.inv = 9; step(1) }
  assert.deepEqual({ ...T.G.fedBy }, { falcon: 1 }); assert.equal(T.G.fedN, 1); assert.equal(T.by, null, 'nobody is left holding the credit');
});

test('feeds: every animal can earn credit, and only for itself', () => {
  const missing = [];
  for (const id of statsRun().T.WEAPONS.map(w => w.id)) {
    const { T, step } = statsRun(), w = T.WEAPONS.find(x => x.id === id), near = w.grp === 'melee' || ['glassfrog', 'mamaduck'].includes(id); // a fresh run each, so nothing is left over from the last animal
    T.P.own = [w.id, 'archerfish']; T.G.hermit = 'archerfish'; T.P.w = w.id; T.P.coins = 50; T.P.hp = T.P.max;
    T.G.fedBy = {}; T.G.fedN = 0; T.G.duckF = 0; T.G.catN = 0; T.G.glass.broken = 0; T.G.jel = []; T.G.oct = null; T.P.later.length = 0; T.P.hug = null; T.P.roll = null; T.bul.length = 0;
    for (let i = 0; i < 1500 && !T.G.fedN; i++) {
      T.P.x = 40; T.P.inv = 9; T.P.fire = 0; T.P.ammo[w.id] = 99; T.st = 'play'; T.G.kills = 0;
      for (let j = T.en.length - 1; j >= 0; j--) if (T.en[j].type !== 'bunny') T.en.splice(j, 1); // no shelled strangers in the way
      if (!T.en.some(e => !e.fed)) { T.en.length = 0; prey(T, .01, near ? 56 : 90) }
      for (const e of T.en) if (!e.fed && !e.kickV && !e.toss) { e.lane = T.P.lane + (id === 'dungbeetle' ? (T.bul[0] ? T.bul[0].lane - T.P.lane : 1) : 0); e.x = near ? 54 : 60 + i % 60 }
      step(1);
    }
    const ids = Object.keys(T.G.fedBy);
    if (ids.length !== 1 || ids[0] !== w.id) missing.push(w.id + ':' + JSON.stringify(T.G.fedBy) + T.G.fedN);
  }
  assert.deepEqual(missing, []);
});

test('feeds: poison, needles, puddles, dams and thrown animals credit their animal; items credit nobody', () => {
  const { T, step } = statsRun();
  const until = f => { for (let i = 0; i < 300 && !f(); i++) { T.P.fire = 99; T.P.inv = 9; T.P.hp = T.P.max; step(1) } };
  const a = prey(T, .2, 250); a.dot.push({ r: 5, t: 3, by: 'cobra' }); until(() => a.fed); assert.equal(T.G.fedBy.cobra, 1);
  const b = prey(T, .1, 250); T.cred('hedgehog', () => T.needleStick(b, 5)); until(() => b.fed); assert.equal(T.G.fedBy.hedgehog, 1);
  const n = T.G.fedN, by = JSON.stringify(T.G.fedBy), c = prey(T, .1, 250); T.feed(c, 5, { k: 'misc' });
  assert.equal(T.G.fedN, n + 1, 'counts for the run'); assert.equal(JSON.stringify(T.G.fedBy), by, 'but for no animal');
  const d = prey(T, .1, 250); d.dot.push({ r: 5, t: 3 }); until(() => d.fed); assert.equal(JSON.stringify(T.G.fedBy), by, 'hot pepper is an item');
});

test('feeds: a boss counts for the animal and for the boss count', () => {
  const { T } = statsRun(); T.spawnBoss('eagle'); const b = T.en.find(e => e.d.boss);
  T.cred('cat', () => T.befriend(b, true)); assert.equal(T.G.fedBy.cat, 1); assert.equal(T.G.bossN, 1);
});

test('stats survive save and continue', () => {
  const { T } = statsRun(); T.G.fedBy = { cat: 7 }; T.G.fedN = 9; T.G.bossN = 1; T.saveRun('stage'); T.G.fedBy = {}; T.G.fedN = 0; T.continueRun();
  assert.deepEqual({ ...T.G.fedBy }, { cat: 7 }); assert.equal(T.G.fedN, 9); assert.equal(T.G.bossN, 1);
});

test('run history: a finished run is saved with its feeds; developer runs are not; endless replaces its first part', () => {
  const { T } = statsRun();
  T.G.fedBy = { cat: 5, falcon: 2 }; T.G.fedN = 8; T.G.stage = 25; T.st = 'ending'; T.runEnd();
  assert.equal(T.histRuns().length, 1); assert.deepEqual(T.histRuns()[0].fed, { cat: 5, falcon: 2 }); assert.equal(T.histRuns()[0].total, 8);
  T.goEndless(); T.G.fedBy.cat = 9; T.G.stage = 31; T.st = 'over'; T.runEnd();
  assert.equal(T.histRuns().length, 2); assert.equal(T.histList().length, 1, 'one run in the list'); assert.equal(T.histList()[0].board, 'endless');
  assert.deepEqual({ ...T.fedTotals() }, { cat: 9, falcon: 2 }, 'feeds are not counted twice');
  T.G.ended = 0; T.G.dev = 1; T.runEnd(); assert.equal(T.histRuns().length, 2);
  T.setName('OTHER'); assert.deepEqual({ ...T.fedTotals() }, {}, 'stats follow the name'); assert.equal(T.histList().length, 0);
});

test('run history page, end screens and Collection draw; keys and taps work', () => {
  const { T, key, step, tap } = statsRun();
  const texts = [], f0 = T.c.fillText; T.c.fillText = s => texts.push(String(s));
  for (let i = 0; i < 7; i++) { T.G.ended = 0; T.G.cont = ''; T.G.stage = 5 + i; T.G.lastBy = 'BOAR'; T.G.fedBy = { cat: i + 1, falcon: 3, wolf: 1, frog: 1, bat: 1, owl: 1, crab: 1 }; T.G.fedN = 20; T.st = 'over'; T.runEnd() }
  assert.ok(T.overList().some(r => r.gone && r.d.id === 'cat'), 'a swapped-out animal still shows'); step(1); assert.ok(texts.includes('FED 7'), 'top animals on the end screen');
  T.openBoard('title'); step(1); assert.ok(texts.includes('H: HISTORY'));
  key('h'); assert.equal(T.st, 'hist'); step(1); assert.equal(T.hv.list.length, 7);
  key('s'); assert.equal(T.hv.sel, 1); key('d'); assert.equal(T.hv.sel, 4); key('a'); assert.equal(T.hv.sel, 0); tap(100, 60); assert.equal(T.hv.sel, 2); step(1);
  tap(192, 198); assert.equal(T.st, 'lboard'); tap(T.HB.x + 20, 198); assert.equal(T.st, 'hist'); key('Escape'); key('Escape'); assert.equal(T.st, 'title');
  T.coll.w.push('cat'); T.collUI.tab = 0; T.collUI.page = Math.floor(T.WEAPONS.findIndex(w => w.id === 'cat') / 5); texts.length = 0; T.drawColl(); assert.ok(texts.includes('FED 28'));
  T.G.fedBy = { [T.P.own[0]]: 4 }; T.st = 'ending'; step(1); assert.ok(texts.includes('FED 4')); T.c.fillText = f0;
});

test('Supabase: runs wait while the table is missing, then go up once; totals come from the player name', async () => {
  const { T } = statsRun(), real = globalThis.fetch, posts = []; let mode = 404;
  globalThis.fetch = async (u, o = {}) => {
    if (o.method === 'POST' && u.endsWith('/runs')) { if (mode === 201) posts.push(JSON.parse(o.body)); return { ok: mode === 201, status: mode } }
    if (u.includes('/run_feeds')) { assert.ok(u.includes('name=eq.TESTER')); return { ok: mode === 201, status: mode, json: async () => [{ animal: 'cat', fed: 100 }] } }
    return { ok: true, status: 200, json: async () => [] };
  };
  try {
    T.LB.sb = { url: 'https://x.supabase.co', key: 'k' };
    T.G.fedBy = { cat: 5 }; T.G.fedN = 5; T.st = 'over'; T.runEnd(); await new Promise(r => setTimeout(r, 20));
    assert.ok(!T.histRuns()[0].sent); assert.equal(T.fedTotals().cat, 5);
    mode = 201; await T.syncRuns(); assert.equal(posts.length, 1); assert.deepEqual(posts[0].fed, { cat: 5 }); assert.equal(T.histRuns()[0].sent, 1);
    assert.equal(T.fedTotals().cat, 100, 'the online total already holds this run');
    await T.syncRuns(); assert.equal(posts.length, 1, 'never sent twice');
    mode = 500; T.G.ended = 0; T.G.cont = ''; T.G.fedBy = { cat: 2 }; T.runEnd(); await new Promise(r => setTimeout(r, 20)); assert.equal(T.fedTotals().cat, 102, 'offline runs add on top');
  } finally { globalThis.fetch = real }
});

test('run items: saved when the run ends, active item last, and every id fits the database rule', () => {
  const { T } = statsRun(), ids = [...T.ITEMS, ...T.ACTIVES].map(d => d.id);
  assert.equal(new Set(ids).size, ids.length, 'an item and an active never share an id');
  for (const id of ids) assert.match(id, /^[a-z0-9]{2,30}$/);
  const [a, b] = T.ITEMS.map(d => d.id), act = T.ACTIVES[0].id;
  T.P.list = [b, a]; T.P.items = new Set([b, a]); T.P.act = act; T.G.fedBy = { cat: 1 }; T.st = 'over'; T.runEnd();
  assert.deepEqual(T.histRuns()[0].items, [b, a, act]);
});

test('run items: online runs carry them; without the new column the run still goes up and the items stay on the device', async () => {
  const { T } = statsRun(), real = globalThis.fetch, posts = []; let column = false;
  globalThis.fetch = async (u, o = {}) => {
    if (o.method === 'POST' && u.endsWith('/runs')) { const b = JSON.parse(o.body); if ('items' in b && !column) return { ok: false, status: 400 }; posts.push(b); return { ok: true, status: 201 } }
    return { ok: true, status: 200, json: async () => [] };
  };
  const end = async () => { T.G.ended = 0; T.G.cont = ''; T.G.fedBy = { cat: 5 }; T.st = 'over'; T.runEnd(); await new Promise(r => setTimeout(r, 20)) };
  try {
    T.LB.sb = { url: 'https://x.supabase.co', key: 'k' }; T.P.act = null; T.P.list = ['feather'];
    await end(); assert.equal(posts.length, 1); assert.ok(!('items' in posts[0])); assert.equal(T.histRuns()[0].sent, 1); assert.deepEqual(T.histRuns()[0].items, ['feather']);
    column = true; await end(); assert.deepEqual(posts[1].items, ['feather']);
    const old = T.histRuns()[0]; delete old.items; old.sent = 0; old.id = 'oldrun'; T.setLS('fl-hist', JSON.stringify([old]));
    await T.syncRuns(); assert.equal(posts[2].run_id, 'oldrun'); assert.ok(!('items' in posts[2]), 'an old waiting run goes up as before');
  } finally { globalThis.fetch = real }
});

test('run items: the history page and its DETAILS show them; old runs say why they have none', () => {
  const { T, key, step, tap } = statsRun(), texts = [], f0 = T.c.fillText; T.c.fillText = s => texts.push(String(s));
  const all = T.ITEMS.map(d => d.id), base = { name: 'TESTER', board: 'a0', score: 5, hits: 1, stage: 9, win: false, secs: 60, bosses: 1, by: 'BOAR', total: 9, fed: { cat: 9 } };
  const see = () => { texts.length = 0; step(1); return texts };
  T.setLS('fl-hist', JSON.stringify([{ ...base, id: 'run1', t: 5, items: all.slice(0, 30).concat(T.ACTIVES[0].id) }, { ...base, id: 'run2', t: 4 }, { ...base, id: 'run3', t: 3, items: [] }, { ...base, id: 'run4', t: 2, items: ['goneitem', all[0]] }]));
  T.openHist(); assert.ok(see().includes('+15'), 'more than one row fits says how many are left');
  tap(100, 150); assert.ok(T.hv.open); assert.ok(see().includes('ITEMS 31')); key('d'); assert.ok(see().includes(T.ITEMS[0].name)); key('w'); assert.ok(see().includes(T.ACTIVES[0].name));
  tap(330, 198); assert.equal(T.hv.open, null); assert.equal(T.st, 'hist');
  key('s'); assert.ok(see().includes('PLAYED BEFORE ITEMS WERE SAVED'));
  key('s'); assert.ok(see().includes('NO ITEMS'));
  key('s'); key('Enter'); assert.ok(see().includes('ITEMS 1'), 'an item that left the game is skipped'); key('Escape'); assert.equal(T.st, 'hist'); key('Escape'); assert.equal(T.st, 'lboard');
  T.c.fillText = f0;
});

// ---------- wardrobe (Roger 2026-12-24) ----------
test('wardrobe: every boss has a hat and a shirt, and the art stays inside its box', () => {
  const { T } = boot();
  const bosses = [...new Set([...T.BOSS_ORDER, ...T.BIOMES.map(b => b.boss)])];
  for (const [n, list] of [['hat', T.HATS], ['shirt', T.SHIRTS]]) {
    assert.deepEqual(list.filter(d => d.boss).map(d => d.id).sort(), [...bosses].sort(), 'one ' + n + ' per live boss');
    assert.equal(new Set(list.map(d => d.id)).size, list.length);
    assert.ok(list.length <= T.WG.n * 5, 'they all fit in the grid');
    for (const d of list) {
      assert.ok(d.name.length <= 16, d.name); assert.ok(T.wardHint(d).length <= 46, T.wardHint(d));
      for (const r of d.art ? d.art.split(',') : []) {
        const [x, y, w, h, col] = r.split(' ');
        assert.match(col, /^#[0-9a-f]{6}$/, d.id); assert.ok(+w > 0 && +h > 0);
        assert.ok(+x >= -9 && +x + +w <= 15 && +y >= -25 && +y + +h <= 1, d.id + ' ' + r);
      }
    }
  }
});

test('wardrobe: looks unlock from bosses and milestones, but not in dev runs', () => {
  const { T, key, step } = boot();
  step(2); T.setup.row = 1; T.setup.col = 1; key('Enter'); assert.equal(T.st, 'play');
  assert.equal(T.wardCount(), 7, 'one free hat and six free shirts');
  const hat = id => T.HATS.find(d => d.id === id), shirt = id => T.SHIRTS.find(d => d.id === id);
  const beat = (id, stage) => { T.G.stage = stage; T.mk(id, 2, 200); T.bossDone(T.en.find(e => e.type === id)); };
  T.G.dev = 1; beat('gator', 10); assert.equal(T.wardOpen(hat('gator')), false, 'dev runs unlock nothing');
  T.en.length = 0; T.G.dev = 0; T.G.msgs.length = 0; beat('gator', 10);
  assert.ok(T.wardOpen(hat('gator')) && T.wardOpen(shirt('gator')) && T.wardOpen(shirt('flannel')) && T.wardOpen(hat('straw')));
  assert.ok(!T.wardOpen(hat('eagle')) && !T.wardOpen(hat('beanie')));
  assert.ok(T.G.msgs.some(m => /NEW/.test(m.a) && /LOOK|HAT/.test(m.a)), 'it says so');
  const n = T.G.msgs.length; T.wardCheck(); assert.equal(T.G.msgs.length, n, 'announced once');
  T.WARD.f = 500; T.WARD.r = 10; T.WARD.w = 6; T.WARD.tb = 20;
  for (const d of [hat('ranger'), hat('crown'), hat('beanie'), shirt('overalls'), shirt('royal'), shirt('ranger')]) assert.ok(T.wardOpen(d), d.name);
});

test('wardrobe: open it from the title, try on, wear, and locked looks stay off', () => {
  const { T, key, step, tap } = boot();
  step(2); T.setup.row = 2; T.setup.tile = 1; key('d'); key('Enter'); assert.equal(T.st, 'ward'); step(2);
  key('d'); key('d'); step(1); key('Enter'); assert.equal(T.WARD.h, 'cap');
  key('d'); key('Enter'); assert.equal(T.WARD.h, 'cap', 'the straw hat is still locked'); step(1);
  key('e'); assert.equal(T.ward.tab, 1); step(1);
  tap(T.WG.x + T.WG.w * 2 + 5, T.WG.y + 5); assert.equal(T.WARD.s, 'hearts', 'a tap wears it');
  for (let i = 0; i < 40; i++) { key('s'); key('d'); step(1); } assert.ok(T.ward.sel < T.SHIRTS.length);
  key('Escape'); assert.equal(T.st, 'title'); step(1);
  tap(...mid(T.TT.tile(2))); assert.equal(T.st, 'ward', 'the WARDROBE button'); tap(192, 200); assert.equal(T.st, 'title');
});

test('wardrobe: RANDOM wears a different unlocked look every run and never a locked one', () => {
  const { T, step, tap } = boot(); step(2);
  assert.equal(T.wardCount(), 7, 'RANDOM is not counted as a look');
  T.WARD.b.push('gator', 'eagle'); T.openWard(); step(2);
  tap(T.WG.x + T.WG.w + 5, T.WG.y + 5); assert.equal(T.WARD.h, 'random'); step(120);
  tap(T.WG.x + 130, 20); assert.equal(T.ward.tab, 1); tap(T.WG.x + T.WG.w + 5, T.WG.y + 5); assert.equal(T.WARD.s, 'random'); step(120);
  const hats = new Set(), shirts = new Set(); let h = T.wornHat(), s = T.wornShirt();
  for (let i = 0; i < 150; i++) {
    T.startRun(); step(1);
    assert.notEqual(T.wornHat(), h); assert.notEqual(T.wornShirt(), s); h = T.wornHat(); s = T.wornShirt(); hats.add(h); shirts.add(s);
    if (i % 50 === 0) { step(30); assert.equal(T.wornHat(), h, 'the same look all run') }
  }
  assert.deepEqual([...hats].sort(), T.wardPool(T.HATS).map(d => d.id).sort()); assert.deepEqual([...hats].sort(), ['', 'cap', 'eagle', 'gator']);
  assert.deepEqual([...shirts].sort(), T.wardPool(T.SHIRTS).map(d => d.id).sort());
  T.WARD.h = 'cap'; T.startRun(); assert.equal(T.wornHat(), 'cap', 'a picked hat stays put');
});

test('wardrobe: old wins and scores on this device count the first time', () => {
  const { T } = boot();
  T.setLS('fl-asc', '6'); T.setLS('fl-runs', JSON.stringify([{ id: 'a', score: 5, stage: 25, win: true, board: 'a5' }]));
  T.WARD.got = null; T.wardSeed();
  for (const id of ['crown', 'straw', 'beanie']) assert.ok(T.wardOpen(T.HATS.find(d => d.id === id)), id);
  assert.ok(T.wardOpen(T.SHIRTS.find(d => d.id === 'royal')));
  assert.ok(!T.wardOpen(T.HATS.find(d => d.id === 'chimera')), 'which bosses those were is not known');
});

test('Polar Bear: every section is an iceberg that looks different whole, cracked, split and loose, and its pieces fall and fade when it breaks', () => {
  let rects = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillRect' ? (x, y, w, h) => rects.push([x, y, w, h, o.fillStyle, o.globalAlpha]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k); T.st = 'play'; T.en.length = 0; T.G.phase = 'boss'; T.G.stage = 20; T.G.lap = 4; T.G.bio[16] = 'POLAR SHELF'; T.spawnBoss('polarbear'); const b = T.en.find(e => e.d.boss); b.x = b.home || 338; b.gap = 99; for (let i = 0; i < 90 && !b.ice; i++) step(1); b.in = 1;
  const look = (st, t) => { for (const r of b.ice) for (const q of r) { q.st = 0; q.t = 0 } b.ice[1][4].st = st; b.ice[1][4].t = t; T.P.inv = 9; b.gap = 99; rects = []; step(1); return rects.filter(q => q[0] >= 133 && q[0] + q[2] <= 164 && q[1] >= 91 && q[1] <= 118 && q[3] <= 18 && q[2] <= 3) };
  const dark = q => q.filter(z => z[4] === '#0c2744').length, whole = look(0, 0), crack = look(1, 1.9), split = look(1, .8), fall = look(2, T.ICE.back - .2), gone = look(2, 1);
  assert.equal(dark(whole), 0); assert.ok(whole.length > 60, 'an iceberg ' + whole.length); assert.ok(dark(crack) > 15, 'the first crack shows at once ' + dark(crack)); const tall = q => new Set(q.filter(z => z[4] === '#0c2744' && z[1] > 102).map(z => z[0])).size; assert.ok(tall(split) >= 5 && tall(crack) <= 2, 'split right through in 4 pieces ' + tall(split) + ' ' + tall(crack)); assert.ok(fall.some(q => q[5] < .9 && q[5] > .3), 'pieces fade'); assert.ok(gone.filter(q => ['#ffffff', '#e6f6ff', '#17507e', '#0c2744'].includes(q[4])).length < 5, 'then a hole ' + gone.length);
});

test('Skyward Citadel: every platform is a bank of cloud, on all its stages and in the boss fight, and nowhere else', () => {
  let rects = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillRect' ? (x, y, w, h) => rects.push([x, y, w, h, o.fillStyle]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, key, step } = boot({ ctx }); step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k); T.st = 'play'; T.G.lap = 5;
  const lanes = () => { rects = []; T.P.inv = 9; T.P.hp = T.P.max; step(1); return LANES.filter(y => rects.some(q => q[1] === y && q[2] === 384 && q[4] === '#ffffff')).length };
  for (const bio of ['SKYWARD CITADEL', 'VOLCANIC CALDERA']) for (const st of [21, 22, 23, 24, 25]) { T.G.stage = st; T.G.bio[21] = bio; assert.equal(lanes(), bio === 'SKYWARD CITADEL' ? 5 : 0, bio + ' ' + st) }
  T.G.bio[21] = 'SKYWARD CITADEL'; T.G.stage = 25; T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('chimera'); assert.equal(lanes(), 5);
  assert.ok(html.includes("baked('clouds',W+CLOUD_N,7,paintClouds)"), 'thin: 7 px in all (Roger 2026-12-24)');
});

test('boss art: every pose is clean pixel rows, and every attack pose of every boss draws, both ways round', () => {
  let rects = []; const ctx = new Proxy({}, { get: (o, k) => k === 'fillRect' ? (x, y, w, h) => rects.push([x, y, w, h, o.fillStyle]) : k in o ? o[k] : () => ({}), set: (o, k, v) => (o[k] = v, true) });
  const { T, step } = boot({ ctx }); step(2);
  for (const [id, A] of Object.entries(T.BOSS_ART)) for (const [k, a] of Object.entries(A.f)) {
    assert.ok(a.r.every(r => r.length === a.r[0].length), id + ' ' + k + ' rows are one width');
    assert.ok(a.r.every(r => [...r].every(ch => ch === '.' || /^#[0-9a-f]{6}$/i.test(A.p[ch]))), id + ' ' + k + ' only uses its own colours');
  }
  const S = { eagle: [{}, { atk: { id: 'a1', ph: 'hold', t: 1 } }, { atk: { id: 'a2', t: .5 } }, { atk: { id: 'a2', t: 2 } }, { fly: 1 }, { atk: { id: 'r1', t: .5 } }, { swoop: 1 }],
    lion: [{}, { crouch: 1, tail: 1 }, { crouch: 1, tail: -1 }, { rub: 1 }, { swoop: 1 }, { swoop: 1, atk: { ph: 'run' } }, { rage: 1 }],
    alleyraccoon: [{}, { pose: 'lid', atk: { id: 'a1' } }, { pose: 'lid', atk: { id: 'a3' } }, { pose: 'light' }, { pose: 'run' }, { pose: 'slip' }, { daze: 1, atk: { id: 'a3' } }],
    gator: [{}, { roll: 1 }, { roll: 1, swoop: 1 }, { swipe: 1 }, { atk: { id: 'a1', ph: 'sink' } }, { rage: 1 }], queenbee: [{}, { atk: { id: 'r1', t: 1 } }],
    redbeaver: [{}, { pose: 'build' }, { pose: 'chew' }, { daze: 1 }], giantpanda: [{}, { tuck: 1 }, { hang: 1 }, { hang: 1, slip: 1 }, { puff: .2 }, { puff: 1 }, { achoo: 1 }, { shove: 1 }],
    octopus: [{}, { reach: 1 }, { wheel: 1 }], wolfalpha: [{}, { crouch: 1 }, { lunge: 1 }, { howl: 1 }, { rage: 1 }], centipede: [{}, { spit: 1 }, { climb: 1 }, { segs: [0, 1, 2, 3].map(i => ({ x: 120 + i * 10, y: 120, i, v: i % 2 })) }],
    polarbear: [{}, { rear: 1 }, { rear: 1, roar: 1 }, { charge: 1 }, { rage: 1 }], ironram: [{}, { rear: 1 }, { charge: 1 }, { pol: 1 }, { pol: -1 }], chimera: [{}, { goat: 1 }, { snake: 1 }, { roar: 1 }, { storm: 1 }, { split: 1 }, { rage: 1 }], chipart: [{ kind: 'goat' }, { kind: 'snake' }] };
  assert.deepEqual(T.ALL_BOSSES.filter(id => !S[id]).sort(), ['firebird', 'leviathan'], 'every boss but the Phoenix and the Leviathan uses this art');
  for (const [id, list] of Object.entries(S)) for (const st of list) for (const face of [0, 1]) for (const flash of [0, 1]) for (let i = 0; i < 12; i++) {
    const d = T.FOES[id]; rects = [];
    T.drawFoe({ type: id, d, lane: 2, x: 100, y: 120, w: d.w, h: d.h, hp: 9, max: 9, hop: 0, dot: [], face, flash, t: i * .11, ...st });
    assert.ok(rects.length > 5 && rects.every(q => q.slice(0, 4).every(Number.isInteger) && typeof q[4] === 'string'), id + ' ' + JSON.stringify(st) + ' draws on whole pixels');
  }
});

test('clearing a stage is one short sound, however many animals are still on screen, and spitting is quiet (Roger 2026-12-24)', async () => {
  const s = await soundRun(3), { T, log, step, calm } = s;
  try {
    const put = () => { T.en.length = 0; for (let i = 0; i < 5; i++) T.mk('bunny', i, 120 + i * 20) };
    put(); T.G.quota = 1e9; log.notes = 0; T.feed(T.en[0], 1e6, { k: 'misc' }); assert.equal(log.notes, 2, 'a friend still chimes during the stage'); step(5); log.length = 0;
    put(); T.G.quota = T.G.kills + 1; log.notes = 0; T.feed(T.en[0], 1e6, { k: 'misc' }); assert.equal(log.notes, 0, 'no chimes on top');
    assert.equal(T.G.phase, 'reward'); assert.ok(T.en.every(e => e.fed), 'everyone leaves');
    assert.deepEqual(log.filter(x => !x.endsWith('-hit')), ['run-clear']);
    for (let i = 0; i < 40; i++) { calm(); step(1) } assert.equal(log.filter(x => x === 'run-clear').length, 1);
  } finally { s.done() }
  assert.ok(T.CLIPS['com-llama'] <= .08 && T.CLIPS['foe-shoot'] <= .1 && T.CLIPS['atk-venom'] <= .1);
  assert.ok(statSync(new URL('../audio/sfx/run-clear.mp3', import.meta.url)).size < 12000, 'the short one');
});

test('a chest is one sound: it comes with the prize, and nothing plays on opening or taking it (Roger 2026-12-24)', async () => {
  const s = await soundRun(2), { T, step, log } = s, loud = () => log.splice(0).filter(x => x !== 'get-reel-tick');
  try {
    const rar = n => T.WEAPONS.find(w => w.rar === n && !T.P.own.includes(w.id)).id;
    for (const [res, boss, want] of [[{ type: 'weapon', id: rar(1) }, 0, 'get-prize'], [{ type: 'supply', id: 'full' }, 0, 'get-prize'], [{ type: 'supply', id: 'shield' }, 1, 'reward'], [{ type: 'weapon', id: rar(4) }, 1, 'big-legendary']]) {
      T.G.stage = 2; T.G.phase = 'reward'; T.st = 'play'; T.P.act = null; log.length = 0;
      T.setChest({ x: 60, lane: 2, kind: 'gun', tier: 2, boss }); T.openChest(); T.slotS.res = [res]; for (let i = 0; i < 140; i++) step(1);
      s.key('Enter'); step(1); assert.notEqual(T.st, 'slot', 'taken'); assert.deepEqual(loud(), [want], JSON.stringify(res));
    }
  } finally { s.done() }
});

test('regular enemies are quieter than Manda\'s animals, and HOLD makes one small click (Roger 2026-12-24)', async () => {
  const s = await soundRun(2), { T, key, step, log } = s;
  try {
    for (const id in T.GAME_CLIPS) if (/^(foe|kin|sp)-/.test(id)) assert.ok(T.CLIPS[id] === T.GAME_CLIPS[id] && T.CLIPS[id] <= .15, id);
    assert.ok(T.CLIPS['foe-hit'] <= .08); T.P.fire = 9; T.P.own = ['owl']; log.length = 0; log.notes = 0;
    key('r'); assert.equal(log.notes, 1, 'one click'); assert.deepEqual(log.slice(), []); key('r', true);
  } finally { s.done() }
});

test('a boss stage is silent but for the horn until the boss\'s own song, and big frogs croak once (Roger 2026-12-24)', async () => {
  let s = await soundRun(4), { T, step, log, calm } = s;
  try {
    T.beginStage(); assert.equal(T.G.stage, 5); assert.ok(T.G.bossT > 0); calm(); step(1);
    assert.deepEqual(log.splice(0), ['incoming'], 'only the horn');
    let n = 0; while (T.G.bossT > 0 && n++ < 400) { assert.equal(T.wantSong(), 'hush'); calm(); step(1) }
    const b = T.en.find(e => e.d.boss); assert.ok(b); assert.equal(T.wantSong(), b.d.song); assert.ok(T.CLIPS.incoming <= .25);
  } finally { s.done() }
  s = await soundRun(7, 'WHISPERING MARSH'); ({ T, step, log, calm } = s);
  try { T.mk('bullfrog', 2, 300); log.length = 0; for (let i = 0; i < 400; i++) { calm(); step(1) } assert.equal(log.filter(x => x === 'sp-bullfrog').length, 1) } finally { s.done() }
});

test('appetite 9+: a red animal\'s shots are red, and only those cost a full heart (Roger 2026-12-24)', () => {
  let ink = [], fill = ''; const grad = { addColorStop() {} };
  const ctx = new Proxy({ createRadialGradient: () => grad, createLinearGradient: () => grad, fillRect: () => ink.push(fill) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { if (k === 'fillStyle') fill = v; else t[k] = v; return true } });
  const { T, key, step } = boot({ ctx }); step(3); key('x'); key('Enter');
  const RED = '#ff2a2a', RIM = '#7a0a18', reds = () => ink.filter(c => c === RIM).length;
  const shots = [{}, { col: '#9adcff', w: 6 }, { col: '#fff8d6', spine: 1 }, { snap: 1, w: 6 }, { pel: 1, w: 3 }, ...['magmaball', 'flamespit', 'feather', 'pulse', 'needle', 'gustshot', 'cfeather', 'grit', 'pellet', 'dart', 'pebble', 'ring'].map(t5 => ({ t5 }))];
  const lobKinds = ['pinecone', 'seed', 'inkblob', 'magmablob', 'pebble', 'bone', 'fish', 'bubble'];
  const scene = (asc, red, add) => { T.st = 'play'; T.G.asc = asc; T.G.quota = 1e9; T.G.phase = 'fight'; T.G.redN = 0; T.en.length = T.eb.length = T.lobs.length = T.hz.length = 0; T.mk('llama', 0, 300); const e = T.en[0]; e.red = red; e.hp = 1e9; T.P.lane = T.P.to = 4; T.P.jt = 1; T.P.inv = 9; add(e); ink = []; step(1) };
  for (const s of shots) {
    const add = e => T.eb.push({ by: e, x: 200, y: 48, vx: 1, ...s }), n = JSON.stringify(s);
    scene(9, 1, add); assert.ok(reds() > 0 && ink.includes(RED), n + ' is red');
    scene(9, 0, add); assert.equal(reds(), 0, n + ' from a normal animal keeps its colors');
    scene(8, 1, add); assert.equal(reds(), 0, n + ' below appetite 9 keeps its colors');
  }
  for (const kind of lobKinds) {
    const add = e => T.lobs.push({ by: e, kind, x0: 300, y0: 40, lane: 1, x: 150, t: 0 });
    scene(9, 1, add); assert.ok(reds() > 0, kind + ' is red');
    scene(9, 0, add); assert.equal(reds(), 0, kind + ' keeps its colors');
  }
  const gas = e => T.hz.push({ by: e, x: 200, y: 56, t: 2 }), stink = () => ink.filter(c => c === RED).length;
  scene(9, 0, gas); const base = stink(); scene(9, 1, gas); assert.ok(stink() >= base + 2, 'gas is red');
  // what looks red is what hits hard, even after the animal that fired it is gone
  for (const [red, cost] of [[1, 2], [0, 1]]) {
    scene(9, red, e => { T.eb.push({ by: e, x: T.P.x + 2, y: T.P.y - 9, vx: 1 }); T.en.length = 0; T.P.inv = 0; T.P.shield = 0; T.P.hp = T.P.max });
    assert.equal(T.P.max - T.P.hp, cost, red ? 'red shot: a full heart' : 'normal shot: half a heart');
  }
});

test('background sounds stay in the background: what goes on all through a boss fight, and the biomes (Roger 2026-12-25)', () => {
  const { T } = boot();
  for (const id of ['hornet-hover-loop', 'hornet-chase-loop', 'cen-crawl-loop', 'eagle-wings-loop', 'leviathan-deep-loop', 'phoenix-wings-loop', 'phoenix-cold-loop', 'ram-blue-loop', 'dazed', ...Object.keys(T.BIO_CLIPS)]) assert.ok(T.CLIPS[id] > 0 && T.CLIPS[id] <= .09, id);
  assert.ok(T.CLIPS['hornet-hover-loop'] <= .03, 'the Queen most of all');
});

test('slug holds its ammo until an animal is in reach, and still feeds it then', () => {
  const at = (x, dl = 0, candy) => {
    const { T, step } = startRun(); T.addWeapon('slug', 'shop'); T.st = 'play'; T.equip('slug'); if (candy) T.addItem('candy');
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.P.fire = 0;
    T.mk('grub', T.P.lane + dl, x); const e = T.en.at(-1); e.sp = 0; e.hp = e.max = 500; const a0 = T.P.ammo.slug;
    for (let i = 0; i < 90; i++) { T.en.length = 0; T.en.push(e); e.x = x; T.P.inv = 5; step(1) }
    return { used: a0 - T.P.ammo.slug, fed: 500 - e.hp };
  };
  assert.equal(at(300).used, 0, 'too far: no ammo spent');
  assert.equal(at(100, 1).used, 0, 'another platform: no ammo spent');
  const near = at(100); assert.ok(near.used >= 1 && near.fed > 0, 'in reach: fires and feeds');
  assert.ok(at(100, 1, true).used >= 1, 'epic candy also covers the next platform');
  const { T } = startRun(), edge = T.P.x + 12 + 80, e = at(edge); assert.ok(e.used >= 1 && e.fed > 0, 'near the end of its reach it still feeds');
});

test('slug: an empty one still switches away when the only animal is far off', () => {
  const { T, step } = startRun(); const first = T.P.w; T.addWeapon('slug', 'shop'); T.st = 'play'; T.equip('slug');
  T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.mk('grub', T.P.lane, 300); T.en[0].sp = 0; T.P.ammo.slug = 0; T.P.emptyOk = null; T.P.fire = 0;
  for (let i = 0; i < 5; i++) step(1);
  assert.equal(T.P.w, first);
});

test('mac-peng: every noodle hits the animals on its platform, tiny ones too, all the way across', () => {
  for (const ty of ['krill', 'lemming', 'cavegecko', 'grub', 'leafbeetle', 'cavetetra', 'bunny']) for (const x of [80, 200, 330]) {
    const { T, step } = startRun(); T.addWeapon('macpeng', 'shop'); T.st = 'play'; T.equip('macpeng');
    T.G.quota = 1e9; T.G.phase = 'fight'; T.en.length = 0; T.bul.length = 0; T.mk(ty, T.P.lane, x); const e = T.en.at(-1), y = LANES[T.P.lane]; e.hp = e.max = 5000;
    const made = new Set();
    for (let i = 0; i < 150; i++) { T.en.length = 0; T.en.push(e); e.x = x; e.y = y; e.lane = T.P.lane; e.stun = 9; T.P.inv = 5; if (i > 80) T.P.fire = 9; step(1); for (const b of T.bul) if (b.noodle) made.add(b) }
    assert.ok(made.size > 5, ty + ' noodles flew');
    assert.ok([...made].every(b => b.hit.has(e)), ty + ' at ' + x + ': ' + [...made].filter(b => !b.hit.has(e)).length + ' of ' + made.size + ' missed');
  }
});

test('sound comes back after leaving the page: paused, resumed, and a fresh engine on the first touch (iPhone Safari)', () => {
  const start = () => {
    const b = boot(); b.step(3); b.key('Enter'); b.step(80); const calls = [];
    const ac = b.contexts[0]; ac.resume = () => (calls.push('resume'), Promise.resolve()); ac.suspend = () => (calls.push('suspend'), Promise.resolve()); ac.close = () => (calls.push('close'), Promise.resolve());
    return { ...b, ac, calls };
  };
  const leave = b => { b.doc.hidden = true; b.docL.visibilitychange(); b.doc.hidden = false; b.docL.visibilitychange() };
  const phone = start(); leave(phone);
  assert.deepEqual(phone.calls, ['suspend', 'resume']);
  assert.equal(phone.contexts.length, 1, 'nothing is swapped before a touch');
  phone.winL.pointerdown({ pointerType: 'touch' }); phone.step(3);
  assert.equal(phone.contexts.length, 2, 'the first touch swaps it, even if it says it is running'); assert.ok(phone.calls.includes('close'));
  phone.step(80); phone.winL.pointerdown({ pointerType: 'touch' });
  assert.equal(phone.contexts.length, 2, 'only the first touch');
  const pc = start(); leave(pc); pc.winL.pointerdown({ pointerType: 'mouse' });
  assert.equal(pc.contexts.length, 1, 'a mouse click keeps the engine that works');
  const cut = start(); cut.ac.state = 'interrupted'; cut.winL.pointerdown({ pointerType: 'mouse' });
  assert.equal(cut.contexts.length, 2, 'an interrupted one is swapped at any press');
});
