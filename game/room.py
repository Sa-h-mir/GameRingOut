"""Authoritative room simulation for RING OUT! and its mini games."""
from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from typing import Any, Optional

from .bot import bot_think
from .constants import *


def _clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def _fit_input(ix: float, iy: float) -> tuple[float, float]:
    ix = 0.0 if not math.isfinite(ix) else _clamp(ix, -1.0, 1.0)
    iy = 0.0 if not math.isfinite(iy) else _clamp(iy, -1.0, 1.0)
    mag = math.hypot(ix, iy)
    if mag > 1.0:
        ix /= mag
        iy /= mag
    if mag < 0.06:
        return 0.0, 0.0
    return ix, iy


@dataclass
class Player:
    id: str
    name: str
    color: str
    is_bot: bool = False
    ws: Any = field(default=None, repr=False)
    crowns: int = 0
    score: float = 0.0

    x: float = 0.0
    y: float = 0.0
    kvx: float = 0.0
    kvy: float = 0.0
    svx: float = 0.0
    svy: float = 0.0
    ix: float = 0.0
    iy: float = 0.0
    fx: float = 1.0
    fy: float = 0.0
    alive: bool = True

    dash_cd: float = 0.0
    dash_t: float = 0.0
    dash_mega: bool = False
    dash_hits: set[str] = field(default_factory=set)
    shield: int = 0
    mega: int = 0
    spawn_shield: float = 0.0
    dash_requested: bool = False
    last_hit_by: Optional[str] = None

    seed: float = 0.0
    aggr: float = 1.0

    def set_input(self, ix: float, iy: float, dash: bool = False) -> None:
        ix, iy = _fit_input(ix, iy)
        self.ix, self.iy = ix, iy
        if dash:
            self.dash_requested = True

    def public_state(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "color": self.color,
            "bot": self.is_bot,
            "crowns": self.crowns,
            "score": int(self.score),
            "x": round(self.x, 1),
            "y": round(self.y, 1),
            "vx": round(self.svx + self.kvx, 1),
            "vy": round(self.svy + self.kvy, 1),
            "fx": round(self.fx, 3),
            "fy": round(self.fy, 3),
            "alive": self.alive,
            "dash_cd": round(max(0.0, self.dash_cd), 2),
            "dash_t": round(max(0.0, self.dash_t), 2),
            "shield": self.shield,
            "mega": self.mega,
            "spawn": round(max(0.0, self.spawn_shield), 2),
        }


@dataclass
class Pickup:
    id: int
    x: float
    y: float
    k: str  # "shield" | "mega" | "star"


