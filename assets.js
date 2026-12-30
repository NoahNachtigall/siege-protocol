// assets.js — builds THREE models from the Blender pipeline (assets-data.js).
// High-quality models are ONLY used when graphics quality is 'high'; medium and
// low keep the procedural boxes. main.js pushes the current quality in via
// setQuality() from applyQuality().
import * as THREE from 'three';
import { MODELS } from './assets-data.js';

let quality = 'high';
export function setQuality(q) { quality = q; }
export function isHigh() { return quality === 'high'; }
export function hasModel(id) { return !!MODELS[id]; }

const matCache = new Map();

// shared grime/scratch texture for Blender weapon bodies (box-projected UVs)
let wornTex = null;
function wornTexture() {
  if (wornTex) return wornTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(38,38,44,${(0.03 + Math.random() * 0.1).toFixed(3)})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1);
  }
  g.lineWidth = 0.6;
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(255,255,255,${(0.25 + Math.random() * 0.35).toFixed(2)})`;
    const x = Math.random() * 256, y = Math.random() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 46, y + (Math.random() - 0.5) * 10);
    g.stroke();
  }
  g.strokeStyle = 'rgba(18,18,22,0.22)';
  g.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const p = (i + 0.5) * 32;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
  }
  wornTex = new THREE.CanvasTexture(c);
  wornTex.wrapS = wornTex.wrapT = THREE.RepeatWrapping;
  wornTex.repeat.set(2, 2);
  return wornTex;
}

function materialFor(p, textured) {
  const col = p.c || '#2b2e34'; // fallback gunmetal (old exports lack colors on rig parts)
  const key = col + '|' + (p.m ?? 0.1) + '|' + (p.r ?? 0.8) + '|' + (p.e || '') + '|' + (textured ? 't' : '');
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: new THREE.Color(col),
      metalness: p.m ?? 0.1,
      roughness: p.r ?? 0.8,
    });
    if (p.e) {
      m.emissive = new THREE.Color(p.e);
      m.emissiveIntensity = 1.5;
    }
    if (textured) {
      m.map = wornTexture();
      m.bumpMap = m.map;
      m.bumpScale = 0.02;
    }
    matCache.set(key, m);
  }
  return m;
}

// box-projected UVs so the worn texture lands sensibly on boxy geometry
function addBoxUVs(geo, pos, nor) {
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = Math.abs(nor[i * 3]), ny = Math.abs(nor[i * 3 + 1]), nz = Math.abs(nor[i * 3 + 2]);
    let u, v;
    if (nz >= nx && nz >= ny) { u = x; v = y; }
    else if (nx >= ny) { u = z; v = y; }
    else { u = x; v = z; }
    uv[i * 2] = u * 6;
    uv[i * 2 + 1] = v * 6;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

const protoCache = new Map();
function proto(id) {
  let g = protoCache.get(id);
  if (g) return g;
  const data = MODELS[id];
  const textured = id.indexOf('wpn:') === 0;
  g = new THREE.Group();
  g.name = id;
  for (const p of data.parts) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(p.v.length * 3);
    for (let i = 0; i < p.v.length; i++) {
      pos[i * 3] = p.v[i][0]; pos[i * 3 + 1] = p.v[i][1]; pos[i * 3 + 2] = p.v[i][2];
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const nor = new Float32Array(p.vn.length * 3);
    for (let i = 0; i < p.vn.length; i++) {
      nor[i * 3] = p.vn[i][0]; nor[i * 3 + 1] = p.vn[i][1]; nor[i * 3 + 2] = p.vn[i][2];
    }
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (textured) addBoxUVs(geo, pos, nor);
    geo.setIndex(p.i);
    const mesh = new THREE.Mesh(geo, materialFor(p, textured));
    mesh.name = p.n;
    if (p.p) mesh.position.set(p.p[0], p.p[1], p.p[2]);
    if (p.ro) mesh.rotation.set(p.ro[0], p.ro[1], p.ro[2]);
    g.add(mesh);
  }
  protoCache.set(id, g);
  return g;
}

// Clone of the baked prototype (geometry + materials shared, transforms fresh).
export function buildModel(id) {
  if (!MODELS[id]) return null;
  return proto(id).clone(true);
}