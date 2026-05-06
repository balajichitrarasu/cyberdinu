/* ═══════════════════════════════════════════
   CYBERDINU — game.js
   Dark Cyberpunk Snake | Balaji Chitrarasu
═══════════════════════════════════════════ */

'use strict';

// ── Constants ────────────────────────────────────────────────
const CELL      = 20;
const COLS      = 25;
const ROWS      = 25;
const W         = COLS * CELL;
const H         = ROWS * CELL;

// Food types: [id, color, glow, points, label, chance, size_mult]
const FOOD_TYPES = [
  { id:'normal', color:'#00ffe7', glow:'#00ffe7', pts:1,  label:'+1',  weight:60, r:0.35, shape:'circle' },
  { id:'bonus',  color:'#ffea00', glow:'#ffea00', pts:3,  label:'+3',  weight:25, r:0.38, shape:'diamond' },
  { id:'rare',   color:'#ff00aa', glow:'#ff00aa', pts:5,  label:'+5',  weight:12, r:0.4,  shape:'star' },
  { id:'mega',   color:'#39ff14', glow:'#39ff14', pts:10, label:'+10', weight:3,  r:0.45, shape:'pulse' },
];

const POWERUP_TYPES = [
  { id:'speed',  icon:'⚡', color:'#ffea00', label:'SPEED BOOST',  duration:5000 },
  { id:'slow',   icon:'🌀', color:'#00ffe7', label:'SLOW MOTION',  duration:7000 },
  { id:'shield', icon:'🛡', color:'#39ff14', label:'GHOST SHIELD', duration:8000 },
  { id:'score2', icon:'💎', color:'#ff00aa', label:'SCORE ×2',     duration:10000 },
];

const BASE_SPEED   = 140;
const SPEED_FACTOR = 0.87; // per level multiplier

// Level thresholds (score needed)
const LEVEL_SCORES = [0,10,25,45,70,100,140,190,250,320,400];

// ── State ────────────────────────────────────────────────────
let canvas, ctx;
let snake, dir, nextDir;
let foods = [];         // multiple food items on board
let powerupOnBoard = null;
let activePowerup  = null;
let powerupTimer   = null;
let score, level, gameState;
let loopTimer = null;
let frameId   = null;
let paused    = false;
let scoreMultiplier = 1;
let shieldActive    = false;
let particles_data  = [];

const MAX_FOODS     = 3;   // foods on board at once
const POWERUP_SPAWN_SCORE = 8; // spawn a power-up every N points
let nextPowerupAt = POWERUP_SPAWN_SCORE;

// ── localStorage helpers ─────────────────────────────────────
function loadLB()   { return JSON.parse(localStorage.getItem('cd_lb') || '[]'); }
function saveLB(d)  { localStorage.setItem('cd_lb', JSON.stringify(d)); }
function loadMeta() { return JSON.parse(localStorage.getItem('cd_meta') || '{"best":0,"games":0}'); }
function saveMeta(d){ localStorage.setItem('cd_meta', JSON.stringify(d)); }

// ── DOM references ───────────────────────────────────────────
const screens = {
  start:      document.getElementById('screen-start'),
  game:       document.getElementById('screen-game'),
  gameover:   document.getElementById('screen-gameover'),
  leaderboard:document.getElementById('screen-leaderboard'),
  levelup:    document.getElementById('screen-levelup'),
};

const $ = id => document.getElementById(id);

// ── Screen switcher ──────────────────────────────────────────
function showScreen(name) {
  ['start','game','gameover','leaderboard'].forEach(s => {
    screens[s].classList.remove('active');
    screens[s].style.display = '';
  });
  screens[name].classList.add('active');
  screens[name].style.display = 'flex';
}

// ── Particle system (bg) ─────────────────────────────────────
function spawnBgParticles() {
  const container = document.getElementById('particles');
  for (let i = 0; i < 30; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    const colors = ['#00ffe7','#ff00aa','#ffea00','#39ff14'];
    p.style.cssText = `
      left:${Math.random()*100}%;
      bottom:${Math.random()*20}%;
      background:${colors[Math.floor(Math.random()*colors.length)]};
      animation-duration:${6+Math.random()*14}s;
      animation-delay:${Math.random()*10}s;
      width:${1+Math.random()*2}px;
      height:${1+Math.random()*2}px;
    `;
    container.appendChild(p);
  }
}

