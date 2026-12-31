// main.js — boot, state machine, player controller (move / lean / crouch / sprint /
// ADS / recoil / shake), round logic, and wiring between all modules.
import * as THREE from 'three';
import { GameMap, MAP_CATALOG } from './map.js';
import { setQuality } from './assets.js';
import { WeaponManager, WEAPONS, ATTACHMENTS } from './weapons.js';
import { GadgetManager } from './gadgets.js';
import { BotManager } from './bots.js';
import { AudioSys } from './audio.js';
import { UI } from './ui.js';
import { MultiplayerClient } from './multiplayer.js';
import { OPERATORS, SKINS, getOperator, getSkin } from './operators.js';
import { IS_TOUCH, initTouch, syncTouchLayer } from './touch.js';

// ---------------------------------------------------------------- globals
const app = document.getElementById('app');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
app.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0d12);
scene.fog = new THREE.FogExp2(0x0a0d12, 0.028);

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 220);
camera.rotation.order = 'YXZ';
scene.add(camera);

const G = {
  scene,
  camera,
  world: null,
  bots: null,
  weapons: null,
  gadgets: null,
  multiplayer: null,
  ui: UI,
  baseFov: 75,
  state: 'menu',       // menu | loading | prep | playing | paused | end
  loadout: { primary: 'r4c', gadget: 'breach', team: 'atk', mapId: 'relay-depot', operatorId: 'atk-wayfinder', skinId: 'field' },
  playerTeam: 'atk',
  phase: null,
  phaseTime: 0,
  prepMenuOpen: false,
  playerAlive: true,
  hp: 100,
  roundTime: 150,
  objPct: 0,
  defuseAvailable: false,
  defuseActive: false,
  defuseProgress: 0,
  vault: null,
  playerMoving: false,
  playerLeaned: 0,
  _flashT: 0,
  _flashStr: 0,
  menuOrbit: 0,

  damageBot(bot, dmg, head, byPlayer, melee) {
    if (this.bots && this.state === 'playing') {
      if (remoteBotsActive()) {
        // The host is authoritative for relayed bots. Applying damage locally
        // would be overwritten by the host's state at 8 Hz — killed bots would
        // "resurrect" with their hit meshes gone (unshootable zombies). Report
        // the hit and give the shooter instant feedback instead.
        if (byPlayer && this.multiplayer) {
          this.multiplayer.reportBotDamage(bot, dmg, head, melee);
          UI.hitmarker(false);
          AudioSys.hitmarker();
        }
        return;
      }
      const wasAlive = bot.alive;
      this.bots.damage(bot, dmg, head, byPlayer, melee);
      const mpOn = this.multiplayer && this.multiplayer.connected && this.multiplayer.inRound;
      if (byPlayer && this.multiplayer) this.multiplayer.reportBotDamage(bot, dmg, head, melee);
      // host's own kills must reach the other clients' killfeeds
      if (mpOn && byPlayer && wasAlive && !bot.alive && this.multiplayer.room.host) {
        const room = this.multiplayer.room;
        const me = (this.multiplayer.players || []).find((p) => p.id === room.playerId);
        this.multiplayer.reportBotDown(bot, room.playerId, me ? me.name : 'You', head, melee);
      }
    }
  },
  damageRemotePlayer(playerId, dmg, head, melee = false) {
    if (this.state === 'playing' && this.multiplayer) {
      this.multiplayer.reportPlayerDamage(playerId, dmg, head, melee);
      UI.hitmarker(false);
      AudioSys.hitmarker();
    }
  },
  damagePlayer(dmg, fromPos, attackerName, head = false) {
    if (!this.playerAlive || this.state !== 'playing') return;
    this.hp -= dmg;
    UI.setHealth(this.hp);
    UI.damageFlash(Math.min(1, 0.4 + dmg / 40));
    AudioSys.playerHurt();
    P.shake(0.12 + dmg / 160);
    if (this.hp <= 0) {
      this.hp = 0;
      UI.setHealth(0);
      this.playerAlive = false;
      const attacker = attackerName || (G.playerTeam === 'def' ? 'Attackers' : 'Defenders');
      UI.killfeed(`${attacker} ▸ You${head ? ' (HEADSHOT)' : ''}`);
      UI.spectate(true);
      UI.hint(null);
      this.specTarget = null;
      this._specFree = 0;
    }
  },
  blindPlayer(strength) {
    this._flashT = 2.4;
    this._flashStr = strength;
  },
  playerDistTo(pos) {
    return P ? P.pos.distanceTo(pos) : 99;
  },
  onKill(bot, byPlayer) { if (byPlayer) G.kills = (G.kills || 0) + 1; },
};
window.__G = G; // handy for debugging
window.__GameMap = GameMap; // layout dumps for the Blender pipeline

// ---------------------------------------------------------------- player controller
function P_init() {
  P.pos = new THREE.Vector3();
  P.vel = new THREE.Vector3();
  P.push = new THREE.Vector3();
  P.yaw = 0; P.pitch = 0;
  P.recoilP = 0; P.recoilY = 0;
  P.leanT = 0;
  P.leanV = 0;
  P.leanDir = 0; // lean lock: 0 = upright, -1 = leaning left, +1 = leaning right
  P.standT = 0;  // stand-up transition timer after crouch-sprint
  P.crouch = false;
  P.eye = 1.62;
  P.shakeT = 0; P.shakeMag = 0;
  P.stepDist = 0;
  P.sens = 0.0022;
  P.bobT = 0;
}
const P = {
  addRecoil(p, y) {
    P.recoilP += p;
    P.recoilY += y;
  },
  shake(mag) {
    P.shakeMag = Math.max(P.shakeMag, mag);
    P.shakeT = Math.max(P.shakeT, 0.35);
  },
  push(v) { P.push.add(v); },
};
P_init();
G.playerCtl = P;

// ---------------------------------------------------------------- input
const keys = new Set();
let adsHeld = false;

