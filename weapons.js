// weapons.js — procedural weapon viewmodels, firing / recoil / reload / melee / inspect.
import * as THREE from 'three';
import { AudioSys } from './audio.js';
import { buildModel, hasModel, isHigh } from './assets.js';

export const WEAPONS = {
  r4c: {
    name: 'R4-C CARBINE', auto: true, dmg: 34, rpm: 780, mag: 30, reserve: 120, reload: 2.3,
    spreadHip: 0.026, spreadAds: 0.0022, movePenalty: 0.022, recoilV: 0.0105, recoilH: 0.0045,
    kick: 0.055, zoom: 1.15, pellets: 1, sound: 'rifle', sightY: 0.075,
  },
  mp5: {
    name: 'MP5', auto: true, dmg: 26, rpm: 1100, mag: 30, reserve: 120, reload: 2.1,
    spreadHip: 0.032, spreadAds: 0.0016, movePenalty: 0.016, recoilV: 0.007, recoilH: 0.0035,
    kick: 0.042, zoom: 1.5, pellets: 1, sound: 'smg', sightY: 0.062,
  },
  m590a1: {
    name: 'M590A1', auto: false, dmg: 13, rpm: 105, mag: 7, reserve: 28, reload: 4.15,
    spreadHip: 0.05, spreadAds: 0.03, movePenalty: 0.02, recoilV: 0.03, recoilH: 0.008,
    kick: 0.12, zoom: 1.06, pellets: 8, sound: 'shotgun', sightY: 0.055,
  },
  p226: {
    name: 'P226 TACTICAL', auto: false, dmg: 40, rpm: 420, mag: 15, reserve: 60, reload: 1.7,
    spreadHip: 0.02, spreadAds: 0.004, movePenalty: 0.015, recoilV: 0.012, recoilH: 0.004,
    kick: 0.05, zoom: 1.12, pellets: 1, sound: 'pistol', sightY: 0.048,
  },
};

// M590A1 reload-sample timings (measured off shotgun-reload.mp3, seconds from
// reload start): seven shell inserts, then the pump rack at the end.
const SHOTGUN_FEED = [0.54, 0.92, 1.35, 1.73, 2.11, 2.49, 2.87];
const SHOTGUN_RACK = 3.48;

// Attachment catalog for the weapon editor. Each option may carry `mods`,
// merged into the weapon stats by WeaponManager.effDef(). Scopes have a `tier`
// ('iron' | 'dot' | 'holo' | 'cyclops' | 'eco' | 'mag' | 'tele') that drives the
// model built on the gun and the ADS sight picture shown while aiming.
const S_1X = [
  { id: 'rd', name: 'RED DOT', tier: 'dot', desc: 'Crisp dot · fast CQB', mods: { zoomMul: 1.08, adsSpreadMul: 0.85 } },
  { id: 'holo', name: 'HOLO SIGHT', tier: 'holo', desc: 'Wide ring reticle', mods: { zoomMul: 1.1, adsSpreadMul: 0.85 } },
  { id: 'cyclops', name: 'CYCLOPS', tier: 'cyclops', desc: 'Enclosed ring emitter', mods: { zoomMul: 1.1, adsSpreadMul: 0.82 } },
  { id: 'eco', name: 'TUBE DOT', tier: 'eco', desc: 'Enclosed tube · clean sight pic', mods: { zoomMul: 1.14, adsSpreadMul: 0.8 } },
];
const S_MAG = [
  { id: 'mag', name: 'MAGNIFIED 2.5×', tier: 'mag', desc: 'Thick posts + mil-dots', mods: { zoomMul: 1.9, adsSpreadMul: 0.55, movePenMul: 1.25 } },
  { id: 'magl', name: 'MAGNIFIED 2.5× L', tier: 'mag', desc: 'Long eye relief', mods: { zoomMul: 1.95, adsSpreadMul: 0.5, movePenMul: 1.35 } },
];
const S_TELE = [
  { id: 'tele', name: 'TELESCOPIC 3.5×', tier: 'tele', desc: 'Fine duplex reticle', mods: { zoomMul: 2.8, adsSpreadMul: 0.4, movePenMul: 1.5 } },
  { id: 'tele2', name: 'TELESCOPIC 3.5× T', tier: 'tele', desc: 'Target duplex · tightest', mods: { zoomMul: 2.9, adsSpreadMul: 0.35, movePenMul: 1.6 } },
];
const IRON_R = { id: 'iron', name: 'IRON SIGHTS', tier: 'iron', desc: 'Bare rails · no optic' };
const IRON_M = { id: 'iron', name: 'IRON SIGHTS', tier: 'iron', desc: 'Diopter drum · stock' };
const IRON_S = { id: 'iron', name: 'BEAD SIGHT', tier: 'iron', desc: 'Stock sighting' };
const IRON_P = { id: 'iron', name: 'IRON SIGHTS', tier: 'iron', desc: 'Stock sights' };

export const ATTACHMENTS = {
  r4c: {
    defaults: { scope: 'holo', barrel: 'std' },
    scope: [IRON_R, ...S_1X, ...S_MAG, ...S_TELE],
    barrel: [
      { id: 'std', name: 'STANDARD', desc: 'Flash hider' },
      { id: 'supp', name: 'SUPPRESSOR', desc: '−15% recoil · −2 dmg · no flash', mods: { recoilMul: 0.85, dmgAdd: -2, noFlash: true } },
      { id: 'brake', name: 'MUZZLE BRAKE', desc: '−28% recoil · softer kick', mods: { recoilMul: 0.72, recoilHMul: 0.75, kickMul: 0.9 } },
      { id: 'extb', name: 'EXTENDED BARREL', desc: '+4 dmg · tighter hip spread', mods: { dmgAdd: 4, hipSpreadMul: 0.85, movePenMul: 1.1 } },
    ],
  },
  mp5: {
    defaults: { scope: 'iron', barrel: 'std' },
    scope: [IRON_M, ...S_1X, ...S_MAG, ...S_TELE],
    barrel: [
      { id: 'std', name: 'STANDARD', desc: 'Muzzle device' },
      { id: 'supp', name: 'SUPPRESSOR', desc: '−15% recoil · −1 dmg · no flash', mods: { recoilMul: 0.85, dmgAdd: -1, noFlash: true } },
      { id: 'brake', name: 'MUZZLE BRAKE', desc: '−25% recoil · softer kick', mods: { recoilMul: 0.75, recoilHMul: 0.8 } },
    ],
  },
  m590a1: {
    defaults: { scope: 'iron', barrel: 'std' },
    scope: [IRON_S, ...S_1X, S_MAG[0]],
    barrel: [
      { id: 'std', name: 'STANDARD', desc: 'Cylinder choke' },
      { id: 'supp', name: 'SUPPRESSOR', desc: '−10% recoil · −1 dmg · no flash', mods: { recoilMul: 0.9, dmgAdd: -1, noFlash: true } },
      { id: 'choke', name: 'EXTENDED CHOKE', desc: '+2 dmg · tighter pattern', mods: { dmgAdd: 2, hipSpreadMul: 0.8 } },
    ],
  },
  p226: {
    defaults: { scope: 'iron', barrel: 'std' },
    scope: [IRON_P, S_1X[0], { id: 'rmr', name: 'RMR MICRO', tier: 'dot', desc: 'Closed emitter', mods: { adsSpreadMul: 0.8, zoomMul: 1.05 } }, S_MAG[0]],
    barrel: [
      { id: 'std', name: 'STANDARD', desc: 'Bare thread' },
      { id: 'supp', name: 'SUPPRESSOR', desc: '−15% recoil · −3 dmg · no flash', mods: { recoilMul: 0.85, dmgAdd: -3, noFlash: true } },
    ],
  },
};

const gunmetal = new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.35, metalness: 0.85 });
const polymer = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.72, metalness: 0.15 });
const veryDark = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.6, metalness: 0.3 });
const tanFde = new THREE.MeshStandardMaterial({ color: 0x9a8265, roughness: 0.78, metalness: 0.1 });
const tanDark = new THREE.MeshStandardMaterial({ color: 0x77624a, roughness: 0.82, metalness: 0.1 });
const gloveMat = new THREE.MeshStandardMaterial({ color: 0x4a463c, roughness: 0.95, metalness: 0.05 });
const cuffMat = new THREE.MeshStandardMaterial({ color: 0x2e2b25, roughness: 0.95, metalness: 0.05 });
const redShell = new THREE.MeshStandardMaterial({ color: 0x8a2f2a, roughness: 0.5, metalness: 0.15 });
const brassMat = new THREE.MeshStandardMaterial({ color: 0xc7a24a, roughness: 0.3, metalness: 0.8 });
const lensMat = new THREE.MeshStandardMaterial({ color: 0x2244aa, roughness: 0.1, metalness: 0.6, transparent: true, opacity: 0.35 });
const dotMat = new THREE.MeshBasicMaterial({ color: 0xff2211 });

