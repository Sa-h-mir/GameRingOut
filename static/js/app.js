// RING OUT! browser client: networking, input, HUD and game loop.
import {
  PALETTE, CROWNS_TO_WIN, DASH_COOLDOWN, DEFAULT_NAMES, GAMES,
} from "./config.js";
import { GameAudio } from "./audio.js";
import { Renderer, Demo } from "./render.js";
import {
  LANGUAGES, detectLang, getLang, setLang, t, applyTranslations,
} from "./i18n.js";

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const el = {
  canvas: $("stage"),
  menu: $("menu"),
  langSelect: $("langSelect"),
  nameInput: $("nameInput"),
  swatches: $("swatches"),
  avatarPreview: $("avatarPreview"),
  gamePicker: $("gamePicker"),
  gameRule: $("gameRule"),
  quickBtn: $("quickBtn"),
  createBtn: $("createBtn"),
  joinForm: $("joinForm"),
  codeInput: $("codeInput"),
  inviteHint: $("inviteHint"),
  menuError: $("menuError"),
  menuSoundBtn: $("menuSoundBtn"),
  hudSoundBtn: $("hudSoundBtn"),
  hud: $("hud"),
  roomChip: $("roomChip"),
  roomCode: $("roomCode"),
  inviteBtn: $("inviteBtn"),
  leaveBtn: $("leaveBtn"),
  roundLabel: $("roundLabel"),
  goalText: $("goalText"),
  ringStatus: $("ringStatus"),
  ringStatusText: $("ringStatusText"),
  scoreboard: $("scoreboard"),
  mobileStrip: $("mobileStrip"),
  dashHint: $("dashHint"),
  dashBarFill: $("dashBarFill"),
  spectatePill: $("spectatePill"),
  lobby: $("lobby"),
  lobbyLeaveBtn: $("lobbyLeaveBtn"),
  lobbyGameHint: $("lobbyGameHint"),
  lobbyGamePicker: $("lobbyGamePicker"),
  lobbyGameRule: $("lobbyGameRule"),
  lobbyCode: $("lobbyCode"),
  lobbyMeta: $("lobbyMeta"),
  lobbyList: $("lobbyList"),
  lobbyActions: $("lobbyActions"),
  lobbyHint: $("lobbyHint"),
  addBotBtn: $("addBotBtn"),
  removeBotBtn: $("removeBotBtn"),
  startBtn: $("startBtn"),
  copyCodeBtn: $("copyCodeBtn"),
  copyLinkBtn: $("copyLinkBtn"),
  centerOverlay: $("centerOverlay"),
  countdownView: $("countdownView"),
  countdownRound: $("countdownRound"),
  countdownNumber: $("countdownNumber"),
  countdownSub: $("countdownSub"),
  resultView: $("resultView"),
  resultKicker: $("resultKicker"),
  resultCrown: $("resultCrown"),
  resultName: $("resultName"),
  resultAction: $("resultAction"),
  resultSub: $("resultSub"),
  resultDots: $("resultDots"),
  goFlash: $("goFlash"),
  toast: $("toast"),
  touchControls: $("touchControls"),
  joystick: $("joystick"),
  joystickKnob: $("joystickKnob"),
  dashBtn: $("dashBtn"),
  dashBtnCool: $("dashBtnCool"),
  loadingOverlay: $("loadingOverlay"),
  lostOverlay: $("lostOverlay"),
  lostMsg: $("lostMsg"),
  lostBackBtn: $("lostBackBtn"),
};

const renderer = new Renderer(el.canvas);
const demo = new Demo();
const audio = new GameAudio();

const app = {
  status: "menu",
  ws: null,
  myId: null,
  code: null,
  mode: null,
  snapshots: [],
  latest: null,
  latestAt: 0,
  prevPhase: null,
  connectTimer: null,
  intentionalClose: false,
  goTimer: null,
  toastTimer: null,
  lastCountdownNum: null,
  lastResultSig: "",
  lastResultKey: "",
  lastRoundLabel: null,
  lastRingText: null,
  lastRingClass: null,
  lastBoardSig: "",
  lastLobbySig: "",
  lastDashPct: -1,
  lastDashState: null,
  lastTouchShown: null,
  lastSpectateText: "",
  keys: new Set(),
  joy: { active: false, x: 0, y: 0, pointerId: null, cx: 0, cy: 0, radius: 40 },
  touchMode: false,
  lastSentAt: 0,
  lastSentX: 0,
  lastSentY: 0,
  dashQueued: false,
  colorIdx: 0,
  inviteCode: "",
  selectedGame: "sumo",
  game: null,
  lastGoalText: null,
  lastCountdownSubKey: "",
};

const ERROR_KEYS = {
  NOT_FOUND: "error.notFound",
  FULL: "error.full",
  BAD_MODE: "error.badMode",
};

const GAME_ICONS = {
  sumo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><circle cx="8.7" cy="12" r="2.7" fill="currentColor" stroke="none"/><circle cx="15.3" cy="12" r="2.7" fill="currentColor" stroke="none"/></svg>',
  hunt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.4 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.2l6.5-.9L12 2.4Z" fill="currentColor"/></svg>',
  zone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.4" stroke-dasharray="3.6 4.2"/><circle cx="12" cy="12" r="5.7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/></svg>',
  meteor: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.5 11.5 3.2 3.2M13.6 8.1 11.2 3M8.1 13.6 3 11.2" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><circle cx="15.2" cy="15.2" r="4.8" fill="currentColor"/></svg>',
  bomb: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.6" cy="14.2" r="6.7" fill="currentColor"/><path d="m14.8 9.8 2.5-2.6" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M17.2 4.4c1.2 1.2 1.1 2.8.1 3.7M19.6 2.2c2 2 1.9 4.7.3 6.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="21.6" cy="3" r="1.4" fill="currentColor"/></svg>',
};

function renderGamePicker(container, selectedId, { disabled = false, onPick = null } = {}) {
  if (!container) return;
  container.innerHTML = "";
  for (const g of GAMES) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "game-pick" + (g.id === selectedId ? " selected" : "");
    b.style.setProperty("--g", g.accent);
    b.dataset.game = g.id;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", g.id === selectedId ? "true" : "false");
    b.disabled = disabled;
    b.innerHTML = `<span class="gp-ico">${GAME_ICONS[g.id] || ""}</span><span class="gp-name"></span>`;
    const label = b.querySelector(".gp-name");
    if (label) label.textContent = t(`game.${g.id}.name`);
    if (!disabled && onPick) {
      b.addEventListener("click", () => onPick(g.id, b));
    }
    container.appendChild(b);
  }
}

function selectGame(id, save = true) {
  if (!GAMES.some((g) => g.id === id)) id = "sumo";
  app.selectedGame = id;
  renderGamePicker(el.gamePicker, id, {
    onPick: (gid) => {
      audio.unlock();
      audio.click();
      selectGame(gid);
    },
  });
  el.gameRule.textContent = t(`game.${id}.rule`);
  if (save) {
    try { localStorage.setItem("ringout_game", id); } catch (_) { /* ignore */ }
  }
}

// ---- small helpers -------------------------------------------------------
function localPlayer(state) {
  if (!state || !state.players) return null;
  return state.players.find((p) => p.id === app.myId) || null;
}

function playerById(state, id) {
  return state && state.players ? state.players.find((p) => p.id === id) || null : null;
}

