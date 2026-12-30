# SIEGE PROTOCOL

A browser tactical FPS inspired by Rainbow Six Siege-style close-quarters operations:
defuser rounds, lean/vault mechanics, drones, gadgets, operators, skins and a credit economy.

**Play online:** https://noahnachtigall.github.io/siege-protocol/

## Playing online (PvP)

- Open the site, click the ⚔ button in the lobby, **Host Room**, and share the six-character room code.
- Friends open the same site, click ⚔, enter the code, and **Join Room**.
- Matches are player-versus-player (up to 4 players). Connections are peer-to-peer (WebRTC),
  so there is no game server to run — the hosting player's browser relays room state.

## Reporting bugs (and earning rewards)

- Click the 🐞 button in the lobby, describe what happened, and submit.
- Your report lands in this repo's issue tracker (labelled `bug-report`) with a unique
  Report ID that your browser remembers.
- If the maintainer labels it `bug-confirmed` you earn **250 CR**; `bug-fixed` pays
  **1,000 CR**. Your game checks automatically when you open the lobby — the reward is
  credited to your profile, once per report.
- "My Reports" in the 🐞 panel shows the status of everything you filed.

## Running locally

```
python server.py
```

then open http://localhost:8000 (the local WebSocket room server is used automatically;
`?net=p2p` forces peer-to-peer, `?net=ws` forces the local server).

## Tech notes

- Plain ES modules + Three.js (CDN import map). No build step required.
- `standalone.html` (built by `build-standalone.ps1`) inlines everything into one file.
- High-quality weapon/operator/map models come from a headless Blender pipeline in `blender/`
  (`build-all.ps1`), exported to `assets-data.js`.
- Online multiplayer: `roomhost.js` is a browser-side port of the room server logic
  (`server.py`); `multiplayer.js` speaks it over WebRTC data channels (PeerJS) or over
  the local WebSocket server.