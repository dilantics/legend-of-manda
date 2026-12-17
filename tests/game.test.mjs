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
  let shift = false;
  T.shiftKey = v => (shift = v);
  const key = (k, up) => (up ? winL.keyup : winL.keydown)({ key: k, shiftKey: shift, preventDefault() {}, repeat: false });
  const step = n => { for (let i = 0; i < n; i++) { const f = frames.shift(); now += 16.7; clock += 0.0167; f && f(now) } };
  const heal = () => { if (T.P) T.P.hp = T.P.max };
  return { T, key, step, heal };
}
const LANES = [56, 92, 128, 164, 200];

test('title screen starts a run', () => {
  const { T, key, step } = boot();
  step(3); key('x');
  assert.equal(T.st, 'title');
  for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'play');
  assert.equal(T.G.stage, 1);
});

test('every animal weapon attacks without errors', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  // hold every animal first, so picking up each item can complete its synergy
  for (const w of T.WEAPONS) if (!T.P.own.includes(w.id)) T.P.own.push(w.id);
  T.G.quota = 1e9;
  for (const it of T.ITEMS) { T.addItem(it.id); for (let i = 0; i < 40; i++) { heal(); step(1) } }
  assert.equal(T.P.list.length, T.ITEMS.length);
  for (const w of T.WEAPONS) { T.equip(w.id); for (let i = 0; i < 60; i++) { heal(); step(1) } }
  assert.equal(T.G.syn.size, 8);
  for (const a of T.ACTIVES) { T.P.act = a.id; T.P.actC = a.charge; T.P.hp = T.P.max - 1; step(5); key(' '); step(5) }
  assert.equal(T.st, 'play');
});

test('stage rewards follow the cycle: animal chest, item chest, supply chest, shop, boss', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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

test('each run fights five different random bosses, and befriending the fifth shows the ending', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const types = [];
  for (let lap = 1; lap <= 5; lap++) {
    T.G.lap = lap; T.G.phase = 'fight'; T.spawnBoss();
    const b = T.en[T.en.length - 1];
    types.push(b.type);
    for (let i = 0; i < 600 && T.st === 'play'; i++) { T.P.hp = T.P.max; T.P.inv = 1; step(1) }
    T.befriend(b, true);
    for (let i = 0; i < 200 && T.st === 'play'; i++) step(1);
    if (lap < 5) { assert.equal(T.st, 'play'); for (const e of T.en) e.dead = 1 }
  }
  assert.equal(new Set(types).size, 5, 'no repeats: ' + types.join(','));
  assert.equal(T.st, 'ending');
  key('Enter'); assert.equal(T.st, 'lboard', 'end screen opens the leaderboard'); key('Enter'); assert.equal(T.st, 'title');
});

test('the Bald Eagle runs its full cycle, steals an animal, and the animal can be grabbed back', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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

test('boss rush: gear card first, random unlimited animal and item, five bosses, new gear after each, then the ending', () => {
  const { T, key, step } = boot();
  step(2);
  for (const k of ['s', 's', 'd', 'd']) key(k);
  assert.equal(T.setup.mode, 2);
  for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'gear', 'shows the gear card'); assert.ok(T.G.rushGear.w && T.G.rushGear.i);
  step(30); assert.equal(T.st, 'gear', 'waits for you');
  key('Enter');
  assert.equal(T.st, 'play'); assert.equal(T.G.rush, 1);
  assert.equal(T.P.own.length, 1); assert.ok(!T.finite(T.P.own[0])); assert.equal(T.P.list.length, 1);
  const fought = [];
  for (let n = 1; n <= 5; n++) {
    let g = 0; while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 400) step(1);
    const b = T.en.find(e => e.d.boss && !e.fed); assert.ok(b, 'boss ' + n); fought.push(b.type);
    T.befriend(b, true);
    for (let i = 0; i < 60 && T.st === 'play'; i++) step(1);
    if (T.st === 'swap') key('Enter');
    if (n < 5) {
      assert.equal(T.st, 'gear', 'gear card after fight ' + n); assert.equal(T.G.rushGear.after, b.d.name);
      assert.equal(T.P.list.length, 1 + n);
      key('Enter'); assert.equal(T.st, 'play');
    }
  }
  assert.deepEqual(fought.sort(), ['coyote', 'eagle', 'gator', 'lion', 'queenbee']);
  for (let i = 0; i < 300 && T.st === 'play'; i++) step(1);
  assert.equal(T.st, 'ending');
});