function makeAvatar(color) {
  const span = document.createElement("span");
  span.className = "blob-avatar";
  span.style.setProperty("--c", color);
  span.innerHTML = '<i class="eye left"></i><i class="eye right"></i>';
  return span;
}

function crownSvg(filled, cls = "") {
  return `<svg class="crown ${filled ? "on" : ""} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.2 8.2 12 12 5l3.8 7L21 8.2 19 19H5L3 8.2Z"/></svg>`;
}

function setHidden(node, hidden) {
  if (node) node.classList.toggle("hidden", !!hidden);
}

function showToast(text, kind = "info") {
  el.toast.textContent = text;
  el.toast.className = `toast show ${kind}`;
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => {
    el.toast.className = `toast ${kind}`;
  }, 2300);
}

function showMenuError(msg) {
  el.menuError.textContent = msg || "";
}

function sanitizeName(raw) {
  const n = String(raw || "").replace(/\s+/g, " ").trim().slice(0, 14);
  return n || randomName();
}

function randomName() {
  const base = DEFAULT_NAMES[Math.floor(Math.random() * DEFAULT_NAMES.length)];
  return base + Math.floor(10 + Math.random() * 90);
}

function normalizeCode(raw) {
  return String(raw || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
}

// ---- sound ---------------------------------------------------------------
function syncSoundButtons() {
  const label = t(audio.muted ? "sound.unmute" : "sound.mute");
  for (const btn of [el.menuSoundBtn, el.hudSoundBtn]) {
    if (!btn) continue;
    btn.classList.toggle("muted", audio.muted);
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }
}

function onSoundClick(e) {
  audio.unlock();
  audio.toggleMute();
  syncSoundButtons();
  if (!audio.muted) audio.click();
  if (e && e.currentTarget) e.currentTarget.blur();
}

// ---- menu setup ----------------------------------------------------------
function loadPrefs() {
  let savedName = "";
  let savedColor = null;
  let savedGame = "sumo";
  try {
    savedName = localStorage.getItem("ringout_name") || "";
    savedColor = localStorage.getItem("ringout_color");
    savedGame = localStorage.getItem("ringout_game") || "sumo";
  } catch (_) { /* ignore */ }
  el.nameInput.value = savedName || randomName();
  const idx = Number(savedColor);
  app.colorIdx = Number.isInteger(idx) && idx >= 0 && idx < PALETTE.length ? idx : Math.floor(Math.random() * PALETTE.length);
  app.selectedGame = GAMES.some((g) => g.id === savedGame) ? savedGame : "sumo";
}

function buildSwatches() {
  el.swatches.innerHTML = "";
  PALETTE.forEach((color, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.style.setProperty("--c", color);
    b.setAttribute("role", "radio");
    b.setAttribute("aria-label", t("menu.colorNum", { n: i + 1 }));
    b.innerHTML = '<span class="blob-avatar"><i class="eye left"></i><i class="eye right"></i></span>';
    b.addEventListener("click", () => {
      selectColor(i);
      audio.unlock();
      audio.click();
    });
    el.swatches.appendChild(b);
  });
  selectColor(app.colorIdx, false);
}

function selectColor(i, save = true) {
  app.colorIdx = ((i % PALETTE.length) + PALETTE.length) % PALETTE.length;
  const color = PALETTE[app.colorIdx];
  el.avatarPreview.style.setProperty("--c", color);
  [...el.swatches.children].forEach((b, idx) => {
    const on = idx === app.colorIdx;
    b.classList.toggle("selected", on);
    b.setAttribute("aria-checked", on ? "true" : "false");
    b.tabIndex = on ? 0 : -1;
  });
  if (save) {
    try { localStorage.setItem("ringout_color", String(app.colorIdx)); } catch (_) { /* ignore */ }
  }
}

function syncLanguageUI() {
  if (!el.langSelect) return;
  el.langSelect.value = getLang();
  const label = t("menu.language");
  el.langSelect.setAttribute("aria-label", label);
  el.langSelect.title = label;
}

function syncInviteHint() {
  if (app.inviteCode) {
    el.inviteHint.textContent = t("invite.hint", { code: app.inviteCode });
    el.inviteHint.classList.remove("hidden");
  } else {
    el.inviteHint.textContent = "";
    el.inviteHint.classList.add("hidden");
  }
}

function onLanguageChanged() {
  syncLanguageUI();
  syncSoundButtons();
  syncInviteHint();
  [...el.swatches.children].forEach((b, idx) => {
    b.setAttribute("aria-label", t("menu.colorNum", { n: idx + 1 }));
  });
  // Clear cached labels so every dynamic panel redraws in the new language.
  app.lastBoardSig = "";
  app.lastLobbySig = "";
  app.lastResultSig = "";
  app.lastResultKey = "";
  app.lastRoundLabel = null;
  app.lastRingText = null;
  app.lastRingClass = null;
  app.lastSpectateText = "";
  app.lastCountdownNum = null;
  app.lastGoalText = null;
  app.lastCountdownSubKey = "";
  selectGame(app.selectedGame, false);
}

function initLanguage() {
  el.langSelect.innerHTML = "";
  for (const lang of LANGUAGES) {
    const opt = document.createElement("option");
    opt.value = lang.code;
    opt.textContent = lang.label;
    el.langSelect.appendChild(opt);
  }
  setLang(detectLang(), { persist: false, apply: false });
  applyTranslations();
  syncLanguageUI();
  el.langSelect.addEventListener("change", () => {
    setLang(el.langSelect.value);
    audio.unlock();
    audio.click();
    onLanguageChanged();
    el.langSelect.blur();
  });
}

function initMenu() {
  initLanguage();
  loadPrefs();
  selectGame(app.selectedGame, false);
  buildSwatches();
  syncSoundButtons();
  app.inviteCode = normalizeCode(new URLSearchParams(location.search).get("room") || "");
  if (app.inviteCode.length === 4) el.codeInput.value = app.inviteCode;
  syncInviteHint();
  try {
    if (window.matchMedia("(pointer: coarse)").matches) app.touchMode = true;
  } catch (_) { /* ignore */ }
  if (app.touchMode) document.body.classList.add("touch-mode");
}

function readIdentity() {
  const name = sanitizeName(el.nameInput.value);
  el.nameInput.value = name;
  try {
    localStorage.setItem("ringout_name", name);
    localStorage.setItem("ringout_color", String(app.colorIdx));
  } catch (_) { /* ignore */ }
  return name;
}

// ---- connection ----------------------------------------------------------
function setLoading(on, text = "") {
  const p = el.loadingOverlay.querySelector("p");
  if (p) p.textContent = text || t("loading.enter");
  setHidden(el.loadingOverlay, !on);
}

function connect(mode, code = "") {
  if (app.status === "connecting" || app.status === "game") return;
  audio.unlock();
  audio.click();
  const name = readIdentity();
  showMenuError("");
  app.status = "connecting";
  app.intentionalClose = false;
  app.myId = null;
  app.latest = null;
  app.snapshots = [];
  app.mode = null;
  app.code = null;
  setLoading(true, t(mode === "create" ? "loading.create" : mode === "join" ? "loading.join" : "loading.quick"));

  const proto = location.protocol === "https:" ? "wss" : "ws";
  let ws;
  try {
    ws = new WebSocket(`${proto}://${location.host}/ws`);
  } catch (_) {
    connectionFailed(t("error.open"));
    return;
  }
  app.ws = ws;
  clearTimeout(app.connectTimer);
  app.connectTimer = setTimeout(() => {
    if (ws === app.ws && app.status === "connecting") {
      app.intentionalClose = true;
      try { ws.close(); } catch (_) { /* ignore */ }
      connectionFailed(t("error.timeout"));
    }
  }, 7000);

  ws.onopen = () => {
    if (ws !== app.ws) return;
    try {
      ws.send(JSON.stringify({ t: "join", mode, code, name, color: app.colorIdx, game: app.selectedGame }));
    } catch (_) { /* ignore */ }
  };
  ws.onmessage = (ev) => handleMessage(ev.data, ws);
  ws.onclose = () => handleClose(ws);
  ws.onerror = () => { /* onclose runs next */ };
}

function connectionFailed(msg) {
  clearTimeout(app.connectTimer);
  setLoading(false);
  app.status = "menu";
  app.ws = null;
  showMenuError(msg);
}

function handleMessage(raw, ws) {
  let msg;
  try { msg = JSON.parse(raw); } catch (_) { return; }
  if (!msg || typeof msg !== "object" || ws !== app.ws) return;

  if (msg.t === "welcome") {
    onWelcome(msg);
  } else if (msg.t === "error") {
    clearTimeout(app.connectTimer);
    setLoading(false);
    app.intentionalClose = true;
    app.ws = null;
    try { ws.close(); } catch (_) { /* ignore */ }
    app.status = "menu";
    const errKey = ERROR_KEYS[msg.code];
    showMenuError(errKey ? t(errKey) : (msg.msg || t("error.generic")));
  } else if (msg.t === "state") {
    if (app.status === "game") onState(msg);
  }
}

function onWelcome(msg) {
  clearTimeout(app.connectTimer);
  app.status = "game";
  app.intentionalClose = false;
  app.myId = msg.id;
  app.code = msg.code;
  app.mode = msg.mode;
  app.game = msg.game || "sumo";
  app.snapshots = [];
  app.latest = null;
  app.latestAt = performance.now();
  app.prevPhase = null;
  app.lastCountdownNum = null;
  app.lastResultSig = "";
  app.lastResultKey = "";
  app.lastRoundLabel = null;
  app.lastRingText = null;
  app.lastRingClass = null;
  app.lastBoardSig = "";
  app.lastLobbySig = "";
  app.lastDashPct = -1;
  app.lastDashState = null;
  app.lastTouchShown = null;
  app.lastSpectateText = "";
  app.lastGoalText = null;
  app.lastCountdownSubKey = "";
  app.dashQueued = false;
  app.keys.clear();
  endJoystick();
  el.roomCode.textContent = msg.code;
  el.lobbyCode.textContent = msg.code;
  el.menu.classList.add("hidden");
  el.loadingOverlay.classList.add("hidden");
  el.lostOverlay.classList.add("hidden");
  el.hud.classList.remove("hidden");
  el.lobby.classList.add("hidden");
  el.centerOverlay.classList.add("hidden");
  el.touchControls.classList.add("hidden");
  el.spectatePill.classList.add("hidden");
  hideGoFlash();
  document.body.classList.add("in-game");
  renderer.clearParticles();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  try { history.replaceState(null, "", location.pathname); } catch (_) { /* ignore */ }
  audio.enterGame();
}

function handleClose(ws) {
  if (ws !== app.ws) return;
  if (app.intentionalClose) return;
  if (app.status === "game") {
    app.status = "lost";
    app.ws = null;
    audio.leaveGame();
    el.lobby.classList.add("hidden");
    el.centerOverlay.classList.add("hidden");
    el.touchControls.classList.add("hidden");
    el.lostMsg.textContent = t("lost.msg");
    el.lostOverlay.classList.remove("hidden");
    clearInputState();
  }
}

function leaveToMenu() {
  const ws = app.ws;
  app.intentionalClose = true;
  app.ws = null;
  clearTimeout(app.connectTimer);
  clearTimeout(app.goTimer);
  if (ws && ws.readyState <= 1) {
    try { ws.send(JSON.stringify({ t: "leave" })); } catch (_) { /* ignore */ }
    try { ws.close(); } catch (_) { /* ignore */ }
  }
  app.status = "menu";
  app.myId = null;
  app.code = null;
  app.mode = null;
  app.latest = null;
  app.snapshots = [];
  app.prevPhase = null;
  app.latestAt = 0;
  audio.leaveGame();
  clearInputState();
  renderer.clearParticles();
  el.hud.classList.add("hidden");
  el.lobby.classList.add("hidden");
  el.centerOverlay.classList.add("hidden");
  el.touchControls.classList.add("hidden");
  el.loadingOverlay.classList.add("hidden");
  el.lostOverlay.classList.add("hidden");
  el.spectatePill.classList.add("hidden");
  hideGoFlash();
  el.menu.classList.remove("hidden");
  document.body.classList.remove("in-game");
  showMenuError("");
}

// ---- state updates -------------------------------------------------------
function onState(msg) {
  const nowMs = performance.now();
  app.snapshots.push({ at: nowMs, state: msg });
  if (app.snapshots.length > 10) app.snapshots.shift();
  app.latest = msg;
  app.latestAt = nowMs;

  if (msg.events && msg.events.length) processEvents(msg.events, msg);
  if (msg.phase !== app.prevPhase) onPhaseChange(app.prevPhase, msg.phase, msg);
  app.prevPhase = msg.phase;
}

function hideGoFlash() {
  clearTimeout(app.goTimer);
  el.goFlash.classList.add("hidden");
  el.goFlash.classList.remove("show");
}

function onPhaseChange(from, to, state) {
  if (to === "countdown") {
    hideGoFlash();
    renderer.clearParticles();
    app.lastCountdownNum = null;
  } else if (to === "playing") {
    app.lastCountdownNum = null;
    if (from === "countdown") {
      showGoFlash();
      audio.go();
    }
  } else if (to === "waiting") {
    hideGoFlash();
    renderer.clearParticles();
    endJoystick();
    app.keys.clear();
  } else if (to === "round_over" || to === "match_over") {
    hideGoFlash();
  }
}

function showGoFlash() {
  el.goFlash.classList.remove("hidden");
  el.goFlash.classList.remove("show");
  void el.goFlash.offsetWidth;
  el.goFlash.classList.add("show");
  clearTimeout(app.goTimer);
  app.goTimer = setTimeout(hideGoFlash, 860);
}

function proximityVol(state, ev) {
  const me = localPlayer(state);
  if (!me || ev.x === undefined || ev.y === undefined) return 0.4;
  if (!me.alive) return 0.35;
  const d = Math.hypot(me.x - ev.x, me.y - ev.y);
  return clamp(0.32 + 0.68 * (1 - Math.min(1, d / 520)), 0.25, 1);
}

function processEvents(events, state) {
  for (const ev of events) {
    if (!ev || !ev.e) continue;
    const nearVol = proximityVol(state, ev);
    switch (ev.e) {
      case "dash": {
        if (ev.x !== undefined) {
          renderer.dashPuff(ev.x, ev.y, ev.dx || 0, ev.dy || 0, ev.color || "#ffffff", !!ev.mega);
        }
        if (ev.id === app.myId) audio.dash(1, !!ev.mega);
        else audio.dash(nearVol * 0.55, !!ev.mega);
        break;
      }
      case "hit": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        const big = !!ev.mega;
        renderer.burst(x, y, big ? "#FFD23F" : "#FFFFFF", big ? 24 : 14, big ? 380 : 270, big ? 5.5 : 4.2);
        renderer.burst(x, y, "#9BE8FF", big ? 8 : 5, 190, 3.4, { life: 0.4 });
        renderer.ring(x, y, big ? "#FFB443" : "#9BE8FF", big ? 98 : 70, big ? 9 : 6, 0.4);
        if (big) renderer.text(x, y - 30, t("fx.mega"), "#FFE15A", 21);
        const isMe = ev.by === app.myId || ev.id === app.myId;
        renderer.addShake(big ? 15 : isMe ? 10 : 5.5);
        audio.hit(big, ev.by === app.myId ? 1 : nearVol);
        break;
      }
      case "block": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.burst(x, y, "#8BEFFF", 11, 240, 3.8, { life: 0.45 });
        renderer.ring(x, y, "#65E7FF", 82, 7, 0.4);
        renderer.text(x, y - 28, t("fx.blocked"), "#9BEFFF", 19);
        if (ev.by === app.myId) renderer.addShake(5);
        audio.block(ev.by === app.myId ? 1 : nearVol);
        break;
      }
      case "pickup": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        const kind = ev.k || "mega";
        const isStar = kind === "star";
        const isShield = kind === "shield";
        const color = isStar ? "#FFE15A" : isShield ? "#66E8FF" : "#FFD23F";
        renderer.burst(x, y, color, 12, 235, 3.8, { life: 0.5 });
        renderer.ring(x, y, color, isStar ? 76 : 68, 5, 0.42);
        const label = isStar ? t("fx.star") : isShield ? t("fx.shield") : t("fx.megaDash");
        renderer.text(x, y - 30, label, color, 19);
        audio.pickup(kind, ev.id === app.myId ? 1 : nearVol * 0.6);
        break;
      }
      case "steal": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.burst(x, y, "#FFE15A", 14, 300, 4.2);
        renderer.ring(x, y, "#FFE15A", 76, 6, 0.4);
        renderer.text(x, y - 30, t("fx.steal"), "#FFE15A", 19);
        audio.steal(ev.by === app.myId ? 1 : nearVol);
        if (ev.by === app.myId) {
          showToast(t("toast.steal", { name: ev.name || t("toast.rival") }), "success");
        } else if (ev.id === app.myId) {
          showToast(t("toast.stolen", { name: ev.byName || t("toast.rival") }), "warn");
        }
        break;
      }
      case "zone_move": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.ring(x, y, "#FF7AD9", 112, 8, 0.6);
        renderer.burst(x, y, "#FF7AD9", 10, 220, 3.6, { life: 0.5 });
        showToast(t("toast.zone"), "info");
        audio.zoneMove(nearVol);
        break;
      }
      case "meteor_spawn": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.ring(x, y, "#FF9F43", ev.r || 100, 3.5, 0.5);
        audio.meteorWarn(Math.max(0.35, nearVol * 0.7));
        break;
      }
      case "meteor_boom": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        const r = ev.r || 100;
        renderer.burst(x, y, "#FF9F43", 26, 430, 6.2, { life: 0.72, drag: 2.2 });
        renderer.burst(x, y, "#FFE15A", 12, 260, 4, { life: 0.5 });
        renderer.ring(x, y, "#FF9F43", r, 10, 0.55);
        renderer.ring(x, y, "#FFFFFF", r * 0.68, 4, 0.38);
        renderer.addShake(Math.max(4, 9 * nearVol));
        audio.meteorBoom(Math.max(0.35, nearVol));
        break;
      }
      case "bomb_pass": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.ring(x, y, "#FF5D73", 64, 5, 0.38);
        renderer.burst(x, y, "#FF9F43", 8, 200, 3.4, { life: 0.4 });
        renderer.text(x, y - 30, t("fx.pass"), "#FFB36B", 18);
        audio.bombPass(ev.from === app.myId || ev.to === app.myId ? 1 : nearVol * 0.7);
        if (ev.to === app.myId) {
          showToast(t("toast.bombGot", { name: ev.fromName || t("toast.rival") }), "warn");
        } else if (ev.from === app.myId) {
          showToast(t("toast.bombPass", { name: ev.toName || t("toast.rival") }), "success");
        }
        break;
      }
      case "bomb_boom": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.koExplosion(x, y, "#FF5D73");
        renderer.ring(x, y, "#FFD23F", 150, 8, 0.5);
        renderer.addShake(20);
        audio.bombBoom(Math.max(0.5, nearVol));
        break;
      }
      case "ko": {
        const x = ev.x ?? 0;
        const y = ev.y ?? 0;
        renderer.koExplosion(x, y, ev.color || "#ffffff");
        renderer.addShake(ev.by === app.myId || ev.id === app.myId ? 16 : 8);
        audio.ko(ev.id === app.myId ? 1 : Math.max(0.5, nearVol));
        if (ev.id === app.myId) {
          if (ev.cause === "meteor") {
            showToast(t("toast.meteor"), "warn");
          } else if (ev.cause === "bomb") {
            showToast(t("toast.bomb"), "warn");
          } else {
            const by = ev.by ? playerById(state, ev.by) : null;
            showToast(by ? t("toast.koBy", { name: by.name }) : t("toast.fellOut"), "warn");
          }
        } else if (ev.by === app.myId) {
          showToast(t("toast.koYou", { name: ev.name || t("toast.rival") }), "success");
        }
        break;
      }
      case "join": {
        if (ev.x !== undefined) {
          renderer.ring(ev.x, ev.y, ev.color || "#ffffff", 72, 5, 0.5);
          renderer.burst(ev.x, ev.y, ev.color || "#ffffff", 9, 190, 3.4, { life: 0.5 });
        }
        audio.join(nearVol);
        break;
      }
      case "shrink": {
        showToast(t("toast.shrink"), "warn");
        audio.shrinkWarn();
        break;
      }
      case "round_end": {
        const w = ev.winner;
        if (w) {
          const isMe = w.id === app.myId;
          if (ev.champion) {
            renderer.confetti(w.color, 140);
            audio.champion(isMe);
          } else {
            renderer.confetti(w.color, 70);
            audio.roundWin(isMe);
          }
        } else {
          audio.lose();
        }
        break;
      }
      default:
        break;
    }
  }
}

