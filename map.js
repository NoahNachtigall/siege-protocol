// map.js — procedural Relay Depot: walls, soft-wall panels, barricades,
// furniture, lighting, nav graph, collision + destruction APIs.
import * as THREE from 'three';
import { buildModel, hasModel } from './assets.js';

const STEP_UP = 0.5;

// ---------------- procedural textures ----------------
function makeCanvas(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function noiseOver(ctx, s, alpha, dark = true) {
  for (let i = 0; i < s * s * 0.35; i++) {
    const v = Math.random();
    ctx.fillStyle = (dark ? `rgba(0,0,0,${v * alpha})` : `rgba(255,255,255,${v * alpha})`);
    ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
}

const TexCache = {};
function tex(name) {
  if (TexCache[name]) return TexCache[name];
  let t;
  if (name === 'floor') {
    t = makeCanvas(512, (ctx, s) => {
      ctx.fillStyle = '#7a5a38'; ctx.fillRect(0, 0, s, s);
      const rows = 8;
      for (let r = 0; r < rows; r++) {
        const y = r * s / rows;
        ctx.fillStyle = `rgb(${118 + Math.random() * 22},${86 + Math.random() * 16},${54 + Math.random() * 12})`;
        ctx.fillRect(0, y, s, s / rows - 2);
        ctx.fillStyle = 'rgba(40,25,12,.9)'; ctx.fillRect(0, y + s / rows - 2, s, 2);
        const off = (r % 2) * s / 4;
        for (let x = off; x < s; x += s / 2) ctx.fillRect(x, y, 2, s / rows - 2);
      }
      noiseOver(ctx, s, 0.14);
    });
    t.repeat.set(8, 6);
  } else if (name === 'plaster') {
    t = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#b8ac99'; ctx.fillRect(0, 0, s, s);
      noiseOver(ctx, s, 0.10); noiseOver(ctx, s, 0.06, false);
    });
    t.repeat.set(3, 1.5);
  } else if (name === 'soft') {
    t = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#c2b6a2'; ctx.fillRect(0, 0, s, s);
      noiseOver(ctx, s, 0.08);
      ctx.strokeStyle = 'rgba(90,75,55,.55)'; ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, s - 8, s - 8); // panel seam
      ctx.fillStyle = 'rgba(70,60,45,.6)';
      for (const [x, y] of [[14, 14], [s - 14, 14], [14, s - 14], [s - 14, s - 14]]) {
        ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill();
      }
    });
  } else if (name === 'concrete') {
    t = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#8d8d8a'; ctx.fillRect(0, 0, s, s);
      noiseOver(ctx, s, 0.16); noiseOver(ctx, s, 0.05, false);
      ctx.strokeStyle = 'rgba(50,50,50,.25)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(Math.random() * s, 0);
        ctx.lineTo(Math.random() * s, s);
        ctx.stroke();
      }
    });
    t.repeat.set(2, 1);
  } else if (name === 'darkwood') {
    t = makeCanvas(256, (ctx, s) => {
      ctx.fillStyle = '#6e4f2f'; ctx.fillRect(0, 0, s, s);
      for (let i = 0; i < 40; i++) {
        ctx.strokeStyle = `rgba(${40 + Math.random() * 60},${28 + Math.random() * 40},15,.35)`;
        ctx.lineWidth = 1 + Math.random() * 2;
        ctx.beginPath(); ctx.moveTo(0, Math.random() * s); ctx.lineTo(s, Math.random() * s); ctx.stroke();
      }
      noiseOver(ctx, s, 0.12);
    });
  } else if (name === 'metal') {
    t = makeCanvas(128, (ctx, s) => {
      ctx.fillStyle = '#5a6068'; ctx.fillRect(0, 0, s, s);
      noiseOver(ctx, s, 0.1); noiseOver(ctx, s, 0.08, false);
    });
  } else if (name === 'fabric') {
    t = makeCanvas(128, (ctx, s) => {
      ctx.fillStyle = '#4a5568'; ctx.fillRect(0, 0, s, s);
      noiseOver(ctx, s, 0.2);
    });
  } else if (name === 'tile') {
    t = makeCanvas(512, (ctx, s) => {
      ctx.fillStyle = '#4c4f55'; ctx.fillRect(0, 0, s, s);
      const n = 4, cell = s / n;
      for (let gy = 0; gy < n; gy++) {
        for (let gx = 0; gx < n; gx++) {
          const v = 0.9 + Math.random() * 0.2;
          ctx.fillStyle = `rgb(${Math.round(96 * v)},${Math.round(100 * v)},${Math.round(104 * v)})`;
          ctx.fillRect(gx * cell + 2, gy * cell + 2, cell - 4, cell - 4);
        }
      }
      noiseOver(ctx, s, 0.18);
    });
    t.repeat.set(8, 6);
  }
  TexCache[name] = t;
  return t;
}

const MatCache = {};
function mat(name) {
  if (MatCache[name]) return MatCache[name];
  const m = new THREE.MeshStandardMaterial({ map: tex(name), roughness: 0.92, metalness: 0.02 });
  if (name === 'metal') { m.roughness = 0.45; m.metalness = 0.7; }
  MatCache[name] = m;
  return m;
}

// ---------------- map ----------------
export const MAP_CATALOG = Object.freeze([
  Object.freeze({ id: 'relay-depot', name: 'Relay Depot', theme: 'Industrial logistics yard' }),
  Object.freeze({ id: 'pinewatch-outpost', name: 'Pinewatch Outpost', theme: 'Rural timber and communications station' }),
  Object.freeze({ id: 'foundry-social', name: 'Foundry Social', theme: 'Converted industrial social club' }),
  Object.freeze({ id: 'night-market', name: 'Night Market', theme: 'Urban night-market hall and back alleys' }),
]);

export class GameMap {
  constructor(scene, mapId = 'relay-depot') {
    this.mapId = MAP_CATALOG.some((map) => map.id === mapId) ? mapId : 'relay-depot';
    this.scene = scene;
    this.root = new THREE.Group();
    scene.add(this.root);

    this.solids = [];        // meshes bullets / LOS raycasts hit
    this.colliders = [];     // {mesh, box} movement blocking
    this.destructibles = []; // {mesh, box, type, hp}
    this.recByMesh = new Map();
    this.lights = [];
    this.particles = [];
    this.decals = [];
    this.nav = [];

    this._buildParticles();
    this._buildDecals();
    this._buildShell();
    if (this.mapId === 'relay-depot') {
      this._buildWalls();
      this._buildSoftWalls();
      this._buildBarricades();
      this._buildFurniture();
    } else if (this.mapId === 'pinewatch-outpost') {
      this._buildPinewatchWalls();
      this._buildPinewatchSoftWalls();
      this._buildPinewatchBarricades();
      this._buildPinewatchFurniture();
    } else if (this.mapId === 'foundry-social') {
      this._buildFoundryWalls();
      this._buildFoundrySoftWalls();
      this._buildFoundryBarricades();
      this._buildFoundryFurniture();
    } else {
      this._buildNightMarketWalls();
      this._buildNightMarketSoftWalls();
      this._buildNightMarketBarricades();
      this._buildNightMarketFurniture();
    }
    this._buildExpandedYards();
    this._buildObjective();
    this._buildLights();
    this._buildNav();
    this._buildObjectiveNav();
    this._buildYardNav();
  }

  // ---------- construction helpers ----------
  _box(w, h, d, x, y, z, material, opts = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    if (opts.rx) mesh.rotation.x = opts.rx;
    if (opts.ry) mesh.rotation.y = opts.ry;
    if (opts.rz) mesh.rotation.z = opts.rz;
    mesh.userData.type = opts.type || 'wall';
    this.root.add(mesh);
    if (opts.solid !== false) this.solids.push(mesh);
    if (opts.collide !== false) {
      const box = new THREE.Box3().setFromObject(mesh);
      const rec = { mesh, box };
      this.colliders.push(rec);
      mesh.userData.colRec = rec;
    }
    return mesh;
  }