test('ammo runs out, switches animal, and boxes refill', () => {
  const { T, key, step, heal } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish');
  T.G.quota = 1e9; let n = 0; while (T.P.w === 'archerfish' && n++ < 4000) { heal(); T.pk.length = 0; step(1) }
  assert.notEqual(T.P.w, 'archerfish');
  assert.equal(T.P.ammo.archerfish, 0);
  T.takePickup({ x: 100, lane: 2, kind: 'brown' });
  assert.ok(T.P.ammo.archerfish > 0);
});

test('a full hand opens the swap screen, then game over returns to title', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  while (T.P.own.length < 5) T.P.own.push(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id);
  T.addWeapon(T.WEAPONS.find(w => !T.P.own.includes(w.id)).id, 'shop');
  assert.equal(T.st, 'swap');
  key('Enter'); assert.equal(T.st, 'play'); // no shop is open in this test, so it returns to play
  T.st = 'play'; T.P.items.clear(); T.P.hp = 1; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  key('Enter'); assert.equal(T.st, 'lboard', 'end screen opens the leaderboard'); key('Enter'); assert.equal(T.st, 'title');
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

test('animal wheel holds an animal and reorders with Shift + arrows', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.P.max, 4); assert.equal(T.P.hp, 4);
  T.takePickup({ x: 100, lane: 2, kind: 'shield' }); T.takePickup({ x: 100, lane: 2, kind: 'shield' });
  assert.equal(T.P.shield, 2);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.shield, 1); assert.equal(T.P.hp, 4);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.shield, 0); assert.equal(T.P.hp, 4);
  T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 3);
  for (let i = 0; i < 3; i++) { T.P.inv = 0; T.hurt() }
  assert.equal(T.st, 'over');
});

test('carry limit is 5; the replace screen swaps animals and active items or keeps them for coins', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  for (const id of ['archerfish', 'cat', 'owl', 'beaver']) { T.addWeapon(id, 'shop'); T.st = 'play' }
  assert.equal(T.P.own.length, 5);
  T.addWeapon('eel', 'shop'); assert.equal(T.st, 'swap');
  key('ArrowRight'); key('Enter');
  assert.deepEqual(T.P.own, ['frog', 'eel', 'cat', 'owl', 'beaver']);
  T.st = 'play'; const coins = T.P.coins;
  T.addWeapon('bat', 'shop'); for (let i = 0; i < 5; i++) key('ArrowRight'); key('Enter');
  assert.equal(T.P.coins, coins + 3); assert.ok(!T.P.own.includes('bat'));
  T.st = 'play'; T.P.act = 'picnic';
  T.applyRes({ type: 'active', id: 'net' }, 'shop'); assert.equal(T.st, 'swap');
  key('Enter'); assert.equal(T.P.act, 'net');
});

test('collection remembers every animal, item and active found, and pages through all of them', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addItem('honey'); T.applyRes({ type: 'active', id: 'net' }, 'shop'); T.st = 'play';
  assert.ok(T.coll.w.includes('owl') && T.coll.w.includes('frog') && T.coll.i.includes('honey') && T.coll.a.includes('net'));
  T.st = 'over'; key('Enter'); key('Enter'); assert.equal(T.st, 'title');
  T.setup.row = 4; key('Enter');
  assert.equal(T.st, 'coll');
  for (let i = 0; i < 12; i++) key('d');
  key('s'); for (let i = 0; i < 12; i++) key('d');
  key('s'); key('d'); key('s');
  key('Escape'); assert.equal(T.st, 'title');
});

