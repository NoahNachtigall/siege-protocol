// roomhost.js — browser-side room server. This is a faithful JS port of the
// room logic in server.py so that, in online (P2P) mode, the HOSTING player's
// browser becomes the authoritative room server: it assigns seats/teams,
// generates the round seed, validates state/damage messages and relays them.
// The transport (multiplayer.js) injects `deliver(peerId|null, payload)`;
// peerId null = broadcast to everyone, a string = that peer only.

const ROOM_LIMIT = 4;

export class RoomHost {
  constructor(code, deliver) {
    this.code = code;
    this.deliver = deliver; // (peerId|null, payload, exceptId) => void
    this.seed = RoomHost.newSeed();
    this.started = false;
    this.clients = new Map(); // peerId -> {name, operatorId, skinId, team, seat, host}
  }

  static newSeed() {
    return 1 + Math.floor(Math.random() * 0xfffffffe);
  }

  static cleanName(value) {
    const name = String(value == null ? '' : value).replace(/[\p{Cc}<>]/gu, '').trim();
    return name.slice(0, 16) || 'Operator';
  }

  static validId(value) {
    return typeof value === 'string' && /^[a-z0-9-]{1,32}$/.test(value);
  }

  static validState(value) {
    if (!value || typeof value !== 'object') return null;
    const state = {};
    for (const key of ['x', 'y', 'z', 'yaw']) {
      const n = value[key];
      if (typeof n !== 'number' || !Number.isFinite(n) || n <= -10000 || n >= 10000) return null;
      state[key] = n;
    }
    const hp = value.hp;
    state.hp = typeof hp === 'number' && Number.isFinite(hp)
      ? Math.max(0, Math.min(100, Math.trunc(hp)))
      : 100;
    state.alive = value.alive !== false;
    return state;
  }

  playerList() {
    return [...this.clients.entries()].map(([id, p]) => ({
      id,
      name: p.name,
      host: p.host,
      seat: p.seat,
      operatorId: p.operatorId,
      skinId: p.skinId,
      team: p.team,
      choice: p.choice || null,
    }));
  }

  broadcast(payload, exceptId) {
    this.deliver(null, payload, exceptId);
  }

  handle(peerId, message) {
    if (!message || typeof message !== 'object') {
      this.deliver(peerId, { type: 'error', message: 'Invalid message.' });
      return;
    }
    const type = message.type;
    if (type === 'create' || type === 'join') {
      this._join(peerId, message);
      return;
    }
    const peer = this.clients.get(peerId);
    if (!peer) {
      this.deliver(peerId, { type: 'error', message: 'Join a room before sending game updates.' });
      return;
    }
    if (type === 'start') {
      if (!peer.host) {
        this.deliver(peerId, { type: 'error', message: 'Only the host can start the operation.' });
        return;
      }
      const requested = message.config && typeof message.config === 'object' ? message.config : {};
      const hostTeam = requested.team === 'def' ? 'def' : 'atk';
      const bots = !!requested.bots;
      if (this.clients.size < 2 && !bots) {
        this.deliver(peerId, { type: 'error', message: 'At least two players are required — or enable bots to play solo.' });
        return;
      }
      this.started = true;
      this.seed = RoomHost.newSeed();
      const teams = {};
      const other = hostTeam === 'atk' ? 'def' : 'atk';
      let index = 0;
      for (const client of this.clients.values()) {
        client.team = client.choice === 'atk' || client.choice === 'def'
          ? client.choice
          : (index % 2 === 0 ? hostTeam : other);
        index++;
      }
      for (const [id, client] of this.clients) teams[id] = client.team;
      let mapId = String(requested.mapId || 'relay-depot');
      if (!/^[a-z0-9_-]{1,32}$/.test(mapId)) mapId = 'relay-depot';
      this.broadcast({ type: 'players', players: this.playerList() });
      this.broadcast({ type: 'start', seed: this.seed, config: { mapId, teams, bots } });
      return;
    }
    if (type === 'team') {
      if (message.team === 'atk' || message.team === 'def') peer.choice = message.team;
      this.broadcast({ type: 'players', players: this.playerList() });
      return;
    }
    if (type === 'botState') {
      if (Array.isArray(message.bots) && message.bots.length <= 16) {
        this.broadcast({ type: 'botState', bots: message.bots }, peerId);
      }
      return;
    }
    if (type === 'ping') {
      if (!peer.host) {
        const host = [...this.clients.entries()].find(([, c]) => c.host);
        if (host) this.deliver(host[0], { type: 'ping', t: message.t, from: peerId }, peerId);
      }
      return;
    }
    if (type === 'pong') {
      const to = String(message.to || '');
      if (this.clients.has(to)) this.deliver(to, { type: 'pong', t: message.t, to }, peerId);
      return;
    }
    if (type === 'kill') {
      this.broadcast({ type: 'kill', victim: message.victim, killer: message.killer, head: !!message.head }, peerId);
      return;
    }
    if (type === 'botDown') {
      this.broadcast({
        type: 'botDown',
        botId: message.botId,
        killerId: message.killerId,
        killerName: String(message.killerName || '?').slice(0, 24),
        head: !!message.head,
        melee: !!message.melee,
      }, peerId);
      return;
    }
    if (type === 'profile') {
      if (RoomHost.validId(message.operatorId)) peer.operatorId = message.operatorId;
      if (RoomHost.validId(message.skinId)) peer.skinId = message.skinId;
      this.broadcast({ type: 'players', players: this.playerList() });
      return;
    }
    if (type === 'state') {
      const state = RoomHost.validState(message.state);
      if (state) this.broadcast({ type: 'state', playerId: peerId, state }, peerId);
      return;
    }
    if (type === 'playerDamage') {
      const target = this.clients.get(message.targetId);
      const damage = message.damage;
      const validDamage = typeof damage === 'number' && Number.isFinite(damage) && damage > 0 && damage <= 1000;
      if (!this.started || !validDamage || !target || target.team === peer.team) {
        this.deliver(peerId, { type: 'error', message: 'Invalid player damage request.' });
        return;
      }
      this.broadcast({
        type: 'playerDamage',
        attackerId: peerId,
        attackerName: peer.name,
        targetId: message.targetId,
        damage,
        head: !!message.head,
        melee: !!message.melee,
      });
      return;
    }
    if (type === 'defuseComplete') {
      if (!this.started) return;
      if ((peer.team !== 'atk' && peer.team !== 'def') || message.winnerTeam !== peer.team) {
        this.deliver(peerId, { type: 'error', message: 'Only a player on the winning team can complete the defuse.' });
        return;
      }
      this.started = false;
      this.broadcast({ type: 'roundEnd', winnerTeam: message.winnerTeam }, peerId);
      return;
    }
    if (type === 'botDamage') {
      const botId = message.botId;
      const damage = message.damage;
      if (Number.isInteger(botId) && typeof damage === 'number' && damage > 0 && damage <= 1000) {
        this.broadcast({
          type: 'botDamage',
          playerId: peerId,
          playerName: peer.name,
          botId,
          damage,
          head: !!message.head,
          melee: !!message.melee,
        }, peerId);
      }
      return;
    }
    this.deliver(peerId, { type: 'error', message: 'Unsupported room message.' });
  }

