# RING OUT!

A fast online party game with five mini games in one neon arena. Move, dash, grab pickups, dodge meteors, and bump your rivals. Each round win gives a crown. Win enough rounds and you take the match.

The game server is written in Python. Players use any modern browser, on desktop or phone.

## Play

1. Open the game URL in a browser.
2. Pick a language at the top of the menu: English, French, Spanish, Russian, Chinese, or Japanese. The game remembers your choice.
3. Pick a name and blob color.
4. Pick a mini game: **RING OUT!**, **CROWN RUSH**, **HOT ZONE**, **METEOR DODGE**, or **HOT BOMB**.
5. Press **QUICK PLAY** to join live players and bots on the same mini game right away.
6. Or press **CREATE ROOM**, share the 4-letter code or invite link, and press **START MATCH** when your friends join. The host can pick a different mini game in the lobby before the match.

Up to 8 players can be in one room. Bots fill empty spots, and friends can join a running match.

### Controls

| Action | Desktop | Phone |
| --- | --- | --- |
| Move | WASD or arrow keys | Left joystick |
| Dash | Space or click | DASH button |

## Mini games

| Mini game | Goal | Round wins to take the match |
| --- | --- | --- |
| **RING OUT!** | Bump rivals off the shrinking ring. Last blob standing wins the round. | 3 crowns |
| **CROWN RUSH** | Grab stars. Dash into a rival to steal one star. First to 5 stars wins the round. | 2 crowns |
| **HOT ZONE** | Stand alone in the glowing hot zone to score. First to 24 points wins the round. | 2 crowns |
| **METEOR DODGE** | Dodge the falling meteors. Last blob standing wins the round. | 2 crowns |
| **HOT BOMB** | Dash into a rival to pass the bomb. When the fuse ends, the holder is out. Last blob standing wins the round. | 2 crowns |

### RING OUT! rules

- Walk into a rival to push them a little. Dash into them to send them flying.
- A blob is out when its center leaves the ring.
- The ring starts shrinking after 7 seconds. Stay near the middle!
- Grab **shield** pickups to block one dash hit.
- Grab **mega dash** pickups to charge a much stronger dash.

### More rules

- **CROWN RUSH:** five stars are always on the field. A dash hit steals one star from the rival. The arena wall stops blobs, so only stars decide the round.
- **HOT ZONE:** the zone moves every 9 seconds. If two or more blobs are inside, nobody scores. Dash rivals out of the zone.
- **METEOR DODGE:** red markers lock in place before a meteor lands. Wait for the lock, then run or dash out of the blast circle. Do not stop moving.
- **HOT BOMB:** passing the bomb adds a little fuse time. The old holder cannot get the bomb back for half a second. Dash hits near the edge can still knock blobs out of the ring.
- Quick Play rooms start a new match of the same mini game automatically. Private rooms return to the lobby, where the host can pick the next mini game.

## Run locally

Needs Python 3.11 or newer.

```bash
python3 -m pip install -r requirements.txt
python3 server.py
```

Open <http://localhost:3000>. To let other people join from the internet, expose port 3000 or deploy the server.

Environment variables:

- `PORT` - HTTP and WebSocket port (default `3000`)
- `HOST` - bind address (default `0.0.0.0`)

## Deploy online

The server needs one persistent Python process with WebSocket support. Rooms live in memory, so run one instance and do not use a serverless platform. `PORT` is read from the environment.

### Docker (Render, Railway, Fly.io, VPS)

```bash
docker build -t ring-out .
docker run -p 3000:3000 ring-out
```

On Render: create a **Web Service** from this repository and pick the **Docker** runtime. Render sets `PORT` for you. Make sure the instance stays at one replica so all players share the same rooms.

On Railway or Fly.io: deploy the included `Dockerfile` and expose the public HTTP port. WebSockets work over the same port as the page.

A `Procfile` is also included for platforms that run Python buildpacks:

```
web: python3 server.py
```

## How it works

- `server.py` serves the static files, handles WebSocket connections, matches Quick Play players, and runs the 60 Hz game loop.
- `game/room.py` is the authoritative room simulation for all five mini games: phases, snapshots at 30 Hz, collisions, knockouts, pickups, zones, meteors, bombs and scoring.
- `game/bot.py` holds the bot behavior for each mini game.
- `game/constants.py` holds the shared tuning values and the rules for each mini game.
- `static/js/config.js` holds the client palette and the list of mini games.
- `static/js/app.js` handles the browser client: WebSocket sync, input, mini game picker, lobby, HUD and overlays.
- `static/js/i18n.js` holds the English, French, Spanish, Russian, Chinese and Japanese text.
- `static/js/render.js` draws the arena, blobs, particles, labels and the animated menu background.
- `static/js/audio.js` makes all sound effects and music with the Web Audio API. No audio files.
- The Bungee and Outfit fonts are bundled locally under the SIL Open Font License.

## Tips

- Dash in the direction of your movement. Stop moving to dash toward where you last faced.
- In RING OUT! and HOT BOMB, do not dash straight toward the edge. It is easy to knock yourself out.
- Save a mega dash for a rival who is close to the edge in RING OUT!, or for the leader in CROWN RUSH.
- A shield absorbs one dash hit. Hold it until someone charges at you.
- In HOT BOMB, dash into a rival as the fuse gets low. You cannot get the bomb back for half a second after a pass.
- In METEOR DODGE, wait for the marker to lock, then run or dash straight out of the red circle.