class Room:
    def __init__(self, code: str, mode: str, now: float, game: str = "sumo"):
        self.code = code
        self.mode = mode  # "public" | "private"
        self.game = game if game in GAME_RULES else "sumo"
        self._apply_rules()
        self.rng = random.Random()
        self.players: dict[str, Player] = {}
        self.host_id: Optional[str] = None
        self.phase = "waiting"
        self.phase_until = 0.0
        self.round = 0
        self.round_time = 0.0
        self.arena_radius = self.base_radius
        self.shrinking = False
        self.pickups: list[Pickup] = []
        self.pickup_seq = 0
        self.pickup_timer = 0.0
        self.events: list[dict] = []
        self.round_winner: Optional[dict] = None
        self.champion: Optional[dict] = None
        self.last_champion: Optional[dict] = None
        self.layout_rot = self.rng.random() * math.tau
        self.created_at = now
        self.bot_seq = 0
        self.name_seq = 0

        # HOT ZONE
        self.zone: Optional[dict] = None
        self.zone_timer = 0.0
        # METEOR DODGE
        self.hazards: list[dict] = []
        self.hazard_seq = 0
        self.meteor_timer = 0.0
        # HOT BOMB
        self.bomb_holder: Optional[str] = None
        self.bomb_fuse = 0.0
        self.bomb_immune: Optional[str] = None
        self.bomb_immune_t = 0.0

    def _apply_rules(self) -> None:
        rule = GAME_RULES[self.game]
        self.crowns_to_win = int(rule["crowns"])
        self.base_radius = float(rule["radius"])
        self.max_round_time = float(rule["round_time"])
        self.target = int(rule["target"])

    # ---- roster helpers -------------------------------------------------
    @property
    def humans(self) -> list[Player]:
        return [p for p in self.players.values() if not p.is_bot]

    @property
    def bots(self) -> list[Player]:
        return [p for p in self.players.values() if p.is_bot]

    def has_humans(self) -> bool:
        return any(not p.is_bot for p in self.players.values())

    def add_bot(self) -> Player:
        used_names = {p.name for p in self.players.values()}
        used_colors = {p.color for p in self.players.values()}
        free_names = [n for n in BOT_NAMES if n not in used_names]
        if free_names:
            name = self.rng.choice(free_names)
        else:
            self.name_seq += 1
            name = f"Bot {self.name_seq}"
        free_colors = [c for c in COLORS if c not in used_colors]
        if free_colors:
            color = self.rng.choice(free_colors)
        else:
            color = self.rng.choice(COLORS)
        self.bot_seq += 1
        bot = Player(
            id=f"bot-{self.code}-{self.bot_seq}",
            name=name,
            color=color,
            is_bot=True,
            seed=self.rng.random() * math.tau,
            aggr=0.75 + self.rng.random() * 0.5,
        )
        self.players[bot.id] = bot
        return bot

    def _kick_bot(self) -> bool:
        bots = self.bots
        if not bots:
            return False
        dead = [b for b in bots if not b.alive]
        victim = self.rng.choice(dead) if dead else self.rng.choice(bots)
        self.players.pop(victim.id, None)
        return True

    def sync_public_roster(self) -> None:
        if self.mode != "public":
            return
        humans = len(self.humans)
        target = max(0, min(PUBLIC_TARGET, MAX_PLAYERS) - humans)
        while len(self.bots) > target:
            self.players.pop(self.bots[-1].id, None)
        while len(self.bots) < target and humans + len(self.bots) < MAX_PLAYERS:
            self.add_bot()

    def layout_roster(self, alive: bool = True) -> None:
        players = list(self.players.values())
        n = len(players)
        if n == 0:
            return
        rot = self.layout_rot
        ring_r = min(140.0, self.base_radius * 0.42)
        for i, p in enumerate(players):
            a = rot + i * math.tau / n
            p.x, p.y = math.cos(a) * ring_r, math.sin(a) * ring_r
            p.kvx = p.kvy = p.svx = p.svy = 0.0
            p.ix = p.iy = 0.0
            p.fx, p.fy = -math.cos(a), -math.sin(a)
            p.alive = alive
            p.score = 0.0
            p.dash_cd = 0.0
            p.dash_t = 0.0
            p.dash_mega = False
            p.dash_hits.clear()
            p.shield = 0
            p.mega = 0
            p.spawn_shield = 0.0
            p.dash_requested = False
            p.last_hit_by = None

    # ---- phase transitions ---------------------------------------------
    def prepare_round(self, now: float) -> None:
        self.layout_rot = self.rng.random() * math.tau
        self.pickups = []
        self.pickup_seq = 0
        self.pickup_timer = PICKUP_DELAY
        self.round_time = 0.0
        self.arena_radius = self.base_radius
        self.shrinking = False
        self.hazards = []
        self.hazard_seq = 0
        self.meteor_timer = METEOR_FIRST_DELAY
        self.zone = None
        self.zone_timer = 0.0
        self.bomb_holder = None
        self.bomb_fuse = 0.0
        self.bomb_immune = None
        self.bomb_immune_t = 0.0
        self.layout_roster(alive=True)

        if self.game == "sumo":
            # One of each pickup at the start.
            rr = self.arena_radius * 0.48
            for kind, ang in (("shield", self.layout_rot + 0.85), ("mega", self.layout_rot + math.pi + 0.55)):
                self.pickup_seq += 1
                self.pickups.append(Pickup(self.pickup_seq, math.cos(ang) * rr, math.sin(ang) * rr, kind))
        elif self.game == "hunt":
            self.pickup_timer = 0.0
            for _ in range(HUNT_STARS_ON_FIELD):
                self._spawn_star()
        elif self.game == "zone":
            self.zone = {"x": 0.0, "y": 0.0, "r": ZONE_RADIUS}
            self.zone_timer = ZONE_MOVE_EVERY
        elif self.game == "bomb":
            self._assign_bomb(BOMB_FUSE)

    def start_match(self, now: float) -> None:
        if self.mode == "public":
            self.sync_public_roster()
        self.round = 1
        self.round_winner = None
        self.champion = None
        self.last_champion = None
        for p in self.players.values():
            p.crowns = 0
        self.events = []
        self.prepare_round(now)
        self.phase = "countdown"
        self.phase_until = now + COUNTDOWN_TIME

    def start_round(self, now: float) -> None:
        self.phase = "playing"
        self.phase_until = 0.0
        self.round_time = 0.0
        for p in self.players.values():
            p.alive = True
            p.dash_cd = 0.0
            p.dash_t = 0.0
            p.spawn_shield = SPAWN_SHIELD_TIME
            p.dash_requested = False
        if self.game == "bomb" and self.bomb_holder is None:
            self._assign_bomb(BOMB_FUSE)

    def to_waiting(self) -> None:
        self.phase = "waiting"
        self.phase_until = 0.0
        self.round_winner = None
        self.champion = None
        self.pickups = []
        self.shrinking = False
        self.arena_radius = self.base_radius
        self.round_time = 0.0
        self.round = 0
        self.hazards = []
        self.meteor_timer = 0.0
        self.zone = None
        self.zone_timer = 0.0
        self.bomb_holder = None
        self.bomb_fuse = 0.0
        self.bomb_immune = None
        self.bomb_immune_t = 0.0
        for p in self.players.values():
            p.crowns = 0
            p.score = 0.0
        self.events = []
        self.layout_rot = self.rng.random() * math.tau
        self.layout_roster(alive=True)

    def set_game(self, game: str) -> bool:
        """Change the mini game while the room is in the lobby."""
        if game not in GAME_RULES:
            return False
        if game == self.game:
            return True
        self.game = game
        self._apply_rules()
        self.to_waiting()
        return True

    def start_private_match(self, now: float) -> None:
        if len(self.players) < 2:
            while len(self.players) < 4 and len(self.players) < MAX_PLAYERS:
                self.add_bot()
        self.start_match(now)

    # ---- joining / leaving ---------------------------------------------
    def join_human(self, p: Player, now: float) -> None:
        self.players[p.id] = p
        if self.host_id is None:
            self.host_id = p.id
        if len(self.players) > MAX_PLAYERS:
            self._kick_bot()
        p.crowns = 0
        p.score = 0.0
        if self.phase == "waiting":
            self.layout_roster(alive=True)
        elif self.phase == "countdown":
            self.layout_roster(alive=True)
        elif self.phase == "playing":
            self._spawn_live(p)
        else:  # round_over / match_over: wait for the next round
            p.alive = False
            p.x = p.y = 0.0
            p.ix = p.iy = 0.0
            p.kvx = p.kvy = p.svx = p.svy = 0.0

    def _spawn_live(self, p: Player) -> None:
        r = min(self.arena_radius * 0.5, 150.0)
        best = (0.0, 0.0)
        for _ in range(28):
            a = self.rng.random() * math.tau
            x, y = math.cos(a) * r, math.sin(a) * r
            best = (x, y)
            far_players = all(
                math.hypot(o.x - x, o.y - y) > 78.0
                for o in self.players.values()
                if o is not p and o.alive
            )
            far_hazards = all(
                math.hypot(h["x"] - x, h["y"] - y) > h["r"] + 26.0
                for h in self.hazards
            )
            if far_players and far_hazards:
                break
        p.x, p.y = best
        p.kvx = p.kvy = p.svx = p.svy = 0.0
        p.ix = p.iy = 0.0
        d = math.hypot(p.x, p.y) or 1.0
        p.fx, p.fy = -p.x / d, -p.y / d
        p.alive = True
        p.score = 0.0
        p.dash_cd = 0.0
        p.dash_t = 0.0
        p.dash_mega = False
        p.dash_hits.clear()
        p.shield = 0
        p.mega = 0
        p.spawn_shield = LIVE_SPAWN_SHIELD_TIME
        p.dash_requested = False
        p.last_hit_by = None
        self.events.append({
            "e": "join", "id": p.id, "x": round(p.x, 1), "y": round(p.y, 1), "color": p.color,
        })

    def remove_player(self, pid: str, now: float) -> None:
        p = self.players.pop(pid, None)
        if p is None:
            return
        if self.host_id == pid:
            humans = self.humans
            self.host_id = humans[0].id if humans else None
        if not self.has_humans():
            return
        if self.phase == "playing" and p.alive:
            if self.game == "bomb" and self.bomb_holder == pid:
                self.bomb_holder = None
            alive = [x for x in self.players.values() if x.alive]
            if len(alive) <= 1:
                self.end_round(alive[0] if alive else None, now, "last")
            elif self.game == "bomb" and self.bomb_holder is None:
                self._assign_bomb(BOMB_FUSE)
        elif self.phase == "waiting":
            self.layout_roster(alive=True)
        elif self.phase == "countdown":
            self.layout_roster(alive=True)

    # ---- simulation -----------------------------------------------------
    def tick(self, now: float, dt: float) -> None:
        if self.phase == "countdown":
            if now >= self.phase_until:
                self.start_round(now)
            return
        if self.phase == "playing":
            self._tick_playing(now, dt)
            return
        if self.phase == "round_over":
            if now >= self.phase_until:
                self.round += 1
                self.round_winner = None
                self.prepare_round(now)
                self.phase = "countdown"
                self.phase_until = now + COUNTDOWN_TIME
            return
        if self.phase == "match_over":
            if now >= self.phase_until:
                if self.mode == "public":
                    self.start_match(now)
                else:
                    self.to_waiting()
            return

    def _tick_playing(self, now: float, dt: float) -> None:
        self.round_time += dt
        if self.game == "sumo":
            if not self.shrinking and self.round_time >= SHRINK_DELAY:
                self.shrinking = True
                self.events.append({"e": "shrink"})
            if self.shrinking and self.arena_radius > ARENA_MIN:
                self.arena_radius = max(ARENA_MIN, self.arena_radius - SHRINK_SPEED * dt)

        if self.game == "bomb" and self.bomb_immune_t > 0.0:
            self.bomb_immune_t = max(0.0, self.bomb_immune_t - dt)
            if self.bomb_immune_t <= 0.0:
                self.bomb_immune = None

        for p in self.players.values():
            if p.is_bot:
                bot_think(self, p, now)

        # Movement and steering.
        for p in self.players.values():
            if not p.alive:
                p.dash_requested = False
                p.dash_t = 0.0
                continue
            if p.dash_cd > 0.0:
                p.dash_cd = max(0.0, p.dash_cd - dt)
            if p.spawn_shield > 0.0:
                p.spawn_shield = max(0.0, p.spawn_shield - dt)
            if p.dash_t > 0.0:
                p.dash_t = max(0.0, p.dash_t - dt)

            ix, iy = _fit_input(p.ix, p.iy)
            mag = math.hypot(ix, iy)
            if mag > 0.12:
                p.fx, p.fy = ix / mag, iy / mag

            target_speed = MOVE_SPEED * (0.45 if p.dash_t > 0.0 else 1.0)
            k = 1.0 - math.exp(-STEER_SNAP * dt)
            p.svx += (ix * target_speed - p.svx) * k
            p.svy += (iy * target_speed - p.svy) * k

            if p.dash_requested:
                p.dash_requested = False
                if p.dash_cd <= 0.0:
                    if mag > 0.15:
                        dx, dy = ix / mag, iy / mag
                    else:
                        dx, dy = p.fx, p.fy
                    mega = p.mega > 0
                    power = MEGA_DASH_POWER if mega else DASH_POWER
                    p.kvx += dx * power
                    p.kvy += dy * power
                    p.fx, p.fy = dx, dy
                    p.dash_t = DASH_TIME
                    p.dash_mega = mega
                    p.dash_hits.clear()
                    p.dash_cd = DASH_COOLDOWN
                    if mega:
                        p.mega = 0
                    self.events.append({
                        "e": "dash", "id": p.id, "x": round(p.x, 1), "y": round(p.y, 1),
                        "dx": round(dx, 2), "dy": round(dy, 2), "mega": mega, "color": p.color,
                    })

            decay = math.exp(-KNOCK_DRAG * dt)
            p.kvx *= decay
            p.kvy *= decay
            p.x += (p.kvx + p.svx) * dt
            p.y += (p.kvy + p.svy) * dt

        # Body collisions and dash hits.
        alive = [p for p in self.players.values() if p.alive]
        min_d = PLAYER_RADIUS * 2.0
        for i in range(len(alive)):
            a = alive[i]
            for j in range(i + 1, len(alive)):
                b = alive[j]
                dx, dy = b.x - a.x, b.y - a.y
                d2 = dx * dx + dy * dy
                if d2 >= min_d * min_d:
                    continue
                if d2 < 1e-6:
                    nx, ny, d = 1.0, 0.0, 0.0
                else:
                    d = math.sqrt(d2)
                    nx, ny = dx / d, dy / d
                overlap = min_d - d
                a.x -= nx * overlap * 0.5
                a.y -= ny * overlap * 0.5
                b.x += nx * overlap * 0.5
                b.y += ny * overlap * 0.5
                rvx = (b.kvx + b.svx) - (a.kvx + a.svx)
                rvy = (b.kvy + b.svy) - (a.kvy + a.svy)
                vn = rvx * nx + rvy * ny
                if vn < 0.0:
                    imp = -(1.0 + COLLISION_REST) * vn * 0.5
                    a.kvx -= nx * imp
                    a.kvy -= ny * imp
                    b.kvx += nx * imp
                    b.kvy += ny * imp
                if a.dash_t > 0.0 and b.id not in a.dash_hits:
                    self._dash_hit(a, b, nx, ny)
                if b.dash_t > 0.0 and a.id not in b.dash_hits:
                    self._dash_hit(b, a, -nx, -ny)

        # Closed pens for games where only the game goal can remove a blob.
        open_ring = self.game in ("sumo", "bomb")
        if not open_ring:
            limit = self.arena_radius - PLAYER_RADIUS - 2.0
            for p in alive:
                if not p.alive:
                    continue
                d = math.hypot(p.x, p.y)
                if d <= limit or d < 1e-6:
                    continue
                nx, ny = p.x / d, p.y / d
                p.x, p.y = nx * limit, ny * limit
                vn = (p.kvx + p.svx) * nx + (p.kvy + p.svy) * ny
                if vn > 0.0:
                    p.kvx -= nx * vn
                    p.kvy -= ny * vn
                    p.svx *= 0.35
                    p.svy *= 0.35
                    p.kvx *= 0.65
                    p.kvy *= 0.65

        # Ring-outs (RING OUT! and HOT BOMB only).
        if open_ring:
            out_limit = self.arena_radius + OUT_PAD
            for p in alive:
                if not p.alive:
                    continue
                d = math.hypot(p.x, p.y)
                if d > out_limit:
                    er = self.arena_radius + 12.0
                    ex, ey = (p.x / d * er, p.y / d * er) if d > 1e-6 else (p.x, p.y)
                    self._eliminate(p, "ring", ex, ey, by=p.last_hit_by)

        # Mini-game specific rules.
        if self.game == "sumo":
            self._tick_pickups(dt)
        elif self.game == "hunt":
            self._tick_hunt(dt)
        elif self.game == "zone":
            self._tick_zone(dt)
        elif self.game == "meteor":
            self._tick_meteor(dt)
        elif self.game == "bomb":
            self._tick_bomb(dt)

        remaining = [p for p in self.players.values() if p.alive]

        # Score goals for CROWN RUSH and HOT ZONE.
        if self.game in ("hunt", "zone"):
            if not remaining:
                self.end_round(None, now, "last")
                return
            best = max(remaining, key=lambda p: p.score)
            if best.score >= self.target:
                self.end_round(best, now, "target")
                return
            if len(remaining) == 1:
                self.end_round(remaining[0], now, "last")
                return

        # Last blob standing for the elimination games.
        if self.game in ("sumo", "meteor", "bomb"):
            if len(remaining) <= 1:
                self.end_round(remaining[0] if remaining else None, now, "last")
                return

        # Time limit.
        if self.round_time >= self.max_round_time:
            if self.game in ("hunt", "zone"):
                if not remaining:
                    winner = None
                else:
                    best = max(remaining, key=lambda p: (p.score, -(p.x * p.x + p.y * p.y)))
                    winner = best if best.score > 0.0 else None
            else:
                winner = min(remaining, key=lambda p: p.x * p.x + p.y * p.y) if remaining else None
            self.end_round(winner, now, "timeout")

    def _eliminate(self, p: Player, cause: str, ex: float, ey: float, by: Optional[str] = None) -> None:
        if not p.alive:
            return
        p.alive = False
        p.kvx = p.kvy = p.svx = p.svy = 0.0
        p.dash_t = 0.0
        p.dash_requested = False
        if by is None and cause == "ring":
            by = p.last_hit_by
        self.events.append({
            "e": "ko", "id": p.id, "name": p.name, "color": p.color,
            "x": round(ex, 1), "y": round(ey, 1), "by": by, "cause": cause,
        })

    def _dash_hit(self, attacker: Player, victim: Player, nx: float, ny: float) -> None:
        if self.game == "meteor":
            return
        if victim.spawn_shield > 0.0:
            return
        attacker.dash_hits.add(victim.id)
        mx, my = (attacker.x + victim.x) * 0.5, (attacker.y + victim.y) * 0.5
        if victim.shield > 0:
            victim.shield = 0
            victim.kvx += nx * SHIELD_PUSH
            victim.kvy += ny * SHIELD_PUSH
            attacker.kvx -= nx * 140.0
            attacker.kvy -= ny * 140.0
            self.events.append({
                "e": "block", "x": round(mx, 1), "y": round(my, 1),
                "id": victim.id, "by": attacker.id,
            })
            return
        mega = attacker.dash_mega
        if self.game == "bomb":
            # A pass should tag a rival, not launch them out of the ring.
            bonus = BOMB_HIT_PUSH
            recoil = 80.0
        else:
            bonus = MEGA_DASH_BONUS if mega else DASH_BONUS
            recoil = 110.0 if mega else 170.0
        victim.kvx += nx * bonus
        victim.kvy += ny * bonus
        attacker.kvx -= nx * recoil
        attacker.kvy -= ny * recoil
        victim.last_hit_by = attacker.id
        self.events.append({
            "e": "hit", "x": round(mx, 1), "y": round(my, 1), "mega": mega,
            "by": attacker.id, "id": victim.id,
        })

        if self.game == "hunt":
            # A dash steals one star from the victim.
            if victim.score >= 1.0 and attacker.score < self.target:
                victim.score -= 1.0
                attacker.score = min(float(self.target), attacker.score + 1.0)
                self.events.append({
                    "e": "steal", "x": round(mx, 1), "y": round(my, 1),
                    "by": attacker.id, "id": victim.id,
                    "byName": attacker.name, "name": victim.name,
                })
        elif self.game == "bomb":
            if self.bomb_holder == attacker.id and victim.id != self.bomb_immune:
                self.bomb_holder = victim.id
                self.bomb_fuse = min(BOMB_FUSE, self.bomb_fuse + BOMB_PASS_BONUS)
                self.bomb_immune = attacker.id
                self.bomb_immune_t = BOMB_IMMUNE
                self.events.append({
                    "e": "bomb_pass", "x": round(mx, 1), "y": round(my, 1),
                    "from": attacker.id, "to": victim.id,
                    "fromName": attacker.name, "toName": victim.name,
                })

    # ---- RING OUT! pickups ----------------------------------------------
    def _tick_pickups(self, dt: float) -> None:
        R = self.arena_radius
        # Drop pickups that the shrinking ring has passed.
        self.pickups = [pk for pk in self.pickups if math.hypot(pk.x, pk.y) <= R - 16.0]

        self.pickup_timer = max(0.0, self.pickup_timer - dt)
        if self.pickup_timer <= 0.0 and len(self.pickups) < 2 and R > ARENA_MIN + 14.0:
            self._spawn_pickup()

        rad = PLAYER_RADIUS + PICKUP_RADIUS + 2.0
        for p in self.players.values():
            if not p.alive:
                continue
            for pk in list(self.pickups):
                if pk not in self.pickups:
                    continue
                if (pk.k == "shield" and p.shield > 0) or (pk.k == "mega" and p.mega > 0):
                    continue
                if math.hypot(p.x - pk.x, p.y - pk.y) > rad:
                    continue
                self.pickups.remove(pk)
                if pk.k == "shield":
                    p.shield = 1
                else:
                    p.mega = 1
                self.events.append({
                    "e": "pickup", "id": p.id, "k": pk.k,
                    "x": round(pk.x, 1), "y": round(pk.y, 1),
                })
                self.pickup_timer = max(self.pickup_timer, PICKUP_DELAY)

    def _spawn_pickup(self) -> None:
        R = self.arena_radius
        if len(self.pickups) == 1:
            kind = "mega" if self.pickups[0].k == "shield" else "shield"
        else:
            kind = self.rng.choice(["shield", "mega"])
        alive = [p for p in self.players.values() if p.alive]
        for _ in range(18):
            ang = self.rng.random() * math.tau
            rr = self.rng.uniform(0.24, 0.68) * R
            rr = min(rr, max(30.0, R - 40.0))
            x, y = math.cos(ang) * rr, math.sin(ang) * rr
            if any(math.hypot(p.x - x, p.y - y) < 72.0 for p in alive):
                continue
            if any(math.hypot(pk.x - x, pk.y - y) < 68.0 for pk in self.pickups):
                continue
            self.pickup_seq += 1
            self.pickups.append(Pickup(self.pickup_seq, x, y, kind))
            self.pickup_timer = PICKUP_DELAY
            return
        self.pickup_timer = 1.2

    # ---- CROWN RUSH -----------------------------------------------------
    def _spawn_star(self) -> bool:
        R = self.arena_radius
        alive = [p for p in self.players.values() if p.alive]
        for _ in range(30):
            ang = self.rng.random() * math.tau
            rr = math.sqrt(self.rng.random()) * max(20.0, R - 52.0)
            x, y = math.cos(ang) * rr, math.sin(ang) * rr
            if any(math.hypot(p.x - x, p.y - y) < 60.0 for p in alive):
                continue
            if any(math.hypot(pk.x - x, pk.y - y) < 56.0 for pk in self.pickups):
                continue
            self.pickup_seq += 1
            self.pickups.append(Pickup(self.pickup_seq, round(x, 1), round(y, 1), "star"))
            return True
        ang = self.rng.random() * math.tau
        rr = self.rng.uniform(0.25, 0.7) * R
        self.pickup_seq += 1
        self.pickups.append(Pickup(self.pickup_seq, round(math.cos(ang) * rr, 1), round(math.sin(ang) * rr, 1), "star"))
        return True

    def _tick_hunt(self, dt: float) -> None:
        stars = [pk for pk in self.pickups if pk.k == "star"]
        if len(stars) < HUNT_STARS_ON_FIELD:
            self.pickup_timer = max(0.0, self.pickup_timer - dt)
            if self.pickup_timer <= 0.0:
                self._spawn_star()
                self.pickup_timer = HUNT_SPAWN_DELAY

        rad = PLAYER_RADIUS + HUNT_STAR_RADIUS + 3.0
        for p in self.players.values():
            if not p.alive:
                continue
            for pk in list(self.pickups):
                if pk not in self.pickups:
                    continue
                if pk.k != "star":
                    continue
                if math.hypot(p.x - pk.x, p.y - pk.y) > rad:
                    continue
                self.pickups.remove(pk)
                p.score += 1.0
                self.events.append({
                    "e": "pickup", "id": p.id, "k": "star",
                    "x": round(pk.x, 1), "y": round(pk.y, 1),
                })
        if len([pk for pk in self.pickups if pk.k == "star"]) < HUNT_STARS_ON_FIELD and self.pickup_timer <= 0.0:
            self.pickup_timer = HUNT_SPAWN_DELAY

    # ---- HOT ZONE -------------------------------------------------------
    def _move_zone(self) -> None:
        old = self.zone
        lim = max(40.0, self.base_radius - ZONE_RADIUS - 54.0)
        x, y = 0.0, 0.0
        for _ in range(36):
            ang = self.rng.random() * math.tau
            rr = self.rng.uniform(0.2, 1.0) * lim
            x, y = math.cos(ang) * rr, math.sin(ang) * rr
            if old is None or math.hypot(x - old["x"], y - old["y"]) > 120.0:
                break
        self.zone = {"x": round(x, 1), "y": round(y, 1), "r": ZONE_RADIUS}
        self.zone_timer = ZONE_MOVE_EVERY
        self.events.append({"e": "zone_move", "x": round(x, 1), "y": round(y, 1)})

    def _tick_zone(self, dt: float) -> None:
        if self.zone is None:
            self.zone = {"x": 0.0, "y": 0.0, "r": ZONE_RADIUS}
            self.zone_timer = ZONE_MOVE_EVERY
        self.zone_timer = max(0.0, self.zone_timer - dt)
        if self.zone_timer <= 0.0:
            self._move_zone()
        z = self.zone
        inside = [
            p for p in self.players.values()
            if p.alive and math.hypot(p.x - z["x"], p.y - z["y"]) <= z["r"] - 4.0
        ]
        if len(inside) == 1:
            inside[0].score += ZONE_RATE * dt

    # ---- METEOR DODGE ---------------------------------------------------
    def _spawn_meteors(self) -> None:
        alive = [p for p in self.players.values() if p.alive]
        if not alive:
            return
        count = 1
        if len(alive) >= 2 and self.round_time >= 4.0:
            count += 1
        if len(alive) >= 4 and self.round_time >= 12.0:
            count += 1
        count = min(count, max(1, 6 - len(self.hazards)))
        R = self.arena_radius
        for _ in range(count):
            x, y = 0.0, 0.0
            track: Optional[str] = None
            lim = R - 36.0
            for _ in range(28):
                track = None
                if self.rng.random() < 0.6:
                    tgt = self.rng.choice(alive)
                    track = tgt.id
                    ang = self.rng.random() * math.tau
                    off = self.rng.uniform(0.0, 22.0)
                    x, y = tgt.x + math.cos(ang) * off, tgt.y + math.sin(ang) * off
                else:
                    ang = self.rng.random() * math.tau
                    rr = math.sqrt(self.rng.random()) * max(20.0, R - 48.0)
                    x, y = math.cos(ang) * rr, math.sin(ang) * rr
                d = math.hypot(x, y)
                if d > lim and d > 1e-6:
                    x, y = x / d * lim, y / d * lim
                if any(math.hypot(h["x"] - x, h["y"] - y) < 100.0 for h in self.hazards):
                    continue
                break
            self.hazard_seq += 1
            self.hazards.append({
                "id": self.hazard_seq, "x": round(x, 1), "y": round(y, 1),
                "r": METEOR_BLAST, "t": METEOR_WARN, "max": METEOR_WARN,
                "track": track, "lock": METEOR_LOCK,
            })
            self.events.append({
                "e": "meteor_spawn", "x": round(x, 1), "y": round(y, 1), "r": METEOR_BLAST,
                "tracking": track is not None,
            })

    def _tick_meteor(self, dt: float) -> None:
        self.meteor_timer -= dt
        if self.meteor_timer <= 0.0:
            self._spawn_meteors()
            self.meteor_timer = max(METEOR_MIN_INTERVAL, 1.25 - self.round_time * 0.026)

        # Homing markers chase their target until the final lock window.
        lim = self.arena_radius - 36.0
        for h in self.hazards:
            lock = h.get("lock", 0.0)
            if h["t"] <= lock:
                continue
            tgt = self.players.get(h.get("track") or "")
            if tgt is None or not tgt.alive:
                continue
            dx, dy = tgt.x - h["x"], tgt.y - h["y"]
            d = math.hypot(dx, dy)
            step = METEOR_TRACK_SPEED * dt
            if d > 1e-6:
                move = min(d, step)
                h["x"] += dx / d * move
                h["y"] += dy / d * move
            hd = math.hypot(h["x"], h["y"])
            if hd > lim and hd > 1e-6:
                h["x"], h["y"] = h["x"] / hd * lim, h["y"] / hd * lim

        keep: list[dict] = []
        for h in self.hazards:
            h["t"] -= dt
            if h["t"] > 0.0:
                keep.append(h)
                continue
            self.events.append({
                "e": "meteor_boom", "x": round(h["x"], 1), "y": round(h["y"], 1), "r": h["r"],
            })
            for p in list(self.players.values()):
                if p.alive and math.hypot(p.x - h["x"], p.y - h["y"]) <= h["r"]:
                    self._eliminate(p, "meteor", p.x, p.y)
        self.hazards = keep

    # ---- HOT BOMB -------------------------------------------------------
    def _assign_bomb(self, fuse: float) -> None:
        alive = [p for p in self.players.values() if p.alive]
        if not alive:
            self.bomb_holder = None
            self.bomb_fuse = 0.0
            return
        choices = [p for p in alive if p.id != self.bomb_immune] or alive
        holder = self.rng.choice(choices)
        self.bomb_holder = holder.id
        self.bomb_fuse = fuse
        self.bomb_immune = None
        self.bomb_immune_t = 0.0

    def _bomb_boom(self, holder: Player) -> None:
        self.events.append({
            "e": "bomb_boom", "x": round(holder.x, 1), "y": round(holder.y, 1), "id": holder.id,
        })
        self._eliminate(holder, "bomb", holder.x, holder.y)
        self.bomb_holder = None
        self.bomb_fuse = 0.0
        self.bomb_immune = None
        self.bomb_immune_t = 0.0

    def _tick_bomb(self, dt: float) -> None:
        alive = [p for p in self.players.values() if p.alive]
        if len(alive) <= 1:
            return
        holder = self.players.get(self.bomb_holder) if self.bomb_holder else None
        if holder is None or not holder.alive:
            self._assign_bomb(BOMB_FUSE)
            return
        self.bomb_fuse -= dt
        if self.bomb_fuse <= 0.0:
            self._bomb_boom(holder)
            if len([p for p in self.players.values() if p.alive]) > 1:
                self._assign_bomb(BOMB_FUSE)

    # ---- round + snapshot ----------------------------------------------
    def end_round(self, winner: Optional[Player], now: float, reason: str) -> None:
        wdict: Optional[dict] = None
        if winner is not None:
            winner.crowns += 1
            wdict = {
                "id": winner.id, "name": winner.name, "color": winner.color,
                "crowns": winner.crowns, "score": int(winner.score),
            }
        champion = bool(winner is not None and winner.crowns >= self.crowns_to_win)
        if champion:
            self.phase = "match_over"
            self.phase_until = now + MATCH_OVER_TIME
            self.champion = wdict
            self.last_champion = wdict
        else:
            self.phase = "round_over"
            self.phase_until = now + ROUND_OVER_TIME
        self.round_winner = wdict
        for p in self.players.values():
            p.ix = p.iy = 0.0
            p.dash_requested = False
        self.events.append({
            "e": "round_end", "winner": wdict, "champion": champion, "reason": reason,
        })

    def state(self, now: float) -> dict:
        timed = self.phase in ("countdown", "round_over", "match_over")
        ends_in = round(max(0.0, self.phase_until - now), 2) if timed else 0.0
        if self.phase == "playing" and self.game == "sumo":
            shrink_in = round(max(0.0, SHRINK_DELAY - self.round_time), 1) if not self.shrinking else 0.0
        else:
            shrink_in = 0.0

        zone_state = None
        if self.game == "zone" and self.zone is not None:
            z = self.zone
            zone_state = {
                "x": round(z["x"], 1), "y": round(z["y"], 1), "r": z["r"],
                "rate": ZONE_RATE,
                "next_in": round(max(0.0, self.zone_timer), 1),
            }

        hazards = []
        if self.game == "meteor":
            hazards = [
                {
                    "id": h["id"], "x": round(h["x"], 1), "y": round(h["y"], 1),
                    "r": h["r"], "t": round(max(0.0, h["t"]), 2), "max": h["max"],
                    "lock": h.get("lock", 0.0),
                    "tracking": h["t"] > h.get("lock", 0.0),
                }
                for h in self.hazards
            ]

        bomb = None
        if self.game == "bomb" and self.bomb_holder:
            bomb = {
                "holder": self.bomb_holder,
                "fuse": round(max(0.0, self.bomb_fuse), 2),
            }

        events = self.events
        self.events = []
        return {
            "t": "state",
            "code": self.code,
            "mode": self.mode,
            "game": self.game,
            "phase": self.phase,
            "ends_in": ends_in,
            "host": self.host_id,
            "round": self.round,
            "target": self.target,
            "crowns_to_win": self.crowns_to_win,
            "round_winner": self.round_winner,
            "champion": self.champion,
            "last_champion": self.last_champion,
            "arena": {
                "r": round(self.arena_radius, 1),
                "shrinking": self.shrinking,
                "shrink_in": shrink_in,
            },
            "zone": zone_state,
            "hazards": hazards,
            "bomb": bomb,
            "pickups": [
                {"id": pk.id, "x": round(pk.x, 1), "y": round(pk.y, 1), "k": pk.k}
                for pk in self.pickups
            ],
            "players": [p.public_state() for p in self.players.values()],
            "events": events,
        }