// ── Score pop ────────────────────────────────────────────────
function scorePopAt(x, y, text, color) {
  const el = document.createElement('div');
  el.className = 'score-pop';
  el.textContent = text;
  el.style.color = color;
  // convert canvas cell to screen coords
  const rect = canvas.getBoundingClientRect();
  const sx = rect.left + (x + 0.5) * CELL * (rect.width / W);
  const sy = rect.top  + (y + 0.5) * CELL * (rect.height / H);
  el.style.left = sx + 'px';
  el.style.top  = sy + 'px';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

// ── Random position (not on snake / existing food) ───────────
function randomCell(occupied) {
  let pos;
  let tries = 0;
  do {
    pos = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * ROWS) };
    tries++;
  } while (tries < 500 && occupied.some(o => o.x === pos.x && o.y === pos.y));
  return pos;
}

function occupiedCells() {
  const arr = [...snake];
  foods.forEach(f => arr.push(f));
  if (powerupOnBoard) arr.push(powerupOnBoard);
  return arr;
}

// ── Food spawn ───────────────────────────────────────────────
function weightedFood() {
  const total = FOOD_TYPES.reduce((a, f) => a + f.weight, 0);
  let r = Math.random() * total;
  for (const ft of FOOD_TYPES) { r -= ft.weight; if (r <= 0) return ft; }
  return FOOD_TYPES[0];
}

function spawnFood() {
  while (foods.length < MAX_FOODS) {
    const ft   = weightedFood();
    const cell = randomCell(occupiedCells());
    foods.push({ ...cell, type: ft, pulse: 0 });
  }
}

function spawnPowerup() {
  if (powerupOnBoard) return;
  const pt   = POWERUP_TYPES[Math.floor(Math.random() * POWERUP_TYPES.length)];
  const cell = randomCell(occupiedCells());
  powerupOnBoard = { ...cell, pt, pulse: 0, born: Date.now(), life: 10000 };
}

// ── Level system ─────────────────────────────────────────────
function getLevel(s) {
  for (let i = LEVEL_SCORES.length - 1; i >= 0; i--) {
    if (s >= LEVEL_SCORES[i]) return i + 1;
  }
  return 1;
}

function getLevelProgress() {
  const lv = Math.min(level, LEVEL_SCORES.length);
  const cur  = LEVEL_SCORES[lv - 1];
  const next = LEVEL_SCORES[lv] || LEVEL_SCORES[LEVEL_SCORES.length-1] + 100;
  return Math.min(1, (score - cur) / (next - cur));
}

function getSpeed() {
  let spd = BASE_SPEED * Math.pow(SPEED_FACTOR, level - 1);
  if (activePowerup?.id === 'speed') spd *= 0.55;
  if (activePowerup?.id === 'slow')  spd *= 1.7;
  return Math.max(55, spd);
}

// ── Level-up overlay ─────────────────────────────────────────
function showLevelUp(lv) {
  $('levelup-num').textContent = lv;
  $('levelup-desc').textContent = lv <= 3 ? 'Speed increasing!' : lv <= 6 ? 'Getting intense…' : 'MAXIMUM OVERDRIVE!';
  const ov = screens.levelup;
  ov.style.display = 'flex';
  const fill = $('levelup-fill');
  fill.style.width = '0%';
  requestAnimationFrame(() => { fill.style.width = '100%'; });
  setTimeout(() => { ov.style.display = 'none'; }, 2000);
}

// ── HUD update ───────────────────────────────────────────────
function updateHUD() {
  $('hud-score').textContent = score;
  $('hud-level').textContent = level;
  $('level-bar').style.width = (getLevelProgress() * 100) + '%';
  const meta = loadMeta();
  $('hud-best').textContent  = Math.max(meta.best, score);
  // lives (shields)
  const lives = shieldActive ? 1 : 0;
  const lr = $('lives-row');
  lr.innerHTML = '';
  if (shieldActive) {
    const ic = document.createElement('span');
    ic.className = 'life-icon'; ic.textContent = '🛡';
    lr.appendChild(ic);
  }
}