function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}
function cyl(r, len, m, x = 0, y = 0, z = 0, axis = 'z') {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m);
  if (axis === 'z') mesh.rotation.x = Math.PI / 2;
  if (axis === 'x') mesh.rotation.z = Math.PI / 2;
  mesh.position.set(x, y, z);
  return mesh;
}

function railTeeth(g, m, x, y, z0, z1, n) {
  for (let i = 0; i < n; i++) {
    const z = z0 + (z1 - z0) * (i / (n - 1));
    g.add(box(0.024, 0.006, 0.009, m, x, y, z));
  }
}

// Gloved hand: back of hand + finger block + thumb + sleeve cuff.
function makeHand() {
  const g = new THREE.Group();
  g.add(box(0.05, 0.058, 0.075, gloveMat, 0, 0, 0));                      // back of hand
  g.add(box(0.046, 0.042, 0.05, gloveMat, 0, -0.018, -0.055));            // curled fingers
  g.add(box(0.05, 0.018, 0.05, gloveMat, 0, 0.026, -0.04));               // knuckles
  const thumb = box(0.016, 0.016, 0.048, gloveMat, -0.028, 0.008, -0.028);
  thumb.rotation.y = 0.5;
  g.add(thumb);
  g.add(box(0.052, 0.05, 0.032, cuffMat, 0, 0.004, 0.052));               // sleeve cuff
  return g;
}

// Piecewise keyframed hand pose. keys: [[t,x,y,z],...] ascending; starts at rest.
function poseHand(hand, keys, ph, rest) {
  let a = [0, rest.x, rest.y, rest.z], b = null;
  for (const k of keys) {
    if (ph >= k[0]) a = k;
    else { b = k; break; }
  }
  if (!b) { hand.position.set(a[1], a[2], a[3]); return; }
  const t = Math.min(1, (ph - a[0]) / (b[0] - a[0]));
  const s = t * t * (3 - 2 * t);
  hand.position.set(
    a[1] + (b[1] - a[1]) * s,
    a[2] + (b[2] - a[2]) * s,
    a[3] + (b[3] - a[3]) * s
  );
}

function holoSight(g, y, z = -0.02) {
  g.add(box(0.005, 0.035, 0.055, gunmetal, -0.017, y + 0.012, z));
  g.add(box(0.005, 0.035, 0.055, gunmetal, 0.017, y + 0.012, z));
  g.add(box(0.039, 0.007, 0.055, gunmetal, 0, y + 0.031, z));
  g.add(box(0.032, 0.008, 0.02, veryDark, 0, y + 0.036, z - 0.02));       // hood
  const glass = box(0.028, 0.028, 0.002, lensMat, 0, y + 0.013, z - 0.022);
  g.add(glass);
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 6, 6), dotMat);
  dot.position.set(0, y + 0.012, z - 0.005);
  g.add(dot);
  g.add(box(0.04, 0.008, 0.05, veryDark, 0, y - 0.006, z));               // mount
}

function scopeTube(g, y, z = -0.08, o = {}) {
  const len = o.len || 0.11, r = o.r || 0.0155, obj = o.obj || 0.019;
  g.add(cyl(r, len, veryDark, 0, y + 0.014, z, 'z'));
  g.add(cyl(obj, 0.02, gunmetal, 0, y + 0.014, z - len / 2 + 0.01, 'z'));
  g.add(cyl(obj * 0.9, 0.018, gunmetal, 0, y + 0.014, z + len / 2 - 0.01, 'z'));
  g.add(cyl(r * 0.92, 0.002, lensMat, 0, y + 0.014, z - len / 2 + 0.001, 'z'));
  g.add(box(0.02, 0.014, 0.05, gunmetal, 0, y - 0.003, z));
  if (o.turret) {
    g.add(cyl(0.008, 0.012, gunmetal, 0, y + 0.014 + r, z, 'y'));
    g.add(cyl(0.008, 0.012, gunmetal, r, y + 0.014, z, 'x'));
  }
}

function ironSights(g, y, zf, zr) {
  g.add(box(0.005, 0.016, 0.006, gunmetal, 0, y + 0.008, zf));       // front post
  g.add(box(0.004, 0.012, 0.02, gunmetal, -0.008, y + 0.006, zr));   // rear notch L
  g.add(box(0.004, 0.012, 0.02, gunmetal, 0.008, y + 0.006, zr));    // rear notch R
}

// Builds the physical optic mesh for a scope catalog entry.
function buildScopeModel(g, kind, scopeId, y, z) {
  const opt = ATTACHMENTS[kind].scope.find((o) => o.id === scopeId);
  const tier = (opt && opt.tier) || 'iron';
  if (tier === 'holo') { holoSight(g, y, z); g.userData.aim = [0, y + 0.013, z - 0.022]; return; }
  if (tier === 'dot') {
    if (scopeId === 'rmr') {                                          // closed emitter
      g.add(box(0.024, 0.008, 0.032, veryDark, 0, y, z));
      g.add(box(0.024, 0.022, 0.006, veryDark, 0, y + 0.01, z - 0.014));
      const rd = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 6, 6), dotMat);
      rd.position.set(0, y + 0.009, z - 0.01);
      g.add(rd);
      g.userData.aim = [0, y + 0.009, z - 0.01];
      return;
    }
    g.add(box(0.026, 0.007, 0.04, veryDark, 0, y, z));                // open reflex
    g.add(box(0.004, 0.026, 0.004, gunmetal, -0.012, y + 0.016, z));
    g.add(box(0.004, 0.026, 0.004, gunmetal, 0.012, y + 0.016, z));
    g.add(box(0.028, 0.004, 0.004, gunmetal, 0, y + 0.03, z));
    const rd = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 6, 6), dotMat);
    rd.position.set(0, y + 0.016, z - 0.002);
    g.add(rd);
    g.userData.aim = [0, y + 0.016, z - 0.002];
    return;
  }
  if (tier === 'cyclops') {                                           // round enclosed housing
    const eyeZ = z + 0.026;
    g.add(box(0.034, 0.004, 0.006, veryDark, 0, y + 0.033, eyeZ));
    g.add(box(0.034, 0.004, 0.006, veryDark, 0, y - 0.001, eyeZ));
    g.add(box(0.004, 0.03, 0.006, veryDark, -0.015, y + 0.016, eyeZ));
    g.add(box(0.004, 0.03, 0.006, veryDark, 0.015, y + 0.016, eyeZ));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.003, 6, 16), gunmetal);
    ring.position.set(0, y + 0.016, eyeZ + 0.003);
    g.add(ring);
    const rd = new THREE.Mesh(new THREE.SphereGeometry(0.0018, 6, 6), dotMat);
    rd.position.set(0, y + 0.016, eyeZ + 0.005);
    g.add(rd);
    g.add(box(0.036, 0.008, 0.05, veryDark, 0, y - 0.004, z));
    g.userData.aim = [0, y + 0.016, eyeZ + 0.005];
    return;
  }
  if (tier === 'eco') {                                               // slim enclosed tube
    const len = 0.075, r = 0.013, eyeZ = z + len / 2;
    for (const endZ of [z - len / 2, eyeZ]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.002, 6, 16), veryDark);
      rim.position.set(0, y + 0.015, endZ);
      g.add(rim);
    }
    for (const [x, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
      g.add(box(0.003, 0.003, len, veryDark, x, y + 0.015 + dy, z));
    }
    g.add(cyl(r * 0.92, 0.002, lensMat, 0, y + 0.015, eyeZ - 0.002, 'z'));
    const rd = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 6, 6), dotMat);
    rd.position.set(0, y + 0.015, eyeZ + 0.002);
    g.add(rd);
    g.add(box(0.02, 0.012, 0.045, gunmetal, 0, y - 0.001, z));
    g.userData.aim = [0, y + 0.015, eyeZ + 0.002];
    return;
  }
  if (tier === 'mag') {
    scopeTube(g, y, z, scopeId === 'magl' ? { len: 0.16, r: 0.016, obj: 0.02 } : { len: 0.13, r: 0.018, obj: 0.023 });
    g.userData.aim = [0, y + 0.014, z];
    return;
  }
  if (tier === 'tele') {
    scopeTube(g, y, z, scopeId === 'tele2' ? { len: 0.25, r: 0.021, obj: 0.028, turret: true } : { len: 0.21, r: 0.02, obj: 0.026, turret: true });
    g.userData.aim = [0, y + 0.014, z];
  }
}