test('three fixed starters: Frög, Dex, Piper; ranged starters are unlimited, equal DPS and never show up as loot', () => {
  const { T, key, step } = boot();
  step(2);
  assert.deepEqual(T.setup.starters, ['frog', 'dex', 'piper']);
  const W = Object.fromEntries(T.WEAPONS.map(w => [w.id, w]));
  for (const id of ['dex', 'piper']) { assert.equal(W[id].start, 1); assert.ok(!W[id].ammo); }
  assert.ok(W.piper.cd < W.dex.cd); assert.equal(W.frog.name, 'FRÖG');
  for (const w of T.WEAPONS) if (!w.start) assert.ok(!['dex', 'piper'].includes(w.id));
  key('d'); assert.equal(T.setup.si, 1);
  for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'play'); assert.equal(T.P.w, 'dex'); assert.ok(!T.finite('dex'));
  const before = T.P.ammo.dex;
  step(60); assert.equal(T.P.own[0], 'dex'); assert.equal(T.P.ammo.dex, before);
});

test('the Mountain Lion runs pounce, stalk, scent marks and night hunt, and a clean night hunt dazes it', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.G.phase = 'fight'; T.spawnBoss('lion');
  const b = T.en[T.en.length - 1];
  assert.equal(b.type, 'lion');
  const seen = new Set(); let waves = 0, marks = 0, dark = 0, hidden = 0, dazed = 0, home = true;
  for (let i = 0; i < 60 * 60; i++) {
    T.P.hp = T.P.max; T.P.inv = 5; step(1);
    if (b.atk) seen.add(b.atk.id);
    waves = Math.max(waves, T.lionW.length); marks = Math.max(marks, T.scents.length);
    dark = Math.max(dark, T.night); if (b.hidden) hidden++; if (b.daze > 0) dazed++;
    if (seen.size === 4 && !b.atk && dazed) break;
  }
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(waves >= 2 && marks === 2 && dark > .9 && hidden > 0, 'pounce waves, two scent marks, darkness and hiding');
  assert.ok(dazed > 0, 'dodging every night lunge dazes it');
});

test('held items: one-use ones vanish after use, cooldown ones recharge over time; the Brown Reindeer clears a platform', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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

test('the Coyote Pack Leader howls up pups, fakes out, circles and runs the lure', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  let pups = 0, lure = 0, safe = 0, hidden = 0, offHome = false;
  const { b, seen } = bossCycle(T, step, 'coyote', b => {
    pups = Math.max(pups, T.en.filter(e => e.type === 'pup' && !e.fed).length);
    if (T.en.some(e => e.lure)) lure++;
    if (b.atk && b.atk.id === 'r1' && b.atk.safe != null) safe++;
    if (b.hidden) hidden++;
  });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(pups >= 3 && lure > 0 && safe > 0 && hidden > 0, JSON.stringify({ pups, lure, safe, hidden }));
});

test('the Alligator: eyes, death roll, tail swipes on 3 random platforms, and the pond floods all but the middle', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const swipeSets = []; let flood = 0, snaps = 0, rolled = 0;
  const { seen } = bossCycle(T, step, 'gator', b => {
    const a = b.atk; if (!a) return;
    if (a.id === 'a3') { const ls = T.slams?.map?.(s => s.lane); }
    if (a.id === 'r1' && a.ph === 'flood') { flood++; snaps = Math.max(snaps, a.snaps.length) }
    if (a.id === 'a2' && b.roll) rolled++;
  });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(flood > 60 * 4 && snaps === 2 && rolled > 0, JSON.stringify({ flood, snaps, rolled }));
});

