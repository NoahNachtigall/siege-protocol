// bots.js — 5v5 AI: smoothed steering, FOV + team comms, cover seeking,
// ammo/reload discipline, flanker roles, focus fire, scanning idle sweep.
import * as THREE from 'three';
import { AudioSys } from './audio.js';
import { buildModel, hasModel, isHigh } from './assets.js';

const ATK_NAMES = ['Vantage', 'Hornet', 'Bulwark', 'Wisp', 'Wayfinder'];
const DEF_NAMES = ['Sentinel', 'Onyx', 'Rook', 'Havoc', 'Viper'];

const skinMat = new THREE.MeshStandardMaterial({ color: 0xc9a184, roughness: 0.9 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.85 });
const vestMat = new THREE.MeshStandardMaterial({ color: 0x181a1d, roughness: 0.9, side: THREE.DoubleSide });
const atkMat = new THREE.MeshStandardMaterial({ color: 0x2e6db3, roughness: 0.85 });
const defMat = new THREE.MeshStandardMaterial({ color: 0xb3542e, roughness: 0.85 });
const gunMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.4, metalness: 0.7 });

const WALK = 2.3, RUN = 2.9, ACCEL = 13, TURN = 9;
const FOV_COS = Math.cos(1.22); // ~70° half-angle: flanking actually works

function buildBotMesh(team) {
  // High quality: Blender operator model (same part names, head/body hit flags).
  if (isHigh() && hasModel('op:' + team)) {
    const g = buildModel('op:' + team);
    const head = g.getObjectByName('head');
    const torso = g.getObjectByName('torso');
    if (head) head.userData.part = 'head';
    if (torso) torso.userData.part = 'body';
    // cosmetic bot skins: random finish accent on vest + helmet (per-bot clones)
    const ACCENTS = ['#28332f', '#53695b', '#37507a', '#7a3a3a', '#4a463c', '#2a4a5a'];
    for (const pn of ['vest', 'helmet']) {
      const msh = g.getObjectByName(pn);
      if (msh) {
        msh.material = msh.material.clone();
        msh.material.color.set(ACCENTS[(Math.random() * ACCENTS.length) | 0]);
      }
    }
    return { group: g, head, torso };
  }
  const g = new THREE.Group();
  const uniform = team === 'atk' ? atkMat : defMat;

  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.82, 0.22), darkMat);
  legs.position.y = 0.41;
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.58, 0.28), uniform);
  torso.position.y = 1.12;
  const vest = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.4, 0.33), vestMat);
  vest.position.y = 1.14;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 10), skinMat);
  head.position.y = 1.56;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), vestMat);
  helmet.position.y = 1.58;
  const armL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), uniform);
  armL.position.set(-0.29, 1.12, 0.05);
  const armR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.1), uniform);
  armR.position.set(0.29, 1.12, 0.12);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.55), gunMat);
  gun.position.set(0.16, 1.28, 0.3);

  g.add(legs, torso, vest, head, helmet, armL, armR, gun);
  head.userData.part = 'head';
  torso.userData.part = 'body';
  return { group: g, head, torso };
}

class Bot {
  constructor(id, name, team, pos) {
    this.id = id; this.name = name; this.team = team;
    this.pos = pos.clone();
    this.yaw = team === 'def' ? Math.PI : 0;
    this.hp = 100;
    this.alive = true;
    this.blindT = 0; this.stunT = 0;
    this.path = null; this.pathI = 0; this.leg = 'obj';
    this.retargetT = Math.random() * 2;
    this.fireCd = 0; this.burst = 0; this.burstPause = 0;
    this.reactionT = 0;
    this.enemy = null;
    this.losT = Math.random() * 0.2;
    this.visibleEnemy = null;
    this.visibleKey = null;
    this.peekT = 1 + Math.random() * 3;
    this.peeking = false;
    this.peekOffset = new THREE.Vector3();
    this.holdPoint = pos.clone();
    this.holdYaw = this.yaw;
    this.strafeDir = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.stuckT = 0;
    this.avoidT = 0; this.avoidSide = 1;
    this.lastCheck = pos.clone();
    this.deathT = 0;
    this.walkPhase = Math.random() * 6;

    // --- natural movement ---
    this.vel = new THREE.Vector3();
    this.lean = 0;
    this.scanPhase = Math.random() * 6;

    // --- site setup / defuse ---
    this.utility = team === 'def' ? 2 : 0;   // wire + alarm charges to place
    this.setupTarget = null;
    this.setupT = 1.0;
    this.defusing = false;

    // --- mind ---
    this.mag = 24; this.reloadT = 0;
    this.lastSeen = null;          // {pos, t} team-comms memory
    this.alertT = 0;
    this.coverT = Math.random() * 0.6;
    this.coverPoint = null;
    this.flank = false;
    this.reactionBase = 0.2 + Math.random() * 0.28;
    this.skill = 0.8 + Math.random() * 0.45; // accuracy personality
    this.aggro = 0.7 + Math.random() * 0.6;
    this.noise = new THREE.Vector2(Math.random() - 0.5, Math.random() - 0.5);

    const { group, head, torso } = buildBotMesh(team);
    this.group = group; this.headMesh = head; this.torsoMesh = torso;
    head.userData.botRef = this;
    torso.userData.botRef = this;
    group.position.copy(this.pos);
  }
}