// ---------------------------------------------------------------- Blender high models
// On High quality the viewmodel body comes from the Blender pipeline
// (assets-data.js). Barrels, optics and gloved hands stay procedural so
// attachment swapping, ADS and the reload rig behave identically.
const HAND_POSES = {
  r4c: { rp: [0.006, -0.055, 0.085], rl: -0.5, lp: [0.012, -0.075, -0.29], ll: -0.25 },
  mp5: { rp: [0.006, -0.055, 0.08], rl: -0.5, lp: [0.012, -0.05, -0.2], ll: -0.2 },
  m590a1: { rp: [0.006, -0.055, 0.09], rl: -0.5, lp: [0.012, -0.04, -0.3], ll: -0.2 },
  p226: { rp: [0.005, -0.06, 0.08], rl: -0.45, lp: [-0.012, -0.072, 0.075], ll: -0.45 },
};

function addBarrelHigh(g, kind, att) {
  if (kind === 'r4c') {
    if (att.barrel === 'extb') {
      g.add(cyl(0.011, 0.24, gunmetal, 0, 0.012, -0.475));
      g.add(cyl(0.0145, 0.05, gunmetal, 0, 0.012, -0.615));
    } else if (att.barrel === 'supp') {
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.018, 0.012, gunmetal, 0, 0.012, -0.535));
      g.add(cyl(0.018, 0.17, veryDark, 0, 0.012, -0.62));
    } else if (att.barrel === 'brake') {
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.016, 0.055, gunmetal, 0, 0.012, -0.55));
      g.add(box(0.037, 0.006, 0.009, veryDark, 0, 0.012, -0.545));
      g.add(box(0.037, 0.006, 0.009, veryDark, 0, 0.012, -0.565));
    } else {
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.0145, 0.05, gunmetal, 0, 0.012, -0.545));
    }
  } else if (kind === 'mp5') {
    g.add(cyl(0.009, 0.1, gunmetal, 0, 0.012, -0.35, 'z'));
    if (att.barrel === 'supp') {
      g.add(cyl(0.018, 0.012, gunmetal, 0, 0.012, -0.435, 'z'));
      g.add(cyl(0.017, 0.15, veryDark, 0, 0.012, -0.51, 'z'));
    } else if (att.barrel === 'brake') {
      g.add(cyl(0.015, 0.05, gunmetal, 0, 0.012, -0.46, 'z'));
      g.add(box(0.034, 0.005, 0.008, veryDark, 0, 0.012, -0.455));
    } else {
      g.add(cyl(0.0135, 0.07, gunmetal, 0, 0.012, -0.42, 'z'));
    }
  } else if (kind === 'm590a1') {
    g.add(cyl(0.014, 0.46, gunmetal, 0, 0.03, -0.36, 'z'));
    if (att.barrel === 'supp') {
      g.add(cyl(0.019, 0.012, gunmetal, 0, 0.03, -0.585, 'z'));
      g.add(cyl(0.019, 0.2, veryDark, 0, 0.03, -0.69, 'z'));
    } else if (att.barrel === 'choke') {
      g.add(cyl(0.017, 0.06, gunmetal, 0, 0.03, -0.61, 'z'));
    }
  } else if (kind === 'p226' && att.barrel === 'supp') {
    g.add(cyl(0.014, 0.01, gunmetal, 0, 0.018, -0.148, 'z'));
    g.add(cyl(0.013, 0.1, veryDark, 0, 0.018, -0.2, 'z'));
  }
}

function buildHighRifle(kind, att) {
  const g = buildModel('wpn:' + kind);
  g.userData.kind = kind;
  // wire the rig nodes exported by the Blender pipeline so reload/inspect
  // animations (mag out → in, pump rack, slide, bolt) work on the high model
  g.userData.mag = g.getObjectByName('mag') || null;
  g.userData.bolt = g.getObjectByName('bolt') || null;
  g.userData.pump = g.getObjectByName('pump') || null;
  g.userData.slide = g.getObjectByName('slide') || null;
  const shells = [];
  for (let i = 0; i < 7; i++) {
    const s = g.getObjectByName('shells' + i);
    if (!s) continue;
    s.material = redShell.clone();
    s.material.emissive = new THREE.Color(0xdd3322);
    s.material.emissiveIntensity = 1.0;
    s.material.depthTest = false;
    s.renderOrder = 999;
    s.visible = false;
    shells.push(s);
  }
  if (shells.length) g.userData.shells = shells;
  addBarrelHigh(g, kind, att);
  if (att.scope !== 'iron') {
    const sy = kind === 'r4c' ? 0.062 : kind === 'mp5' ? 0.052 : kind === 'm590a1' ? 0.05 : 0.046;
    const sz = kind === 'r4c' ? -0.1 : kind === 'mp5' ? -0.12 : kind === 'm590a1' ? -0.04 : -0.03;
    buildScopeModel(g, kind, att.scope, sy, sz);
  } else if (kind === 'r4c') {
    ironSights(g, 0.058, -0.37, 0.03);
  }
  const H = HAND_POSES[kind];
  return finishRifle(kind, att, g, H.rp, H.rl, H.lp, H.ll);
}

