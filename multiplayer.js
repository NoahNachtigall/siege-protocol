import * as THREE from 'three';
import { getOperator, getSkin } from './operators.js';
import { RoomHost } from './roomhost.js';

function makeNameTag(name) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(4,10,16,0.78)';
  ctx.fillRect(0, 8, 256, 48);
  ctx.font = 'bold 28px Segoe UI, Arial';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#dff3ff';
  ctx.fillText(name.slice(0, 16), 128, 32, 238);
  const texture = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(1.8, 0.45, 1);
  sprite.position.y = 2.12;
  return sprite;
}

function makeAvatar(name, operatorId, skinId, playerId) {
  const operator = getOperator(operatorId);
  const skin = getSkin(skinId);
  const palette = skin.colors || operator.colors;
  const group = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.25, 0.95, 8),
    new THREE.MeshStandardMaterial({ color: palette.uniform, roughness: 0.75 })
  );
  body.position.y = 0.76;
  const vest = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.45, 0.22),
    new THREE.MeshStandardMaterial({ color: palette.gear, roughness: 0.8 })
  );
  vest.position.y = 0.86;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 10, 8),
    new THREE.MeshStandardMaterial({ color: palette.skin, roughness: 0.85 })
  );
  head.position.y = 1.4;
  const marker = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.07, 0.24),
    new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.55, metalness: 0.15 })
  );
  marker.position.set(0, 1.12, 0.13);
  for (const mesh of [body, vest, head]) {
    mesh.userData.playerId = playerId;
    mesh.userData.playerPart = mesh === head ? 'head' : 'body';
  }
  group.add(body, vest, head, marker, makeNameTag(name));
  group.userData.hitMeshes = [body, vest, head];
  return group;
}

function disposeAvatar(group) {
  group.traverse((obj) => {
    if (obj.isSprite && obj.material.map) obj.material.map.dispose();
    if (obj.material) {
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const material of materials) material.dispose();
    }
    if (obj.geometry) obj.geometry.dispose();
  });
}
export class MultiplayerClient {
  constructor(scene, handlers = {}) {
    this.scene = scene;
    this.handlers = handlers;
    this.socket = null;
    this.room = null;
    this.players = [];
    this.remote = new Map();
    this.inRound = false;
    this.stateTimer = 0;
    this.closedByUser = false;
    this.pending = null;
    // online (P2P) transport state
    this.mode = null; // 'ws' (local room server) | 'p2p' (WebRTC via PeerJS)
    this.role = null; // 'host' | 'client'
    this.peer = null;
    this.conn = null;
    this.conns = new Map();
    this.roomHost = null;
  }

  get connected() {
    if (this.mode === 'p2p') {
      if (!this.room) return false;
      return this.role === 'host' ? true : !!this.conn && this.conn.open;
    }
    return !!this.socket && this.socket.readyState === WebSocket.OPEN && !!this.room;
  }

  async host(name, operatorId, skinId) {
    return this._connect('create', name, '', operatorId, skinId);
  }

  async join(name, code, operatorId, skinId) {
    return this._connect('join', name, code, operatorId, skinId);
  }

  _connect(action, name, code = '', operatorId = '', skinId = '') {
    if (location.protocol === 'file:') {
      return Promise.reject(new Error('Online play needs a web address. Open the hosted site, or run python server.py and play from http://localhost:8000.'));
    }
    this.role = action === 'create' ? 'host' : 'client';
    const force = new URLSearchParams(location.search).get('net');
    const localHost = ['', 'localhost', '127.0.0.1'].includes(location.hostname);
    this.mode = force === 'p2p' ? 'p2p' : force === 'ws' ? 'ws' : (localHost ? 'ws' : 'p2p');
    return this.mode === 'ws'
      ? this._connectWs(action, name, code, operatorId, skinId)
      : this._connectP2p(action, name, code, operatorId, skinId);
  }

