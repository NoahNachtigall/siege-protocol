// skins.js — credit profile + weapon-skin system: pack opening, inventory,
// equipping, and viewmodel tinting. Imported by ui.js; also exposes
// window.Skins so the rest of the game (main.js) can tint the player's
// viewmodels without importing this module.
//
// IMPORTANT: the viewmodel materials in weapons.js are shared module
// singletons (gunmetal / polymer / veryDark / tanFde / tanDark ...). A tint
// must NEVER be written onto a shared material — applyToModel() clones each
// affected material once per model instance (clones cached on the group's
// userData) and recolors the clone. resetModel() re-assigns the cached
// originals. Shared materials are recognised by their factory colour.

import { WEAPONS } from './weapons.js';
import * as THREE from 'three';

const PROFILE_KEY = 'siege-profile-v1';
const ADMIN = 'SIEGE-ADMIN-2026';
const RARITIES = ['rare', 'epic', 'legendary']; // crate-rollable rarities
const OWNED_RARITIES = [...RARITIES, 'blackice']; // + set-exclusive black ice
const GUN_IDS = Object.keys(WEAPONS); // r4c, mp5, m590a1, p226 — every gun id

// ------------------------------------------------------------------ packs
export const PACKS = {
  supply: { id: 'supply', name: 'Supply Crate', price: 500, odds: { rare: 70, epic: 25, legendary: 5 } },
  elite: { id: 'elite', name: 'Elite Crate', price: 1500, odds: { rare: 45, epic: 35, legendary: 20 } },
  apex: { id: 'apex', name: 'Apex Crate', price: 4000, odds: { rare: 20, epic: 45, legendary: 35 } },
  // set pack: the most expensive — unlocks the BLACK ICE finish for EVERY weapon
  blackice: { id: 'blackice', name: 'Black Ice Pack', price: 25000, set: 'blackice', odds: {} },
};
const DUPLICATE_REFUND = 0.4; // dupe rolls refund 40% of the pack price

// ------------------------------------------------------------------ profile
function defaultProfile() { return { credits: 2500, owned: {}, equipped: {}, xp: 0 }; }

function loadProfile() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch { raw = null; }
  const p = defaultProfile();
  if (!raw || typeof raw !== 'object') return p;
  if (Number.isFinite(raw.credits) && raw.credits >= 0) p.credits = Math.floor(raw.credits);
  if (raw.owned && typeof raw.owned === 'object') {
    for (const [gun, list] of Object.entries(raw.owned)) {
      if (!Array.isArray(list)) continue;
      const keep = [...new Set(list.filter((r) => OWNED_RARITIES.includes(r)))];
      if (keep.length) p.owned[gun] = keep;
    }
  }
  if (raw.equipped && typeof raw.equipped === 'object') {
    for (const [gun, rarity] of Object.entries(raw.equipped)) {
      if (OWNED_RARITIES.includes(rarity) && (p.owned[gun] || []).includes(rarity)) p.equipped[gun] = rarity;
    }
  }
  if (Number.isFinite(raw.xp) && raw.xp >= 0) p.xp = Math.floor(raw.xp);
  return p;
}

let profile = loadProfile();

function saveProfile() {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(profile)); } catch { /* storage unavailable */ }
}

// ------------------------------------------------------------------ palettes
// The shared viewmodel materials are recognised by their factory colour:
const ROLE_BY_HEX = {
  '#2b2e34': 'metal', // gunmetal — receivers, rails, barrels, slides
  '#16171a': 'poly', // polymer — grips, magazines, furniture
  '#0a0b0d': 'dark', // near-black details — slots, ports, hoods, serrations
  '#9a8265': 'tan', // FDE tan furniture (R4-C / M590A1)
  '#77624a': 'tand', // darker tan trim (M590A1 pump rings)
};