function buildRifle(kind, att) {
  const def = WEAPONS[kind];
  att = Object.assign({}, ATTACHMENTS[kind].defaults, att || {});
  if (isHigh() && hasModel('wpn:' + kind)) return buildHighRifle(kind, att);
  const g = new THREE.Group();
  g.userData.kind = kind;

  // ---- R4-C: tan FDE carbine with full-length rail + holo (Siege ops look) ----
  if (kind === 'r4c') {
    g.add(box(0.054, 0.072, 0.3, tanFde, 0, 0.008, -0.05));               // receiver
    g.add(box(0.022, 0.01, 0.34, gunmetal, 0, 0.049, -0.09));             // top rail
    railTeeth(g, gunmetal, 0, 0.057, -0.25, 0.06, 13);
    g.add(box(0.004, 0.02, 0.055, veryDark, 0.028, 0.022, -0.02));        // ejection port
    const bolt = box(0.028, 0.012, 0.024, gunmetal, 0, 0.05, 0.1);        // charging handle
    g.add(bolt);
    g.add(box(0.052, 0.052, 0.2, tanFde, 0, 0.006, -0.3));                // handguard
    railTeeth(g, gunmetal, 0, 0.036, -0.39, -0.21, 5);
    for (let i = 0; i < 3; i++) {                                          // M-LOK slots
      g.add(box(0.004, 0.011, 0.045, veryDark, -0.0265, -0.006, -0.24 - i * 0.06));
      g.add(box(0.004, 0.011, 0.045, veryDark, 0.0265, -0.006, -0.24 - i * 0.06));
    }
    g.add(box(0.018, 0.024, 0.05, gunmetal, 0, 0.034, -0.37));            // gas block
    if (att.barrel === 'extb') {                                          // extended barrel
      g.add(cyl(0.011, 0.24, gunmetal, 0, 0.012, -0.475));
      g.add(cyl(0.0145, 0.05, gunmetal, 0, 0.012, -0.615));
    } else if (att.barrel === 'supp') {                                   // suppressor
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.018, 0.012, gunmetal, 0, 0.012, -0.535));
      g.add(cyl(0.018, 0.17, veryDark, 0, 0.012, -0.62));
    } else if (att.barrel === 'brake') {                                  // muzzle brake
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.016, 0.055, gunmetal, 0, 0.012, -0.55));
      g.add(box(0.037, 0.006, 0.009, veryDark, 0, 0.012, -0.545));
      g.add(box(0.037, 0.006, 0.009, veryDark, 0, 0.012, -0.565));
    } else {                                                              // standard + flash hider
      g.add(cyl(0.011, 0.17, gunmetal, 0, 0.012, -0.44));
      g.add(cyl(0.0145, 0.05, gunmetal, 0, 0.012, -0.545));
    }
    g.add(cyl(0.02, 0.12, gunmetal, 0, 0.012, 0.16, 'z'));                // buffer tube
    g.add(box(0.045, 0.075, 0.15, tanFde, 0, -0.004, 0.22));              // stock
    g.add(box(0.048, 0.08, 0.02, polymer, 0, -0.004, 0.3));               // butt pad
    const grip = box(0.032, 0.095, 0.05, polymer, 0, -0.062, 0.055);
    grip.rotation.x = 0.25; g.add(grip);
    const mag = new THREE.Group();                                         // curved STANAG mag
    mag.position.set(0, -0.075, -0.085); mag.rotation.x = 0.12;
    mag.add(box(0.034, 0.08, 0.055, polymer));
    const m2 = box(0.034, 0.075, 0.05, polymer, 0, -0.072, -0.018);
    m2.rotation.x = 0.32; mag.add(m2);
    g.add(mag);
    g.userData.mag = mag;
    g.add(cyl(0.015, 0.075, polymer, 0, -0.058, -0.3));                   // vertical foregrip
    if (att.scope === 'iron') ironSights(g, 0.058, -0.37, 0.03);
    else buildScopeModel(g, kind, att.scope, 0.062, -0.1);
    var handRP = [0.006, -0.055, 0.085], handRLX = -0.5;
    var handLP = [0.012, -0.075, -0.29], handLLX = -0.25;

  // ---- MP5: black SMG, round receiver, drum sight, folding stock ----
  } else if (kind === 'mp5') {
    g.add(box(0.05, 0.066, 0.28, gunmetal, 0, 0.008, -0.05));
    g.add(cyl(0.017, 0.2, gunmetal, 0, 0.032, -0.08, 'z'));               // round upper
    g.add(cyl(0.02, 0.11, polymer, 0, 0.012, -0.25, 'z'));                // handguard
    g.add(cyl(0.0215, 0.012, gunmetal, 0, 0.012, -0.21, 'z'));            // rib rings
    g.add(cyl(0.0215, 0.012, gunmetal, 0, 0.012, -0.29, 'z'));
    g.add(cyl(0.009, 0.1, gunmetal, 0, 0.012, -0.35, 'z'));               // barrel
    if (att.barrel === 'supp') {
      g.add(cyl(0.018, 0.012, gunmetal, 0, 0.012, -0.435, 'z'));
      g.add(cyl(0.017, 0.15, veryDark, 0, 0.012, -0.51, 'z'));
    } else if (att.barrel === 'brake') {
      g.add(cyl(0.015, 0.05, gunmetal, 0, 0.012, -0.46, 'z'));
      g.add(box(0.034, 0.005, 0.008, veryDark, 0, 0.012, -0.455));
    } else {
      g.add(cyl(0.0135, 0.07, gunmetal, 0, 0.012, -0.42, 'z'));             // muzzle device
    }
    g.add(cyl(0.006, 0.15, gunmetal, -0.02, 0.004, 0.15, 'z'));           // folding stock arms
    g.add(cyl(0.006, 0.15, gunmetal, 0.02, 0.004, 0.15, 'z'));
    g.add(box(0.055, 0.065, 0.014, polymer, 0, 0.004, 0.23));             // butt plate
    const grip = box(0.032, 0.09, 0.048, polymer, 0, -0.06, 0.05);
    grip.rotation.x = 0.3; g.add(grip);
    const mag = new THREE.Group();                                         // long curved mag
    mag.position.set(0, -0.09, -0.09); mag.rotation.x = 0.06;
    mag.add(box(0.03, 0.1, 0.048, gunmetal));
    const m2 = box(0.03, 0.09, 0.046, gunmetal, 0, -0.088, -0.012);
    m2.rotation.x = 0.22; mag.add(m2);
    g.add(mag);
    g.userData.mag = mag;
    const bolt = box(0.014, 0.014, 0.04, gunmetal, 0, 0.052, 0.05);       // cocking handle
    g.add(bolt);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0025, 6, 14), gunmetal);
    ring.position.set(0, 0.062, -0.02); g.add(ring);                      // diopter rear
    g.add(box(0.006, 0.018, 0.006, gunmetal, 0, 0.055, -0.31));           // front post
    if (att.scope !== 'iron') buildScopeModel(g, kind, att.scope, 0.052, -0.12);
    var handRP = [0.006, -0.055, 0.08], handRLX = -0.5;
    var handLP = [0.012, -0.05, -0.2], handLLX = -0.2;

  // ---- M590A1: tan pump shotgun with shell carrier ----
  } else if (kind === 'm590a1') {
    g.add(box(0.054, 0.068, 0.34, gunmetal, 0, 0.008, -0.04));
    g.add(cyl(0.014, 0.46, gunmetal, 0, 0.03, -0.36, 'z'));               // barrel
    g.add(cyl(0.012, 0.38, gunmetal, 0, -0.014, -0.33, 'z'));             // tube mag
    const pump = new THREE.Group();                                        // sliding pump assembly
    pump.add(cyl(0.02, 0.16, tanFde, 0, -0.008, -0.3, 'z'));
    for (let i = 0; i < 4; i++) pump.add(cyl(0.0215, 0.008, tanDark, 0, -0.008, -0.36 + i * 0.04, 'z'));
    g.add(pump);
    g.userData.pump = pump;
    g.add(box(0.05, 0.07, 0.2, tanFde, 0, -0.002, 0.19));                 // stock
    g.add(box(0.052, 0.075, 0.02, polymer, 0, -0.002, 0.3));              // butt pad
    const grip = box(0.034, 0.09, 0.05, polymer, 0, -0.058, 0.06);
    grip.rotation.x = 0.25; g.add(grip);
    g.add(box(0.012, 0.02, 0.11, gunmetal, 0.033, 0.012, -0.12));         // shell carrier
    for (let i = 0; i < 3; i++) g.add(cyl(0.0075, 0.032, redShell, 0.033, 0.024, -0.15 + i * 0.035, 'z'));
    g.add(box(0.014, 0.02, 0.014, gunmetal, 0, 0.052, -0.56));            // bead sight
    if (att.barrel === 'supp') {                                          // shotgun suppressor
      g.add(cyl(0.019, 0.012, gunmetal, 0, 0.03, -0.585, 'z'));
      g.add(cyl(0.019, 0.2, veryDark, 0, 0.03, -0.69, 'z'));
    } else if (att.barrel === 'choke') {                                  // extended choke
      g.add(cyl(0.017, 0.06, gunmetal, 0, 0.03, -0.61, 'z'));
    }
    if (att.scope !== 'iron') buildScopeModel(g, kind, att.scope, 0.05, -0.04);
    const shells = [];
    for (let i = 0; i < 7; i++) {                                          // reload shells (hidden)
      const s = cyl(0.008, 0.03, redShell.clone(), 0.02, -0.03, -0.05, 'z');
      s.material.emissive = new THREE.Color(0xdd3322);                     // readable mid-reload
      s.material.emissiveIntensity = 1.0;
      s.material.depthTest = false;                                        // feed cue draws over the gun
      s.renderOrder = 999;
      s.visible = false; g.add(s); shells.push(s);
    }
    g.userData.shells = shells;
    var handRP = [0.006, -0.055, 0.09], handRLX = -0.5;
    var handLP = [0.012, -0.04, -0.3], handLLX = -0.2;

  // ---- P226: pistol with slide serrations + tac light ----
  } else {
    const slide = box(0.034, 0.048, 0.19, gunmetal, 0, 0.018, -0.045);
    g.add(slide);
    g.userData.slide = slide;
    for (let i = 0; i < 4; i++) {                                          // slide serrations
      g.add(box(0.036, 0.03, 0.005, veryDark, 0, 0.018, 0.02 + i * 0.012));
    }
    g.add(box(0.032, 0.028, 0.16, polymer, 0, -0.02, -0.03));             // frame
    g.add(box(0.02, 0.012, 0.09, polymer, 0, -0.036, -0.08));             // accessory rail
    const grip = box(0.03, 0.095, 0.048, polymer, 0, -0.062, 0.045);
    grip.rotation.x = 0.22; g.add(grip);
    const mag = box(0.024, 0.075, 0.042, gunmetal, 0, -0.078, 0.045);
    g.add(mag);
    g.userData.mag = mag;
    g.add(box(0.006, 0.012, 0.006, gunmetal, 0, 0.048, -0.125));          // front sight
    g.add(box(0.02, 0.01, 0.008, gunmetal, 0, 0.046, 0.03));              // rear sight
    g.add(box(0.02, 0.026, 0.055, polymer, 0, -0.036, -0.1));             // tac light
    g.add(cyl(0.008, 0.004, lensMat, 0, -0.036, -0.128));
    if (att.barrel === 'supp') {                                          // pistol suppressor
      g.add(cyl(0.014, 0.01, gunmetal, 0, 0.018, -0.148, 'z'));
      g.add(cyl(0.013, 0.1, veryDark, 0, 0.018, -0.2, 'z'));
    }
    if (att.scope !== 'iron') buildScopeModel(g, kind, att.scope, 0.046, -0.03);
    var handRP = [0.005, -0.06, 0.08], handRLX = -0.45;
    var handLP = [-0.012, -0.072, 0.075], handLLX = -0.45;
  }

  return finishRifle(kind, att, g, handRP, handRLX, handLP, handLLX);
}

