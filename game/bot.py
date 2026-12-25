"""Bot brains for RING OUT! mini games."""
from __future__ import annotations

import math


def _clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else hi if v > hi else v


def _norm(x: float, y: float) -> tuple[float, float]:
    d = math.hypot(x, y)
    if d < 1e-6:
        return 0.0, 0.0
    return x / d, y / d


def bot_think(room, b, now: float) -> None:
    """Set movement input and maybe request a dash for one bot tick."""
    if not b.alive:
        b.ix = b.iy = 0.0
        b.dash_requested = False
        return
    game = getattr(room, "game", "sumo")
    if game == "hunt":
        _bot_hunt(room, b, now)
    elif game == "zone":
        _bot_zone(room, b, now)
    elif game == "meteor":
        _bot_meteor(room, b, now)
    elif game == "bomb":
        _bot_bomb(room, b, now)
    else:
        _bot_sumo(room, b, now)


# ---- RING OUT! (sumo) ----------------------------------------------------
def _bot_sumo(room, b, now: float) -> None:
    R = room.arena_radius
    dc = math.hypot(b.x, b.y)
    if dc > 1e-6:
        inx, iny = -b.x / dc, -b.y / dc
        outx, outy = b.x / dc, b.y / dc
    else:
        inx = iny = outx = outy = 0.0
    margin = R - dc

    wantx = 0.0
    wanty = 0.0

    # Look for a useful pickup.
    best_pick = None
    best_pd = 1e9
    for pk in room.pickups:
        if pk.k == "shield" and b.shield > 0:
            continue
        if pk.k == "mega" and b.mega > 0:
            continue
        pd = math.hypot(pk.x - b.x, pk.y - b.y)
        if pd > 310 or pd >= best_pd:
            continue
        if math.hypot(pk.x, pk.y) > R - 36:
            continue
        best_pick, best_pd = pk, pd

    # Find the nearest opponent.
    opp = None
    opp_d = 1e9
    for p in room.players.values():
        if p is b or not p.alive:
            continue
        d = math.hypot(p.x - b.x, p.y - b.y)
        if d < opp_d:
            opp, opp_d = p, d

    picking = best_pick is not None and best_pd < 245
    if picking and opp is not None and best_pd > 150 and opp_d < 115:
        picking = False

    if picking:
        ux = (best_pick.x - b.x) / max(best_pd, 1e-6)
        uy = (best_pick.y - b.y) / max(best_pd, 1e-6)
        wantx += ux * 1.15
        wanty += uy * 1.15

    if opp is not None:
        tx, ty = opp.x - b.x, opp.y - b.y
        ux, uy = tx / max(opp_d, 1e-6), ty / max(opp_d, 1e-6)
        odp = math.hypot(opp.x, opp.y)
        if odp > 24:
            opx, opy = opp.x / odp, opp.y / odp
        else:
            opx = opy = 0.0
        # Approach from the center side so the dash pushes the rival outward.
        ax, ay = opp.x - opx * 62.0, opp.y - opy * 62.0
        adx, ady = ax - b.x, ay - b.y
        ad = math.hypot(adx, ady)
        hunt_w = 0.5 if picking else 1.0
        if ad > 52 and opp_d > 92:
            wantx += (adx / max(ad, 1e-6)) * hunt_w
            wanty += (ady / max(ad, 1e-6)) * hunt_w
        else:
            wantx += ux * hunt_w
            wanty += uy * hunt_w

        # A little orbit wobble keeps bots from moving in straight lines.
        wobble = math.sin(b.seed + now * 1.35) * 0.24
        wantx += -uy * wobble
        wanty += ux * wobble

        # Try to land a dash.
        reach = 126.0 + 42.0 * b.aggr
        if (
            not picking
            and b.dash_cd <= 0.02
            and 1.0 < opp_d < reach
            and opp.spawn_shield <= 0.0
            and margin > 64.0
            and (opp.shield <= 0 or b.mega > 0)
        ):
            alignment = ux * opx + uy * opy if odp > 24 else 0.0
            central = dc < odp - 8.0
            if (alignment > 0.12 and central) or opp_d < 74.0:
                wantx, wanty = ux, uy
                b.dash_requested = True

    # Edge recovery always comes first.
    danger = 60.0 + 22.0 * b.aggr
    if margin < danger:
        k = _clamp(1.0 - margin / danger, 0.0, 1.0)
        strength = 2.2 + 3.2 * k
        wantx = inx * strength + wantx * 0.2
        wanty = iny * strength + wanty * 0.2
        if margin < 46.0 and b.dash_cd <= 0.02:
            outward_speed = b.kvx * outx + b.kvy * outy
            if outward_speed < 30.0:
                wantx, wanty = inx, iny
                b.dash_requested = True

    if abs(wantx) + abs(wanty) < 0.05:
        wantx = inx * 0.3
        wanty = iny * 0.3

    b.ix, b.iy = wantx, wanty