// Entry format: [color, metalness, roughness, emissive?, emissiveIntensity?]
const BASE_PALETTES = {
  // rare: blue-steel body, dark accents
  rare: {
    metal: [0x3e6c9c, 0.85, 0.32],
    tan: [0x41608a, 0.7, 0.45],
    tand: [0x2e4a68, 0.7, 0.5],
    poly: [0x17222e, 0.25, 0.7],
    dark: [0x0d151e, 0.4, 0.6],
  },
  // epic: olive-tan two-tone, higher metalness
  epic: {
    metal: [0x5c5f49, 0.95, 0.3],
    tan: [0x9a9058, 0.4, 0.6],
    tand: [0x77703f, 0.45, 0.62],
    poly: [0x25271a, 0.3, 0.65],
    dark: [0x141509, 0.35, 0.6],
  },
  // legendary: near-black body + glowing gold accents
  legendary: {
    metal: [0xdfa738, 1.0, 0.26, 0xff9900, 0.5],
    tan: [0x131418, 0.6, 0.5],
    tand: [0x0d0e12, 0.6, 0.52],
    poly: [0x0b0c10, 0.4, 0.55],
    dark: [0x77571a, 0.9, 0.4, 0xff9900, 0.22],
  },
  // black ice: frozen teal crystal with a cold inner glow (set-exclusive)
  blackice: {
    metal: [0x3ec3d6, 0.9, 0.26, 0x0d7d95, 0.3],
    tan: [0x2ba3ba, 0.85, 0.32, 0x0d7d95, 0.22],
    tand: [0x1d7f96, 0.85, 0.38],
    poly: [0x0d3d4a, 0.55, 0.5],
    dark: [0x07272f, 0.6, 0.45, 0x0aa8c4, 0.18],
  },
};

// Small per-gun hue tweaks so every gun id carries its own palette.
const GUN_TWEAKS = {
  r4c: { rare: { metal: 0x3d6ea5, tan: 0x40608c }, legendary: { metal: 0xe0a83a }, blackice: { metal: 0x41cadd, tan: 0x2ea8c0 } },
  mp5: { rare: { metal: 0x3a72a4, tan: 0x3c5f86 }, legendary: { metal: 0xd9a437 }, blackice: { metal: 0x37bdd4, tan: 0x279cb2 } },
  m590a1: { rare: { metal: 0x42699b, tan: 0x45638b }, legendary: { metal: 0xe6b04a }, blackice: { metal: 0x45c9dc, tan: 0x31adc4 } },
  p226: { rare: { metal: 0x37719f, tan: 0x3a5d84 }, legendary: { metal: 0xd49b2f }, blackice: { metal: 0x34bacf, tan: 0x2496ac } },
};

function buildPalette(rarity, tweaks) {
  const base = BASE_PALETTES[rarity];
  const out = {};
  for (const role of Object.keys(base)) out[role] = base[role].slice();
  const tw = (tweaks || {})[rarity];
  if (tw) for (const [role, color] of Object.entries(tw)) if (out[role]) out[role][0] = color;
  return out;
}

// SKIN_PALETTES[gunId][rarity] = { role -> [color, metalness, roughness, emissive?, intensity?] }
export const SKIN_PALETTES = {};
for (const gunId of GUN_IDS) {
  SKIN_PALETTES[gunId] = {};
  for (const rarity of OWNED_RARITIES) SKIN_PALETTES[gunId][rarity] = buildPalette(rarity, GUN_TWEAKS[gunId]);
}

// display metadata for the shop / inventory / loadout UI
export const RARITY_META = {
  rare: { label: 'RARE', color: '#3aa7ff' },
  epic: { label: 'EPIC', color: '#a335ee' },
  legendary: { label: 'LEGENDARY', color: '#ff9900' },
  blackice: { label: 'BLACK ICE', color: '#3fe0e6' },
};

