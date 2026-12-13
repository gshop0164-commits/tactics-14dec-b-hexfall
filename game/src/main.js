// Hexfall Starforge — hex-grid mech tactics on a shattered moon.
// Four mechs against the rogue foundry's drones. Weapons build HEAT: fire too
// often and a mech overheats and shuts down. Set OVERWATCH to reaction-fire at
// anything that moves in range, use craters for cover, and win by destroying
// the drones or capturing all three starforge relays.
// Mouse: click a mech, then a hex or a target. Keys: Tab next mech, O overwatch,
// V vent heat, Space end turn, R restart, H help.
'use strict';

const W = 1280, H = 720;
const COLS = 9, ROWS = 7, SIZE = 47;
const OX = 70, OY = 150;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
let seed = (parseInt(params.get('seed') || '11', 10) || 11) >>> 0;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function ri(a, b) { return a + Math.floor(rnd() * (b - a + 1)); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

// odd-r offset coordinates <-> axial, for hex distance and neighbours.
function toAxial(col, row) { return { q: col - (row - (row & 1)) / 2, r: row }; }
function fromAxial(q, r) { return { col: q + (r - (r & 1)) / 2, row: r }; }
function hexDist(a, b) {
  const A = toAxial(a.x, a.y), B = toAxial(b.x, b.y);
  return (Math.abs(A.q - B.q) + Math.abs(A.r - B.r) + Math.abs(A.q + A.r - B.q - B.r)) / 2;
}
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
function neighbours(x, y) {
  const a = toAxial(x, y), out = [];
  for (const [dq, dr] of DIRS) {
    const c = fromAxial(a.q + dq, a.r + dr);
    if (c.col >= 0 && c.row >= 0 && c.col < COLS && c.row < ROWS) out.push({ x: c.col, y: c.row });
  }
  return out;
}
function hexPx(x, y) {
  return { px: OX + SIZE * Math.sqrt(3) * (x + 0.5 * (y & 1)), py: OY + SIZE * 1.5 * y };
}
function pxToHex(px, py) {
  let best = null, bestD = 1e9;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const p = hexPx(x, y), d = (p.px - px) ** 2 + (p.py - py) ** 2;
    if (d < bestD) { bestD = d; best = { x, y }; }
  }
  return bestD < SIZE * SIZE ? best : null;
}

// Terrain: 0 regolith, 1 crater (cover, cost 2), 2 crystal (blocks), 3 relay.
const MAP = [
  '....R....',
  '.c...##..',
  '...c.....',
  '.R..c..R.',
  '.....c...',
  '..##...c.',
  '....c....',
];
const TCHAR = { '.': 0, c: 1, '#': 2, R: 3 };
const terrain = MAP.map(row => [...row].map(ch => TCHAR[ch]));
const relays = [];
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
  if (terrain[y][x] === 3) relays.push({ x, y, owner: 'none' });
}
function terr(x, y) { return (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? 2 : terrain[y][x]; }

const FRAMES = {
  lancer:  { name: 'Lancer', hp: 42, shield: 14, mov: 4, rng: 4, dmg: 15, heat: 34, color: '#4cc9f0', dark: '#1d5a78', weapon: 'Pulse Lance', ability: 'Dash', abDesc: '+3 move this turn, no heat' },
  bruiser: { name: 'Bruiser', hp: 58, shield: 18, mov: 3, rng: 2, dmg: 20, heat: 30, color: '#f0a44c', dark: '#8a5518', weapon: 'Scatter Cannon', ability: 'Ram', abDesc: 'charge an adjacent foe for 12 and push it' },
  warden:  { name: 'Warden', hp: 38, shield: 22, mov: 3, rng: 5, dmg: 12, heat: 40, color: '#8aff9a', dark: '#2f7d3c', weapon: 'Seeker Missiles', ability: 'Repair', abDesc: 'restore 16 hull to an ally in range 3' },
  arclight:{ name: 'Arclight', hp: 36, shield: 12, mov: 5, rng: 3, dmg: 13, heat: 32, color: '#c99aff', dark: '#5e3a96', weapon: 'Arc Coil', ability: 'EMP Pulse', abDesc: 'stun all foes within 2 hexes' },
  drone:   { name: 'Sentry Drone', hp: 30, shield: 8, mov: 4, rng: 3, dmg: 11, heat: 30, color: '#ff7a6b', dark: '#7d2a20', weapon: 'Needler', ability: '', abDesc: '' },
  heavy:   { name: 'Foundry Heavy', hp: 64, shield: 20, mov: 2, rng: 3, dmg: 17, heat: 36, color: '#e84c6a', dark: '#701c30', weapon: 'Slag Cannon', ability: '', abDesc: '' },
  turret:  { name: 'Relay Turret', hp: 36, shield: 16, mov: 0, rng: 5, dmg: 13, heat: 28, color: '#d98a4a', dark: '#7d4a1e', weapon: 'Longbolt', ability: '', abDesc: '' },
  stinger: { name: 'Stinger', hp: 26, shield: 6, mov: 6, rng: 2, dmg: 13, heat: 26, color: '#ffd76b', dark: '#8a6a18', weapon: 'Venom Spikes', ability: '', abDesc: '' },
};
let nextId = 1;
function makeMech(cls, side, x, y, label) {
  const f = FRAMES[cls], p = hexPx(x, y);
  return { id: nextId++, cls, side, x, y, px: p.px, py: p.py, hp: f.hp, maxHp: f.hp,
    shield: f.shield, maxShield: f.shield, heat: 0, movLeft: f.mov, acted: false,
    overwatch: false, stunned: false, cd: 0, label: label || f.name, alive: true, flash: 0, bob: rnd() * 6.28 };
}

let units = [], selected = null;
let turn = 1, phase = 'title', winner = null;
let log = [], floaters = [], particles = [], beams = [];
let anim = null, banner = null, hover = null, shake = 0, time = 0, showHelp = false;
const stars = [];
for (let i = 0; i < 220; i++) stars.push({ x: rnd() * W, y: rnd() * H, r: rnd() * 1.6 + 0.4, tw: rnd() * 6.28 });

function setup() {
  nextId = 1; units = []; turn = 1; winner = null; log = [];
  floaters = []; particles = []; beams = []; anim = null;
  relays.forEach(r => { r.owner = 'none'; });
  units.push(makeMech('lancer', 'hero', 1, 3, 'VALKYRIE'));
  units.push(makeMech('bruiser', 'hero', 0, 5, 'MAMMOTH'));
  units.push(makeMech('warden', 'hero', 0, 1, 'AEGIS'));
  units.push(makeMech('arclight', 'hero', 2, 6, 'SPARK'));
  units.push(makeMech('heavy', 'foe', 7, 3, 'FOUNDRY-9'));
  units.push(makeMech('drone', 'foe', 6, 1));
  units.push(makeMech('drone', 'foe', 6, 5));
  units.push(makeMech('turret', 'foe', 8, 0));
  units.push(makeMech('stinger', 'foe', 5, 6));
  units.push(makeMech('stinger', 'foe', 8, 6));
  selected = units[0];
  say('Capture the three relays — or scrap every drone.');
}
function say(s) { log.unshift(s); if (log.length > 6) log.pop(); statusEl.textContent = s; }
function unitAt(x, y) { return units.find(u => u.alive && u.x === x && u.y === y) || null; }
function heroes() { return units.filter(u => u.alive && u.side === 'hero'); }
function foes() { return units.filter(u => u.alive && u.side === 'foe'); }
function relaysHeld() { return relays.filter(r => r.owner === 'hero').length; }

function reachable(u) {
  const seen = new Map([[u.x + ',' + u.y, { x: u.x, y: u.y, cost: 0, from: null }]]);
  const queue = [seen.get(u.x + ',' + u.y)];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of neighbours(cur.x, cur.y)) {
      if (terr(n.x, n.y) === 2) continue;
      const occ = unitAt(n.x, n.y);
      if (occ && occ !== u) continue;
      const cost = cur.cost + (terr(n.x, n.y) === 1 ? 2 : 1);
      if (cost > u.movLeft) continue;
      const key = n.x + ',' + n.y;
      if (!seen.has(key) || seen.get(key).cost > cost) {
        const node = { x: n.x, y: n.y, cost, from: cur };
        seen.set(key, node); queue.push(node);
      }
    }
  }
  seen.delete(u.x + ',' + u.y);
  return seen;
}
function pathTo(node) { const p = []; let n = node; while (n) { p.unshift(n); n = n.from; } return p; }
function losBlocked(a, b) {
  // Sample along the line between hex centres; crystals block sight.
  const pa = hexPx(a.x, a.y), pb = hexPx(b.x, b.y);
  for (let i = 1; i < 14; i++) {
    const t = i / 14;
    const h = pxToHex(pa.px + (pb.px - pa.px) * t, pa.py + (pb.py - pa.py) * t);
    if (h && terr(h.x, h.y) === 2 && !(h.x === a.x && h.y === a.y) && !(h.x === b.x && h.y === b.y)) return true;
  }
  return false;
}
function canShoot(a, b) {
  const f = FRAMES[a.cls];
  if (hexDist(a, b) > f.rng || hexDist(a, b) === 0) return false;
  if (a.cls === 'warden') return true; // missiles arc over crystals
  return !losBlocked(a, b);
}
function hitChance(a, b) {
  let ch = 86 - Math.max(0, hexDist(a, b) - 2) * 6;
  if (terr(b.x, b.y) === 1) ch -= 20;
  if (a.overwatch) ch -= 10;
  return clamp(ch, 30, 97);
}

