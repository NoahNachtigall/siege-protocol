// ui.js — DOM screens, HUD updates, crosshair, killfeed, overlays.
import { WEAPONS } from './weapons.js';
import { Skins, PACKS, RARITY_META } from './skins.js';
import { startPreview, stopPreview, renderThumb } from './preview.js';
import { Reports, REPORT_TOKEN } from './reports.js';
const $ = (id) => document.getElementById(id);
const WEAPON_LABELS = { r4c: 'R4-C CARBINE', mp5: 'MP5', m590a1: 'M590A1', p226: 'P226 TACTICAL' };

// DOM sight-picture overlays for magnified optics (see ATTACHMENTS in weapons.js).
const SVG_MAG = '<svg class="ret" viewBox="-100 -100 200 200">' +
  '<g fill="none" stroke="#071018" stroke-width="11" stroke-linecap="round">' +
  '<line x1="-100" y1="0" x2="-34" y2="0"/><line x1="34" y1="0" x2="100" y2="0"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-34"/><line x1="0" y1="34" x2="0" y2="100"/></g>' +
  '<g fill="none" stroke="#ffc857" stroke-width="4.5" stroke-linecap="round">' +
  '<line x1="-100" y1="0" x2="-34" y2="0"/><line x1="34" y1="0" x2="100" y2="0"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-34"/><line x1="0" y1="34" x2="0" y2="100"/></g>' +
  '<g fill="#071018" stroke="#071018" stroke-width="4">' +
  '<circle cx="-52" cy="0" r="2.6"/><circle cx="-70" cy="0" r="2.6"/>' +
  '<circle cx="52" cy="0" r="2.6"/><circle cx="70" cy="0" r="2.6"/>' +
  '<circle cx="0" cy="-52" r="2.6"/><circle cx="0" cy="-70" r="2.6"/>' +
  '<circle cx="0" cy="52" r="2.6"/><circle cx="0" cy="70" r="2.6"/>' +
  '<circle cx="0" cy="0" r="4.8"/></g>' +
  '<g fill="#ffc857">' +
  '<circle cx="-52" cy="0" r="2.6"/><circle cx="-70" cy="0" r="2.6"/>' +
  '<circle cx="52" cy="0" r="2.6"/><circle cx="70" cy="0" r="2.6"/>' +
  '<circle cx="0" cy="-52" r="2.6"/><circle cx="0" cy="-70" r="2.6"/>' +
  '<circle cx="0" cy="52" r="2.6"/><circle cx="0" cy="70" r="2.6"/></g>' +
  '<circle cx="0" cy="0" r="2.2" fill="#fff3ce"/></svg>';
const SVG_TELE = '<svg class="ret" viewBox="-100 -100 200 200">' +
  '<g fill="none" stroke="#071018" stroke-linecap="round">' +
  '<line x1="-100" y1="0" x2="-13" y2="0" stroke-width="5"/><line x1="13" y1="0" x2="100" y2="0" stroke-width="5"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-13" stroke-width="5"/><line x1="0" y1="13" x2="0" y2="100" stroke-width="5"/>' +
  '<line x1="-100" y1="0" x2="-62" y2="0" stroke-width="10"/><line x1="62" y1="0" x2="100" y2="0" stroke-width="10"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-62" stroke-width="10"/><line x1="0" y1="62" x2="0" y2="100" stroke-width="10"/>' +
  '</g>' +
  '<g fill="none" stroke="#61f2e3" stroke-linecap="round">' +
  '<line x1="-100" y1="0" x2="-13" y2="0" stroke-width="2"/><line x1="13" y1="0" x2="100" y2="0" stroke-width="2"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-13" stroke-width="2"/><line x1="0" y1="13" x2="0" y2="100" stroke-width="2"/>' +
  '<line x1="-100" y1="0" x2="-62" y2="0" stroke-width="4"/><line x1="62" y1="0" x2="100" y2="0" stroke-width="4"/>' +
  '<line x1="0" y1="-100" x2="0" y2="-62" stroke-width="4"/><line x1="0" y1="62" x2="0" y2="100" stroke-width="4"/>' +
  '<line x1="-9" y1="0" x2="9" y2="0" stroke-width="1.3"/><line x1="0" y1="-9" x2="0" y2="9" stroke-width="1.3"/>' +
  '</g><path d="M0-3.5 3.5 0 0 3.5-3.5 0Z" fill="#eafffd" stroke="#071018" stroke-width="1.5"/></svg>';
const SCOPE_HTML = {
  mag: '<div class="mask"></div><div class="lensglow"></div>' + SVG_MAG,
  tele: '<div class="mask"></div><div class="lensglow"></div>' + SVG_TELE,
};