  // ---- online mode: WebRTC peer-to-peer (host browser runs the room server) ----
  async _connectP2p(action, name, code = '', operatorId = '', skinId = '') {
    const PeerCtor = await import('https://cdn.jsdelivr.net/npm/peerjs@1.5.4/+esm')
      .then((m) => m.default || m.Peer)
      .catch(() => null);
    if (!PeerCtor) {
      return Promise.reject(new Error('Could not load the online-play library. An internet connection is required the first time.'));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.pending = null;
          reject(new Error('Online play did not connect within 15 seconds. Check the room code or try again.'));
        }
      }, 15000);
      this.pending = {
        resolve: (room) => { settled = true; clearTimeout(timeout); this.pending = null; resolve(room); },
        reject: (error) => { settled = true; clearTimeout(timeout); this.pending = null; reject(error); },
        finish: () => { settled = true; clearTimeout(timeout); },
      };
      if (action === 'create') this._p2pHost(PeerCtor, name, operatorId, skinId);
      else this._p2pJoin(PeerCtor, name, code, operatorId, skinId);
    });
  }

  _p2pHost(PeerCtor, name, operatorId, skinId) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const makeCode = () => Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
    const openHost = (tries) => {
      const code = makeCode();
      this.roomHost = new RoomHost(code, (peerId, payload, exceptId) => this._p2pDeliver(peerId, payload, exceptId));
      const peer = new PeerCtor('siegeproto-' + code);
      this.peer = peer;
      peer.on('connection', (conn) => {
        conn.on('data', (data) => {
          let msg;
          try { msg = JSON.parse(data); } catch { return; }
          if (!this.conns.has(conn.peer)) this.conns.set(conn.peer, conn);
          if (this.roomHost) this.roomHost.handle(conn.peer, msg);
        });
        conn.on('close', () => {
          this.conns.delete(conn.peer);
          if (this.roomHost) this.roomHost.leave(conn.peer);
        });
      });
      peer.on('open', () => {
        // the hosting player joins their own room through the same logic
        this.roomHost.handle('self', { type: 'create', name, operatorId, skinId });
      });
      peer.on('error', (err) => {
        if (err && err.type === 'unavailable-id' && tries < 5) { openHost(tries + 1); return; }
        const msg = 'Online hosting failed (' + ((err && err.type) || 'network') + ').';
        if (this.pending) this.pending.reject(new Error(msg));
        else if (this.handlers.onError) this.handlers.onError(msg);
      });
    };
    openHost(0);
  }

  _p2pJoin(PeerCtor, name, code, operatorId, skinId) {
    const peer = new PeerCtor();
    this.peer = peer;
    peer.on('open', () => {
      const conn = peer.connect('siegeproto-' + String(code || '').toUpperCase().replace(/[^A-Z2-9]/g, ''), { reliable: true });
      this.conn = conn;
      conn.on('open', () => conn.send(JSON.stringify({ type: 'join', code, name, operatorId, skinId })));
      conn.on('data', (data) => {
        let msg;
        try { msg = JSON.parse(data); } catch { return; }
        this._message(msg);
      });
      conn.on('close', () => this._onP2pClosed());
    });
    peer.on('error', (err) => {
      const msg = err && err.type === 'peer-unavailable'
        ? 'That room code was not found. Check the code and try again.'
        : 'Could not reach the online room (' + ((err && err.type) || 'network') + ').';
      if (this.pending) this.pending.reject(new Error(msg));
      else if (this.handlers.onError) this.handlers.onError(msg);
    });
  }

  _p2pDeliver(peerId, payload, exceptId) {
    const data = JSON.stringify(payload);
    if (peerId === null) {
      for (const [id, conn] of this.conns) {
        if (id !== exceptId && conn.open) conn.send(data);
      }
      if (exceptId !== 'self') this._localSend(JSON.parse(data));
    } else {
      const conn = this.conns.get(peerId);
      if (conn && conn.open) conn.send(data);
      if (peerId === 'self') this._localSend(JSON.parse(data));
    }
  }

  _localSend(msg) {
    this._message(msg);
  }

  _onP2pClosed() {
    this._clearRemote();
    this.room = null;
    this.players = [];
    this.inRound = false;
    if (this.pending) this.pending.reject(new Error('The room connection closed before joining.'));
    this.handlers.onDisconnected && this.handlers.onDisconnected(this.closedByUser);
  }

  // ---- local mode: WebSocket room server (python server.py) ----
  _connectWs(action, name, code = '', operatorId = '', skinId = '') {
    if (location.protocol !== 'http:') {
      return Promise.reject(new Error('The room server uses plain HTTP. Open the game from an http:// address to use multiplayer.'));
    }
    if (this.socket && this.socket.readyState !== WebSocket.CLOSED) {
      return Promise.reject(new Error('Leave the current room before connecting to another.'));
    }

    const requestedPort = new URLSearchParams(location.search).get('serverPort') || '8000';
    const serverPort = Number(requestedPort);
    if (!/^\d{1,5}$/.test(requestedPort) || !Number.isInteger(serverPort) || serverPort < 1 || serverPort > 65535) {
      return Promise.reject(new Error('Invalid room server port. Use a port from 1 to 65535 in the serverPort URL parameter.'));
    }

    this.closedByUser = false;
    const endpoint = new URL(location.href);
    endpoint.protocol = 'ws:';
    endpoint.port = String(serverPort);
    endpoint.pathname = '/multiplayer';
    endpoint.search = '';
    endpoint.hash = '';
    const socket = new WebSocket(endpoint.toString());
    this.socket = socket;

    return new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.pending = null;
          socket.close();
          reject(new Error('The local game server did not respond. Start it with python server.py.'));
        }
      }, 6000);
      this.pending = { resolve, reject, finish: () => { settled = true; clearTimeout(timeout); } };

      socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: action, name, code, operatorId, skinId }));
      });
      socket.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          this.handlers.onError && this.handlers.onError('Received an invalid message from the room server.');
          return;
        }
        this._message(message);
      });
      socket.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          this.pending = null;
          this.closedByUser = true;
          reject(new Error(`Could not connect to the room server at ${location.hostname}:${serverPort}. Start it with python server.py.`));
        }
      });
      socket.addEventListener('close', () => {
        this._clearRemote();
        this.room = null;
        this.players = [];
        this.inRound = false;
        if (this.pending && !settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('The room connection closed before joining.'));
        }
        this.handlers.onDisconnected && this.handlers.onDisconnected(this.closedByUser);
      });
    });
  }

  _message(message) {
    if (message.type === 'error') {
      const error = new Error(message.message || 'Room request failed.');
      if (this.pending) {
        this.pending.finish();
        this.pending.reject(error);
        this.pending = null;
        this.closedByUser = true;
        this.socket.close();
      } else if (this.handlers.onError) this.handlers.onError(error.message);
      return;
    }
    if (message.type === 'welcome') {
      this.room = { code: message.code, seed: message.seed, host: message.host, seat: message.seat, playerId: message.playerId };
      this._setPlayers(message.players || []);
      if (this.pending) {
        this.pending.finish();
        this.pending.resolve(this.room);
        this.pending = null;
      }
      this.handlers.onJoined && this.handlers.onJoined(this.room);
      return;
    }
    if (message.type === 'players') {
      this._setPlayers(message.players || []);
      return;
    }
    if (message.type === 'start') {
      if (this.room && Number.isInteger(message.seed)) this.room.seed = message.seed;
      this.handlers.onStart && this.handlers.onStart(message.config || {});
      return;
    }
    if (message.type === 'roundEnd') {
      this.endRound();
      this.handlers.onRoundEnd && this.handlers.onRoundEnd(message.winnerTeam);
      return;
    }
    if (message.type === 'state') {
      if (message.playerId === this.room?.playerId) return;
      const avatar = this.remote.get(message.playerId);
      if (!avatar || !this._validState(message.state)) return;
      const wasAlive = avatar.alive;
      avatar.target.set(message.state.x, message.state.y, message.state.z);
      avatar.yaw = message.state.yaw;
      avatar.alive = message.state.alive !== false;
      avatar.group.visible = avatar.alive;
      if (wasAlive && !avatar.alive) this.handlers.onRemoteDeath && this.handlers.onRemoteDeath(avatar);
      return;
    }
    if (message.type === 'botDamage') {
      this.handlers.onBotDamage && this.handlers.onBotDamage(message);
      return;
    }
    if (message.type === 'botState') {
      this.handlers.onBotState && this.handlers.onBotState(message.bots);
      return;
    }
    if (message.type === 'kill') {
      this.handlers.onKill && this.handlers.onKill(message);
      return;
    }
    if (message.type === 'botDown') {
      this.handlers.onBotDown && this.handlers.onBotDown(message);
      return;
    }
    if (message.type === 'ping') {
      // only the host answers pings; it is the relay all clients measure against
      if (this.room && this.room.host && message.from !== this.room.playerId) {
        this._send({ type: 'pong', t: message.t, to: message.from });
      }
      return;
    }
    if (message.type === 'pong') {
      if (Number.isFinite(message.t)) {
        this.pingMs = Math.round(performance.now() - message.t);
        this.handlers.onPing && this.handlers.onPing(this.pingMs);
      }
      return;
    }
    if (message.type === 'playerDamage') {
      this.handlers.onPlayerDamage && this.handlers.onPlayerDamage(message);
    }
  }

  _validState(state) {
    return state && ['x', 'y', 'z', 'yaw'].every((key) => Number.isFinite(state[key]));
  }

  _setPlayers(players) {
    this.players = players;
    const previousHost = this.room && this.room.host;
    const local = players.find((player) => player.id === this.room?.playerId);
    if (local && this.room) {
      this.room.host = local.host;
      this.room.seat = local.seat;
    }
    const ids = new Set(players.filter((player) => player.id !== this.room?.playerId).map((player) => player.id));
    for (const [id, avatar] of this.remote) {
      if (!ids.has(id)) {
        this.scene.remove(avatar.group);
        disposeAvatar(avatar.group);
        this.remote.delete(id);
      }
    }
    if (this.inRound) {
      for (const player of players) {
        if (player.id === this.room?.playerId || this.remote.has(player.id)) continue;
        const group = makeAvatar(player.name, player.operatorId, player.skinId, player.id);
        this.scene.add(group);
        this.remote.set(player.id, {
          id: player.id,
          name: player.name,
          team: player.team,
          group,
          hitMeshes: group.userData.hitMeshes,
          target: new THREE.Vector3(),
          yaw: 0,
          alive: true,
        });
      }
    }
    this.handlers.onPlayers && this.handlers.onPlayers(players);
    if (!previousHost && this.room && this.room.host) this.handlers.onHostTransfer && this.handlers.onHostTransfer();
  }

  beginRound() {
    this.inRound = true;
    this._setPlayers(this.players);
  }

  endRound() {
    this.inRound = false;
    this._clearRemote();
  }

  enemyPlayers() {
    if (!this.room) return [];
    return [...this.remote.values()].filter((player) => player.alive && player.team !== this.room.team);
  }

  enemyHitMeshes() {
    return this.enemyPlayers().flatMap((player) => player.hitMeshes);
  }

  _clearRemote() {
    for (const avatar of this.remote.values()) {
      this.scene.remove(avatar.group);
      disposeAvatar(avatar.group);
    }
    this.remote.clear();
  }

  update(dt, player) {
    if (this.connected && this.room && !this.room.host) {
      this._pingT = (this._pingT || 0) - dt;
      if (this._pingT <= 0) {
        this._pingT = 2;
        this._send({ type: 'ping', t: performance.now(), from: this.room.playerId });
      }
    }
    if (this.inRound && this.connected && player) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0) {
        this.stateTimer = 0.05;
        this._send({
          type: 'state',
          state: {
            x: player.pos.x,
            y: player.pos.y,
            z: player.pos.z,
            yaw: player.yaw,
            hp: player.hp,
            alive: player.alive,
          },
        });
      }
    }
    for (const avatar of this.remote.values()) {
      avatar.group.position.lerp(avatar.target, Math.min(1, dt * 16));
      const dy = ((avatar.yaw - avatar.group.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      avatar.group.rotation.y += dy * Math.min(1, dt * 14);
    }
  }

  reportKill(victimId, killerId, head) {
    if (this.connected && this.inRound) this._send({ type: 'kill', victim: victimId, killer: killerId, head: !!head });
  }

  // Host-only: announce a bot death (from relayed damage or the host's own
  // shots) so every client can render the killfeed line.
  reportBotDown(bot, killerId, killerName, head, melee) {
    if (this.connected && this.inRound && this.room && this.room.host) {
      this._send({ type: 'botDown', botId: bot.id, killerId, killerName, head: !!head, melee: !!melee });
    }
  }

  startRound(config = {}) {
    if (!this.connected || !this.room.host) throw new Error('Only the room host can start the operation.');
    this._send({ type: 'start', config });
  }

  setTeam(team) {
    if (this.connected && (team === 'atk' || team === 'def')) this._send({ type: 'team', team });
  }

  broadcastBotState(bots) {
    if (this.connected && this.room && this.room.host) this._send({ type: 'botState', bots });
  }

  updateProfile(operatorId, skinId) {
    if (this.connected) this._send({ type: 'profile', operatorId, skinId });
  }

  reportBotDamage(bot, damage, head, melee) {
    if (!this.connected || !this.inRound) return;
    this._send({ type: 'botDamage', botId: bot.id, damage, head: !!head, melee: !!melee });
  }

  reportPlayerDamage(targetId, damage, head, melee) {
    if (!this.connected || !this.inRound) return;
    this._send({ type: 'playerDamage', targetId, damage, head: !!head, melee: !!melee });
  }

  completeDefuse() {
    if (!this.connected || !this.inRound || !this.room.team) return;
    this._send({ type: 'defuseComplete', winnerTeam: this.room.team });
  }

  _send(message) {
    if (this.mode === 'p2p') {
      if (!this.connected) return;
      if (this.role === 'host') this.roomHost.handle('self', message);
      else if (this.conn && this.conn.open) this.conn.send(JSON.stringify(message));
      return;
    }
    if (this.connected) this.socket.send(JSON.stringify(message));
  }

  leave() {
    this.closedByUser = true;
    this.inRound = false;
    this._clearRemote();
    this.room = null;
    this.players = [];
    if (this.mode === 'p2p') {
      for (const conn of this.conns.values()) { try { conn.close(); } catch { /* already closed */ } }
      this.conns.clear();
      if (this.peer) { try { this.peer.destroy(); } catch { /* already destroyed */ } }
      this.peer = null;
      this.conn = null;
      this.roomHost = null;
      this.mode = null;
      return;
    }
    if (this.socket && this.socket.readyState < WebSocket.CLOSING) this.socket.close();
    this.socket = null;
  }
}