// ------------------------------------------------------------------ black ice texture
// Procedural frozen-crystal map (grey shards + bright facet edges + frost
// speckle) used as color-bump on the black ice finish. Built once, shared.
let _blackIceTex = null;
export function blackIceTexture() {
  if (_blackIceTex) return _blackIceTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8f8f8f';
  g.fillRect(0, 0, 256, 256);
  let seed = 20261230;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // crystalline shard facets
  for (let i = 0; i < 52; i++) {
    const x = rnd() * 256, y = rnd() * 256, r = 10 + rnd() * 36;
    const n = 5 + Math.floor(rnd() * 3);
    g.beginPath();
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.7;
      const rr = r * (0.55 + rnd() * 0.55);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (k) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath();
    const shade = 110 + Math.floor(rnd() * 100);
    g.fillStyle = `rgb(${shade},${shade},${shade})`;
    g.fill();
    g.strokeStyle = 'rgba(235,250,255,0.75)';
    g.lineWidth = 1;
    g.stroke();
  }
  // frost speckle
  for (let i = 0; i < 300; i++) {
    const x = rnd() * 256, y = rnd() * 256, s = 0.6 + rnd() * 1.6;
    g.fillStyle = `rgba(255,255,255,${(0.2 + rnd() * 0.55).toFixed(2)})`;
    g.fillRect(x, y, s, s);
  }
  _blackIceTex = new THREE.CanvasTexture(c);
  _blackIceTex.wrapS = _blackIceTex.wrapT = THREE.RepeatWrapping;
  _blackIceTex.repeat.set(2, 2);
  return _blackIceTex;
}

// ------------------------------------------------------------------ model tinting
// Apply the equipped skin (if any) to a viewmodel group. Materials that are
// not body materials (gloves, cuffs, lenses, dots, shells) keep the factory
// finish. Safe to call repeatedly: already-applied models are re-tinted in
// place on the cached per-instance clones.
export function applyToModel(modelGroup, weaponId, rarityOverride) {
  if (!modelGroup || typeof modelGroup.traverse !== 'function') return;
  const rarity = rarityOverride || Skins.equippedFor(weaponId);
  const palette = rarity && (SKIN_PALETTES[weaponId] || {})[rarity];
  if (!palette) { resetModel(modelGroup); return; }
  const ud = modelGroup.userData;
  if (!ud._skin) ud._skin = { originals: new Map(), clones: new Map(), rarity: null };
  const skin = ud._skin;
  modelGroup.traverse((obj) => {
    if (!obj.isMesh || !obj.material || Array.isArray(obj.material)) return;
    if (!skin.originals.has(obj)) skin.originals.set(obj, obj.material);
    const orig = skin.originals.get(obj); // factory material, even if already tinted
    const role = orig.color ? ROLE_BY_HEX['#' + orig.color.getHexString()] : null;
    if (!role) return; // hands / lenses / dots / shells — leave untouched
    const spec = palette[role];
    if (!spec) return;
    let clone = skin.clones.get(orig);
    if (!clone) {
      clone = orig.clone(); // per model instance — shared singletons stay untouched
      skin.clones.set(orig, clone);
    }
    clone.color.setHex(spec[0]);
    clone.metalness = spec[1];
    clone.roughness = spec[2];
    if (spec.length > 3) {
      clone.emissive.setHex(spec[3]);
      clone.emissiveIntensity = spec[4] === undefined ? 1 : spec[4];
    }
    // black ice gets the frozen-crystal color + relief map; other finishes
    // must clear it again when swapped in
    if (rarity === 'blackice') {
      clone.map = blackIceTexture();
      clone.bumpMap = clone.map;
      clone.bumpScale = 0.03;
    } else if (clone.map) {
      clone.map = null;
      clone.bumpMap = null;
    }
    clone.needsUpdate = true;
    obj.material = clone;
  });
  skin.rarity = rarity;
  ud._skinRarity = rarity;
}

// Restore the factory materials (re-assign the cached originals). The clone
// cache is kept so re-equipping later is cheap.
export function resetModel(modelGroup) {
  const ud = modelGroup && modelGroup.userData;
  if (!ud || !ud._skin) return;
  modelGroup.traverse((obj) => {
    if (obj.isMesh && ud._skin.originals.has(obj)) obj.material = ud._skin.originals.get(obj);
  });
  ud._skin.rarity = null;
  delete ud._skinRarity;
}

