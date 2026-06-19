import "./style.css";
import { Game, TIME_SCALE } from "./game";
import { Renderer } from "./render";
import { render, renderTracer, hofHtml, treeHtml, gameOverHtml, doctrinePickerHtml, relicDraftHtml, founderPickerHtml, newsHtml, raceCardHtml, racerCardHtml, breedRevealHtml, type UIEls } from "./ui";
import { type Meta, freshMeta } from "./meta";

const SAVE_KEY = "stableracer.save";
const META_KEY = "stableracer.meta";

function loadMeta(): Meta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) return { ...freshMeta(), ...JSON.parse(raw) };
  } catch { /* ignore corrupt meta */ }
  return freshMeta();
}
function saveMeta() {
  try { localStorage.setItem(META_KEY, JSON.stringify(game.meta)); } catch { /* ignore */ }
}

const canvas = document.getElementById("track") as HTMLCanvasElement;
const gid = (id: string) => document.getElementById(id)!;
const els: UIEls = {
  hud: gid("hud"),
  program: gid("program"),
  stable: gid("stable"),
  standings: gid("standings"),
  news: gid("news"),
  breed: gid("breed"),
  shop: gid("shop"),
  racestandings: gid("racestandings"),
  racecontrols: gid("racecontrols"),
  tracer: gid("tracer"),
  dashboard: gid("dashboard"),
  raceview: gid("raceview"),
  toast: gid("toast"),
};

const renderer = new Renderer(canvas);
const modal = document.getElementById("modal")!;
const banner = document.getElementById("phasebanner")!;
const game = new Game(loadMeta());

// ---- state-transition announcements ----
let lastPhase = game.phase;
let lastDay = game.day;
function announce(title: string, sub: string, cls: string) {
  banner.className = "phase-banner " + cls;
  banner.innerHTML = `<div class="pb-title">${title}</div>` + (sub ? `<div class="pb-sub">${sub}</div>` : "");
  void banner.offsetWidth; // restart the CSS animation
  banner.classList.add("show");
}
function phaseBanner() {
  switch (game.phase) {
    case "qual": return announce("QUALIFYING", "Your rested racers each run a lap", "ph-qual");
    case "pick": return announce("PICK YOUR RACER", "Choose one to enter", "ph-pick");
    case "race": return announce("GO!", "", "ph-race");
    case "result": return announce("FINISH", "", "ph-result");
    case "select": return announce("PADDOCK", `Day ${game.day} · ${game.weekday()}`, "ph-select");
  }
}
function checkTransition() {
  if (game.runOver || game.choosingDoctrine || game.choosingFounder) return; // overlays cover it
  if (game.phase !== lastPhase) {
    phaseBanner();
    lastPhase = game.phase;
    lastDay = game.day;
  } else if (game.day !== lastDay && game.phase === "select") {
    announce(`DAY ${game.day}`, game.weekday(), "ph-day");
    lastDay = game.day;
  }
}

// Auto-load a saved run if present (it resumes mid-run, skipping the pickers).
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) game.loadSave(JSON.parse(raw));
} catch { /* ignore corrupt save */ }

function rerender() {
  render(game, els);
  checkTransition(); // flash a banner when the basic game state changes
  saveMeta(); // meta (Hall of Fame, founders, unlocks) persists across runs
  if (game.runOver) {
    modal.innerHTML = gameOverHtml(game);
    modal.classList.remove("hidden");
  } else if (game.choosingDoctrine) {
    modal.innerHTML = doctrinePickerHtml(game);
    modal.classList.remove("hidden");
  } else if (game.choosingFounder) {
    modal.innerHTML = founderPickerHtml(game);
    modal.classList.remove("hidden");
  } else if (game.choosingRelic) {
    modal.innerHTML = relicDraftHtml(game);
    modal.classList.remove("hidden");
  } else if (game.breedReveal) {
    modal.innerHTML = breedRevealHtml(game);
    modal.classList.remove("hidden");
  }
}
rerender();

modal.addEventListener("click", (e) => {
  // can't dismiss the run-flow overlays
  if (e.target === modal && !game.runOver && !game.choosingDoctrine && !game.choosingFounder && !game.choosingRelic && !game.breedReveal)
    modal.classList.add("hidden");
});

