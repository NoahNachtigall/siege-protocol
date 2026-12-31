// touch.js — mobile control layer for SIEGE PROTOCOL.
//
// On coarse-pointer devices (phones/tablets) there is no keyboard and no
// pointer lock, so this module builds an on-screen control surface:
//   - left zone:  dynamic virtual stick  -> G.touchMove (analog, read by
//                  updatePlayer/updateDrone in main.js)
//   - right zone: drag anywhere to look  -> writes P.yaw / P.pitch directly
//   - buttons:    fire / ADS / jump / crouch / reload / gadget / melee /
//                 defuse / weapon slots / pause
// One-shot actions synthesise real KeyboardEvents on window so they reuse
// the exact same key handling as a physical keyboard (vault, hop, toggles,
// weapon swaps, spectate advance...). Hold actions (fire, ADS, jump) keep
// their state until touchend, mirroring mouse/keyboard behaviour.
//
// The layer only exists while the game is in 'playing' or 'prep' (see
// syncTouchLayer); menus and overlays sit above it in z-order.
//
// NOTE: top-level names here are prefixed (tG/tP/tLayer/...) because the
// standalone bundle flattens every module into one scope — plain `G`/`P`
// would collide with main.js declarations.

export const IS_TOUCH =
  (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
  navigator.maxTouchPoints > 0 ||
  'ontouchstart' in window;

let tG = null;
let tP = null;
let tHooks = null;
let tLayer = null;
let tStick = null;
let tNub = null;
let tVisible = null;

// active touches (tracked by identifier so multi-touch works)
let tMoveId = null;
let tLookId = null;
let tMoveOrigin = { x: 0, y: 0 };
let tLookLast = { x: 0, y: 0 };

const STICK_RADIUS = 58; // px — nub clamp radius

function pressKey(code) {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true }));
}
function releaseKey(code) {
  window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true }));
}
function tapKey(code) {
  pressKey(code);
  releaseKey(code);
}

function firePress() {
  if (!tG || !tG.weapons) return;
  if (tG.state !== 'playing') return;
  if (!tG.playerAlive) { tapKey('Space'); return; } // spectate advance
  if (!tG.defuseActive) { tG.weapons.fireHeld = true; tG.weapons.pressFire(); }
}
function fireRelease() {
  if (tG && tG.weapons) tG.weapons.fireHeld = false;
}

function bindButton(el, onPress, onRelease) {
  el.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.add('held');
    if (onPress) onPress();
  }, { passive: false });
  const up = (e) => {
    e.preventDefault();
    el.classList.remove('held');
    if (onRelease) onRelease();
  };
  el.addEventListener('touchend', up, { passive: false });
  el.addEventListener('touchcancel', up, { passive: false });
}