function addFloater(x, y, text, color, big) {
  const p = hexPx(x, y);
  floaters.push({ px: p.px, py: p.py - 40, text, color, life: 1.4, big: !!big });
}
function burst(x, y, color, n, speed) {
  const p = hexPx(x, y);
  for (let i = 0; i < (n || 14); i++) {
    const a = rnd() * 6.283, s = (speed || 100) * (0.3 + rnd());
    particles.push({ px: p.px, py: p.py, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 0.4 + rnd() * 0.6, color, r: 1.6 + rnd() * 2.6 });
  }
}
let audio = null;
function beep(freq, dur, type, vol) {
  try {
    if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.04, audio.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + (dur || 0.12));
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (dur || 0.12));
  } catch (e) { /* optional */ }
}

function damage(target, amount) {
  let left = amount;
  if (target.shield > 0) {
    const absorbed = Math.min(target.shield, left);
    target.shield -= absorbed; left -= absorbed;
    if (absorbed > 0) addFloater(target.x, target.y, 'SHIELD -' + absorbed, '#7ad9ff');
  }
  if (left > 0) {
    target.hp -= left; target.flash = 0.25;
    addFloater(target.x, target.y, '-' + left + ' HULL', target.side === 'hero' ? '#ff7a6b' : '#ffd76b', left >= 14);
  }
  burst(target.x, target.y, '#ffb84c', 12, 110);
  if (target.hp <= 0 && target.alive) {
    target.alive = false; target.hp = 0;
    burst(target.x, target.y, FRAMES[target.cls].color, 36, 170);
    burst(target.x, target.y, '#ffffff', 14, 90);
    addFloater(target.x, target.y, 'DESTROYED', '#ffffff', true);
    say(target.label + ' is scrap!');
    shake = Math.max(shake, 6);
    if (selected === target) selected = heroes()[0] || null;
    checkEnd();
  }
}
function fire(a, b, opts) {
  opts = opts || {};
  const f = FRAMES[a.cls];
  const pa = hexPx(a.x, a.y), pb = hexPx(b.x, b.y);
  beams.push({ x1: pa.px, y1: pa.py - 8, x2: pb.px, y2: pb.py - 8, t: 0, color: f.color });
  beep(a.cls === 'bruiser' || a.cls === 'heavy' ? 110 : 740, 0.14, 'sawtooth', 0.045);
  if (!opts.free) a.heat += f.heat;
  if (rnd() * 100 > hitChance(a, b)) {
    addFloater(b.x, b.y, 'MISS', '#cfd6e4');
    say(a.label + ' misses ' + b.label + '.');
    return;
  }
  const dmg = f.dmg + ri(-3, 3) + (opts.bonus || 0);
  say(a.label + ' hits ' + b.label + ' with ' + f.weapon + '.');
  damage(b, dmg);
  // Scatter Cannon and Slag Cannon splash shrapnel onto adjacent enemies.
  if (a.cls === 'bruiser' || a.cls === 'heavy') {
    for (const u of units) {
      if (u.alive && u.side !== a.side && u !== b && hexDist(u, b) === 1) {
        addFloater(u.x, u.y, 'SPLASH', '#ffb84c');
        damage(u, 5);
      }
    }
  }
  // Arc Coil chains to a neighbour of the target.
  if (a.cls === 'arclight' && b.alive) {
    const chain = units.find(u => u.alive && u.side === 'foe' && u !== b && hexDist(u, b) === 1);
    if (chain) {
      const pc = hexPx(chain.x, chain.y);
      beams.push({ x1: pb.px, y1: pb.py - 8, x2: pc.px, y2: pc.py - 8, t: 0, color: '#c99aff' });
      addFloater(chain.x, chain.y, 'ARC!', '#c99aff');
      damage(chain, 7);
    }
  }
  if (a.heat >= 100 && a.alive) {
    addFloater(a.x, a.y, 'OVERHEAT!', '#ff5a4a', true);
    say(a.label + ' overheats and shuts down next turn!');
    a.stunned = true; a.heat = 55;
  }
}
function checkEnd() {
  if (phase === 'over') return;
  if (foes().length === 0 || relaysHeld() === 3) {
    phase = 'over'; winner = 'hero';
    banner = { text: 'STARFORGE YOURS', sub: relaysHeld() === 3 ? 'All three relays sing in harmony.' : 'The foundry falls silent.', t: 0 };
    beep(523, 0.3, 'triangle', 0.06); setTimeout(() => beep(880, 0.45, 'triangle', 0.06), 180);
  } else if (heroes().length === 0) {
    phase = 'over'; winner = 'foe';
    banner = { text: 'SIGNAL LOST', sub: 'The drones keep the forge.', t: 0 };
    beep(164, 0.5, 'triangle', 0.06);
  }
}
function captureCheck(u) {
  const r = relays.find(r => r.x === u.x && r.y === u.y);
  if (r && r.owner !== u.side) {
    r.owner = u.side;
    addFloater(u.x, u.y, u.side === 'hero' ? 'RELAY CAPTURED' : 'RELAY LOST', u.side === 'hero' ? '#7ad9ff' : '#ff7a6b', true);
    burst(u.x, u.y, '#7ad9ff', 24, 90);
    say(u.label + ' captures a relay (' + relaysHeld() + '/3).');
    beep(990, 0.18, 'sine', 0.05);
    checkEnd();
  }
}

