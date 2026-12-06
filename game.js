(() => {
'use strict';

/* ───────────────────────── Edit me ───────────────────────── */
const CONFIG = {
  title: 'Tiers of Joy',
  couple: 'Jenny & Caleb',
  // Face photos: a PNG with a transparent background (head cut out) is drawn as-is.
  // If a file is missing, a cartoon placeholder face is drawn instead.
  players: {
    jenny: { name: 'Jenny', role: 'bride', face: 'assets/jenny.png' },
    caleb: { name: 'Caleb', role: 'groom', face: 'assets/caleb.png' },
  },
  // Family & wedding party — they take turns carrying a tier, and watch from the crowd.
  // outfit: 'suit' or 'dress'. Fill in name and the game-over screen names and shames
  // whoever was carrying the tier that missed (e.g. name: 'Uncle Bob').
  guests: [
    { face: 'assets/guests/guest01.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest02.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest03.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest04.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest05.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest06.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest07.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest08.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest09.png', outfit: 'suit', name: '' },
    { face: 'assets/guests/guest10.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest11.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest12.png', outfit: 'dress', name: '' },
    { face: 'assets/guests/guest13.png', outfit: 'dress', name: '' },
  ],
  // Shared leaderboard: the Firebase Realtime Database URL and the path this
  // game's scores live under. Leave url '' to turn it off.
  leaderboard: { url: 'https://leap-of-love-2f1f30-default-rtdb.asia-southeast1.firebasedatabase.app', path: 'tiers' },
  // [tiers stacked, banner text] — shown once as the cake reaches each height.
  milestones: [
    [5, 'Sweet start!'],
    [10, 'Layer by layer!'],
    [15, 'Sugar rush!'],
    [20, 'Piece of cake!'],
    [30, 'Tiers of joy!'],
    [40, 'Sky-high!'],
    [50, 'Let them eat cake!'],
    [75, 'Happily ever after'],
  ],
  // Game-over headline. {name} is whoever was carrying the tier that missed;
  // the second line is used for guests with no name filled in above.
  dropped: '{name} dropped the cake!',
  droppedNoName: 'Oops — the cake got dropped!',
};
/* ─────────────────────────────────────────────────────────── */

const W = 392;                       // world width in game units; height follows the screen
const TH = 34, BASE_W = 210;         // tier height, and the width of the bottom tier
const TABLE_H = 70, STAND_H = 10, BASE_Y = -(TABLE_H + STAND_H);   // the lawn is y = 0; up is negative
const GROUND = 112;                  // how far above the bottom of the screen the lawn starts
const GAP = 84;                      // air between the top of the cake and the tier being carried
const EDGE = 36;                     // carriers turn round this far from each side
const HOLD = 8;                      // how far the carrier's feet sit below the top of the tier they hold
const PERFECT = 6, GROW = 12, MIN_KEEP = 3, GRAV = 2600, STEP = 1 / 120;
const ROUND = 'ui-rounded, "SF Pro Rounded", "Nunito", "Quicksand", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SCRIPT = '"Snell Roundhand", "Savoye LET", "Dancing Script", "Brush Script MT", cursive';
// Testing: ?demo plays itself. &err=30 (how sloppy), &perfect=0.2 (share of perfect drops),
// &miss=8 (drop the cake after 8 tiers), &warp=40 (start the sky 40 tiers up), &nobot (play by hand).
const QS = new URLSearchParams(location.search), DEMO = QS.has('demo');
const num = (k, d) => (DEMO && QS.has(k) && isFinite(+QS.get(k)) ? +QS.get(k) : d);
const WARP = num('warp', 0), BOT_ERR = num('err', 16), BOT_PERFECT = num('perfect', 0.45), BOT_MISS = num('miss', 0);

const $ = (id) => document.getElementById(id);
const stage = $('stage'), canvas = $('c'), ctx = canvas.getContext('2d');
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const mod = (v, m) => ((v % m) + m) % m;
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const mix = (a, b, t) => a.map((c, n) => Math.round(c + (b[n] - c) * t));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

let H = 700, scale = 1, dpr = 1;
let state = 'menu';            // menu | playing | dying | over
let who = store.get('tiers-who', store.get('aisle-who', store.get('leap-who', 'jenny')));
if (!CONFIG.players[who]) who = Object.keys(CONFIG.players)[0];
let best = +store.get('tiers-best', 0) || 0;
let muted = store.get('tiers-muted', store.get('aisle-muted', store.get('leap-muted', '0'))) === '1';
let stack = [], carrier = null, falling = null, topper = null;
let debris = [], leaving = [], crowd = [], particles = [], popups = [], guestBag = [];
let camY = 0, time = 0, alt = 0, shake = 0;
let tiers = 0, perfects = 0, streak = 0, score = 0, msIdx = 0, started = false;
let dieT = 0, culprit = -1, lastCarrier = -1;

/* ───────────────────────── Faces ───────────────────────── */
const faces = {};              // player id or guest index → loaded Image
function loadFace(key, src) {
  const img = new Image();
  img.onload = () => { faces[key] = img; };
  img.onerror = () => {};
  img.src = src;
}
for (const [id, cfg] of Object.entries(CONFIG.players)) loadFace(id, cfg.face);
CONFIG.guests.forEach((gst, i) => loadFace(i, gst.face));
const SUITS = ['#3a4a63', '#4b5d52', '#5a4a5e', '#6b5a4c', '#2f3247'];
const DRESSES = ['#e8a0b0', '#9cc3a0', '#b9a6d9', '#f0c078', '#8fbcd4', '#e58c7a'];
function shuffledGuests() {
  const a = CONFIG.guests.map((_, i) => i);
  for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function nextGuest() {
  // Shuffle-bag so everyone in the family gets a turn carrying the cake.
  if (!CONFIG.guests.length) return -1;
  if (!guestBag.length) guestBag = shuffledGuests();
  let id = guestBag.pop();
  if (id === lastCarrier && CONFIG.guests.length > 1) {      // never the same person twice running
    if (!guestBag.length) guestBag = shuffledGuests().filter((g) => g !== id);
    const other = guestBag.pop(); guestBag.push(id); id = other;
  }
  lastCarrier = id;
  return id;
}
function guestLook(id) {
  const cfg = CONFIG.guests[id] || {}, n = Math.max(0, id);
  const dress = cfg.outfit === 'dress';
  return { face: faces[id], outfit: dress ? 'dress' : 'suit', color: (dress ? DRESSES : SUITS)[n % (dress ? DRESSES : SUITS).length] };
}
function playerLook(id) {
  const bride = CONFIG.players[id].role === 'bride';
  return { face: faces[id], outfit: bride ? 'dress' : 'suit', color: bride ? '#fff' : '#2f3247', veil: bride };
}
const guestName = (id) => (CONFIG.guests[id] && CONFIG.guests[id].name) || '';

/* ───────────────────────── Sound ───────────────────────── */
let actx = null;
function initAudio() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) actx = new AC();
}
function beep(f0, f1, dur, type = 'sine', vol = 0.12, delay = 0) {
  if (!actx || muted) return;
  const t = actx.currentTime + delay, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
const NOTES = [523, 587, 659, 784, 880, 1047, 1175, 1319];
const sfx = {
  pick: () => beep(520, 760, 0.07, 'sine', 0.08),
  drop: () => beep(640, 260, 0.13, 'sine', 0.06),
  land: () => beep(170, 90, 0.12, 'triangle', 0.13),
  slice: () => { beep(170, 90, 0.12, 'triangle', 0.11); beep(1500, 500, 0.07, 'sawtooth', 0.03, 0.01); },
  perfect: (n) => {                       // each perfect in a row rings a note higher
    const f = NOTES[Math.min(n - 1, NOTES.length - 1)];
    beep(170, 90, 0.1, 'triangle', 0.09); beep(f, 0, 0.16, 'sine', 0.11); beep(f * 1.5, 0, 0.32, 'sine', 0.08, 0.07);
  },
  miss: () => beep(760, 170, 0.55, 'sawtooth', 0.05),
  splat: () => { beep(240, 50, 0.32, 'triangle', 0.15); beep(900, 110, 0.22, 'sine', 0.08, 0.02); },
  over: () => { beep(520, 0, 0.18, 'sine', 0.1); beep(390, 0, 0.18, 'sine', 0.1, 0.16); beep(260, 0, 0.4, 'sine', 0.1, 0.32); },
  cheer: () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0, 0.22, 'triangle', 0.1, i * 0.09)),
};
const buzz = (ms) => { if (navigator.vibrate) navigator.vibrate(ms); };