export class BotManager {
  constructor(scene, game) {
    this.scene = scene;
    this.game = game; // { world, ui, playerCtl }
    this.root = new THREE.Group();
    scene.add(this.root);
    this.bots = [];
    this.hitMeshes = [];
    this._ray = new THREE.Raycaster();
    this._v = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._v3 = new THREE.Vector3();
    this.time = 0;
    this.phase = 'prep';        // synced from main each frame
    this.defuseAvailable = false;
    this.defusers = 0;
  }

  // proximity alarm: share an intruder position with all defender bots
  alertAt(pos) {
    for (const bot of this.bots) {
      if (!bot.alive || bot.team !== 'def') continue;
      bot.lastSeen = { pos: pos.clone(), t: this.time };
      bot.alertT = Math.max(bot.alertT, 5);
    }
  }

  // humans: optional {atk, def} counts of human players per team (multiplayer
  // custom matches). Without it, solo behavior: the player fills one seat.
  spawn(humans) {
    const world = this.game.world;
    const playerTeam = this.game.playerTeam === 'def' ? 'def' : 'atk';
    let atkHumans;
    let defHumans;
    if (humans) {
      atkHumans = Math.max(0, humans.atk | 0);
      defHumans = Math.max(0, humans.def | 0);
    } else {
      const playerSlots = Math.max(1, this.game.multiplayer && this.game.multiplayer.connected
        ? this.game.multiplayer.players.length
        : 1);
      atkHumans = playerTeam === 'atk' ? playerSlots : 0;
      defHumans = playerTeam === 'def' ? playerSlots : 0;
    }
    const occupied = [
      ...world.spawnAttack.slice(0, atkHumans),
      ...world.spawnDef.slice(0, defHumans),
    ].map((pos) => pos.clone());
    const attackSpawns = world.spawnAttack.slice(atkHumans);
    const defendSpawns = world.spawnDef.slice(defHumans);
    const attackerCount = Math.max(0, 5 - atkHumans);
    const defenderCount = Math.max(0, 5 - defHumans);
    for (let i = 0; i < attackerCount; i++) {
      const n = ATK_NAMES[i % ATK_NAMES.length];
      const pos = this._pickSpawn(world, attackSpawns, occupied);
      const bot = this._add(new Bot(i, n, 'atk', pos));
      if (i === 0 || i === 2) { bot.flank = true; bot.leg = 'mid'; } // two flankers per round
      occupied.push(pos);
    }
    for (let i = 0; i < defenderCount; i++) {
      const n = DEF_NAMES[i % DEF_NAMES.length];
      const pos = this._pickSpawn(world, defendSpawns, occupied);
      this._add(new Bot(100 + i, n, 'def', pos));
      occupied.push(pos);
    }
  }

  // Host-authoritative multiplayer: the host simulates the bots and relays
  // their transforms; clients store the relayed targets here and interpolate
  // between them via updateRemote() so movement looks smooth at 8 Hz.
  applyRemote(list) {
    for (const rec of list) {
      if (!Array.isArray(rec) || rec.length < 6) continue;
      const bot = this.bots.find((b) => b.id === rec[0]);
      if (!bot) continue;
      bot.netTarget = bot.netTarget || new THREE.Vector3();
      bot.netTarget.set(rec[1], rec[2], rec[3]);
      bot.group.rotation.y = rec[4];
      const wasAlive = bot.alive;
      bot.alive = rec[5] !== 0;
      bot.group.visible = bot.alive;
      if (wasAlive && !bot.alive) bot.vel.set(0, 0, 0);
      // a resurrected bot (host state says alive again) must become hittable
      // again — damage() removes its meshes from the list when it dies
      if (!wasAlive && bot.alive) {
        if (this.hitMeshes.indexOf(bot.headMesh) < 0) this.hitMeshes.push(bot.headMesh);
        if (this.hitMeshes.indexOf(bot.torsoMesh) < 0) this.hitMeshes.push(bot.torsoMesh);
      }
    }
  }

