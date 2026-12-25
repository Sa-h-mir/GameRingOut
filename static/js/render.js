// Canvas renderer, particle effects and the idle attract-mode demo.
import { PALETTE, DASH_COOLDOWN, CROWNS_TO_WIN, VIEW_RADIUS } from "./config.js";

const TAU = Math.PI * 2;
const rgbCache = new Map();

function rgba(hex, a) {
  let v = rgbCache.get(hex);
  if (!v) {
    const h = String(hex || "#ffffff").replace("#", "");
    v = [
      parseInt(h.slice(0, 2), 16) || 255,
      parseInt(h.slice(2, 4), 16) || 255,
      parseInt(h.slice(4, 6), 16) || 255,
    ];
    rgbCache.set(hex, v);
  }
  return `rgba(${v[0]},${v[1]},${v[2]},${a})`;
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.cx = 0;
    this.cy = 0;
    this.scale = 1;
    this.time = 0;
    this.particles = [];
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.stars = [];
    for (let i = 0; i < 120; i++) {
      this.stars.push({
        x: Math.random(), y: Math.random(),
        s: 0.5 + Math.random() * 1.7,
        p: Math.random() * TAU,
        sp: 0.4 + Math.random() * 1.3,
        tint: Math.random() < 0.25 ? "#ffd9a0" : Math.random() < 0.5 ? "#a5e9ff" : "#d8ddff",
      });
    }
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    const minDim = Math.min(this.w, this.h);
    let scale = minDim / (2 * VIEW_RADIUS);
    if (this.w >= 1180) {
      scale = Math.min(scale, (this.w - 520) / (2 * VIEW_RADIUS));
    }
    this.scale = Math.max(0.3, scale);
    this.cx = this.w / 2;
    this.cy = this.h / 2 + (this.w > 900 ? 14 : 16);
  }

  project(x, y) {
    return {
      x: this.cx + x * this.scale + this.shakeX,
      y: this.cy + y * this.scale + this.shakeY,
    };
  }

  clearParticles() {
    this.particles.length = 0;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  addShake(worldAmount) {
    this.shake = Math.min(22, Math.max(this.shake, worldAmount * this.scale));
  }

  // ---- particle factories ---------------------------------------------
  ring(x, y, color, maxR = 70, width = 6, dur = 0.4) {
    this.particles.push({
      type: "ring", x, y, color, maxR, width, life: dur, max: dur,
    });
  }

  burst(x, y, color, count = 12, speed = 260, size = 4, opts = {}) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const sp = speed * (0.35 + Math.random() * 0.8);
      const life = (opts.life || 0.5) * (0.6 + Math.random() * 0.6);
      this.particles.push({
        type: "dot", x, y,
        vx: Math.cos(a) * sp + (opts.vx || 0),
        vy: Math.sin(a) * sp + (opts.vy || 0),
        color: Math.random() < 0.3 ? "#ffffff" : color,
        size: size * (0.55 + Math.random() * 0.8),
        life, max: life, drag: opts.drag ?? 2.6, gravity: opts.gravity || 0,
      });
    }
  }

  text(x, y, str, color = "#ffffff", size = 22) {
    this.particles.push({
      type: "text", x, y, str, color, size, vy: -58, life: 0.95, max: 0.95, drag: 1.5,
    });
  }

  dashPuff(x, y, dx, dy, color, mega = false) {
    const n = mega ? 11 : 7;
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * 0.9;
      const px = -dy * spread + dx;
      const py = dx * spread + dy;
      const life = 0.32 + Math.random() * 0.22;
      this.particles.push({
        type: "puff", x: x + spread * 8, y: y + (Math.random() - 0.5) * 14,
        vx: -dx * (70 + Math.random() * 130) + px * 40,
        vy: -dy * (70 + Math.random() * 130) + py * 40,
        color: mega ? "#ffd23f" : color,
        size: 6 + Math.random() * 7, life, max: life, drag: 3.2,
      });
    }
  }

  koExplosion(x, y, color) {
    this.burst(x, y, color, 30, 430, 6.5, { life: 0.8, drag: 2.1 });
    this.burst(x, y, "#ffffff", 12, 270, 4, { life: 0.55, drag: 2.6 });
    this.ring(x, y, color, 120, 10, 0.55);
    this.ring(x, y, "#ffffff", 76, 4, 0.38);
  }

  confetti(mainColor, count = 80) {
    const palette = [...PALETTE, "#ffffff", "#ffe15a", mainColor || "#ffd23f"];
    for (let i = 0; i < count; i++) {
      const life = 2.6 + Math.random() * 1.2;
      this.particles.push({
        type: "confetti",
        x: (Math.random() - 0.5) * 760,
        y: -430 + Math.random() * 120,
        vx: (Math.random() - 0.5) * 190,
        vy: 60 + Math.random() * 170,
        w: 7 + Math.random() * 7, h: 4 + Math.random() * 5,
        rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 9,
        color: palette[Math.floor(Math.random() * palette.length)],
        life, max: life, drag: 0.7, gravity: 190, sway: Math.random() * TAU,
      });
    }
  }

  _updateParticles(dt) {
    const list = this.particles;
    let write = 0;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) continue;
      if (p.type === "dot" || p.type === "puff" || p.type === "text" || p.type === "confetti") {
        const drag = Math.exp(-(p.drag || 0) * dt);
        p.vx = (p.vx || 0) * drag;
        p.vy = (p.vy || 0) * drag;
        if (p.gravity) p.vy += p.gravity * dt;
        if (p.type === "confetti") {
          p.sway += dt * 4;
          p.x += (p.vx + Math.sin(p.sway) * 45) * dt;
          p.rot += p.vr * dt;
        } else {
          p.x += p.vx * dt;
        }
        p.y += p.vy * dt;
      }
      list[write++] = p;
    }
    list.length = write;
  }

  // ---- main draw -------------------------------------------------------
  render(world, localId, dt, showLabels = true) {
    const ctx = this.ctx;
    const dpr = this.dpr;
    this.time += dt;

    // Screen shake
    if (this.shake > 0.1) {
      this.shakeX = (Math.random() * 2 - 1) * this.shake;
      this.shakeY = (Math.random() * 2 - 1) * this.shake;
      this.shake *= Math.exp(-7.5 * dt);
    } else {
      this.shake = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }
    this._updateParticles(Math.min(dt, 0.05));

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    this._drawBackground(ctx);

    if (world) {
      const game = world.game || "sumo";
      const active = !world.phase || world.phase === "playing" || world.phase === "countdown";
      ctx.save();
      ctx.translate(this.cx + this.shakeX, this.cy + this.shakeY);
      ctx.scale(this.scale, this.scale);
      this._drawArena(ctx, world);
      if (game === "zone" && active) this._drawZone(ctx, world);
      if (game === "meteor" && active) this._drawHazards(ctx, world);
      this._drawPickups(ctx, world);
      const players = world.players || [];
      const bombId = game === "bomb" && active && world.bomb ? world.bomb.holder : null;
      for (const p of players) {
        if (p.alive === false) continue;
        this._drawBlob(ctx, p, localId === p.id, p.id === bombId);
      }
      this._drawParticles(ctx);
      ctx.restore();

      if (showLabels) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this._drawLabels(ctx, players, localId, game === "bomb" && active ? world.bomb : null);
      }
    }
  }

  _drawBackground(ctx) {
    const { w, h, time } = this;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#05071a");
    g.addColorStop(0.5, "#0a0f2c");
    g.addColorStop(1, "#060919");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    // soft color clouds
    const glow1 = ctx.createRadialGradient(w * 0.16, h * 0.2, 0, w * 0.16, h * 0.2, Math.max(w, h) * 0.45);
    glow1.addColorStop(0, "rgba(255,93,180,0.10)");
    glow1.addColorStop(1, "rgba(255,93,180,0)");
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, w, h);
    const glow2 = ctx.createRadialGradient(w * 0.84, h * 0.78, 0, w * 0.84, h * 0.78, Math.max(w, h) * 0.45);
    glow2.addColorStop(0, "rgba(45,190,255,0.10)");
    glow2.addColorStop(1, "rgba(45,190,255,0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, w, h);

    for (const s of this.stars) {
      const a = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(time * s.sp + s.p));
      ctx.globalAlpha = a;
      ctx.fillStyle = s.tint;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.s, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawArena(ctx, world) {
    const arena = world.arena || {};
    const R = arena.r || 380;
    const shrinking = !!arena.shrinking;
    const t = this.time;
    const game = world.game || "sumo";
    const accents = { sumo: "#86E9FF", hunt: "#FFD86B", zone: "#FF8ADF", meteor: "#FFA45C", bomb: "#FF7A8B" };
    const ringCol = shrinking ? "#FF8A4C" : (accents[game] || accents.sumo);

    // Outer glow halo
    const halo = ctx.createRadialGradient(0, 0, R * 0.86, 0, 0, R * 1.2);
    halo.addColorStop(0, rgba(ringCol, shrinking ? 0.22 : 0.16));
    halo.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, R * 1.22, 0, TAU);
    ctx.fill();

    // Ghost of the starting ring when it has shrunk
    if (game === "sumo" && R < 377) {
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.07)";
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 18]);
      ctx.beginPath();
      ctx.arc(0, 0, 380, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Floor
    const g = ctx.createRadialGradient(0, -R * 0.14, R * 0.04, 0, 0, R);
    g.addColorStop(0, shrinking ? "#252152" : "#1c225c");
    g.addColorStop(0.55, "#111642");
    g.addColorStop(1, "#080b24");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.clip();

    // Subtle wedge lighting
    ctx.save();
    ctx.rotate(t * 0.06);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(TAU / 8);
      ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.022)" : "rgba(255,255,255,0)";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 520, 0, TAU / 8);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Concentric rings
    for (const f of [0.27, 0.52, 0.76]) {
      ctx.strokeStyle = "rgba(140,165,255,0.10)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, 0, R * f, 0, TAU);
      ctx.stroke();
    }
    // Spokes
    ctx.strokeStyle = "rgba(140,165,255,0.055)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.27, Math.sin(a) * R * 0.27);
      ctx.lineTo(Math.cos(a) * R, Math.sin(a) * R);
      ctx.stroke();
    }

    // Center emblem
    ctx.save();
    ctx.rotate(t * 0.12);
    ctx.strokeStyle = "rgba(170,190,255,0.13)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.235, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(170,190,255,0.09)";
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 14]);
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.19, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = '400 42px "Bungee", sans-serif';
    const wordGrad = ctx.createLinearGradient(-150, 0, 150, 0);
    wordGrad.addColorStop(0, "rgba(180,195,255,0.065)");
    wordGrad.addColorStop(0.5, "rgba(255,255,255,0.10)");
    wordGrad.addColorStop(1, "rgba(255,165,195,0.065)");
    ctx.fillStyle = wordGrad;
    ctx.fillText("RING OUT!", 0, 2);
    ctx.restore();
    ctx.restore(); // <-- clip

    // Boundary ring
    ctx.save();
    ctx.shadowColor = ringCol;
    ctx.shadowBlur = shrinking ? 34 : 24;
    ctx.strokeStyle = ringCol;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, TAU);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, R - 1.5, 0, TAU);
    ctx.stroke();

    if (shrinking) {
      ctx.strokeStyle = "rgba(255,224,170,0.9)";
      ctx.lineWidth = 3.5;
      ctx.setLineDash([24, 18]);
      ctx.lineDashOffset = -t * 70;
      ctx.beginPath();
      ctx.arc(0, 0, R - 12, 0, TAU);
      ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(255,255,255,0.20)";
      ctx.lineWidth = 2.2;
      ctx.setLineDash([10, 22]);
      ctx.lineDashOffset = t * 24;
      ctx.beginPath();
      ctx.arc(0, 0, R - 13, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Edge ticks
    ctx.save();
    ctx.strokeStyle = shrinking ? "rgba(255,170,110,0.45)" : rgba(ringCol, 0.28);
    ctx.lineWidth = 3;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + (shrinking ? t * 0.2 : 0);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (R + 9), Math.sin(a) * (R + 9));
      ctx.lineTo(Math.cos(a) * (R + 16), Math.sin(a) * (R + 16));
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawZone(ctx, world) {
    const z = world.zone;
    if (!z) return;
    const t = this.time;
    const x = z.x;
    const y = z.y;
    const r = z.r || 78;
    let inside = 0;
    for (const p of world.players || []) {
      if (p.alive === false) continue;
      if (Math.hypot(p.x - x, p.y - y) <= r - 4) inside += 1;
    }
    const col = inside === 1 ? "#FFD23F" : inside > 1 ? "#FF8A5B" : "#FF7AD9";
    const pulse = 0.5 + 0.5 * Math.sin(t * 3.4);

    ctx.save();
    const gl = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 1.3);
    gl.addColorStop(0, rgba(col, 0.22 + 0.05 * pulse));
    gl.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = gl;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.3, 0, TAU);
    ctx.fill();

    const disc = ctx.createRadialGradient(x, y, 4, x, y, r);
    disc.addColorStop(0, rgba(col, 0.22 + 0.07 * pulse));
    disc.addColorStop(1, rgba(col, 0.07));
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * 0.45);
    ctx.strokeStyle = rgba(col, 0.95);
    ctx.lineWidth = 5;
    ctx.setLineDash([22, 16]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,0.72)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r - 4.5, 0, TAU);
    ctx.stroke();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-t * 0.35);
    ctx.strokeStyle = rgba(col, 0.55);
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r * 0.42), Math.sin(a) * (r * 0.42));
      ctx.lineTo(Math.cos(a) * (r * 0.62), Math.sin(a) * (r * 0.62));
      ctx.stroke();
    }
    ctx.lineCap = "butt";
    ctx.restore();

    ctx.fillStyle = rgba(col, 0.9);
    ctx.beginPath();
    ctx.arc(x, y, 8 + pulse * 2, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(col, 0.42);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, 16 + pulse * 3, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  _drawHazards(ctx, world) {
    const hazards = world.hazards || [];
    const t = this.time;
    for (const h of hazards) {
      const r = h.r || 100;
      const max = h.max || 1.2;
      const tLeft = Math.max(0, h.t || 0);
      const prog = clamp(1 - tLeft / max, 0, 1);
      const locked = tLeft <= (h.lock || 0);
      const urgent = tLeft <= 0.3;
      const col = locked ? "#FF6B4A" : "#FFB347";
      const pulse = urgent ? (0.5 + 0.5 * Math.sin(t * 34)) : (0.5 + 0.5 * Math.sin(t * 6 + (h.id || 0)));

      ctx.save();
      const gl = ctx.createRadialGradient(h.x, h.y, r * 0.15, h.x, h.y, r);
      gl.addColorStop(0, rgba(col, 0.16 + prog * 0.18 + (urgent ? pulse * 0.14 : 0)));
      gl.addColorStop(0.75, rgba(col, 0.07 + (locked ? 0.08 : 0.03)));
      gl.addColorStop(1, rgba(col, 0.16 + prog * 0.16));
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = rgba(col, 0.88);
      ctx.lineWidth = 4;
      ctx.setLineDash(locked ? [10, 12] : [4, 14]);
      ctx.lineDashOffset = locked ? -t * 36 : t * 60;
      ctx.beginPath();
      ctx.arc(h.x, h.y, r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      // Impact clock: shrinks toward the center as the meteor falls.
      ctx.strokeStyle = `rgba(255,255,255,${urgent ? 0.55 + 0.35 * pulse : 0.42})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(h.x, h.y, Math.max(2, r * (1 - prog) * 0.96), 0, TAU);
      ctx.stroke();

      // Crosshair ticks
      ctx.strokeStyle = rgba(col, 0.55);
      ctx.lineWidth = 2.4;
      for (const a of [0, Math.PI / 2]) {
        const dx = Math.cos(a), dy = Math.sin(a);
        ctx.beginPath();
        ctx.moveTo(h.x + dx * (r + 8), h.y + dy * (r + 8));
        ctx.lineTo(h.x + dx * (r + 17), h.y + dy * (r + 17));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(h.x - dx * (r + 8), h.y - dy * (r + 8));
        ctx.lineTo(h.x - dx * (r + 17), h.y - dy * (r + 17));
        ctx.stroke();
      }

      // Falling meteor core with a short tail
      const coreR = 8 + 2 * Math.sin(t * 12 + (h.id || 0));
      ctx.strokeStyle = rgba("#FF7A3D", 0.9);
      ctx.lineWidth = 3.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(h.x - coreR * 0.55, h.y - coreR * 0.55);
      ctx.lineTo(h.x - coreR * 2.1, h.y - coreR * 2.1);
      ctx.stroke();
      ctx.lineCap = "butt";
      ctx.fillStyle = urgent ? "#FFF2C4" : "#FFD08A";
      ctx.beginPath();
      ctx.arc(h.x, h.y, coreR, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawPickups(ctx, world) {
    const pickups = world.pickups || [];
    const t = this.time;
    for (const pk of pickups) {
      const bob = Math.sin(t * 3 + pk.id * 1.7) * 3.5;
      const x = pk.x;
      const y = pk.y + bob;
      const isShield = pk.k === "shield";
      const isStar = pk.k === "star";
      const color = isStar ? "#FFE15A" : isShield ? "#66E8FF" : "#FFD23F";
      ctx.save();
      ctx.translate(x, y);

      // glow
      const gl = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
      gl.addColorStop(0, rgba(color, 0.3));
      gl.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, TAU);
      ctx.fill();

      // spinning dashed halo
      ctx.strokeStyle = rgba(color, 0.55);
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 8]);
      ctx.lineDashOffset = -t * 28;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      // body
      ctx.fillStyle = "#0b1130";
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 14.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = rgba(color, 0.18);
      ctx.fill();

      if (isShield) {
        ctx.fillStyle = "#B6F5FF";
        ctx.beginPath();
        ctx.moveTo(0, -8.5);
        ctx.lineTo(6.4, -5.6);
        ctx.lineTo(6.4, 0.6);
        ctx.quadraticCurveTo(6.0, 5.6, 0, 8.8);
        ctx.quadraticCurveTo(-6.0, 5.6, -6.4, 0.6);
        ctx.lineTo(-6.4, -5.6);
        ctx.closePath();
        ctx.fill();
      } else if (isStar) {
        ctx.fillStyle = "#FFE47A";
        ctx.strokeStyle = "#FFF7CF";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
          const rr2 = i % 2 === 0 ? 10.2 : 4.6;
          const a = -Math.PI / 2 + i * Math.PI / 5;
          const px = Math.cos(a) * rr2;
          const py = Math.sin(a) * rr2;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.fillStyle = "#FFE47A";
        ctx.beginPath();
        ctx.moveTo(2.2, -9.5);
        ctx.lineTo(-5.5, 1.0);
        ctx.lineTo(-0.8, 1.0);
        ctx.lineTo(-2.6, 9.8);
        ctx.lineTo(5.8, -1.6);
        ctx.lineTo(0.8, -1.6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawBlob(ctx, p, isLocal, hasBomb = false) {
    const t = this.time;
    const x = p.x;
    const y = p.y;
    ctx.save();
    ctx.translate(x, y);

    // Floor shadow
    ctx.fillStyle = "rgba(0,0,0,0.30)";
    ctx.beginPath();
    ctx.ellipse(0, 15, 21, 9, 0, 0, TAU);
    ctx.fill();

    // Local player marker ring on the floor
    if (isLocal) {
      ctx.save();
      ctx.rotate(t * 0.75);
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 2.6;
      ctx.setLineDash([9, 11]);
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Dash cooldown arc
    const cd = p.dash_cd || 0;
    if (cd > 0.02 && cd <= DASH_COOLDOWN + 0.05) {
      const frac = clamp(1 - cd / DASH_COOLDOWN, 0, 1);
      ctx.strokeStyle = "rgba(255,255,255,0.16)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 28.5, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = isLocal ? "#ffffff" : rgba(p.color || "#ffffff", 0.85);
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, 28.5, -Math.PI / 2, -Math.PI / 2 + TAU * frac);
      ctx.stroke();
      ctx.lineCap = "butt";
    } else if (isLocal) {
      ctx.strokeStyle = "rgba(255,255,255,0.26)";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, 28.5, 0, TAU);
      ctx.stroke();
    }

    // Mega aura
    if (p.mega > 0) {
      const pulse = 1 + 0.06 * Math.sin(t * 9 + x * 0.02);
      const gl = ctx.createRadialGradient(0, 0, 12, 0, 0, 42);
      gl.addColorStop(0, "rgba(255,210,63,0.26)");
      gl.addColorStop(1, "rgba(255,210,63,0)");
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,215,70,0.9)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 7]);
      ctx.lineDashOffset = -t * 44;
      ctx.beginPath();
      ctx.arc(0, 0, 31 * pulse, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Hot bomb aura: pulsing red ring and sparks
    if (hasBomb) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 11 + x * 0.02);
      const gl = ctx.createRadialGradient(0, 0, 10, 0, 0, 50);
      gl.addColorStop(0, `rgba(255,93,115,${0.3 + 0.14 * pulse})`);
      gl.addColorStop(0.6, "rgba(255,150,70,0.12)");
      gl.addColorStop(1, "rgba(255,93,115,0)");
      ctx.fillStyle = gl;
      ctx.beginPath();
      ctx.arc(0, 0, 50, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,${110 + Math.round(60 * pulse)},80,${0.8 + 0.2 * pulse})`;
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -t * 70;
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const a = t * 5 + i * TAU / 3;
        ctx.fillStyle = "#FFE15A";
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 38, Math.sin(a) * 38, 2.6, 0, TAU);
        ctx.fill();
      }
    }

    // Body, rotated toward facing and stretched during a dash
    const ang = Math.atan2(p.fy || 0, p.fx || 1);
    const speed = Math.hypot(p.vx || 0, p.vy || 0);
    const dashing = (p.dash_t || 0) > 0.01;
    const stretch = dashing ? 0.22 : Math.min(0.06, speed / 6000);
    ctx.save();
    ctx.rotate(ang);
    ctx.scale(1 + stretch, 1 - stretch * 0.5);

    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 22, 0, 0, TAU);
    ctx.fillStyle = p.color || "#FF5D73";
    ctx.fill();

    // Gloss
    const gloss = ctx.createRadialGradient(-7, -9, 1, -2, -2, 25);
    gloss.addColorStop(0, "rgba(255,255,255,0.58)");
    gloss.addColorStop(0.42, "rgba(255,255,255,0.10)");
    gloss.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = gloss;
    ctx.fill();

    // Lower shade
    const shade = ctx.createRadialGradient(3, 8, 2, 0, 2, 24);
    shade.addColorStop(0, "rgba(0,0,0,0)");
    shade.addColorStop(0.62, "rgba(0,0,0,0)");
    shade.addColorStop(1, "rgba(0,0,0,0.30)");
    ctx.fillStyle = shade;
    ctx.fill();

    ctx.strokeStyle = "#070b1f";
    ctx.lineWidth = 4;
    ctx.stroke();

    // Top-left shine
    ctx.fillStyle = "rgba(255,255,255,0.52)";
    ctx.beginPath();
    ctx.ellipse(-8, -9, 6, 3.1, -0.5, 0, TAU);
    ctx.fill();

    // Eyes
    const blink = Math.sin(t * 1.5 + (p.id ? p.id.length * 1.3 : 0) + x * 0.011) > 0.972;
    for (const side of [-1, 1]) {
      const ey = side * 8.1;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      if (blink) {
        ctx.ellipse(7.6, ey, 5.5, 1.2, 0, 0, TAU);
      } else {
        ctx.ellipse(7.6, ey, 5.3, 6.2, 0, 0, TAU);
      }
      ctx.fill();
      if (!blink) {
        ctx.fillStyle = "#0b1026";
        ctx.beginPath();
        ctx.arc(10.0, ey + 0.4, 2.9, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.9)";
        ctx.beginPath();
        ctx.arc(10.9, ey - 0.7, 0.95, 0, TAU);
        ctx.fill();
      }
      if (dashing) {
        ctx.strokeStyle = "#0b1026";
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(2.2, side * (8.1 + 5.6));
        ctx.lineTo(10.6, side * (8.1 + 3.0));
        ctx.stroke();
        ctx.lineCap = "butt";
      }
    }
    ctx.restore(); // end body transform

    // Persistent shield bubble
    if (p.shield > 0) {
      ctx.fillStyle = "rgba(80,220,255,0.10)";
      ctx.strokeStyle = "rgba(120,238,255,0.92)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 32.5, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.rotate(t * 1.1);
      ctx.strokeStyle = "rgba(255,255,255,0.7)";
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 27]);
      ctx.beginPath();
      ctx.arc(0, 0, 35, 0, TAU);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "rgba(200,250,255,0.16)";
      ctx.beginPath();
      ctx.ellipse(-11, -14, 9, 4.5, -0.5, 0, TAU);
      ctx.fill();
    }

    // Spawn protection shimmer
    if (p.spawn > 0) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 12 + x * 0.03);
      ctx.strokeStyle = `rgba(255,255,255,${0.5 * pulse})`;
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 9]);
      ctx.lineDashOffset = t * 40;
      ctx.beginPath();
      ctx.arc(0, 0, 37, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = `rgba(255,255,255,${0.045 * pulse})`;
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawParticles(ctx) {
    const list = this.particles;
    for (const p of list) {
      const ratio = clamp(p.life / p.max, 0, 1);
      if (p.type === "ring") {
        const t = 1 - ratio;
        const eased = 1 - Math.pow(1 - t, 2.2);
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - t) * 0.95;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width * (1 - t * 0.65);
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1, p.maxR * eased), 0, TAU);
        ctx.stroke();
        ctx.restore();
      } else if (p.type === "dot") {
        ctx.save();
        ctx.globalAlpha = Math.max(0, ratio);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.5, p.size * (0.35 + 0.65 * ratio)), 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (p.type === "puff") {
        ctx.save();
        ctx.globalAlpha = Math.max(0, ratio) * 0.42;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.7 - ratio * 0.7), 0, TAU);
        ctx.fill();
        ctx.restore();
      } else if (p.type === "text") {
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 1.6);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `400 ${p.size}px "Bungee", sans-serif`;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(7,10,28,0.9)";
        ctx.lineWidth = 7;
        ctx.strokeText(p.str, p.x, p.y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.str, p.x, p.y);
        ctx.restore();
      } else if (p.type === "confetti") {
        ctx.save();
        ctx.globalAlpha = Math.min(1, ratio * 2.2);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * (0.5 + 0.5 * Math.abs(Math.sin(p.rot))));
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawLabels(ctx, players, localId, bomb = null) {
    const small = this.w < 640;
    const fontSize = small ? 11 : 12.5;
    const padX = small ? 7 : 9;
    const pillH = small ? 20 : 23;
    const sorted = players.filter((p) => p.alive !== false).sort((a, b) => a.y - b.y);
    for (const p of sorted) {
      const pos = this.project(p.x, p.y);
      const isLocal = p.id === localId;
      const text = p.name || "Blob";
      ctx.font = `700 ${fontSize}px "Outfit", system-ui, sans-serif`;
      const tw = ctx.measureText(text).width;
      const pw = tw + padX * 2;
      const px = clamp(pos.x - pw / 2, 6, this.w - pw - 6);
      let py = pos.y - 24 * this.scale - pillH - (small ? 8 : 12);
      py = Math.max(8, py);

      const fill = isLocal ? "rgba(8,12,34,0.92)" : "rgba(8,12,34,0.72)";
      rr(ctx, px, py, pw, pillH, pillH / 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = isLocal ? 1.8 : 1;
      ctx.strokeStyle = isLocal ? (p.color || "#ffffff") : "rgba(255,255,255,0.16)";
      ctx.stroke();

      if (isLocal) {
        // little pointer under your own name
        ctx.beginPath();
        ctx.moveTo(pos.x - 5, py + pillH - 0.5);
        ctx.lineTo(pos.x + 5, py + pillH - 0.5);
        ctx.lineTo(pos.x, py + pillH + 6);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = p.color || "#ffffff";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(pos.x - 5, py + pillH);
        ctx.lineTo(pos.x, py + pillH + 6);
        ctx.lineTo(pos.x + 5, py + pillH);
        ctx.stroke();
      }

      ctx.fillStyle = isLocal ? "#ffffff" : "rgba(243,246,255,0.95)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, px + pw / 2, py + pillH / 2 + 0.5);
    }

    // Hot bomb fuse badge above the holder's name.
    if (bomb && bomb.holder) {
      const holder = players.find((p) => p.id === bomb.holder && p.alive !== false);
      if (holder) {
        const pos = this.project(holder.x, holder.y);
        const fuse = Math.max(0, bomb.fuse || 0);
        const urgent = fuse <= 1.2;
        const label = fuse.toFixed(1);
        ctx.font = '700 12px "Outfit", system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        const bw = tw + 38;
        const bh = 24;
        const bx = clamp(pos.x - bw / 2, 6, this.w - bw - 6);
        const nameTop = Math.max(8, pos.y - 24 * this.scale - pillH - (small ? 8 : 12));
        let by = nameTop - bh - 6;
        if (by < 6) by = nameTop + pillH + 8;
        rr(ctx, bx, by, bw, bh, bh / 2);
        ctx.fillStyle = urgent ? "rgba(235,50,74,0.96)" : "rgba(38,16,28,0.92)";
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = urgent ? "#FFE15A" : "#FF8A8A";
        ctx.stroke();

        const ix = bx + 14;
        const iy = by + bh / 2;
        ctx.fillStyle = urgent ? "#FFF2B0" : "#FFB199";
        ctx.beginPath();
        ctx.arc(ix, iy + 1.5, 4.2, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = "#FFE15A";
        ctx.lineWidth = 1.8;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ix + 2.6, iy - 1.8);
        ctx.lineTo(ix + 5.2, iy - 4.8);
        ctx.stroke();
        ctx.lineCap = "butt";

        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(label, bx + 24, by + bh / 2 + 0.6);
      }
    }
  }
}