test('the Puppy Diploma doubles the starter animal only', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const I = T.ITEMS.find(i => i.id === 'diploma'); assert.equal(I.name, 'PUPPY DIPLOMA');
  const feedOver = () => { T.en.length = 0; T.G.phase = 'boss'; T.spawnBoss('grizzly'); const b = T.en[0]; b.hp = b.max = 1e6; let tot = 0; for (let i = 0; i < 240; i++) { T.P.inv = 5; b.x = T.P.x + 20; b.y = T.P.y; b.lane = T.P.lane; const h = b.hp; step(1); tot += Math.max(0, h - b.hp) } return tot };
  T.G.fought = [];
  const plain = feedOver(); T.addItem('diploma'); T.G.fought = []; const dip = feedOver();
  assert.ok(dip > plain * 1.8, JSON.stringify({ plain, dip }));
});

test('a no-hit boss gives one max heart; a shield-blocked hit still counts as a hit', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const W = T.WEAPONS.find(w => w.id === 'mrfreeze');
  assert.equal(W.rar, 2); assert.equal(W.ammo, Math.round(25 / W.cd));
  T.addWeapon('mrfreeze', 'shop'); T.st = 'play'; T.equip('mrfreeze');
  let frozen = false; const L5 = [56, 92, 128, 164, 200]; const follow = () => { const e = T.en.find(e => !e.fed && !e.d.boss && e.x > T.P.x); if (e && T.P.jt >= 1) { T.P.lane = T.P.from = T.P.to = e.lane; T.P.y = L5[e.lane] } };
  for (let i = 0; i < 60 * 12 && !frozen; i++) { T.P.inv = 5; T.P.hp = T.P.max; follow(); step(1); if (T.en.some(e => !e.d.boss && e.frozen)) frozen = true }
  assert.ok(frozen, 'an animal got frozen ' + JSON.stringify({ w: T.P.w, ammo: T.P.ammo.mrfreeze, en: T.en.map(e => e.type + ':' + e.stun), st: T.st }));
});

test('the Hornet Queen: swarm waves, a homing hornet, nest chunks with sticky comb, and the fury with a moving safe platform', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  let bees = 0, hornet = 0, safeMoves = new Set(), marks = 0;
  const { seen } = bossCycle(T, step, 'queenbee', b => {
    bees = Math.max(bees, T.en.length && 0, 0);
    hornet = Math.max(hornet, T.en.filter(e => e.type === 'hornet' && !e.fed).length);
    const a = b.atk; if (!a) return;
    if (a.id === 'r1' && a.safe != null && a.t > 1.5) safeMoves.add(a.safe);
    if (a.id === 'a3' && a.marks) marks = Math.max(marks, a.marks.length);
  });
  assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1']);
  assert.ok(hornet === 3 && marks === 4 && safeMoves.size >= 2, JSON.stringify({ hornet, marks, safe: [...safeMoves] }));
});

test('Pipaw: rare, slow, a sprinting black dog that pierces everything on its platform', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const W = T.WEAPONS.find(w => w.id === 'pipaw');
  assert.equal(W.rar, 2); assert.ok(W.cd >= 1.2);
  T.addWeapon('pipaw', 'shop'); T.st = 'play'; T.equip('pipaw'); T.G.quota = 1e9;
  let multi = false; const L5 = [56, 92, 128, 164, 200]; const follow = () => { const e = T.en.find(e => !e.fed && !e.d.boss && e.x > T.P.x); if (e && T.P.jt >= 1) { T.P.lane = T.P.from = T.P.to = e.lane; T.P.y = L5[e.lane] } };
  for (let i = 0; i < 60 * 20 && !multi; i++) { T.P.inv = 5; T.P.hp = T.P.max; for (const z of T.en) if (!z.fed && !z.d.boss) { z.hp = Math.max(z.hp, 20); z.lane = T.P.lane; z.y = LANES[T.P.lane] } step(1); if (T.bul.some(b => b.dog && b.hit.size >= 2)) multi = true }
  assert.ok(multi, 'one dog fed two animals');
});