addEventListener('keydown', (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  // defender utility placement also works during the site-setup prep phase
  if (G.state === 'prep' && G.phase === 'defender-setup' && G.playerTeam === 'def' && e.code === 'KeyG') {
    if (G.gadgets.type === 'wire' || G.gadgets.type === 'alarm') G.gadgets.use();
    return;
  }
  if (G.state === 'prep' && e.code === 'Digit7') {
    UI.togglePrepLoadout();
    return;
  }
  if (G.state !== 'playing') return;
  if (!G.playerAlive && e.code === 'Space') { advanceSpectate(); return; }
  if (!G.playerAlive) return;
  if (G.defuseActive) { e.preventDefault(); return; }
  if (e.code === 'Space') {
    e.preventDefault();
    startVault();
    return;
  }
  if (e.code === 'KeyF') {
    e.preventDefault();
    startDefuse();
    return;
  }
  const w = G.weapons;
  switch (e.code) {
    case 'KeyR': w.reload(); break;
    case 'KeyV': w.melee(); break;
    case 'KeyT': w.inspect(); break;
    case 'KeyG': G.gadgets.use(); break;
    case 'Digit1': w.equip('primary'); break;
    case 'Digit2': w.equip('sidearm'); break;
    case 'Digit3': if (G.gadgets.charges > 0 || G.gadgets.flashes > 0) G.gadgets.use(); break;
    case 'Digit4': w.equip('knife'); break;
    case 'KeyQ':
      P.leanDir = P.leanDir === -1 ? 0 : -1; break;
    case 'KeyE':
      P.leanDir = P.leanDir === 1 ? 0 : 1; break;
    case 'KeyC':
    case 'ControlLeft':
      P.crouch = !P.crouch; break;
    default: break;
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));

renderer.domElement.addEventListener('mousedown', (e) => {
  if (G.state !== 'playing' && G.state !== 'prep') return;
  if (e.button === 0) {
    if (G.state === 'playing' && !G.playerAlive) advanceSpectate();
    else if (G.state === 'playing' && !G.defuseActive) { G.weapons.fireHeld = true; G.weapons.pressFire(); }
  }
  if (e.button === 2 && G.state === 'playing' && !G.defuseActive) adsHeld = true;
});
addEventListener('mouseup', (e) => {
  if (e.button === 0 && G.weapons) G.weapons.fireHeld = false;
  if (e.button === 2) adsHeld = false;
});
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  const locked = document.pointerLockElement === renderer.domElement;
  const roverCursor = G.state === 'prep' && G.phase === 'drone' && e.target === renderer.domElement;
  if ((G.state !== 'playing' && G.state !== 'prep') || (!locked && !roverCursor)) return;
  const s = P.sens * (UI.settings.sens / 100) * (1 - G.weapons.adsT * 0.45);
  P.yaw -= e.movementX * s;
  P.pitch -= e.movementY * s;
  P.pitch = Math.max(-1.45, Math.min(1.45, P.pitch));
});

// pointer lock / pause plumbing
function requestPointerLock() {
  try {
    const request = renderer.domElement.requestPointerLock();
    if (request && typeof request.catch === 'function') {
      request.catch((error) => console.warn('Pointer lock request failed:', error));
    }
  } catch (error) {
    console.warn('Pointer lock request failed:', error);
  }
}

renderer.domElement.addEventListener('click', () => {
  AudioSys.init();
  AudioSys.setVolume(UI.settings.volume / 100);
  // touch devices use the on-screen look zone instead of pointer lock
  if (!IS_TOUCH && (G.state === 'playing' || G.state === 'prep') && document.pointerLockElement !== renderer.domElement) {
    requestPointerLock();
  }
});
let everLocked = false;
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  if (locked) everLocked = true;
  // only auto-pause when we actually lost a lock we had (e.g. Esc)
  if (!locked && everLocked && G.state === 'playing') pauseGame();
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- player update
const _fwd = new THREE.Vector3(), _right = new THREE.Vector3(), _wish = new THREE.Vector3();

// True when something (planks / drywall / furniture) still fills the window
// opening above the sill — i.e. the breach loop hasn't been completed yet.
function _windowBoarded(rec) {
  const box = rec.box;
  const ob = new THREE.Box3().copy(box);
  const sx = box.max.x - box.min.x, sz = box.max.z - box.min.z;
  if (sx > sz) { ob.min.z -= 0.3; ob.max.z += 0.3; ob.min.x += 0.02; ob.max.x -= 0.02; }
  else { ob.min.x -= 0.3; ob.max.x += 0.3; ob.min.z += 0.02; ob.max.z -= 0.02; }
  ob.min.y = box.max.y - 0.05;
  ob.max.y = box.max.y + 1.3; // stay below the header segment (2.25)
  for (const other of G.world.colliders) {
    if (other.mesh === rec.mesh || other.mesh.userData.vaultableWindow) continue;
    if (other.box.intersectsBox(ob)) return true;
  }
  return false;
}

function findVaultWindow() {
  if (!G.world) return null;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
  let best = null;
  for (const rec of G.world.colliders) {
    if (!rec.mesh.userData.vaultableWindow) continue;
    const box = rec.box;
    const cx = (box.min.x + box.max.x) * 0.5;
    const cz = (box.min.z + box.max.z) * 0.5;
    const halfX = (box.max.x - box.min.x) * 0.5;
    const halfZ = (box.max.z - box.min.z) * 0.5;
    const dx = cx - P.pos.x, dz = cz - P.pos.z;
    const along = dx * fx + dz * fz;
    const lateral = dx * rx + dz * rz;
    const halfForward = Math.abs(fx) * halfX + Math.abs(fz) * halfZ;
    const halfSide = Math.abs(rx) * halfX + Math.abs(rz) * halfZ;
    const leadingEdge = along - halfForward;
    const sillHeight = box.max.y - Math.max(box.min.y, P.pos.y);
    if (leadingEdge < 0.18 || leadingEdge > 1.35 ||
        Math.abs(lateral) > halfSide + 0.32 ||
        sillHeight < 0.45 || sillHeight > 1.2) continue;
    if (!best || leadingEdge < best.leadingEdge) {
      const travel = along + halfForward + 0.62;
      const end = { x: P.pos.x + fx * travel, y: P.pos.y, z: P.pos.z + fz * travel };
      const blocked = G.world.colliders.some((other) =>
        other !== rec && !other.mesh.userData.vaultableWindow &&
        G.world._hits(end, 0.35, 1.8, other.box));
      if (!blocked) best = { rec, leadingEdge, startX: P.pos.x, startZ: P.pos.z, dx: fx * travel, dz: fz * travel };
    }
  }
  if (best) best.boarded = _windowBoarded(best.rec);
  return best;
}

function startVault() {
  if (G.vault || G.defuseActive) return;
  const window = findVaultWindow();
  if (!window || window.boarded) return; // breach the barricade first
  G.vault = Object.assign(window, { elapsed: 0, duration: 0.82, groundY: G.world.groundAt(P.pos, 0.35) });
  P.vel.set(0, 0, 0);
  P.push.set(0, 0, 0);
  P.crouch = false;
}