// ---- Attract mode demo ---------------------------------------------------
export class Demo {
  constructor() {
    this.t = 0;
    const names = ["Nova", "Ziggy", "Mochi", "Turbo", "Bubbles", "Pebble"];
    this.players = names.map((name, i) => {
      const a = (i / names.length) * TAU + 0.3;
      const orbitR = 138 + (i % 3) * 52;
      const speed = 0.3 + (i % 3) * 0.07;
      const dir = i % 2 === 0 ? 1 : -1;
      return {
        id: "demo-" + i, name, color: PALETTE[i % PALETTE.length], bot: true,
        crowns: 0, x: Math.cos(a) * orbitR, y: Math.sin(a) * orbitR,
        vx: Math.cos(a + Math.PI / 2) * 40 * dir, vy: Math.sin(a + Math.PI / 2) * 40 * dir,
        fx: -Math.cos(a), fy: -Math.sin(a), alive: true,
        dash_cd: 0.6 + i * 0.45, dash_t: 0, shield: i === 2 ? 1 : 0, mega: i === 4 ? 1 : 0,
        spawn: 0, orbitR, speed, dir, phase: a,
      };
    });
    this.pickups = [
      { id: 91, x: 132, y: -72, k: "shield" },
      { id: 92, x: -136, y: 84, k: "mega" },
    ];
  }