// ── Power-up activation ──────────────────────────────────────
function activatePowerup(pt) {
  if (powerupTimer) clearTimeout(powerupTimer);
  activePowerup = pt;
  shieldActive  = (pt.id === 'shield');
  scoreMultiplier = (pt.id === 'score2') ? 2 : 1;

  const bar = $('pu-bar');
  bar.style.display    = 'flex';
  bar.style.borderColor = pt.color + '88';
  $('pu-icon-active').textContent = pt.icon;
  $('pu-name-active').textContent = pt.label;
  $('pu-name-active').style.color = pt.color;

  const fill   = $('pu-timer-fill');
  fill.style.background   = pt.color;
  fill.style.boxShadow    = `0 0 6px ${pt.color}`;
  fill.style.width        = '100%';
  const start  = Date.now();

  // Restart loop with new speed
  startLoop();

  function tick() {
    const elapsed = Date.now() - start;
    const pct     = Math.max(0, 1 - elapsed / pt.duration);
    fill.style.width = (pct * 100) + '%';
    if (pct > 0) {
      powerupTimer = setTimeout(tick, 50);
    } else {
      deactivatePowerup();
    }
  }
  tick();
}

function deactivatePowerup() {
  activePowerup   = null;
  shieldActive    = false;
  scoreMultiplier = 1;
  $('pu-bar').style.display = 'none';
  startLoop(); // reset to normal speed
}

// ── Game loop ────────────────────────────────────────────────
function startLoop() {
  if (loopTimer) clearInterval(loopTimer);
  if (gameState !== 'playing') return;
  loopTimer = setInterval(gameTick, getSpeed());
}

function gameTick() {
  if (paused || gameState !== 'playing') return;

  dir = nextDir;
  const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };

  // Wall collision
  if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS) {
    handleDeath(); return;
  }
  // Self collision
  if (snake.slice(1).some(s => s.x === head.x && s.y === head.y)) {
    handleDeath(); return;
  }

  snake.unshift(head);

  // Check food
  let ate = false;
  for (let i = 0; i < foods.length; i++) {
    const f = foods[i];
    if (f.x === head.x && f.y === head.y) {
      const pts = f.type.pts * scoreMultiplier;
      score += pts;
      scorePopAt(head.x, head.y, f.type.label + (scoreMultiplier>1?' ×2':''), f.type.color);
      foods.splice(i, 1);
      ate = true;

      // Level up?
      const newLevel = getLevel(score);
      if (newLevel > level) {
        level = newLevel;
        showLevelUp(level);
        startLoop();
      }

      // Power-up spawn check
      if (score >= nextPowerupAt) {
        nextPowerupAt = score + POWERUP_SPAWN_SCORE + Math.floor(Math.random() * 5);
        spawnPowerup();
      }

      spawnFood();
      updateHUD();
      break;
    }
  }
  if (!ate) snake.pop();

  // Check power-up pickup
  if (powerupOnBoard && powerupOnBoard.x === head.x && powerupOnBoard.y === head.y) {
    activatePowerup(powerupOnBoard.pt);
    powerupOnBoard = null;
  }

  // Expire power-up on board
  if (powerupOnBoard && Date.now() - powerupOnBoard.born > powerupOnBoard.life) {
    powerupOnBoard = null;
  }

  updateHUD();
  drawFrame();
}

function handleDeath() {
  if (shieldActive) {
    // Use shield — remove it
    shieldActive = false;
    activePowerup = null;
    scoreMultiplier = 1;
    $('pu-bar').style.display = 'none';
    if (powerupTimer) clearTimeout(powerupTimer);
    // Flash red
    canvas.style.borderColor = '#ff003c';
    setTimeout(() => { canvas.style.borderColor = ''; }, 300);
    startLoop();
    return;
  }
  endGame();
}