function updateVault(dt) {
  const vault = G.vault;
  vault.elapsed = Math.min(vault.duration, vault.elapsed + dt);
  const t = vault.elapsed / vault.duration;
  const moveT = THREE.MathUtils.clamp((t - 0.28) / 0.48, 0, 1);
  const ease = moveT * moveT * (3 - 2 * moveT);
  const targetX = vault.startX + vault.dx * ease;
  const targetZ = vault.startZ + vault.dz * ease;
  const beforeX = P.pos.x, beforeZ = P.pos.z;
  P.pos.y = vault.groundY + Math.sin(Math.PI * t) * 1.08;
  G.world.moveCircle(P.pos, 0.35, 1.15, targetX - P.pos.x, targetZ - P.pos.z);
  P.eye += ((t < 0.78 ? 1.04 : 1.62) - P.eye) * Math.min(1, dt * 14);
  P.vel.set(0, 0, 0);
  P.push.set(0, 0, 0);
  G.playerMoving = Math.hypot(P.pos.x - beforeX, P.pos.z - beforeZ) > 0.001;
  G._moving = G.playerMoving;
  G._sprint = false;
  G._ads = false;
  camera.position.set(P.pos.x, P.pos.y + P.eye, P.pos.z);
  camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
  if (t >= 1) {
    P.pos.y = vault.groundY;
    G.vault = null;
  }
}

function updatePlayer(dt) {
  if (G.defuseActive) {
    P.vel.set(0, 0, 0);
    P.push.set(0, 0, 0);
    P.pos.y = G.world.groundAt(P.pos, 0.35);
    P.eye += (1.05 - P.eye) * Math.min(1, dt * 10);
    camera.position.set(P.pos.x, P.pos.y + P.eye, P.pos.z);
    camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
    G.playerMoving = false;
    G._moving = G._sprint = G._ads = false;
    return;
  }
  if (G.vault) {
    updateVault(dt);
    return;
  }
  // orientation from input
  const ads = adsHeld && P.crouch !== null;
  _fwd.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
  _right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
  _wish.set(0, 0, 0);
  const tm = G.touchMove;
  if (tm && (Math.abs(tm.x) > 0.05 || Math.abs(tm.y) > 0.05)) {
    // analog touch stick — blended at keyboard-equivalent magnitude
    _wish.addScaledVector(_right, tm.x);
    _wish.addScaledVector(_fwd, tm.y);
    if (_wish.lengthSq() > 1) _wish.normalize();
  } else {
    if (keys.has('KeyW')) _wish.add(_fwd);
    if (keys.has('KeyS')) _wish.sub(_fwd);
    if (keys.has('KeyD')) _wish.add(_right);
    if (keys.has('KeyA')) _wish.sub(_right);
  }
  const moving = _wish.lengthSq() > 0;
  if (moving) _wish.normalize();

  // sprint: holding shift while crouched stands you up (and drops the lean,
  // handled below) — you break into a run once you're back on your feet
  const wantSprint = (keys.has('ShiftLeft') || (tm && tm.sprint)) && moving && !ads;
  if (wantSprint) {
    if (P.crouch) { P.crouch = false; P.standT = 0.28; }
    P.standT = Math.max(0, P.standT - dt);
  } else {
    P.standT = 0;
  }
  const sprint = wantSprint && P.standT <= 0;
  let speed = P.crouch ? 1.9 : sprint ? 5.4 : 3.6;
  if (ads) speed = Math.min(speed, 2.0);
  if (G.gadgets) speed *= G.gadgets.querySlowFactor(P.pos, G.playerTeam);

  // accelerate
  const accel = moving ? 14 : 12;
  P.vel.x += (_wish.x * speed - P.vel.x) * Math.min(1, accel * dt);
  P.vel.z += (_wish.z * speed - P.vel.z) * Math.min(1, accel * dt);
  P.push.multiplyScalar(Math.exp(-3.5 * dt));

  const dx = (P.vel.x + P.push.x) * dt;
  const dz = (P.vel.z + P.push.z) * dt;
  const preX = P.pos.x, preZ = P.pos.z;
  const stuck = G.world.moveCircle(P.pos, 0.35, 1.8, dx, dz);
  // pressed straight into a wall: kill velocity so we don't buzz/spam against it
  if (stuck) { P.vel.x *= 0.4; P.vel.z *= 0.4; }
  const actualMoved = Math.hypot(P.pos.x - preX, P.pos.z - preZ);

  // ground / stairs
  const g = G.world.groundAt(P.pos, 0.35);
  P.pos.y += (g - P.pos.y) * Math.min(1, dt * 12);

  // crouch eye height
  const eyeTarget = P.crouch ? 1.05 : 1.62;
  P.eye += (eyeTarget - P.eye) * Math.min(1, dt * 10);

  // lean (toggled: press Q/E to lock the lean, press again to stand back up).
  // Sprinting drops the lean back to default.
  if (sprint) P.leanDir = 0;
  // spring smoothing -> natural ease-in/out with a hint of overshoot
  P.leanV += ((P.leanDir - P.leanT) * 120 - P.leanV * 16) * dt;
  P.leanT = THREE.MathUtils.clamp(P.leanT + P.leanV * dt, -1.03, 1.03);
  G.playerLeaned = Math.abs(P.leanT);

  // footsteps (based on real displacement, not velocity, so pressing into a
  // wall doesn't machine-gun the footstep audio)
  P.stepDist += actualMoved;
  const stepAt = sprint ? 3.0 : P.crouch ? 2.6 : 2.1;
  if (P.stepDist > stepAt) {
    P.stepDist = 0;
    AudioSys.footstep(P.crouch);
  }

  // recoil recovery
  P.recoilP *= Math.exp(-3.2 * dt);
  P.recoilY *= Math.exp(-3.2 * dt);

  // camera shake
  let shX = 0, shY = 0;
  if (P.shakeT > 0) {
    P.shakeT -= dt;
    P.shakeMag *= Math.exp(-4 * dt);
    shX = (Math.random() - 0.5) * P.shakeMag * 0.25;
    shY = (Math.random() - 0.5) * P.shakeMag * 0.25;
  } else P.shakeMag = 0;

  // place camera
  const leanX = P.leanT * 0.24;
  camera.position.set(
    P.pos.x + _right.x * leanX + shX,
    P.pos.y + P.eye + shY - Math.abs(P.leanT) * 0.1,
    P.pos.z + _right.z * leanX
  );
  camera.rotation.y = P.yaw + P.recoilY;
  camera.rotation.x = P.pitch + P.recoilP + Math.abs(P.leanT) * 0.012;
  camera.rotation.z = -P.leanT * 0.22;

  G.playerMoving = actualMoved > 0.002 && (Math.abs(P.vel.x) + Math.abs(P.vel.z)) > 0.4;
  G._sprint = sprint;
  G._moving = moving;
  G._ads = ads;
}

