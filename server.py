"""RING OUT! - a real-time online sumo brawl.

Run:  python3 server.py
Then open http://localhost:3000
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import secrets
import time
from pathlib import Path
from typing import Optional

from aiohttp import WSMsgType, web

from game.constants import (
    BROADCAST_RATE, CODE_ALPHABET, COLORS, GAME_RULES, MAX_PLAYERS, TICK_RATE,
)
from game.room import Player, Room

ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
log = logging.getLogger("ringout")

ROOMS: dict[str, Room] = {}
_next_num = 0


def now() -> float:
    return time.monotonic()


def clean_name(raw: object) -> str:
    if not isinstance(raw, str):
        return "Blob"
    name = " ".join(raw.split())
    name = "".join(ch for ch in name if ch.isprintable())
    name = name[:14].strip()
    return name or "Blob"


def new_code() -> str:
    for _ in range(200):
        code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(4))
        if code not in ROOMS:
            return code
    raise RuntimeError("No free room codes")


def new_player_id() -> str:
    return "p-" + secrets.token_hex(4)


def make_human(name: str, color_idx: int) -> Player:
    global _next_num
    _next_num += 1
    return Player(
        id=new_player_id(),
        name=name,
        color=COLORS[color_idx % len(COLORS)],
        is_bot=False,
        seed=_next_num * 0.37,
    )


def can_join(room: Room) -> bool:
    humans = len(room.humans)
    if humans >= MAX_PLAYERS:
        return False
    if room.phase == "playing" or room.mode == "public":
        return True
    return len(room.players) < MAX_PLAYERS


def clean_game(raw: object, default: str = "sumo") -> str:
    return raw if isinstance(raw, str) and raw in GAME_RULES else default


def pick_public_room(game: str) -> Optional[Room]:
    candidates = [
        r for r in ROOMS.values()
        if r.mode == "public" and r.game == game and r.has_humans() and can_join(r)
    ]
    if not candidates:
        return None

    def score(r: Room):
        live = 0 if r.phase in ("playing", "countdown", "round_over") else 1
        return (len(r.humans), live, -r.created_at)

    return max(candidates, key=score)


def parse_color(raw: object) -> int:
    try:
        v = int(raw)
    except (TypeError, ValueError):
        return 0
    if 0 <= v < len(COLORS):
        return v
    return 0


# ---- websocket join ------------------------------------------------------

async def ws_join(ws, data: dict):
    mode = data.get("mode")
    name = clean_name(data.get("name"))
    color_idx = parse_color(data.get("color"))
    game = clean_game(data.get("game"))

    if mode == "quick":
        room = pick_public_room(game)
        if room is None:
            code = new_code()
            room = Room(code, "public", now(), game)
            ROOMS[code] = room
            p = make_human(name, color_idx)
            room.join_human(p, now())
            room.start_match(now())
        else:
            p = make_human(name, color_idx)
            room.join_human(p, now())
        return room, p

    if mode == "create":
        code = new_code()
        room = Room(code, "private", now(), game)
        ROOMS[code] = room
        p = make_human(name, color_idx)
        room.join_human(p, now())
        return room, p

    if mode == "join":
        code = str(data.get("code", "")).strip().upper()
        room = ROOMS.get(code)
        if room is None:
            await send(ws, {"t": "error", "code": "NOT_FOUND", "msg": "We couldn't find that room. Check the code."})
            return None
        if not can_join(room):
            await send(ws, {"t": "error", "code": "FULL", "msg": "That room is full. Try another code or Quick Play."})
            return None
        p = make_human(name, color_idx)
        room.join_human(p, now())
        return room, p

    await send(ws, {"t": "error", "code": "BAD_MODE", "msg": "Unknown join mode."})
    return None


async def send(ws, payload: dict) -> None:
    if ws.closed:
        return
    try:
        await ws.send_str(json.dumps(payload, separators=(",", ":")))
    except Exception:
        pass


async def broadcast_room(room: Room, payload: str) -> None:
    targets = [p.ws for p in room.players.values() if not p.is_bot and p.ws is not None and not p.ws.closed]
    if not targets:
        return
    await asyncio.gather(*(safe_send_str(ws, payload) for ws in targets), return_exceptions=True)


async def safe_send_str(ws, payload: str) -> None:
    try:
        await ws.send_str(payload)
    except Exception:
        pass


def remove_player(room: Room, p: Player) -> None:
    room.remove_player(p.id, now())
    if not room.has_humans():
        ROOMS.pop(room.code, None)


# ---- websocket endpoint --------------------------------------------------

async def websocket_handler(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(heartbeat=20.0, max_msg_size=4096)
    await ws.prepare(request)

    session: Optional[tuple[Room, Player]] = None
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                if msg.type in (WSMsgType.CLOSE, WSMsgType.CLOSED, WSMsgType.ERROR):
                    break
                continue
            try:
                data = json.loads(msg.data)
            except (ValueError, TypeError):
                continue
            if not isinstance(data, dict):
                continue
            t = data.get("t")

            if session is None:
                if t == "join":
                    joined = await ws_join(ws, data)
                    if joined is not None:
                        room, player = joined
                        player.ws = ws
                        session = (room, player)
                        await send(ws, {
                            "t": "welcome",
                            "id": player.id,
                            "code": room.code,
                            "mode": room.mode,
                            "game": room.game,
                        })
                elif t == "ping":
                    await send(ws, {"t": "pong", "c": data.get("c")})
                continue

            room, player = session

            if t == "input":
                if room.players.get(player.id) is player:
                    dash = data.get("dash") is True
                    try:
                        ix = float(data.get("mx", 0.0))
                        iy = float(data.get("my", 0.0))
                    except (TypeError, ValueError):
                        ix = iy = 0.0
                    player.set_input(ix, iy, dash)
            elif t == "set_game":
                if (
                    room.mode == "private"
                    and room.host_id == player.id
                    and room.phase == "waiting"
                ):
                    raw_game = data.get("game")
                    if isinstance(raw_game, str) and raw_game in GAME_RULES:
                        room.set_game(raw_game)
            elif t == "start":
                if (
                    room.mode == "private"
                    and room.host_id == player.id
                    and room.phase == "waiting"
                ):
                    room.start_private_match(now())
            elif t == "add_bot":
                if (
                    room.mode == "private"
                    and room.host_id == player.id
                    and room.phase == "waiting"
                    and len(room.players) < MAX_PLAYERS
                ):
                    room.add_bot()
                    room.layout_roster(alive=True)
            elif t == "remove_bot":
                if (
                    room.mode == "private"
                    and room.host_id == player.id
                    and room.phase == "waiting"
                    and room.bots
                ):
                    room.players.pop(room.bots[-1].id, None)
                    room.layout_roster(alive=True)
            elif t == "ping":
                await send(ws, {"t": "pong", "c": data.get("c")})
            elif t == "leave":
                break
    except asyncio.CancelledError:
        raise
    except Exception:
        log.exception("WebSocket handler error")
    finally:
        if session is not None:
            room, player = session
            player.ws = None
            remove_player(room, player)
        if not ws.closed:
            await ws.close()
    return ws


# ---- HTTP endpoints ------------------------------------------------------

async def index(request: web.Request) -> web.FileResponse:
    return web.FileResponse(
        STATIC_DIR / "index.html",
        headers={"Cache-Control": "no-cache"},
    )


async def healthz(request: web.Request) -> web.Response:
    return web.json_response({
        "ok": True,
        "rooms": len(ROOMS),
        "players": sum(len(r.humans) for r in ROOMS.values()),
    })


async def game_loop(app: web.Application) -> None:
    tick = 1.0 / TICK_RATE
    every = max(1, TICK_RATE // BROADCAST_RATE)
    next_tick = now()
    frame = 0
    try:
        while True:
            start = now()
            frame += 1
            for room in list(ROOMS.values()):
                try:
                    room.tick(start, tick)
                except Exception:
                    log.exception("Room tick failed for %s", room.code)
            if frame % every == 0:
                for room in list(ROOMS.values()):
                    if not room.has_humans():
                        ROOMS.pop(room.code, None)
                        continue
                    try:
                        payload = json.dumps(room.state(start), separators=(",", ":"))
                    except Exception:
                        log.exception("State build failed for %s", room.code)
                        continue
                    await broadcast_room(room, payload)
            next_tick += tick
            delay = next_tick - now()
            if delay < -0.1:
                next_tick = now()
                delay = 0.0
            await asyncio.sleep(max(0.0, delay))
    except asyncio.CancelledError:
        pass


async def on_startup(app: web.Application) -> None:
    app["loop_task"] = asyncio.create_task(game_loop(app))


async def on_cleanup(app: web.Application) -> None:
    task = app.get("loop_task")
    if task is not None:
        task.cancel()
        try:
            await task
        except (asyncio.CancelledError, Exception):
            pass


@web.middleware
async def static_cache_middleware(request: web.Request, handler):
    response = await handler(request)
    if request.path.startswith("/static/"):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


def create_app() -> web.Application:
    app = web.Application(middlewares=[static_cache_middleware])
    app.router.add_get("/", index)
    app.router.add_get("/ws", websocket_handler)
    app.router.add_get("/healthz", healthz)
    app.router.add_static("/static/", STATIC_DIR, show_index=False)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    return app


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    port = int(os.environ.get("PORT", "3000"))
    host = os.environ.get("HOST", "0.0.0.0")
    log.info("RING OUT! server on http://%s:%s", host, port)
    web.run_app(create_app(), host=host, port=port, print=None)