// Overwatch reaction: called as a unit finishes a move.
function overwatchCheck(mover) {
  for (const u of units) {
    if (!u.alive || u.side === mover.side || !u.overwatch || u.stunned) continue;
    if (canShoot(u, mover)) {
      u.overwatch = false;
      addFloater(u.x, u.y, 'OVERWATCH!', '#ffd76b', true);
      fire(u, mover, { free: true });
      if (!mover.alive) break;
    }
  }
}
function moveUnit(u, node, done) {
  const path = pathTo(node);
  u.movLeft -= node.cost;
  anim = { unit: u, path, i: 0, t: 0, done: () => {
    u.x = node.x; u.y = node.y;
    const p = hexPx(node.x, node.y); u.px = p.px; u.py = p.py;
    overwatchCheck(u);
    captureCheck(u);
    if (done) done();
  } };
  u.x = node.x; u.y = node.y;
}
function afterAction(u) {
  u.acted = true;
  const nxt = heroes().find(h => !h.acted || h.movLeft > 0);
  if (phase === 'player' && nxt && u.acted && u.movLeft <= 0) selected = nxt;
}

let abilityMode = false;
function useAbility(u, tx, ty) {
  if (u.cd > 0 || u.acted) return false;
  if (u.cls === 'lancer') {
    u.movLeft += 3; addFloater(u.x, u.y, 'DASH +3', '#4cc9f0', true);
    say('VALKYRIE dashes on thrusters.');
    u.cd = 2; return true; // dash does not spend the action
  }
  if (u.cls === 'bruiser') {
    const t = unitAt(tx, ty);
    if (!t || t.side !== 'foe' || hexDist(u, t) !== 1) return false;
    damage(t, 12); shake = Math.max(shake, 6);
    // Push the target one hex directly away if that hex is free.
    const away = neighbours(t.x, t.y)
      .filter(n => terr(n.x, n.y) !== 2 && !unitAt(n.x, n.y))
      .sort((a, b) => hexDist(b, u) - hexDist(a, u))[0];
    if (t.alive && away && hexDist(away, u) > 1) {
      t.x = away.x; t.y = away.y;
      const p = hexPx(away.x, away.y); t.px = p.px; t.py = p.py;
      addFloater(t.x, t.y, 'PUSHED', '#f0a44c');
    }
    say('MAMMOTH rams ' + t.label + '!');
    u.cd = 2; afterAction(u); return true;
  }
  if (u.cls === 'warden') {
    const t = unitAt(tx, ty);
    if (!t || t.side !== 'hero' || hexDist(u, t) > 3) return false;
    t.hp = Math.min(t.maxHp, t.hp + 16);
    t.shield = Math.min(t.maxShield, t.shield + 6);
    addFloater(t.x, t.y, '+16 HULL', '#8aff9a', true);
    burst(t.x, t.y, '#8aff9a', 16, 60);
    say('AEGIS repairs ' + t.label + '.');
    u.cd = 2; afterAction(u); return true;
  }
  if (u.cls === 'arclight') {
    let hit = 0;
    for (const f of foes()) if (hexDist(u, f) <= 2) { f.stunned = true; addFloater(f.x, f.y, 'STUNNED', '#c99aff', true); hit++; }
    burst(u.x, u.y, '#c99aff', 34, 150); shake = Math.max(shake, 4);
    say(hit ? 'SPARK\'s EMP stuns ' + hit + ' drone(s)!' : 'SPARK\'s EMP crackles over empty regolith.');
    beep(1400, 0.2, 'sawtooth', 0.04);
    u.cd = 3; afterAction(u); return true;
  }
  return false;
}