function updateDrone(dt) {
  _fwd.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
  _right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
  _wish.set(0, 0, 0);
  const tm = G.touchMove;
  if (tm && (Math.abs(tm.x) > 0.05 || Math.abs(tm.y) > 0.05)) {
    _wish.addScaledVector(_right, tm.x);
    _wish.addScaledVector(_fwd, tm.y);
    if (_wish.lengthSq() > 1) _wish.normalize();
  } else {
    if (keys.has('KeyW')) _wish.add(_fwd);
    if (keys.has('KeyS')) _wish.sub(_fwd);
    if (keys.has('KeyD')) _wish.add(_right);
    if (keys.has('KeyA')) _wish.sub(_right);
  }
  if (_wish.lengthSq() > 0) _wish.normalize();
  const speed = _wish.lengthSq() > 0 ? 4.2 : 0;
  P.vel.x += (_wish.x * speed - P.vel.x) * Math.min(1, (speed ? 8 : 4) * dt);
  P.vel.z += (_wish.z * speed - P.vel.z) * Math.min(1, (speed ? 8 : 4) * dt);
  // hop over low cover
  P.yOff = P.yOff || 0;
  P.hopV = P.hopV || 0;
  if (keys.has('Space') && P.yOff <= 0.001) P.hopV = 5.2;
  if (P.hopV !== 0 || P.yOff > 0) {
    P.yOff = Math.max(0, P.yOff + P.hopV * dt);
    P.hopV -= 12.5 * dt;
    if (P.yOff <= 0) { P.yOff = 0; P.hopV = 0; }
  }
  const dx = P.vel.x * dt, dz = P.vel.z * dt;
  const beforeX = P.pos.x, beforeZ = P.pos.z;
  G.world.moveCircle(P.pos, 0.22, 0.38, dx, dz);
  P.pos.y = G.world.groundAt(P.pos, 0.22) + P.yOff;
  G.playerMoving = Math.hypot(P.pos.x - beforeX, P.pos.z - beforeZ) > 0.001;
  camera.position.set(P.pos.x, P.pos.y + 0.48, P.pos.z);
  camera.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
}

// ---------------------------------------------------------------- round management
function disposeRound() {
  if (G.bots) { G.bots.dispose(); G.bots = null; }
  if (G.gadgets) { G.gadgets.dispose(); G.gadgets = null; }
  if (G.weapons) { G.weapons.dispose(); G.weapons = null; }
  if (G.world) { G.world.dispose(); G.world = null; }
}

function preparePlayerSpawn() {
  const seat = G.multiplayer && G.multiplayer.connected ? G.multiplayer.room.seat : 0;
  const defending = G.playerTeam === 'def';
  const anchors = defending ? G.world.spawnDef : G.world.spawnAttack;
  P.pos.copy(anchors[seat % anchors.length]);
  P.vel.set(0, 0, 0);
  P.push.set(0, 0, 0);
  P.yOff = 0;
  P.hopV = 0;
  P.eye = 1.62;
  const target = defending
    ? G.world.spawnAttack[Math.floor(G.world.spawnAttack.length / 2)]
    : G.world.objective.pos;
  P.yaw = Math.atan2(P.pos.x - target.x, P.pos.z - target.z);
  P.pitch = 0;
}

// Human player counts per team in a multiplayer match (bots fill the rest).
function mpHumanCounts(config) {
  const counts = { atk: 0, def: 0 };
  const players = (G.multiplayer && G.multiplayer.players) || [];
  for (const p of players) {
    const t = config && config.teams && config.teams[p.id];
    if (t === 'atk' || t === 'def') counts[t]++;
  }
  return counts;
}

// On non-host clients in a bot match the host simulates the bots and relays
// their transforms, so local AI must stay off.
function remoteBotsActive() {
  return !!(G.roomBotsOn && G.multiplayer && G.multiplayer.connected && !G.multiplayer.room.host);
}

async function startRound(loadout, matchConfig = {}) {
  if (G.state === 'loading') return;
  G.state = 'loading';
  G.prepMenuOpen = false;
  UI.showLoading('BUILDING OPERATION AREA');
  UI.hud(false);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  AudioSys.stopLobbyMusic();
  disposeRound();
  G.loadout = Object.assign({}, loadout || UI.loadout, matchConfig);
  G.playerTeam = G.loadout.team === 'def' ? 'def' : 'atk';
  const multiplayerSeed = G.multiplayer && G.multiplayer.connected ? G.multiplayer.room.seed : null;
  const originalRandom = Math.random;
  if (multiplayerSeed) {
    let seed = multiplayerSeed >>> 0;
    Math.random = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 0x100000000;
    };
  }
  try {
    G.world = new GameMap(scene, G.loadout.mapId || 'relay-depot');
    applyQuality(UI.settings.quality);
    G.bots = new BotManager(scene, G);
    G.gadgets = new GadgetManager(camera, G);
    G.weapons = new WeaponManager(camera, G);
    const mpOn = !!(G.multiplayer && G.multiplayer.connected);
    if (!mpOn || matchConfig.bots) {
      G.bots.spawn(mpOn ? mpHumanCounts(matchConfig) : null);
    }
    G.roomBotsOn = mpOn && !!matchConfig.bots;
  } catch (error) {
    disposeRound();
    G.state = 'menu';
    G.phase = null;
    throw error;
  } finally {
    Math.random = originalRandom;
  }
  G.weapons.reset(G.loadout);
  const operator = getOperator(G.loadout.operatorId);
  G.weapons.setAppearance(getSkin(G.loadout.skinId).colors || operator.colors);
  G.gadgets.reset(G.loadout.gadget);

  P_init();
  preparePlayerSpawn();

  G.playerAlive = true;
  G.hp = 100;
  G.roundTime = 150;
  G.kills = 0;
  G.objPct = 0;
  G.defuseAvailable = false;
  G.defuseActive = false;
  G.defuseProgress = 0;
  G.vault = null;
  G._flashT = 0; G._flashStr = 0;
  UI.reset();
  UI.setHealth(100);
  UI.hud(true);
  G.phase = G.playerTeam === 'atk' ? 'drone' : 'defender-setup';
  G.phaseTime = G.phase === 'drone' ? 24 : 22;
  G.state = 'prep';
  if (G.phase === 'drone') G.weapons.root.visible = false;
  UI.beginPreparation(G.phase, G.phaseTime, G.loadout);
  AudioSys.startLobbyMusic();
}

function beginAssault(fromUser = false) {
  if (G.state !== 'prep') return;
  if (G.playerTeam === 'atk') preparePlayerSpawn();
  G.phase = 'assault';
  G.phaseTime = 0;
  G.prepMenuOpen = false;
  G.roundTime = 150;
  G.state = 'playing';
  if (G.weapons) G.weapons.root.visible = true;
  if (G.multiplayer) G.multiplayer.beginRound();
  AudioSys.stopLobbyMusic();
  UI.beginAssault(G.playerTeam);
  if (fromUser) requestPointerLock();
}

