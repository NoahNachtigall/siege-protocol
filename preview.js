// preview.js — rotating 3D weapon/skin previews (pack reveal + loadout thumbs).
// Uses the same model pipeline as the game: Blender models on high quality,
// a simple procedural stand-in otherwise. Skins are tinted with an explicit
// rarity so a just-rolled skin can be previewed before equipping.
import * as THREE from 'three';
import { buildModel, hasModel } from './assets.js';
import { applyToModel } from './skins.js';

let prvRenderer = null;
let prvScene = null;
let cam = null;
let raf = 0;
let model = null;
let t = 0;

function ensure(canvas) {
  if (!prvRenderer) {
    prvRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    prvRenderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    prvScene = new THREE.Scene();
    cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.05, 10);
    cam.position.set(0.05, 0.08, 0.68);
    cam.lookAt(0, -0.01, -0.06);
    const hemi = new THREE.HemisphereLight(0xbfa8ff, 0x1a1030, 1.7);
    prvScene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff2dd, 2.6);
    key.position.set(0.8, 0.9, 0.7);
    prvScene.add(key);
    const rim = new THREE.DirectionalLight(0x7a4ae0, 1.6);
    rim.position.set(-0.9, 0.3, -0.6);
    prvScene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.9);
    fill.position.set(0.2, 0.1, 1.0);
    prvScene.add(fill);
  }
  return prvRenderer;
}

// center the model at the origin and pull the camera back until it fits
function fitModel(cam, model) {
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  model.position.sub(c);
  const maxDim = Math.max(s.x, s.y, s.z);
  const dist = (maxDim / 2) / Math.tan((cam.fov * Math.PI / 180) / 2) * 0.95;
  cam.position.set(dist * 0.16, dist * 0.26, dist);
  cam.lookAt(0, 0, 0);
}

function standIn() {
  // fallback "gun" for qualities without Blender models
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.4, metalness: 0.7 });
  const add = (w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    g.add(m);
  };
  add(0.06, 0.08, 0.34, 0, 0, -0.05);
  add(0.02, 0.02, 0.2, 0, 0.01, -0.3);
  add(0.05, 0.05, 0.16, 0, -0.01, -0.26);
  add(0.03, 0.09, 0.05, 0, -0.07, -0.06);
  add(0.04, 0.07, 0.14, 0, -0.01, 0.18);
  return g;
}

export function startPreview(canvas, gunId, rarity) {
  stopPreview();
  const r = ensure(canvas);
  const w = canvas.clientWidth || 640;
  const h = canvas.clientHeight || 360;
  r.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
  model = hasModel('wpn:' + gunId) ? buildModel('wpn:' + gunId) : standIn();
  applyToModel(model, gunId, rarity);
  // showcase shows the weapon only — hide the gloved hands
  if (model.userData) {
    if (model.userData.handL) model.userData.handL.visible = false;
    if (model.userData.handR) model.userData.handR.visible = false;
  }
  model.scale.setScalar(1.3);
  model.rotation.y = -0.5;
  prvScene.add(model);
  fitModel(cam, model);
  t = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    if (model) {
      model.rotation.y += dt * 0.7;
      model.position.y = Math.sin(t * 1.4) * 0.012;
    }
    r.render(prvScene, cam);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
}

export function stopPreview() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  if (model && prvScene) prvScene.remove(model);
  model = null;
}

// ------------------------------------------------------------------ thumbnails
let thumbRenderer = null;
const thumbCache = new Map();

export function renderThumb(gunId, rarity) {
  const tkey = gunId + '|' + (rarity || 'factory');
  if (thumbCache.has(tkey)) return thumbCache.get(tkey);
  if (!thumbRenderer) {
    const c = document.createElement('canvas');
    thumbRenderer = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true });
    thumbRenderer.setPixelRatio(1);
    thumbRenderer.setSize(220, 120, false);
  }
  const sc = new THREE.Scene();
  const cm = new THREE.PerspectiveCamera(32, 220 / 120, 0.05, 10);
  cm.position.set(0.1, 0.08, 1.0);
  cm.lookAt(0, -0.02, 0);
  sc.add(new THREE.HemisphereLight(0xffffff, 0x30284a, 1.2));
  const key = new THREE.DirectionalLight(0xffffff, 2.0);
  key.position.set(0.7, 0.8, 0.6);
  sc.add(key);
  const m = hasModel('wpn:' + gunId) ? buildModel('wpn:' + gunId) : standIn();
  applyToModel(m, gunId, rarity);
  if (m.userData) {
    if (m.userData.handL) m.userData.handL.visible = false;
    if (m.userData.handR) m.userData.handR.visible = false;
  }
  m.rotation.y = -0.6;
  sc.add(m);
  fitModel(cm, m);
  thumbRenderer.render(sc, cm);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  thumbCache.set(tkey, url);
  return url;
}