/* ───────────────────────── Input ───────────────────────── */
// One tap anywhere drops the tier. Space / Enter / ↓ on a keyboard.
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('button, input, .scroll, .overlay')) return;
  initAudio();
  drop();
});
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') $('play').click(); return; }
  if (!$('board').classList.contains('hidden')) return;
  const go = e.key === ' ' || e.key === 'Enter';
  if (go && state === 'menu' && !$('menu').classList.contains('hidden')) { $('play').click(); return; }
  if (go && state === 'over' && !$('over').classList.contains('hidden')) { $('again').click(); return; }
  if ((go || e.key === 'ArrowDown') && state === 'playing') { e.preventDefault(); if (!e.repeat) drop(); }
});
// Stop the page scrolling / zooming / rubber-banding under the game.
document.addEventListener('touchmove', (e) => { if (!e.target.closest('.scroll')) e.preventDefault(); }, { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

/* ───────────────────────── World ───────────────────────── */
// Each tier is a different flavour. Icing drips over the top; the decoration runs round the middle.
const CAKES = [
  { body: '#fffaf3', icing: '#f8b4c4', deco: 'pearls', accent: '#e9b949' },
  { body: '#fbd5dd', icing: '#ffffff', deco: 'hearts', accent: '#e8839b' },
  { body: '#fff1d0', icing: '#ffffff', deco: 'ribbon', accent: '#d9a441' },
  { body: '#d9edd6', icing: '#ffffff', deco: 'swag', accent: '#7fae82' },
  { body: '#e8def6', icing: '#ffffff', deco: 'pearls', accent: '#b9a6d9' },
  { body: '#ffe3cc', icing: '#fffaf3', deco: 'sprinkles', accent: '#e8839b' },
];
const newTier = (n) => ({ look: CAKES[n % CAKES.length], seed: n * 13 + 1, po: 0, cutL: false, cutR: false, flash: 0 });
const topY = () => BASE_Y - stack.length * TH;                 // the top of the cake
const camTarget = () => Math.min(GROUND - H, topY() - H * 0.62);
const speedFor = (n) => Math.min(430, 150 + (n + WARP) * 8);    // carriers hurry up as the cake grows

function buildCrowd() {
  // Everyone who isn't on the cake watches from below; the other half of the couple stands front and centre.
  const list = shuffledGuests().map((id) => ({ kind: 'guest', id }));
  const others = Object.keys(CONFIG.players).filter((id) => id !== who).map((id) => ({ kind: 'player', id }));
  const n = list.length + others.length, rowsN = Math.max(1, Math.ceil(n / 8));
  const counts = [];
  for (let r = 0, left = n; r < rowsN; r++) { const c = Math.ceil(left / (rowsN - r)); counts.push(c); left -= c; }
  if (rowsN > 1 && counts[0] === counts[1] && counts[0] < 8) { counts[0]++; counts[1]--; }     // stagger the rows
  list.splice(Math.floor(counts[0] / 2) - (others.length > 1 ? 1 : 0), 0, ...others);
  crowd = [];
  let i = 0;
  counts.forEach((c, row) => {
    for (let k = 0; k < c; k++, i++) {
      crowd.push({ ...list[i], row, x: (k + 0.5) * W / c + rand(-3, 3), s: 1 - row * 0.08, phase: rand(0, 6.28), away: false, cheer: 0, gasp: 0, pop: 0 });
    }
  });
}
function crowdOf(id) { return crowd.find((m) => m.kind === 'guest' && m.id === id); }
function cheer(big) {
  for (const m of crowd) if (big || Math.random() < 0.3) m.cheer = rand(0.45, big ? 1.1 : 0.6);
}

function spawnCarrier() {
  const top = stack[stack.length - 1], n = stack.length - 1, id = nextGuest();
  const back = leaving.findIndex((l) => l.id === id);
  if (back >= 0) leaving.splice(back, 1);
  const dir = n % 2 === 0 ? 1 : -1;      // they take turns coming in from each side
  carrier = {
    id, w: top.w, dir, x: dir > 0 ? -top.w / 2 - 12 : W + top.w / 2 + 12, speed: speedFor(n),
    t: 0, sway: 0, phase: rand(0, 6.28), tier: newTier(stack.length),
  };
  const m = crowdOf(id);
  if (m) m.away = true;
}
const carryY = (c) => topY() - GAP + Math.sin(time * 3 + c.phase) * 3;      // bottom of the tier in the air
const droppable = () => carrier && !falling && carrier.t > 0.25 && carrier.x >= EDGE - 12 && carrier.x <= W - EDGE + 12;

function reset() {
  stack = [{ x: (W - BASE_W) / 2, w: BASE_W, ...newTier(0) }];
  debris = []; leaving = []; particles = []; popups = []; guestBag = []; falling = null; carrier = null;
  tiers = 0; perfects = 0; streak = 0; score = 0; msIdx = 0; started = false; dieT = 0; culprit = -1; lastCarrier = -1;
  shake = 0; alt = WARP;
  topper = { x: W / 2, tx: W / 2, z: 0, vz: 0, squash: 0 };
  buildCrowd();
  spawnCarrier();
  camY = camTarget();
  updateHud();
}

function burst(x, y, n, kind, colors, speed = 170) {
  for (let i = 0; i < n && particles.length < 180; i++) {
    particles.push({
      x, y, vx: rand(-1, 1) * speed, vy: rand(-1.3, -0.1) * speed, life: 0, max: rand(0.5, 1.0),
      kind, color: pick(colors), size: rand(4, 8), rot: rand(0, 6.28), vr: rand(-6, 6),
    });
  }
}
const PINKS = ['#f8b4c4', '#e8839b', '#ffd6de', '#fff'];
const GOLDS = ['#f6d77a', '#fff', '#e9b949'];
const CREAMS = ['#fffaf3', '#fff', '#fbd5dd', '#f6dfae'];
function popup(text, tier) {
  popups.push({ text, x: clamp(tier.x + tier.w / 2, 64, W - 64), y: topY() + TH / 2 + 4, life: 0, max: 0.9 });
}

function drop() {
  if (state !== 'playing' || !droppable()) return;
  const c = carrier, y = carryY(c);
  if (!started) { started = true; $('hint').classList.add('gone'); }
  falling = { id: c.id, x: c.x - c.w / 2, w: c.w, y, vy: 240, tier: c.tier };
  leaving.push({ id: c.id, x: c.x, y: y - TH + HOLD, vx: c.dir * c.speed * 0.4, vy: -30, sway: c.sway, oops: false });
  carrier = null;
  sfx.drop();
}
function land() {
  const f = falling, top = stack[stack.length - 1];
  const l = Math.max(f.x, top.x), r = Math.min(f.x + f.w, top.x + top.w);
  if (r - l < MIN_KEEP) return miss();
  falling = null;
  const off = f.x - top.x, perfect = Math.abs(off) <= PERFECT;
  const t = { ...f.tier, x: f.x, w: f.w };
  if (perfect) {
    t.x = top.x; t.flash = 1; streak++; perfects++;
    if (streak >= 3 && t.w < BASE_W) {             // three in a row and the cake starts growing back
      const grow = Math.min(GROW, BASE_W - t.w);
      t.w += grow; t.x = clamp(t.x - grow / 2, 4, W - 4 - t.w); t.po -= top.x - t.x;
    }
    sfx.perfect(streak); cheer(true);
    for (let k = 0; k < 4; k++) burst(t.x + t.w * (k + 0.5) / 4, f.y - TH, 3, 'spark', GOLDS, 120);
  } else {
    // Whatever hangs over the edge is sliced clean off.
    streak = 0;
    t.x = l; t.w = r - l; t.po = f.tier.po + (l - f.x);
    const piece = { ...f.tier, w: f.w - t.w, y: f.y, vy: 40, rot: 0 };
    if (off < 0) { t.cutL = true; debris.push({ ...piece, x: f.x, cutR: true, vx: -70, vr: -2.6 }); }
    else { t.cutR = true; debris.push({ ...piece, x: r, po: f.tier.po + (r - f.x), cutL: true, vx: 70, vr: 2.6 }); }
    sfx.slice(); cheer(false);
    burst(off < 0 ? l : r, f.y - TH / 2, 7, 'crumb', CREAMS, 110);
  }
  stack.push(t);
  tiers++; score += perfect ? 2 : 1; shake = Math.max(shake, 1.4);
  if (perfect) popup(streak > 1 ? `Perfect ×${streak}` : 'Perfect!', t);
  topper.tx = t.x + t.w / 2; topper.z = -TH; topper.vz = 430;      // the topper hops up onto the new tier
  while (msIdx < CONFIG.milestones.length && tiers >= CONFIG.milestones[msIdx][0]) {
    showBanner(CONFIG.milestones[msIdx][1]); msIdx++;
    burst(topper.tx, topY() - 50, 16, 'heart', PINKS, 260);
    cheer(true);
  }
  buzz(8);
  spawnCarrier();
  updateHud();
}
function miss() {
  const f = falling, top = stack[stack.length - 1], side = f.x + f.w / 2 < top.x + top.w / 2 ? -1 : 1;
  f.missed = true; f.vx = side * 50; f.rot = 0; f.vr = side * 2.2;
  state = 'dying'; dieT = 0; culprit = f.id; streak = 0;
  const l = leaving.find((q) => q.id === f.id);
  if (l) l.oops = true;
  for (const m of crowd) { m.gasp = 1.6; m.cheer = 0; }
  topper.squash = 1;
  sfx.miss(); buzz(120);
}

function updateWorld(dt) {
  const c = carrier;
  if (c) {
    c.t += dt; c.px = c.x; c.x += c.dir * c.speed * dt;
    if (c.dir > 0 && c.x > W - EDGE) { c.x = W - EDGE; c.dir = -1; }
    else if (c.dir < 0 && c.x < EDGE) { c.x = EDGE; c.dir = 1; }
    c.sway += (c.dir * 9 - c.sway) * Math.min(1, dt * 4);
  }

  const f = falling;
  if (f) {
    f.vy += GRAV * dt; f.y += f.vy * dt;
    if (f.missed) {
      f.x += f.vx * dt; f.rot += f.vr * dt;
      if (f.y > Math.min(0, camY + H - 84)) {      // it hits the lawn, or vanishes behind the crowd
        burst(f.x + f.w / 2, f.y - 10, 28, 'crumb', CREAMS, 330);
        burst(f.x + f.w / 2, f.y - 10, 10, 'heart', PINKS, 260);
        shake = 8; sfx.splat(); falling = null;
      }
    } else if (f.y >= topY()) { f.y = topY(); land(); }
  }

  // Carriers who have let go float off on their balloons, then turn up back in the crowd.
  for (const l of leaving) {
    if (l.oops) {
      const k = 1 - Math.min(1, dt * 7);
      l.vx *= k; l.vy *= k; l.x += (clamp(l.x, 34, W - 34) - l.x) * Math.min(1, dt * 6);
    } else l.vy -= 520 * dt;
    l.x += l.vx * dt; l.y += l.vy * dt;
    l.sway += (Math.sign(l.vx) * 6 - l.sway) * Math.min(1, dt * 4);
  }
  leaving = leaving.filter((l) => {
    if (l.oops || (l.y - camY > -30 && l.x > -70 && l.x < W + 70)) return true;
    const m = crowdOf(l.id);
    if (m && !(carrier && carrier.id === l.id)) { m.away = false; m.pop = 1; }
    return false;
  });

  for (const d of debris) { d.vy += GRAV * 0.55 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.rot += d.vr * dt; }
  debris = debris.filter((d) => d.y - camY < H + 90);
  for (const q of particles) { q.life += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt; q.vy += 500 * dt; }
  particles = particles.filter((q) => q.life < q.max);
  for (const p of popups) { p.life += dt; p.y -= 8 * dt; }
  popups = popups.filter((p) => p.life < p.max);
  for (const m of crowd) {
    m.cheer = Math.max(0, m.cheer - dt); m.gasp = Math.max(0, m.gasp - dt); m.pop = Math.max(0, m.pop - dt * 2.4);
  }
  for (let k = Math.max(0, stack.length - 3); k < stack.length; k++) stack[k].flash = Math.max(0, stack[k].flash - dt * 2.6);

  const tp = topper;
  if (tp.z !== 0 || tp.vz !== 0) {
    tp.vz -= 1800 * dt; tp.z += tp.vz * dt;
    if (tp.z <= 0 && tp.vz < 0) { tp.z = 0; tp.vz = 0; tp.squash = 1; }
  }
  tp.x += (tp.tx - tp.x) * Math.min(1, dt * 12);
  tp.squash = Math.max(0, tp.squash - dt * 5);

  camY += (camTarget() - camY) * Math.min(1, dt * 4);
  alt += (stack.length - 1 + WARP - alt) * Math.min(1, dt * 2);
  shake = Math.max(0, shake - dt * 22);
}

function step(dt) {
  time += dt;
  updateWorld(dt);
  if (DEMO && !QS.has('nobot')) bot();
  if (state === 'dying') { dieT += dt; if (dieT > 1.25) gameOver(); }
}

/* ───────────────────────── Auto-play (?demo, for testing) ───────────────────────── */
function bot() {
  const c = carrier;
  if (state !== 'playing' || !droppable()) return;
  if (c.aim === undefined) {
    const top = stack[stack.length - 1], mid = top.x + top.w / 2;
    let off = Math.random() < BOT_PERFECT ? 0 : rand(-1, 1) * BOT_ERR;
    if (BOT_MISS && tiers >= BOT_MISS) off = (mid < W / 2 ? 1 : -1) * (top.w + 14);
    c.aim = clamp(mid + off, EDGE + 2, W - EDGE - 2);
  }
  if (c.px !== undefined && (c.px - c.aim) * (c.x - c.aim) <= 0) drop();
}

/* ───────────────────────── Drawing ───────────────────────── */
function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function heartPath(g, x, y, s) {
  g.beginPath();
  g.moveTo(x, y + s * 0.7);
  g.bezierCurveTo(x - s * 1.3, y - s * 0.2, x - s * 0.6, y - s * 1.1, x, y - s * 0.35);
  g.bezierCurveTo(x + s * 0.6, y - s * 1.1, x + s * 1.3, y - s * 0.2, x, y + s * 0.7);
  g.closePath();
}
function dot(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); }
function shadow(g, x, y, w = 15) {
  g.fillStyle = 'rgba(60,40,60,.16)'; g.beginPath(); g.ellipse(x, y + 1, w, w * 0.36, 0, 0, 6.3); g.fill();
}
function flowers(g, x, y, list) {
  for (const [fx, fy, c, r] of list) {
    g.fillStyle = c; dot(g, x + fx, y + fy, r);
    g.fillStyle = '#f6d77a'; dot(g, x + fx, y + fy, r * 0.3);
  }
}

/** Draws a bobble-head wedding guest with feet at (x, y). */
function drawPerson(g, x, y, o) {
  const { s = 1, squash = 0, lean = 0, rot = 0, up = false, outfit = 'suit', color = '#3a4a63', face = null, veil = false, accent = '#e8839b' } = o;
  const SKIN = '#f3cdb4', HH = 48, HB = -19;      // head height, and where its chin sits
  g.save(); g.translate(x, y);
  if (rot) { g.translate(0, -30 * s); g.rotate(rot); g.translate(0, 30 * s); }
  g.scale(s * (1 + squash * 0.2), s * (1 - squash * 0.2));
  if (lean) g.rotate(lean);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const hand = up ? -30 : -12;

  if (veil) {
    g.fillStyle = 'rgba(255,255,255,.75)'; g.strokeStyle = 'rgba(243,196,208,.9)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, -70); g.quadraticCurveTo(-31, -48, -21, -4); g.lineTo(21, -4); g.quadraticCurveTo(31, -48, 0, -70); g.fill(); g.stroke();
  }
  if (outfit === 'dress') {
    g.strokeStyle = SKIN; g.lineWidth = 3.6; g.beginPath();
    g.moveTo(-6, -22); g.lineTo(-12.5, hand); g.moveTo(6, -22); g.lineTo(12.5, hand); g.stroke();
    g.fillStyle = veil ? '#f2c4d0' : 'rgba(60,40,60,.55)'; dot(g, -5, -0.6, 2.7); dot(g, 5, -0.6, 2.7);
    g.fillStyle = color; g.beginPath();
    g.moveTo(-6, -20); g.quadraticCurveTo(-14, -14, -15.5, -2.5); g.quadraticCurveTo(0, 2, 15.5, -2.5); g.quadraticCurveTo(14, -14, 6, -20); g.closePath(); g.fill();
    if (veil) { g.strokeStyle = '#f2c4d0'; g.lineWidth = 1; g.stroke(); }
    rr(g, -6.5, -27, 13, 9, 3.5); g.fill();
    g.strokeStyle = veil ? accent : 'rgba(255,255,255,.75)'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-6, -18.8); g.lineTo(6, -18.8); g.stroke();
  } else {
    g.fillStyle = '#23253a'; rr(g, -7, -8, 5.6, 8, 2); g.fill(); rr(g, 1.4, -8, 5.6, 8, 2); g.fill();
    g.strokeStyle = color; g.lineWidth = 4.6; g.beginPath();
    g.moveTo(-8, -21); g.lineTo(-13.5, hand); g.moveTo(8, -21); g.lineTo(13.5, hand); g.stroke();
    g.fillStyle = SKIN; dot(g, -13.8, hand + (up ? -1.5 : 1.5), 2.5); dot(g, 13.8, hand + (up ? -1.5 : 1.5), 2.5);
    g.fillStyle = color; rr(g, -9.5, -27, 19, 21, 6); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(-4.2, -27); g.lineTo(4.2, -27); g.lineTo(0, -14.5); g.closePath(); g.fill();
    g.fillStyle = accent; g.beginPath();
    g.moveTo(0, -17.5); g.lineTo(-4.4, -20); g.lineTo(-4.4, -15); g.closePath(); g.moveTo(0, -17.5); g.lineTo(4.4, -20); g.lineTo(4.4, -15); g.closePath(); g.fill();
  }

  if (face) {
    const ww = HH * (face.width / face.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(face, -ww / 2, HB - HH, ww, HH);
  } else {
    // Placeholder until (or instead of) a photo.
    const cy = HB - 21, R = 20, HAIR = '#3a2a24';
    if (outfit === 'dress') { g.fillStyle = HAIR; g.beginPath(); g.ellipse(0, cy + 4, R + 3, R + 6, 0, 0, 6.3); g.fill(); }
    g.fillStyle = SKIN; dot(g, 0, cy, R);
    g.save(); g.beginPath(); g.arc(0, cy, R, 0, 6.3); g.clip();
    g.fillStyle = HAIR; g.beginPath(); g.ellipse(outfit === 'dress' ? -6 : 0, cy - 20, 25, 14, outfit === 'dress' ? -0.25 : 0, 0, 6.3); g.fill(); g.restore();
    g.fillStyle = '#3a2a2a'; dot(g, -7, cy + 3, 2.2); dot(g, 7, cy + 3, 2.2);
    g.fillStyle = 'rgba(240,120,140,.45)'; dot(g, -12, cy + 9, 3.6); dot(g, 12, cy + 9, 3.6);
    g.strokeStyle = '#3a2a2a'; g.lineWidth = 1.8; g.beginPath(); g.arc(0, cy + 6, 5, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
  }
  g.restore();
}

/** Draws one cake tier (or a slice of one): x = left edge, y = bottom edge. */
function drawTier(g, x, y, w, t) {
  if (w < 0.5) return;
  const top = y - TH, L = t.look, r = Math.min(7, w / 2), b = Math.min(3, r);
  const ox = x - t.po;                     // where the tier's left edge was before any slicing, so the pattern stays put
  // k-th repeat of a pattern `step` apart, starting `off` in from that original edge
  const each = (step, off, pad, fn) => {
    for (let k = Math.floor((x - ox - off - pad) / step); ; k++) {
      const px = ox + off + k * step;
      if (px > x + w + pad) break;
      if (px >= x - pad) fn(px, k);
    }
  };
  g.save();
  g.beginPath();
  g.moveTo(x + (t.cutL ? 0 : r), top);
  g.arcTo(x + w, top, x + w, y, t.cutR ? 0 : r); g.arcTo(x + w, y, x, y, t.cutR ? 0 : b);
  g.arcTo(x, y, x, top, t.cutL ? 0 : b); g.arcTo(x, top, x + w, top, t.cutL ? 0 : r);
  g.closePath();
  g.fillStyle = L.body; g.fill(); g.clip();
  g.fillStyle = 'rgba(91,58,74,.07)'; g.fillRect(x, y - 5, w, 5);

  g.fillStyle = L.accent; g.strokeStyle = L.accent;
  if (L.deco === 'pearls') each(11, 6, 3, (px) => dot(g, px, y - 9, 2.1));
  else if (L.deco === 'hearts') each(24, 14, 6, (px) => { heartPath(g, px, y - 11.5, 3.8); g.fill(); });
  else if (L.deco === 'ribbon') {
    g.fillRect(x, y - 14, w, 6);
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(x, y - 13, w, 1.4);
  } else if (L.deco === 'swag') {
    g.lineWidth = 1.7; g.lineCap = 'round';
    each(26, 0, 27, (px) => {
      g.beginPath(); g.moveTo(px, top + 14); g.quadraticCurveTo(px + 13, y - 2, px + 26, top + 14); g.stroke();
      dot(g, px, top + 14, 2.3);
    });
  } else {
    const SPR = ['#e8839b', '#9cc3a0', '#f6d77a', '#b9a6d9', '#8fbcd4'];
    g.lineWidth = 2; g.lineCap = 'round';
    each(8, 4, 5, (px, k) => {
      const h = hash(t.seed * 3.3 + k * 1.7), a = h * 6.3, py = top + 15 + hash(t.seed + k * 5.1) * 13;
      g.strokeStyle = SPR[mod(k, SPR.length)];
      g.beginPath(); g.moveTo(px - Math.cos(a) * 2.4, py - Math.sin(a) * 2.4); g.lineTo(px + Math.cos(a) * 2.4, py + Math.sin(a) * 2.4); g.stroke();
    });
  }

  // icing dripping over the top edge
  g.fillStyle = L.icing; g.fillRect(x, top, w, 8);
  each(17, 9, 6, (px, k) => { rr(g, px - 4.5, top + 1, 9, 11 + hash(t.seed * 7.7 + k * 3.1) * 10, 4.5); g.fill(); });
  g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(x, top + 1.5, w, 1.6);

  // a cut edge shows the sponge and cream inside
  const cw = Math.min(6, w / 2);
  for (const cx of [t.cutL ? x : null, t.cutR ? x + w - cw : null]) {
    if (cx === null) continue;
    g.fillStyle = '#f3d49b'; g.fillRect(cx, top, cw, TH);
    g.fillStyle = '#fff'; g.fillRect(cx, top + 10, cw, 3); g.fillRect(cx, top + 21, cw, 3);
    g.fillStyle = '#e8839b'; g.fillRect(cx, top + 11, cw, 1); g.fillRect(cx, top + 22, cw, 1);
    g.fillStyle = L.icing; g.fillRect(cx, top, cw, 3);
  }
  if (t.flash > 0) { g.fillStyle = `rgba(255,255,255,${t.flash * 0.75})`; g.fillRect(x, top, w, TH); }
  g.restore();
}
function drawLooseTier(g, d) {               // a tier or slice tumbling through the air
  g.save(); g.translate(d.x + d.w / 2, d.y - TH / 2); g.rotate(d.rot);
  drawTier(g, -d.w / 2, TH / 2, d.w, d);
  g.restore();
}

const BALLOONS = ['#e8839b', '#f6d77a', '#ffffff', '#b9a6d9', '#9cc3a0', '#f8b4c4'];
/** A family member floating on a bunch of balloons, feet at (x, y). */
function drawFlyer(g, x, y, id, o) {
  const sw = o.sway || 0, n = Math.max(0, id), name = guestName(id);
  const spots = [[-15, -103], [15, -107], [0, -123]];
  g.strokeStyle = 'rgba(91,58,74,.4)'; g.lineWidth = 1;
  for (const [bx, by] of spots) {
    g.beginPath(); g.moveTo(x, y - 30); g.quadraticCurveTo(x + bx * 0.3, y + by * 0.55, x + bx - sw, y + by + 15); g.stroke();
  }
  spots.forEach(([bx, by], k) => {
    const cx = x + bx - sw * (k === 2 ? 1.25 : 1), cy = y + by + Math.sin(time * 2.2 + k * 2 + n) * 1.5;
    g.fillStyle = BALLOONS[(n + k * 2) % BALLOONS.length];
    g.beginPath(); g.ellipse(cx, cy, 12, 14.5, 0, 0, 6.3); g.fill();
    g.strokeStyle = 'rgba(91,58,74,.14)'; g.lineWidth = 1; g.stroke();
    g.beginPath(); g.moveTo(cx - 2.6, cy + 16.5); g.lineTo(cx, cy + 13.5); g.lineTo(cx + 2.6, cy + 16.5); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(cx - 4, cy - 5, 2.6, 4.2, 0.5, 0, 6.3); g.fill();
  });
  drawPerson(g, x, y, { ...guestLook(id), s: 0.9, up: o.up, squash: o.squash || 0, lean: o.lean || 0 });
  if (name) label(g, name, x - sw, y - 146, 12, '#5b3a4a');
}
function label(g, text, x, y, size, color) {
  g.font = `900 ${size}px ${ROUND}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  g.strokeStyle = '#fff'; g.lineWidth = size * 0.3; g.strokeText(text, x, y);
  g.fillStyle = color; g.fillText(text, x, y);
}

// The afternoon wears on as the cake climbs: garden party, golden hour, dusk, then a starry night.
const SKY = [
  [0, [176, 221, 244], [253, 236, 238]],
  [10, [184, 216, 244], [255, 232, 228]],
  [24, [246, 186, 196], [255, 224, 190]],
  [38, [108, 92, 168], [238, 160, 176]],
  [54, [28, 28, 70], [86, 68, 128]],
];
function skyAt(a) {
  let k = 0;
  while (k < SKY.length - 2 && a > SKY[k + 1][0]) k++;
  const A = SKY[k], B = SKY[k + 1], t = clamp((a - A[0]) / (B[0] - A[0]), 0, 1);
  return { top: `rgb(${mix(A[1], B[1], t)})`, bottom: `rgb(${mix(A[2], B[2], t)})`, night: clamp((a - 34) / 18, 0, 1) };
}
function drawSky(g, sky) {
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, sky.top); grad.addColorStop(1, sky.bottom);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const climb = GROUND - H - camY, N = sky.night;        // how far the camera has risen
  if (N > 0) {
    for (let k = 0; k < 46; k++) {
      g.fillStyle = `rgba(255,250,225,${N * (0.55 + 0.45 * Math.sin(time * 2 + k * 1.9))})`;
      dot(g, hash(k * 1.7) * W, hash(k * 5.3 + 2) * H * 0.85, 0.8 + hash(k * 9.1) * 1.1);
    }
    g.fillStyle = `rgba(255,244,214,${0.16 * N})`; dot(g, W - 66, 124, 42);
    g.fillStyle = `rgba(255,246,222,${N})`; dot(g, W - 66, 124, 24);
  }
  // clouds slide past at half speed
  const base = H - GROUND + climb * 0.5;
  g.fillStyle = `rgba(255,255,255,${0.85 - 0.62 * N})`;
  for (let k = Math.max(0, Math.floor((base - H - 390) / 190)); ; k++) {
    const y = base - 250 - k * 190 - hash(k * 2.3) * 80;
    if (y < -60) break;
    if (y > H + 60) continue;
    const s = 0.8 + hash(k * 4.1) * 0.7, x = mod(hash(k * 3.1) * (W + 200) + time * (5 + hash(k) * 7) * (k % 2 ? 1 : -1), W + 200) - 100;
    dot(g, x, y, 17 * s); dot(g, x + 20 * s, y + 4 * s, 13 * s); dot(g, x - 21 * s, y + 5 * s, 12 * s);
    rr(g, x - 32 * s, y + 3 * s, 64 * s, 14 * s, 7 * s); g.fill();
  }
  // after dark, paper lanterns drift up past the cake
  if (N > 0) {
    const b2 = H - GROUND + climb * 0.8 - time * 14;
    for (let k = Math.floor((b2 - H - 100) / 130); ; k++) {
      const y = b2 - k * 130 - hash(k * 6.1) * 60;
      if (y < -40) break;
      if (y > H + 40) continue;
      const x = 20 + hash(k * 7.7) * (W - 40) + Math.sin(time * 0.6 + k) * 10, fl = 0.8 + 0.2 * Math.sin(time * 9 + k * 3);
      g.fillStyle = `rgba(255,190,110,${0.22 * N * fl})`; dot(g, x, y, 16);
      g.fillStyle = `rgba(255,214,150,${0.95 * N})`; rr(g, x - 5.5, y - 7, 11, 14, 4); g.fill();
      g.fillStyle = `rgba(255,246,214,${N * fl})`; dot(g, x, y + 3, 2.6);
    }
  }
}

const quad = (a, c, b, u) => (1 - u) * (1 - u) * a + 2 * u * (1 - u) * c + u * u * b;
const FLAGS = ['#e8839b', '#f6d77a', '#9cc3a0', '#ffffff', '#f8b4c4', '#b9a6d9'];
const INITIALS = CONFIG.couple.split('&').map((s) => s.trim().charAt(0)).filter(Boolean).join(' & ');
function drawGarden(g) {
  if (-340 - camY > H) return;
  g.fillStyle = '#bfdfb2'; g.beginPath(); g.ellipse(70, 34, 250, 150, 0, 0, 6.3); g.fill();
  g.fillStyle = '#b1d6a5'; g.beginPath(); g.ellipse(340, 44, 240, 124, 0, 0, 6.3); g.fill();
  g.fillStyle = '#cfe8c2'; g.fillRect(-20, -6, W + 40, GROUND + 40);

  // bunting strung across the garden
  const ax = 12, bx = W - 12, ay = -322, cy = -258;
  g.strokeStyle = '#fff'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(ax, 0); g.lineTo(ax, ay - 8); g.moveTo(bx, 0); g.lineTo(bx, ay - 8); g.stroke();
  g.fillStyle = '#e9c46a'; dot(g, ax, ay - 10, 5); dot(g, bx, ay - 10, 5);
  g.strokeStyle = 'rgba(91,58,74,.35)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(W / 2, cy + (cy - ay), bx, ay); g.stroke();
  const cc = cy + (cy - ay);
  for (let k = 0; k < 11; k++) {
    const u = (k + 0.5) / 11, u0 = u - 0.03, u1 = u + 0.03;
    const x0 = quad(ax, W / 2, bx, u0), y0 = quad(ay, cc, ay, u0), x1 = quad(ax, W / 2, bx, u1), y1 = quad(ay, cc, ay, u1);
    g.fillStyle = FLAGS[k % FLAGS.length];
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo((x0 + x1) / 2, (y0 + y1) / 2 + 19); g.closePath(); g.fill();
  }

  // the cake table
  const tw = 284, tx = (W - tw) / 2, ty = -TABLE_H;
  g.fillStyle = '#fff'; rr(g, tx, ty, tw, TABLE_H + 10, 8); g.fill();
  g.fillStyle = '#fbe3e9'; rr(g, tx - 4, ty - 2, tw + 8, 9, 4); g.fill();
  g.strokeStyle = '#9cc3a0'; g.lineWidth = 3;
  const sw = tw / 5;
  g.beginPath();
  for (let k = 0; k < 5; k++) { g.moveTo(tx + k * sw, ty + 9); g.quadraticCurveTo(tx + (k + 0.5) * sw, ty + 31, tx + (k + 1) * sw, ty + 9); }
  g.stroke();
  for (let k = 0; k <= 5; k++) flowers(g, tx + k * sw, ty + 10, [[0, 0, k % 2 ? '#f8b4c4' : '#e8839b', 5.5], [k === 5 ? -5 : 5, 4, '#fff', 3.8]]);
  if (INITIALS) {
    g.font = `700 24px ${SCRIPT}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = '#c9973a'; g.fillText(INITIALS, W / 2, ty + 54);
  }
  // cake stand
  g.fillStyle = '#d9b48a'; rr(g, W / 2 - 34, ty - STAND_H + 3, 68, STAND_H - 3, 3); g.fill();
  g.fillStyle = '#e9c46a'; rr(g, W / 2 - BASE_W / 2 - 18, ty - STAND_H, BASE_W + 36, 5.5, 2.7); g.fill();
}

function drawCrowd(g, sky) {
  const lawn = mix([190, 222, 172], [62, 88, 102], sky.night * 0.85);
  g.fillStyle = `rgb(${lawn})`; g.beginPath(); g.ellipse(W / 2, H + 38, W * 0.8, 104, 0, 0, 6.3); g.fill();
  const rowsN = crowd.reduce((n, m) => Math.max(n, m.row + 1), 0);
  for (let row = rowsN - 1; row >= 0; row--) {
    for (const m of crowd) {
      if (m.row !== row || m.away) continue;
      let y = H + 6 - row * 50 - Math.abs(Math.sin(time * 2.4 + m.phase)) * 2, up = false, squash = 0;
      if (m.cheer > 0) { y -= Math.abs(Math.sin(m.cheer * 11 + m.phase)) * 12 * Math.min(1, m.cheer * 3); up = true; }
      if (m.gasp > 0) { squash = -0.9 * Math.min(1, m.gasp * 4); up = true; }
      if (m.pop > 0) y -= Math.sin(m.pop * Math.PI) * 16;
      const look = m.kind === 'guest' ? guestLook(m.id) : playerLook(m.id);
      drawPerson(g, m.x, y, { ...look, s: m.s, up, squash, lean: Math.sin(time * 1.3 + m.phase) * 0.035 });
    }
  }
}

function render() {
  const g = ctx;
  g.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
  const sky = skyAt(alt);
  drawSky(g, sky);

  g.save();
  g.translate(shake ? Math.sin(time * 83) * shake : 0, -camY + (shake ? Math.cos(time * 71) * shake : 0));
  drawGarden(g);

  // the cake so far
  for (let k = 0; k < stack.length; k++) {
    const t = stack[k], y = BASE_Y - k * TH;
    if (y - TH - camY > H || y - camY < -4) continue;
    if (k) { g.fillStyle = 'rgba(91,58,74,.10)'; g.fillRect(t.x + 2, y, Math.max(0, t.w - 4), 3.5); }
    drawTier(g, t.x, y, t.w, t);
  }
  if (falling && !falling.missed) drawTier(g, falling.x, falling.y, falling.w, falling.tier);

  // the cake topper
  const tp = topper, top = stack[stack.length - 1], c = carrier;
  shadow(g, tp.x, topY(), Math.min(11, top.w / 2));
  drawPerson(g, tp.x, topY() - tp.z, {
    ...playerLook(who), s: 0.82, squash: tp.squash * 0.7, up: tp.z > 3 || state === 'dying',
    lean: c && tp.z === 0 ? clamp((c.x - tp.x) / W, -1, 1) * 0.09 : 0,
  });

  for (const l of leaving) {
    const jit = l.oops && state === 'dying' ? Math.sin(time * 46) * 1.6 : 0;
    drawFlyer(g, l.x + jit, l.y, l.id, { sway: l.sway, up: true, squash: l.oops ? -0.6 : 0 });
  }
  if (c) {
    const y = carryY(c), ty = y - TH, hx = clamp(c.w / 2 - 5, 3, 11.5);
    drawFlyer(g, c.x, ty + HOLD, c.id, { sway: c.sway, lean: c.dir * 0.04 });
    drawTier(g, c.x - c.w / 2, y, c.w, c.tier);
    g.fillStyle = '#f3cdb4'; dot(g, c.x - hx, ty + 2.5, 2.8); dot(g, c.x + hx, ty + 2.5, 2.8);
  }
  if (falling && falling.missed) drawLooseTier(g, { ...falling.tier, x: falling.x, y: falling.y, w: falling.w, rot: falling.rot });
  for (const d of debris) drawLooseTier(g, d);

  for (const q of particles) {
    g.globalAlpha = 1 - q.life / q.max; g.fillStyle = q.color;
    if (q.kind === 'heart') { heartPath(g, q.x, q.y, q.size); g.fill(); }
    else if (q.kind === 'crumb') { g.save(); g.translate(q.x, q.y); g.rotate(q.rot); rr(g, -q.size / 2, -q.size / 2, q.size, q.size * 0.8, 2); g.fill(); g.restore(); }
    else dot(g, q.x, q.y, q.size * 0.5);
  }
  for (const p of popups) {
    const u = p.life / p.max;
    g.globalAlpha = u > 0.7 ? (1 - u) / 0.3 : 1;
    label(g, p.text, p.x, p.y, 17 * Math.min(1, 0.6 + u * 4), '#e8839b');
  }
  g.globalAlpha = 1;
  g.restore();

  drawCrowd(g, sky);
}

/* ───────────────────────── Leaderboard ───────────────────────── */
const LB_URL = (CONFIG.leaderboard.url || '').replace(/\/+$/, '');
const LB_PATH = CONFIG.leaderboard.path || 'tiers';
let playerName = store.get('tiers-name', '') || store.get('aisle-name', '') || store.get('leap-name', '');
let playerId = store.get('tiers-id', '');
if (!playerId) {
  playerId = window.crypto && crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}${Math.random().toString(36).slice(2)}`;
  store.set('tiers-id', playerId);
}
// One entry per phone: we only ever send that phone's best score.
async function sendBest() {
  if (!LB_URL || !playerName || best <= 0 || DEMO) return;
  const stamp = `${best}|${playerName}`;
  if (store.get('tiers-sent', '') === stamp) return;
  const res = await fetch(`${LB_URL}/${LB_PATH}/${playerId}.json`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: playerName, score: best, who, t: Date.now() }),
  });
  if (res.ok) store.set('tiers-sent', stamp);
}
async function fetchBoard() {
  const res = await fetch(`${LB_URL}/${LB_PATH}.json`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  const data = (await res.json()) || {};
  return Object.entries(data)
    .filter(([, v]) => v && typeof v.score === 'number' && typeof v.name === 'string')
    .map(([id, v]) => ({ id, name: v.name, score: v.score, who: v.who, t: v.t || 0 }))
    .sort((a, b) => b.score - a.score || a.t - b.t);
}
function renderBoard(el, entries, top) {
  el.textContent = '';
  const mine = entries.findIndex((e) => e.id === playerId);
  const list = entries.slice(0, top).map((e, i) => [e, i]);
  if (mine >= top) list.push(null, [entries[mine], mine]);
  for (const item of list) {
    const d = document.createElement('div');
    if (!item) { d.className = 'dots'; d.textContent = '⋯'; el.append(d); continue; }
    const [e, i] = item, role = CONFIG.players[e.who] && CONFIG.players[e.who].role;
    d.className = e.id === playerId ? 'entry me' : 'entry';
    for (const [cls, text] of [['rk', i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1], ['nm', `${role === 'groom' ? '🤵' : '👰'} ${e.name}`], ['sc', e.score]]) {
      const sp = document.createElement('span'); sp.className = cls; sp.textContent = text; d.append(sp);
    }
    el.append(d);
  }
}
async function showOverBoard() {
  if (!LB_URL) return;
  const el = $('overBoard');
  el.classList.remove('hidden'); el.textContent = 'Loading leaderboard…';
  try { await sendBest(); } catch { /* retried after the next game */ }
  try {
    const entries = await fetchBoard();
    if (state === 'over') renderBoard(el, entries, 3);
  } catch { el.textContent = 'Leaderboard unavailable right now'; }
}
async function openBoard() {
  $('board').classList.remove('hidden');
  $('boardList').textContent = ''; $('boardStatus').textContent = 'Loading…';
  try {
    const entries = await fetchBoard();
    renderBoard($('boardList'), entries, 50);
    $('boardStatus').textContent = entries.length ? `${entries.length} player${entries.length === 1 ? '' : 's'} so far` : 'No scores yet — be the first!';
  } catch { $('boardStatus').textContent = "Couldn't load the leaderboard. Check your connection."; }
}
function setupLeaderboardUi() {
  if (!LB_URL) return;
  const input = $('nameInput');
  input.value = playerName;
  for (const id of ['nameInput', 'openBoard', 'overOpenBoard']) $(id).classList.remove('hidden');
  input.addEventListener('input', () => { playerName = input.value.trim().slice(0, 16); store.set('tiers-name', playerName); });
  // Keep the name box in view above the keyboard, and undo any page shift once it closes.
  input.addEventListener('focus', () => setTimeout(() => input.scrollIntoView({ block: 'center' }), 300));
  input.addEventListener('blur', () => { window.scrollTo(0, 0); stage.scrollTop = 0; $('menu').scrollTop = 0; });
  $('openBoard').addEventListener('click', openBoard);
  $('overOpenBoard').addEventListener('click', openBoard);
  $('closeBoard').addEventListener('click', () => $('board').classList.add('hidden'));
}

/* ───────────────────────── UI ───────────────────────── */
const previews = [];
function buildMenu() {
  $('title').textContent = CONFIG.title;
  $('coupleName').textContent = CONFIG.couple;
  document.title = `${CONFIG.title} · ${CONFIG.couple}`;
  for (const [id, cfg] of Object.entries(CONFIG.players)) {
    const b = document.createElement('button');
    b.className = 'pick'; b.dataset.id = id;
    const c = document.createElement('canvas');
    c.width = 208; c.height = 248;
    b.append(c, document.createTextNode(cfg.name));
    b.addEventListener('click', () => {
      if (who !== id) { who = id; store.set('tiers-who', id); reset(); }      // swap who's on the cake and who's in the crowd
      markPick(); initAudio(); sfx.pick();
    });
    $('picks').append(b);
    previews.push({ id, c, g: c.getContext('2d') });
  }
  markPick();
}
function markPick() {
  for (const b of document.querySelectorAll('.pick')) b.classList.toggle('sel', b.dataset.id === who);
  $('menuBest').textContent = best ? `Your best: ${best}` : '';
}
function drawPreviews() {
  // Each choice stands on a little slice of cake, like a topper.
  for (const { id, c, g } of previews) {
    g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, c.width, c.height);
    const sel = id === who, hop = sel ? Math.abs(Math.sin(time * 5)) * 8 : 0;
    drawTier(g, 12, 121, 80, { look: CAKES[sel ? 0 : 3], seed: 5, po: 0, cutL: false, cutR: false, flash: 0 });
    drawPerson(g, 52, 89 - hop, { ...playerLook(id), s: 1.2, up: sel && hop > 4 });
  }
}
function drawCulprit() {
  const c = $('culprit'), g = c.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0); g.clearRect(0, 0, c.width, c.height);
  const wob = Math.sin(time * 5);
  drawPerson(g, 48 + wob * 1.5, 92, { ...guestLook(culprit), s: 1.25, lean: wob * 0.07, up: true });
}
function updateHud() {
  $('score').textContent = score;
  $('tiersHud').textContent = `🍰 ${tiers}`;
}
function showBanner(text) {
  const b = $('banner');
  b.textContent = text; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show');
  sfx.cheer();
}
function setMuteIcon() { $('mute').textContent = muted ? '🔇' : '🔊'; }

function start() {
  initAudio();
  reset();
  $('menu').classList.add('hidden'); $('over').classList.add('hidden'); $('hud').classList.remove('hidden');
  $('hint').classList.remove('hidden', 'gone');
  state = 'playing';
}
function gameOver() {
  if (state === 'over') return;
  state = 'over'; sfx.over();
  const isBest = score > best;
  if (isBest) { best = score; store.set('tiers-best', best); }
  const name = guestName(culprit);
  $('overMsg').textContent = name ? CONFIG.dropped.replace('{name}', name) : CONFIG.droppedNoName;
  $('culprit').classList.toggle('hidden', culprit < 0);
  $('overScore').textContent = score;
  $('overDetail').textContent = `🍰 ${tiers} tier${tiers === 1 ? '' : 's'} · ✨ ${perfects} perfect · Best ${best}`;
  $('newBest').classList.toggle('hidden', !isBest || score === 0);
  $('overBoard').classList.add('hidden');
  $('hint').classList.add('hidden');
  showOverBoard();
  setTimeout(() => { if (state === 'over') $('over').classList.remove('hidden'); }, 350);
}

$('play').addEventListener('click', () => {
  const input = $('nameInput');
  if (LB_URL && !playerName) {          // need a name to go on the leaderboard
    input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake'); input.focus();
    return;
  }
  input.blur();
  start();
});
$('again').addEventListener('click', start);
$('switch').addEventListener('click', () => {
  reset(); state = 'menu'; markPick();
  $('over').classList.add('hidden'); $('hud').classList.add('hidden'); $('menu').classList.remove('hidden');
});
$('mute').addEventListener('click', () => { muted = !muted; store.set('tiers-muted', muted ? '1' : '0'); setMuteIcon(); });

/* ───────────────────────── Loop ───────────────────────── */
function resize() {
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  scale = r.width / W; H = r.height / scale;
  canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
  if (state === 'menu' && stack.length) camY = camTarget();
}
// "Turn your phone upright" notice. This reads the phone's real orientation: the
// page's own shape is no guide, because an open keyboard makes it wider than tall.
function checkRotate() {
  const type = screen.orientation && screen.orientation.type;
  const sideways = type ? type.startsWith('landscape') : Math.abs(window.orientation || 0) === 90;
  const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
  $('rotate').classList.toggle('show', sideways && phone);
}
window.addEventListener('resize', () => { resize(); checkRotate(); });
window.addEventListener('orientationchange', () => { resize(); checkRotate(); });
if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', checkRotate);

let last = 0, acc = 0;
function frame(t) {
  requestAnimationFrame(frame);          // queued first, so one bad frame can never freeze the game
  const dt = Math.min(0.05, (t - last) / 1000 || 0); last = t;
  if (state === 'playing' || state === 'dying') {
    acc += dt;
    while (acc >= STEP) { step(STEP); acc -= STEP; if (state === 'over') break; }
  } else {
    // The party carries on behind the menus.
    time += dt; updateWorld(dt);
    if (state === 'menu') drawPreviews();
    else if (culprit >= 0) drawCulprit();
  }
  render();
}

resize();
checkRotate();
buildMenu();
setupLeaderboardUi();
setMuteIcon();
reset();
if (DEMO) {
  window.__tiers = {
    get state() { return state; }, get score() { return score; }, get tiers() { return tiers; }, get perfects() { return perfects; },
    get stack() { return stack; }, get carrier() { return carrier; }, get culprit() { return culprit; }, get crowd() { return crowd; },
    start, drop, step, droppable,
  };
  start();
}
requestAnimationFrame(frame);
})();