function pauseGame() {
  if (G.state !== 'playing') return;
  if (G.multiplayer && G.multiplayer.connected) {
    // live match: the simulation keeps running — opponents cannot wait for
    // you. The pause menu is an overlay only; resume re-locks the mouse.
    document.getElementById('pauseTitle').textContent = 'Menu — Match Live';
    UI.show('pause');
    UI.hint('LIVE OPERATION — THE MATCH DOES NOT PAUSE');
    return;
  }
  document.getElementById('pauseTitle').textContent = 'Paused';
  G.state = 'paused';
  UI.show('pause');
}
function resumeGame() {
  G.state = 'playing';
  UI.hideAll();
  requestPointerLock();
}
// touch.js drives ADS through this (no right mouse button on phones)
G.setAdsHeld = (v) => { adsHeld = v; };
function backToMenu() {
  if (G.multiplayer && G.multiplayer.connected) G.multiplayer.leave();
  UI.multiplayerLeft();
  G.state = 'menu';
  G.phase = null;
  G.prepMenuOpen = false;
  if (document.pointerLockElement) document.exitPointerLock();
  UI.hud(false);
  AudioSys.startLobbyMusic();
  if (!G.world) {
    G.world = new GameMap(scene, G.loadout.mapId || 'relay-depot');
    applyQuality(UI.settings.quality);
  }
  UI.enterLobby();
}

function endRound(win, title, sub) {
  G.state = 'end';
  // battle-pass XP: win/loss base + kill bonus
  if (window.Skins && window.Skins.addXp) {
    window.Skins.addXp((win ? 400 : 120) + (G.kills || 0) * 20);
  }
  G.defuseActive = false;
  G.vault = null;
  if (G.multiplayer) G.multiplayer.endRound();
  UI.defuse(false, false, 0, false);
  if (document.pointerLockElement) document.exitPointerLock();
  AudioSys.startLobbyMusic();
  UI.end(win, title, sub);
}

function applyQuality(q) {
  setQuality(q); // Blender-pipeline models are high-quality only
  // cap the device pixel ratio on touch devices — phones rarely need 2x+
  // and the extra fill rate is the first thing to melt their battery
  const dprCap = IS_TOUCH ? 1.5 : 2;
  renderer.setPixelRatio(q === 'low' ? 0.75 : q === 'medium' ? 1 : Math.min(dprCap, devicePixelRatio));
  renderer.shadowMap.enabled = q === 'high';
  if (G.world) G.world.applyQuality(q);
}

// ---------------------------------------------------------------- per-frame round logic
const _objCenter = new THREE.Vector3();
const DEFUSE_DURATION = 6.5;
function startDefuse() {
  if (!G.defuseAvailable || G.defuseActive || !G.playerAlive || !G.world) return;
  const distance = Math.hypot(P.pos.x - G.world.objective.pos.x, P.pos.z - G.world.objective.pos.z);
  if (distance > G.world.objective.radius + 0.25) return;
  G.defuseActive = true;
  G.defuseProgress = 0;
  G.vault = null;
  P.vel.set(0, 0, 0);
  P.push.set(0, 0, 0);
  P.crouch = true;
  P.eye = 1.05;
  adsHeld = false;
  if (G.weapons) {
    G.weapons.fireHeld = false;
    G.weapons.firePressed = false;
    G.weapons.root.visible = false;
    G.weapons.adsT = 0;
  }
  UI.scopeView(null);
}

function updateDefuse(dt, inRange) {
  if (!G.defuseActive) {
    UI.defuse(true, false, 0, inRange);
    UI.hint(null);
    return;
  }
  G.defuseProgress = Math.min(1, G.defuseProgress + (dt / DEFUSE_DURATION) * (1 + (G.bots ? G.bots.defusers : 0) * 0.6));
  UI.defuse(true, true, G.defuseProgress, true);
  UI.hint(null);
  const device = G.world.objective.mesh;
  device.rotation.y += dt * 1.4;
  const band = device.children[1];
  if (band && band.material) band.material.emissiveIntensity = 1.4 + (0.5 + Math.sin(G.defuseProgress * Math.PI * 18) * 0.5) * 2.4;
  if (G.defuseProgress >= 1) {
    if (G.multiplayer && G.multiplayer.connected) G.multiplayer.completeDefuse();
    endRound(true, 'DEVICE DEFUSED', 'Hostiles eliminated — the bomb is safe');
  }
}