# ---- CROWN RUSH ----------------------------------------------------------
def _bot_hunt(room, b, now: float) -> None:
    R = room.arena_radius
    dc = math.hypot(b.x, b.y)
    inx, iny = _norm(-b.x, -b.y) if dc > 1e-6 else (0.0, 0.0)
    margin = R - dc

    # Nearest loose star.
    star = None
    sd = 1e9
    for pk in room.pickups:
        if pk.k != "star":
            continue
        d = math.hypot(pk.x - b.x, pk.y - b.y)
        if d < sd:
            star, sd = pk, d

    # Nearest rival who has a star worth stealing.
    prey = None
    pd = 1e9
    for p in room.players.values():
        if p is b or not p.alive or p.score < 1.0:
            continue
        d = math.hypot(p.x - b.x, p.y - b.y)
        if d < pd:
            prey, pd = p, d

    chase = False
    if prey is not None and (
        star is None
        or pd < 190.0
        or pd < sd * 0.9
        or b.score >= room.target - 1.0
        or b.score >= prey.score
    ):
        chase = True

    wantx = 0.0
    wanty = 0.0
    if chase and prey is not None:
        lead = 0.09
        tx = prey.x + (prey.svx + prey.kvx) * lead - b.x
        ty = prey.y + (prey.svy + prey.kvy) * lead - b.y
        ux, uy = _norm(tx, ty)
        wantx += ux * 1.3
        wanty += uy * 1.3
        reach = 132.0 + 34.0 * b.aggr
        if (
            b.dash_cd <= 0.03
            and 1.0 < pd < reach
            and prey.spawn_shield <= 0.0
            and margin > 34.0
        ):
            b.ix, b.iy = ux, uy
            b.dash_requested = True
            return

    # Go for a star when one is close, or when nobody has stars yet.
    go_star = star is not None and (not chase or pd > 110.0 or sd < 75.0)
    if go_star:
        ux, uy = _norm(star.x - b.x, star.y - b.y)
        weight = 1.35 if not chase else 0.65
        wantx += ux * weight
        wanty += uy * weight

    # Gentle sway so bots curve instead of tracing straight lines.
    wob = math.sin(b.seed + now * 1.4) * 0.16
    wantx, wanty = wantx - wanty * wob, wanty + wantx * wob

    # Closed arena: stay off the wall.
    if margin < 66.0:
        k = _clamp(1.0 - margin / 66.0, 0.0, 1.0)
        strength = 2.0 + 2.6 * k
        wantx = inx * strength + wantx * 0.3
        wanty = iny * strength + wanty * 0.3

    if abs(wantx) + abs(wanty) < 0.05:
        wantx = inx * 0.3
        wanty = iny * 0.3

    b.ix, b.iy = wantx, wanty