  update(dt) {
    dt = Math.min(dt, 0.04);
    this.t += dt;
    const ps = this.players;
    for (const p of ps) {
      p.dash_cd = Math.max(0, p.dash_cd - dt);
      p.dash_t = Math.max(0, p.dash_t - dt);
      const a = p.phase + this.t * p.speed * p.dir;
      const tx = Math.cos(a) * p.orbitR;
      const ty = Math.sin(a) * p.orbitR;
      let ax = (tx - p.x) * 1.5;
      let ay = (ty - p.y) * 1.5;
      for (const q of ps) {
        if (q === p) continue;
        const dx = p.x - q.x;
        const dy = p.y - q.y;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d < 50) {
          const push = (50 - d) * 9;
          ax += (dx / d) * push;
          ay += (dy / d) * push;
          if (p.dash_t > 0.12 && p.dash_hit !== q.id) {
            p.dash_hit = q.id;
            q.vx += (dx / d) * 260;
            q.vy += (dy / d) * 260;
          }
        }
      }
      if (p.dash_cd <= 0 && Math.random() < 0.32 * dt * 60 * 0.06) {
        p.dash_cd = 1.4 + Math.random() * 1.6;
        p.dash_t = 0.24;
        p.dash_hit = null;
        const da = Math.atan2(-p.y, -p.x) + (Math.random() - 0.5) * 1.9;
        p.vx += Math.cos(da) * 650;
        p.vy += Math.sin(da) * 650;
        p.fx = Math.cos(da);
        p.fy = Math.sin(da);
      }
      p.vx += ax * dt;
      p.vy += ay * dt;
      const drag = Math.exp(-2.2 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const dc = Math.hypot(p.x, p.y);
      if (dc > 322) {
        p.x *= 322 / dc;
        p.y *= 322 / dc;
        p.vx *= -0.35;
        p.vy *= -0.35;
      }
      if (p.dash_t > 0) {
        const sp = Math.hypot(p.vx, p.vy);
        if (sp > 40) {
          p.fx = p.vx / sp;
          p.fy = p.vy / sp;
        }
      }
    }
    // Keep cosmetic buffs cycling so the background shows them off.
    ps[2].shield = 1;
    ps[4].mega = 1;
  }

  get world() {
    return {
      players: this.players,
      pickups: this.pickups,
      arena: { r: 380, shrinking: false, shrink_in: 7 },
    };
  }
}