// ── Drawing ──────────────────────────────────────────────────
function drawFrame() {
  ctx.clearRect(0, 0, W, H);

  // BG
  ctx.fillStyle = '#020812';
  ctx.fillRect(0, 0, W, H);

  // Grid
  ctx.strokeStyle = 'rgba(0,255,231,0.04)';
  ctx.lineWidth   = 0.5;
  for (let x = 0; x <= COLS; x++) {
    ctx.beginPath(); ctx.moveTo(x*CELL, 0); ctx.lineTo(x*CELL, H); ctx.stroke();
  }
  for (let y = 0; y <= ROWS; y++) {
    ctx.beginPath(); ctx.moveTo(0, y*CELL); ctx.lineTo(W, y*CELL); ctx.stroke();
  }

  // Power-up on board
  if (powerupOnBoard) {
    powerupOnBoard.pulse = (powerupOnBoard.pulse || 0) + 0.1;
    const pt  = powerupOnBoard.pt;
    const px  = powerupOnBoard.x * CELL + CELL/2;
    const py  = powerupOnBoard.y * CELL + CELL/2;
    const r   = CELL * 0.42 + Math.sin(powerupOnBoard.pulse) * 2;
    ctx.shadowBlur  = 20 + Math.sin(powerupOnBoard.pulse) * 8;
    ctx.shadowColor = pt.color;
    ctx.fillStyle   = pt.color;
    // Hexagon shape
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i - Math.PI/6;
      i===0 ? ctx.moveTo(px+r*Math.cos(a), py+r*Math.sin(a))
            : ctx.lineTo(px+r*Math.cos(a), py+r*Math.sin(a));
    }
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    // Icon text
    ctx.fillStyle   = '#000';
    ctx.font        = `${CELL*0.7}px serif`;
    ctx.textAlign   = 'center';
    ctx.textBaseline= 'middle';
    ctx.fillText(pt.icon, px, py+1);
  }

  // Foods
  for (const f of foods) {
    f.pulse = (f.pulse || 0) + 0.08;
    const ft = f.type;
    const fx = f.x * CELL + CELL/2;
    const fy = f.y * CELL + CELL/2;
    const fr = CELL * ft.r + (ft.id==='mega' ? Math.sin(f.pulse)*2 : 0);

    ctx.shadowBlur  = 14 + (ft.id==='mega' ? Math.sin(f.pulse)*8 : 0);
    ctx.shadowColor = ft.glow;

    if (ft.shape === 'circle') {
      ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI*2);
      ctx.fillStyle = ft.color; ctx.fill();
    } else if (ft.shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(fx, fy-fr); ctx.lineTo(fx+fr, fy);
      ctx.lineTo(fx, fy+fr); ctx.lineTo(fx-fr, fy);
      ctx.closePath(); ctx.fillStyle = ft.color; ctx.fill();
    } else if (ft.shape === 'star') {
      drawStar(ctx, fx, fy, 5, fr, fr*0.45, ft.color);
    } else if (ft.shape === 'pulse') {
      ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI*2);
      ctx.fillStyle = ft.color; ctx.fill();
      // Outer ring
      ctx.beginPath(); ctx.arc(fx, fy, fr+3+Math.sin(f.pulse)*3, 0, Math.PI*2);
      ctx.strokeStyle = ft.color; ctx.lineWidth = 1.5; ctx.stroke();
    }

    // Inner highlight
    const grd = ctx.createRadialGradient(fx-fr*0.3, fy-fr*0.3, 0, fx, fy, fr);
    grd.addColorStop(0, 'rgba(255,255,255,0.45)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.shadowBlur = 0;
    if (ft.shape === 'circle' || ft.shape === 'pulse') {
      ctx.beginPath(); ctx.arc(fx, fy, fr, 0, Math.PI*2);
      ctx.fillStyle = grd; ctx.fill();
    }
    ctx.shadowBlur = 0;
  }

  // Snake
  for (let i = 0; i < snake.length; i++) {
    const s  = snake[i];
    const sx = s.x * CELL;
    const sy = s.y * CELL;
    const isHead = i === 0;

    if (isHead) {
      ctx.shadowBlur  = shieldActive ? 24 : 16;
      ctx.shadowColor = shieldActive ? '#39ff14' : '#00ffe7';
      ctx.fillStyle   = shieldActive ? '#39ff14' : '#00ffe7';
      // Head slightly larger
      ctx.beginPath();
      roundRect(ctx, sx+1, sy+1, CELL-2, CELL-2, 4);
      ctx.fill();
      // Eyes
      drawEyes(ctx, s, dir, CELL);
    } else {
      const alpha = Math.max(0.25, 1 - i / snake.length * 0.7);
      ctx.shadowBlur  = 8;
      ctx.shadowColor = shieldActive ? `rgba(57,255,20,${alpha})` : `rgba(0,200,180,${alpha})`;
      ctx.fillStyle   = shieldActive
        ? `rgba(30,180,20,${alpha})`
        : `rgba(0,${Math.floor(180*alpha+60)},${Math.floor(150*alpha+80)},${alpha})`;
      ctx.beginPath();
      roundRect(ctx, sx+2, sy+2, CELL-4, CELL-4, 3);
      ctx.fill();
      // Segment shine
      ctx.fillStyle = `rgba(255,255,255,${alpha*0.12})`;
      ctx.beginPath();
      roundRect(ctx, sx+3, sy+3, CELL-8, (CELL-8)/2, 2);
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
}

function drawEyes(ctx, head, dir, cell) {
  const cx = head.x * cell + cell/2;
  const cy = head.y * cell + cell/2;
  const eyeR = 2.5;
  const dist  = cell * 0.22;

  let e1, e2;
  if      (dir.x === 1)  { e1={x:cx+dist, y:cy-dist}; e2={x:cx+dist, y:cy+dist}; }
  else if (dir.x === -1) { e1={x:cx-dist, y:cy-dist}; e2={x:cx-dist, y:cy+dist}; }
  else if (dir.y === -1) { e1={x:cx-dist, y:cy-dist}; e2={x:cx+dist, y:cy-dist}; }
  else                   { e1={x:cx-dist, y:cy+dist}; e2={x:cx+dist, y:cy+dist}; }

  ctx.fillStyle   = '#000';
  ctx.shadowBlur  = 0;
  ctx.beginPath(); ctx.arc(e1.x, e1.y, eyeR, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(e2.x, e2.y, eyeR, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(e1.x-0.5, e1.y-0.5, 1, 0, Math.PI*2); ctx.fill();
  ctx.beginPath(); ctx.arc(e2.x-0.5, e2.y-0.5, 1, 0, Math.PI*2); ctx.fill();
}

function drawStar(ctx, cx, cy, pts, outerR, innerR, color) {
  ctx.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const r = i%2===0 ? outerR : innerR;
    const a = (Math.PI / pts) * i - Math.PI/2;
    i===0 ? ctx.moveTo(cx+r*Math.cos(a), cy+r*Math.sin(a))
          : ctx.lineTo(cx+r*Math.cos(a), cy+r*Math.sin(a));
  }
  ctx.closePath(); ctx.fillStyle = color; ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.moveTo(x+r, y);
  ctx.lineTo(x+w-r, y); ctx.arcTo(x+w, y, x+w, y+r, r);
  ctx.lineTo(x+w, y+h-r); ctx.arcTo(x+w, y+h, x+w-r, y+h, r);
  ctx.lineTo(x+r, y+h); ctx.arcTo(x, y+h, x, y+h-r, r);
  ctx.lineTo(x, y+r); ctx.arcTo(x, y, x+r, y, r);
}

// ── Init game ────────────────────────────────────────────────
function initGame() {
  snake    = [{ x:12, y:12 }, { x:11, y:12 }, { x:10, y:12 }];
  dir      = { x:1, y:0 };
  nextDir  = { x:1, y:0 };
  foods    = [];
  powerupOnBoard  = null;
  activePowerup   = null;
  shieldActive    = false;
  scoreMultiplier = 1;
  score    = 0;
  level    = 1;
  paused   = false;
  nextPowerupAt   = POWERUP_SPAWN_SCORE;
  gameState       = 'playing';

  $('pu-bar').style.display = 'none';
  if (powerupTimer) { clearTimeout(powerupTimer); powerupTimer = null; }

  canvas = $('gameCanvas');
  ctx    = canvas.getContext('2d');
  canvas.width  = W;
  canvas.height = H;

  spawnFood();
  updateHUD();
  showScreen('game');
  $('pause-overlay').style.display = 'none';
  startLoop();
}

// ── End game ─────────────────────────────────────────────────
function endGame() {
  gameState = 'over';
  if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
  if (powerupTimer) { clearTimeout(powerupTimer); powerupTimer = null; }

  const meta = loadMeta();
  meta.games++;
  const isRecord = score > meta.best;
  if (isRecord) meta.best = score;
  saveMeta(meta);

  $('go-score').textContent  = score;
  $('go-level').textContent  = level;
  $('go-best').textContent   = meta.best;
  $('go-length').textContent = snake.length;
  $('new-record-badge').style.display = isRecord ? 'block' : 'none';
  $('player-name').value = '';
  showScreen('gameover');
}

// ── Leaderboard ──────────────────────────────────────────────
function renderLB() {
  const lb    = loadLB().sort((a,b) => b.score - a.score).slice(0, 15);
  const table = $('lb-table');
  if (!lb.length) {
    table.innerHTML = '<div class="lb-empty">NO DATA YET.<br>PLAY TO SET A RECORD.</div>';
    return;
  }
  table.innerHTML = lb.map((e, i) => {
    const rankClass = i===0 ? 'gold' : i===1 ? 'silver' : i===2 ? 'bronze' : '';
    const medal = i===0 ? '🥇' : i===1 ? '🥈' : i===2 ? '🥉' : `#${i+1}`;
    return `<div class="lb-row">
      <div class="lb-rank ${rankClass}">${medal}</div>
      <div class="lb-name">${e.name}</div>
      <div class="lb-score">${e.score}</div>
      <div class="lb-level">LV${e.level}</div>
    </div>`;
  }).join('');
}

function saveScore(name) {
  const lb = loadLB();
  lb.push({ name: name.toUpperCase() || 'ANONYMOUS', score, level, date: Date.now() });
  saveLB(lb);
}

// ── Controls ─────────────────────────────────────────────────
const DIR_MAP = {
  ArrowUp:   {x:0,y:-1}, ArrowDown:  {x:0,y:1},
  ArrowLeft: {x:-1,y:0}, ArrowRight: {x:1,y:0},
  w:{x:0,y:-1}, s:{x:0,y:1}, a:{x:-1,y:0}, d:{x:1,y:0},
  W:{x:0,y:-1}, S:{x:0,y:1}, A:{x:-1,y:0}, D:{x:1,y:0},
};

document.addEventListener('keydown', e => {
  if (gameState === 'playing') {
    const nd = DIR_MAP[e.key];
    if (nd) {
      // Prevent reverse
      if (nd.x !== -dir.x || nd.y !== -dir.y) nextDir = nd;
      e.preventDefault();
    }
    if (e.key === 'p' || e.key === 'P') togglePause();
  }
});

function togglePause() {
  paused = !paused;
  $('pause-overlay').style.display = paused ? 'flex' : 'none';
  if (!paused) startLoop();
  else if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
}

// ── Button wiring ────────────────────────────────────────────
$('btn-start').addEventListener('click', initGame);

$('btn-pause').addEventListener('click', togglePause);

$('btn-leaderboard-open').addEventListener('click', () => {
  renderLB(); showScreen('leaderboard');
});

$('btn-lb-back').addEventListener('click', () => showScreen('start'));

$('btn-lb-clear').addEventListener('click', () => {
  if (confirm('Clear all leaderboard data?')) {
    localStorage.removeItem('cd_lb');
    localStorage.removeItem('cd_meta');
    renderLB();
    updateStartScreen();
  }
});

$('btn-submit').addEventListener('click', () => {
  const name = $('player-name').value.trim();
  saveScore(name || 'ANONYMOUS');
  initGame();
});

$('btn-skip').addEventListener('click', initGame);

// ── Canvas resize ────────────────────────────────────────────
function resizeCanvas() {
  if (!canvas) return;
  const wrap = document.querySelector('.canvas-wrap');
  const ww = wrap.clientWidth, wh = wrap.clientHeight;
  const scale = Math.min(ww / W, wh / H, 1);
  canvas.style.width  = (W * scale) + 'px';
  canvas.style.height = (H * scale) + 'px';
}
window.addEventListener('resize', resizeCanvas);

// ── Update start screen meta ─────────────────────────────────
function updateStartScreen() {
  const meta = loadMeta();
  $('start-hiscore').textContent = meta.best;
  $('start-games').textContent   = meta.games;
}

// ── Boot ─────────────────────────────────────────────────────
spawnBgParticles();
updateStartScreen();
showScreen('start');

// Mobile touch swipe support
let touchStart = null;
document.addEventListener('touchstart', e => { touchStart = e.touches[0]; }, {passive:true});
document.addEventListener('touchend', e => {
  if (!touchStart || gameState !== 'playing') return;
  const dx = e.changedTouches[0].clientX - touchStart.clientX;
  const dy = e.changedTouches[0].clientY - touchStart.clientY;
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) return;
  let nd;
  if (Math.abs(dx) > Math.abs(dy)) nd = dx > 0 ? {x:1,y:0} : {x:-1,y:0};
  else                              nd = dy > 0 ? {x:0,y:1} : {x:0,y:-1};
  if (nd.x !== -dir.x || nd.y !== -dir.y) nextDir = nd;
}, {passive:true});
