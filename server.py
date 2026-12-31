#!/usr/bin/env python3
"""Serve Siege Protocol and host small room-code co-op sessions on the LAN."""

import argparse
import base64
import hashlib
import json
import math
import os
import random
import re
import socket
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


ROOT = Path(__file__).resolve().parent
ROOM_LIMIT = 4
MAX_MESSAGE = 64 * 1024
ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
rooms = {}
rooms_lock = threading.Lock()


class Room:
    def __init__(self, code):
        self.code = code
        self.seed = random.SystemRandom().randrange(1, 0xFFFFFFFF)
        self.clients = {}
        self.started = False


class Peer:
    def __init__(self, handler):
        self.handler = handler
        self.peer_id = None
        self.name = "Operator"
        self.operator_id = "atk-wayfinder"
        self.skin_id = "field"
        self.team = None
        self.choice = None
        self.room = None
        self.host = False
        self.seat = -1
        self.send_lock = threading.Lock()

    def send(self, payload):
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        if len(body) > MAX_MESSAGE:
            return
        header = bytearray([0x81])
        size = len(body)
        if size < 126:
            header.append(size)
        elif size <= 0xFFFF:
            header.append(126)
            header.extend(size.to_bytes(2, "big"))
        else:
            header.append(127)
            header.extend(size.to_bytes(8, "big"))
        try:
            with self.send_lock:
                self.handler.connection.sendall(header + body)
        except OSError as error:
            if self.handler.connection.fileno() >= 0:
                print(f"Could not send room update to {self.peer_id or 'unjoined client'}: {error}")


def player_list(room):
    return [
        {
            "id": peer.peer_id,
            "name": peer.name,
            "host": peer.host,
            "seat": peer.seat,
            "operatorId": peer.operator_id,
            "skinId": peer.skin_id,
            "team": peer.team,
            "choice": peer.choice,
        }
        for peer in room.clients.values()
    ]


def broadcast(room, payload, exclude=None):
    with rooms_lock:
        recipients = [peer for peer in room.clients.values() if peer is not exclude]
    for peer in recipients:
        peer.send(payload)


def new_code():
    while True:
        code = "".join(random.SystemRandom().choice(ROOM_ALPHABET) for _ in range(6))
        if code not in rooms:
            return code


def clean_name(value):
    name = re.sub(r"[\x00-\x1f\x7f<>]", "", str(value or "")).strip()
    return name[:16] or "Operator"


def valid_state(value):
    if not isinstance(value, dict):
        return None
    state = {}
    for key in ("x", "y", "z", "yaw"):
        number = value.get(key)
        if isinstance(number, bool) or not isinstance(number, (int, float)):
            return None
        try:
            number = float(number)
        except (OverflowError, ValueError):
            return None
        if not math.isfinite(number) or not (-10000 < number < 10000):
            return None
        state[key] = number
    health = value.get("hp", 100)
    if isinstance(health, (int, float)) and not isinstance(health, bool):
        try:
            health = float(health)
        except (OverflowError, ValueError):
            health = 100
        state["hp"] = max(0, min(100, int(health))) if math.isfinite(health) else 100
    else:
        state["hp"] = 100
    state["alive"] = value.get("alive") is not False
    return state


def join_room(peer, message):
    action = message.get("type")
    with rooms_lock:
        if peer.room:
            peer.send({"type": "error", "message": "This connection is already in a room."})
            return
        if action == "create":
            code = new_code()
            room = Room(code)
            rooms[code] = room
        elif action == "join":
            code = re.sub(r"[^A-Z2-9]", "", str(message.get("code", "")).upper())[:6]
            room = rooms.get(code)
            if not room:
                peer.send({"type": "error", "message": "That room code was not found. Check the code and try again."})
                return
            if room.started:
                peer.send({"type": "error", "message": "That operation has already started."})
                return
            if len(room.clients) >= ROOM_LIMIT:
                peer.send({"type": "error", "message": "That room is full (maximum four players)."})
                return
        else:
            peer.send({"type": "error", "message": "Choose host or join to enter a room."})
            return
        peer.name = clean_name(message.get("name"))
        operator_id = str(message.get("operatorId", ""))
        skin_id = str(message.get("skinId", ""))
        peer.operator_id = operator_id if re.fullmatch(r"[a-z0-9-]{1,32}", operator_id) else "atk-wayfinder"
        peer.skin_id = skin_id if re.fullmatch(r"[a-z0-9-]{1,32}", skin_id) else "field"
        peer.peer_id = os.urandom(8).hex()
        peer.room = room
        peer.host = action == "create"
        used_seats = {client.seat for client in room.clients.values()}
        peer.seat = next(seat for seat in range(ROOM_LIMIT) if seat not in used_seats)
        room.clients[peer.peer_id] = peer
        players = player_list(room)
        peer.send({
            "type": "welcome",
            "code": room.code,
            "seed": room.seed,
            "host": peer.host,
            "seat": peer.seat,
            "playerId": peer.peer_id,
            "players": players,
        })
    broadcast(room, {"type": "players", "players": players})