  updateRemote(dt) {
    const k = Math.min(1, dt * 10);
    for (const bot of this.bots) {
      if (!bot.netTarget) continue;
      bot.pos.lerp(bot.netTarget, k);
      bot.group.position.copy(bot.pos);
    }
  }

  _pickSpawn(world, anchors, occupied) {
    const candidates = [];
    const isClear = (pos) => {
      if (pos.x < -15.3 || pos.x > 15.3 || pos.z < -9.3 || pos.z > 15.3) return false;
      if (world.nav.length && world.nav[world.nearestNode(pos)].pos.distanceToSquared(pos) > 9) return false;
      for (const rec of world.colliders) {
        const box = rec.box;
        if (box.min.y >= pos.y + 1.7 - 0.03 || box.max.y <= pos.y + 0.06) continue;
        if (world._overlapXZ(pos.x, pos.z, 0.32, box)) return false;
      }
      return true;
    };

    for (const anchor of anchors) {
      for (let i = 0; i < 12; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.sqrt(Math.random()) * 0.8;
        const pos = anchor.clone();
        pos.x += Math.cos(angle) * radius;
        pos.z += Math.sin(angle) * radius;
        pos.y = world.groundAt(pos, 0.32);
        if (!isClear(pos)) continue;
        const nearest = occupied.reduce((best, other) => Math.min(best, pos.distanceTo(other)), Infinity);
        if (nearest >= 1.3) candidates.push({ pos, score: nearest + Math.random() * 0.8 });
      }
      const pos = anchor.clone();
      pos.y = world.groundAt(pos, 0.32);
      if (isClear(pos)) {
        const nearest = occupied.reduce((best, other) => Math.min(best, pos.distanceTo(other)), Infinity);
        if (nearest >= 1.3) candidates.push({ pos, score: nearest + Math.random() * 0.8 });
      }
    }

    if (!candidates.length) {
      let fallback = null, bestGap = -Infinity;
      for (const anchor of anchors) {
        const pos = anchor.clone();
        pos.y = world.groundAt(pos, 0.32);
        if (!isClear(pos)) continue;
        const nearest = occupied.reduce((best, other) => Math.min(best, pos.distanceTo(other)), Infinity);
        if (nearest > bestGap) { fallback = pos; bestGap = nearest; }
      }
      const fb = fallback || anchors[0].clone();
      fb.y = world.groundAt(fb, 0.32);
      return fb;
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates[Math.floor(Math.random() * Math.min(8, candidates.length))].pos;
  }

  _add(bot) {
    this.root.add(bot.group);
    this.hitMeshes.push(bot.headMesh, bot.torsoMesh);
    this.bots.push(bot);
    return bot;
  }

  aliveCount(team) { return this.bots.filter((b) => b.alive && b.team === team).length; }

  stunBots(pos, radius, dur) {
    for (const b of this.bots) {
      if (!b.alive) continue;
      if (b.pos.distanceTo(pos) < radius) {
        b.stunT = Math.max(b.stunT, dur);
        b.path = null;
        b.vel.set(0, 0, 0);
      }
    }
  }

  damage(bot, dmg, head, byPlayer, melee = false) {
    if (!bot.alive) return;
    bot.hp -= dmg;
    if (bot.hp <= 0) {
      bot.alive = false;
      bot.deathT = 0;
      // remove from hittable list so bullets/destruction pass through
      let i = this.hitMeshes.indexOf(bot.headMesh); if (i >= 0) this.hitMeshes.splice(i, 1);
      i = this.hitMeshes.indexOf(bot.torsoMesh); if (i >= 0) this.hitMeshes.splice(i, 1);
      const killer = byPlayer ? 'You' : (melee ? 'You' : bot.lastAttacker || '?');
      let msg = `${killer} ▸ ${bot.name}`;
      if (head) msg += '  (HEADSHOT)';
      else if (melee) msg += '  (MELEE)';
      this.game.ui.killfeed(msg);
      if (byPlayer) { this.game.ui.hitmarker(true); AudioSys.killConfirm(); }
      // survivors of the losing side fall back toward the objective
      if (this.game.world && this.game.world.objective) {
        const obj = this.game.world.objective.pos;
        for (const mate of this.bots) {
          if (mate.alive && mate.team === bot.team) {
            mate.holdPoint.lerp(obj, 0.35);
            mate.alertT = Math.max(mate.alertT, 2.5);
          }
        }
      }
      this.game.onKill && this.game.onKill(bot, byPlayer);
    } else if (byPlayer) {
      this.game.ui.hitmarker(false);
      AudioSys.hitmarker();
    }
  }

  _los(from, to) {
    const world = this.game.world;
    this._v.copy(to).sub(from);
    const dist = this._v.length();
    if (dist < 0.001) return { visible: true, dist };
    this._ray.set(from, this._v.normalize());
    this._ray.far = Math.max(0.01, dist - 0.25);
    const hits = this._ray.intersectObjects(world.solids, false);
    return { visible: hits.length === 0, dist };
  }

  _botEye(bot, out) { return out.copy(bot.pos).setY(bot.pos.y + 1.55); }

  // nearest point near the bot whose eye is hidden from the threat (cover)
  _findCover(bot, threatPos) {
    const world = this.game.world;
    const threat = this._botEye({ pos: threatPos }, new THREE.Vector3());
    let best = null, bestScore = Infinity;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + bot.id;
      for (const r of [1.6, 2.8]) {
        const px = bot.pos.x + Math.cos(a) * r;
        const pz = bot.pos.z + Math.sin(a) * r;
        const cand = new THREE.Vector3(px, bot.pos.y, pz);
        // not inside geometry
        let solid = false;
        for (const rec of world.colliders) {
          if (world._overlapXZ(px, pz, 0.32, rec.box)) { solid = true; break; }
        }
        if (solid) continue;
        const ce = new THREE.Vector3(px, bot.pos.y + 1.55, pz);
        if (this._los(ce, threat).visible) continue; // open = not cover
        const d = Math.hypot(px - bot.pos.x, pz - bot.pos.z);
        const score = d + (r < 2 ? 0 : 0.6);
        if (score < bestScore) { bestScore = score; best = cand; }
      }
    }
    return best;
  }