// ---------- event delegation ----------
document.body.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
  if (!btn) return;
  const act = btn.dataset.act!;
  const i = btn.dataset.i ? parseInt(btn.dataset.i, 10) : -1;
  game.message = "";

  switch (act) {
    case "action":
      game.doAction();
      break;
    case "skip":
      game.message = game.skipRace();
      break;
    case "sim":
      game.simRace();
      break;
    case "simfinish":
      game.simFinish();
      break;
    case "spectate":
      game.spectateRace();
      break;
    case "save":
      try {
        localStorage.setItem(SAVE_KEY, JSON.stringify(game.toSave()));
        game.message = "Game saved.";
      } catch {
        game.message = "Save failed.";
      }
      break;
    case "hof":
      modal.innerHTML = hofHtml(game);
      modal.classList.remove("hidden");
      return;
    case "news":
      modal.innerHTML = newsHtml(game);
      modal.classList.remove("hidden");
      return;
    case "racecard":
      modal.innerHTML = raceCardHtml(game, i);
      modal.classList.remove("hidden");
      return;
    case "tree": {
      const s = game.stable[i];
      if (s && s.kind === "pet") {
        modal.innerHTML = treeHtml(game, s.pet.id);
        modal.classList.remove("hidden");
      }
      return;
    }
    case "treeid": {
      const id = btn.dataset.id ? parseInt(btn.dataset.id, 10) : 0;
      if (id) {
        modal.innerHTML = treeHtml(game, id);
        modal.classList.remove("hidden");
      }
      return;
    }
    case "racercard": {
      const id = btn.dataset.id ? parseInt(btn.dataset.id, 10) : 0;
      if (id) {
        modal.innerHTML = racerCardHtml(game, id);
        modal.classList.remove("hidden");
      }
      return;
    }
    case "closemodal":
      modal.classList.add("hidden");
      return;
    case "newrun":
      game.newRun();
      localStorage.removeItem(SAVE_KEY);
      modal.classList.add("hidden");
      break;
    case "doctrine": {
      const nameEl = document.getElementById("stableNameInput") as HTMLInputElement | null;
      if (btn.dataset.key) game.chooseDoctrine(btn.dataset.key, nameEl?.value ?? "");
      modal.classList.add("hidden");
      break;
    }
    case "founder":
      game.chooseFounder(btn.dataset.key ?? "");
      modal.classList.add("hidden");
      break;
    case "relic":
      if (btn.dataset.key) game.acquireRelic(btn.dataset.key);
      modal.classList.add("hidden");
      break;
    case "previewday":
      game.previewWeekday = game.previewWeekday === i ? -1 : i;
      break;
    case "pickrace":
      game.selectRace(i);
      break;
    case "entry":
      game.toggleEntry(i);
      break;
    case "bet": {
      const amtEl = document.getElementById("betAmount") as HTMLInputElement | null;
      const amt = amtEl ? parseInt(amtEl.value, 10) : 0;
      const type = (btn.dataset.type as "win" | "place" | "show") || "win";
      game.message = game.placeBet(i, amt, type);
      break;
    }
    case "removebet":
      game.removeBet(i);
      break;
    case "unlock":
      game.message = game.unlockStall();
      break;
    case "sellstall": {
      const s = game.stable[i];
      const what = s ? (s.kind === "pet" ? `${s.pet.given} (the critter)` : "the egg") : "nothing";
      if (window.confirm(`Sell this stall? You lose ${what}.`)) game.message = game.sellStall(i);
      break;
    }
    case "sell": {
      const s = game.stable[i];
      const name = s && s.kind === "pet" ? s.pet.given : "this";
      if (window.confirm(`Sell ${name}? You lose the critter.`)) game.message = game.sellCritter(i);
      break;
    }
    case "putdown": {
      const s = game.stable[i];
      const name = s && s.kind === "pet" ? s.pet.given : "this";
      if (window.confirm(`Put down ${name}? This cannot be undone.`)) game.message = game.putDown(i);
      break;
    }
    case "release": {
      const s = game.stable[i];
      const name = s ? (s.kind === "pet" ? s.pet.given : "the egg") : "";
      if (window.confirm(`Discard ${name}? This cannot be undone.`)) game.message = game.releaseStall(i);
      break;
    }
    case "closebreed":
      game.closeBreedReveal();
      break;
    case "breed": {
      const a = document.getElementById("penA") as HTMLSelectElement | null;
      const b = document.getElementById("penB") as HTMLSelectElement | null;
      if (a && b) game.message = game.doBreed(parseInt(a.value, 10), b.value);
      break;
    }
    default:
      return;
  }
  rerender();
});

// ---------- render loop ----------
let lastT = performance.now();
function frame(now: number) {
  const real = Math.min(0.05, (now - lastT) / 1000 || 0);
  lastT = now;
  if (game.running) {
    const changed = game.tick(real * TIME_SCALE);
    if (changed) rerender();
    else renderTracer(game, els.tracer); // live update without a full re-render
  }
  // Only paint the track while it's on screen (qualifying / racing).
  if (game.phase === "qual" || game.phase === "race") {
    renderer.draw(game.track, game.racers, (r) => game.isOwned(r), (r) => game.hasBet(r));
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