function updateRound(dt) {
  // bots think in prep-phase names during prep, but everything is "combat" once
  // the assault starts (G.phase stays 'assault' in the round state)
  if (G.bots) { G.bots.phase = G.state === 'playing' ? 'combat' : G.phase; G.bots.defuseAvailable = G.defuseAvailable; }
  // the clock always runs: a round only ends by defuse, detonation, capture or wipe
  G.roundTime -= dt;
  UI.setTimer(Math.max(0, G.roundTime));

  const networkRound = G.multiplayer && G.multiplayer.connected && G.multiplayer.inRound;
  let atkPlayers = 0, defPlayers = 0;
  if (networkRound) {
    for (const player of G.multiplayer.players) {
      const alive = player.id === G.multiplayer.room.playerId
        ? G.playerAlive
        : G.multiplayer.remote.get(player.id)?.alive !== false;
      if (!alive) continue;
      if (player.team === 'atk') atkPlayers++;
      else if (player.team === 'def') defPlayers++;
    }
  } else if (G.playerAlive) {
    if (G.playerTeam === 'atk') atkPlayers++;
    else defPlayers++;
  }
  const atkAlive = G.bots.aliveCount('atk') + atkPlayers;
  const defAlive = G.bots.aliveCount('def') + defPlayers;
  UI.setAlive(atkAlive, defAlive);
  const playerTeamAlive = G.playerTeam === 'atk' ? atkAlive : defAlive;
  const enemyTeamAlive = G.playerTeam === 'atk' ? defAlive : atkAlive;
  if (playerTeamAlive === 0) return endRound(false, 'DEFEAT', 'Your entire squad was eliminated');
  if (enemyTeamAlive === 0) {
    if (G.playerTeam === 'def') {
      return endRound(true, 'VICTORY', 'All attackers eliminated — the site is secure');
    }
    // clock ran out while defusing -> the bomb detonates
    if (G.roundTime <= 0) {
      return endRound(G.playerTeam === 'def', G.playerTeam === 'def' ? 'VICTORY' : 'DEFEAT',
        G.playerTeam === 'def' ? 'Time expired — the bomb detonated, attackers failed' : 'Time expired — the bomb detonated');
    }
    if (!G.defuseAvailable) {
      G.defuseAvailable = true;
      G.objPct = 0;
      UI.objective(null);
      UI.killfeed('Hostiles eliminated — defuse the device');
    }
    const inRange = Math.hypot(P.pos.x - G.world.objective.pos.x, P.pos.z - G.world.objective.pos.z)
      <= G.world.objective.radius + 0.25;
    if (G.defuseActive) {
      updateDefuse(dt, inRange);
    } else if (G.bots && G.bots.defusers > 0) {
      // teammates defusing on their own while we watch / hold angle
      G.defuseProgress = Math.min(1, G.defuseProgress + (dt / DEFUSE_DURATION) * G.bots.defusers * 0.5);
      UI.defuse(true, false, G.defuseProgress, inRange);
      UI.hint(null);
      if (G.defuseProgress >= 1) {
        endRound(true, 'DEVICE DEFUSED', 'Hostiles eliminated — the bomb is safe');
        return;
      }
    } else {
      updateDefuse(dt, inRange);
    }
    return;
  }

  // objective: attackers hold the point to secure it; defenders present stops it
  _objCenter.copy(G.world.objective.pos);
  const r = G.world.objective.radius;
  let atkIn = 0, defIn = 0;
  if (networkRound) {
    for (const player of G.multiplayer.players) {
      const alive = player.id === G.multiplayer.room.playerId
        ? G.playerAlive
        : G.multiplayer.remote.get(player.id)?.alive !== false;
      if (!alive) continue;
      const position = player.id === G.multiplayer.room.playerId
        ? P.pos
        : G.multiplayer.remote.get(player.id)?.group.position;
      if (!position || Math.hypot(position.x - _objCenter.x, position.z - _objCenter.z) >= r) continue;
      if (player.team === 'atk') atkIn++;
      else if (player.team === 'def') defIn++;
    }
  } else if (G.playerAlive && Math.hypot(P.pos.x - _objCenter.x, P.pos.z - _objCenter.z) < r) {
    if (G.playerTeam === 'atk') atkIn++; else defIn++;
  }
  for (const b of G.bots.bots) {
    if (!b.alive) continue;
    const d = Math.hypot(b.pos.x - _objCenter.x, b.pos.z - _objCenter.z);
    if (d > r) continue;
    if (b.team === 'atk') atkIn++; else defIn++;
  }
  if (defIn === 0 && atkIn > 0) G.objPct = Math.min(100, G.objPct + (1.6 + atkIn * 1.4) * dt);
  else if (defIn > 0) G.objPct = Math.max(0, G.objPct - defIn * 8 * dt);
  UI.objective(G.objPct > 0 && G.objPct < 100 ? G.objPct : null);

  // win / lose
  if (G.objPct >= 100) return endRound(G.playerTeam === 'atk', G.playerTeam === 'atk' ? 'VICTORY' : 'DEFEAT',
    G.playerTeam === 'atk' ? 'Objective secured' : 'The attackers secured the objective');
  if (G.roundTime <= 0) return endRound(G.playerTeam === 'def', G.playerTeam === 'def' ? 'VICTORY' : 'DEFEAT',
    G.playerTeam === 'def' ? 'Time expired — the site held' : 'Time expired — the defenders held');
}

function updateHints() {
  if (G.defuseAvailable) {
    UI.hint(null);
    return;
  }
  if (G.state === 'prep' && G.phase === 'drone') {
    UI.hint('SPACE — HOP OVER LOW COVER');
    return;
  }
  const gm = G.gadgets;
  let hint = null;
  const vw = findVaultWindow();
  if (vw) {
    hint = vw.boarded
      ? 'WINDOW BARICADED — DESTROY THE PLANKS, THEN SPACE TO VAULT'
      : 'SPACE — VAULT THROUGH WINDOW';
  } else if (gm.type === 'breach') {
    if (gm.charge) hint = 'G — DETONATE BREACH CHARGE';
    else if (gm.canPlace()) hint = 'G — PLACE BREACH CHARGE';
    else if (gm.charges > 0) hint = 'Look at a soft wall or barricade';
  } else if (gm.type === 'wire') {
    hint = gm.canPlace() ? 'G — PLACE BARBED WIRE' : 'NO WIRE LEFT';
  } else if (gm.type === 'alarm') {
    hint = gm.canPlace() ? 'G — PLACE PROXIMITY ALARM' : 'NO ALARMS LEFT';
  } else if (gm.flashes > 0) {
    hint = 'G — THROW FLASHBANG';
  }
  if (!hint && G.playerAlive) {
    const w = G.weapons, d = w.def;
    if (d && w.ammoState.mag === 0 && w.ammoState.reserve > 0) hint = 'R — RELOAD';
    else if (d && w.ammoState.mag <= d.mag * 0.25 && w.ammoState.reserve > 0) hint = 'Ammo low — R to reload';
  }
  UI.hint(hint);
}