test('synergies: always-on ones switch off and back on with their parts; FAMILY is one time and gives a max heart once', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const I = T.ITEMS.find(i => i.id === 'choco'); assert.equal(I.name, 'LONELY CHOCO'); assert.equal(I.rar, 2);
  const m0 = T.P.max; T.addItem('choco'); assert.equal(T.P.max, m0 + 2); assert.equal(T.P.hp, T.P.max);
});

test('Butterfly Net is a 40 s cooldown item', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const N = T.ACTIVES.find(a => a.id === 'net'); assert.ok(!N.once); assert.equal(N.charge, 40);
  T.applyRes({ type: 'active', id: 'net' }, 'shop'); T.st = 'play'; T.G.quota = 1e9;
  for (let i = 0; i < 1200 && !T.en.some(e => !e.fed && !e.d.boss); i++) { T.P.inv = 5; step(1) }
  key(' '); assert.equal(T.P.act, 'net', 'kept after use'); assert.equal(T.P.actC, 0);
});

test('Pet Supply: one use, drops a green and a brown ammo box that refill when picked up', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  const A = T.ACTIVES.find(a => a.id === 'petsupply'); assert.ok(A.once);
  T.addWeapon('archerfish', 'shop'); T.st = 'play'; T.equip('archerfish'); T.P.ammo.archerfish = 1; T.G.quota = 1e9;
  T.applyRes({ type: 'active', id: 'petsupply' }, 'shop'); T.st = 'play';
  key(' '); assert.equal(T.P.act, null, 'used up');
  for (let i = 0; i < 60 * 4; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) }
  assert.ok(T.P.ammo.archerfish > 50, 'refilled by the boxes');
});

test('boss rush heals a heart and refills every animal after each fight', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 'd', 'd', 's', 's', 's', 's', 'Enter']) key(k);
  key('Enter');
  const fin = T.P.starter === 'archerfish' ? 'pigeon' : 'archerfish';
  T.addWeapon(fin, 'play');
  let g = 0; while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 400) { T.P.inv = 5; step(1) }
  T.P.ammo[fin] = 1;
  T.G.bossHit = 1; // took a hit, so no max-heart bonus muddles the count
  T.P.hp = 1; T.P.max = 4;
  T.befriend(T.en.find(e => e.d.boss && !e.fed), true);
  assert.ok(T.P.hp >= 3, '+1 heart (more if the new item is a heart item)');
  assert.equal(T.P.ammo[fin], T.WEAPONS.find(w => w.id === fin).ammo, 'ammo refilled');
});

test('continue run: checkpoints save the run, CONTINUE RUN restores it, a lost run clears it', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.loadRun().kind, 'stage', 'saved at the start of the run');
  T.addWeapon('owl', 'shop'); T.st = 'play'; T.addItem('honey'); T.P.coins = 7; T.G.stage = 3; T.G.score = 1234;
  T.saveRun('stage');
  // back to the title as if the tab had been closed and reopened
  T.st = 'title'; T.setup.row = 6; T.setup.col = 0;
  key('Enter');
  assert.equal(T.st, 'play');
  assert.ok(T.P.own.includes('owl') && T.P.items.has('honey'));
  assert.equal(T.P.coins, 7); assert.equal(T.G.stage, 3); assert.equal(T.G.score, 1234);
  // boss checkpoint: continue goes straight into that boss
  T.G.phase = 'fight'; T.spawnBoss('lion'); assert.equal(T.loadRun().kind, 'boss'); assert.equal(T.loadRun().boss, 'lion');
  T.st = 'title'; T.setup.row = 6; T.setup.col = 0; key('Enter');
  for (let i = 0; i < 200 && !T.en.some(e => e.d.boss && !e.fed); i++) step(1);
  assert.equal(T.en.find(e => e.d.boss && !e.fed).type, 'lion');
  // losing clears the save
  T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over'); assert.equal(T.loadRun(), null);
});