# ---- HOT ZONE ------------------------------------------------------------
def _bot_zone(room, b, now: float) -> None:
    z = room.zone
    if z is None:
        b.ix = b.iy = 0.0
        return
    R = room.arena_radius
    zx, zy, zr = z["x"], z["y"], z["r"]
    dx, dy = b.x - zx, b.y - zy
    zd = math.hypot(dx, dy)
    inside = zd <= zr - 8.0
    dc = math.hypot(b.x, b.y)
    inx, iny = _norm(-b.x, -b.y) if dc > 1e-6 else (0.0, 0.0)
    margin = R - dc

    wantx = 0.0
    wanty = 0.0

    if not inside:
        ux, uy = _norm(zx - b.x, zy - b.y)
        wantx += ux * 1.4
        wanty += uy * 1.4
    else:
        # Pick a rival who is in or right at the zone.
        target = None
        td = 1e9
        for p in room.players.values():
            if p is b or not p.alive:
                continue
            if math.hypot(p.x - zx, p.y - zy) > zr + 14.0:
                continue
            d = math.hypot(p.x - b.x, p.y - b.y)
            if d < td:
                target, td = p, d

        if target is not None and td < 210.0:
            rx, ry = target.x - zx, target.y - zy
            rn = math.hypot(rx, ry)
            if rn > 8.0:
                px, py = rx / rn, ry / rn
            else:
                px, py = _norm(target.x - b.x, target.y - b.y)
            # Get on the center side of the rival, then dash them outward.
            ax, ay = target.x - px * 48.0, target.y - py * 48.0
            ux, uy = _norm(ax - b.x, ay - b.y)
            wantx += ux * 1.15
            wanty += uy * 1.15
            if (
                b.dash_cd <= 0.03
                and 1.0 < td < 128.0
                and target.spawn_shield <= 0.0
            ):
                dx2, dy2 = _norm(target.x - b.x, target.y - b.y)
                b.ix, b.iy = dx2, dy2
                b.dash_requested = True
                return
        else:
            # Hold the middle with a lazy orbit.
            ang = b.seed + now * 0.8
            gx = zx + math.cos(ang) * 14.0
            gy = zy + math.sin(ang) * 14.0
            ux, uy = _norm(gx - b.x, gy - b.y)
            wantx += ux * 0.65
            wanty += uy * 0.65

        # Stay inside the zone edge.
        if zd > zr - 30.0:
            k = _clamp((zd - (zr - 30.0)) / 30.0, 0.0, 1.0)
            ux, uy = _norm(zx - b.x, zy - b.y)
            wantx += ux * (1.2 + 1.8 * k)
            wanty += uy * (1.2 + 1.8 * k)

    wob = math.sin(b.seed + now * 1.2) * 0.12
    wantx, wanty = wantx - wanty * wob, wanty + wantx * wob

    if margin < 62.0:
        k = _clamp(1.0 - margin / 62.0, 0.0, 1.0)
        wantx += inx * (1.8 + 2.4 * k)
        wanty += iny * (1.8 + 2.4 * k)

    if abs(wantx) + abs(wanty) < 0.05:
        wantx = inx * 0.3
        wanty = iny * 0.3

    b.ix, b.iy = wantx, wanty