// ---- enemy AI ------------------------------------------------------------
function aiTakeTurn(done) {
  const queue = foes().slice();
  const step = () => {
    if (phase === 'over') { done(); return; }
    const u = queue.shift();
    if (!u) { done(); return; }
    if (!u.alive) { step(); return; }
    if (u.stunned) {
      u.stunned = false; u.heat = Math.max(0, u.heat - 40);
      addFloater(u.x, u.y, 'REBOOTING', '#cfd6e4');
      setTimeout(step, 420); return;
    }
    u.movLeft = FRAMES[u.cls].mov; u.acted = false; u.overwatch = false;
    const act = () => {
      if (!u.alive || phase === 'over') { setTimeout(step, 160); return; }
      // Recapture a relay it is standing on, else hunt.
      captureCheck(u);
      const targets = heroes().slice().sort((a, b) => (a.hp + a.shield + hexDist(u, a) * 6) - (b.hp + b.shield + hexDist(u, b) * 6));
      const inRange = targets.filter(t => canShoot(u, t));
      if (inRange.length && !u.acted && u.heat < 70) {
        fire(u, inRange[0], {});
        u.acted = true;
        setTimeout(act, 520); return;
      }
      if (u.movLeft > 0 && targets.length) {
        const target = targets[0];
        // Prefer heading for a hero-held relay when close, else the weakest mech.
        const relayGoal = relays.filter(r => r.owner === 'hero')
          .sort((a, b) => hexDist(u, a) - hexDist(u, b))[0];
        const goal = (relayGoal && hexDist(u, relayGoal) <= 4) ? relayGoal : target;
        const reach = reachable(u);
        let best = null, bestScore = 1e9;
        reach.forEach(node => {
          const d = hexDist(node, goal);
          const want = FRAMES[u.cls].rng > 2 ? Math.abs(d - FRAMES[u.cls].rng) : d;
          let score = want * 10 + node.cost;
          if (terr(node.x, node.y) === 1) score -= 7;
          if (terr(node.x, node.y) === 3) score -= 12;
          if (score < bestScore) { bestScore = score; best = node; }
        });
        if (best) { moveUnit(u, best, () => setTimeout(act, 240)); return; }
        u.movLeft = 0;
      }
      if (!u.acted) {
        // Nothing to shoot: overwatch if cool, vent if hot.
        if (u.heat >= 70) { u.heat = Math.max(0, u.heat - 45); addFloater(u.x, u.y, 'VENTING', '#7ad9ff'); }
        else { u.overwatch = true; addFloater(u.x, u.y, 'OVERWATCH', '#ffd76b'); }
        u.acted = true;
      }
      setTimeout(step, 300);
    };
    act();
  };
  step();
}
function startPlayerTurn() {
  turn++;
  for (const h of heroes()) {
    h.heat = Math.max(0, h.heat - 28);
    h.shield = Math.min(h.maxShield, h.shield + 5);
    if (h.cd > 0) h.cd--;
    if (h.stunned) { h.stunned = false; h.movLeft = 0; h.acted = true; addFloater(h.x, h.y, 'REBOOTED', '#cfd6e4'); }
    else { h.movLeft = FRAMES[h.cls].mov; h.acted = false; }
    h.overwatch = false;
    captureCheck(h);
  }
  for (const f of foes()) { f.heat = Math.max(0, f.heat - 28); f.shield = Math.min(f.maxShield, f.shield + 5); }
  phase = 'player';
  selected = heroes().find(h => !h.acted) || heroes()[0] || null;
  abilityMode = false;
  banner = { text: 'TURN ' + turn, sub: 'Relays held: ' + relaysHeld() + '/3', t: 0, small: true };
  say('Turn ' + turn + '. Relays held: ' + relaysHeld() + '/3.');
}
function endPlayerTurn() {
  if (phase !== 'player' || anim) return;
  heroes().forEach(h => captureCheck(h));
  if (phase === 'over') return;
  phase = 'enemy'; selected = null; abilityMode = false;
  banner = { text: 'DRONE TURN', sub: '', t: 0, small: true };
  setTimeout(() => aiTakeTurn(() => { if (phase !== 'over') startPlayerTurn(); }), 650);
}

// ---- input ---------------------------------------------------------------
const BUTTONS = [
  { id: 'ability', x: 828, y: 548, w: 196, h: 44, label: () => selected ? FRAMES[selected.cls].ability + (selected.cd > 0 ? ' (' + selected.cd + ')' : '') : 'Ability' },
  { id: 'overwatch', x: 1032, y: 548, w: 108, h: 44, label: () => 'Overwatch' },
  { id: 'vent', x: 1148, y: 548, w: 108, h: 44, label: () => 'Vent' },
  { id: 'end', x: 828, y: 602, w: 428, h: 50, label: () => 'END TURN  (Space)' },
];
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height };
}
canvas.addEventListener('mousemove', e => {
  const p = canvasPos(e);
  hover = pxToHex(p.x, p.y);
});
canvas.addEventListener('click', e => {
  const p = canvasPos(e);
  if (phase === 'title') { phase = 'player'; banner = { text: 'TURN 1', sub: 'Capture the relays or scrap the drones.', t: 0, small: true }; return; }
  if (phase === 'over') { setup(); phase = 'player'; return; }
  if (showHelp) { showHelp = false; return; }
  for (const b of BUTTONS) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      if (b.id === 'end') endPlayerTurn();
      else if (selected && phase === 'player' && !selected.acted) {
        if (b.id === 'overwatch') { selected.overwatch = true; addFloater(selected.x, selected.y, 'OVERWATCH', '#ffd76b'); say(selected.label + ' watches for movement.'); afterAction(selected); }
        else if (b.id === 'vent') { selected.heat = Math.max(0, selected.heat - 50); addFloater(selected.x, selected.y, 'VENTED', '#7ad9ff'); say(selected.label + ' vents heat.'); afterAction(selected); }
        else if (b.id === 'ability') {
          if (selected.cls === 'lancer' || selected.cls === 'arclight') useAbility(selected, selected.x, selected.y);
          else abilityMode = !abilityMode;
        }
      }
      return;
    }
  }
  if (phase !== 'player' || anim) return;
  const h = pxToHex(p.x, p.y);
  if (!h) return;
  const clicked = unitAt(h.x, h.y);
  if (abilityMode && selected) {
    if (useAbility(selected, h.x, h.y)) { abilityMode = false; return; }
    abilityMode = false;
  }
  if (clicked && clicked.side === 'hero') { selected = clicked; beep(600, 0.05, 'sine', 0.02); return; }
  if (!selected) return;
  if (clicked && clicked.side === 'foe') {
    if (selected.acted) { addFloater(h.x, h.y, 'ALREADY ACTED', '#cfd6e4'); return; }
    if (selected.heat + FRAMES[selected.cls].heat > 115) { addFloater(selected.x, selected.y, 'TOO HOT — VENT!', '#ff5a4a', true); return; }
    if (canShoot(selected, clicked)) { fire(selected, clicked, {}); afterAction(selected); }
    else { addFloater(h.x, h.y, hexDist(selected, clicked) > FRAMES[selected.cls].rng ? 'OUT OF RANGE' : 'NO LINE OF SIGHT', '#cfd6e4'); }
    return;
  }
  if (selected.movLeft > 0) {
    const node = reachable(selected).get(h.x + ',' + h.y);
    if (node) moveUnit(selected, node, null);
  }
});
window.addEventListener('keydown', e => {
  if (e.code === 'Space') { e.preventDefault(); if (phase === 'title') phase = 'player'; else endPlayerTurn(); }
  else if (e.key === 'Tab') {
    e.preventDefault();
    const hs = heroes().filter(h => !h.acted || h.movLeft > 0);
    if (hs.length) selected = hs[(hs.indexOf(selected) + 1) % hs.length];
  }
  else if (e.key === 'Escape') { abilityMode = false; showHelp = false; }
  else if (e.key === 'r' || e.key === 'R') { setup(); phase = 'player'; }
  else if (e.key === 'h' || e.key === 'H') showHelp = !showHelp;
  else if ((e.key === 'o' || e.key === 'O') && selected && phase === 'player' && !selected.acted) {
    selected.overwatch = true; addFloater(selected.x, selected.y, 'OVERWATCH', '#ffd76b'); afterAction(selected);
  }
  else if ((e.key === 'v' || e.key === 'V') && selected && phase === 'player' && !selected.acted) {
    selected.heat = Math.max(0, selected.heat - 50); addFloater(selected.x, selected.y, 'VENTED', '#7ad9ff'); afterAction(selected);
  }
});