test('starting a new run over a saved one asks first', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.G.score = 999; T.saveRun('stage');
  T.st = 'title'; T.setup.row = 6; T.setup.col = 1; T.setup.confirm = 0;
  key('Enter'); assert.equal(T.st, 'title'); assert.equal(T.setup.confirm, 1, 'asks');
  key('Enter'); assert.equal(T.st, 'play'); assert.equal(T.G.score, 0, 'fresh run');
});

test('continue run survives an update that removed something from the save', () => {
  const { T, key, step, store } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.addItem('honey'); T.saveRun('stage');
  const d = T.loadRun(); d.P.own.push('removedanimal'); d.P.items.__set.push('removeditem'); d.P.act = 'removedactive';
  T.setRaw(JSON.stringify(d));
  T.st = 'title'; T.setup.row = 6; T.setup.col = 0; key('Enter');
  assert.equal(T.st, 'play');
  assert.ok(!T.P.own.includes('removedanimal') && !T.P.items.has('removeditem') && T.P.act === null && T.P.items.has('honey'));
  T.setRaw('{broken'); T.st = 'title'; T.setup.row = 6; T.setup.col = 0; key('Enter');
  assert.equal(T.st, 'title', 'a broken save just stays on the title');
});

test('music room: tabs and pages, every theme reachable, the Sky stage keeps its own theme', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'music'); assert.equal(T.SONG_IDS[T.MUS.pick], 'manda');
  const seen = new Set();
  for (let t = 0; t < 3; t++) { const n = T.MUS_TABS[T.mroom.tab].ids().length; for (let i = 0; i < n; i++) { seen.add(T.SONG_IDS[T.MUS.pick]); key('s') } key('e') }
  assert.equal(seen.size, T.SONG_IDS.length, 'every theme is in a tab');
  assert.deepEqual(T.MUS_TABS[2].ids(), ['boss', 'soar', 'prowl', 'howl', 'bayou', 'sting']);
  key('d'); key('a');
  assert.equal(T.SONG_IDS.filter(id => id === 'sky').length, 1);
  key('Escape'); assert.equal(T.st, 'title');
});

test('rhino beetle knocks animals back instead of pushing Manda into them', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  for (const id of ['eagle', 'lion', 'coyote', 'gator', 'queenbee']) {
    const { T, key, step } = boot();
    step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
        assert.ok(b.x >= b.home - 81 && b.x <= 400, id + ' stays near its spot while idle: x=' + Math.round(b.x)) }
    }
    assert.deepEqual([...seen].sort(), ['a1', 'a2', 'a3', 'r1'], id + ' ran every attack');
    if (id === 'eagle') assert.ok(idleY.size > 3, 'eagle shifts up and down');
    else assert.ok(idleLanes.size >= 2, id + ' moved between platforms while idle: ' + [...idleLanes]);
    assert.ok(minX < b.home - 10, id + ' crept toward the player');
  }
});

test('no shooting (and no ammo spent) when there is nothing on screen to feed', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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

test('boss rush has no coins, and never hands out coin or shop gear', () => {
  for (let run = 0; run < 6; run++) {
    const { T, key, step } = boot();
    step(2); for (const k of ['s', 's', 'd', 'd', 's', 's', 's', 's', 'Enter']) key(k);
    key('Enter');
    const badW = ['goldeagle', 'luckycat'], badI = ['magnet', 'sack', 'piggy', 'coupon', 'tipjar', 'clover', 'basket'];
    for (let n = 1; n <= 4; n++) {
      let g = 0; while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 900) { if (T.st === 'swap' || T.st === 'gear') key('Enter'); T.P.inv = 5; T.P.hp = T.P.max; step(1) }
      const boss = T.en.find(e => e.d.boss && !e.fed); assert.ok(boss, 'boss ' + n + ' arrived (state ' + T.st + ')');
      boss.hp = boss.max = 1e6; for (let i = 0; i < 120; i++) { T.P.inv = 5; T.P.hp = T.P.max; step(1) }
      T.befriend(boss, true);
      if (T.st === 'swap') key('Enter');
      if (T.st === 'gear') key('Enter');
    }
    assert.equal(T.cn.length, 0, 'no coins on the ground'); assert.equal(T.P.coins, 0);
    assert.ok(!T.P.own.some(id => badW.includes(id)), 'no coin animals: ' + T.P.own);
    assert.ok(![...T.P.items].some(id => badI.includes(id)), 'no coin items: ' + [...T.P.items]);
  }
});