# ---- METEOR DODGE --------------------------------------------------------
def _bot_meteor(room, b, now: float) -> None:
    R = room.arena_radius
    dc = math.hypot(b.x, b.y)
    inx, iny = _norm(-b.x, -b.y) if dc > 1e-6 else (0.0, 0.0)
    outx, outy = (-inx, -iny) if dc > 1e-6 else (0.0, 0.0)
    margin = R - dc

    # Push away from every meteor that could reach the bot.
    ex = 0.0
    ey = 0.0
    danger = False
    urgent = None  # (t, dist, r, x, y)
    # Reaction time varies per bot: fast bots move as soon as a marker locks.
    react = 0.20 + 0.14 * _clamp((b.aggr - 0.75) / 0.5, 0.0, 1.0)
    for h in getattr(room, "hazards", []):
        hx, hy, hr, ht = h["x"], h["y"], h["r"], h["t"]
        lock = h.get("lock", 0.0)
        if ht > lock + react:
            continue
        if ht > lock:
            # Still homing: the bot waits for the lock before it commits.
            continue
        if ht > react:
            # Reaction delay after the marker locks in place.
            continue
        dx, dy = b.x - hx, b.y - hy
        d = math.hypot(dx, dy)
        reach = hr + 58.0
        if d >= reach:
            continue
        if d > 1e-6:
            ux, uy = dx / d, dy / d
        else:
            ux, uy = _norm(inx, iny)
            if ux == 0.0 and uy == 0.0:
                ux, uy = 1.0, 0.0
        closeness = _clamp((reach - d) / reach, 0.0, 1.0)
        urgency = 1.0 + max(0.0, 0.7 - ht) * 2.2
        strength = (1.2 + 3.8 * closeness) * urgency
        ex += ux * strength
        ey += uy * strength
        if d < hr + 28.0 and ht <= react:
            danger = True
        if d < hr + 14.0 and ht <= react:
            if urgent is None or ht < urgent[0]:
                urgent = (ht, d, hr, hx, hy)

    # Prefer not to be pushed out of the arena by an escape vector.
    if dc > 1e-6:
        dot_out = ex * outx + ey * outy
        if dot_out > 0.0 and margin < 150.0:
            cut = 0.45 + 0.5 * _clamp(1.0 - margin / 150.0, 0.0, 1.0)
            ex -= outx * dot_out * cut
            ey -= outy * dot_out * cut

    if danger:
        wantx = ex
        wanty = ey
    else:
        # Cruise in a loose ring around the middle and keep clear of markers.
        ang = b.seed * 1.7 + now * 0.42
        tr = 108.0 + 34.0 * math.sin(now * 0.55 + b.seed)
        gx, gy = math.cos(ang) * tr, math.sin(ang) * tr
        bx, by = _norm(gx - b.x, gy - b.y)
        wantx = ex * 0.9 + bx * 0.42
        wanty = ey * 0.9 + by * 0.42

    # Edge safety.
    if margin < 92.0:
        k = _clamp(1.0 - margin / 92.0, 0.0, 1.0)
        strength = 1.4 + 3.0 * k
        wantx += inx * strength
        wanty += iny * strength

    # Dash out of a meteor that is about to land, if that is safe.
    if urgent is not None and b.dash_cd <= 0.03:
        ht, d, hr, hx, hy = urgent
        if ht < 0.42 and margin > 30.0:
            ux, uy = _norm(wantx, wanty)
            if ux == 0.0 and uy == 0.0:
                ux, uy = inx, iny
            if margin < 70.0 and (ux * outx + uy * outy) > 0.2:
                # Slide along the wall or dash inward instead.
                tx, ty = -outy, outx
                if tx * ex + ty * ey < 0.0:
                    tx, ty = -tx, -ty
                ux, uy = _norm(tx + inx, ty + iny)
            if ux != 0.0 or uy != 0.0:
                b.ix, b.iy = ux, uy
                b.dash_requested = True
                return

    if abs(wantx) + abs(wanty) < 0.05:
        # Safe idle drift around the center.
        ang = b.seed + now * 0.5
        wantx, wanty = _norm(math.cos(ang) * 90.0 - b.x, math.sin(ang) * 90.0 - b.y)
        if wantx == 0.0 and wanty == 0.0:
            wantx, wanty = inx, iny

    b.ix, b.iy = wantx, wanty