// ---- drawing -------------------------------------------------------------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function hexPath(px, py, size) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const x = px + size * Math.cos(a), y = py + size * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}
function drawBoard() {
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const p = hexPx(x, y), t = terrain[y][x];
    const shade = ((x * 7 + y * 13) % 5) / 5;
    let fill = 'rgb(' + (44 + shade * 14) + ',' + (50 + shade * 14) + ',' + (72 + shade * 18) + ')';
    if (t === 1) fill = '#3a3f58';
    if (t === 3) fill = '#173a4d';
    hexPath(p.px, p.py, SIZE - 2);
    ctx.fillStyle = fill; ctx.fill();
    ctx.strokeStyle = 'rgba(140,180,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (t === 1) { // crater rings
      ctx.strokeStyle = 'rgba(200,210,240,0.4)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(p.px, p.py + 4, 26, 15, 0, 0, 6.29); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(p.px, p.py + 4, 15, 8, 0, 0, 6.29); ctx.stroke();
      ctx.fillStyle = '#aebadd'; ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'center';
      ctx.fillText('COVER', p.px, p.py + 34);
    }
    if (t === 2) { // crystal spires
      for (const [ox, hh, w] of [[-14, 34, 11], [2, 48, 14], [16, 28, 10]]) {
        const g = ctx.createLinearGradient(p.px + ox, p.py - hh, p.px + ox, p.py + 16);
        g.addColorStop(0, '#bfe9ff'); g.addColorStop(1, '#3a7ab8');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(p.px + ox, p.py - hh); ctx.lineTo(p.px + ox - w / 2, p.py + 16); ctx.lineTo(p.px + ox + w / 2, p.py + 16);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(220,245,255,0.7)'; ctx.lineWidth = 1; ctx.stroke();
      }
    }
    if (t === 3) { // relay pylon
      const relay = relays.find(r => r.x === x && r.y === y);
      const col = relay.owner === 'hero' ? '#4cc9f0' : relay.owner === 'foe' ? '#ff7a6b' : '#ffd76b';
      const pulse = 0.6 + Math.sin(time * 3 + x) * 0.4;
      ctx.strokeStyle = col; ctx.globalAlpha = pulse; ctx.lineWidth = 2.5;
      hexPath(p.px, p.py, SIZE - 7); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.fillStyle = '#22304d'; rr(p.px - 7, p.py - 6, 14, 26, 3); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 2; rr(p.px - 7, p.py - 6, 14, 26, 3); ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.px, p.py - 16 - Math.sin(time * 2.4 + x * 2) * 3, 7, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(p.px - 2, p.py - 19 - Math.sin(time * 2.4 + x * 2) * 3, 2.4, 0, 6.29); ctx.fill();
      ctx.fillStyle = col; ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'center';
      ctx.fillText('RELAY', p.px, p.py + 36);
    }
  }
}
function drawHighlights() {
  if (phase !== 'player' || !selected || !selected.alive || anim) return;
  if (selected.movLeft > 0 && !abilityMode) {
    reachable(selected).forEach(node => {
      const p = hexPx(node.x, node.y);
      hexPath(p.px, p.py, SIZE - 5);
      ctx.fillStyle = 'rgba(76,201,240,0.20)'; ctx.fill();
      ctx.strokeStyle = 'rgba(140,225,255,0.75)'; ctx.lineWidth = 2; ctx.stroke();
    });
  }
  if (!selected.acted) {
    for (const f of foes()) {
      if (canShoot(selected, f)) {
        const p = hexPx(f.x, f.y);
        ctx.strokeStyle = '#ff5a4a'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(p.px, p.py, 34 + Math.sin(time * 5) * 2, 0, 6.29); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Verdana'; ctx.textAlign = 'center';
        ctx.fillText(hitChance(selected, f) + '%', p.px, p.py - 46);
      }
    }
  }
  if (hover) {
    const p = hexPx(hover.x, hover.y);
    hexPath(p.px, p.py, SIZE - 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  }
}
function drawMech(u) {
  const f = FRAMES[u.cls];
  const px = u.px, py = u.py + Math.sin(time * 2 + u.bob) * 1.6;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.beginPath(); ctx.ellipse(px, u.py + 30, 27, 9, 0, 0, 6.29); ctx.fill();
  if (selected === u && phase === 'player') {
    ctx.strokeStyle = '#ffd76b'; ctx.lineWidth = 3;
    hexPath(px, u.py, SIZE - 4); ctx.stroke();
  }
  const spent = u.side === 'hero' && phase === 'player' && u.acted && u.movLeft <= 0;
  ctx.globalAlpha = spent ? 0.55 : 1;
  // legs / hover base
  ctx.strokeStyle = f.dark; ctx.lineWidth = 6; ctx.lineCap = 'round';
  if (u.cls === 'turret') {
    ctx.fillStyle = f.dark; rr(px - 20, py + 8, 40, 20, 5); ctx.fill();
  } else if (u.side === 'foe' && (u.cls === 'drone' || u.cls === 'stinger')) {
    ctx.strokeStyle = f.color; ctx.lineWidth = 3;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(px + s * 12, py - 14);
      ctx.lineTo(px + s * 30, py - 22 + Math.sin(time * 26 + u.bob) * 3); ctx.stroke();
    }
  } else {
    ctx.beginPath(); ctx.moveTo(px - 8, py + 12); ctx.lineTo(px - 16, py + 30); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(px + 8, py + 12); ctx.lineTo(px + 16, py + 30); ctx.stroke();
  }
  // torso
  const g = ctx.createLinearGradient(px, py - 26, px, py + 18);
  g.addColorStop(0, f.color); g.addColorStop(1, f.dark);
  ctx.fillStyle = u.flash > 0 ? '#ffffff' : g;
  rr(px - 21, py - 24, 42, 40, 9); ctx.fill();
  ctx.strokeStyle = u.side === 'hero' ? '#dff4ff' : '#2a0d0d'; ctx.lineWidth = 2.5;
  rr(px - 21, py - 24, 42, 40, 9); ctx.stroke();
  // cockpit eye
  ctx.fillStyle = '#0a1220'; rr(px - 13, py - 18, 26, 12, 5); ctx.fill();
  ctx.fillStyle = u.side === 'hero' ? '#7ad9ff' : '#ff5a4a';
  ctx.beginPath(); ctx.arc(px + (u.side === 'hero' ? 4 : -4), py - 12, 4, 0, 6.29); ctx.fill();
  // weapon arm
  ctx.strokeStyle = f.dark; ctx.lineWidth = 7;
  const dir = u.side === 'hero' ? 1 : -1;
  ctx.beginPath(); ctx.moveTo(px + dir * 18, py - 8); ctx.lineTo(px + dir * 34, py - 2); ctx.stroke();
  ctx.fillStyle = '#dfe9f5'; rr(px + dir * 32 - 3, py - 7, dir > 0 ? 14 : 14, 7, 2); ctx.fill();
  // heat glow
  if (u.heat > 55) {
    ctx.globalAlpha = (u.heat - 55) / 45 * (0.5 + Math.sin(time * 9) * 0.25);
    ctx.fillStyle = '#ff6a2a';
    ctx.beginPath(); ctx.arc(px, py - 2, 17, 0, 6.29); ctx.fill();
    ctx.globalAlpha = spent ? 0.55 : 1;
  }
  if (u.overwatch) {
    ctx.fillStyle = '#ffd76b'; ctx.font = 'bold 15px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('◎', px, py - 36);
  }
  if (u.stunned) {
    ctx.fillStyle = '#c99aff'; ctx.font = 'bold 13px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('STUNNED', px, py - 36);
  }
  ctx.globalAlpha = 1;
  // shield + hull + heat bars
  const bw = 56;
  ctx.fillStyle = 'rgba(5,8,16,0.75)'; rr(px - bw / 2, u.py + 36, bw, 15, 3); ctx.fill();
  ctx.fillStyle = '#4cc9f0';
  if (u.shield > 0) { rr(px - bw / 2 + 1, u.py + 37, (bw - 2) * u.shield / u.maxShield, 4, 2); ctx.fill(); }
  const frac = u.hp / u.maxHp;
  ctx.fillStyle = frac > 0.5 ? '#6fe86f' : frac > 0.25 ? '#ffc84c' : '#ff5a4a';
  if (frac > 0) { rr(px - bw / 2 + 1, u.py + 42, (bw - 2) * frac, 5, 2); ctx.fill(); }
  ctx.fillStyle = u.heat > 75 ? '#ff5a4a' : '#ff9a3c';
  if (u.heat > 0) { rr(px - bw / 2 + 1, u.py + 48, (bw - 2) * clamp(u.heat, 0, 100) / 100, 3, 1); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'center';
  ctx.fillText(u.hp, px, u.py + 66);
}
function drawPanel() {
  const x = 812;
  const g = ctx.createLinearGradient(x, 0, W, 0);
  g.addColorStop(0, '#101a30'); g.addColorStop(1, '#0a0f1e');
  ctx.fillStyle = g; ctx.fillRect(x, 0, W - x, H);
  ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = '#7ad9ff'; ctx.font = 'bold 30px Verdana';
  ctx.fillText('HEXFALL', x + 16, 44);
  ctx.fillStyle = '#4cc9f0'; ctx.font = 'italic 15px Verdana';
  ctx.fillText('starforge relays · heat · overwatch', x + 16, 68);
  ctx.fillStyle = '#eaf6ff'; ctx.font = 'bold 17px Verdana';
  ctx.fillText('Turn ' + turn + '  ·  Relays ' + relaysHeld() + '/3  ·  Drones ' + foes().length, x + 16, 98);
  // relay pips
  relays.forEach((r, i) => {
    ctx.fillStyle = r.owner === 'hero' ? '#4cc9f0' : r.owner === 'foe' ? '#ff7a6b' : '#3a4a6a';
    ctx.beginPath(); ctx.arc(x + 28 + i * 34, 124, 11, 0, 6.29); ctx.fill();
    ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 1.5; ctx.stroke();
  });
  ctx.fillStyle = '#8aa4c8'; ctx.font = '13px Verdana';
  ctx.fillText('stand on a relay to capture it', x + 140, 129);
  const u = selected && selected.alive ? selected : (hover ? unitAt(hover.x, hover.y) : null);
  ctx.fillStyle = 'rgba(76,201,240,0.08)'; rr(x + 16, 146, 436, 168, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(76,201,240,0.55)'; ctx.lineWidth = 1; rr(x + 16, 146, 436, 168, 10); ctx.stroke();
  if (u) {
    const f = FRAMES[u.cls];
    ctx.fillStyle = f.color; rr(x + 32, 162, 40, 40, 8); ctx.fill();
    ctx.fillStyle = '#0a1220'; ctx.font = 'bold 19px Verdana'; ctx.textAlign = 'center';
    ctx.fillText(u.label[0], x + 52, 189); ctx.textAlign = 'left';
    ctx.fillStyle = '#eaf6ff'; ctx.font = 'bold 22px Verdana';
    ctx.fillText(u.label, x + 86, 182);
    ctx.fillStyle = '#8aa4c8'; ctx.font = '14px Verdana';
    ctx.fillText(f.name + ' · ' + f.weapon, x + 86, 203);
    ctx.fillStyle = '#dff4ff'; ctx.font = '15px Verdana';
    ctx.fillText('Hull ' + u.hp + '/' + u.maxHp + '   Shield ' + u.shield + '/' + u.maxShield + '   Move ' + u.movLeft + '/' + f.mov, x + 32, 232);
    ctx.fillText('Range ' + f.rng + '   Damage ' + f.dmg + '   Heat/shot +' + f.heat, x + 32, 256);
    // heat gauge
    ctx.fillStyle = '#8aa4c8'; ctx.font = 'bold 12px Verdana'; ctx.fillText('HEAT', x + 32, 282);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; rr(x + 86, 271, 300, 13, 4); ctx.fill();
    const hg = ctx.createLinearGradient(x + 86, 0, x + 386, 0);
    hg.addColorStop(0, '#ffc84c'); hg.addColorStop(0.7, '#ff8a3c'); hg.addColorStop(1, '#ff3c2a');
    ctx.fillStyle = hg;
    if (u.heat > 0) { rr(x + 86, 271, 300 * clamp(u.heat, 0, 100) / 100, 13, 4); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Verdana';
    ctx.fillText(Math.round(u.heat) + (u.heat >= 100 ? ' OVERHEAT' : ''), x + 392, 282);
    if (f.ability) {
      ctx.fillStyle = abilityMode ? '#ffb84c' : '#7ad9ff'; ctx.font = 'bold 15px Verdana';
      ctx.fillText(f.ability + (u.cd > 0 ? ' (' + u.cd + ')' : '') + ': ' + f.abDesc, x + 32, 306);
    }
  } else {
    ctx.fillStyle = '#8aa4c8'; ctx.font = '16px Verdana';
    ctx.fillText(phase === 'enemy' ? 'Drones on the move…' : 'Select a mech.', x + 32, 200);
  }
  ctx.fillStyle = '#8aa4c8'; ctx.font = 'bold 12px Verdana';
  ctx.fillText('FIELD MANUAL', x + 16, 344);
  ctx.fillStyle = '#cfe4f8'; ctx.font = '14px Verdana';
  ctx.fillText('Crater: cover (-20% to be hit), cost 2 · Crystal blocks sight', x + 16, 366);
  ctx.fillText('Heat: firing adds heat, -28/turn, 100 = shutdown. Vent: -50', x + 16, 388);
  ctx.fillText('Overwatch: reaction-fire at the first mover in range', x + 16, 410);
  ctx.fillText('Shields regenerate +5/turn · missiles arc over crystals', x + 16, 432);
  ctx.fillStyle = '#8aa4c8'; ctx.font = 'bold 12px Verdana';
  ctx.fillText('COMBAT LOG', x + 16, 462);
  ctx.font = '14px Verdana';
  log.slice(0, 5).forEach((s, i) => {
    ctx.fillStyle = i === 0 ? '#eaf6ff' : 'rgba(207,228,248,' + (0.75 - i * 0.13) + ')';
    ctx.fillText(s, x + 16, 484 + i * 20);
  });
  for (const b of BUTTONS) {
    const active = b.id === 'ability' && abilityMode;
    const disabled = phase !== 'player';
    ctx.fillStyle = disabled ? '#1c2740' : active ? '#8a5518' : b.id === 'end' ? '#155a78' : '#1d3350';
    rr(b.x, b.y, b.w, b.h, 9); ctx.fill();
    ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 2; rr(b.x, b.y, b.w, b.h, 9); ctx.stroke();
    ctx.fillStyle = disabled ? '#5a6d8d' : '#eaf6ff';
    ctx.font = 'bold ' + (b.id === 'end' ? 19 : 15) + 'px Verdana'; ctx.textAlign = 'center';
    ctx.fillText(b.label(), b.x + b.w / 2, b.y + b.h / 2 + 6); ctx.textAlign = 'left';
  }
  ctx.fillStyle = '#5a6d8d'; ctx.font = '13px Verdana';
  ctx.fillText('Tab next mech · O overwatch · V vent · H help · R restart', x + 16, 688);
}
function drawTopBar() {
  ctx.fillStyle = 'rgba(10,15,30,0.92)'; ctx.fillRect(0, 0, 812, 76);
  ctx.fillStyle = '#7ad9ff'; ctx.font = 'bold 26px Verdana'; ctx.textAlign = 'left';
  ctx.fillText('HEXFALL STARFORGE', 20, 36);
  ctx.fillStyle = '#cfe4f8'; ctx.font = '15px Verdana';
  const msg = phase === 'title' ? 'Click to drop onto the moon'
    : phase === 'enemy' ? 'Drone turn — overwatch, hold!'
    : phase === 'over' ? 'Click to play again.'
    : abilityMode && selected ? 'Choose a target for ' + FRAMES[selected.cls].ability + ' (Esc cancels)'
    : selected ? selected.label + ': click a hex to move, a red-ringed drone to fire. Watch the heat!'
    : 'Select a mech.';
  ctx.fillText(msg, 20, 62);
  ctx.textAlign = 'right'; ctx.fillStyle = '#ffd76b'; ctx.font = 'bold 17px Verdana';
  ctx.fillText('TURN ' + turn, 792, 36); ctx.textAlign = 'left';
}
function drawOverlay() {
  if (phase === 'title') {
    ctx.fillStyle = 'rgba(6,10,22,0.55)'; ctx.fillRect(0, 76, 812, H - 76);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7ad9ff'; ctx.font = 'bold 66px Verdana';
    ctx.shadowColor = '#4cc9f0'; ctx.shadowBlur = 24;
    ctx.fillText('HEXFALL', 406, 300);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#dff4ff'; ctx.font = 'italic 22px Verdana';
    ctx.fillText('four mechs · three relays · one rogue foundry', 406, 340);
    ctx.font = 'bold 20px Verdana';
    if (Math.sin(time * 3) > -0.3) ctx.fillText('— click to drop —', 406, 412);
    ctx.font = '15px Verdana'; ctx.fillStyle = '#cfe4f8';
    ctx.fillText('Weapons build heat. Overwatch punishes movement.', 406, 454);
    ctx.fillText('Capture all three relays, or scrap every drone.', 406, 478);
    ctx.textAlign = 'left';
  }
  if (showHelp) {
    ctx.fillStyle = 'rgba(6,10,22,0.92)'; rr(100, 120, 640, 440, 14); ctx.fill();
    ctx.strokeStyle = '#4cc9f0'; ctx.lineWidth = 2; rr(100, 120, 640, 440, 14); ctx.stroke();
    ctx.fillStyle = '#7ad9ff'; ctx.font = 'bold 28px Verdana'; ctx.fillText('Field manual', 140, 172);
    ctx.fillStyle = '#dff4ff'; ctx.font = '16px Verdana';
    const lines = [
      'Click a mech, then a highlighted hex to move (move points,',
      'craters cost 2) or a red-ringed drone to fire (one action).',
      'Firing adds heat; heat falls 28 per turn. At 100 a mech',
      'overheats and loses its next turn. Vent sheds 50 heat.',
      'Overwatch spends the action to reaction-fire at the first',
      'enemy that moves into range and line of sight.',
      'Craters give cover. Crystals block movement and sight —',
      'except AEGIS\'s missiles, which arc over them.',
      'Stand on a relay to capture it. Hold all three to win,',
      'or destroy every drone. Drones can recapture relays.',
      'Abilities: Dash, Ram (push), Repair, EMP (stun).',
      'Keys: Tab · O overwatch · V vent · Space end · R restart',
    ];
    lines.forEach((s, i) => ctx.fillText(s, 140, 212 + i * 27));
  }
  if (banner && phase !== 'title') {
    const t = banner.t;
    const alpha = banner.small ? clamp(Math.min(t * 4, (1.6 - t) * 2), 0, 1) : clamp(t * 2, 0, 1);
    if (alpha > 0) {
      ctx.globalAlpha = alpha;
      if (!banner.small) { ctx.fillStyle = 'rgba(6,10,22,0.62)'; ctx.fillRect(0, 76, 812, H - 76); }
      ctx.textAlign = 'center';
      ctx.fillStyle = winner === 'foe' && !banner.small ? '#ff8a70' : '#7ad9ff';
      ctx.font = 'bold ' + (banner.small ? 42 : 62) + 'px Verdana';
      ctx.shadowColor = '#000'; ctx.shadowBlur = 16;
      ctx.fillText(banner.text, 406, banner.small ? 380 : 350);
      ctx.shadowBlur = 0;
      if (banner.sub) { ctx.fillStyle = '#dff4ff'; ctx.font = 'italic 20px Verdana'; ctx.fillText(banner.sub, 406, (banner.small ? 380 : 350) + 40); }
      if (!banner.small) { ctx.fillStyle = '#cfe4f8'; ctx.font = '16px Verdana'; ctx.fillText('Turns: ' + turn + ' · Relays: ' + relaysHeld() + '/3 — click to play again', 406, 460); }
      ctx.textAlign = 'left'; ctx.globalAlpha = 1;
    }
  }
}
function draw() {
  ctx.save();
  if (shake > 0.2) ctx.translate((rnd() - 0.5) * shake, (rnd() - 0.5) * shake);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0d1526'); bg.addColorStop(1, '#070b16');
  ctx.fillStyle = bg; ctx.fillRect(-10, -10, W + 20, H + 20);
  for (const s of stars) {
    ctx.globalAlpha = 0.35 + Math.sin(time * 1.5 + s.tw) * 0.3;
    ctx.fillStyle = '#cfe4ff';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // planet on the horizon
  const pg = ctx.createRadialGradient(690, 60, 10, 690, 60, 130);
  pg.addColorStop(0, 'rgba(140,190,255,0.5)'); pg.addColorStop(1, 'rgba(140,190,255,0)');
  ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(690, 60, 130, 0, 6.29); ctx.fill();
  drawBoard();
  drawHighlights();
  units.filter(u => u.alive).slice().sort((a, b) => a.py - b.py).forEach(drawMech);
  for (const b of beams) {
    ctx.globalAlpha = clamp(1 - b.t, 0, 1);
    ctx.strokeStyle = b.color; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(b.x1, b.y1); ctx.lineTo(b.x2, b.y2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  for (const pt of particles) {
    ctx.globalAlpha = clamp(pt.life, 0, 1); ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.px, pt.py, pt.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'center';
  for (const f of floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1);
    ctx.font = 'bold ' + (f.big ? 22 : 16) + 'px Verdana';
    ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 4;
    ctx.strokeText(f.text, f.px, f.py);
    ctx.fillStyle = f.color; ctx.fillText(f.text, f.px, f.py);
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
  ctx.restore();
  drawTopBar();
  drawPanel();
  drawOverlay();
}
function update(dt) {
  time += dt;
  shake = Math.max(0, shake - dt * 22);
  if (banner) banner.t += dt;
  for (const u of units) if (u.flash > 0) u.flash -= dt;
  floaters = floaters.filter(f => (f.life -= dt) > 0);
  floaters.forEach(f => { f.py -= dt * 32; });
  particles = particles.filter(p => (p.life -= dt) > 0);
  particles.forEach(p => { p.px += p.vx * dt; p.py += p.vy * dt; p.vy += 200 * dt; });
  beams = beams.filter(b => (b.t += dt * 3.2) < 1);
  if (anim) {
    anim.t += dt * 4.6;
    const path = anim.path;
    const idx = Math.min(path.length - 2, Math.floor(anim.t));
    const frac = clamp(anim.t - idx, 0, 1);
    if (path.length >= 2 && idx >= 0) {
      const a = hexPx(path[idx].x, path[idx].y), b = hexPx(path[idx + 1].x, path[idx + 1].y);
      anim.unit.px = a.px + (b.px - a.px) * frac;
      anim.unit.py = a.py + (b.py - a.py) * frac - Math.sin(frac * Math.PI) * 8;
    }
    if (anim.t >= path.length - 1) {
      const done = anim.done; anim = null; if (done) done();
    }
  }
}
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr); canvas.height = Math.floor(innerHeight * dpr);
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
window.addEventListener('resize', resize);
resize();

function stageShot(name) {
  setup();
  phase = 'player';
  const byLabel = l => units.find(u => u.label === l);
  const move = (l, x, y, hp, heat) => {
    const u = byLabel(l); u.x = x; u.y = y;
    const p = hexPx(x, y); u.px = p.px; u.py = p.py;
    if (hp) u.hp = hp; if (heat) u.heat = heat;
    return u;
  };
  if (name === 'play') {
    turn = 2;
    move('VALKYRIE', 2, 3, 42, 34); move('MAMMOTH', 1, 4);
    move('SPARK', 3, 5, 36, 0);
    const d = units.filter(u => u.cls === 'drone')[0]; d.x = 5; d.y = 2;
    const p = hexPx(5, 2); d.px = p.px; d.py = p.py; d.hp = 19;
    relays[1].owner = 'hero';
    selected = byLabel('VALKYRIE');
    say('Turn 2. Relays held: 1/3.');
  } else if (name === 'end') {
    turn = 7;
    units.forEach(u => { if (u.side === 'foe') u.alive = false; });
    relays.forEach(r => { r.owner = 'hero'; });
    move('VALKYRIE', 4, 0, 28, 40); move('AEGIS', 1, 3, 38, 0);
    move('MAMMOTH', 4, 3, 34, 30); move('SPARK', 7, 3, 22, 64);
    phase = 'over'; winner = 'hero';
    banner = { text: 'STARFORGE YOURS', sub: 'All three relays sing in harmony.', t: 1 };
    say('The last relay locks to your frequency.');
  } else { // cover: mid-battle, overwatch set, heat climbing
    turn = 4;
    relays[1].owner = 'hero';
    move('VALKYRIE', 3, 3, 33, 68);
    move('MAMMOTH', 2, 4, 47, 30);
    move('AEGIS', 1, 3, 38, 40);
    move('SPARK', 4, 5, 29, 32);
    move('FOUNDRY-9', 6, 3, 41, 36);
    const d1 = units.filter(u => u.cls === 'drone')[0];
    d1.x = 5; d1.y = 2; let p = hexPx(5, 2); d1.px = p.px; d1.py = p.py; d1.hp = 18;
    const d2 = units.filter(u => u.cls === 'drone')[1];
    d2.x = 6; d2.y = 5; p = hexPx(6, 5); d2.px = p.px; d2.py = p.py; d2.hp = 30;
    const s1 = units.filter(u => u.cls === 'stinger')[0];
    s1.x = 5; s1.y = 4; p = hexPx(5, 4); s1.px = p.px; s1.py = p.py; s1.hp = 13;
    byLabel('AEGIS').overwatch = true;
    selected = byLabel('VALKYRIE');
    hover = { x: 5, y: 3 };
    const pa = hexPx(3, 3), pb = hexPx(6, 3);
    beams.push({ x1: pa.px, y1: pa.py - 8, x2: pb.px, y2: pb.py - 8, t: 0.25, color: '#4cc9f0' });
    addFloater(6, 3, '-15 HULL', '#ffd76b', true);
    burst(6, 3, '#ffb84c', 20, 120);
    say('VALKYRIE hits FOUNDRY-9 with Pulse Lance.');
    log.push('SPARK\'s arc chains to the Stinger.');
    log.push('AEGIS captures a relay (1/3).');
  }
}
if (SHOT) stageShot(SHOT); else { setup(); phase = 'title'; }
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt); draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