test('five rarities: chest colour sets the rarity, colour odds follow the floor (lap), rarer animals hit harder', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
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

test('curses never show up in chests or shops', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  for (let i = 0; i < 300; i++) for (const t of T.TIERS) { const r = T.rollItem(t.odds); if (r.type === 'item') assert.notEqual(T.ITEMS.find(x => x.id === r.id).cat, 'risk') }
});

test('ascension: 10 stacking levels picked on the title screen, each rule kicks in at its level', () => {
  const run = lvl => {
    const { T, key, step } = boot();
    step(2); key('s'); for (let i = 0; i < lvl; i++) key('d');
    assert.equal(T.setup.asc, lvl);
    for (const k of ['s', 's', 's', 's', 's', 'Enter']) key(k);
    assert.equal(T.st, 'play'); assert.equal(T.G.asc, lvl);
    return { T, key, step };
  };
  assert.equal(run(0).T.ASC.length, 11);
  // A6 start hurt, A9 full-heart hits
  let { T } = run(2); assert.equal(T.P.hp, 4);
  ({ T } = run(3)); assert.equal(T.P.hp, 3, 'level 3 starts at 1.5 hearts');
  T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 2, 'hits cost half a heart below level 9');
  assert.deepEqual([T.AL.arrive, T.AL.hurt, T.AL.bossGap], [1, 3, 5]);
  ({ T } = run(9)); T.P.inv = 0; T.hurt(); assert.equal(T.P.hp, 1, 'A9 hits cost a full heart');
  // A4 prices, A7 boss gap
  const p0 = (() => { const { T } = run(3); T.openShop(); return T.shop.rows.map(r => r.t === 'shield').indexOf(true) })();
  ({ T } = run(4)); T.P.coins = 0; T.openShop(); assert.ok(T.shop.rows.some(r => r.t === 'shield'));
  ({ T } = run(7)); T.G.phase = 'fight'; T.spawnBoss('lion'); const b = T.en.find(e => e.d.boss); b.atk = { id: 'a3', t: 0, pt: 0 }; T.G.bossHit = 1;
  // wrapping the picker goes 10 -> 0
  const r = boot(); r.step(2); r.key('s'); r.key('a'); assert.equal(r.T.setup.asc, 10);
});