# ---- HOT BOMB ------------------------------------------------------------
def _bot_bomb(room, b, now: float) -> None:
    R = room.arena_radius
    dc = math.hypot(b.x, b.y)
    inx, iny = _norm(-b.x, -b.y) if dc > 1e-6 else (0.0, 0.0)
    outx, outy = (-inx, -iny) if dc > 1e-6 else (0.0, 0.0)
    margin = R - dc

    holder_id = getattr(room, "bomb_holder", None)
    immune = getattr(room, "bomb_immune", None)
    is_holder = holder_id == b.id
    wantx = 0.0
    wanty = 0.0

    if is_holder:
        # Chase the nearest rival who can take the bomb.
        target = None
        best = 1e9
        for p in room.players.values():
            if p is b or not p.alive:
                continue
            d = math.hypot(p.x - b.x, p.y - b.y)
            if p.id == immune:
                d += 160.0
            if d < best:
                target, best = p, d

        if target is not None:
            lead = 0.1
            tx = target.x + (target.svx + target.kvx) * lead - b.x
            ty = target.y + (target.svy + target.kvy) * lead - b.y
            ux, uy = _norm(tx, ty)
            wantx += ux * 1.35
            wanty += uy * 1.35
            real_d = math.hypot(target.x - b.x, target.y - b.y)
            if (
                b.dash_cd <= 0.03
                and 1.0 < real_d < 142.0
                and target.spawn_shield <= 0.0
                and target.id != immune
                and (margin > 52.0 or (ux * inx + uy * iny) > 0.05)
            ):
                b.ix, b.iy = ux, uy
                b.dash_requested = True
                return
        else:
            wantx += inx * 0.4
            wanty += iny * 0.4

        # The holder must never dash themselves out of the ring.
        if margin < 82.0:
            k = _clamp(1.0 - margin / 82.0, 0.0, 1.0)
            strength = 1.8 + 2.8 * k
            wantx = inx * strength + wantx * 0.3
            wanty = iny * strength + wanty * 0.3
            if margin < 50.0 and b.dash_cd <= 0.03 and (b.kvx * outx + b.kvy * outy) < 40.0:
                b.ix, b.iy = inx, iny
                b.dash_requested = True
                return
    else:
        holder = room.players.get(holder_id) if holder_id else None
        if holder is None or not holder.alive:
            wantx = inx * 0.35
            wanty = iny * 0.35
        else:
            hx, hy = b.x - holder.x, b.y - holder.y
            hd = math.hypot(hx, hy)
            if hd > 1e-6:
                awayx, awayy = hx / hd, hy / hd
            else:
                awayx, awayy = inx, iny
            side = 1.0 if int(b.seed * 100.0) % 2 == 0 else -1.0
            if hd < 340.0:
                arc = 0.34 + 0.24 * math.sin(now * 1.7 + b.seed)
                wantx = awayx * 1.25 - awayy * side * arc
                wanty = awayy * 1.25 + awayx * side * arc
            else:
                wantx = inx * 0.28
                wanty = iny * 0.28

            # Skirt the edge and cut inward so the holder cannot corner us.
            if margin < 92.0:
                k = _clamp(1.0 - margin / 92.0, 0.0, 1.0)
                strength = 1.9 + 2.8 * k
                wantx += inx * strength
                wanty += iny * strength

            # Dash away when the holder gets close.
            if hd < 126.0 and b.dash_cd <= 0.03:
                if margin < 54.0:
                    dx, dy = inx, iny
                elif margin < 92.0:
                    dx, dy = _norm(awayx + inx * 1.25, awayy + iny * 1.25)
                else:
                    dx, dy = awayx, awayy
                if dx != 0.0 or dy != 0.0:
                    b.ix, b.iy = dx, dy
                    b.dash_requested = True
                    return

    wob = math.sin(b.seed + now * 1.6) * 0.12
    wantx, wanty = wantx - wanty * wob, wanty + wantx * wob

    # General edge safety.
    if margin < 62.0:
        k = _clamp(1.0 - margin / 62.0, 0.0, 1.0)
        strength = 2.0 + 2.8 * k
        wantx = inx * strength + wantx * 0.35
        wanty = iny * strength + wanty * 0.35

    if abs(wantx) + abs(wanty) < 0.05:
        wantx = inx * 0.3
        wanty = iny * 0.3

    b.ix, b.iy = wantx, wanty