// ------------------------------------------------------------------ economy
function rollRarity(odds) {
  let roll = Math.random() * 100;
  for (const rarity of RARITIES) {
    if (roll < odds[rarity]) return rarity;
    roll -= odds[rarity];
  }
  return RARITIES[RARITIES.length - 1];
}

export const Skins = {
  credits() { return profile.credits; },

  addCredits(n) {
    const amount = Math.floor(Number(n) || 0);
    profile.credits = Math.max(0, profile.credits + amount);
    saveProfile();
    return profile.credits;
  },

  // returns false (and charges nothing) when the balance is too low
  spend(n) {
    const cost = Math.floor(Number(n) || 0);
    if (cost > profile.credits) return false;
    profile.credits -= cost;
    saveProfile();
    return true;
  },

  // -> { gunId, rarity, isNew, refund } | null when the pack is unknown or
  // the balance cannot cover it. Duplicate rolls refund 40% of the price.
  openPack(packId) {
    const pack = PACKS[packId];
    if (!pack) return null;
    // set pack (Black Ice): unlocks the finish for every gun in one purchase
    if (pack.set) {
      const rarity = pack.set;
      const missing = GUN_IDS.filter((g) => !(profile.owned[g] || []).includes(rarity));
      if (!missing.length) return { set: rarity, newCount: 0, already: true };
      if (!Skins.spend(pack.price)) return null;
      for (const g of missing) (profile.owned[g] || (profile.owned[g] = [])).push(rarity);
      saveProfile();
      return { set: rarity, newCount: missing.length, guns: missing };
    }
    if (!Skins.spend(pack.price)) return null;
    const rarity = rollRarity(pack.odds);
    const gunId = GUN_IDS[Math.floor(Math.random() * GUN_IDS.length)];
    const list = profile.owned[gunId] || (profile.owned[gunId] = []);
    if (list.includes(rarity)) {
      const refund = Math.floor(pack.price * DUPLICATE_REFUND);
      Skins.addCredits(refund);
      return { gunId, rarity, isNew: false, refund };
    }
    list.push(rarity);
    saveProfile();
    return { gunId, rarity, isNew: true, refund: 0 };
  },

  // deep copy: { gunId: [rarities] }
  owned() {
    const out = {};
    for (const [gun, list] of Object.entries(profile.owned)) out[gun] = list.slice();
    return out;
  },

  equippedFor(gunId) { return profile.equipped[gunId] || null; },

  equip(gunId, rarity) {
    if (!OWNED_RARITIES.includes(rarity)) return false;
    if (!(profile.owned[gunId] || []).includes(rarity)) return false;
    profile.equipped[gunId] = rarity;
    saveProfile();
    return true;
  },

  unequip(gunId) {
    if (!(gunId in profile.equipped)) return false;
    delete profile.equipped[gunId];
    saveProfile();
    return true;
  },

  // ---- battle-pass-style progression: XP earned per round, levels shown in lobby
  addXp(n) {
    profile.xp = Math.max(0, (profile.xp || 0) + Math.floor(n));
    saveProfile();
  },

  levelInfo() {
    const xp = profile.xp || 0;
    let level = 1, need = 500, acc = 0;
    while (xp >= acc + need) { acc += need; level++; need = 500 + (level - 1) * 250; }
    return { level, cur: xp - acc, need };
  },

  applyToModel,
  resetModel,

  // ADMIN_CODE grants +1,000,000 credits (case-insensitive, trimmed)
  redeem(code) {
    if (typeof code !== 'string') return false;
    if (code.trim().toUpperCase() !== ADMIN) return false;
    Skins.addCredits(1000000);
    return true;
  },

  ADMIN_CODE: ADMIN,
};

window.Skins = Skins;