// ---- input ---------------------------------------------------------------
const KEYMAP = {
  KeyW: [0, -1], ArrowUp: [0, -1],
  KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

function isTypingTarget(t) {
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

function getInput() {
  let x = 0;
  let y = 0;
  for (const code of app.keys) {
    const v = KEYMAP[code];
    if (v) { x += v[0]; y += v[1]; }
  }
  if (Math.hypot(x, y) > 1) {
    const m = Math.hypot(x, y);
    x /= m;
    y /= m;
  }
  if (app.joy.active) {
    const jm = Math.hypot(app.joy.x, app.joy.y);
    if (jm > 0.16) {
      x = app.joy.x;
      y = app.joy.y;
      const m = Math.hypot(x, y);
      if (m > 1) { x /= m; y /= m; }
    } else if (app.joy.pointerId !== null) {
      x = 0;
      y = 0;
    }
  }
  return { x, y };
}

function sendInputNow() {
  if (!app.ws || app.ws.readyState !== 1) return;
  const inp = getInput();
  const payload = { t: "input", mx: Math.round(inp.x * 100) / 100, my: Math.round(inp.y * 100) / 100 };
  if (app.dashQueued) {
    payload.dash = true;
    app.dashQueued = false;
  }
  try { app.ws.send(JSON.stringify(payload)); } catch (_) { /* ignore */ }
  app.lastSentAt = performance.now();
  app.lastSentX = inp.x;
  app.lastSentY = inp.y;
}

function requestDash() {
  if (app.status !== "game" || !app.latest) return;
  const st = app.latest;
  const me = localPlayer(st);
  if (!me || !me.alive || st.phase !== "playing") return;
  app.dashQueued = true;
  sendInputNow();
}

function inputTick(nowMs) {
  if (!app.ws || app.ws.readyState !== 1) return;
  if (app.dashQueued) {
    sendInputNow();
    return;
  }
  const inp = getInput();
  const changed = Math.abs(inp.x - app.lastSentX) > 0.025 || Math.abs(inp.y - app.lastSentY) > 0.025;
  if ((changed && nowMs - app.lastSentAt >= 24) || nowMs - app.lastSentAt >= 150) {
    sendInputNow();
  }
}

function clearInputState() {
  app.keys.clear();
  app.dashQueued = false;
  endJoystick();
  el.dashBtn.classList.remove("pressed");
}

function onKeyDown(e) {
  if (isTypingTarget(e.target)) {
    if (e.code === "Enter" && e.target === el.nameInput) {
      e.preventDefault();
      connect("quick");
    }
    return;
  }
  if (app.status !== "game") return;
  if (KEYMAP[e.code]) {
    e.preventDefault();
    app.keys.add(e.code);
  } else if (e.code === "Space") {
    e.preventDefault();
    if (!e.repeat) requestDash();
  }
}

function onKeyUp(e) {
  app.keys.delete(e.code);
}

// joystick
function updateJoystickFromEvent(e) {
  const j = app.joy;
  const dx = e.clientX - j.cx;
  const dy = e.clientY - j.cy;
  const d = Math.hypot(dx, dy);
  const max = j.radius;
  let kx = 0;
  let ky = 0;
  if (d > 0) {
    const cl = Math.min(d, max);
    kx = (dx / d) * cl;
    ky = (dy / d) * cl;
    const mag = d / max;
    if (mag > 0.16) {
      j.x = (dx / d) * Math.min(1, mag);
      j.y = (dy / d) * Math.min(1, mag);
      j.active = true;
    } else {
      j.x = 0;
      j.y = 0;
      j.active = false;
    }
  }
  el.joystickKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;
}

function endJoystick() {
  const j = app.joy;
  j.active = false;
  j.x = 0;
  j.y = 0;
  j.pointerId = null;
  if (el.joystickKnob) el.joystickKnob.style.transform = "translate(0px, 0px)";
}

function initInput() {
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", () => {
    app.keys.clear();
    endJoystick();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      app.keys.clear();
      endJoystick();
    }
  });

  el.joystick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    audio.unlock();
    if (app.joy.pointerId !== null) return;
    app.joy.pointerId = e.pointerId;
    try { el.joystick.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const r = el.joystick.getBoundingClientRect();
    app.joy.cx = r.left + r.width / 2;
    app.joy.cy = r.top + r.height / 2;
    app.joy.radius = r.width * 0.32;
    updateJoystickFromEvent(e);
  });
  el.joystick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== app.joy.pointerId) return;
    e.preventDefault();
    updateJoystickFromEvent(e);
  });
  const stopJoy = (e) => {
    if (app.joy.pointerId === null || (e && e.pointerId !== undefined && e.pointerId !== app.joy.pointerId)) return;
    endJoystick();
  };
  el.joystick.addEventListener("pointerup", stopJoy);
  el.joystick.addEventListener("pointercancel", stopJoy);
  el.joystick.addEventListener("lostpointercapture", stopJoy);

  el.dashBtn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    audio.unlock();
    el.dashBtn.classList.add("pressed");
    requestDash();
  });
  const stopDash = () => el.dashBtn.classList.remove("pressed");
  el.dashBtn.addEventListener("pointerup", stopDash);
  el.dashBtn.addEventListener("pointercancel", stopDash);
  el.dashBtn.addEventListener("pointerleave", stopDash);
  el.dashBtn.addEventListener("contextmenu", (e) => e.preventDefault());

  el.canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse") {
      audio.unlock();
      requestDash();
    }
  });

  window.addEventListener("touchstart", () => {
    if (!app.touchMode) {
      app.touchMode = true;
      document.body.classList.add("touch-mode");
      app.lastTouchShown = null;
    }
  }, { passive: true, once: true });

  window.addEventListener("pointerdown", () => audio.unlock(), { passive: true, capture: true });
}