  update(dt, playerEye, playerAlive, playerCrouch) {
    const world = this.game.world;
    this.time += dt;
    this.defusers = 0;
    this._playerCrouch = !!playerCrouch;
    const enemiesOf = (team) => {
      const list = this.bots.filter((b) => b.alive && b.team !== team);
      if (team !== this.game.playerTeam && playerAlive) {
        list.push({ isPlayer: true, pos: this._playerFeet, eye: playerEye });
      }
      return list;
    };

    this._playerFeet = this._playerFeet || new THREE.Vector3();

    for (const bot of this.bots) {
      if (!bot.alive) {
        // death fall animation
        if (bot.deathT < 0.6) {
          bot.deathT += dt;
          const k = Math.min(1, bot.deathT / 0.5);
          bot.group.rotation.x = -Math.PI / 2 * k;
          bot.group.position.y = bot.pos.y - k * 0.1;
        }
        continue;
      }
      if (bot.blindT > 0) bot.blindT -= dt;
      if (bot.stunT > 0) {
        bot.stunT -= dt;
        bot.group.position.copy(bot.pos);
        bot.group.rotation.z = Math.sin(performance.now() * 0.02 + bot.id) * 0.08;
        continue;
      }
      bot.group.rotation.z = 0;
      if (bot.alertT > 0) bot.alertT -= dt;
      if (bot.reloadT > 0) {
        bot.reloadT -= dt;
        if (bot.reloadT <= 0) bot.mag = 24;
      }

      // ---- perception (throttled, FOV cone + close peripheral) ----
      bot.losT -= dt;
      if (bot.losT <= 0) {
        bot.losT = 0.16;
        bot.visibleEnemy = null;
        let bestKey = null;
        let bestD = 32, bestHp = Infinity;
        const eye = this._botEye(bot, new THREE.Vector3());
        const fwdX = Math.sin(bot.yaw), fwdZ = Math.cos(bot.yaw);
        for (const e of enemiesOf(bot.team)) {
          const ee = e.isPlayer ? e.eye : this._botEye(e, new THREE.Vector3());
          const ep = e.isPlayer ? (e.pos || this._playerFeet) : e.pos;
          const dx = ep.x - bot.pos.x, dz = ep.z - bot.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 32) continue;
          // vision cone; anything closer than 6m is seen peripherally
          const facing = dist > 0.01 ? (dx / dist) * fwdX + (dz / dist) * fwdZ : 1;
          if (facing < FOV_COS && dist > 6) continue;
          const { visible } = this._los(eye, ee);
          if (!visible) continue;
          const hp = e.isPlayer ? 100 : e.hp;
          // focus fire: prefer the weakest target, ties break on distance
          if (dist < bestD - 0.5 || (Math.abs(dist - bestD) <= 0.5 && hp < bestHp)) {
            bestD = dist; bestHp = hp; bot.visibleEnemy = e;
            bestKey = e.isPlayer ? 'player' : e.id;
          }
        }
        if (bot.visibleEnemy && bestKey !== bot.visibleKey) {
          bot.visibleKey = bestKey;
          bot.reactionT = bot.reactionBase * (bot.visibleEnemy.isPlayer ? 0.85 : 1);
          // team comms: tell everyone nearby where the enemy is
          const ep = bot.visibleEnemy.isPlayer ? (bot.visibleEnemy.pos || this._playerFeet) : bot.visibleEnemy.pos;
          for (const mate of this.bots) {
            if (!mate.alive || mate.team !== bot.team || mate === bot) continue;
            if (mate.pos.distanceTo(bot.pos) < 28) {
              mate.lastSeen = { pos: ep.clone(), t: this.time };
              mate.alertT = Math.max(mate.alertT, 2);
            }
          }
        }
        if (bot.visibleEnemy) {
          const ep = bot.visibleEnemy.isPlayer ? (bot.visibleEnemy.pos || this._playerFeet) : bot.visibleEnemy.pos;
          bot.lastSeen = { pos: ep.clone(), t: this.time };
        } else bot.visibleKey = null;
      }

      let moveX = 0, moveZ = 0, speed = 0;
      const enemy = bot.visibleEnemy;
      const knownEnemy = enemy || (bot.lastSeen && this.time - bot.lastSeen.t < 7 ? bot.lastSeen : null);

      if (enemy) {
        // ---- combat ----
        const ePos = enemy.isPlayer ? enemy.pos || this._playerFeet : enemy.pos;
        const toE = this._v3.copy(ePos).sub(bot.pos); toE.y = 0;
        const dist = toE.length();
        const wantYaw = Math.atan2(toE.x, toE.z);
        let dy = wantYaw - bot.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        bot.yaw += dy * Math.min(1, dt * TURN);
        bot.holdYaw = bot.yaw;

        if (bot.reactionT > 0) bot.reactionT -= dt;
        else if (bot.reloadT <= 0) {
          bot.fireCd -= dt;
          if (bot.burstPause > 0) bot.burstPause -= dt;
          else if (bot.burst <= 0) { bot.burst = 2 + Math.floor(Math.random() * 3); }
          else if (bot.fireCd <= 0 && bot.mag > 0) {
            bot.burst--;
            bot.fireCd = 0.11 + Math.random() * 0.05;
            bot.mag--;
            if (bot.burst <= 0) bot.burstPause = (0.35 + Math.random() * 0.6) * (dist > 12 ? 1.3 : 1);
            if (bot.mag <= 0) { bot.reloadT = 2.1 + Math.random() * 0.5; bot.coverPoint = null; }
            this._botShoot(bot, enemy, dist, ePos);
          }
        }

        // seek cover while reloading or between bursts when hurt
        bot.coverT -= dt;
        if ((bot.reloadT > 0 || bot.hp < 45) && bot.coverT <= 0) {
          bot.coverT = 0.6;
          bot.coverPoint = bot.coverPoint || this._findCover(bot, ePos);
        }

        // strafe / range discipline
        bot.strafeT -= dt;
        if (bot.strafeT <= 0) { bot.strafeT = 0.6 + Math.random() * 1.1; bot.strafeDir *= -1; }
        const side = this._v2.set(Math.cos(bot.yaw), 0, -Math.sin(bot.yaw));
        const strafeW = 0.55 * bot.aggro;
        moveX = side.x * bot.strafeDir * strafeW;
        moveZ = side.z * bot.strafeDir * strafeW;
        if (dist > 0.01) {
          if (dist > 11 && bot.team === 'atk') { moveX += toE.x / dist * 0.75; moveZ += toE.z / dist * 0.75; }
          if (dist < 3.2) { moveX -= toE.x / dist * 0.6; moveZ -= toE.z / dist * 0.6; }
        }
        speed = bot.reloadT > 0 ? 2.0 : 1.5 + bot.aggro * 0.3;

        // divert to cover while reloading
        if (bot.reloadT > 0 && bot.coverPoint) {
          const toC = this._v.copy(bot.coverPoint).sub(bot.pos); toC.y = 0;
          if (toC.length() > 0.3) {
            toC.normalize();
            moveX = moveX * 0.3 + toC.x; moveZ = moveZ * 0.3 + toC.z;
            speed = 2.6;
          } else bot.coverPoint = null;
        }
        bot.path = null;
      } else {
        bot.reactionT = 0;
        bot.burst = 0;
        // ---- no visible enemy: investigate memory, hold, or push ----
        const mem = knownEnemy;
        if (bot.team === 'def') {
          if (bot.utility > 0 && this.phase !== 'combat') {
            // prep-phase site setup: roam to a spot near the objective and
            // drop wire/alarm utility there
            if (!bot.setupTarget) {
              // pick a ring spot around the objective, but never on top of the
              // player (a bot face-planted in the camera reads as a glitch)
              const pf = this.game.playerCtl ? this.game.playerCtl.pos : null;
              for (let tries = 0; tries < 8 && !bot.setupTarget; tries++) {
                const a = Math.random() * Math.PI * 2;
                const rr = 3.5 + Math.random() * 7.5;
                const cand = world.objective.pos.clone().add(new THREE.Vector3(Math.cos(a) * rr, 0, Math.sin(a) * rr));
                if (!pf || Math.hypot(cand.x - pf.x, cand.z - pf.z) > 2.5) bot.setupTarget = cand;
              }
              if (!bot.setupTarget) bot.setupTarget = world.objective.pos.clone().add(new THREE.Vector3(7, 0, 0));
            }
            const toS = this._v.copy(bot.setupTarget).sub(bot.pos); toS.y = 0;
            const ds = toS.length();
            if (ds > 0.5) {
              toS.normalize(); moveX = toS.x; moveZ = toS.z; speed = 2.5;
              bot.setupT = 1.0;
            } else {
              bot.setupT -= dt;
              moveX = 0; moveZ = 0; speed = 0;
              if (bot.setupT <= 0) {
                const g = this.game.gadgets;
                if (g) g.placeUtility(bot.utility % 2 ? 'alarm' : 'wire', bot.pos.clone(), 'def');
                bot.utility--;
                bot.setupTarget = null;
                bot.setupT = 1.0;
              }
            }
            bot.path = null;
          } else {
          if (this.phase !== 'combat' && Math.random() < dt * 0.12) {
            // idle patrol: drift to a new hold point around the site
            const a = Math.random() * Math.PI * 2;
            bot.holdPoint = world.objective.pos.clone().add(new THREE.Vector3(Math.cos(a) * 5, 0, Math.sin(a) * 5));
          }
          bot.peekT -= dt;
          if (bot.peekT <= 0) {
            bot.peeking = !bot.peeking;
            if (bot.peeking) {
              bot.peekT = 1.2 + Math.random() * 1.6;
              const a = Math.random() * Math.PI * 2;
              bot.peekOffset.set(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.8 + Math.random() * 1.2);
            } else bot.peekT = 2.2 + Math.random() * 3.2;
          }
          let goal;
          if (mem && !bot.peeking && bot.alertT > 0) {
            // alerted: edge toward where the enemy was last seen
            const dg = mem.pos.clone().sub(bot.pos); dg.y = 0;
            goal = dg.length() >= 7 ? mem.pos.clone() : bot.holdPoint.clone();
          } else {
            goal = bot.holdPoint.clone().add(bot.peeking ? bot.peekOffset : new THREE.Vector3());
          }
          const toG = goal.clone().sub(bot.pos); toG.y = 0;
          if (toG.length() > 0.3) {
            toG.normalize(); moveX = toG.x; moveZ = toG.z;
            speed = bot.peeking ? 2.2 : (bot.alertT > 0 ? 2.0 : 1.5);
          } else if (!bot.peeking) {
            // idle: scan the angle instead of freezing
            bot.yaw = bot.holdYaw + Math.sin(this.time * 0.55 + bot.scanPhase) * 0.4;
          }
          bot.path = null;
          }
        } else {
          if (this.defuseAvailable) {
            // post-wipe: converge on the device and defuse instead of roaming
            const obj = world.objective.pos;
            const toO = this._v.copy(obj).sub(bot.pos); toO.y = 0;
            const dO = toO.length();
            bot.defusing = dO < 1.4;
            if (bot.defusing) {
              this.defusers++;
              moveX = 0; moveZ = 0; speed = 0;
              bot.path = null;
              bot.yaw += (Math.atan2(obj.x - bot.pos.x, obj.z - bot.pos.z) - bot.yaw) * Math.min(1, dt * 4);
            } else {
              // walk there on the nav grid so walls don't stop us
              bot.retargetT -= dt;
              if (!bot.path || bot.pathI >= bot.path.length || bot.retargetT <= 0) {
                bot.retargetT = 3 + Math.random() * 2;
                bot.path = world.path(bot.pos, obj);
                bot.pathI = 0;
              }
              if (bot.path && bot.pathI < bot.path.length) {
                const wp = bot.path[bot.pathI];
                const toW = this._v.copy(wp).sub(bot.pos); toW.y = 0;
                if (toW.length() < 0.5) bot.pathI++;
                else { toW.normalize(); moveX = toW.x; moveZ = toW.z; speed = RUN; }
              } else {
                toO.normalize(); moveX = toO.x; moveZ = toO.z; speed = RUN;
              }
            }
          } else if (this.phase !== 'combat') {
            // prep phase: attackers hold their spawn until the assault
            bot.path = null;
            moveX = 0; moveZ = 0; speed = 0;
            bot.yaw = bot.holdYaw + Math.sin(this.time * 0.55 + bot.scanPhase) * 0.4;
          } else {
          bot.retargetT -= dt;
          const obj = world.objective.pos;
          if (!bot.path || bot.pathI >= bot.path.length || bot.retargetT <= 0) {
            bot.retargetT = 3.5 + Math.random() * 3;
            let dest;
            if (bot.flank && bot.leg === 'mid') {
              const side = bot.id % 4 < 2 ? -1 : 1;
              const mid = world.nav[world.nearestNode(new THREE.Vector3(side * 20, 0, 2))];
              dest = mid.pos.clone();
            } else if (playerAlive && Math.random() < 0.4) {
              dest = this._playerFeet.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2));
            } else {
              dest = obj.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3.5, 0, (Math.random() - 0.5) * 3.5));
            }
            // wander noise so squads don't walk a single file line
            dest.x += bot.noise.x * 1.6;
            dest.z += bot.noise.y * 1.6;
            bot.path = world.path(bot.pos, dest);
            bot.pathI = 0;
          }
          // investigate fresh team memory instead of ignoring it
          if (mem && this.time - mem.t < 5 && bot.alertT > 0 && Math.random() < 0.02) {
            bot.path = world.path(bot.pos, mem.pos);
            bot.pathI = 0;
            bot.retargetT = 2.5;
          }
          if (bot.path && bot.pathI < bot.path.length) {
            // corner rounding: blend current + next waypoint when close
            let wp = bot.path[bot.pathI];
            const nxt = bot.path[bot.pathI + 1];
            const toW = this._v.copy(wp).sub(bot.pos); toW.y = 0;
            if (toW.length() < 0.5) {
              bot.pathI++;
              if (bot.pathI >= bot.path.length && bot.leg === 'mid') bot.leg = 'obj';
            }
            else if (nxt) {
              const toN = this._v2.copy(nxt).sub(wp);
              const blended = toW.clone().add(toN.multiplyScalar(0.35));
              blended.y = 0; blended.normalize();
              moveX = blended.x; moveZ = blended.z; speed = RUN;
            } else {
              toW.normalize(); moveX = toW.x; moveZ = toW.z; speed = RUN;
            }
          }
          }
        }
        // face movement direction
        if (moveX || moveZ) {
          const wantYaw = Math.atan2(moveX, moveZ);
          let dy = wantYaw - bot.yaw;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          bot.yaw += dy * Math.min(1, dt * 6);
        }
      }

      // ---- integrate with acceleration (no instant stops/snaps) ----
      const ml = Math.hypot(moveX, moveZ);
      const slow = this.game.gadgets ? this.game.gadgets.querySlowFactor(bot.pos, bot.team) : 1;
      const desX = ml > 0.01 ? (moveX / ml) * speed * slow : 0;
      const desZ = ml > 0.01 ? (moveZ / ml) * speed * slow : 0;
      const k = 1 - Math.exp(-ACCEL * dt);
      bot.vel.x += (desX - bot.vel.x) * k;
      bot.vel.z += (desZ - bot.vel.z) * k;
      const vl = Math.hypot(bot.vel.x, bot.vel.z);
      if (vl > 0.02) {
        const px = bot.pos.x, pz = bot.pos.z;
        let mx = bot.vel.x * dt, mz = bot.vel.z * dt;
        // lateral avoid step right after a stuck event
        if (bot.avoidT > 0) {
          bot.avoidT -= dt;
          const sx = Math.cos(bot.yaw), sz = -Math.sin(bot.yaw);
          mx += sx * bot.avoidSide * 1.4 * dt;
          mz += sz * bot.avoidSide * 1.4 * dt;
        }
        world.moveCircle(bot.pos, 0.32, 1.7, mx, mz);
        bot.walkPhase += dt * (4 + vl * 3.2);
        // lean into the turn
        const side = this._v2.set(Math.cos(bot.yaw), 0, -Math.sin(bot.yaw));
        const lateral = bot.vel.x * side.x + bot.vel.z * side.z;
        bot.lean += ((-lateral * 0.035) - bot.lean) * Math.min(1, dt * 8);
        // stuck detection: sidestep first, smash barricades only if still stuck
        bot.stuckT += dt;
        if (bot.stuckT > 1.1) {
          const moved = Math.hypot(bot.pos.x - px, bot.pos.z - pz);
          if (moved < 0.3) {
            if (bot.avoidT <= 0) bot.avoidT = 0.5, bot.avoidSide = Math.random() < 0.5 ? 1 : -1;
            const fwd = new THREE.Vector3(Math.sin(bot.yaw), 0, Math.cos(bot.yaw));
            let smashed = false;
            for (const rec of world.destructibles) {
              if (rec.dead) continue;
              const c = rec.mesh.position;
              const dx = c.x - bot.pos.x, dz = c.z - bot.pos.z;
              const d = Math.hypot(dx, dz) || 1;
              if (d > 2.0) continue;
              if ((dx / d) * fwd.x + (dz / d) * fwd.z < 0.1) continue;
              world.damage(rec, 55, c);
              smashed = true;
              break;
            }
            if (smashed && this.game.playerDistTo(bot.pos) < 22) AudioSys.woodBreak();
            bot.path = null;
            bot.retargetT = 0;
          }
          bot.stuckT = 0;
          bot.lastCheck.set(px, 0, pz);
        }
      } else {
        bot.lean += (0 - bot.lean) * Math.min(1, dt * 8);
      }
      // ground snap (stairs etc.)
      const g = world.groundAt(bot.pos, 0.32);
      bot.pos.y += (g - bot.pos.y) * Math.min(1, dt * 12);

      bot.group.position.copy(bot.pos);
      bot.group.rotation.y = bot.yaw;
      bot.group.rotation.z = bot.lean;
      // walk bob + idle breath
      if (vl > 0.2) bot.group.position.y += Math.abs(Math.sin(bot.walkPhase)) * 0.035;
      else bot.group.position.y += Math.sin(this.time * 1.7 + bot.scanPhase) * 0.006;
    }
  }

  _botShoot(bot, enemy, dist, ePos) {
    AudioSys.botGunshot(this.game.playerDistTo ? this.game.playerDistTo(bot.pos) : dist);
    let acc = (0.5 - dist * 0.013) * bot.skill;
    if (bot.blindT > 0) acc *= 0.1;
    if (enemy.isPlayer && this.game.playerMoving) acc -= 0.08;
    if (enemy.isPlayer && this.game.playerLeaned) acc -= 0.12; // leaning = smaller target
    if (enemy.isPlayer && this._playerCrouch) acc -= 0.05;
    acc = Math.max(0.04, Math.min(0.55, acc));
    const hit = Math.random() < acc;
    if (enemy.isPlayer) {
      if (hit) this.game.damagePlayer(14 + Math.random() * 13, bot.pos);
    } else {
      if (hit) {
        const headshot = Math.random() < 0.08;
        enemy.lastAttacker = bot.name;
        this.damage(enemy, headshot ? 1000 : 26 + Math.random() * 14, headshot, false);
      }
    }
  }

  dispose() {
    this.scene.remove(this.root);
    // per-round geometry leaks otherwise accumulate across repeated rounds
    this.root.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); });
    this.root.clear();
    this.bots = [];
    this.hitMeshes = [];
  }
}