function buildDom() {
  tLayer = document.createElement('div');
  tLayer.id = 'touchUI';
  tLayer.className = 'hidden';
  tLayer.innerHTML = `
    <div id="tMove"></div>
    <div id="tLook"></div>
    <div id="tStick"><div id="tNub"></div></div>
    <div id="tBtns">
      <div class="t-row" id="tWeapons">
        <button type="button" data-key="Digit1">1</button>
        <button type="button" data-key="Digit2">2</button>
        <button type="button" data-key="Digit3">3</button>
        <button type="button" data-key="Digit4">4</button>
      </div>
      <div class="t-row">
        <button type="button" id="tGadget">G</button>
        <button type="button" id="tMelee">V</button>
        <button type="button" id="tDefuse">F</button>
      </div>
      <div class="t-row">
        <button type="button" id="tCrouch">CROUCH</button>
        <button type="button" id="tReload">RLD</button>
        <button type="button" id="tJump">JUMP</button>
      </div>
      <div class="t-row">
        <button type="button" id="tAds">ADS</button>
        <button type="button" id="tFire">FIRE</button>
      </div>
    </div>
    <button type="button" id="tPause">☰</button>
  `;
  document.body.appendChild(tLayer);
  // the drone hint mentions keys/mouse — swap it for the touch equivalents
  const droneControls = document.getElementById('droneControls');
  if (droneControls) droneControls.textContent = 'STICK MOVES · DRAG TO STEER · JUMP HOPS';
  tStick = tLayer.querySelector('#tStick');
  tNub = tLayer.querySelector('#tNub');

  const moveZone = tLayer.querySelector('#tMove');
  const lookZone = tLayer.querySelector('#tLook');

  // ---- virtual stick (left zone) ----
  moveZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (tMoveId !== null) return;
    const t = e.changedTouches[0];
    tMoveId = t.identifier;
    tMoveOrigin.x = t.clientX;
    tMoveOrigin.y = t.clientY;
    tStick.style.display = 'block';
    tStick.style.left = t.clientX + 'px';
    tStick.style.top = t.clientY + 'px';
    tNub.style.transform = 'translate(0px, 0px)';
  }, { passive: false });

  moveZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== tMoveId) continue;
      let dx = t.clientX - tMoveOrigin.x;
      let dy = t.clientY - tMoveOrigin.y;
      const mag = Math.hypot(dx, dy);
      if (mag > STICK_RADIUS) {
        dx = (dx / mag) * STICK_RADIUS;
        dy = (dy / mag) * STICK_RADIUS;
      }
      tNub.style.transform = `translate(${dx}px, ${dy}px)`;
      tG.touchMove.x = dx / STICK_RADIUS;
      tG.touchMove.y = -dy / STICK_RADIUS;
      tG.touchMove.sprint = mag >= STICK_RADIUS * 0.96;
    }
  }, { passive: false });

  const endMove = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier !== tMoveId) continue;
      tMoveId = null;
      tStick.style.display = 'none';
      tG.touchMove.x = 0;
      tG.touchMove.y = 0;
      tG.touchMove.sprint = false;
    }
  };
  moveZone.addEventListener('touchend', endMove, { passive: false });
  moveZone.addEventListener('touchcancel', endMove, { passive: false });

  // ---- drag-to-look (right zone) ----
  lookZone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (tLookId !== null) return;
    const t = e.changedTouches[0];
    tLookId = t.identifier;
    tLookLast.x = t.clientX;
    tLookLast.y = t.clientY;
  }, { passive: false });

  lookZone.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier !== tLookId) continue;
      const dx = t.clientX - tLookLast.x;
      const dy = t.clientY - tLookLast.y;
      tLookLast.x = t.clientX;
      tLookLast.y = t.clientY;
      // same sensitivity curve as the mouse-look handler in main.js
      const s = tP.sens * (tHooks.sens() / 100) * (1 - (tG.weapons ? tG.weapons.adsT : 0) * 0.45);
      tP.yaw -= dx * s;
      tP.pitch -= dy * s;
      tP.pitch = Math.max(-1.45, Math.min(1.45, tP.pitch));
    }
  }, { passive: false });

  const endLook = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === tLookId) tLookId = null;
    }
  };
  lookZone.addEventListener('touchend', endLook, { passive: false });
  lookZone.addEventListener('touchcancel', endLook, { passive: false });

  // ---- buttons ----
  bindButton(tLayer.querySelector('#tFire'), firePress, fireRelease);
  bindButton(tLayer.querySelector('#tAds'),
    () => { if (tG.state === 'playing' && !tG.defuseActive) tG.setAdsHeld(true); },
    () => tG.setAdsHeld(false));
  bindButton(tLayer.querySelector('#tJump'), () => pressKey('Space'), () => releaseKey('Space'));
  bindButton(tLayer.querySelector('#tCrouch'), () => tapKey('KeyC'));
  bindButton(tLayer.querySelector('#tReload'), () => tapKey('KeyR'));
  bindButton(tLayer.querySelector('#tGadget'), () => tapKey('KeyG'));
  bindButton(tLayer.querySelector('#tMelee'), () => tapKey('KeyV'));
  bindButton(tLayer.querySelector('#tDefuse'), () => tapKey('KeyF'));
  bindButton(tLayer.querySelector('#tPause'), () => { if (tHooks.pause) tHooks.pause(); });
  for (const btn of tLayer.querySelectorAll('#tWeapons button')) {
    bindButton(btn, () => tapKey(btn.dataset.key));
  }
}

export function initTouch(game, player, opts) {
  tG = game;
  tP = player;
  tHooks = opts || {};
  tG.touchMove = { x: 0, y: 0, sprint: false };
  if (!IS_TOUCH) return;
  buildDom();
}

// Show the control surface only during live phases; menus/overlays (z-index 50)
// sit above it, so it is also hidden behind them automatically.
export function syncTouchLayer(state) {
  if (!tLayer) return;
  const show = IS_TOUCH && (state === 'playing' || state === 'prep');
  if (show !== tVisible) {
    tVisible = show;
    tLayer.classList.toggle('hidden', !show);
    if (!show) {
      // never leave a stick/ADS/fire stuck on while leaving a phase
      tMoveId = null;
      tLookId = null;
      if (tStick) tStick.style.display = 'none';
      if (tG && tG.touchMove) { tG.touchMove.x = 0; tG.touchMove.y = 0; tG.touchMove.sprint = false; }
      if (tG && tG.setAdsHeld) tG.setAdsHeld(false);
      if (tG && tG.weapons) tG.weapons.fireHeld = false;
    }
  }
}