// ---- UI sync -------------------------------------------------------------
function sortedPlayers(state) {
  const scoreGame = state.game === "hunt" || state.game === "zone";
  return [...state.players].sort((a, b) => {
    if (b.crowns !== a.crowns) return b.crowns - a.crowns;
    if (scoreGame && (b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
    const aOut = state.phase === "playing" && !a.alive ? 1 : 0;
    const bOut = state.phase === "playing" && !b.alive ? 1 : 0;
    if (aOut !== bOut) return aOut - bOut;
    return a.name.localeCompare(b.name);
  });
}

function syncBoards(state) {
  const phase = state.phase;
  const game = state.game || "sumo";
  const showScore = game === "hunt" || game === "zone";
  const boardPhase = phase === "playing" ? "playing" : "idle";
  const sig = game + "|" + (state.target || 0) + "|" + boardPhase + "|" + state.players.map((p) => `${p.id}:${p.name}:${p.color}:${p.crowns}:${showScore ? Math.floor(p.score || 0) : 0}:${p.alive ? 1 : 0}`).join(",");
  if (sig === app.lastBoardSig) return;
  app.lastBoardSig = sig;

  const sorted = sortedPlayers(state);
  const total = state.crowns_to_win || CROWNS_TO_WIN;

  el.scoreboard.innerHTML = "";
  const head = document.createElement("div");
  head.className = "score-head";
  const headL = document.createElement("span");
  headL.textContent = t("board.fighters");
  const headR = document.createElement("span");
  headR.textContent = t("hud.firstTo", { n: total });
  head.append(headL, headR);
  el.scoreboard.appendChild(head);

  for (const p of sorted) {
    const out = phase === "playing" && !p.alive;
    const row = document.createElement("div");
    row.className = "score-row" + (p.id === app.myId ? " me" : "") + (out ? " out" : "");
    const dot = document.createElement("span");
    dot.className = "score-dot";
    dot.style.setProperty("--c", p.color);
    const name = document.createElement("span");
    name.className = "score-name";
    name.textContent = p.name;
    if (p.id === app.myId) {
      const tag = document.createElement("em");
      tag.className = "you-tag";
      tag.textContent = t("board.you");
      name.appendChild(tag);
    }
    row.append(dot, name);
    if (showScore && !out) {
      const pts = document.createElement("span");
      pts.className = "score-points" + (game === "zone" ? " zone" : "");
      pts.textContent = game === "hunt" ? `★ ${Math.floor(p.score || 0)}` : String(Math.floor(p.score || 0));
      row.appendChild(pts);
    }
    if (out) {
      const outTag = document.createElement("span");
      outTag.className = "out-tag";
      outTag.textContent = t("board.out");
      row.appendChild(outTag);
    } else {
      const crowns = document.createElement("span");
      crowns.className = "score-crowns";
      crowns.innerHTML = Array.from({ length: total }, (_, i) => crownSvg(i < p.crowns)).join("");
      row.appendChild(crowns);
    }
    el.scoreboard.appendChild(row);
  }

  el.mobileStrip.innerHTML = "";
  for (const p of sorted) {
    const out = phase === "playing" && !p.alive;
    const chip = document.createElement("span");
    chip.className = "m-chip" + (p.id === app.myId ? " me" : "") + (out ? " out" : "");
    const dot = document.createElement("i");
    dot.style.setProperty("--c", p.color);
    const b = document.createElement("b");
    b.textContent = p.name;
    const star = document.createElement("span");
    star.className = "m-crowns";
    star.textContent = out ? t("board.out") : `★${p.crowns}`;
    if (showScore && !out) {
      const pts = document.createElement("span");
      pts.className = "m-pts";
      pts.textContent = game === "hunt" ? `★${Math.floor(p.score || 0)}` : String(Math.floor(p.score || 0));
      chip.append(dot, b, pts, star);
    } else {
      chip.append(dot, b, star);
    }
    el.mobileStrip.appendChild(chip);
  }
}

function syncLobbyGame(state, isHost) {
  const game = state.game || "sumo";
  el.lobbyGameHint.textContent = t(isHost ? "lobby.hostGame" : "lobby.guestGame");
  renderGamePicker(el.lobbyGamePicker, game, {
    disabled: !isHost,
    onPick: (gid) => {
      audio.unlock();
      if (!app.ws || app.ws.readyState !== 1) return;
      audio.click();
      try { app.ws.send(JSON.stringify({ t: "set_game", game: gid })); } catch (_) { /* ignore */ }
    },
  });
  el.lobbyGameRule.textContent = t(`game.${game}.rule`);
}

function syncLobby(state) {
  const isHost = state.host === app.myId;
  const sig = [
    state.host, isHost, state.game || "sumo", state.target || 0, state.crowns_to_win || CROWNS_TO_WIN,
    JSON.stringify(state.last_champion || null),
    state.players.map((p) => `${p.id}:${p.name}:${p.color}:${p.bot ? 1 : 0}`).join(","),
  ].join("|");
  if (sig === app.lastLobbySig) return;
  app.lastLobbySig = sig;

  el.lobbyCode.textContent = state.code;
  syncLobbyGame(state, isHost);
  const hostP = playerById(state, state.host);
  el.lobbyMeta.textContent = t("lobby.meta", { count: state.players.length, n: state.crowns_to_win || CROWNS_TO_WIN });

  el.lobbyList.innerHTML = "";
  if (state.last_champion) {
    const banner = document.createElement("div");
    banner.className = "last-champ";
    const ico = document.createElement("span");
    ico.className = "last-champ-ico";
    ico.innerHTML = crownSvg(true);
    const txt = document.createElement("span");
    txt.textContent = t("lobby.lastChamp", { name: state.last_champion.name });
    banner.append(ico, txt);
    el.lobbyList.appendChild(banner);
  }

  const host = state.players.find((p) => p.id === state.host);
  const others = state.players.filter((p) => !p.bot && p.id !== state.host);
  const bots = state.players.filter((p) => p.bot);
  const ordered = [...(host ? [host] : []), ...others, ...bots];

  const grid = document.createElement("div");
  grid.className = "lobby-grid";
  for (const p of ordered) {
    const row = document.createElement("div");
    row.className = "lobby-player" + (p.id === app.myId ? " me" : "");
    row.appendChild(makeAvatar(p.color));
    const nm = document.createElement("span");
    nm.className = "lobby-name";
    nm.textContent = p.name;
    row.appendChild(nm);
    const tags = document.createElement("span");
    tags.className = "lobby-tags";
    if (p.id === state.host) {
      const hostIco = document.createElement("span");
      hostIco.className = "host-crown";
      hostIco.title = t("board.host");
      hostIco.innerHTML = crownSvg(true);
      tags.appendChild(hostIco);
    }
    if (p.id === app.myId) {
      const youTag = document.createElement("span");
      youTag.className = "tag you";
      youTag.textContent = t("board.you");
      tags.appendChild(youTag);
    }
    if (p.bot) {
      const botTag = document.createElement("span");
      botTag.className = "tag bot";
      botTag.textContent = t("board.bot");
      tags.appendChild(botTag);
    }
    row.appendChild(tags);
    grid.appendChild(row);
  }
  el.lobbyList.appendChild(grid);

  el.lobbyActions.classList.toggle("waiting-host", !isHost);
  el.addBotBtn.disabled = state.players.length >= 8;
  el.removeBotBtn.disabled = bots.length === 0;
  if (isHost) {
    el.lobbyHint.textContent = state.players.length < 2
      ? t("lobby.solo")
      : t("lobby.hostHint");
  } else {
    el.lobbyHint.textContent = hostP
      ? t("lobby.waitingFor", { name: hostP.name })
      : t("lobby.waiting");
  }
}

function syncResult(state, endsIn) {
  const totalCrowns = state.crowns_to_win || CROWNS_TO_WIN;
  let champ = false;
  let color = null;
  let name = "";
  let action = "";
  let kicker = "";
  let sub = "";
  let crowns = 0;

  if (state.phase === "match_over") {
    const w = state.champion || state.round_winner;
    if (!w) return;
    champ = true;
    color = w.color;
    name = w.name;
    action = t("result.actionChampion");
    kicker = t(w.id === app.myId ? "result.kickerChampionMe" : "result.kickerMatchOver");
    sub = t(state.mode === "public" ? "result.subPublic" : "result.subPrivate");
    crowns = w.crowns || totalCrowns;
  } else {
    const nextIn = Math.max(1, Math.ceil(endsIn));
    const w = state.round_winner;
    if (w) {
      color = w.color;
      name = w.name;
      action = t("result.actionRound");
      kicker = w.id === app.myId ? t("result.kickerRoundMe") : t("result.kickerRoundOver", { n: state.round });
      sub = t("result.subNext", { n: nextIn });
      crowns = w.crowns || 0;
    } else {
      name = t("result.drawName");
      action = t("result.drawAction");
      kicker = t("result.kickerRoundOver", { n: state.round });
      sub = t("result.subNext", { n: nextIn });
      crowns = 0;
    }
  }

  const sig = [state.phase, state.round, kicker, name, action, sub, crowns, color, champ].join("|");
  if (sig === app.lastResultSig) return;
  app.lastResultSig = sig;

  const key = [state.phase, state.round, kicker, name, action, champ].join("|");
  const isNewKey = key !== app.lastResultKey;
  app.lastResultKey = key;

  el.resultKicker.textContent = kicker;
  el.resultName.textContent = name;
  el.resultName.style.setProperty("--name-color", champ ? "#FFE15A" : (color || "#ffffff"));
  el.resultAction.textContent = action;
  el.resultSub.textContent = sub;
  el.resultView.classList.toggle("champion", champ);
  setHidden(el.resultCrown, !color);
  el.resultCrown.style.setProperty("--crown-color", champ ? "#FFD23F" : (color || "#FFD23F"));
  el.resultDots.innerHTML = "";
  if (color) {
    for (let i = 0; i < totalCrowns; i++) {
      const s = document.createElement("span");
      s.className = "crown-dot" + (i < crowns ? " filled" : "");
      s.innerHTML = crownSvg(i < crowns);
      el.resultDots.appendChild(s);
    }
  }
  if (isNewKey) {
    el.resultView.classList.remove("pop");
    void el.resultView.offsetWidth;
    el.resultView.classList.add("pop");
  }
}

function updateTouchControls(show) {
  if (show && !app.touchMode) show = false;
  if (app.lastTouchShown !== show) {
    app.lastTouchShown = show;
    setHidden(el.touchControls, !show);
    if (!show) endJoystick();
  }
}

function syncDashUI(state, me) {
  const playing = state.phase === "playing";
  const alive = !!(playing && me && me.alive);
  const cd = me ? Math.max(0, me.dash_cd || 0) : 0;
  const pct = alive ? clamp(1 - cd / DASH_COOLDOWN, 0, 1) : 0;
  const pctInt = Math.round(pct * 100);
  const ready = alive && cd <= 0.03;
  const dashState = ready ? "ready" : alive ? "cooling" : "idle";

  if (pctInt !== app.lastDashPct) {
    app.lastDashPct = pctInt;
    el.dashBarFill.style.width = `${pctInt}%`;
    const remainDeg = Math.round((1 - pct) * 360);
    el.dashBtnCool.style.background = pctInt >= 100
      ? "none"
      : `conic-gradient(rgba(5,8,22,0.62) ${remainDeg}deg, rgba(5,8,22,0) ${remainDeg}deg)`;
  }
  if (dashState !== app.lastDashState) {
    app.lastDashState = dashState;
    el.dashHint.classList.toggle("ready", dashState === "ready");
    el.dashHint.classList.toggle("cooling", dashState === "cooling");
    el.dashHint.classList.toggle("idle", dashState === "idle");
    el.dashBtn.classList.toggle("ready", dashState === "ready");
    el.dashBtn.classList.toggle("cooling", dashState === "cooling");
  }
}

function syncUI(nowMs) {
  const st = app.latest;
  if (!st) return;
  const elapsed = Math.max(0, (nowMs - app.latestAt) / 1000);
  const endsIn = Math.max(0, (st.ends_in || 0) - elapsed);
  const phase = st.phase;
  const game = st.game || "sumo";
  const me = localPlayer(st);

  // Lobby
  const inLobby = phase === "waiting";
  setHidden(el.lobby, !inLobby);
  el.hud.classList.toggle("lobby-mode", inLobby);
  if (inLobby) syncLobby(st);

  // Center overlay
  if (phase === "countdown") {
    setHidden(el.centerOverlay, false);
    setHidden(el.countdownView, false);
    setHidden(el.resultView, true);
    setHidden(el.lobby, true);
    el.hud.classList.remove("lobby-mode");
    app.lastResultSig = "";
    app.lastResultKey = "";
    const subKey = game === "sumo" ? "countdown.sub" : `countdown.sub.${game}`;
    const subSig = `${subKey}|${getLang()}`;
    if (subSig !== app.lastCountdownSubKey) {
      app.lastCountdownSubKey = subSig;
      el.countdownSub.textContent = t(subKey);
    }
    const num = Math.max(1, Math.ceil(endsIn - 0.02));
    el.countdownRound.textContent = st.round > 0 ? t("hud.round", { n: st.round }) : t("countdown.getReady");
    if (num !== app.lastCountdownNum) {
      app.lastCountdownNum = num;
      el.countdownNumber.textContent = String(num);
      el.countdownNumber.classList.remove("tick");
      void el.countdownNumber.offsetWidth;
      el.countdownNumber.classList.add("tick");
      audio.count(num);
    }
  } else if (phase === "round_over" || phase === "match_over") {
    const valid = phase === "round_over" || !!(st.champion || st.round_winner);
    setHidden(el.centerOverlay, !valid);
    setHidden(el.countdownView, true);
    setHidden(el.resultView, !valid);
    setHidden(el.lobby, true);
    if (!st.round_winner && phase === "round_over") el.resultView.classList.remove("champion");
    if (valid) syncResult(st, endsIn);
  } else {
    setHidden(el.centerOverlay, true);
    app.lastResultSig = "";
    app.lastResultKey = "";
    app.lastCountdownNum = null;
  }

  // Round + ring status
  const totalCrowns = st.crowns_to_win || CROWNS_TO_WIN;
  const goalLabel = t("hud.firstTo", { n: totalCrowns });
  if (goalLabel !== app.lastGoalText) {
    app.lastGoalText = goalLabel;
    el.goalText.textContent = goalLabel;
  }
  const roundLabel = inLobby ? t("hud.lobby") : st.round > 0 ? t("hud.round", { n: st.round }) : t("countdown.getReady");
  if (roundLabel !== app.lastRoundLabel) {
    app.lastRoundLabel = roundLabel;
    el.roundLabel.textContent = roundLabel;
  }
  let ringText = "";
  let ringCls = "";
  if (phase === "waiting") {
    ringText = t("ring.waiting");
  } else if (phase === "countdown") {
    ringText = t("ring.ready");
  } else if (phase === "round_over" || phase === "match_over") {
    ringText = t("ring.over");
  } else if (phase === "playing") {
    if (game === "sumo") {
      if (st.arena && st.arena.shrinking) {
        ringText = t("ring.shrinking");
        ringCls = "danger";
      } else {
        const s = st.arena ? st.arena.shrink_in || 0 : 0;
        if (s > 0.05) {
          ringText = t("ring.shrinksIn", { n: Math.ceil(s) });
          ringCls = s <= 3 ? "urgent" : "";
        } else {
          ringText = t("ring.shrinking");
          ringCls = "danger";
        }
      }
    } else if (game === "hunt") {
      const target = st.target || 5;
      const mine = me ? Math.floor(me.score || 0) : 0;
      ringText = t("ring.hunt", { n: target, s: mine });
      ringCls = target - mine <= 1 ? "urgent" : "";
    } else if (game === "zone") {
      const z = st.zone;
      let inCount = 0;
      let meIn = false;
      if (z) {
        for (const p of st.players) {
          if (!p.alive) continue;
          if (Math.hypot(p.x - z.x, p.y - z.y) <= z.r - 4) {
            inCount += 1;
            if (me && p.id === me.id) meIn = true;
          }
        }
      }
      if (meIn && inCount === 1) {
        ringText = t("ring.zoneSolo", { n: z && z.rate ? z.rate : 16 });
        ringCls = "";
      } else if (inCount > 1) {
        ringText = t("ring.zoneContest");
        ringCls = "urgent";
      } else {
        ringText = t("ring.zoneHint");
        ringCls = "";
      }
    } else if (game === "meteor") {
      ringText = t("ring.meteor");
      ringCls = "danger";
    } else if (game === "bomb") {
      const b = st.bomb;
      if (b && b.holder) {
        const holder = playerById(st, b.holder);
        const s = Math.max(0, Math.ceil(b.fuse || 0));
        if (b.holder === app.myId) ringText = t("ring.bombYou", { s });
        else ringText = t("ring.bombOther", { name: holder ? holder.name : t("toast.rival"), s });
        ringCls = s <= 1 ? "danger" : "urgent";
      } else {
        ringText = t("ring.bombNone");
        ringCls = "";
      }
    }
  }
  if (ringText !== app.lastRingText || ringCls !== app.lastRingClass) {
    app.lastRingText = ringText;
    app.lastRingClass = ringCls;
    el.ringStatusText.textContent = ringText;
    el.ringStatus.className = `ring-status ${ringCls}`;
  }

  syncBoards(st);
  syncDashUI(st, me);

  // Spectate pill
  let spectate = "";
  if (phase === "playing" && me && !me.alive) {
    const aliveCount = st.players.filter((p) => p.alive).length;
    spectate = t("spectate", { n: aliveCount });
  }
  if (spectate !== app.lastSpectateText) {
    app.lastSpectateText = spectate;
    if (spectate) el.spectatePill.textContent = spectate;
    setHidden(el.spectatePill, !spectate);
  }

  updateTouchControls(phase === "playing" && !!(me && me.alive));
}

// ---- snapshot interpolation ---------------------------------------------
function interpolateWorld(nowMs) {
  const buf = app.snapshots;
  if (!buf.length) return null;
  const latest = buf[buf.length - 1].state;
  if (buf.length === 1) {
    return {
      players: latest.players, pickups: latest.pickups, arena: latest.arena,
      game: latest.game, phase: latest.phase, zone: latest.zone,
      hazards: latest.hazards || [], bomb: latest.bomb || null,
    };
  }
  const target = nowMs - 55;
  let a = buf[buf.length - 1];
  let b = a;
  if (target <= buf[0].at) {
    a = b = buf[0];
  } else if (target >= buf[buf.length - 1].at) {
    a = buf[buf.length - 2];
    b = buf[buf.length - 1];
  } else {
    for (let i = buf.length - 2; i >= 0; i--) {
      if (buf[i].at <= target) {
        a = buf[i];
        b = buf[i + 1];
        break;
      }
    }
  }
  let alpha = 0;
  if (b.at > a.at) alpha = clamp((target - a.at) / (b.at - a.at), 0, 1);
  const sa = a.state;
  const sb = b.state;

  let players;
  if (sa.phase !== sb.phase || sb.phase !== "playing") {
    players = sb.players;
  } else {
    const amap = new Map(sa.players.map((p) => [p.id, p]));
    players = sb.players.map((pb) => {
      if (!pb.alive) return pb;
      const pa = amap.get(pb.id);
      if (!pa || !pa.alive) return pb;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      if (Math.hypot(dx, dy) > 260) return pb;
      let fx = pb.fx;
      let fy = pb.fy;
      if (pa.fx !== undefined && pb.fx !== undefined) {
        fx = pa.fx + (pb.fx - pa.fx) * alpha;
        fy = pa.fy + (pb.fy - pa.fy) * alpha;
        const m = Math.hypot(fx, fy) || 1;
        fx /= m;
        fy /= m;
      }
      return {
        ...pb,
        x: pa.x + dx * alpha,
        y: pa.y + dy * alpha,
        fx, fy,
        vx: pa.vx + ((pb.vx || 0) - (pa.vx || 0)) * alpha,
        vy: pa.vy + ((pb.vy || 0) - (pa.vy || 0)) * alpha,
      };
    });
  }
  const arena = { ...sb.arena };
  if (sa.phase === "playing" && sb.phase === "playing" && sa.arena && sb.arena) {
    arena.r = sa.arena.r + (sb.arena.r - sa.arena.r) * alpha;
  }

  let hazards = sb.hazards || [];
  if (sa.phase === "playing" && sb.phase === "playing" && sa.hazards && sa.hazards.length) {
    const hmap = new Map(sa.hazards.map((h) => [h.id, h]));
    hazards = hazards.map((hb) => {
      const ha = hmap.get(hb.id);
      if (!ha) return hb;
      if (Math.hypot(hb.x - ha.x, hb.y - ha.y) > 120) return hb;
      return {
        ...hb,
        x: ha.x + (hb.x - ha.x) * alpha,
        y: ha.y + (hb.y - ha.y) * alpha,
        t: Math.max(0, ha.t + (hb.t - ha.t) * alpha),
      };
    });
  }

  return {
    players, pickups: sb.pickups, arena,
    game: sb.game || "sumo", phase: sb.phase, zone: sb.zone || null,
    hazards, bomb: sb.bomb || null,
  };
}

// ---- copy helpers --------------------------------------------------------
async function copyText(text, okMsg) {
  let ok = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      ok = true;
    }
  } catch (_) { ok = false; }
  if (!ok) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    } catch (_) { ok = false; }
  }
  showToast(ok ? okMsg : t("error.copy"), ok ? "success" : "warn");
  audio.click();
}

