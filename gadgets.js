// gadgets.js — breach charge (place on soft wall / barricade, detonate) and
// flashbang (physics projectile, blinds enemies, punches murder-holes).
import * as THREE from 'three';
import { AudioSys } from './audio.js';

export class GadgetManager {
  constructor(camera, game) {
    this.camera = camera;
    this.game = game;
    this.type = 'breach';
    this.charges = 1;
    this.flashes = 2;
    this.charge = null;      // {mesh, light, pos}
    this.projectiles = [];
    this._ray = new THREE.Raycaster();

    // charge mesh template
    const cg = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.17, 0.09, 0.12),
      new THREE.MeshStandardMaterial({ color: 0x30342c, roughness: 0.6 })
    );
    const tape = new THREE.Mesh(
      new THREE.BoxGeometry(0.175, 0.03, 0.125),
      new THREE.MeshStandardMaterial({ color: 0xc8b98a, roughness: 0.9 })
    );
    tape.position.y = 0.01;
    const led = new THREE.Mesh(
      new THREE.SphereGeometry(0.014, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2211, emissiveIntensity: 2 })
    );
    led.position.set(0.05, 0.055, 0);
    led.name = 'led';
    cg.add(body, tape, led);
    cg.userData.led = led;
    this._chargeTemplate = cg;

    const gg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.04, 0.11, 10),
      new THREE.MeshStandardMaterial({ color: 0x3d4a3a, roughness: 0.5, metalness: 0.4 })
    );
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.037, 0.037, 0.025, 10),
      new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.6 })
    );
    band.position.y = 0.03;
    gg.add(band);
    this._grenadeTemplate = gg;

    // defender utility: tangled razor-wire pile (ribbon coils heaped on the floor)
    this.wires = 2;
    this.alarms = 2;
    this.utility = [];
    const wg = new THREE.Group();
    const coilMat = new THREE.MeshStandardMaterial({ color: 0xcfc6a8, roughness: 0.5, metalness: 0.6 });
    const ringGeo = new THREE.TorusGeometry(1, 0.034, 5, 16);
    for (let i = 0; i < 16; i++) {
      const ring = new THREE.Mesh(ringGeo, coilMat);
      const s = 0.22 + Math.random() * 0.3;
      ring.scale.set(s, s, 0.45); // flatten the tube into a ribbon
      ring.position.set((Math.random() - 0.5) * 1.1, 0.015 + Math.random() * 0.1, (Math.random() - 0.5) * 1.1);
      ring.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      wg.add(ring);
    }
    for (let i = 0; i < 22; i++) {
      const barb = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.07, 4), coilMat);
      barb.position.set((Math.random() - 0.5) * 1.3, 0.03 + Math.random() * 0.16, (Math.random() - 0.5) * 1.3);
      barb.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      wg.add(barb);
    }
    this._wireTemplate = wg;

    const ag = new THREE.Group();
    const stake = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.16, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x2e3338, roughness: 0.6 })
    );
    stake.position.y = 0.08;
    const ahead = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.05, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x3a4147, roughness: 0.5 })
    );
    ahead.position.y = 0.18;
    const aled = new THREE.Mesh(
      new THREE.SphereGeometry(0.012, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0x001100, emissive: 0x22ff66, emissiveIntensity: 2 })
    );
    aled.position.set(0, 0.21, 0.03);
    aled.name = 'led';
    ag.add(stake, ahead, aled);
    ag.userData.led = aled;
    this._alarmTemplate = ag;
  }

  reset(type) {
    this.type = type;
    this.charges = 1;
    this.flashes = 2;
    this.wires = 2;
    this.alarms = 2;
    this._removeCharge();
    for (const u of this.utility) this.game.scene.remove(u.mesh);
    this.utility = [];
    for (const p of this.projectiles) this.game.scene.remove(p.mesh);
    this.projectiles = [];
    this.game.ui.setGadget(this.labelFor(type));
  }

  labelFor(type) {
    if (type === 'breach') return 'BREACH CHARGE [G]';
    if (type === 'flash') return 'FLASHBANG ×2 [G]';
    if (type === 'wire') return `BARBED WIRE ×${this.wires} [G]`;
    return `PROXIMITY ALARM ×${this.alarms} [G]`;
  }

  get label() {
    if (this.type === 'breach') {
      if (this.charge) return 'DETONATE [G]';
      return this.charges > 0 ? 'BREACH CHARGE [G]' : 'NO CHARGES';
    }
    if (this.type === 'wire') {
      return this.wires > 0 ? `BARBED WIRE ×${this.wires} [G]` : 'NO WIRE LEFT';
    }
    if (this.type === 'alarm') {
      return this.alarms > 0 ? `PROXIMITY ALARM ×${this.alarms} [G]` : 'NO ALARMS LEFT';
    }
    return this.flashes > 0 ? `FLASHBANG ×${this.flashes} [G]` : 'NO FLASHBANGS';
  }

  // Raycast ahead; return destructible record if within reach.
  _targetSurface(maxDist = 2.8) {
    const world = this.game.world;
    const pos = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    this._ray.set(pos, dir);
    this._ray.far = maxDist;
    const hits = this._ray.intersectObjects(world.solids, false);
    for (const h of hits) {
      const rec = world.recByMesh.get(h.object);
      if (rec && (rec.type === 'soft' || rec.type === 'plank')) {
        return { point: h.point.clone(), normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : dir.clone().negate(), rec };
      }
    }
    return null;
  }

  canPlace() {
    if (this.type === 'breach') return !this.charge && this.charges > 0 && !!this._targetSurface();
    if (this.type === 'wire') return this.wires > 0;
    if (this.type === 'alarm') return this.alarms > 0;
    return false;
  }
  canDetonate() { return this.type === 'breach' && !!this.charge; }
  canThrow() { return this.type === 'flash' && this.flashes > 0; }

  use() {
    if (this.type === 'breach') {
      if (this.charge) this._detonate();
      else this._place();
    } else if (this.type === 'flash') {
      this._throw();
    } else {
      this._placeUtility(this.type);
    }
  }

  // place a wire/alarm 1.7 m ahead of the camera, on the floor
  _placeUtility(type) {
    if ((type === 'wire' && this.wires <= 0) || (type === 'alarm' && this.alarms <= 0)) return;
    const world = this.game.world;
    const pos = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const spot = pos.clone().addScaledVector(dir, 1.7);
    spot.y = world.groundAt(spot, 0.2);
    if (type === 'wire') this.wires--; else this.alarms--;
    this.placeUtility(type, spot, this.game.playerTeam);
    AudioSys.utilityPlace();
    this.game.ui.setGadget(this.label);
  }

  // shared entry point (player use() and defender bots during site setup)
  placeUtility(type, pos, team) {
    const mesh = (type === 'wire' ? this._wireTemplate : this._alarmTemplate).clone(true);
    mesh.position.copy(pos);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.game.scene.add(mesh);
    this.utility.push({
      type, mesh, pos: pos.clone(), team,
      radius: type === 'wire' ? 1.35 : 3.2,
      cd: 0, inside: new Set(),
      led: type === 'alarm' ? mesh.getObjectByName('led') : null,
    });
    return true;
  }

  // movement-speed factor for an entity of `team` standing at pos (wire slow)
  querySlowFactor(pos, team) {
    for (const u of this.utility) {
      if (u.type !== 'wire' || u.team === team) continue;
      if (Math.hypot(pos.x - u.pos.x, pos.z - u.pos.z) < u.radius) return 0.5;
    }
    return 1;
  }

  _entitiesOf(team) {
    const out = [];
    const bots = this.game.bots;
    if (bots) {
      for (const b of bots.bots) {
        if (b.alive && b.team !== team) out.push({ pos: b.pos, team: b.team, key: 'b' + b.id });
      }
    }
    if (this.game.playerTeam !== team && this.game.playerAlive) {
      out.push({ pos: this.camera.getWorldPosition(new THREE.Vector3()), team: this.game.playerTeam, key: 'player' });
    }
    return out;
  }

  _place() {
    const t = this._targetSurface();
    if (!t || this.charges <= 0) return;
    this.charges--;
    const mesh = this._chargeTemplate.clone(true);
    mesh.position.copy(t.point).addScaledVector(t.normal, 0.06);
    mesh.lookAt(t.point.clone().add(t.normal));
    this.game.scene.add(mesh);
    const light = new THREE.PointLight(0xff2211, 0.8, 2.5, 2);
    light.position.copy(mesh.position);
    this.game.scene.add(light);
    this.charge = { mesh, light, pos: mesh.position.clone(), led: mesh.getObjectByName('led') };
    AudioSys.chargePlace();
    this.game.ui.setGadget('DETONATE [G]');
  }

  _removeCharge() {
    if (!this.charge) return;
    this.game.scene.remove(this.charge.mesh, this.charge.light);
    this.charge = null;
  }

  _detonate() {
    const { pos } = this.charge;
    this._removeCharge();
    const world = this.game.world;
    world.explode(pos, 1.8);
    this.game.bots.stunBots(pos, 5.5, 2.4);
    AudioSys.explosion();
    this.game.playerCtl.shake(0.55);
    // self push if very close
    const pp = this.camera.getWorldPosition(new THREE.Vector3());
    const d = pp.distanceTo(pos);
    if (d < 4) this.game.playerCtl.push(pp.clone().sub(pos).normalize().multiplyScalar((4 - d) * 1.6));
    this.game.ui.setGadget(this.label);
    this.game.ui.killfeed('Breach charge detonated');
  }

  _throw() {
    if (this.flashes <= 0) return;
    this.flashes--;
    const mesh = this._grenadeTemplate.clone(true);
    const pos = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    mesh.position.copy(pos).addScaledVector(dir, 0.45);
    this.game.scene.add(mesh);
    this.projectiles.push({
      mesh,
      vel: dir.clone().multiplyScalar(11).add(new THREE.Vector3(0, 2.2, 0)),
      fuse: 1.9,
      spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
    });
    AudioSys.throwWhoosh();
    this.game.ui.setGadget(this.label);
  }

  _detonateFlash(p) {
    const pos = p.mesh.position.clone();
    this.game.scene.remove(p.mesh);
    // small breach hole + flash
    this.game.world.explode(pos, 1.05);
    AudioSys.flashbang();
    AudioSys.explosion();

    const bots = this.game.bots;
    const toBot = new THREE.Vector3();
    for (const bot of bots.bots) {
      if (!bot.alive) continue;
      toBot.copy(bot.pos).add(new THREE.Vector3(0, 1.5, 0)).sub(pos);
      const dist = toBot.length();
      if (dist > 15) continue;
      if (!this._losClear(pos, toBot.clone().normalize(), dist)) continue;
      const facing = new THREE.Vector3(Math.sin(bot.yaw), 0, Math.cos(bot.yaw));
      const dot = facing.dot(toBot.clone().setY(0).normalize().negate());
      const blind = Math.max(1.2, 5.5 - dist * 0.3) * (dot > 0 ? 1 : 0.35);
      bot.blindT = Math.max(bot.blindT, blind);
    }
    // player blind
    const pp = this.camera.getWorldPosition(new THREE.Vector3());
    toBot.copy(pos).sub(pp);
    const pd = toBot.length();
    if (pd < 15 && this._losClear(pp, toBot.clone().normalize(), pd)) {
      const fwd = new THREE.Vector3();
      this.camera.getWorldDirection(fwd);
      const dot = fwd.dot(toBot.normalize());
      if (dot > 0.45) {
        const strength = Math.min(1, (15 - pd) / 10) * (dot - 0.45) / 0.55;
        this.game.blindPlayer(Math.max(0.25, strength));
      }
    }
    this.game.ui.setGadget(this.label);
  }

  _losClear(from, dir, dist) {
    const world = this.game.world;
    this._ray.set(from, dir);
    this._ray.far = dist - 0.3;
    const hits = this._ray.intersectObjects(world.solids, false);
    return hits.length === 0;
  }

  _stepProjectile(p, dt) {
    p.vel.y -= 9.8 * dt;
    const np = p.mesh.position.clone().addScaledVector(p.vel, dt);
    p.mesh.rotation.x += p.spin.x * dt;
    p.mesh.rotation.y += p.spin.y * dt;
    p.mesh.rotation.z += p.spin.z * dt;
    const world = this.game.world;
    // floor
    if (np.y < 0.05) {
      np.y = 0.05;
      if (Math.abs(p.vel.y) > 1) AudioSys.woodHit();
      p.vel.y *= -0.35; p.vel.x *= 0.72; p.vel.z *= 0.72;
      p.spin.multiplyScalar(0.7);
    }
    // walls (push out along smallest penetration axis)
    for (const rec of world.colliders) {
      const b = rec.box;
      if (!b.containsPoint(np)) continue;
      const dxm = np.x - b.min.x, dxM = b.max.x - np.x;
      const dym = np.y - b.min.y, dyM = b.max.y - np.y;
      const dzm = np.z - b.min.z, dzM = b.max.z - np.z;
      const m = Math.min(dxm, dxM, dym, dyM, dzm, dzm);
      if (m === dxm) { np.x = b.min.x - 0.05; p.vel.x *= -0.4; }
      else if (m === dxM) { np.x = b.max.x + 0.05; p.vel.x *= -0.4; }
      else if (m === dym) { np.y = b.min.y - 0.05; p.vel.y *= -0.4; }
      else if (m === dyM) { np.y = b.max.y + 0.05; p.vel.y *= -0.4; }
      else if (m === dzm) { np.z = b.min.z - 0.05; p.vel.z *= -0.4; }
      else { np.z = b.max.z + 0.05; p.vel.z *= -0.4; }
      p.vel.multiplyScalar(0.8);
      break;
    }
    p.mesh.position.copy(np);
  }

  update(dt) {
    // charge blink
    if (this.charge) {
      const on = Math.sin(performance.now() * 0.012) > 0;
      if (this.charge.led) this.charge.led.material.emissiveIntensity = on ? 3 : 0.2;
      this.charge.light.intensity = on ? 1.4 : 0.1;
    }
    // deployed utility: wire rustle on entry, alarm triggers on enemy contact
    for (const u of this.utility) {
      if (u.type === 'alarm') {
        u.cd = Math.max(0, u.cd - dt);
        if (u.led) {
          u.led.material.emissiveIntensity = u.cd > 0 ? 3 : (Math.sin(performance.now() * 0.006) > 0 ? 1.6 : 0.3);
        }
        if (u.cd <= 0) {
          for (const ent of this._entitiesOf(u.team)) {
            if (Math.hypot(ent.pos.x - u.pos.x, ent.pos.z - u.pos.z) < u.radius) {
              u.cd = 9;
              AudioSys.alarmBeep();
              this.game.ui.killfeed('PROXIMITY ALARM — contact on site');
              if (this.game.bots) this.game.bots.alertAt(ent.pos);
              break;
            }
          }
        }
      } else {
        for (const ent of this._entitiesOf(u.team)) {
          const d = Math.hypot(ent.pos.x - u.pos.x, ent.pos.z - u.pos.z);
          if (d < u.radius) {
            if (!u.inside.has(ent.key)) {
              u.inside.add(ent.key);
              AudioSys.wireRustle();
            }
          } else u.inside.delete(ent.key);
        }
      }
    }
    // projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.fuse -= dt;
      this._stepProjectile(p, dt);
      if (p.fuse <= 0) {
        this._detonateFlash(p);
        this.projectiles.splice(i, 1);
      }
    }
  }

  dispose() {
    this._removeCharge();
    for (const p of this.projectiles) this.game.scene.remove(p.mesh);
    this.projectiles = [];
    for (const u of this.utility) this.game.scene.remove(u.mesh);
    this.utility = [];
  }
}