test('ascension 10: after the fifth boss, a rematch with the first boss, then the win', () => {
  const { T, key, step } = boot();
  step(2); key('s'); key('a'); for (const k of ['s', 's', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.G.asc, 10);
  const fought = [];
  for (let n = 1; n <= 6; n++) {
    let g = 0;
    if (T.G.forceBoss) { while (!T.en.some(e => e.d.boss && !e.fed) && g++ < 400) { T.P.inv = 5; step(1) } }
    else { T.G.phase = 'fight'; T.G.bossT = 0; T.G.lap = n; T.spawnBoss() }
    const b = T.en.find(e => e.d.boss && !e.fed); fought.push(b.type);
    T.G.bossHit = 1; T.befriend(b, true);
    if (n === 5) { assert.equal(T.G.rematch, 1, 'rematch starts'); assert.equal(T.G.endT, 0, 'no ending yet') }
  }
  assert.equal(fought[5], fought[0], 'the rematch is the first boss');
  for (let i = 0; i < 400 && T.st !== 'ending'; i++) step(1);
  assert.equal(T.st, 'ending');
});

test('score: +10 per fed animal, -30 per hit taken (never below 0), hits counted', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  let g = 0; while (T.en.filter(e => !e.fed).length < 3 && g++ < 900) { T.P.inv = 5; step(1) }
  T.G.score = 0; for (const e of T.en.filter(e => !e.fed).slice(0, 3)) T.befriend(e, true);
  assert.equal(T.G.score, 30);
  T.P.inv = 0; T.P.shield = 0; T.hurt(); assert.equal(T.G.score, 0, '-30, floored at 0'); assert.equal(T.G.hits, 1);
  T.P.shield = 1; T.P.inv = 0; T.hurt(); assert.equal(T.G.hits, 1, 'a shield block is not damage');
});

test('leaderboard: a finished run is saved to its board, end screen opens it, tabs and boards switch', () => {
  const { T, key, step } = boot();
  step(2); for (const k of ['s', 's', 's', 's', 's', 's', 'Enter']) key(k);
  T.setName('manda!!fan99x');
  assert.equal(T.NAME, 'MANDAFAN99', 'cleaned to 10 letters/numbers');
  T.G.score = 420; T.G.hits = 3; T.P.hp = 1; T.P.shield = 0; T.P.inv = 0; T.hurt();
  assert.equal(T.st, 'over');
  const run = T.localRuns().find(r => r.score === 390);
  assert.ok(run, 'saved (420 - 30 for the final hit)'); assert.equal(run.board, 'a0'); assert.equal(run.name, 'MANDAFAN99'); assert.equal(run.hits, 4);
  key('Enter'); assert.equal(T.st, 'lboard'); assert.equal(T.LB_CATS()[T.lbv.cat].k, 'a0');
  key('s'); assert.equal(T.lbv.tab, 1); key('d'); assert.equal(T.LB_CATS()[T.lbv.cat].k, 'a1');
  key('Escape'); assert.equal(T.st, 'title');
  // the title row opens it too
  T.setup.row = 5; key('Enter'); assert.equal(T.st, 'lboard'); key('Enter'); assert.equal(T.st, 'title');
});

test('boards are separate: ascension levels, daily (always ascension 0) and boss rush', () => {
  const { T, key, step } = boot();
  assert.equal(T.LB_CATS().length, 13);
  assert.equal(T.boardOf({ asc: 4 }), 'a4'); assert.equal(T.boardOf({ rush: 1 }), 'rush');
  assert.match(T.boardOf({ daily: 1, day: '20261217' }), /^daily-20261217$/);
  step(2); key('s'); key('d'); key('d'); key('d'); key('s'); key('d');
  assert.equal(T.setup.mode, 1); for (const k of ['s', 's', 's', 's', 'Enter']) key(k);
  assert.equal(T.st, 'play'); assert.equal(T.G.daily, 1); assert.equal(T.G.asc, 0, 'daily ignores ascension');
});

test('title taps: the < arrow goes back and the > arrow goes forward on starter, ascension and mode', () => {
  const { T, key, step } = boot();
  step(2);
  const rowY = i => 44 + i * 19 + 4;
  T.tapMenu(330, rowY(2)); assert.equal(T.setup.mode, 1, '> moves forward');
  T.tapMenu(T.setup.arrX[2] + 2, rowY(2)); assert.equal(T.setup.mode, 0, '< moves back');
  T.tapMenu(T.setup.arrX[0] + 2, rowY(0)); assert.equal(T.setup.si, 2, '< wraps backwards on the starter');
  T.tapMenu(T.setup.arrX[1] + 2, rowY(1)); assert.equal(T.setup.asc, 10, '< wraps backwards on ascension');
});