def handle_message(peer, message):
    if not isinstance(message, dict):
        peer.send({"type": "error", "message": "Invalid message."})
        return
    if message.get("type") in ("create", "join"):
        join_room(peer, message)
        return
    room = peer.room
    if not room:
        peer.send({"type": "error", "message": "Join a room before sending game updates."})
        return
    if message.get("type") == "team":
        if message.get("team") in ("atk", "def"):
            peer.choice = message.get("team")
        broadcast(room, {"type": "players", "players": player_list(room)})
        return
    if message.get("type") == "botState":
        bots = message.get("bots")
        if isinstance(bots, list) and len(bots) <= 16:
            broadcast(room, {"type": "botState", "bots": bots}, exclude=peer)
        return
    if message.get("type") == "ping":
        if not peer.host:
            host = next((p for p in room.clients.values() if p.host), None)
            if host is not None:
                host.send({"type": "ping", "t": message.get("t"), "from": peer.peer_id})
        return
    if message.get("type") == "pong":
        to = room.clients.get(str(message.get("to", "")))
        if to is not None:
            to.send({"type": "pong", "t": message.get("t"), "to": message.get("to")})
        return
    if message.get("type") == "kill":
        broadcast(room, {
            "type": "kill",
            "victim": message.get("victim"),
            "killer": message.get("killer"),
            "head": bool(message.get("head")),
        }, exclude=peer)
        return
    if message.get("type") == "botDown":
        broadcast(room, {
            "type": "botDown",
            "botId": message.get("botId"),
            "killerId": message.get("killerId"),
            "killerName": str(message.get("killerName") or "?")[:24],
            "head": bool(message.get("head")),
            "melee": bool(message.get("melee")),
        }, exclude=peer)
        return
    if message.get("type") == "start":
        if not peer.host:
            peer.send({"type": "error", "message": "Only the host can start the operation."})
            return
        requested = message.get("config")
        requested = requested if isinstance(requested, dict) else {}
        host_team = requested.get("team")
        host_team = host_team if host_team in ("atk", "def") else "atk"
        bots = bool(requested.get("bots"))
        with rooms_lock:
            if len(room.clients) < 2 and not bots:
                peer.send({"type": "error", "message": "At least two players are required — or enable bots to play solo."})
                return
            room.started = True
            room.seed = random.SystemRandom().randrange(1, 0xFFFFFFFF)
            teams = {}
            other_team = "def" if host_team == "atk" else "atk"
            for index, client in enumerate(room.clients.values()):
                if client.choice in ("atk", "def"):
                    client.team = client.choice
                else:
                    client.team = host_team if index % 2 == 0 else other_team
                teams[client.peer_id] = client.team
            players = player_list(room)
        map_id = str(requested.get("mapId", "relay-depot"))
        if not re.fullmatch(r"[a-z0-9_-]{1,32}", map_id):
            map_id = "relay-depot"
        config = {"mapId": map_id, "teams": teams, "bots": bots}
        broadcast(room, {"type": "players", "players": players})
        broadcast(room, {"type": "start", "seed": room.seed, "config": config})
    elif message.get("type") == "profile":
        operator_id = str(message.get("operatorId", ""))
        skin_id = str(message.get("skinId", ""))
        with rooms_lock:
            peer.operator_id = operator_id if re.fullmatch(r"[a-z0-9-]{1,32}", operator_id) else peer.operator_id
            peer.skin_id = skin_id if re.fullmatch(r"[a-z0-9-]{1,32}", skin_id) else peer.skin_id
            players = player_list(room)
        broadcast(room, {"type": "players", "players": players})
    elif message.get("type") == "state":
        state = valid_state(message.get("state"))
        if state:
            broadcast(room, {"type": "state", "playerId": peer.peer_id, "state": state}, exclude=peer)
    elif message.get("type") == "playerDamage":
        target_id = message.get("targetId")
        damage = message.get("damage")
        with rooms_lock:
            target = room.clients.get(target_id) if isinstance(target_id, str) else None
            valid_damage = isinstance(damage, (int, float)) and not isinstance(damage, bool)
            valid_damage = valid_damage and 0 < damage <= 1000 and math.isfinite(damage)
            if not room.started or not valid_damage or not target or target.team == peer.team:
                peer.send({"type": "error", "message": "Invalid player damage request."})
                return
            payload = {
                "type": "playerDamage",
                "attackerId": peer.peer_id,
                "attackerName": peer.name,
                "targetId": target.peer_id,
                "damage": damage,
                "head": bool(message.get("head")),
                "melee": bool(message.get("melee")),
            }
        broadcast(room, payload)
    elif message.get("type") == "defuseComplete":
        winner_team = message.get("winnerTeam")
        with rooms_lock:
            if not room.started:
                return
            if peer.team not in ("atk", "def") or winner_team != peer.team:
                peer.send({"type": "error", "message": "Only a player on the winning team can complete the defuse."})
                return
            room.started = False
        broadcast(room, {"type": "roundEnd", "winnerTeam": winner_team}, exclude=peer)
    elif message.get("type") == "botDamage":
        bot_id = message.get("botId")
        damage = message.get("damage")
        if isinstance(bot_id, int) and isinstance(damage, (int, float)) and 0 < damage <= 1000:
            broadcast(room, {
                "type": "botDamage",
                "playerId": peer.peer_id,
                "playerName": peer.name,
                "botId": bot_id,
                "damage": damage,
                "head": bool(message.get("head")),
                "melee": bool(message.get("melee")),
            }, exclude=peer)
    else:
        peer.send({"type": "error", "message": "Unsupported room message."})