export const UI = {
  callbacks: {},
  settings: { quality: 'high', volume: 70, sens: 100 },
  settingsFrom: 'menu', // where "Back" in settings returns to
  loadout: { primary: 'r4c', gadget: 'breach', team: 'atk', mapId: 'relay-depot', operatorId: 'atk-wayfinder', skinId: 'field', attach: {} },
  attachData: null, // filled by main.js via setAttachmentData(ATTACHMENTS)
  maps: [],
  operators: [],
  skins: [],
  prepEditing: false,
  lobbyTab: 'loadout',
  _creditShown: null,
  _flash: 0,
  _vignette: 0,
  _hitT: 0,

  init(callbacks) {
    this.callbacks = callbacks;
    const load = () => {
      try { return JSON.parse(localStorage.getItem('siege_settings')) || null; } catch { return null; }
    };
    const saved = load();
    if (saved) this.settings = Object.assign(this.settings, saved);
    // first run on a touch device: skip the desktop-heavy defaults
    else if ((matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0) {
      this.settings.quality = 'medium';
    }
    this.applySettingsToDOM();

    $('btnMultiLobby').onclick = () => {
      this.uiClick();
      this.callbacks.onLobbyEnter && this.callbacks.onLobbyEnter();
      this.show('multiplayer');
    };
    $('btnBackMultiplayer').onclick = () => {
      this.uiClick();
      this.callbacks.onBackLobby && this.callbacks.onBackLobby();
      this.show('loadout');
    };
    $('btnHostRoom').onclick = () => {
      this.uiClick();
      this.callbacks.onHostRoom && this.callbacks.onHostRoom($('playerName').value.trim() || 'Operator');
    };
    $('btnJoinRoom').onclick = () => {
      this.uiClick();
      this.callbacks.onJoinRoom && this.callbacks.onJoinRoom(
        $('playerName').value.trim() || 'Operator',
        $('roomCodeInput').value.trim().toUpperCase()
      );
    };
    $('btnStartRoom').onclick = () => {
      this.uiClick();
      this.callbacks.onStartRoom && this.callbacks.onStartRoom();
    };
    $('btnLeaveRoom').onclick = () => {
      this.uiClick();
      this.multiplayerLeft();
      this.callbacks.onLeaveRoom && this.callbacks.onLeaveRoom();
    };
    $('btnCopyRoom').onclick = async () => {
      this.uiClick();
      try {
        await navigator.clipboard.writeText($('roomCode').textContent);
        this.multiplayerStatus('Room code copied. Share your LAN address and this code with friends.');
      } catch {
        this.multiplayerStatus('Share the displayed room code and your LAN address with friends.');
      }
    };
    $('btnDeploy').onclick = () => { this.uiClick(); this.deploy(); };
    $('btnBackLoadout').onclick = () => {
      this.uiClick();
      if (this.prepEditing) {
        this.callbacks.onApplyPrepLoadout && this.callbacks.onApplyPrepLoadout(this.copyLoadout());
        this.setPrepEditing(false);
        this.show('phase');
      } else this.enterLobby();
    };
    $('btnPrepLoadout').onclick = () => {
      this.uiClick();
      this.setPrepEditing(true);
      this.updateLoadoutMode();
      this.callbacks.onOpenPrepLoadout && this.callbacks.onOpenPrepLoadout();
      this.show('loadout');
    };
    $('loadingBack').onclick = () => { this.uiClick(); this.enterLobby(); };
    for (const id of ['teamSelect', 'lobbyTeamSelect']) {
      $(id).onchange = (event) => {
        this.loadout.team = event.target.value;
        for (const selector of ['teamSelect', 'lobbyTeamSelect']) $(selector).value = this.loadout.team;
        this.populateOperators();
        this.syncGadgets();
        this.notifyProfileChange();
        if (id === 'lobbyTeamSelect') this.callbacks.onSetSide && this.callbacks.onSetSide(this.loadout.team);
      };
    }
    $('botsToggle').onchange = (event) => {
      this._roomBots = !!event.target.checked;
      this.refreshStartButton();
    };
    for (const id of ['mapSelect', 'lobbyMapSelect']) {
      $(id).onchange = (event) => {
        this.loadout.mapId = event.target.value;
        for (const selector of ['mapSelect', 'lobbyMapSelect']) $(selector).value = this.loadout.mapId;
      };
    }
    for (const id of ['operatorSelect', 'lobbyOperatorSelect']) {
      $(id).onchange = (event) => {
        this.loadout.operatorId = event.target.value;
        for (const selector of ['operatorSelect', 'lobbyOperatorSelect']) $(selector).value = this.loadout.operatorId;
        this.updateOperatorCards();
        this.notifyProfileChange();
      };
    }
    for (const id of ['skinSelect', 'lobbySkinSelect']) {
      $(id).onchange = (event) => {
        this.loadout.skinId = event.target.value;
        for (const selector of ['skinSelect', 'lobbySkinSelect']) $(selector).value = this.loadout.skinId;
        this.updateOperatorCards();
        this.notifyProfileChange();
      };
    }
    $('btnSettingsPause').onclick = () => { this.uiClick(); this.settingsFrom = 'pause'; this.show('settings'); };
    $('btnSettingsBack').onclick = () => {
      this.uiClick();
      this.show(this.settingsFrom === 'pause' ? 'pause' : 'loadout');
    };
    $('btnResume').onclick = () => { this.uiClick(); this.callbacks.onResume && this.callbacks.onResume(); };
    $('btnAbort').onclick = () => { this.uiClick(); this.callbacks.onAbort && this.callbacks.onAbort(); };
    $('btnAgain').onclick = () => { this.uiClick(); this.callbacks.onAgain && this.callbacks.onAgain(); };
    $('btnMenu').onclick = () => { this.uiClick(); this.callbacks.onMenu && this.callbacks.onMenu(); };

    document.querySelectorAll('#primaryOpts .opt-btn').forEach((el) => {
      el.onclick = () => {
        this.uiClick();
        document.querySelectorAll('#primaryOpts .opt-btn').forEach((e) => e.classList.remove('sel'));
        el.classList.add('sel');
        this.loadout.primary = el.dataset.primary;
        this.renderAttach();
      };
    });
    document.querySelectorAll('#gadgetOpts .opt-btn').forEach((el) => {
      el.onclick = () => {
        this.uiClick();
        document.querySelectorAll('#gadgetOpts .opt-btn').forEach((e) => e.classList.remove('sel'));
        el.classList.add('sel');
        this.loadout.gadget = el.dataset.gadget;
      };
    });
    this.syncGadgets();

    // ---- R6-style lobby: nav tabs, strip cards, team cards, shop, codes ----
    document.querySelectorAll('#lobTabs .lob-tab').forEach((el) => {
      el.onclick = () => { this.uiClick(); this.setTab(el.dataset.tab); };
    });
    $('btnHeroLoadout').onclick = () => { this.uiClick(); this.setTab('loadout'); };
    $('btnSettingsLobby').onclick = () => { this.uiClick(); this.settingsFrom = 'lob'; this.show('settings'); };
    $('btnBugs').onclick = () => { this.uiClick(); this.renderBugs(); this.syncBugRewards(); this.show('bugs'); };
    $('btnBackBugs').onclick = () => { this.uiClick(); this.enterLobby(); };
    $('btnSendReport').onclick = async () => {
      this.uiClick();
      const msg = $('bugMsg');
      const desc = $('bugDesc').value.trim();
      if (!desc) { msg.textContent = 'Describe the bug first.'; msg.style.color = '#ff6655'; return; }
      msg.textContent = 'Sending…'; msg.style.color = '#8ea2b6';
      try {
        await Reports.submit(desc, $('bugSteps').value);
        $('bugDesc').value = ''; $('bugSteps').value = '';
        msg.textContent = REPORT_TOKEN
          ? 'Report filed — thanks, operator.'
          : 'GitHub opened in a new tab — submit it there. Your report is tracked either way.';
        msg.style.color = '#67d98b';
        this.renderBugs();
      } catch (e) {
        msg.textContent = (e && e.message) || 'Could not send the report.';
        msg.style.color = '#ff6655';
        this.renderBugs();
      }
    };
    $('prvBack').onclick = () => { this.uiClick(); this.closeReveal(); };
    $('prvOpenNext').onclick = () => { if (this._packId) this.openPackFlow(this._packId); };
    $('stripMode').onclick = () => { this.uiClick(); this.setTab('play'); };
    $('stripColl').onclick = () => { this.uiClick(); this.setTab('loadout'); };
    $('stripOp').onclick = () => { this.uiClick(); this.setTab('loadout'); };
    $('stripBI').onclick = () => { this.uiClick(); this.setTab('shop'); };
    document.querySelectorAll('#teamBtns .opt-btn').forEach((el) => {
      el.onclick = () => {
        this.uiClick();
        this.loadout.team = el.dataset.team;
        for (const selector of ['teamSelect', 'lobbyTeamSelect']) $(selector).value = this.loadout.team;
        this.syncGadgets();
        this.populateOperators();
        this.renderPlay();
        this.updateStrip();
        this.notifyProfileChange();
      };
    });
    $('btnDeployBig').onclick = () => { this.uiClick(); this.deploy(); };
    $('redeemBtn').onclick = () => {
      this.uiClick();
      const ok = Skins.redeem($('redeemInput').value);
      $('redeemInput').value = '';
      const msg = $('redeemMsg');
      msg.textContent = ok ? 'CODE ACCEPTED — +1,000,000 CR CREDITED' : 'INVALID CODE';
      msg.style.color = ok ? '#67d98b' : '#ff6655';
      if (ok) this.refreshLobby();
    };
    $('setQuality').onchange = (e) => { this.settings.quality = e.target.value; this.saveSettings(); this.callbacks.onSettings && this.callbacks.onSettings(this.settings); };
    $('setVolume').oninput = (e) => { this.settings.volume = +e.target.value; $('volLabel').textContent = e.target.value + '%'; this.saveSettings(); this.callbacks.onSettings && this.callbacks.onSettings(this.settings); };
    $('setSens').oninput = (e) => { this.settings.sens = +e.target.value; this.saveSettings(); };
  },

  uiClick() { this.callbacks.onUiClick && this.callbacks.onUiClick(); },

  // attacker/defender gadget pools: hide the other team's options and keep
  // the selection compatible with the current team
  syncGadgets() {
    const def = this.loadout.team === 'def';
    const ok = (g) => (def ? g === 'wire' || g === 'alarm' : g === 'breach' || g === 'flash');
    document.querySelectorAll('#gadgetOpts .opt-btn').forEach((el) => {
      el.style.display = ok(el.dataset.gadget) ? '' : 'none';
    });
    if (!ok(this.loadout.gadget)) this.loadout.gadget = def ? 'wire' : 'breach';
    document.querySelectorAll('#gadgetOpts .opt-btn').forEach((el) => {
      el.classList.toggle('sel', el.dataset.gadget === this.loadout.gadget);
    });
    // keep the HUD gadget label in sync even before the round starts
    const labels = {
      breach: 'BREACH CHARGE [G]', flash: 'FLASHBANG ×2 [G]',
      wire: 'BARBED WIRE [G]', alarm: 'PROXIMITY ALARM [G]',
    };
    this.setGadget(labels[this.loadout.gadget] || 'BREACH CHARGE [G]');
  },

  copyLoadout() {
    return Object.assign({}, this.loadout, {
      attach: Object.fromEntries(Object.entries(this.loadout.attach).map(([id, value]) => [id, { ...value }])),
    });
  },

  notifyProfileChange() {
    this.callbacks.onProfileChange && this.callbacks.onProfileChange(this.copyLoadout());
  },

  setContentCatalog(maps, operators, skins) {
    this.maps = Array.isArray(maps) ? maps : [];
    this.operators = Array.isArray(operators) ? operators : [];
    this.skins = Array.isArray(skins) ? skins : [];
    const fill = (id, entries, selected) => {
      const select = $(id);
      select.replaceChildren();
      for (const entry of entries) {
        const option = document.createElement('option');
        option.value = entry.id;
        option.textContent = entry.name;
        select.appendChild(option);
      }
      if (entries.some((entry) => entry.id === selected)) select.value = selected;
    };
    fill('teamSelect', [{ id: 'atk', name: 'Attackers' }, { id: 'def', name: 'Defenders' }], this.loadout.team);
    fill('lobbyTeamSelect', [{ id: 'atk', name: 'Attackers' }, { id: 'def', name: 'Defenders' }], this.loadout.team);
    fill('mapSelect', this.maps, this.loadout.mapId);
    fill('lobbyMapSelect', this.maps, this.loadout.mapId);
    fill('skinSelect', this.skins, this.loadout.skinId);
    fill('lobbySkinSelect', this.skins, this.loadout.skinId);
    this.populateOperators();
    this.renderMaps();
  },

  populateOperators() {
    const side = this.loadout.team === 'def' ? 'defender' : 'attacker';
    const choices = this.operators.filter((entry) => entry.side === side);
    if (!choices.some((entry) => entry.id === this.loadout.operatorId)) {
      this.loadout.operatorId = choices.length ? choices[0].id : '';
    }
    for (const id of ['operatorSelect', 'lobbyOperatorSelect']) {
      const select = $(id);
      select.replaceChildren();
      for (const entry of choices) {
        const option = document.createElement('option');
        option.value = entry.id;
        option.textContent = `${entry.name} · ${entry.role}`;
        select.appendChild(option);
      }
      if (choices.length) select.value = this.loadout.operatorId;
    }
    for (const id of ['teamSelect', 'lobbyTeamSelect']) $(id).value = this.loadout.team;
    this.updateOperatorCards();
  },

  setSharedMatchConfig(config = {}) {
    if (config.team === 'atk' || config.team === 'def') this.loadout.team = config.team;
    if (this.maps.some((map) => map.id === config.mapId)) this.loadout.mapId = config.mapId;
    for (const id of ['teamSelect', 'lobbyTeamSelect']) $(id).value = this.loadout.team;
    for (const id of ['mapSelect', 'lobbyMapSelect']) $(id).value = this.loadout.mapId;
    this.populateOperators();
    this.syncGadgets();
    this.notifyProfileChange();
  },

  updateOperatorCards() {
    const operator = this.operators.find((entry) => entry.id === this.loadout.operatorId);
    const skin = this.skins.find((entry) => entry.id === this.loadout.skinId);
    for (const id of ['operatorCard', 'lobbyOperatorCard']) {
      const card = $(id);
      if (!operator) { card.textContent = 'Choose an operator to view their field profile.'; continue; }
      const label = document.createElement('b');
      label.textContent = `${operator.name} · ${operator.role}`;
      const detail = document.createElement('span');
      detail.textContent = `${operator.description}  ·  Uniform: ${skin ? skin.name : 'Field'}`;
      card.replaceChildren(label, detail);
      card.style.borderLeftColor = (skin && skin.colors && skin.colors.accent) || operator.colors.accent;
    }
  },

  updateLoadoutMode() {
    $('matchConfig').classList.toggle('hidden', this.prepEditing);
    $('btnDeploy').textContent = this.prepEditing ? 'Apply Loadout & Return' : 'Begin Preparation';
    $('btnBackLoadout').textContent = this.prepEditing ? 'Return to Prep' : 'MENU';
    // prep-phase editing shows only the loadout pane — no tabs/strip/hero chrome
    const lob = $('screen-loadout');
    if (lob) lob.classList.toggle('lob-prep', this.prepEditing);
    if (this.prepEditing) this.setTab('loadout');
  },

  // the lobby IS the menu now (boot screen removed)
  enterLobby() {
    this.prepEditing = false;
    this.updateLoadoutMode();
    this.setTab('play');
    this.refreshLobby();
    this.syncBugRewards();
    this.show('loadout');
  },

  setPrepEditing(enabled) {
    this.prepEditing = !!enabled;
    this.updateLoadoutMode();
  },

  applySettingsToDOM() {
    $('setQuality').value = this.settings.quality;
    $('setVolume').value = this.settings.volume;
    $('setSens').value = this.settings.sens;
    $('volLabel').textContent = this.settings.volume + '%';
  },

  saveSettings() {
    try { localStorage.setItem('siege_settings', JSON.stringify(this.settings)); } catch { /* ignore */ }
  },

  // ---- weapon editor (scopes & barrels) ----
  setAttachmentData(data) {
    this.attachData = data;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('siege_attach')) || {}; } catch { /* ignore */ }
    // fill in defaults for anything missing (also migrates old saves)
    for (const [id, cat] of Object.entries(data)) {
      const cur = (saved[id] || {});
      this.loadout.attach[id] = {
        scope: cat.scope.some((o) => o.id === cur.scope) ? cur.scope : cat.defaults.scope,
        barrel: cat.barrel.some((o) => o.id === cur.barrel) ? cur.barrel : cat.defaults.barrel,
      };
    }
    this.renderAttach();
  },

  attachSel(id, slot, optId) {
    this.loadout.attach[id][slot] = optId;
    try { localStorage.setItem('siege_attach', JSON.stringify(this.loadout.attach)); } catch { /* ignore */ }
    this.renderAttach();
  },

  renderAttach() {
    if (!this.attachData) return;
    const id = this.loadout.primary;
    const cat = this.attachData[id];
    if (!cat) return;
    $('custWeapon').textContent = WEAPON_LABELS[id] || id.toUpperCase();
    const build = (hostId, slot) => {
      const host = $(hostId);
      host.innerHTML = '';
      for (const o of cat[slot]) {
        const el = document.createElement('div');
        el.className = 'opt-btn' + (this.loadout.attach[id][slot] === o.id ? ' sel' : '');
        const b = document.createElement('b'); b.textContent = o.name;
        const i = document.createElement('i'); i.textContent = o.desc;
        el.append(b, i);
        el.onclick = () => { this.uiClick(); this.attachSel(id, slot, o.id); };
        host.appendChild(el);
      }
    };
    build('scopeOpts', 'scope');
    build('barrelOpts', 'barrel');
  },

  show(name) {
    for (const s of ['menu', 'loadout', 'settings', 'pause', 'end', 'multiplayer', 'loading', 'bugs']) {
      const el = $('screen-' + s);
      if (el) el.classList.toggle('hidden', s !== name);
    }
    if (name !== 'phase' && name !== 'loadout') {
      $('phaseHud').classList.remove('on');
      $('droneHud').classList.remove('on');
    }
    if (name === 'loadout') this.refreshLobby();
  },

  deploy() {
    const loadout = this.copyLoadout();
    if (this.prepEditing) {
      this.callbacks.onApplyPrepLoadout && this.callbacks.onApplyPrepLoadout(loadout);
      this.setPrepEditing(false);
      this.show('phase');
    } else this.callbacks.onDeploy && this.callbacks.onDeploy(loadout);
  },

  // ---- lobby (R6 nav / hero / strip / shop) ----
  setTab(name) {
    this.lobbyTab = name;
    document.querySelectorAll('#lobTabs .lob-tab').forEach((el) => {
      const on = el.dataset.tab === name;
      el.classList.toggle('on', on);
      el.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    for (const p of ['play', 'loadout', 'shop']) $('pane-' + p).classList.toggle('on', p === name);
    if (name === 'shop') this.renderShop();
    if (name === 'loadout') this.renderSkins();
    this.updateStrip();
  },

  refreshLobby() {
    this.refreshCredits();
    this.renderPlay();
    this.renderSkins();
    this.renderShop();
    this.updateStrip();
  },

  refreshCredits() {
    const text = Skins.credits().toLocaleString('en-US');
    $('lobCredits').textContent = text;
    $('shopCredits').textContent = text;
  },

  // ---- bug reports ----
  syncBugRewards() {
    Reports.sync().then((earned) => {
      if (earned > 0) this.refreshCredits();
      this.renderBugs();
    }).catch(() => {});
  },

  renderBugs() {
    const list = $('bugList');
    const rewards = Reports.rewards();
    $('bugRewC').textContent = rewards.confirmed.toLocaleString('en-US');
    $('bugRewF').textContent = rewards.fixed.toLocaleString('en-US');
    list.innerHTML = '';
    const items = Reports.list();
    if (!items.length) {
      const li = document.createElement('li');
      li.textContent = 'No reports yet — this profile is bug-free.';
      list.appendChild(li);
    }
    for (const r of items) {
      const li = document.createElement('li');
      const txt = document.createElement('span');
      txt.textContent = r.description + (r.issue ? ` (#${r.issue})` : '');
      const st = document.createElement('span');
      st.className = 'bug-st st-' + r.status;
      st.textContent = r.status === 'confirmed'
        ? `CONFIRMED +${rewards.confirmed.toLocaleString('en-US')}`
        : r.status === 'fixed'
          ? `FIXED +${rewards.fixed.toLocaleString('en-US')}`
          : r.status === 'failed' ? 'NOT SENT' : 'PENDING';
      li.append(txt, st);
      list.appendChild(li);
    }
  },

  renderMaps() {
    const host = $('mapCards');
    host.innerHTML = '';
    for (const map of this.maps) {
      const card = document.createElement('div');
      card.className = 'map-card' + (map.id === this.loadout.mapId ? ' sel' : '');
      const b = document.createElement('b'); b.textContent = map.name;
      const i = document.createElement('i'); i.textContent = map.theme || '';
      card.append(b, i);
      card.onclick = () => {
        this.uiClick();
        this.loadout.mapId = map.id;
        $('mapSelect').value = map.id;
        $('lobbyMapSelect').value = map.id;
        this.renderMaps();
        this.renderPlay();
        this.updateStrip();
      };
      host.appendChild(card);
    }
  },

  renderPlay() {
    document.querySelectorAll('#teamBtns .opt-btn').forEach((el) => {
      el.classList.toggle('sel', el.dataset.team === this.loadout.team);
    });
    const map = this.maps.find((m) => m.id === this.loadout.mapId);
    const op = this.operators.find((o) => o.id === this.loadout.operatorId);
    const rows = [
      ['SIDE', this.loadout.team === 'atk' ? 'ATTACKERS' : 'DEFENDERS'],
      ['MAP', map ? map.name : '—'],
      ['OPERATOR', op ? `${op.name} · ${op.role}` : '—'],
      ['PRIMARY', WEAPON_LABELS[this.loadout.primary] || this.loadout.primary],
      ['GADGET', { breach: 'BREACH CHARGE', flash: 'FLASHBANG', wire: 'BARBED WIRE', alarm: 'PROXIMITY ALARM' }[this.loadout.gadget] || '—'],
    ];
    const host = $('playSummary');
    host.innerHTML = '';
    for (const [k, v] of rows) {
      const row = document.createElement('div'); row.className = 'sum-row';
      const s = document.createElement('span'); s.textContent = k;
      const b = document.createElement('b'); b.textContent = v;
      row.append(s, b);
      host.appendChild(row);
    }
    // hero banner follows the current selection
    const name = (map ? map.name : 'SIEGE').toUpperCase();
    $('heroMap').textContent = name;
    $('heroOp').textContent = name;
    $('heroTheme').textContent = map ? map.theme || '' : '';
    $('heroOperator').textContent = op ? op.name.toUpperCase() : 'OPERATOR';
  },

  updateStrip() {
    const map = this.maps.find((m) => m.id === this.loadout.mapId);
    const op = this.operators.find((o) => o.id === this.loadout.operatorId);
    $('stripModeName').textContent = map ? map.name.toUpperCase() : '—';
    $('stripModeSub').textContent = (this.loadout.team === 'atk' ? 'ATTACKERS' : 'DEFENDERS') + ' · CLICK TO CHANGE';
    const owned = Skins.owned();
    let count = 0;
    for (const list of Object.values(owned)) count += list.length;
    const li = Skins.levelInfo ? Skins.levelInfo() : { level: 1, cur: 0, need: 500 };
    $('stripCollMain').textContent = `LV ${li.level} · ${count} / 16 FINISHES`;
    const collSub = $('stripCollSub');
    if (collSub) collSub.textContent = `${li.cur} / ${li.need} XP TO LV ${li.level + 1}`;
    $('stripOpName').textContent = op ? op.name.toUpperCase() : '—';
    $('stripOpSub').textContent = op ? `${op.role} · ${op.side === 'attacker' ? 'ATT' : 'DEF'}` : '';
    $('stripBISub').textContent = `${PACKS.blackice.price.toLocaleString('en-US')} CR · EVERY WEAPON`;
  },

  // single equip/unequip handler shared by loadout rows and shop inventory
  toggleEquip(gunId, rarity) {
    this.uiClick();
    if (Skins.equippedFor(gunId) === rarity) Skins.unequip(gunId); else Skins.equip(gunId, rarity);
    this.refreshLobby();
  },

  renderSkins() {
    const host = $('skinRows');
    host.innerHTML = '';
    const owned = Skins.owned();
    for (const gunId of ['r4c', 'mp5', 'm590a1', 'p226']) {
      const row = document.createElement('div'); row.className = 'skin-row';
      const info = document.createElement('div'); info.className = 'skin-gun';
      const nm = document.createElement('span'); nm.textContent = WEAPON_LABELS[gunId];
      const eq = Skins.equippedFor(gunId);
      if (eq) {
        const img = document.createElement('img');
        img.className = 'skin-thumb';
        img.src = renderThumb(gunId, eq);
        img.alt = WEAPON_LABELS[gunId] + ' finish';
        row.appendChild(img);
      }
      const sub = document.createElement('small');
      sub.textContent = eq ? `EQUIPPED · ${RARITY_META[eq].label}` : 'NO FINISH EQUIPPED';
      if (eq) sub.className = 'rar-' + eq;
      info.append(nm, sub);
      const btns = document.createElement('div'); btns.className = 'skin-btns';
      for (const rarity of ['rare', 'epic', 'legendary', 'blackice']) {
        const has = (owned[gunId] || []).includes(rarity);
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'skin-btn rar-' + rarity + (eq === rarity ? ' sel' : '');
        b.disabled = !has;
        b.textContent = has ? (eq === rarity ? RARITY_META[rarity].label + ' ✓' : RARITY_META[rarity].label) : '???';
        b.title = has ? 'Click to equip / unequip' : 'Locked — open crates in the Shop';
        b.onclick = () => this.toggleEquip(gunId, rarity);
        btns.appendChild(b);
      }
      row.append(info, btns);
      host.appendChild(row);
    }
  },

  renderShop() {
    const host = $('packRow');
    host.innerHTML = '';
    const CRATE = '<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"><path d="M8 22 32 10l24 12v22L32 56 8 44Z"/><path d="M8 22l24 12 24-12M32 34v22"/><path d="M20 16l24 12v8" opacity=".55"/></svg>';
    for (const pack of Object.values(PACKS)) {
      const card = document.createElement('div');
      card.className = 'pack-card' + (pack.set ? ' pack-blackice' : ' pack-' + pack.id);
      const crate = document.createElement('div'); crate.className = 'pack-crate'; crate.innerHTML = CRATE;
      const h = document.createElement('h3'); h.textContent = pack.name.toUpperCase();
      const price = document.createElement('div'); price.className = 'pack-price';
      price.textContent = pack.price.toLocaleString('en-US') + ' CR';
      const odds = document.createElement('div'); odds.className = 'pack-odds';
      if (pack.set) {
        const s = document.createElement('span');
        s.style.color = 'var(--rar-bi)';
        s.textContent = 'COMPLETE SET · EVERY WEAPON';
        odds.appendChild(s);
      } else {
        for (const r of ['rare', 'epic', 'legendary']) {
          const s = document.createElement('span');
          s.className = 'o-' + r;
          s.textContent = `${RARITY_META[r].label} ${pack.odds[r]}%`;
          odds.appendChild(s);
        }
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn small pack-open' + (pack.set ? '' : '');
      btn.textContent = pack.set ? 'PURCHASE' : 'OPEN';
      btn.onclick = () => this.openPackFlow(pack.id);
      card.append(crate, h, price, odds, btn);
      host.appendChild(card);
    }
    this.renderInv();
  },

  renderInv() {
    const host = $('shopInv');
    host.innerHTML = '';
    const owned = Skins.owned();
    for (const gunId of ['r4c', 'mp5', 'm590a1', 'p226']) {
      const list = owned[gunId] || [];
      if (!list.length) continue;
      const card = document.createElement('div');
      card.className = 'inv-card';
      const nm = document.createElement('div'); nm.className = 'inv-nm'; nm.textContent = WEAPON_LABELS[gunId];
      card.appendChild(nm);
      for (const rarity of list) {
        const eq = Skins.equippedFor(gunId) === rarity;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'skin-btn rar-' + rarity + (eq ? ' sel' : '');
        b.textContent = eq ? RARITY_META[rarity].label + ' ✓ EQUIPPED' : RARITY_META[rarity].label;
        b.onclick = () => this.toggleEquip(gunId, rarity);
        card.appendChild(b);
      }
      host.appendChild(card);
    }
    if (!host.children.length) {
      const empty = document.createElement('div');
      empty.className = 'config-note';
      empty.textContent = 'No finishes yet — open a crate to roll your first skin.';
      host.appendChild(empty);
    }
  },

  openPackFlow(packId) {
    this.uiClick();
    const res = Skins.openPack(packId);
    const msg = $('shopMsg');
    if (!res) { msg.textContent = 'INSUFFICIENT CREDITS FOR THIS CRATE'; msg.style.color = '#ff6655'; return; }
    if (res.already) { msg.textContent = 'BLACK ICE ALREADY IN YOUR COLLECTION'; msg.style.color = '#8df2f6'; return; }
    msg.textContent = '';
    this._packId = packId;
    this._roll = res;
    $('packReveal').classList.add('on');
    this._showReveal(res);
    this.refreshCredits();
    this.updateStrip();
  },

  // R6-style showcase: rotating 3D weapon with the rolled skin applied
  _showReveal(res) {
    const guns = ['r4c', 'mp5', 'm590a1', 'p226'];
    const nameEl = $('prvName'), subEl = $('prvSub'), noteEl = $('prvNote'), eqBtn = $('prvEquip');
    if (this._sweep) { clearInterval(this._sweep); this._sweep = 0; }
    if (res.set && res.newCount > 1) {
      // per-gun sweep: cycle the frozen set, then settle on the summary
      let i = 0;
      const step = () => {
        const gun = i < guns.length ? guns[i] : 'r4c';
        startPreview($('prvCanvas'), gun, 'blackice');
        nameEl.textContent = i < guns.length ? (WEAPON_LABELS[gun] || gun).toUpperCase() : 'BLACK ICE SET';
        subEl.textContent = 'BLACK ICE · ' + (i < guns.length ? (i + 1) + ' / ' + guns.length : 'COMPLETE SET');
        subEl.className = 'prv-sub prv-rar-blackice';
        i++;
      };
      step();
      this._sweep = setInterval(() => {
        if (i > guns.length) { clearInterval(this._sweep); this._sweep = 0; return; }
        step();
      }, 650);
      noteEl.textContent = `${res.newCount} NEW FINISHES — EVERY WEAPON FROZEN`;
    } else {
      startPreview($('prvCanvas'), res.gunId, res.rarity);
      nameEl.textContent = (WEAPON_LABELS[res.gunId] || res.gunId).toUpperCase();
      subEl.textContent = RARITY_META[res.rarity].label + ' · WEAPON SKIN';
      subEl.className = 'prv-sub prv-rar-' + res.rarity;
      noteEl.textContent = res.isNew
        ? 'NEW FINISH ADDED TO COLLECTION'
        : `DUPLICATE — ${res.refund.toLocaleString('en-US')} CR REFUNDED`;
    }
    const rar = res.set ? 'blackice' : res.rarity;
    const targets = res.set ? guns : [res.gunId];
    const syncEq = () => {
      const on = targets.every((g) => Skins.equippedFor(g) === rar);
      eqBtn.textContent = on ? 'EQUIPPED ✓' : 'EQUIP';
      eqBtn.classList.toggle('on', on);
    };
    syncEq();
    eqBtn.onclick = () => {
      this.uiClick();
      const on = targets.every((g) => Skins.equippedFor(g) === rar);
      for (const g of targets) { if (on) Skins.unequip(g); else Skins.equip(g, rar); }
      syncEq();
      this.refreshLobby();
    };
  },

  closeReveal() {
    stopPreview();
    if (this._sweep) { clearInterval(this._sweep); this._sweep = 0; }
    $('packReveal').classList.remove('on');
    this.refreshLobby();
  },
  hideAll() {
    for (const s of ['menu', 'loadout', 'settings', 'pause', 'end', 'multiplayer', 'loading', 'bugs']) {
      const el = $('screen-' + s);
      if (el) el.classList.add('hidden');
    }
    $('phaseHud').classList.remove('on');
    $('droneHud').classList.remove('on');
  },

  showLoading(message = 'Preparing the site and assembling your squad…') {
    $('loadingTitle').textContent = 'BUILDING OPERATION AREA';
    $('loadingMessage').textContent = message;
    $('loadingMessage').style.color = '';
    $('loadingBack').classList.add('hidden');
    $('loadingTrack').classList.remove('hidden');
    this.show('loading');
  },

  showLoadError(message) {
    $('loadingTitle').textContent = 'DEPLOYMENT FAILED';
    $('loadingMessage').textContent = message || 'The operation could not be prepared.';
    $('loadingMessage').style.color = '#ff9a8a';
    $('loadingBack').classList.remove('hidden');
    $('loadingTrack').classList.add('hidden');
    this.show('loading');
  },

  beginPreparation(phase, seconds, loadout) {
    this.setPrepEditing(false);
    this.hud(true);
    this.hideAll();
    $('phaseHud').classList.add('on');
    $('droneHud').classList.toggle('on', phase === 'drone');
    $('phaseTitle').textContent = phase === 'drone' ? 'ATTACKER DRONE PHASE' : 'DEFENDER SITE SETUP';
    $('phaseMessage').textContent = phase === 'drone'
      ? 'W forward · S reverse · A left · D right. Steer the rover with your mouse. Press 7 to edit your loadout — the assault launches when the clock ends.'
      : 'Position and check your loadout (7 edits it, the clock keeps running). Press Esc to free the cursor; click the arena for mouse look. The assault launches when the clock ends.';
    const operator = this.operators.find((entry) => entry.id === (loadout && loadout.operatorId));
    const map = this.maps.find((entry) => entry.id === (loadout && loadout.mapId));
    $('phaseOperator').textContent = `${operator ? operator.name : 'Operator'} · ${map ? map.name : 'Training Site'}`;
    this.updatePreparation(seconds);
  },

  updatePreparation(seconds) {
    const remaining = Math.max(0, Math.ceil(seconds));
    $('phaseClock').textContent = `00:${String(remaining).padStart(2, '0')}`;
  },

  // 7-key toggle: open the prep loadout editor, or return to the prep HUD
  togglePrepLoadout() {
    const loadoutVisible = !$('screen-loadout').classList.contains('hidden');
    if (this.prepEditing && loadoutVisible) {
      this.callbacks.onApplyPrepLoadout && this.callbacks.onApplyPrepLoadout(this.copyLoadout());
      this.setPrepEditing(false);
      this.show('phase');
    } else {
      this.setPrepEditing(true);
      this.updateLoadoutMode();
      this.callbacks.onOpenPrepLoadout && this.callbacks.onOpenPrepLoadout();
      this.show('loadout');
    }
  },

  beginAssault(team) {
    $('phaseHud').classList.remove('on');
    $('droneHud').classList.remove('on');
    this.hideAll();
    this.hud(true);
    this.killfeed(team === 'def' ? 'Attackers entering — defend the site' : 'Drone phase complete — assault the site');
  },

  multiplayerStatus(message) {
    $('multiplayerStatus').textContent = message;
  },

  multiplayerPing(ms) {
    const room = this._lastRoom;
    $('roomPing').textContent = room && room.host
      ? 'YOU ARE THE HOST — RELAYING THE ROOM'
      : (ms == null ? '' : `YOUR PING ~${ms} MS`);
  },

  multiplayerJoined(room) {
    $('roomConnect').classList.add('hidden');
    $('roomLobby').classList.remove('hidden');
    $('btnBackMultiplayer').classList.add('hidden');
    $('roomCode').textContent = room.code;
    $('btnStartRoom').classList.toggle('hidden', !room.host);
    $('lobbyTeamSelect').disabled = false;
    $('lobbyMapSelect').disabled = !room.host;
    $('botsToggle').disabled = !room.host;
    document.querySelectorAll('.host-setting').forEach((field) => field.classList.toggle('hidden', !room.host));
    $('lobbyTeamSelect').value = this.loadout.team;
    $('lobbyMapSelect').value = this.loadout.mapId;
    $('lobbyOperatorSelect').value = this.loadout.operatorId;
    $('lobbySkinSelect').value = this.loadout.skinId;
    $('botsToggle').checked = this._roomBots !== false;
    this._lastRoom = room;
    this.multiplayerPing(null);
    this.updateOperatorCards();
    this.multiplayerStatus(room.host
      ? 'Room created. Pick your side, invite friends or let bots fill the seats, then start.'
      : 'Connected. Pick your side — the host sets the map and starts the match.');
    this.show('multiplayer');
  },

  refreshStartButton() {
    const players = (this._lastPlayers || []);
    const room = this._lastRoom;
    if (!room || !room.host) return;
    const bots = this._roomBots !== false;
    $('btnStartRoom').disabled = players.length < 2 && !bots;
  },

  multiplayerPlayers(players, room) {
    this._lastPlayers = players;
    this._lastRoom = room;
    const list = $('roomPlayers');
    list.replaceChildren();
    for (const player of players) {
      const item = document.createElement('li');
      const operator = this.operators.find((entry) => entry.id === player.operatorId);
      const skin = this.skins.find((entry) => entry.id === player.skinId);
      const side = player.team === 'atk' ? 'ATTACKERS'
        : player.team === 'def' ? 'DEFENDERS'
          : player.choice === 'atk' ? 'ATTACKERS (PICK)'
            : player.choice === 'def' ? 'DEFENDERS (PICK)' : 'SIDE SET AT START';
      const profile = `${operator ? ` · ${operator.name}${skin ? ` / ${skin.name}` : ''}` : ''} · ${side}`;
      item.textContent = `${player.name}${player.host ? ' — HOST' : ''}${room && player.id === room.playerId ? ' (YOU)' : ''}${profile}`;
      list.appendChild(item);
    }
    $('roomPlayerCount').textContent = `${players.length} / 4 OPERATORS`;
    // reflect the team the room assigned us (alternated at start) in the side
    // picker, unless the player is actively choosing one
    if (room) {
      const local = players.find((player) => player.id === room.playerId);
      const select = $('lobbyTeamSelect');
      if (local && local.team && select && document.activeElement !== select && select.value !== local.team) {
        select.value = local.team;
      }
    }
    if (room) {
      $('btnStartRoom').classList.toggle('hidden', !room.host);
      const bots = this._roomBots !== false;
      $('btnStartRoom').disabled = players.length < 2 && !bots;
      if (room.host) this.multiplayerStatus(players.length < 2
        ? (bots ? 'Solo operation ready — bots will fill the other seats. Start when ready.'
          : 'Waiting for at least one opponent, or enable bots to start solo.')
        : 'Squad ready. Pick your side, choose the map, then start the match.');
    }
  },

  multiplayerLeft() {
    $('roomConnect').classList.remove('hidden');
    $('roomLobby').classList.add('hidden');
    $('btnBackMultiplayer').classList.remove('hidden');
    $('roomPlayers').replaceChildren();
    $('roomPlayerCount').textContent = '0 / 4 OPERATORS';
    this._lastPlayers = [];
    this._lastRoom = null;
    $('roomPing').textContent = '';
    this.multiplayerStatus('Host a new room or join with a room code.');
  },

  hud(on) { $('hud').classList.toggle('on', on); },

  // ---- HUD updates ----
  setHealth(hp) {
    $('healthfill').style.width = Math.max(0, hp) + '%';
    $('healthfill').style.background = hp > 55 ? '#67d98b' : hp > 25 ? '#e8c53d' : '#ff5544';
    $('healthnum').textContent = Math.max(0, Math.ceil(hp));
    $('lowhp').style.opacity = hp < 40 ? String((40 - hp) / 40 * 0.9) : '0';
  },
  setAmmo(mag, reserve, weaponName) {
    $('ammo').innerHTML = mag + ' <small>/ ' + reserve + '</small>';
    $('weaponname').textContent = weaponName;
  },
  setGadget(text) { $('gadgetName').textContent = text; },

  // ADS sight picture: null = off, otherwise an optic tier from ATTACHMENTS.
  scopeView(tier) {
    const ov = $('scopeov');
    if (!tier || !SCOPE_HTML[tier]) { ov.className = 'hidden'; ov.innerHTML = ''; return; }
    ov.className = 'tier-' + tier;
    ov.innerHTML = SCOPE_HTML[tier];
  },
  setTimer(sec) {
    const m = Math.floor(Math.max(0, sec) / 60), s = Math.floor(Math.max(0, sec) % 60);
    $('timer').textContent = m + ':' + String(s).padStart(2, '0');
  },
  setAlive(atk, def) { $('aliveAtk').textContent = atk; $('aliveDef').textContent = def; },

  objective(pct) {
    $('objwrap').classList.toggle('on', pct !== null);
    $('objlabel').classList.toggle('on', pct !== null);
    if (pct !== null) $('objfill').style.width = Math.min(100, pct) + '%';
  },

  defuse(available, active, progress, inRange) {
    const panel = $('defusePanel');
    panel.classList.toggle('on', !!available);
    panel.classList.toggle('active', !!active);
    $('defuseStatus').textContent = active ? 'DEFUSING DEVICE' : 'HOSTILES CLEARED';
    $('defuseHint').textContent = active
      ? 'Hold position while the device is disarmed'
      : inRange ? 'Press F to begin the defuse' : 'Move to the device to begin the defuse';
    $('defuseKey').textContent = active ? '···' : 'F';
    $('defuseFill').style.width = `${Math.max(0, Math.min(100, progress * 100))}%`;
  },

  // Crosshair: spread in pixels (gap of each line from center)
  crosshair(spreadPx, visible) {
    $('crosshair').style.display = visible ? 'block' : 'none';
    if (!visible) return;
    const g = Math.max(3, spreadPx), L = 9, T = 2;
    const set = (id, css) => Object.assign($(id).style, css);
    set('ch-t', { width: T + 'px', height: L + 'px', left: -T / 2 + 'px', top: (-g - L) + 'px' });
    set('ch-b', { width: T + 'px', height: L + 'px', left: -T / 2 + 'px', top: g + 'px' });
    set('ch-l', { width: L + 'px', height: T + 'px', top: -T / 2 + 'px', left: (-g - L) + 'px' });
    set('ch-r', { width: L + 'px', height: T + 'px', top: -T / 2 + 'px', left: g + 'px' });
  },

  hitmarker(kill) {
    const el = $('hitmarker');
    el.classList.toggle('kill', !!kill);
    el.style.opacity = '1';
    this._hitT = kill ? 0.28 : 0.16;
  },
  _tickHitmarker(dt) {
    if (this._hitT > 0) {
      this._hitT -= dt;
      if (this._hitT <= 0) $('hitmarker').style.opacity = '0';
    }
  },

  killfeed(text) {
    const feed = $('killfeed');
    const div = document.createElement('div');
    div.textContent = text;
    feed.prepend(div);
    while (feed.children.length > 5) feed.removeChild(feed.lastChild);
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 6000);
  },

  hint(text) {
    const el = $('hint');
    if (text) { el.textContent = text; el.classList.add('on'); } else el.classList.remove('on');
  },

  damageFlash(intensity = 1) { this._vignette = Math.min(1, intensity); },
  setFlash(a) { this._flash = a; },

  spectate(on) { $('spectate').classList.toggle('on', on); },

  setSpectateName(name) {
    const p = $('spectateSub');
    if (!p) return;
    p.textContent = name
      ? 'SPECTATING — ' + name + '  ·  CLICK / SPACE to switch operator'
      : 'Spectating — your team is still fighting…';
  },

  end(win, title, sub) {
    const t = $('endTitle');
    t.textContent = title;
    t.className = win ? 'win' : 'lose';
    $('endSub').textContent = sub;
    this.show('end');
    this.hud(false);
  },

  tick(dt) {
    this._tickHitmarker(dt);
    if (this._vignette > 0) { this._vignette = Math.max(0, this._vignette - dt * 1.4); $('vignette').style.opacity = String(this._vignette); }
    if (this._flash > 0) { $('flash').style.opacity = String(Math.min(1, this._flash)); }
    else $('flash').style.opacity = '0';
  },

  reset() {
    $('killfeed').innerHTML = '';
    this._vignette = 0; this._flash = 0;
    $('vignette').style.opacity = '0';
    $('flash').style.opacity = '0';
    this.spectate(false);
    this.hint(null);
    this.objective(null);
    this.defuse(false, false, 0, false);
  }
};