  // Wall along an axis with door/window openings.
  // axis 'x': runs along x at z=fixed. axis 'z': runs along z at x=fixed.
  // openings: [{at, width, y0, y1}]
  wallRun({ axis, fixed, from, to, height = 3, thick = 0.2, m, openings = [], collide = true }) {
    const ops = [...openings].sort((a, b) => a.at - b.at);
    let cursor = from;
    const seg = (a, b, y0, y1, vaultableWindow = false) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const mid = (a + b) / 2, len = b - a, hh = y1 - y0;
      const mesh = axis === 'x'
        ? this._box(len, hh, thick, mid, y0 + hh / 2, fixed, m, { collide, type: 'wall' })
        : this._box(thick, hh, len, fixed, y0 + hh / 2, mid, m, { collide, type: 'wall' });
      if (vaultableWindow) mesh.userData.vaultableWindow = true;
    };
    for (const op of ops) {
      const s = op.at - op.width / 2, e = op.at + op.width / 2;
      seg(cursor, s, 0, height);
      if (op.y0 > 0) seg(s, e, 0, op.y0, op.y1 > op.y0);
      if (op.y1 < height) seg(s, e, op.y1, height);
      cursor = e;
    }
    seg(cursor, to, 0, height);
  }

  // Destructible drywall: grid of independent panels.
  softWall({ axis, fixed, from, to, height = 3, thick = 0.15 }) {
    const pw = 0.78, gap = 0.02, rows = 2, rh = height / rows;
    const m = mat('soft');
    let a = from;
    while (a < to - 0.05) {
      const w = Math.min(pw, to - a);
      for (let r = 0; r < rows; r++) {
        const y = r * rh + rh / 2;
        const mesh = axis === 'x'
          ? this._box(w - gap, rh - gap, thick, a + w / 2, y, fixed, m, { type: 'soft' })
          : this._box(thick, rh - gap, w - gap, fixed, y, a + w / 2, m, { type: 'soft' });
        mesh.userData.hp = 70;
        this.destructibles.push({ mesh, box: mesh.userData.colRec.box, type: 'soft', hp: 70 });
        this.recByMesh.set(mesh, this.destructibles[this.destructibles.length - 1]);
      }
      a += pw;
    }
  }

  // Horizontal planks nailed across an opening (barricade / window cover).
  planks({ axis, fixed, at, width, ys, hp = 55 }) {
    const m = mat('darkwood');
    for (let i = 0; i < ys.length; i++) {
      const y = ys[i];
      const rot = (i % 2 ? 1 : -1) * (0.04 + Math.random() * 0.05);
      const mesh = axis === 'x'
        ? this._box(width, 0.15, 0.09, at, y, fixed, m, { rz: rot, type: 'plank' })
        : this._box(0.09, 0.15, width, fixed, y, at, m, { rx: rot, type: 'plank' });
      mesh.userData.hp = hp;
      const rec = { mesh, box: mesh.userData.colRec.box, type: 'plank', hp };
      this.destructibles.push(rec);
      this.recByMesh.set(mesh, rec);
    }
  }

  furn(w, h, d, x, y, z, m, ry = 0) {
    return this._box(w, h, d, x, y + h / 2, z, m, { type: 'furniture', ry });
  }

  _yardBuilding({ x, z, width, depth, height = 3.6, material, doorSide = 'inner', doorWidth = 2.6 }) {
    const door = (at, width = doorWidth) => ({ at, width, y0: 0, y1: 2.5 });
    this.wallRun({ axis: 'x', fixed: z - depth / 2, from: x - width / 2, to: x + width / 2,
      height, thick: 0.24, m: material, openings: doorSide === 'north' ? [door(x)] : [] });
    this.wallRun({ axis: 'x', fixed: z + depth / 2, from: x - width / 2, to: x + width / 2,
      height, thick: 0.24, m: material, openings: doorSide === 'south' ? [door(x)] : [] });
    const innerX = x < 0 ? x + width / 2 : x - width / 2;
    const outerX = x < 0 ? x - width / 2 : x + width / 2;
    this.wallRun({ axis: 'z', fixed: innerX, from: z - depth / 2, to: z + depth / 2,
      height, thick: 0.24, m: material, openings: doorSide === 'inner' ? [door(z)] : [] });
    this.wallRun({ axis: 'z', fixed: outerX, from: z - depth / 2, to: z + depth / 2,
      height, thick: 0.24, m: material, openings: doorSide === 'outer' ? [door(z)] : [] });
    this._box(width + 0.35, 0.18, depth + 0.35, x, height + 0.09, z, material,
      { type: 'roof', collide: false });
  }

  _buildExpandedYards() {
    const metal = mat('metal'), concrete = mat('concrete'), wood = mat('darkwood');
    // Enlarged service yards: pads run from the flank walls out to the new
    // perimeter fences at x=±45; the south apron link is kept intact.
    const pad = (x, z, material = concrete) => this._box(27, 0.08, 28, x, -0.05, z, material,
      { type: 'floor', collide: false });
    for (const side of [-1, 1]) {
      pad(side * 29.5, 0);
      this.wallRun({ axis: 'z', fixed: side * 45, from: -16, to: 16, height: 1.8,
        thick: 0.12, m: metal, openings: [{ at: 0, width: 4, y0: 0, y1: 1.8 }] });
    }

    // Shared extras: an outlying shed on the south strip of each yard (door on
    // the building-facing wall) plus loose crates for cover. The shed sits at
    // x∈[35.8,39.8], z∈[3.5,9.5] — clear of the old sheds, the lane lines at
    // x=21 / z=-10..-11 / x=41 / z≈10.5, the perimeter gate spur, and pad edges.
    const yardExtras = (side, shedMat, crateA, crateB) => {
      this._yardBuilding({ x: side * 37.8, z: 6.5, width: 4, depth: 6, height: 3.2,
        material: shedMat, doorWidth: 2.2 });
      this.furn(1.3, 1.15, 1.3, side * 26, 0, -12.4, crateA);
      this.furn(1.6, 0.95, 1.1, side * 33, 0, -12.6, crateB);
      this.furn(1.2, 1.05, 1.2, side * 26, 0, 12.5, crateB);
      this.furn(1.5, 0.85, 1.0, side * 33, 0, 12.6, crateA);
    };

    if (this.mapId === 'relay-depot') {
      for (const side of [-1, 1]) {
        this._yardBuilding({ x: side * 29, z: -2, width: 12, depth: 12, height: 4.2,
          material: side < 0 ? concrete : metal, doorWidth: 3.2 });
        this.furn(2.6, 1.25, 1.2, side * 25.8, 0, 5.8, wood);
        this.furn(2.6, 1.25, 1.2, side * 30.8, 0, 6.0, wood);
        this.furn(3.2, 1.15, 1.0, side * 28.8, 0, -8.3, metal);
        yardExtras(side, metal, metal, wood);
      }
      this.furn(5.4, 1.15, 1.8, -21.5, 0, 4.5, wood);
      this.furn(5.4, 1.15, 1.8, 21.5, 0, -6.5, metal);
      this.furn(1.0, 1.9, 4.2, -20.7, 0, -5.6, metal);
      this.furn(1.0, 1.9, 4.2, 20.7, 0, 5.4, metal);
    } else if (this.mapId === 'pinewatch-outpost') {
      for (const side of [-1, 1]) {
        this._yardBuilding({ x: side * 29, z: -2.5, width: 11, depth: 10, height: 3.2,
          material: wood, doorWidth: 2.8 });
        this.furn(4.2, 0.9, 1.0, side * 28.5, 0, 4.7, wood);
        this.furn(4.2, 0.9, 1.0, side * 28.5, 0, -7.8, wood);
        this.furn(1.1, 1.25, 4.0, side * 21.6, 0, 6.5, wood);
        yardExtras(side, wood, wood, wood);
      }
      this.furn(5.6, 0.75, 0.9, -21.5, 0, -6.0, wood);
      this.furn(5.6, 0.75, 0.9, 21.5, 0, 6.0, wood);
      this.furn(2.2, 1.35, 1.1, -31, 0, -3, metal);
    } else if (this.mapId === 'foundry-social') {
      this._yardBuilding({ x: -29, z: -2, width: 12, depth: 12, height: 4.1,
        material: concrete, doorWidth: 3.0 });
      this._yardBuilding({ x: 29, z: -2, width: 12, depth: 12, height: 3.4,
        material: wood, doorWidth: 3.2 });
      for (const side of [-1, 1]) {
        this.furn(3.1, 0.8, 0.8, side * 25.8, 0, 5.5, wood);
        this.furn(3.1, 0.8, 0.8, side * 31.2, 0, 5.5, wood);
        this.furn(1.2, 1.25, 1.2, side * 22.0, 0, -6.2, metal);
        // Brick-ish outbuilding for the foundry yard.
        this._yardBuilding({ x: side * 37.8, z: 6.5, width: 4, depth: 6, height: 3.2,
          material: concrete, doorWidth: 2.2 });
        this.furn(1.2, 0.9, 1.2, side * 26, 0, -12.4, concrete);
        this.furn(1.5, 0.8, 1.1, side * 33, 0, -12.6, concrete);
        this.furn(1.3, 0.95, 1.3, side * 26, 0, 12.5, concrete);
        this.furn(1.1, 0.85, 1.1, side * 33, 0, 12.6, metal);
      }
      this.furn(5.2, 0.9, 1.0, -29, 0, -2, metal);
      this.furn(2.4, 0.55, 2.4, 27.8, 0, -2.8, wood);
      this.furn(2.4, 0.55, 2.4, 30.2, 0, -2.8, wood);
    } else {
      // Night market: the side pads become back-street market rows — a storage
      // shack per side, two awning stall tables each, and loose crates. Props
      // keep clear of the yard nav lanes (x≈±21, the z≈±10/-11 runs and the
      // shed spur at z≈6.5).
      const awnMat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.02 });
      for (const side of [-1, 1]) {
        this._yardBuilding({ x: side * 37.8, z: 6.5, width: 4, depth: 6, height: 3.2,
          material: side < 0 ? mat('concrete') : mat('metal'), doorWidth: 2.2 });
        this.furn(1.3, 1.15, 1.3, side * 26, 0, -12.4, wood);
        this.furn(1.6, 0.95, 1.1, side * 33, 0, -12.6, metal);
        this.furn(1.2, 1.05, 1.2, side * 26, 0, 12.5, metal);
        this.furn(1.5, 0.85, 1.0, side * 33, 0, 12.6, wood);
        this.furn(2.4, 1.0, 1.1, side * 27, 0, 5.5, wood);
        this.furn(2.4, 1.0, 1.1, side * 27, 0, -5, wood);
        this._box(2.9, 0.07, 1.7, side * 27, 2.3, 5.5,
          awnMat(side < 0 ? 0x2f7f74 : 0xa83a32), { type: 'awning', collide: false });
        this._box(2.9, 0.07, 1.7, side * 27, 2.3, -5,
          awnMat(side < 0 ? 0xc78f2d : 0x46598a), { type: 'awning', collide: false });
      }
    }
  }

  // ---------- level geometry ----------
  // The original compound remains the central building; the site-specific
  // service yards extend its footprint on both flanks.
  _buildShell() {
    // interior floor
    const floorMaterial = this.mapId === 'pinewatch-outpost' ? mat('darkwood')
      : this.mapId === 'foundry-social' ? mat('concrete')
      : this.mapId === 'night-market' ? mat('tile') : mat('floor');
    const floor = this._box(32.4, 0.5, 27, 0, -0.25, -3.5, floorMaterial, { type: 'floor' });
    floor.userData.type = 'floor';
    // ceiling
    const ceil = this._box(32.4, 0.12, 27, 0, 3.06, -3.5, mat('plaster'), { type: 'ceiling', collide: false });
    ceil.userData.type = 'ceiling';
    // loading apron and perimeter floodlight rail
    this._box(32, 0.14, 13.6, 0, 0.05, 18.9, this.mapId === 'pinewatch-outpost' ? mat('darkwood') : mat('concrete'), { type: 'floor' });
    if (this.mapId === 'relay-depot') this._box(32, 0.9, 0.08, 0, 0.6, 25.7, mat('metal'), { type: 'railing' });
    // outside ground
    const g = new THREE.Mesh(new THREE.PlaneGeometry(300, 300), new THREE.MeshStandardMaterial({ color: 0x0c1116, roughness: 1 }));
    g.rotation.x = -Math.PI / 2; g.position.y = -0.04;
    this.root.add(g);
  }

  _buildPinewatchWalls() {
    const outer = mat('darkwood'), inner = mat('plaster');
    const door = (at, width = 2) => ({ at, width, y0: 0, y1: 2.25 });
    const window = (at, width = 1.8) => ({ at, width, y0: 0.9, y1: 2.25 });
    this.wallRun({ axis: 'x', fixed: -17, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [door(-8), door(8)] });
    this.wallRun({ axis: 'x', fixed: 10, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [door(0), window(-10), window(10)] });
    this.wallRun({ axis: 'z', fixed: -16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3)] });
    this.wallRun({ axis: 'z', fixed: 16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3)] });

    // The cross-lane and two hut partitions create several independent entries
    // to the equipment room without making any one doorway a dead end.
    this.wallRun({ axis: 'x', fixed: 2, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [door(-8), door(-4), door(0), door(4), door(8)] });
    this.wallRun({ axis: 'z', fixed: -5, from: -10, to: 2, thick: 0.22, m: inner,
      openings: [door(-6)] });
    this.wallRun({ axis: 'z', fixed: 5, from: -10, to: 2, thick: 0.22, m: inner,
      openings: [door(-6), door(0)] });
    this.wallRun({ axis: 'x', fixed: -2, from: 5, to: 16, thick: 0.22, m: inner,
      openings: [door(10), door(14)] });
    // Short screens give the comms hut a second wrap-around entrance.
    this.wallRun({ axis: 'z', fixed: 12.8, from: -2, to: 11.8, thick: 0.18, m: inner,
      openings: [door(5.5)] });
  }

  _buildPinewatchSoftWalls() {
    this.softWall({ axis: 'x', fixed: 2, from: -5, to: -3 });
    this.softWall({ axis: 'x', fixed: 2, from: 3, to: 5 });
    // Breach screens flanking the objective hut: an east alcove screen with a
    // soft door and a north-west store screen. Both stay clear of nav nodes
    // and the perimeter/north exterior doors.
    const inner = mat('plaster');
    this.wallRun({ axis: 'z', fixed: 9, from: -16, to: -10.5, thick: 0.22, m: inner,
      openings: [{ at: -13, width: 2, y0: 0, y1: 2.25 }] });
    this.softWall({ axis: 'z', fixed: 9, from: -14, to: -12 });
    this.wallRun({ axis: 'z', fixed: -9, from: -16, to: -11, thick: 0.22, m: inner,
      openings: [{ at: -13.5, width: 2, y0: 0, y1: 2.25 }] });
    this.softWall({ axis: 'z', fixed: -9, from: -14.5, to: -12.5 });
    // Soft dividers inside the two new yard sheds.
    for (const side of [-1, 1]) {
      this.softWall({ axis: 'z', fixed: side * 37.8, from: 5.1, to: 7.9 });
    }
  }

  _buildPinewatchBarricades() {
    const ys = [0.35, 0.7, 1.05, 1.4, 1.75];
    const wYs = [1.05, 1.5, 1.95];
    this.planks({ axis: 'x', fixed: -17, at: -8, width: 1.8, ys });
    this.planks({ axis: 'z', fixed: -16, at: 3, width: 1.8, ys });
    this.planks({ axis: 'z', fixed: 16, at: 3, width: 1.8, ys });
    // Window covers on the south wall (openings are 1.8 wide).
    this.planks({ axis: 'x', fixed: 10, at: -10, width: 1.8, ys: wYs });
    this.planks({ axis: 'x', fixed: 10, at: 10, width: 1.8, ys: wYs });
  }

  _buildPinewatchFurniture() {
    const wood = mat('darkwood'), metal = mat('metal');
    // Bunkhouse and field workshop furnishings leave clear door approaches.
    this.furn(3.2, 0.65, 0.8, -11, 0, -7.5, wood);
    this.furn(3.2, 0.65, 0.8, -11, 0, -3.1, wood);
    this.furn(0.65, 1.7, 2.6, -14.2, 0, -5.5, metal);
    this.furn(3.2, 0.9, 0.75, -11, 0, 6.5, wood);
    this.furn(0.75, 1.6, 2.4, -14.3, 0, 7.5, metal);
    this.furn(2.6, 0.8, 0.75, 2.3, 0, 8.7, wood);
    this.furn(1.0, 1.1, 1.0, -7.5, 0, 8.6, wood);
    this.furn(1.0, 1.1, 1.0, 7.2, 0, 8.7, wood);
    this.furn(0.65, 1.6, 2.4, 13.6, 0, 2.3, metal);
    this.furn(1.8, 0.75, 0.7, 13.4, 0, 9.2, wood);
    this.furn(1.7, 0.8, 0.7, 13.8, 0, -8.2, wood);
  }

  _buildFoundryWalls() {
    const outer = mat('concrete'), inner = mat('plaster');
    const door = (at, width = 2) => ({ at, width, y0: 0, y1: 2.25 });
    const window = (at, width = 1.8) => ({ at, width, y0: 0.9, y1: 2.25 });
    this.wallRun({ axis: 'x', fixed: -17, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [door(-8), door(8)] });
    this.wallRun({ axis: 'x', fixed: 10, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [door(0), window(-10), window(10)] });
    this.wallRun({ axis: 'z', fixed: -16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3)] });
    this.wallRun({ axis: 'z', fixed: 16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3)] });

    // A stage-side objective room opens to the foyer and both flank corridors.
    this.wallRun({ axis: 'x', fixed: -2, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [door(-9), door(0, 2.4), door(9)] });
    this.wallRun({ axis: 'z', fixed: -6, from: -10, to: -2, thick: 0.22, m: inner,
      openings: [door(-6)] });
    this.wallRun({ axis: 'z', fixed: 6, from: -10, to: -2, thick: 0.22, m: inner,
      openings: [door(-6)] });
    this.wallRun({ axis: 'x', fixed: 3, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [door(-10), door(-7), door(-3), door(4), door(7), door(11)] });
    this.wallRun({ axis: 'x', fixed: 8, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [door(-11), door(-2), door(8)] });
    this.wallRun({ axis: 'z', fixed: 0, from: 3, to: 8, thick: 0.18, m: inner,
      openings: [door(5.5)] });
  }

  _buildFoundrySoftWalls() {
    this.softWall({ axis: 'x', fixed: 3, from: -8, to: -6 });
    this.softWall({ axis: 'x', fixed: 3, from: 6, to: 8 });
    // Stage-room flank breaches: matching north-west and north-east alcove
    // screens with soft doors, clear of the z=-17 exterior doors and nodes.
    const inner = mat('plaster');
    this.wallRun({ axis: 'z', fixed: -8.5, from: -16, to: -10.5, thick: 0.22, m: inner,
      openings: [{ at: -13, width: 2, y0: 0, y1: 2.25 }] });
    this.softWall({ axis: 'z', fixed: -8.5, from: -14, to: -12 });
    this.wallRun({ axis: 'z', fixed: 8.5, from: -16, to: -10.5, thick: 0.22, m: inner,
      openings: [{ at: -13, width: 2, y0: 0, y1: 2.25 }] });
    this.softWall({ axis: 'z', fixed: 8.5, from: -14, to: -12 });
    // Soft dividers inside the two new yard sheds.
    for (const side of [-1, 1]) {
      this.softWall({ axis: 'z', fixed: side * 37.8, from: 5.1, to: 7.9 });
    }
  }

  _buildFoundryBarricades() {
    const ys = [0.35, 0.7, 1.05, 1.4, 1.75];
    const wYs = [1.05, 1.5, 1.95];
    this.planks({ axis: 'x', fixed: -17, at: 8, width: 1.8, ys });
    this.planks({ axis: 'z', fixed: -16, at: 3, width: 1.8, ys });
    this.planks({ axis: 'z', fixed: 16, at: 3, width: 1.8, ys });
    // Window covers on the south wall (openings are 1.8 wide).
    this.planks({ axis: 'x', fixed: 10, at: -10, width: 1.8, ys: wYs });
    this.planks({ axis: 'x', fixed: 10, at: 10, width: 1.8, ys: wYs });
  }

  _buildFoundryFurniture() {
    const wood = mat('darkwood'), metal = mat('metal'), fabric = mat('fabric');
    // Lounge seating, cafe tables and a long service counter shape the former
    // factory hall while preserving the routes around the stage room.
    this.furn(2.8, 0.8, 0.8, -11, 0, -5.5, wood);
    this.furn(0.8, 0.9, 2.8, -14, 0, -5.5, metal);
    this.furn(2.5, 0.65, 0.8, 11.5, 0, -5.5, wood);
    this.furn(0.8, 0.9, 2.5, 14.3, 0, -5.5, metal);
    this.furn(2.3, 0.55, 0.9, -11.5, 0, 0.1, fabric);
    this.furn(2.3, 0.55, 0.9, 11.5, 0, 0.1, fabric);
    this.furn(1.2, 0.75, 1.2, -3, 0, 0.1, wood);
    this.furn(1.2, 0.75, 1.2, 3, 0, 0.1, wood);
    this.furn(4.8, 1.05, 0.75, 10.5, 0, 6.1, metal);
    this.furn(2.4, 0.8, 0.8, -10.5, 0, 6.2, wood);
    this.furn(2.4, 0.8, 0.8, 4.2, 0, 10, wood);
    this.furn(0.75, 1.6, 2.6, 14.3, 0, 9.6, metal);
  }

  _buildNightMarketWalls() {
    const outer = mat('concrete'), inner = mat('plaster');
    const door = (at, width = 2) => ({ at, width, y0: 0, y1: 2.25 });
    const window = (at, width = 1.8) => ({ at, width, y0: 0.9, y1: 2.25 });
    // Perimeter: the south wall faces the street apron (main door + two
    // boarded shutters); the rear wall is sealed apart from boarded windows.
    this.wallRun({ axis: 'x', fixed: -17, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [window(-8), window(0), window(8)] });
    this.wallRun({ axis: 'x', fixed: 10, from: -16.15, to: 16.15, thick: 0.3, m: outer,
      openings: [{ at: 0, width: 2.6, y0: 0, y1: 2.4 }, window(-10), window(10)] });
    this.wallRun({ axis: 'z', fixed: -16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3), window(-13)] });
    this.wallRun({ axis: 'z', fixed: 16, from: -17, to: 10, thick: 0.3, m: outer,
      openings: [door(3), window(-13)] });

    // Hall / back-of-house divider: the wide centre door is the main lane to
    // the store, both office doors are soft-walled breach spots, and an
    // interior boarded window completes the vault loop (hall <-> store).
    this.wallRun({ axis: 'x', fixed: -9, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [door(-10), door(0, 2.6), window(4.5, 1.6), door(10)] });
    // The back offices flank the store and each keeps a door into it, so the
    // rear lane wraps around without relying on the soft breaches.
    this.wallRun({ axis: 'z', fixed: -5.5, from: -17, to: -9, thick: 0.22, m: inner,
      openings: [door(-13)] });
    this.wallRun({ axis: 'z', fixed: 5.5, from: -17, to: -9, thick: 0.22, m: inner,
      openings: [door(-13)] });
  }

  _buildNightMarketSoftWalls() {
    // Breach spots: soft drywall fills both office doorways on the hall
    // divider, so attackers can open their own routes into the back offices.
    this.softWall({ axis: 'x', fixed: -9, from: -11, to: -9 });
    this.softWall({ axis: 'x', fixed: -9, from: 9, to: 11 });
    // A low soft screen inside the west office backs a small stock nook off
    // the north wall; it stays clear of the office node and the window vault.
    this.softWall({ axis: 'x', fixed: -14.6, from: -16, to: -13.2 });
  }

  _buildNightMarketBarricades() {
    const dYs = [0.35, 0.7, 1.05, 1.4, 1.75];
    const wYs = [1.05, 1.5, 1.95];
    // Boarded flank doors into the side yards (breach them or use the apron).
    this.planks({ axis: 'z', fixed: -16, at: 3, width: 1.8, ys: dYs });
    this.planks({ axis: 'z', fixed: 16, at: 3, width: 1.8, ys: dYs });
    // Boarded shutters on the street front.
    this.planks({ axis: 'x', fixed: 10, at: -10, width: 1.8, ys: wYs });
    this.planks({ axis: 'x', fixed: 10, at: 10, width: 1.8, ys: wYs });
    // Boarded rear-wall windows (offices/store) and office flank windows.
    this.planks({ axis: 'x', fixed: -17, at: -8, width: 1.8, ys: wYs });
    this.planks({ axis: 'x', fixed: -17, at: 0, width: 1.8, ys: wYs });
    this.planks({ axis: 'x', fixed: -17, at: 8, width: 1.8, ys: wYs });
    this.planks({ axis: 'z', fixed: -16, at: -13, width: 1.8, ys: wYs });
    this.planks({ axis: 'z', fixed: 16, at: -13, width: 1.8, ys: wYs });
    // Interior divider window: the vault loop between hall and store.
    this.planks({ axis: 'x', fixed: -9, at: 4.5, width: 1.5, ys: wYs });
  }

  _buildNightMarketFurniture() {
    const wood = mat('darkwood'), metal = mat('metal');
    const awnMat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0.02 });
    const awnColors = [0xa83a32, 0x2f7f74, 0xc78f2d, 0x46598a, 0x8a4a7d, 0x3f7f46];
    const produce = [0xc0392b, 0x27ae60, 0xe67e22, 0xf1c40f];
    let awnIdx = 0;
    // Market stall counters in two rows flanking the centre lane; the awnings
    // lean out over the lane and the counters carry loose produce (decor).
    const stall = (x, z, faceDir) => {
      this.furn(0.95, 1.05, 2.4, x, 0, z, wood);
      this._box(2.0, 0.07, 2.7, x + faceDir * 0.9, 2.35, z,
        awnMat(awnColors[awnIdx % awnColors.length]),
        { type: 'awning', collide: false, rz: -faceDir * 0.08 });
      const c1 = produce[awnIdx % produce.length], c2 = produce[(awnIdx + 2) % produce.length];
      this._box(0.34, 0.24, 0.34, x, 1.17, z - 0.6, awnMat(c1), { type: 'prop', solid: false, collide: false });
      this._box(0.3, 0.22, 0.3, x, 1.16, z + 0.55, awnMat(c2), { type: 'prop', solid: false, collide: false });
      awnIdx++;
    };
    for (const z of [5.8, 2.4, -1.0]) { stall(-9, z, 1); stall(9, z, -1); }
    // Crate stacks: lane cover near the street doors and flanking the objective.
    this.furn(1.15, 1.15, 1.15, -13.6, 0, 7.6, wood);
    this.furn(0.9, 0.9, 0.9, -13.5, 1.15, 7.5, wood);
    this.furn(1.15, 1.15, 1.15, 13.6, 0, 7.6, wood);
    this.furn(0.9, 0.9, 0.9, 13.5, 1.15, 7.5, wood);
    this.furn(1.1, 1.1, 1.1, -13.8, 0, -3.5, wood);
    this.furn(1.1, 1.1, 1.1, 13.8, 0, -3.5, wood);
    this.furn(1.2, 1.05, 1.2, -5.8, 0, -6.6, wood);
    this.furn(1.2, 1.05, 1.2, 5.8, 0, -6.6, wood);
    // Elevated produce docks (step-up height) in the alley corners.
    this._box(2.8, 0.48, 1.8, -13.5, 0.24, -7.2, wood, { type: 'platform' });
    this._box(2.8, 0.48, 1.8, 13.5, 0.24, -7.2, wood, { type: 'platform' });
    // Back offices: desks, shelving, crates and a store loft platform.
    this.furn(2.4, 0.82, 0.95, -10, 0, -15.2, wood);
    this.furn(2.4, 1.85, 0.7, -12.5, 0, -16.3, metal);
    this.furn(1.1, 1.0, 1.1, -7, 0, -16.1, wood);
    this.furn(2.4, 0.82, 0.95, 10, 0, -15.2, wood);
    this.furn(0.7, 1.85, 2.4, 15.2, 0, -10.4, metal);
    this.furn(1.1, 1.0, 1.1, 6.6, 0, -16.1, wood);
    this._box(2.4, 0.48, 1.8, 14.3, 0.24, -15.7, wood, { type: 'platform' });
    // Store room: shelf row, crate stack and a sorting table.
    this.furn(0.75, 1.7, 2.4, -3.2, 0, -15.6, metal);
    this.furn(1.0, 1.0, 1.0, 3.3, 0, -15.8, wood);
    this.furn(0.8, 0.8, 0.8, 3.3, 1.0, -15.8, wood);
    this.furn(1.8, 0.85, 0.8, 2.5, 0, -10.2, wood);
    // Staging cover on the street apron.
    this.furn(1.3, 1.1, 1.3, -12, 0, 13.2, wood);
    this.furn(1.3, 1.1, 1.3, 12, 0, 13.2, wood);
    // Neon market sign over the main entrance (decor only).
    this._box(4.2, 0.7, 0.12, 0, 2.72, 10.32,
      new THREE.MeshStandardMaterial({ color: 0x1a1a24, emissive: 0xff4fa3, emissiveIntensity: 0.85, roughness: 0.6 }),
      { type: 'sign', collide: false, solid: false });
  }

  _buildWalls() {
    const ext = mat('concrete');
    const inner = mat('plaster');
    const D = (at, w = 1.6, h = 2.2) => ({ at, width: w, y0: 0, y1: h });
    const Wn = (at, w = 1.8) => ({ at, width: w, y0: 0.9, y1: 2.3 });

    // ---- perimeter ----
    this.wallRun({ axis: 'x', fixed: -17, from: -16.15, to: 16.15, thick: 0.3, m: ext,
      openings: [Wn(-12), Wn(0), Wn(12)] });
    this.wallRun({ axis: 'x', fixed: 10, from: -16.15, to: 16.15, thick: 0.3, m: ext,
      openings: [D(0, 2.4, 2.4), Wn(-11), Wn(4)] });        // south loading breach
    this.wallRun({ axis: 'z', fixed: -16, from: -17, to: 10, thick: 0.3, m: ext,
      openings: [D(1.5, 1.8), Wn(-6), Wn(8)] });             // west breach
    this.wallRun({ axis: 'z', fixed: 16, from: -17, to: 10, thick: 0.3, m: ext,
      openings: [D(0, 1.8), Wn(-6), Wn(6)] });               // east breach

    // A staggered north divider creates three ways into the transfer hall.
    this.wallRun({ axis: 'x', fixed: -3, from: -16, to: 16, thick: 0.22, m: inner,
      openings: [D(-8, 2), D(-3, 3), D(0, 2.4), D(5, 3), D(8, 2)] });
    // Workshop and comms alcoves open into the middle lane.
    this.wallRun({ axis: 'z', fixed: -5, from: -3, to: 4, thick: 0.22, m: inner,
      openings: [D(0, 2)] });
    this.wallRun({ axis: 'z', fixed: 5, from: -3, to: 4, thick: 0.22, m: inner,
      openings: [D(0, 2)] });
    // The former east relay bay remains a defended cargo room off the service lane.
    this.wallRun({ axis: 'x', fixed: 4, from: 5, to: 16, thick: 0.22, m: inner,
      openings: [D(10.5, 2)] });
    // Interior screen creates a wrap-around fight around the objective.
    this.wallRun({ axis: 'z', fixed: 12.8, from: 4, to: 11.9, thick: 0.18, m: inner,
      openings: [D(7.7, 1.8)] });
  }

  _buildSoftWalls() {
    // Optional breaches bypass the two northern doors without dominating them.
    this.softWall({ axis: 'x', fixed: -3, from: -4.5, to: -1.5 });
    this.softWall({ axis: 'x', fixed: -3, from: 3.5, to: 6.5 });
    // Breach screens: a cut through the south-west loading corner and a side
    // door into the comms-room alcove. Both screens are short, so the rooms
    // they touch stay reachable around their ends; doors carry soft panels.
    const inner = mat('plaster');
    this.wallRun({ axis: 'z', fixed: -10.5, from: 4.5, to: 7.5, thick: 0.22, m: inner,
      openings: [{ at: 6, width: 2, y0: 0, y1: 2.2 }] });
    this.softWall({ axis: 'z', fixed: -10.5, from: 5, to: 7 });
    this.wallRun({ axis: 'z', fixed: 8.5, from: -13, to: -9, thick: 0.22, m: inner,
      openings: [{ at: -11, width: 2, y0: 0, y1: 2.2 }] });
    this.softWall({ axis: 'z', fixed: 8.5, from: -12, to: -10 });
    // Soft dividers inside the two new yard sheds (walk-around gaps ≥1.4 at
    // both ends keep every half reachable).
    for (const side of [-1, 1]) {
      this.softWall({ axis: 'z', fixed: side * 37.8, from: 5.1, to: 7.9 });
    }
  }

  _buildBarricades() {
    const dYs = [0.35, 0.7, 1.05, 1.4, 1.75];
    const wYs = [1.05, 1.5, 1.95];
    this.planks({ axis: 'z', fixed: -16, at: 1.5, width: 1.7, ys: dYs });
    this.planks({ axis: 'z', fixed: 16, at: 0, width: 1.7, ys: dYs });
    this.planks({ axis: 'x', fixed: 4, at: 10.5, width: 1.9, ys: dYs });
    // Reinforced window covers around the loading apron.
    this.planks({ axis: 'x', fixed: -17, at: -12, width: 1.75, ys: wYs });
    this.planks({ axis: 'x', fixed: -17, at: 0, width: 1.75, ys: wYs });
    this.planks({ axis: 'x', fixed: -17, at: 12, width: 1.75, ys: wYs });
    this.planks({ axis: 'x', fixed: 10, at: -11, width: 1.55, ys: wYs });
    this.planks({ axis: 'x', fixed: 10, at: 4, width: 1.55, ys: wYs });
    this.planks({ axis: 'z', fixed: -16, at: 8, width: 1.55, ys: wYs });
    this.planks({ axis: 'z', fixed: 16, at: -6, width: 1.55, ys: wYs });
    // Remaining unboarded flank windows (same style as the other x=±16 covers).
    this.planks({ axis: 'z', fixed: -16, at: -6, width: 1.55, ys: wYs });
    this.planks({ axis: 'z', fixed: 16, at: 6, width: 1.55, ys: wYs });
  }

  _buildFurniture() {
    const wood = mat('darkwood'), metal = mat('metal'), fab = mat('fabric');
    // Central transfer hall: separated pallets leave lanes through the middle.
    this.furn(2.8, 0.75, 0.8, -2.5, 0, 1.5, wood);
    this.furn(2.8, 0.75, 0.8, 2.5, 0, -1.2, wood);
    this.furn(0.7, 1.6, 0.7, -1.8, 0, -6.2, metal);
    this.furn(0.7, 1.6, 0.7, 1.8, 0, -6.2, metal);
    // West maintenance shop with a workbench and lockers.
    this.furn(3.8, 0.9, 0.75, -10.8, 0, -7.2, metal);
    this.furn(0.7, 1.8, 2.8, -14.5, 0, -6.7, metal);
    this.furn(2.2, 0.8, 0.8, -9.5, 0, 1.6, wood);
    this.furn(0.6, 1.9, 2.3, -13.4, 0, 2.2, metal);
    // South loading bay: two low cargo stacks create cover, not a choke.
    this.furn(1.2, 0.9, 1.2, -8.8, 0, 10.5, wood);
    this.furn(1.2, 0.9, 1.2, -13.2, 0, 10.2, wood);
    this.furn(2.4, 0.9, 0.65, -5.2, 0, 10.3, metal);
    // East comms room has broken rows and a clear route to the relay bay.
    this.furn(0.75, 1.7, 2.0, 8.3, 0, -7.1, metal);
    this.furn(0.75, 1.7, 2.0, 11.6, 0, -7.1, metal);
    this.furn(0.75, 1.7, 2.0, 14.3, 0, -7.1, metal);
    this.furn(2.0, 0.8, 0.7, 13.5, 0, -8.8, wood);
    // The north communications room has clear cross-aisles around the device.
    this.furn(2.6, 0.9, 0.85, -4.5, 0, -7.5, wood);
    this.furn(2.6, 0.9, 0.85, 4.5, 0, -7.5, metal);
    this.furn(1.8, 0.75, 0.7, 6.2, 0, -9.0, wood);
    // Former relay-side storage keeps a loop around its low cover.
    this.furn(0.9, 1.0, 0.9, 9.2, 0, 6.2, metal);
    this.furn(0.9, 1.0, 0.9, 14.4, 0, 8.7, metal);
    this.furn(1.8, 0.75, 0.7, 8.0, 0, 10.0, wood);
    this.furn(1.8, 0.75, 0.7, 14.6, 0, 5.2, wood);
    // Service crates and a console define the eastern side lane.
    this.furn(1.0, 1.1, 1.0, 3.4, 0, 8.6, wood);
    this.furn(1.0, 1.1, 1.0, 6.5, 0, 10.7, wood);
    this.furn(2.4, 1.0, 0.65, 14.0, 0, -1.8, metal);
  }

  _buildObjective() {
    const position = this.mapId === 'pinewatch-outpost' ? [11.2, -12.2]
      : this.mapId === 'night-market' ? [0, -2] : [-11.2, -12.2];
    const grp = new THREE.Group();
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 1.15, 18),
      new THREE.MeshStandardMaterial({ color: 0x5a3a2a, roughness: 0.5, metalness: 0.4 })
    );
    drum.position.y = 0.575;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.46, 0.16, 18),
      new THREE.MeshStandardMaterial({ color: 0xffb05a, emissive: 0xff5a1a, emissiveIntensity: 1.4, roughness: 0.4 })
    );
    band.position.y = 0.72;
    const lid = new THREE.Mesh(
      new THREE.CylinderGeometry(0.47, 0.47, 0.08, 18),
      new THREE.MeshStandardMaterial({ color: 0x2a2222, roughness: 0.6, metalness: 0.5 })
    );
    lid.position.y = 1.19;
    grp.add(drum, band, lid);

    const casingColor = this.mapId === 'pinewatch-outpost' ? 0x4b513d
      : this.mapId === 'foundry-social' ? 0x512f2b
      : this.mapId === 'night-market' ? 0x40344a : 0x424b4d;
    const panelMat = new THREE.MeshStandardMaterial({ color: casingColor, roughness: 0.65, metalness: 0.45 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x282c2d, roughness: 0.5, metalness: 0.7 });
    const screenColor = this.mapId === 'foundry-social' ? 0x63d9d2
      : this.mapId === 'pinewatch-outpost' ? 0x9be36a
      : this.mapId === 'night-market' ? 0xff5fa8 : 0xffc36d;
    const screenMat = new THREE.MeshStandardMaterial({
      color: screenColor, emissive: screenColor, emissiveIntensity: 1.5, roughness: 0.3,
    });
    const redMat = new THREE.MeshStandardMaterial({
      color: 0xff3020, emissive: 0xff1408, emissiveIntensity: 1.8, roughness: 0.3,
    });
    const addDevicePart = (geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const part = new THREE.Mesh(geometry, material);
      part.position.set(x, y, z);
      part.rotation.set(rx, ry, rz);
      grp.add(part);
      return part;
    };

    // A strapped arming unit, live status display, batteries, and exposed leads
    // make the objective read as an improvised armed device rather than a drum.
    for (const y of [0.34, 0.9]) {
      addDevicePart(new THREE.TorusGeometry(0.47, 0.025, 6, 24), strapMat, 0, y, 0, Math.PI / 2);
    }
    addDevicePart(new THREE.BoxGeometry(0.42, 0.48, 0.18), panelMat, 0, 0.82, 0.39);
    addDevicePart(new THREE.BoxGeometry(0.23, 0.13, 0.025), screenMat, 0, 0.94, 0.495);
    addDevicePart(new THREE.BoxGeometry(0.035, 0.025, 0.02), redMat, 0.135, 1.08, 0.49);
    for (let i = 0; i < 3; i++) {
      const buttonMat = i === 0 ? redMat : strapMat;
      addDevicePart(new THREE.BoxGeometry(0.055, 0.045, 0.025), buttonMat, -0.1 + i * 0.1, 0.72, 0.495);
    }
    for (const side of [-1, 1]) {
      addDevicePart(new THREE.CylinderGeometry(0.085, 0.085, 0.42, 10), strapMat, side * 0.39, 0.78, 0);
    }
    addDevicePart(new THREE.CylinderGeometry(0.018, 0.026, 0.3, 8), strapMat, 0.31, 1.38, -0.1, 0, 0, -0.22);
    addDevicePart(new THREE.SphereGeometry(0.045, 8, 6), redMat, 0.31, 1.55, -0.13);

    const leadColors = this.mapId === 'foundry-social'
      ? [0xd93232, 0xe8c44c, 0x49b9ce] : [0xe34832, 0x4b84ce, 0xe0c345];
    const wireMat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 });
    const wirePaths = [
      [[-0.16, 1.08, 0.4], [-0.29, 1.2, 0.31], [-0.34, 1.28, 0.03], [-0.28, 1.12, -0.3]],
      [[0.16, 1.08, 0.4], [0.28, 1.2, 0.3], [0.34, 1.28, 0.02], [0.25, 1.1, -0.32]],
      [[0.02, 1.13, 0.36], [0.08, 1.3, 0.2], [0.16, 1.32, -0.12], [0.22, 1.16, -0.31]],
    ];
    wirePaths.forEach((points, i) => {
      const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      addDevicePart(new THREE.TubeGeometry(curve, 18, 0.018, 5, false), wireMat(leadColors[i]), 0, 0, 0);
    });

    grp.position.set(position[0], 0, position[1]);
    this.root.add(grp);
    this.solids.push(drum, lid);
    const light = new THREE.PointLight(0xff7733, 5, 7, 1.8);
    light.position.set(position[0], 1.6, position[1]);
    this.root.add(light);
    this.objLight = light;
    this.objective = { pos: new THREE.Vector3(position[0], 0, position[1]), radius: 3.0, mesh: grp };
  }

  _buildLights() {
    const hemi = new THREE.HemisphereLight(0x93a7c4, 0x3a2c1c, 0.55);
    this.root.add(hemi);
    this.hemi = hemi;

    const relaySpots = [
      [0, 0, 'transfer'], [0, -6, 'northBay'], [-11.2, -13, 'relay'], [-11, -7, 'workshop'], [-11, 1.5, 'maintenance'],
      [-11, 8, 'loading'], [-3, 8, 'southLane'], [11, -6, 'comms'], [10.5, 0, 'eastLane'],
      [4, 9, 'service'], [0, 9, 'entry'],
    ];
    const spots = this.mapId === 'pinewatch-outpost'
      ? [[0, 0, 'yard'], [-11, -6, 'bunkhouse'], [-11, 7, 'workshop'], [0, 8, 'southLane'],
        [9, -6, 'comms'], [13, 2, 'eastLane'], [0, -7, 'northHut'], [-10, -8, 'northGate']]
      : this.mapId === 'foundry-social'
        ? [[0, 0, 'foyer'], [-11, -6, 'loungeWest'], [11, -6, 'loungeEast'], [0, 6, 'danceFloor'],
          [10, 6, 'bar'], [0, -7, 'stage'], [-10, 9, 'entryWest'], [10, 9, 'entryEast']]
        : this.mapId === 'night-market'
          ? [[0, 6, 'market'], [-9, 3, 'stallW'], [9, 3, 'stallE'], [0, -2, 'objective'],
            [-12.5, -2, 'alleyW'], [12.5, -2, 'alleyE'], [0, -9, 'backDoor'], [0, -13, 'store'],
            [-10, -13, 'officeW'], [10, -13, 'officeE']]
          : relaySpots;
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffdca0, emissiveIntensity: 2.2 });
    for (const [x, z, tag] of spots) {
      const l = new THREE.PointLight(0xffe2b0, 16, 13, 1.7);
      l.position.set(x, 2.72, z);
      this.root.add(l);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), lampMat);
      lamp.position.set(x, 2.96, z);
      this.root.add(lamp);
      l.userData.tag = tag;
      this.lights.push(l);
    }
    // cool floodlights over the expanded side yards (the interior spots
    // leave the pads pitch-dark, which reads as a bug at night)
    const yardSpots = [[20, 10], [26, -11], [38, 6], [41, -8]];
    for (const [ax, z] of yardSpots) {
      for (const sx of [1, -1]) {
        const x = sx * ax;
        const l = new THREE.PointLight(0xcfe0ff, 30, 26, 1.7);
        l.position.set(x, 3.4, z);
        this.root.add(l);
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.5), lampMat);
        lamp.position.set(x, 3.3, z);
        this.root.add(lamp);
        l.userData.tag = 'yard';
        this.lights.push(l);
      }
    }
  }

  applyQuality(q) {
    // only two point lights cast shadows — each shadow light costs 6 extra scene
    // passes per frame and was the main source of stutter when hugging walls
    const shadowCasters = { high: ['workshop', 'relay'], medium: [], low: [] };
    const minLights = { high: 99, medium: 99, low: 5 };
    let on = 0;
    for (const l of this.lights) {
      let enable = on < minLights[q];
      if (enable) on++;
      l.visible = enable;
      l.castShadow = q === 'high' && shadowCasters.high.includes(l.userData.tag);
      if (l.castShadow) { l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.004; }
    }
    this.hemi.intensity = q === 'low' ? 0.75 : 0.55;

    // Blender high-fidelity dressing layer — high quality only. The shells are
    // slightly larger than the procedural colliders (which stay inside for
    // collision/LOS), plus props, beams and lanterns. Medium/low keep the
    // old-style procedural look.
    const want = q === 'high';
    if (want && !this._highDressing && hasModel('map:' + this.mapId)) {
      this._highDressing = buildModel('map:' + this.mapId);
      if (this._highDressing) this.root.add(this._highDressing);
    }
    if (this._highDressing) this._highDressing.visible = want;
  }

  // ---------- nav graph ----------
  _node(x, z) { this.nav.push({ pos: new THREE.Vector3(x, 0, z), edges: [] }); return this.nav.length - 1; }
  _link(a, b) { this.nav[a].edges.push(b); this.nav[b].edges.push(a); }

  _buildNav() {
    if (this.mapId !== 'relay-depot') {
      this._buildAltNav();
      return;
    }
    // The graph follows the south loading lane, central doors, and flanking routes.
    const outsideW = this._node(-5, 14.4), outsideMW = this._node(-2.5, 14.4);
    const entry = this._node(0, 14.4), outsideME = this._node(2.5, 14.4), outsideE = this._node(5, 14.4);
    const south = this._node(0, 10.5), transfer = this._node(0, 7.8);
    const southW = this._node(-4, 7), southE = this._node(4, 7);
    const midW = this._node(-3.5, 0), mid = this._node(0, 0), midE = this._node(3.5, 0);
    const northDoorW = this._node(-8, -3), northDoor = this._node(0, -3), northDoorE = this._node(8, -3);
    const northW = this._node(-8, -5.5), north = this._node(0, -5.5), northE = this._node(8, -5.5);
    const shopDoor = this._node(-5, 0), shopW = this._node(-8, 0), shopBack = this._node(-12, 0);
    const shopNorth = this._node(-12, -5), shopSouth = this._node(-12, 5);
    const westEntry = this._node(-15.2, 1.5), westSouth = this._node(-14, 5.5);
    const westLoad = this._node(-12, 9), loadMid = this._node(-7, 9);
    const eastDoor = this._node(5, 0), eastLane = this._node(8, 0);
    const comms = this._node(11, -4.8), commsW = this._node(9, -5), commsE = this._node(14, -4.8);
    const bayDoor = this._node(10.5, 4.8), bayWest = this._node(10.2, 6.8), bayCenter = this._node(11.5, 8.8);
    const bayPass = this._node(13.5, 7.7), bayEastLow = this._node(15.3, 6.2), bayEastHigh = this._node(15.3, 9.8);
    const eastEntry = this._node(15.2, 0);
    const service = this._node(4.8, 9.5);

    this._link(outsideW, outsideMW); this._link(outsideMW, entry);
    this._link(entry, outsideME); this._link(outsideME, outsideE);
    this._link(entry, south); this._link(south, transfer);
    this._link(south, southW); this._link(south, southE);
    this._link(transfer, mid); this._link(mid, midW); this._link(mid, midE);
    this._link(mid, northDoor); this._link(midW, shopDoor); this._link(midE, eastDoor);
    this._link(northDoorW, northW); this._link(northDoor, north); this._link(northDoorE, northE);
    this._link(northW, north); this._link(north, northE);
    this._link(northDoorW, shopDoor); this._link(northDoorE, eastDoor);
    this._link(shopDoor, shopW); this._link(shopW, shopBack);
    this._link(shopBack, shopSouth); this._link(shopSouth, westSouth); this._link(westSouth, westEntry);
    this._link(northW, shopNorth);
    this._link(shopSouth, westLoad); this._link(westLoad, loadMid); this._link(loadMid, southW);
    this._link(eastDoor, eastLane); this._link(eastLane, eastEntry); this._link(eastLane, bayDoor);
    this._link(commsW, comms); this._link(comms, commsE); this._link(northDoorE, commsW);
    this._link(bayDoor, bayWest); this._link(bayWest, bayCenter); this._link(bayCenter, bayPass);
    this._link(bayPass, bayEastLow); this._link(bayEastLow, bayEastHigh);
    this._link(southE, service); this._link(service, bayWest);

    // Attackers stage on the exterior apron and enter through the open south door.
    this.spawnAttack = [
      new THREE.Vector3(5, 0, 15.1), new THREE.Vector3(7.5, 0, 15.1),
      new THREE.Vector3(10, 0, 15.1), new THREE.Vector3(12.5, 0, 15.1),
      new THREE.Vector3(15, 0, 15.1),
    ];
    this.spawnDef = [
      new THREE.Vector3(-13.8, 0, -9.2), new THREE.Vector3(-12.5, 0, -8.7),
      new THREE.Vector3(-11.2, 0, -8.4), new THREE.Vector3(-9.9, 0, -8.7),
      new THREE.Vector3(-8.6, 0, -9.2),
    ];
  }

  _buildYardNav() {
    // Foundry's flank door is door(3), same height as the pinewatch gate.
    const gateZ = this.mapId === 'relay-depot' ? 1.5 : 3;
    for (const side of [-1, 1]) {
      const gate = this.nearestNode(new THREE.Vector3(side * (this.mapId === 'relay-depot' ? 15.2 : 14), 0, gateZ));
      const gateApproach = this._node(side * 18, gateZ);
      const yardMouth = this._node(side * 21, gateZ);
      const outerApproach = this._node(side * 18, 12.4);
      const apron = this._node(side * 14, 14.4);
      const spawnLane = this.nearestNode(new THREE.Vector3(side * 5, 0, 14.4));
      // Enlarged-yard loop: corners follow the x=±45 perimeter fences and the
      // new shed line; the south lane runs through southMid so the new shed
      // door stays connected without crossing any shed or crate.
      const northWest = this._node(side * 21, -10);
      const northEast = this._node(side * 41, -11);
      const southWest = this._node(side * 21, 10);
      const southMid = this._node(side * 31, 10.5);
      const southEast = this._node(side * 41, 11);
      const yardGate = this._node(side * 43.5, 0);
      const shedDoor = this._node(side * 36.4, 6.5);
      const shedFront = this._node(side * 34.3, 6.5);

      this._link(spawnLane, apron);
      this._link(apron, outerApproach);
      this._link(outerApproach, gateApproach);
      this._link(gateApproach, gate);
      this._link(gateApproach, yardMouth);
      this._link(yardMouth, northWest);
      this._link(yardMouth, southWest);
      this._link(northWest, northEast);
      this._link(northEast, yardGate);
      this._link(yardGate, southEast);
      this._link(southEast, southMid);
      this._link(southMid, southWest);
      this._link(shedDoor, shedFront);
      this._link(shedFront, southMid);
    }
    const apronNode = this.nearestNode(new THREE.Vector3(0, 0, 14.4));
    for (const spawn of this.spawnAttack) {
      const pad = this._node(spawn.x, spawn.z);
      this._link(pad, apronNode);
    }
  }

  _buildObjectiveNav() {
    const objectivePos = this.objective.pos;
    const device = this._node(objectivePos.x, objectivePos.z);
    const approachPoint = this.mapId === 'relay-depot' ? [-8, -5.5]
      : this.mapId === 'pinewatch-outpost' ? [10, -8]
      : this.mapId === 'night-market' ? [0, 2.5] : [-14, -8];
    let approach = this.nearestNode(new THREE.Vector3(approachPoint[0], 0, approachPoint[1]));
    if (this.mapId === 'relay-depot') {
      const northAisle = this._node(-8, -8);
      this._link(approach, northAisle);
      approach = northAisle;
    }
    this._link(device, approach);
    if (this.mapId === 'night-market') {
      // Route the back-of-house lane (store + offices) through the wide centre
      // door directly behind the objective.
      const backDoor = this.nearestNode(new THREE.Vector3(0, 0, -9));
      this._link(device, backDoor);
    }
    for (const spawn of this.spawnDef) {
      const pad = this._node(spawn.x, spawn.z);
      this._link(pad, device);
    }
  }

  _buildAltNav() {
    const n = (x, z) => this._node(x, z);
    const e = (a, b) => this._link(a, b);
    if (this.mapId === 'night-market') {
      // Street apron -> main door -> hall lanes. The stall rows leave a centre
      // lane plus west/east alleys; alley links cross the rows through the
      // gaps between stalls so no waypoint cuts a counter.
      const outsideW = n(-5, 14.4), outsideMW = n(-2.5, 14.4);
      const outside = n(0, 14.4), outsideME = n(2.5, 14.4), outsideE = n(5, 14.4);
      const entry = n(0, 10), hallS = n(0, 7), hallMid = n(0, 2.5);
      const backDoor = n(0, -9), store = n(0, -13);
      const officeW = n(-10.5, -13), officeE = n(10.5, -13);
      const flankW = n(-14.9, 3), flankE = n(14.9, 3);
      const alleyWS = n(-12.5, 8), alleyWM = n(-12.5, 3), alleyWN = n(-12.5, -5.5);
      const alleyES = n(12.5, 8), alleyEM = n(12.5, 3), alleyEN = n(12.5, -5.5);
      const gapW = n(-6.8, 4.1), gapE = n(6.8, 4.1);
      e(outsideW, outsideMW); e(outsideMW, outside); e(outside, outsideME); e(outsideME, outsideE);
      e(outside, entry);
      e(entry, hallS); e(hallS, hallMid);
      e(hallS, gapW); e(gapW, alleyWM);
      e(hallS, alleyWS); e(alleyWS, alleyWM); e(alleyWM, alleyWN);
      e(alleyWM, flankW);
      e(hallS, gapE); e(gapE, alleyEM);
      e(hallS, alleyES); e(alleyES, alleyEM); e(alleyEM, alleyEN);
      e(alleyEM, flankE);
      // Back-of-house lane hangs off the centre door (linked to the device in
      // _buildObjectiveNav); the office doors wrap the store around.
      e(backDoor, store); e(store, officeW); e(store, officeE);
      // Attackers stage on the street apron and push through the main door.
      this.spawnAttack = [
        new THREE.Vector3(5, 0, 15.1), new THREE.Vector3(7.5, 0, 15.1),
        new THREE.Vector3(10, 0, 15.1), new THREE.Vector3(12.5, 0, 15.1),
        new THREE.Vector3(15, 0, 15.1),
      ];
      // Defenders hold the hall north of the objective, facing the entrance.
      this.spawnDef = [
        new THREE.Vector3(-3.2, 0, -6.6), new THREE.Vector3(-1.7, 0, -7.0),
        new THREE.Vector3(0, 0, -7.3), new THREE.Vector3(1.7, 0, -7.0),
        new THREE.Vector3(3.2, 0, -6.6),
      ];
      return;
    }
    if (this.mapId === 'pinewatch-outpost') {
      const south = n(0, 10), southW = n(-12, 9), southE = n(12, 9);
      const outsideW = n(-5, 14.4), outsideMW = n(-2.5, 14.4);
      const outside = n(0, 14.4), outsideME = n(2.5, 14.4), outsideE = n(5, 14.4);
      const westGate = n(-14, 3), eastGate = n(14, 3);
      const west = n(-12, 0), westCross = n(-8, 3), westInner = n(-8, 1);
      const middleSouth = n(0, 5), eastCross = n(8, 3), eastInner = n(8, 1);
      const center = n(0, 0), centerNorth = n(0, -3);
      const hutWest = n(-3, -3), hutDoor = n(-3, -6), westHut = n(-8, -6), westNorth = n(-12, -6);
      const eastNear = n(3, -3), eastDoor = n(3, -6);
      const eastHutDoor = n(7, -6), eastNorth = n(10, -8), objectiveWest = n(8, -5);
      const objectiveDoor = n(10, -3), objectiveSide = n(14, -3), objective = n(7, -8.5);
      const screenDoor = n(13.5, 5.5), screenEast = n(14.5, 9);
      e(outsideW, outsideMW); e(outsideMW, outside); e(outside, outsideME); e(outsideME, outsideE);
      e(outside, south);
      e(south, middleSouth); e(south, southW); e(south, southE);
      e(southW, westGate); e(westGate, westCross); e(westCross, westInner);
      e(westInner, westNorth); e(west, westNorth);
      e(southE, eastGate); e(eastGate, eastCross); e(eastCross, eastInner);
      e(eastInner, center);
      e(middleSouth, center);
      e(center, centerNorth); e(centerNorth, hutWest); e(hutWest, hutDoor);
      e(centerNorth, eastNear); e(eastNear, eastDoor); e(eastDoor, eastHutDoor);
      e(hutDoor, westHut); e(westHut, westNorth); e(westNorth, hutDoor);
      e(eastHutDoor, objectiveWest); e(objectiveWest, objective);
      e(eastHutDoor, eastNorth); e(eastNorth, objective); e(objective, objectiveDoor);
      e(objectiveDoor, objectiveSide); e(objectiveSide, screenDoor); e(screenDoor, screenEast);
      this.spawnAttack = [
        new THREE.Vector3(-15, 0, 15.1), new THREE.Vector3(-12.5, 0, 15.1),
        new THREE.Vector3(-10, 0, 15.1), new THREE.Vector3(-7.5, 0, 15.1),
        new THREE.Vector3(-5, 0, 15.1),
      ];
      this.spawnDef = [
        new THREE.Vector3(8.6, 0, -9.2), new THREE.Vector3(9.9, 0, -8.7),
        new THREE.Vector3(11.2, 0, -8.4), new THREE.Vector3(12.5, 0, -8.7),
        new THREE.Vector3(13.8, 0, -9.2),
      ];
      return;
    }

    const south = n(0, 10), southDoor = n(0, 6), southHall = n(-3, 4);
    const outsideW = n(-5, 14.4), outsideMW = n(-2.5, 14.4);
    const outside = n(0, 14.4), outsideME = n(2.5, 14.4), outsideE = n(5, 14.4);
    const westGate = n(-14, 4), eastGate = n(14, 4);
    const westHall = n(-11, 4), westDoor = n(-10, 2), centerDoor = n(-3, 1);
    const center = n(0, 1), objectiveEntry = n(0, -3), objective = n(0, -6);
    const objWest = n(-5, -6), objEast = n(5, -6);
    const westNorth = n(-8, -8), eastNorth = n(8, -8), northWest = n(-14, -8), northEast = n(14, -8);
    const eastDoor = n(4, 1), eastHall = n(10, 1), eastUpper = n(11, 4);
    const backCenter = n(-2, 6), backWest = n(-11, 6), backDoor = n(-2, 9);
    const backEast = n(8, 9), barDoor = n(8, 7);
    const westFlank = n(-8, 1.2), eastFlank = n(8, 1.2), westObjDoor = n(-9, -1);
    const eastObjDoor = n(9, -1);
    e(outsideW, outsideMW); e(outsideMW, outside); e(outside, outsideME); e(outsideME, outsideE);
    e(outside, south);
    e(south, southDoor); e(southDoor, southHall); e(southHall, centerDoor);
    e(southHall, backCenter); e(backCenter, backWest); e(backCenter, backDoor);
    e(backWest, westHall);
    e(westHall, westGate); e(westHall, westDoor); e(westDoor, westFlank);
    e(westFlank, center); e(center, centerDoor); e(center, eastDoor);
    e(eastDoor, eastFlank); e(eastFlank, eastHall); e(eastHall, eastUpper);
    e(eastUpper, eastGate); e(eastUpper, barDoor); e(barDoor, backEast);
    e(backEast, backDoor);
    e(center, objectiveEntry); e(objectiveEntry, objective);
    e(objective, objWest); e(objective, objEast);
    e(objWest, westNorth); e(westNorth, northWest); e(northWest, westObjDoor);
    e(westObjDoor, westFlank);
    e(objEast, eastNorth); e(eastNorth, northEast); e(northEast, eastObjDoor);
    e(eastObjDoor, eastFlank);
    this.spawnAttack = [
      new THREE.Vector3(5, 0, 15.1), new THREE.Vector3(7.5, 0, 15.1),
      new THREE.Vector3(10, 0, 15.1), new THREE.Vector3(12.5, 0, 15.1),
      new THREE.Vector3(15, 0, 15.1),
    ];
    this.spawnDef = [
      new THREE.Vector3(-13.8, 0, -9.2), new THREE.Vector3(-12.5, 0, -8.7),
      new THREE.Vector3(-11.2, 0, -8.4), new THREE.Vector3(-9.9, 0, -8.7),
      new THREE.Vector3(-8.6, 0, -9.2),
    ];
  }

  nearestNode(p) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i < this.nav.length; i++) {
      const d = this.nav[i].pos.distanceToSquared(p);
      if (d < bd) { bd = d; bi = i; }
    }
    return bi;
  }

  // BFS path between two world positions -> array of Vector3 waypoints (excluding start).
  path(from, to) {
    const s = this.nearestNode(from), e = this.nearestNode(to);
    if (s === e) return [to.clone()];
    const prev = new Array(this.nav.length).fill(-1);
    const seen = new Array(this.nav.length).fill(false);
    const q = [s]; seen[s] = true;
    while (q.length) {
      const cur = q.shift();
      if (cur === e) break;
      for (const nx of this.nav[cur].edges) {
        if (!seen[nx]) { seen[nx] = true; prev[nx] = cur; q.push(nx); }
      }
    }
    if (!seen[e]) return [to.clone()];
    const chain = [];
    for (let c = e; c !== -1; c = prev[c]) chain.unshift(c);
    chain.shift(); // drop start node
    const pts = chain.map((i) => this.nav[i].pos.clone());
    pts.push(to.clone());
    return pts;
  }

  // ---------- collision ----------
  _overlapXZ(px, pz, r, box) {
    const cx = Math.max(box.min.x, Math.min(px, box.max.x));
    const cz = Math.max(box.min.z, Math.min(pz, box.max.z));
    const dx = px - cx, dz = pz - cz;
    return dx * dx + dz * dz < r * r;
  }

  _hits(feet, r, height, box) {
    return box.min.y < feet.y + height - 0.03 && box.max.y > feet.y + 0.06 &&
      this._overlapXZ(feet.x, feet.z, r, box);
  }

  // Move a circle (feet position) with wall sliding + step-up. Mutates `feet`.
  // Returns true when BOTH axes were blocked (pressed straight into a wall).
  moveCircle(feet, r, height, dx, dz) {
    let blockedX = false, blockedZ = false;
    // Push out against the nearest face of whatever we hit, so contact feels
    // like a solid invisible wall instead of snapping the player backwards.
    const resolveFaces = (axis, d, nx, nz) => {
      let best = null;
      for (const rec of this.colliders) {
        const b = rec.box;
        if (b.min.y >= feet.y + height - 0.03 || b.max.y <= feet.y + 0.06) continue;
        if (!this._overlapXZ(nx, nz, r, b)) continue;
        if (b.max.y - feet.y <= STEP_UP) continue; // steppable, not a wall
        const t = axis === 'x'
          ? (d > 0 ? b.min.x - r - 0.001 : b.max.x + r + 0.001)
          : (d > 0 ? b.min.z - r - 0.001 : b.max.z + r + 0.001);
        // face nearest to where we stand right now = first surface we ran into
        if (best === null || (d > 0 ? t < best : t > best)) best = t;
      }
      if (best === null) best = axis === 'x'
        ? (d > 0 ? nx - r - 0.001 : nx + r + 0.001)
        : (d > 0 ? nz - r - 0.001 : nz + r + 0.001);
      if (axis === 'x') { feet.x = best; blockedX = true; }
      else { feet.z = best; blockedZ = true; }
    };
    const tryAxis = (axis, d) => {
      if (Math.abs(d) < 1e-9) return;
      const nx = axis === 'x' ? feet.x + d : feet.x;
      const nz = axis === 'z' ? feet.z + d : feet.z;
      let blocked = false, stepY = -Infinity;
      for (const rec of this.colliders) {
        const b = rec.box;
        if (b.min.y >= feet.y + height - 0.03 || b.max.y <= feet.y + 0.06) continue;
        if (!this._overlapXZ(nx, nz, r, b)) continue;
        const top = b.max.y;
        if (top - feet.y <= STEP_UP && top > stepY) stepY = top; // candidate step
        else blocked = true;
      }
      if (blocked && stepY === -Infinity) {
        resolveFaces(axis, d, nx, nz);
        return;
      }
      if (stepY > feet.y) {
        // verify headroom at raised position
        const fy = feet.y; feet.y = stepY;
        let clear = true;
        for (const rec of this.colliders) {
          const b = rec.box;
          if (b.max.y <= stepY + 0.02) continue;
          if (this._hits(feet, r, height, b)) { clear = false; break; }
        }
        feet.y = fy;
        if (clear) {
          if (axis === 'x') feet.x = nx; else feet.z = nz;
          return;
        }
        // can't climb it (blocked above): treat as a wall, don't sink into it
        resolveFaces(axis, d, nx, nz);
        return;
      }
      if (axis === 'x') feet.x = nx; else feet.z = nz;
    };
    tryAxis('x', dx);
    tryAxis('z', dz);
    return blockedX && blockedZ;
  }

  // Highest walkable surface under the feet (floor defaults to 0).
  groundAt(feet, r) {
    let best = 0;
    for (const rec of this.colliders) {
      const b = rec.box;
      if (b.max.y > feet.y + STEP_UP) continue;
      if (b.max.y <= best) continue;
      if (this._overlapXZ(feet.x, feet.z, r * 0.8, b)) best = b.max.y;
    }
    return best;
  }

  // ---------- destruction ----------
  damage(rec, dmg, point) {
    rec.hp -= dmg;
    const col = rec.type === 'plank' ? 0x8a6238 : 0xc9bda6;
    this.spawnParticles(point || rec.mesh.position, 5, col, 2.2);
    if (rec.hp <= 0) { this.removeRec(rec); return true; }
    return false;
  }

  removeRec(rec) {
    this.root.remove(rec.mesh);
    let i = this.solids.indexOf(rec.mesh); if (i >= 0) this.solids.splice(i, 1);
    i = this.colliders.findIndex((c) => c.mesh === rec.mesh); if (i >= 0) this.colliders.splice(i, 1);
    i = this.destructibles.indexOf(rec); if (i >= 0) this.destructibles.splice(i, 1);
    this.recByMesh.delete(rec.mesh);
    rec.dead = true;
  }

  // Blast: destroy every destructible whose center is within radius.
  explode(pos, radius) {
    let n = 0;
    const list = [...this.destructibles];
    for (const rec of list) {
      if (rec.dead) continue;
      const c = rec.mesh.position;
      const dx = c.x - pos.x, dy = c.y - pos.y, dz = c.z - pos.z;
      const reach = radius + (rec.type === 'soft' ? 0.45 : 0.2);
      if (dx * dx + dy * dy + dz * dz < reach * reach) {
        this.removeRec(rec);
        this.spawnParticles(c, 8, rec.type === 'plank' ? 0x8a6238 : 0xcfc3ab, 5);
        n++;
      }
    }
    if (n > 0) this.spawnParticles(pos, 26, 0x555555, 4, 0.4); // dust/smoke
    return n;
  }

  // Melee sweep: smash planks / hurt soft panels in an arc in front of `pos`.
  meleeHit(pos, dir) {
    let hit = false;
    for (const rec of [...this.destructibles]) {
      if (rec.dead) continue;
      const c = rec.mesh.position;
      const dx = c.x - pos.x, dy = c.y - (pos.y + 1.2), dz = c.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1.9 * 1.9 || Math.abs(dy) > 1.6) continue;
      const d = Math.sqrt(d2) || 1;
      if ((dx / d) * dir.x + (dz / d) * dir.z < 0.35) continue;
      hit = true;
      if (rec.type === 'plank') { this.removeRec(rec); this.spawnParticles(c, 10, 0x8a6238, 3.5); }
      else this.damage(rec, 200, c);
    }
    return hit;
  }

  // ---------- particles / decals ----------
  _buildParticles() {
    const geo = new THREE.BoxGeometry(0.035, 0.035, 0.035);
    this._pMats = {};
    this.particles = [];
    for (let i = 0; i < 240; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      m.visible = false;
      this.root.add(m);
      this.particles.push({ mesh: m, vel: new THREE.Vector3(), life: 0, max: 1 });
    }
    this._pIdx = 0;
  }

  spawnParticles(pos, n, color, speed = 3, life = 0.7) {
    for (let i = 0; i < n; i++) {
      const p = this.particles[this._pIdx];
      this._pIdx = (this._pIdx + 1) % this.particles.length;
      p.mesh.material.color.setHex(color);
      p.mesh.position.copy(pos);
      p.mesh.position.x += (Math.random() - 0.5) * 0.1;
      p.mesh.position.y += (Math.random() - 0.5) * 0.1;
      p.mesh.position.z += (Math.random() - 0.5) * 0.1;
      p.vel.set((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed);
      p.life = p.max = life * (0.6 + Math.random() * 0.7);
      p.mesh.visible = true;
      p.mesh.scale.setScalar(0.7 + Math.random() * 1.4);
    }
  }

  _buildDecals() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const gr = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(10,10,10,0.95)');
    gr.addColorStop(0.6, 'rgba(20,20,20,0.6)');
    gr.addColorStop(1, 'rgba(20,20,20,0)');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    const geo = new THREE.PlaneGeometry(0.09, 0.09);
    this.decals = [];
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
      m.visible = false;
      this.root.add(m);
      this.decals.push(m);
    }
    this._dIdx = 0;
  }

  placeDecal(point, normal) {
    const m = this.decals[this._dIdx];
    this._dIdx = (this._dIdx + 1) % this.decals.length;
    m.position.copy(point).addScaledVector(normal, 0.012);
    m.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
    m.rotation.z = Math.random() * 6.28;
    m.visible = true;
  }

  // ---------- per-frame ----------
  update(dt) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) { p.mesh.visible = false; continue; }
      p.vel.y -= 9.8 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < 0.02) { p.mesh.position.y = 0.02; p.vel.y *= -0.3; p.vel.x *= 0.7; p.vel.z *= 0.7; }
      const k = p.life / p.max;
      p.mesh.scale.setScalar(Math.max(0.05, k) * 1.2);
    }
    if (this.objLight) this.objLight.intensity = 4.5 + Math.sin(performance.now() * 0.004) * 1.6;
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    this.solids = []; this.colliders = []; this.destructibles = [];
    this.recByMesh.clear(); this.lights = [];
  }
}