// Shared rigging for procedural and Blender viewmodels: gloved hands, reload
// hand path, bolt/slide rests and the muzzle node.
function finishRifle(kind, att, g, handRP, handRLX, handLP, handLLX) {
  // ---- gloved hands ----
  const handR = makeHand();
  handR.position.set(handRP[0], handRP[1], handRP[2]);
  handR.rotation.x = handRLX;
  g.add(handR);
  g.userData.handR = handR;
  const handL = makeHand();
  handL.position.set(handLP[0], handLP[1], handLP[2]);
  handL.rotation.x = handLLX;
  handL.rotation.y = Math.PI;                                              // mirrored for left hand
  g.add(handL);
  g.userData.handL = handL;
  handL.userData.rest = handL.position.clone();

  // ---- reload rigging ----
  const mag = g.userData.mag;
  if (mag) {
    g.userData.magRest = mag.position.clone();
    g.userData.magRot = mag.rotation.x || 0;
    const mp = mag.position, hr = handL.userData.rest;
    g.userData.handPath = [
      [0.18, hr.x, hr.y, hr.z],
      [0.40, mp.x + 0.035, mp.y - 0.05, mp.z + 0.05],
      [0.55, mp.x + 0.045, mp.y - 0.17, mp.z + 0.08],
      [0.62, mp.x + 0.045, mp.y - 0.16, mp.z + 0.08],
      [0.78, mp.x + 0.025, mp.y - 0.02, mp.z + 0.04],
      [0.86, mp.x + 0.042, mp.y + 0.012, mp.z + 0.02],
      [1.00, hr.x, hr.y, hr.z],
    ];
  }
  if (g.userData.bolt) g.userData.boltRest = g.userData.bolt.position.z;
  if (g.userData.slide) g.userData.slideRest = g.userData.slide.position.z;

  const muzzle = new THREE.Object3D();
  const mzTable = {
    r4c: { std: -0.58, extb: -0.66, supp: -0.72, brake: -0.6 },
    mp5: { std: -0.47, supp: -0.6, brake: -0.5 },
    m590a1: { std: -0.6, supp: -0.8, choke: -0.66 },
    p226: { std: -0.16, supp: -0.26 },
  };
  const my = kind === 'm590a1' ? 0.03 : kind === 'p226' ? 0.018 : 0.012;
  muzzle.position.set(0, my, (mzTable[kind] || {})[att.barrel] ?? -0.55);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

function buildKnife() {
  const g = new THREE.Group();
  const blade = new THREE.Mesh(
    new THREE.ConeGeometry(0.016, 0.16, 4),
    new THREE.MeshStandardMaterial({ color: 0xb8c4cc, roughness: 0.25, metalness:0.9 })
  );
  blade.rotation.x = -Math.PI / 2;
  blade.position.set(0, 0.01, -0.1);
  blade.scale.z = 0.35;
  g.add(blade);
  g.add(box(0.014, 0.05, 0.016, polymer, 0, 0.005, 0.01));               // handle
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.004, 8, 16), gunmetal);
  ring.position.set(0, 0.005, 0.045);
  g.add(ring);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.01, -0.18);
  g.add(muzzle);
  g.userData.muzzle = muzzle;
  return g;
}

function flashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const gr = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,240,190,1)');
  gr.addColorStop(0.35, 'rgba(255,170,60,0.9)');
  gr.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = gr;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = 'rgba(255,220,150,0.9)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    ctx.beginPath(); ctx.moveTo(32, 32);
    ctx.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30); ctx.stroke();
  }
  return new THREE.CanvasTexture(c);
}