function inviteLink() {
  return `${location.origin}${location.pathname}?room=${app.code || ""}`;
}

// ---- event wiring --------------------------------------------------------
function init() {
  initMenu();
  initInput();

  el.menuSoundBtn.addEventListener("click", onSoundClick);
  el.hudSoundBtn.addEventListener("click", onSoundClick);

  el.quickBtn.addEventListener("click", () => connect("quick"));
  el.createBtn.addEventListener("click", () => connect("create"));
  el.codeInput.addEventListener("input", () => {
    el.codeInput.value = normalizeCode(el.codeInput.value);
  });
  el.joinForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = normalizeCode(el.codeInput.value);
    if (code.length !== 4) {
      showMenuError(t("error.code"));
      el.codeInput.focus();
      return;
    }
    connect("join", code);
  });
  el.leaveBtn.addEventListener("click", () => { audio.click(); leaveToMenu(); });
  el.lobbyLeaveBtn.addEventListener("click", () => { audio.click(); leaveToMenu(); });
  el.lostBackBtn.addEventListener("click", () => leaveToMenu());
  el.roomChip.addEventListener("click", () => {
    if (app.code) copyText(app.code, t("copy.room", { code: app.code }));
  });
  el.inviteBtn.addEventListener("click", () => {
    if (app.code) copyText(inviteLink(), t("copy.invite"));
  });
  el.copyCodeBtn.addEventListener("click", () => {
    if (app.code) copyText(app.code, t("copy.room", { code: app.code }));
  });
  el.copyLinkBtn.addEventListener("click", () => {
    if (app.code) copyText(inviteLink(), t("copy.invite"));
  });

  el.startBtn.addEventListener("click", () => {
    audio.click();
    if (app.ws && app.ws.readyState === 1) {
      try { app.ws.send(JSON.stringify({ t: "start" })); } catch (_) { /* ignore */ }
    }
  });
  el.addBotBtn.addEventListener("click", () => {
    audio.click();
    if (app.ws && app.ws.readyState === 1 && !el.addBotBtn.disabled) {
      try { app.ws.send(JSON.stringify({ t: "add_bot" })); } catch (_) { /* ignore */ }
    }
  });
  el.removeBotBtn.addEventListener("click", () => {
    audio.click();
    if (app.ws && app.ws.readyState === 1 && !el.removeBotBtn.disabled) {
      try { app.ws.send(JSON.stringify({ t: "remove_bot" })); } catch (_) { /* ignore */ }
    }
  });

  // Clicking menu buttons should not leave focus on them for Space presses.
  for (const btn of [el.quickBtn, el.createBtn, el.startBtn, el.leaveBtn, el.lobbyLeaveBtn, el.inviteBtn, el.roomChip]) {
    btn.addEventListener("click", () => { if (btn.blur) btn.blur(); });
  }
}

let lastFrame = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastFrame) / 1000));
  lastFrame = nowMs;
  if (app.status === "game" && app.latest) {
    const world = interpolateWorld(nowMs);
    renderer.render(world || app.latest, app.myId, dt, true);
    syncUI(nowMs);
    inputTick(nowMs);
  } else {
    demo.update(dt);
    renderer.render(demo.world, null, dt, false);
  }
  requestAnimationFrame(frame);
}

init();
requestAnimationFrame(frame);