function updateSpectate(dt) {
  if (!G.specTarget || !G.specTarget.alive) advanceSpectate();
  const t = G.specTarget;
  if (t) {
    // free-look while the mouse moves; otherwise drift back to the teammate's aim
    const moved = Math.abs(P.yaw - G._specPY) + Math.abs(P.pitch - G._specPP);
    G._specPY = P.yaw; G._specPP = P.pitch;
    if (moved > 1e-4) G._specFree = 1.6; else G._specFree = Math.max(0, G._specFree - dt);
    if (G._specFree <= 0) {
      const want = t.yaw + Math.PI; // bot forward is (sin,0,cos); camera forward is (-sin,-cos)
      const d = ((want - P.yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      P.yaw += d * Math.min(1, dt * 4);
      P.pitch += (0 - P.pitch) * Math.min(1, dt * 4);
    }
    const pos = t.group ? t.group.position : t.pos;
    camera.position.set(pos.x, pos.y + 1.55, pos.z);
    UI.setSpectateName(t.name);
  } else {
    // nobody left to watch: slow orbit at eye level over the spot where you fell
    P.yaw += dt * 0.25;
    P.pitch *= 0.98;
    camera.position.set(P.pos.x, P.pos.y + 1.6, P.pos.z);
    UI.setSpectateName(null);
  }
  camera.rotation.y = P.yaw;
  camera.rotation.x = P.pitch;
  camera.rotation.z = 0;
  UI.crosshair(0, false);
}

function aliveBots(team) {
  if (!G.bots) return [];
  return G.bots.bots.filter((b) => b.alive && (!team || b.team === team));
}

// Switch to the next living teammate (or the first one when nothing is targeted).
function advanceSpectate() {
  const remotePlayers = G.multiplayer && G.multiplayer.inRound
    ? [...G.multiplayer.remote.values()].filter((player) => player.alive)
    : [];
  const teammates = aliveBots(G.playerTeam).concat(remotePlayers.filter((player) => player.team === G.playerTeam));
  const allAlive = aliveBots(null).concat(remotePlayers);
  const list = teammates.length ? teammates : allAlive;
  if (!list.length) { G.specTarget = null; return; }
  const cur = list.indexOf(G.specTarget);
  G.specTarget = list[(cur + 1) % list.length];
  G._specFree = 0;
  P.yaw = G.specTarget.yaw + Math.PI;
  P.pitch = 0;
  G._specPY = P.yaw; G._specPP = P.pitch;
}

function updatePreparation(dt) {
  if (!G.prepMenuOpen) {
    if (G.phase === 'drone') {
      updateDrone(dt);
    } else {
      updatePlayer(dt);
      // pose the viewmodel during prep too: weapons.update only ran in the
      // playing state, so the un-posed gun sat collapsed inside the camera
      // (black shapes filling the screen) until the assault started
      G.weapons.root.visible = true;
      G.weapons.update(dt, {
        sprint: !!G._sprint, moving: !!G._moving, ads: !!G._ads,
        alive: true, dead: false,
      });
    }
    // defenders use prep time to roam the site and set up utility; during the
    // drone flight the player is the drone, so bots ignore them
    if (G.bots) {
      G.bots.phase = G.phase;
      G.bots.defuseAvailable = false;
      if (!remoteBotsActive()) {
        const eye = new THREE.Vector3(P.pos.x, P.pos.y + 1.5, P.pos.z);
        G.bots.update(dt, eye, G.phase === 'drone' ? false : G.playerAlive, P.crouch);
      } else {
        G.bots.updateRemote(dt);
      }
    }
    if (G.phase === 'defender-setup' && G.playerTeam === 'def' && G.gadgets) {
      UI.hint(G.gadgets.canPlace()
        ? (G.gadgets.type === 'wire' ? 'G — PLACE BARBED WIRE' : 'G — PLACE PROXIMITY ALARM')
        : 'NO UTILITY LEFT');
    } else {
      UI.hint(G.phase === 'drone' ? 'SPACE — HOP OVER LOW COVER' : null);
    }
  }
  // the prep clock keeps running even while the loadout editor is open
  G.phaseTime = Math.max(0, G.phaseTime - dt);
  UI.updatePreparation(G.phaseTime);
  if (G.phaseTime <= 0) {
    beginAssault();
    return;
  }
  G.world.update(dt);
}

// ---------------------------------------------------------------- main loop
const clock = new THREE.Clock();
let hintT = 0;

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());

  if (G.state === 'playing' && G.world) {
    if (G.playerAlive) {
      updatePlayer(dt);
      const st = {
        sprint: !!G._sprint,
        moving: !!G._moving,
        ads: !!G._ads,
        alive: !G.defuseActive,
        dead: !!G.defuseActive,
      };
      G.weapons.update(dt, st);
      if (!G.defuseActive) G.gadgets.update(dt);
      hintT -= dt;
      if (hintT <= 0) { hintT = 0.25; updateHints(); }
      UI.crosshair(G.weapons.currentSpread(st) * 620, !G.defuseActive && G.weapons.adsT < 0.6 && !G.weapons._ovTier);
    } else {
      updateSpectate(dt);
      G.weapons.update(dt, { sprint: false, moving: false, ads: false, alive: false, dead: true });
      G.gadgets.update(dt);
    }
    G.bots._playerFeet = G.bots._playerFeet || new THREE.Vector3();
    G.bots._playerFeet.set(P.pos.x, P.pos.y, P.pos.z);
    if (!remoteBotsActive()) {
      G.bots.update(dt, new THREE.Vector3(P.pos.x, P.pos.y + P.eye, P.pos.z), G.playerAlive, P.crouch);
    } else {
      G.bots.updateRemote(dt);
    }
    G.world.update(dt);
    updateRound(dt);

    // flashbang whiteout decay
    if (G._flashT > 0) {
      G._flashT -= dt;
      UI.setFlash(G._flashStr * Math.max(0, G._flashT / 2.4));
    }
  } else if (G.state === 'prep' && G.world) {
    updatePreparation(dt);
  } else if (G.state === 'menu' && G.world) {
    // slow orbit over the map as a menu backdrop
    G.menuOrbit += dt * 0.08;
    const R = 16;
    camera.position.set(Math.cos(G.menuOrbit) * R, 10, Math.sin(G.menuOrbit) * R);
    camera.lookAt(0, 1, 0);
    G.world.update(dt);
  }
  syncTouchLayer(G.state);
  if (G.multiplayer) {
    G.multiplayer.update(dt, G.multiplayer.inRound ? {
      pos: P.pos,
      yaw: P.yaw,
      hp: G.hp,
      alive: G.playerAlive,
    } : null);
    if (G.multiplayer.inRound && G.multiplayer.room && G.multiplayer.room.host && G.roomBotsOn && G.bots) {
      G._botNetT = (G._botNetT || 0) - dt;
      if (G._botNetT <= 0) {
        G._botNetT = 0.12;
        G.multiplayer.broadcastBotState(G.bots.bots.map((b) => [
          b.id,
          +b.pos.x.toFixed(2), +b.pos.y.toFixed(2), +b.pos.z.toFixed(2),
          +b.group.rotation.y.toFixed(2), b.alive ? 1 : 0,
        ]));
      }
    }
  }

  UI.tick(dt);
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------- boot
UI.setAttachmentData(ATTACHMENTS);
UI.setContentCatalog(MAP_CATALOG, OPERATORS, SKINS);
UI.init({
  onUiClick: () => {
    AudioSys.init();
    AudioSys.uiClick();
    if (G.state === 'menu' || G.state === 'lobby' || G.state === 'prep') AudioSys.startLobbyMusic();
  },
  onLobbyEnter: () => { G.state = 'lobby'; AudioSys.startLobbyMusic(); },
  onBackLobby: () => { G.state = 'menu'; AudioSys.startLobbyMusic(); },
  onProfileChange: (loadout) => {
    if (G.multiplayer && G.multiplayer.connected) G.multiplayer.updateProfile(loadout.operatorId, loadout.skinId);
    if (G.weapons) {
      const selected = getOperator(loadout.operatorId);
      G.weapons.setAppearance(getSkin(loadout.skinId).colors || selected.colors);
    }
  },
  onDeploy: (loadout) => startRound(loadout).catch((error) => {
    console.error('Could not prepare operation:', error);
    UI.showLoadError(error.message);
  }),
  onBeginAssault: () => beginAssault(true),
  onOpenPrepLoadout: () => { G.prepMenuOpen = true; },
  onApplyPrepLoadout: (loadout) => {
    G.loadout = loadout;
    G.weapons.reset(loadout);
    const operator = getOperator(loadout.operatorId);
    G.weapons.setAppearance(getSkin(loadout.skinId).colors || operator.colors);
    G.gadgets.reset(loadout.gadget);
    G.prepMenuOpen = false;
  },
  onResume: () => resumeGame(),
  onAbort: () => backToMenu(),
  onAgain: () => {
    if (G.multiplayer && G.multiplayer.connected) {
      if (G.multiplayer.room.host) startHostedRoom();
      else UI.multiplayerStatus('Waiting for the host to restart the operation.');
    } else startRound(G.loadout).catch((error) => {
      console.error('Could not prepare operation:', error);
      UI.showLoadError(error.message);
    });
  },
  onMenu: () => backToMenu(),
  onSettings: (s) => { AudioSys.setVolume(s.volume / 100); applyQuality(s.quality); },
  onHostRoom: (name) => connectRoom('host', name),
  onJoinRoom: (name, code) => connectRoom('join', name, code),
  onStartRoom: () => startHostedRoom(),
  onSetSide: (team) => {
    if (G.multiplayer && G.multiplayer.connected) G.multiplayer.setTeam(team);
  },
  onLeaveRoom: () => {
    if (G.multiplayer) G.multiplayer.leave();
    G.state = 'menu';
    AudioSys.startLobbyMusic();
    UI.enterLobby();
  },
});

G.multiplayer = new MultiplayerClient(scene, {
  onJoined: (room) => UI.multiplayerJoined(room),
  onPlayers: (players) => UI.multiplayerPlayers(players, G.multiplayer && G.multiplayer.room),
  onHostTransfer: () => UI.multiplayerStatus('The previous host left. You are now the room host.'),
  onStart: (config) => {
    if (G.state !== 'prep' && G.state !== 'playing' && G.state !== 'loading') {
      const room = G.multiplayer && G.multiplayer.room;
      const team = room && config && config.teams && config.teams[room.playerId];
      if (team !== 'atk' && team !== 'def') {
        UI.multiplayerStatus('The room did not assign this player a team. Restart the room and try again.');
        return;
      }
      G.multiplayer.room.team = team;
      const matchConfig = { mapId: config.mapId, team, bots: !!config.bots, teams: config.teams || {} };
      UI.setSharedMatchConfig(matchConfig);
      startRound(UI.copyLoadout(), matchConfig).catch((error) => {
        console.error('Could not prepare operation:', error);
        UI.showLoadError(error.message);
      });
    }
  },
  onDisconnected: (intentional) => {
    if (!intentional) {
      G.multiplayer.endRound();
      if (G.state !== 'playing') UI.multiplayerLeft();
      UI.multiplayerStatus('Disconnected from the room host. You can host or join again.');
    }
  },
  onError: (message) => UI.multiplayerStatus(message),
  onBotDamage: (message) => {
    // Only the host simulates the relayed bots authoritatively; everyone else
    // learns about bot deaths through the botDown relay instead.
    const room = G.multiplayer && G.multiplayer.room;
    if (!room || !room.host || !G.bots || G.state !== 'playing') return;
    const bot = G.bots.bots.find((candidate) => candidate.id === message.botId);
    if (!bot || !bot.alive) return;
    bot.lastAttacker = message.playerName;
    const wasAlive = bot.alive;
    G.bots.damage(bot, message.damage, message.head, false, false);
    if (wasAlive && !bot.alive) {
      G.multiplayer.reportBotDown(bot, message.playerId, message.playerName, message.head, message.melee);
    }
  },
  onBotDown: (message) => {
    const room = G.multiplayer && G.multiplayer.room;
    if (!room || !G.bots) return;
    // the host already shows its own feed from its local simulation
    if (!room.host) {
      const bot = G.bots.bots.find((candidate) => candidate.id === message.botId);
      let msg = `${message.killerName} ▸ ${bot ? bot.name : 'Bot'}`;
      if (message.head) msg += '  (HEADSHOT)';
      else if (message.melee) msg += '  (MELEE)';
      UI.killfeed(msg);
      if (message.killerId === room.playerId) {
        UI.hitmarker(true);
        AudioSys.killConfirm();
      }
    }
  },
  onBotState: (bots) => {
    if (G.bots) G.bots.applyRemote(bots);
  },
  onPing: (ms) => UI.multiplayerPing(ms),
  onPlayerDamage: (message) => {
    if (!G.multiplayer || !G.multiplayer.room || message.targetId !== G.multiplayer.room.playerId) return;
    const attacker = G.multiplayer.remote.get(message.attackerId);
    const wasAlive = G.playerAlive;
    G.damagePlayer(message.damage, attacker && attacker.group.position, message.attackerName, message.head);
    if (wasAlive && !G.playerAlive && message.attackerId && message.attackerId !== G.multiplayer.room.playerId) {
      G.multiplayer.reportKill(message.targetId, message.attackerId, message.head);
    }
  },
  onKill: (message) => {
    const room = G.multiplayer && G.multiplayer.room;
    if (!room) return;
    const nameOf = (id) => {
      const p = (G.multiplayer.players || []).find((entry) => entry.id === id);
      return p ? p.name : 'Operator';
    };
    if (message.killer === room.playerId) {
      UI.killfeed(`You ▸ ${nameOf(message.victim)}${message.head ? ' (HEADSHOT)' : ''}`);
      UI.hitmarker(true);
      AudioSys.killConfirm();
    } else {
      UI.killfeed(`${nameOf(message.killer)} ▸ ${nameOf(message.victim)}${message.head ? ' (HEADSHOT)' : ''}`);
    }
  },
  onRemoteDeath: () => {},
  onRoundEnd: (winnerTeam) => {
    if (G.state === 'end' || G.state === 'menu') return;
    const won = winnerTeam === G.playerTeam;
    endRound(won, won ? 'DEVICE DEFUSED' : 'DEFEAT', won
      ? 'Hostiles eliminated — the bomb is safe'
      : 'Your squad was eliminated before the device was defused');
  },
});

function startHostedRoom() {
  try {
    G.loadout = UI.copyLoadout();
    G.multiplayer.startRound({
      team: G.loadout.team,
      mapId: G.loadout.mapId,
      bots: UI._roomBots !== false,
    });
  } catch (error) {
    UI.multiplayerStatus(error.message);
  }
}

async function connectRoom(action, name, code = '') {
  UI.multiplayerStatus(action === 'host' ? 'Creating room…' : 'Joining room…');
  try {
    const profile = UI.copyLoadout();
    if (action === 'host') await G.multiplayer.host(name, profile.operatorId, profile.skinId);
    else await G.multiplayer.join(name, code, profile.operatorId, profile.skinId);
    // team choice is NOT auto-sent here: the room alternates players onto
    // opposing teams until someone explicitly picks a side in the lobby
  } catch (error) {
    UI.multiplayerStatus(error.message);
  }
}

// menu backdrop world
G.world = new GameMap(scene);
applyQuality(UI.settings.quality);
camera.position.set(0, 12, 16);
initTouch(G, P, {
  sens: () => UI.settings.sens,
  pause: () => pauseGame(),
});
UI.enterLobby();
frame();