export class WeaponManager {
  constructor(camera, game) {
    this.camera = camera;
    this.game = game; // { world, bots, playerCtl, baseFov }
    this.root = new THREE.Group();
    camera.add(this.root);

    this.primaryId = 'r4c';
    this.slot = 'primary'; // primary | sidearm | knife
    this.attach = {};      // id -> { scope, barrel } (weapon editor picks)
    this._defCache = {};
    this.models = {};
    for (const id of ['r4c', 'mp5', 'm590a1']) this.models[id] = buildRifle(id);
    this.models.p226 = buildRifle('p226');
    this.models.knife = buildKnife();
    for (const m of Object.values(this.models)) { m.visible = false; this.root.add(m); }
    for (const id of ['r4c', 'mp5', 'm590a1', 'p226']) this._skinize(id);

    this.ammo = {};
    this.adsT = 0;
    this.sprintT = 0;
    this.equipT = 1;
    this.fireCd = 0;
    this.reloadT = 0;
    this.reloadDur = 0;
    this.reloadTake = 0;
    this.reloadShells = 0;
    this.reloadStopAt = null;
    this.inspectT = 0;
    this.meleeT = 0;
    this.meleeApplied = false;
    this.kickZ = 0;
    this.shotIdx = 0;
    this.bobT = 0;
    this.fireHeld = false;
    this.firePressed = false;
    this.flashT = 0;

    // muzzle flash
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: flashTexture(), blending: THREE.AdditiveBlending, depthTest: false, transparent: true,
    }));
    this.flash.scale.setScalar(0.16);
    this.flash.visible = false;
    this.root.add(this.flash);
    this.flashLight = new THREE.PointLight(0xffa540, 0, 7, 1.6);
    this.root.add(this.flashLight);

    // soft fill light so the viewmodel always reads against dark maps
    this.vmLight = new THREE.PointLight(0xfff1dd, 0.55, 2.2, 2);
    this.vmLight.position.set(0.25, 0.3, 0.15);
    this.root.add(this.vmLight);

    // tracer pool
    this.tracers = [];
    const tGeo = new THREE.CylinderGeometry(0.004, 0.004, 1, 4);
    tGeo.translate(0, 0.5, 0);
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({
        color: 0xffd28a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      m.visible = false;
      m.userData.life = 0;
      this.game.scene.add(m);
      this.tracers.push(m);
    }
    this._tIdx = 0;
    this._ray = new THREE.Raycaster();
    this._v = new THREE.Vector3();
  }

  attachFor(id) {
    return this.attach[id] || ATTACHMENTS[id].defaults;
  }

  // Rebuild a weapon's viewmodel with new attachments (weapon editor).
  setAttachment(id, scope, barrel) {
    if (!ATTACHMENTS[id]) return;
    const cur = this.attachFor(id);
    const next = { scope: scope || cur.scope, barrel: barrel || cur.barrel };
    if (next.scope === cur.scope && next.barrel === cur.barrel) return;
    this.attach[id] = next;
    const old = this.models[id];
    if (old) this.root.remove(old);
    const m = buildRifle(id, next);
    m.visible = this.slot === 'primary' && this.primaryId === id;
    this.models[id] = m;
    this.root.add(m);
    this._skinize(id);
    this._defCache = {};
  }

  // Re-apply the equipped weapon finish (skins.js clones materials per model,
  // so shared viewmodel singletons are never written to).
  _skinize(id) {
    const m = this.models[id];
    if (m && window.Skins && window.Skins.applyToModel) window.Skins.applyToModel(m, id);
  }

  // Base stats merged with the current attachments.
  effDef(id) {
    const a = this.attachFor(id);
    const key = id + ':' + a.scope + ':' + a.barrel;
    if (this._defCache[key]) return this._defCache[key];
    const d = Object.assign({}, WEAPONS[id]);
    d.noFlash = false;
    d.scopeTier = 'iron';
    for (const slot of ['scope', 'barrel']) {
      const opt = ATTACHMENTS[id][slot].find((o) => o.id === a[slot]) || {};
      if (slot === 'scope' && opt.tier) d.scopeTier = opt.tier;
      const m = opt.mods || {};
      if (m.zoomMul) d.zoom *= m.zoomMul;
      if (m.adsSpreadMul) d.spreadAds *= m.adsSpreadMul;
      if (m.hipSpreadMul) d.spreadHip *= m.hipSpreadMul;
      if (m.movePenMul) d.movePenalty *= m.movePenMul;
      if (m.dmgAdd) d.dmg += m.dmgAdd;
      if (m.recoilMul) d.recoilV *= m.recoilMul;
      if (m.recoilHMul) d.recoilH *= m.recoilHMul;
      if (m.kickMul) d.kick *= m.kickMul;
      if (m.noFlash) d.noFlash = true;
    }
    this._defCache[key] = d;
    return d;
  }

  setAppearance(colors = {}) {
    gloveMat.color.set(colors.gear || '#4a463c');
    cuffMat.color.set(colors.uniform || '#2e2b25');
  }

  reset(loadout) {
    this.primaryId = loadout.primary;
    if (loadout.attach) {
      for (const id of Object.keys(ATTACHMENTS)) {
        const a = loadout.attach[id];
        if (a) this.setAttachment(id, a.scope, a.barrel);
      }
    }
    this.ammo = {};
    for (const id of ['r4c', 'mp5', 'm590a1', 'p226']) {
      const d = WEAPONS[id];
      this.ammo[id] = { mag: d.mag, reserve: d.reserve };
    }
    this.equip('primary');
    for (const id of ['r4c', 'mp5', 'm590a1', 'p226']) this._skinize(id);
    this.adsT = 0; this.reloadT = 0; this.inspectT = 0; this.meleeT = 0;
    this.flashT = 0; this.flash.visible = false; this.flashLight.intensity = 0;
    for (const t of this.tracers) { t.visible = false; t.userData.life = 0; }
  }

  get def() {
    if (this.slot === 'knife') return null;
    return this.effDef(this.slot === 'sidearm' ? 'p226' : this.primaryId);
  }
  get ammoState() { return this.ammo[this.slot === 'sidearm' ? 'p226' : this.primaryId]; }
  // model key for the currently held weapon (sidearm maps to the p226 model)
  get currentId() { return this.slot === 'primary' ? this.primaryId : this.slot === 'sidearm' ? 'p226' : 'knife'; }

  equip(slot) {
    // NOTE: must run even when slot is unchanged — reset() relies on it to make
    // models visible (they all start hidden).
    this.slot = slot;
    for (const [k, m] of Object.entries(this.models)) m.visible = (k === this.currentId);
    this.equipT = 0;
    this.reloadT = 0;
    this.inspectT = 0;
    this._ovTier = null;
    this.game.ui.scopeView(null);
    AudioSys.reloadClick(true);
    this.game.ui.setAmmo(
      this.slot === 'knife' ? '—' : this.ammoState.mag,
      this.slot === 'knife' ? '' : this.ammoState.reserve,
      slot === 'knife' ? 'TACTICAL KNIFE [V]' : (this.def ? this.def.name : '')
    );
  }

  pressFire() { this.firePressed = true; }

  currentSpread(st) {
    const d = this.def;
    if (!d) return 0.01;
    let s = d.spreadHip + (d.spreadAds - d.spreadHip) * this.adsT;
    if (st.moving) s += d.movePenalty * (1 - this.adsT * 0.7);
    if (st.sprint) s += 0.02;
    return s;
  }

  reload() {
    const d = this.def;
    if (!d || this.reloadT > 0 || this.meleeT > 0) return;
    const a = this.ammoState;
    if (a.mag >= d.mag || a.reserve <= 0) return;
    this.reloadT = d.reload;
    this.reloadDur = d.reload;
    this.inspectT = 0;
    this.reloadShells = 0;
    this.reloadTake = Math.min(d.mag - a.mag, a.reserve);
    this.reloadStopAt = null;
    if (this.currentId === 'm590a1') {
      // the sample IS the reload: shell inserts scheduled on SHOTGUN_FEED
      AudioSys.shotgunReload();
      if (this.reloadTake < SHOTGUN_FEED.length) this.reloadStopAt = SHOTGUN_FEED[this.reloadTake - 1] + 0.34;
    } else {
      AudioSys.reloadClick(false);
    }
  }

  inspect() {
    if (this.reloadT > 0 || this.meleeT > 0 || this.equipT < 1) return;
    this.inspectDur = 3.0;
    this.inspectT = 3.0;
  }

  // "check the rifle" inspect timeline: the magazine drops free, rides in the
  // support hand up to eye level, then seats back into the well. All points are
  // model-local offsets from the magazine rest pose; hand follows mag + grab offset.
  _poseInspect(ud, ph) {
    if (!ud.handL) return;
    const hr = ud.handL.userData.rest;
    if (!ud.mag || !ud.magRest) {
      // no magazine (shotgun): support hand checks the receiver instead
      const k = [
        [0.0, hr.x, hr.y, hr.z], [0.3, hr.x, hr.y, hr.z],
        [0.5, hr.x * 0.35, hr.y + 0.06, hr.z - 0.12],
        [0.7, hr.x * 0.35, hr.y + 0.03, hr.z - 0.1],
        [0.88, hr.x, hr.y, hr.z], [1.0, hr.x, hr.y, hr.z],
      ];
      poseHand(ud.handL, k, ph, hr);
      return;
    }
    const base = ud.magRest;
    const bx = base.x, by = base.y, bz = base.z;
    const P = [
      // t,  mdx,  mdy,  mdz, mrx, handGrabOffset
      [0.00, 0, 0, 0, 0, null],
      [0.12, 0, 0, 0, 0, null],
      [0.30, 0, -0.13, 0.05, 0.6, [0.05, -0.03, 0.03]],   // mag drops free
      [0.46, 0, -0.13, 0.05, 0.6, [0.05, -0.03, 0.03]],
      [0.62, 0.01, -0.06, 0.14, 1.2, [0.05, -0.03, 0.03]], // raise: inspect the mag
      [0.74, 0.01, -0.06, 0.14, 1.2, [0.05, -0.03, 0.03]],
      [0.86, 0, -0.02, 0.03, 0.2, [0.04, -0.02, 0.03]],   // back into the well
      [0.94, 0, 0, 0, 0, [0.03, 0, 0.03]],
      [1.00, 0, 0, 0, 0, null],
    ];
    let i = 0;
    while (i < P.length - 2 && ph >= P[i + 1][0]) i++;
    const A = P[i], B = P[i + 1];
    const t = Math.min(1, Math.max(0, (ph - A[0]) / (B[0] - A[0])));
    const s = t * t * (3 - 2 * t);
    ud.mag.position.set(
      bx + A[1] + (B[1] - A[1]) * s,
      by + A[2] + (B[2] - A[2]) * s,
      bz + A[3] + (B[3] - A[3]) * s
    );
    ud.mag.rotation.x = (ud.magRot || 0) + A[4] + (B[4] - A[4]) * s;
    const keys = [];
    for (const k of P) {
      keys.push(k[5]
        ? [k[0], bx + k[1] + k[5][0], by + k[2] + k[5][1], bz + k[3] + k[5][2]]
        : [k[0], hr.x, hr.y, hr.z]);
    }
    poseHand(ud.handL, keys, ph, hr);
  }

  melee() {
    if (this.meleeT > 0 || this.equipT < 0.6) return;
    this.meleeT = this.slot === 'knife' ? 0.42 : 0.6;
    this.meleeApplied = false;
    this.inspectT = 0;
    AudioSys.meleeSwing();
  }

  _spawnTracer(from, to) {
    const m = this.tracers[this._tIdx];
    this._tIdx = (this._tIdx + 1) % this.tracers.length;
    const dir = this._v.copy(to).sub(from);
    const len = dir.length();
    if (len < 0.1) return;
    m.position.copy(from);
    m.scale.set(1, len, 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.visible = true;
    m.userData.life = 0.06;
    m.material.opacity = 0.9;
  }

  _fire(st) {
    const d = this.def;
    const a = this.ammoState;
    if (a.mag <= 0) {
      AudioSys.reloadClick(true);
      if (a.reserve > 0) this.reload();
      return;
    }
    a.mag--;
    this.fireCd = 60 / d.rpm;
    this.shotIdx++;
    AudioSys.gunshot(d.sound);
    this.game.ui.setAmmo(a.mag, a.reserve, d.name);

    // recoil + kick
    const rv = d.recoilV * (1 + Math.min(this.shotIdx, 8) * 0.12);
    const rh = (Math.random() - 0.5) * 2 * d.recoilH;
    this.game.playerCtl.addRecoil(rv, rh);
    this.kickZ += d.kick;

    // muzzle flash
    const muzzle = this.models[this.currentId].userData.muzzle;
    muzzle.getWorldPosition(this.flash.position);
    this.flash.position.copy(this.root.worldToLocal(this.flash.position.clone()));
    this.flash.material.rotation = Math.random() * 6.28;
    this.flash.scale.setScalar((0.12 + Math.random() * 0.1) * (d.noFlash ? 0.45 : 1));
    this.flash.visible = !d.noFlash; // suppressors hide the flash
    this.flashT = 0.045;
    this.flashLight.position.copy(this.flash.position);
    this.flashLight.intensity = d.noFlash ? 4 : 14;

    const spread = this.currentSpread(st);
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);
    const right = new THREE.Vector3().crossVectors(camDir, this.camera.up).normalize();
    const up = new THREE.Vector3().crossVectors(right, camDir).normalize();
    const world = this.game.world;
    const playerTargets = this.game.multiplayer ? this.game.multiplayer.enemyHitMeshes() : [];
    const targets = world.solids.concat(this.game.bots.hitMeshes, playerTargets);

    const muzzleWorld = new THREE.Vector3();
    muzzle.getWorldPosition(muzzleWorld);

    for (let p = 0; p < d.pellets; p++) {
      const dir = camDir.clone()
        .addScaledVector(right, (Math.random() - 0.5) * 2 * spread)
        .addScaledVector(up, (Math.random() - 0.5) * 2 * spread)
        .normalize();
      this._ray.set(this.camera.getWorldPosition(new THREE.Vector3()), dir);
      this._ray.far = 120;
      const hits = this._ray.intersectObjects(targets, false);
      let end = this.camera.getWorldPosition(new THREE.Vector3()).addScaledVector(dir, 80);
      if (hits.length) {
        const h = hits[0];
        end = h.point;
        const obj = h.object;
        const rec = world.recByMesh.get(obj);
        if (obj.userData.botRef) {
          const head = obj.userData.part === 'head';
          this.game.damageBot(obj.userData.botRef, head ? 1000 : d.dmg, head, true);
          world.spawnParticles(h.point, 4, 0xaa2222, 2, 0.4);
        } else if (obj.userData.playerId) {
          const head = obj.userData.playerPart === 'head';
          this.game.damageRemotePlayer(obj.userData.playerId, head ? d.dmg * 3 : d.dmg, head);
          world.spawnParticles(h.point, 4, 0xaa2222, 2, 0.4);
        } else if (rec) {
          const mult = (this.primaryId === 'm590a1' && d.pellets > 1) ? 2.2 : 1; // shotguns shred cover
          const destroyed = world.damage(rec, d.dmg * mult, h.point);
          if (rec.type === 'plank' || rec.type === 'soft') {
            if (destroyed) AudioSys.woodBreak(); else AudioSys.woodHit();
          } else {
            AudioSys.wallHit();
            if (h.face) world.placeDecal(h.point, h.face.normal.clone().transformDirection(obj.matrixWorld));
          }
        } else {
          AudioSys.wallHit();
          if (h.face) world.placeDecal(h.point, h.face.normal.clone().transformDirection(obj.matrixWorld));
        }
      }
      this._spawnTracer(muzzleWorld, end);
    }
  }

  _applyMelee() {
    const world = this.game.world;
    const pos = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const hitWall = world.meleeHit(pos, dir);
    // bots in front
    for (const bot of this.game.bots.bots) {
      if (!bot.alive || bot.team === this.game.playerTeam) continue;
      const to = bot.pos.clone().sub(pos); to.y = 0;
      const dist = to.length();
      if (dist > (this.slot === 'knife' ? 2.5 : 2.2)) continue;
      to.normalize();
      if (to.dot(dir) < 0.5) continue;
      this.game.damageBot(bot, 1000, false, true, true);
    }
    if (this.game.multiplayer) {
      for (const player of this.game.multiplayer.enemyPlayers()) {
        const to = player.group.position.clone().sub(pos); to.y = 0;
        const dist = to.length();
        if (dist > (this.slot === 'knife' ? 2.5 : 2.2)) continue;
        to.normalize();
        if (to.dot(dir) < 0.5) continue;
        this.game.damageRemotePlayer(player.id, 1000, false, true);
      }
    }
    if (hitWall) AudioSys.meleeHit();
  }

  update(dt, st) {
    const d = this.def;
    // timers
    if (this.fireCd > 0) this.fireCd -= dt;
    if (this.equipT < 1) this.equipT = Math.min(1, this.equipT + dt * 3.4);
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) { this.flash.visible = false; this.flashLight.intensity = 0; }
      else this.flashLight.intensity *= 0.75;
    }
    for (const t of this.tracers) {
      if (t.userData.life > 0) {
        t.userData.life -= dt;
        t.material.opacity = Math.max(0, t.userData.life / 0.06) * 0.9;
        if (t.userData.life <= 0) t.visible = false;
      }
    }

    // downed: the camera spectates a living teammate — hide the whole viewmodel rig
    this.root.visible = !st.dead;
    if (st.dead) { this.firePressed = false; return; }

    // reload
    if (this.reloadT > 0) {
      const prev = this.reloadT;
      this.reloadT -= dt;
      const elapsed = this.reloadDur - this.reloadT;
      if (this.currentId === 'm590a1') {
        // shells load one at a time on the sample's insert clicks; the HUD
        // counter ticks up with each one instead of jumping at the end
        while (this.reloadShells < this.reloadTake && elapsed >= SHOTGUN_FEED[this.reloadShells]) {
          this.ammoState.mag += 1;
          this.ammoState.reserve -= 1;
          this.reloadShells++;
          this.game.ui.setAmmo(this.ammoState.mag, this.ammoState.reserve, d.name);
        }
        if (this.reloadStopAt !== null && elapsed >= this.reloadStopAt) {
          AudioSys.shotgunReloadStop();
          this.reloadStopAt = null;
        }
      } else {
        if (prev > this.reloadDur * 0.55 && this.reloadT <= this.reloadDur * 0.55) AudioSys.reloadClick(false);
        if (prev > this.reloadDur * 0.2 && this.reloadT <= this.reloadDur * 0.2) AudioSys.reloadClick(true);
      }
      if (this.reloadT <= 0) {
        if (this.currentId !== 'm590a1') {
          const need = d.mag - this.ammoState.mag;
          const take = Math.min(need, this.ammoState.reserve);
          this.ammoState.mag += take;
          this.ammoState.reserve -= take;
          AudioSys.reloadDone();
          this.game.ui.setAmmo(this.ammoState.mag, this.ammoState.reserve, d.name);
        }
      }
    }

    // melee
    if (this.meleeT > 0) {
      const dur = this.slot === 'knife' ? 0.42 : 0.6;
      this.meleeT -= dt;
      if (!this.meleeApplied && this.meleeT < dur * 0.65) {
        this.meleeApplied = true;
        this._applyMelee();
      }
      if (this.meleeT <= 0) this.meleeT = 0;
    }

    // inspect
    if (this.inspectT > 0) this.inspectT -= dt;

    // firing cancels the inspect animation — shots never leave a tilted pose
    if (this.inspectT > 0 && (this.fireHeld || this.firePressed)) this.inspectT = 0;

    // firing
    const canFire = st.alive && this.reloadT <= 0 && this.meleeT <= 0 && this.equipT >= 1 && !st.dead;
    if (canFire && d) {
      const wantFire = d.auto ? this.fireHeld : this.firePressed;
      if (wantFire && this.fireCd <= 0) this._fire(st);
    }
    this.firePressed = false;

    // ---- viewmodel transform ----
    const model = this.models[this.currentId];
    if (!model) return;

    // ---- scoped sight picture ----
    // 1× optics use the emitter built into the selected sight model. Magnified
    // optics hide the viewmodel and use the larger DOM scope picture instead.
    const tier = d ? d.scopeTier || 'iron' : 'iron';
    const adsOk = st.alive && this.adsT > 0.5 && !!d && this.reloadT <= 0 && this.meleeT <= 0 && this.equipT >= 1;
    const scopedMag = adsOk && (tier === 'mag' || tier === 'tele');
    const optic1x = !!d && tier !== 'iron' && tier !== 'mag' && tier !== 'tele';
    model.visible = !scopedMag;
    const ovTier = scopedMag ? tier : null;
    if (ovTier !== this._ovTier) {
      this._ovTier = ovTier;
      this.game.ui.scopeView(ovTier);
    }

    const adsAllowed = st.ads && !st.sprint && this.reloadT <= 0 && this.meleeT <= 0 && this.slot !== 'knife';
    const adsTarget = adsAllowed && d ? 1 : 0;
    this.adsT += (adsTarget - this.adsT) * Math.min(1, dt * 11);
    this.sprintT += ((st.sprint && st.moving ? 1 : 0) - this.sprintT) * Math.min(1, dt * 8);

    // FOV zoom
    const zoom = d ? d.zoom : 1;
    const targetFov = this.game.baseFov / (1 + (zoom - 1) * this.adsT);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 12);
      this.camera.updateProjectionMatrix();
    }

    // poses
    const hip = new THREE.Vector3(0.17, -0.19, -0.36);
    const aim = model.userData.aim;
    const adsY = optic1x && aim ? aim[1] : (d ? d.sightY + 0.012 : 0.05);
    // ADS standoff: the stock extends ~0.3 back from the receiver, so the whole
    // pose must sit far enough ahead that no gun part enters the near plane —
    // otherwise the stock top fills the screen as a giant wedge.
    const adsZ = d ? -0.52 : -0.16;
    const ads = new THREE.Vector3(0, -adsY, adsZ);
    const p = hip.clone().lerp(ads, this.adsT);
    // sprint pose
    p.x += this.sprintT * 0.05; p.y -= this.sprintT * 0.05; p.z += this.sprintT * 0.04;
    // equip drop
    p.y -= (1 - this.equipT) * 0.3;
    // bob
    if (st.moving && this.adsT < 0.5) {
      this.bobT += dt * (st.sprint ? 13 : 9);
      p.y += Math.sin(this.bobT) * 0.006 * (1 - this.adsT);
      p.x += Math.cos(this.bobT * 0.5) * 0.004 * (1 - this.adsT);
    }
    // recoil spring
    this.kickZ = Math.max(0, this.kickZ - dt * 0.6);
    p.z += this.kickZ;

    // reload / melee / inspect rotations
    const ud = model.userData;
    let rx = this.sprintT * 0.35, ry = -this.sprintT * 0.12, rz = 0;
    if (this.reloadT > 0 && d) {
      const ph = 1 - this.reloadT / this.reloadDur; // 0..1
      const elapsed = this.reloadDur - this.reloadT;
      if (ud.kind === 'm590a1') {
        // Shotgun: no gun animation — the steady hip pose is kept. Shells ride
        // from the side carrier into the tube gate on the sample's insert
        // clicks (drawn over the gun so the feed always reads).
        for (let i = 0; i < ud.shells.length; i++) {
          const s = ud.shells[i];
          if (i < this.reloadTake && SHOTGUN_FEED[i] !== undefined) {
            const t0 = SHOTGUN_FEED[i] - 0.15, t1 = SHOTGUN_FEED[i] + 0.08;
            if (elapsed >= t0 && elapsed < t1) {
              const u = (elapsed - t0) / (t1 - t0);
              s.visible = true;
              s.scale.setScalar(1.5);
              s.position.set(0.036 - u * 0.024, 0.02 - u * 0.03 + Math.sin(u * Math.PI) * 0.015, -0.13 - u * 0.19);
              s.rotation.z = u * 1.1;
            } else { s.visible = false; s.scale.setScalar(1); }
          } else s.visible = false;
        }
        if (ud.handL) {
          const rest = ud.handL.userData.rest;
          let dip = 0;
          for (const f of SHOTGUN_FEED) {
            const u = (elapsed - (f - 0.1)) / 0.3;
            if (u > 0 && u < 1) dip = Math.max(dip, Math.sin(u * Math.PI));
          }
          const grab = elapsed > 0.02 && elapsed < 0.5 ? Math.sin(((elapsed - 0.02) / 0.48) * Math.PI) : 0;
          ud.handL.position.set(rest.x - grab * 0.02, rest.y - grab * 0.05 - dip * 0.055, rest.z + grab * 0.1 - dip * 0.06);
        }
        if (ud.pump) {
          const r = elapsed - SHOTGUN_RACK;
          ud.pump.position.z = r > 0 && r < 0.3 ? Math.sin((r / 0.3) * Math.PI) * 0.09 : 0;
        }
      } else {
        const dip = Math.sin(Math.min(1, ph * 1.12) * Math.PI);
        rx += dip * 0.62; rz += dip * 0.3;
        p.x += dip * 0.05; p.y -= dip * 0.085;
        if (ph > 0.78 && ph < 0.86) rx -= (0.86 - ph) * 1.1; // mag-seating snap
        const mag = ud.mag, rest = ud.magRest;
        if (mag && rest) {
          if (ph < 0.18) { mag.visible = true; mag.position.copy(rest); mag.rotation.x = ud.magRot; }
          else if (ph < 0.42) {                                   // mag tilts out of the well
            const u = (ph - 0.18) / 0.24;
            mag.visible = true;
            mag.position.set(rest.x, rest.y - u * 0.07, rest.z + u * 0.02);
            mag.rotation.x = ud.magRot + u * 0.45;
          } else if (ph < 0.58) { mag.visible = false; }          // discarded
          else if (ph < 0.78) {                                   // fresh mag rises into the well
            const u = (ph - 0.58) / 0.2;
            mag.visible = true;
            mag.position.set(rest.x, rest.y - 0.16 + u * 0.16, rest.z);
            mag.rotation.x = ud.magRot + (1 - u) * 0.3;
          } else { mag.visible = true; mag.position.copy(rest); mag.rotation.x = ud.magRot; }
        }
        if (ud.handL && ud.handPath) poseHand(ud.handL, ud.handPath, ph, ud.handL.userData.rest);
        if (ud.bolt) {                                            // charging-handle / slide rack
          const restB = ud.boltRest ?? ud.slideRest;
          const mesh = ud.bolt || ud.slide;
          if (ph > 0.84 && ph < 0.94) mesh.position.z = restB + Math.sin((ph - 0.84) / 0.1 * Math.PI) * 0.045;
          else mesh.position.z = restB;
        }
      }
    } else {
      // settle animated parts back to rest
      if (ud.mag && ud.magRest) { ud.mag.visible = true; ud.mag.position.copy(ud.magRest); ud.mag.rotation.x = ud.magRot; }
      if (ud.shells) for (const s of ud.shells) s.visible = false;
      if (ud.handL && ud.handPath) ud.handL.position.lerp(ud.handL.userData.rest, Math.min(1, dt * 10));
      if (ud.pump) ud.pump.position.z += (0 - ud.pump.position.z) * Math.min(1, dt * 10);
      if (ud.bolt && ud.boltRest !== undefined) ud.bolt.position.z += (ud.boltRest - ud.bolt.position.z) * Math.min(1, dt * 10);
      if (ud.slide && ud.slideRest !== undefined) ud.slide.position.z += (ud.slideRest - ud.slide.position.z) * Math.min(1, dt * 10);
    }
    if (this.meleeT > 0) {
      const dur = this.slot === 'knife' ? 0.42 : 0.6;
      const ph = 1 - this.meleeT / dur;
      if (this.slot === 'knife') {
        ry = -Math.sin(ph * Math.PI) * 1.5;
        rz = Math.sin(ph * Math.PI) * 0.8;
        p.x -= Math.sin(ph * Math.PI) * 0.14;
        p.z -= Math.sin(ph * Math.PI) * 0.1;
      } else {
        rx = -Math.sin(ph * Math.PI) * 0.9;
        p.y -= Math.sin(ph * Math.PI) * 0.08;
      }
    }
    if (this.inspectT > 0) {
      const ph = 1 - this.inspectT / (this.inspectDur || 3.0);
      if (this.slot === 'knife') {
        ry += Math.sin(ph * Math.PI * 2) * 1.9;
        rz += Math.sin(ph * Math.PI) * 0.5;
        p.y += Math.sin(ph * Math.PI) * 0.03;
      } else {
        // tilt the gun toward the camera while the mag-out check runs
        const tilt = Math.sin(Math.min(1, ph / 0.9) * Math.PI);
        ry += tilt * 0.95;
        rz += tilt * 0.4;
        rx += tilt * 0.14;
        p.x -= tilt * 0.04;
        p.y += tilt * 0.085;
        p.z -= tilt * 0.045;
        this._poseInspect(ud, ph);
      }
    }

    model.position.lerp(p, Math.min(1, dt * 16));
    model.rotation.x += (rx - model.rotation.x) * Math.min(1, dt * 14);
    model.rotation.y += (ry - model.rotation.y) * Math.min(1, dt * 14);
    model.rotation.z += (rz - model.rotation.z) * Math.min(1, dt * 14);
  }

  dispose() {
    for (const t of this.tracers) { this.game.scene.remove(t); t.geometry.dispose(); t.material.dispose(); }
    this.tracers = [];
    // Detach the viewmodel root from the camera — otherwise the previous round's
    // gun (frozen in its last pose, plus its two lights) stays attached forever
    // and renders as a duplicate "ghost" weapon. Materials are shared module
    // singletons, so only per-model geometries are disposed here.
    this.camera.remove(this.root);
    // Sprites share one internal geometry across the whole library — never dispose it.
    this.root.traverse((o) => { if (o.geometry && !o.isSprite) o.geometry.dispose(); });
    this.root.clear();
  }
}