  _join(peerId, message) {
    if (this.clients.has(peerId)) {
      this.deliver(peerId, { type: 'error', message: 'This connection is already in a room.' });
      return;
    }
    if (message.type === 'create') {
      // P2P host creates with a pre-chosen code
      if (message.code && message.code !== this.code) {
        this.deliver(peerId, { type: 'error', message: 'Room code mismatch.' });
        return;
      }
    } else {
      const code = String(message.code || '').toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 6);
      if (code !== this.code) {
        this.deliver(peerId, { type: 'error', message: 'That room code was not found. Check the code and try again.' });
        return;
      }
      if (this.started) {
        this.deliver(peerId, { type: 'error', message: 'That operation has already started.' });
        return;
      }
      if (this.clients.size >= ROOM_LIMIT) {
        this.deliver(peerId, { type: 'error', message: 'That room is full (maximum four players).' });
        return;
      }
    }
    const operatorId = String(message.operatorId || '');
    const skinId = String(message.skinId || '');
    const usedSeats = new Set([...this.clients.values()].map((c) => c.seat));
    let seat = -1;
    for (let s = 0; s < ROOM_LIMIT; s++) if (!usedSeats.has(s)) { seat = s; break; }
    this.clients.set(peerId, {
      name: RoomHost.cleanName(message.name),
      operatorId: RoomHost.validId(operatorId) ? operatorId : 'atk-wayfinder',
      skinId: RoomHost.validId(skinId) ? skinId : 'field',
      team: null,
      choice: null,
      seat,
      host: message.type === 'create',
    });
    const peer = this.clients.get(peerId);
    this.deliver(peerId, {
      type: 'welcome',
      code: this.code,
      seed: this.seed,
      host: peer.host,
      seat: peer.seat,
      playerId: peerId,
      players: this.playerList(),
    });
    this.broadcast({ type: 'players', players: this.playerList() });
  }

  leave(peerId) {
    const peer = this.clients.get(peerId);
    if (!peer) return;
    this.clients.delete(peerId);
    if (peer.host) {
      peer.host = false;
      const first = this.clients.values().next().value;
      if (first) first.host = true;
    }
    let seat = 0;
    for (const client of this.clients.values()) client.seat = seat++;
    if (this.clients.size > 0) this.broadcast({ type: 'players', players: this.playerList() });
  }
}