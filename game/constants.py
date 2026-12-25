"""Shared game rules. Keep COLORS and GAME_IDS in sync with static/js/config.js."""

TICK_RATE = 60
BROADCAST_RATE = 30

MAX_PLAYERS = 8
PUBLIC_TARGET = 6
CROWNS_TO_WIN = 3

GAME_IDS = ("sumo", "hunt", "zone", "meteor", "bomb")

ARENA_START = 380.0
ARENA_MIN = 135.0
SHRINK_DELAY = 7.0
SHRINK_SPEED = 9.0
MAX_ROUND_TIME = 46.0

COUNTDOWN_TIME = 3.0
ROUND_OVER_TIME = 3.0
MATCH_OVER_TIME = 5.5

PLAYER_RADIUS = 22.0
MOVE_SPEED = 305.0
STEER_SNAP = 13.0
KNOCK_DRAG = 4.8

DASH_POWER = 840.0
MEGA_DASH_POWER = 1040.0
DASH_BONUS = 1280.0
MEGA_DASH_BONUS = 1750.0
DASH_TIME = 0.24
DASH_COOLDOWN = 2.1
SPAWN_SHIELD_TIME = 1.1
LIVE_SPAWN_SHIELD_TIME = 1.7
SHIELD_PUSH = 420.0
COLLISION_REST = 0.95
OUT_PAD = 2.0

PICKUP_RADIUS = 14.0
PICKUP_DELAY = 2.4

# ---- CROWN RUSH ----------------------------------------------------------
HUNT_TARGET = 5
HUNT_CROWNS = 2
HUNT_STARS_ON_FIELD = 5
HUNT_SPAWN_DELAY = 0.6
HUNT_STAR_RADIUS = 15.0
HUNT_RADIUS = 380.0
HUNT_ROUND_TIME = 38.0

# ---- HOT ZONE ------------------------------------------------------------
ZONE_TARGET = 24
ZONE_CROWNS = 2
ZONE_RADIUS = 78.0
ZONE_RATE = 16.0
ZONE_MOVE_EVERY = 9.0
ZONE_RADIUS_ARENA = 380.0
ZONE_ROUND_TIME = 38.0

# ---- METEOR DODGE --------------------------------------------------------
METEOR_CROWNS = 2
METEOR_RADIUS = 300.0
METEOR_BLAST = 100.0
METEOR_WARN = 1.15
METEOR_LOCK = 0.52
METEOR_TRACK_SPEED = 380.0
METEOR_FIRST_DELAY = 1.5
METEOR_MIN_INTERVAL = 0.4
METEOR_ROUND_TIME = 38.0

# ---- HOT BOMB ------------------------------------------------------------
BOMB_CROWNS = 2
BOMB_RADIUS = 340.0
BOMB_FUSE = 4.0
BOMB_PASS_BONUS = 0.4
BOMB_IMMUNE = 0.5
BOMB_HIT_PUSH = 300.0
BOMB_ROUND_TIME = 42.0

GAME_RULES = {
    "sumo": {
        "crowns": CROWNS_TO_WIN, "radius": ARENA_START,
        "round_time": MAX_ROUND_TIME, "target": 0,
    },
    "hunt": {
        "crowns": HUNT_CROWNS, "radius": HUNT_RADIUS,
        "round_time": HUNT_ROUND_TIME, "target": HUNT_TARGET,
    },
    "zone": {
        "crowns": ZONE_CROWNS, "radius": ZONE_RADIUS_ARENA,
        "round_time": ZONE_ROUND_TIME, "target": ZONE_TARGET,
    },
    "meteor": {
        "crowns": METEOR_CROWNS, "radius": METEOR_RADIUS,
        "round_time": METEOR_ROUND_TIME, "target": 0,
    },
    "bomb": {
        "crowns": BOMB_CROWNS, "radius": BOMB_RADIUS,
        "round_time": BOMB_ROUND_TIME, "target": 0,
    },
}

COLORS = [
    "#FF5D73",  # coral
    "#22D3EE",  # cyan
    "#B8FF5A",  # lime
    "#FFD23F",  # yellow
    "#B085FF",  # violet
    "#FF9F43",  # orange
    "#FF7AD9",  # pink
    "#5B8CFF",  # blue
]

BOT_NAMES = [
    "Nova", "Ziggy", "Mochi", "Turbo", "Pebble", "Pixel", "Wasabi", "Bubbles",
    "Tango", "Fizz", "Cosmo", "Noodle", "Bolt", "Jelly", "Orbit", "Sprout",
    "Dizzy", "Kiwi", "Rocket", "Yuzu", "Mango", "Echo", "Pogo", "Zest",
]

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"