def leave_room(peer):
    room = peer.room
    if not room:
        return
    with rooms_lock:
        room.clients.pop(peer.peer_id, None)
        peer.room = None
        if peer.host and room.clients:
            peer.host = False
            next(iter(room.clients.values())).host = True
        for seat, client in enumerate(room.clients.values()):
            client.seat = seat
        players = player_list(room)
        empty = not room.clients
        if empty:
            rooms.pop(room.code, None)
    if not empty:
        broadcast(room, {"type": "players", "players": players})


def read_exact(stream, size):
    data = bytearray()
    while len(data) < size:
        chunk = stream.read(size - len(data))
        if not chunk:
            raise ConnectionError("socket closed")
        data.extend(chunk)
    return bytes(data)


def read_frame(stream):
    first, second = read_exact(stream, 2)
    fin = bool(first & 0x80)
    opcode = first & 0x0F
    masked = bool(second & 0x80)
    size = second & 0x7F
    if not fin or not masked:
        raise ValueError("fragmented and unmasked client frames are not supported")
    if size == 126:
        size = int.from_bytes(read_exact(stream, 2), "big")
    elif size == 127:
        size = int.from_bytes(read_exact(stream, 8), "big")
    if size > MAX_MESSAGE:
        raise ValueError("message too large")
    if opcode >= 0x8 and size > 125:
        raise ValueError("control frame too large")
    mask = read_exact(stream, 4)
    payload = bytearray(read_exact(stream, size))
    for i in range(size):
        payload[i] ^= mask[i % 4]
    return opcode, bytes(payload)


class GameHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        path = urlsplit(self.path).path
        if path != "/multiplayer":
            if path.endswith((".py", ".ps1")):
                self.send_error(404)
                return
            return super().do_GET()
        origin = self.headers.get("Origin", "")
        origin_url = urlsplit(origin)
        request_url = urlsplit("//" + self.headers.get("Host", ""))
        if (
            origin_url.scheme not in ("http", "https")
            or not origin_url.hostname
            or not request_url.hostname
            or origin_url.hostname.casefold() != request_url.hostname.casefold()
        ):
            self.send_error(403, "Cross-origin room connections are not allowed")
            return
        key = self.headers.get("Sec-WebSocket-Key")
        if self.headers.get("Upgrade", "").lower() != "websocket" or not key:
            self.send_error(400, "WebSocket upgrade required")
            return
        accept = base64.b64encode(
            hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        self.connection.sendall(
            ("HTTP/1.1 101 Switching Protocols\r\n"
             "Upgrade: websocket\r\n"
             "Connection: Upgrade\r\n"
             f"Sec-WebSocket-Accept: {accept}\r\n\r\n").encode("ascii")
        )
        peer = Peer(self)
        try:
            while True:
                opcode, payload = read_frame(self.rfile)
                if opcode == 0x8:
                    break
                if opcode == 0x9:
                    self.connection.sendall(bytes([0x8A, len(payload)]) + payload)
                    continue
                if opcode != 0x1:
                    continue
                try:
                    message = json.loads(payload.decode("utf-8"))
                except (UnicodeDecodeError, json.JSONDecodeError):
                    peer.send({"type": "error", "message": "Message must be valid JSON."})
                    continue
                handle_message(peer, message)
        except (ConnectionError, OSError, ValueError):
            pass
        finally:
            leave_room(peer)
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args))


def lan_addresses():
    addresses = set()
    try:
        for entry in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            address = entry[4][0]
            if not address.startswith("127."):
                addresses.add(address)
    except OSError:
        pass
    return sorted(addresses)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="0.0.0.0", help="interface to listen on (default: all local interfaces)")
    parser.add_argument("--port", type=int, default=8000, help="HTTP port (default: 8000)")
    args = parser.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), GameHandler)
    print(f"Siege Protocol is available at http://localhost:{args.port}")
    for address in lan_addresses():
        print(f"LAN players can open http://{address}:{args.port}")
    print("Keep this window open while hosting. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
