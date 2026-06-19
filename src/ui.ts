import type { Racer } from "./types";
import { STAT_DEFS, GENE_PAIRS, SHORT, WEEKDAYS, weekdayIndex } from "./constants";
import { DOCTRINES } from "./doctrines";
import { isDoctrineUnlocked, doctrineUnlockHint } from "./meta";
import { ageStage, petAge, potentialGrade, gradeLetter } from "./racer";
import { sellValue } from "./economy";
import { Game, RACE_CLASSES } from "./game";

const GAIN_BIG = 3;

export interface UIEls {
  hud: HTMLElement;
  // dashboard cards
  program: HTMLElement;
  stable: HTMLElement;
  standings: HTMLElement;
  news: HTMLElement;
  breed: HTMLElement;
  shop: HTMLElement;
  // race screen
  racestandings: HTMLElement;
  racecontrols: HTMLElement;
  tracer: HTMLElement;
  // containers + transient
  dashboard: HTMLElement;
  raceview: HTMLElement;
  toast: HTMLElement;
}

function ovrClass(o: number): string {
  return o >= 80 ? "ovr-elite" : o >= 60 ? "ovr-high" : o >= 40 ? "ovr-mid" : "ovr-low";
}
function sexTag(sex: string): string {
  const cls = sex === "Boi" ? "sx-boi" : sex === "Gurl" ? "sx-gurl" : "sx-glompo";
  return `<span class="sex ${cls}">${sex}</span>`;
}
function lapFmt(t: number): string {
  return t == null || t === Infinity ? "—" : t.toFixed(2) + "s";
}
// Emoji icon ringed in the racer's own colour. A bet-on racer also gets a grey
// outer ring so you can spot your action.
function rEmoji(emoji: string, color: string, betted = false): string {
  return `<span class="r-emoji${betted ? " betted" : ""}" style="border-color:${color}">${emoji}</span>`;
}
function statBar(label: string, val: number, gain: number): string {
  const v = Math.round(val);
  const g = gain || 0;
  const gw = Math.max(0, Math.min(v, g));
  const baseW = Math.max(0, v - gw);
  const cls = g >= GAIN_BIG ? "g-big" : "g-small";
  const pill = g > 0 ? `<span class="gain ${cls}">+${g < 1 ? g.toFixed(1) : Math.round(g)}</span>` : "";
  return (
    `<div class="bar-row"><span class="bar-label">${label}</span>` +
    `<span class="bar-track"><span class="bar-fill" style="width:${baseW}%"></span>` +
    (gw > 0 ? `<span class="bar-gain ${cls}" style="width:${gw}%"></span>` : "") +
    `</span><span class="bar-val">${v}</span>${pill}</div>`
  );
}
function ageBadge(r: Racer, day: number): string {
  const age = petAge(r, day);
  const stage = ageStage(r, day);
  const qual = r.bestLap != null && r.bestLap !== Infinity ? ` · ⏱ ${r.bestLap.toFixed(2)}s` : "";
  const tired = r.tired > 0 ? ` <span class="tired">Tired ${r.tired}</span>` : "";
  return (
    `<div class="age-line"><span class="age-badge ag-${stage.toLowerCase()}">${stage}</span>` +
    `<span class="age-meta">OVR <b>${r.ovr}</b> · pot <b class="grade">${potentialGrade(r)}</b> · ${age}d${qual}</span>${tired}</div>`
  );
}
function formChips(r: Racer): string {
  if (!r.races.length) return '<span class="form-none">no races</span>';
  return r.races
    .map((x) => `<span class="form-chip p${Math.min(x.pos, 4)}" title="Day ${x.day}: P${x.pos}/${x.field}">${x.pos}</span>`)
    .join("");
}
function genomeHtml(r: Racer): string {
  // Alleles are obscured to letter grades (F..O) AND only partly scouted — you
  // reveal more of a racer's genome the more it races (2 known + 1 per race).
  const reveal = Math.min(GENE_PAIRS.length, (r.careerRaces || 0) + 2);
  const genes = GENE_PAIRS.map((p, gi) => {
    const known = gi < reveal;
    const lo = known ? `<b class="grade">${gradeLetter(r.genes[p.min].min)}</b>` : `<b class="grade unknown">?</b>`;
    const hi = known ? `<b class="grade">${gradeLetter(r.genes[p.max].max)}</b>` : `<b class="grade unknown">?</b>`;
    return (
      `<div class="gene${known ? "" : " hidden"}"><span class="g-cell"><i>${SHORT[p.min]}</i><span class="g-tag lo">min</span>${lo}</span>` +
      `<span class="g-x">×</span><span class="g-cell"><i>${SHORT[p.max]}</i><span class="g-tag hi">max</span>${hi}</span></div>`
    );
  }).join("");
  const note = reveal < GENE_PAIRS.length ? ` <span class="muted">— ${reveal}/${GENE_PAIRS.length} scouted</span>` : "";
  return `<details class="genome"><summary>Genome <span class="muted">(graded F–O)</span>${note}</summary><div class="genes">${genes}</div></details>`;
}

function ladder(game: Game): string {
  return (
    `<div class="ladder">` +
    RACE_CLASSES.map(
      (c, i) =>
        `<span class="rung${i === game.licenseClass ? " on" : ""}${i < game.licenseClass ? " done" : ""}">${c.label}</span>`
    ).join('<span class="arr">›</span>') +
    `</div>`
  );
}

function weekCalendar(game: Game): string {
  const todayW = weekdayIndex(game.day);
  return (
    `<div class="week-cal">` +
    game.schedule
      .map((m, w) => {
        const n = m.races.length;
        const sun = w === 6;
        const tag = sun ? "LIC" : n === 0 ? "—" : n === 1 ? "1 race" : `${n} races`;
        const avg = n > 0 ? Math.round(m.races.reduce((a, r) => a + r.fieldAvg, 0) / n) : 0;
        const sel = w === game.previewWeekday ? " previewed" : "";
        return (
          `<div class="wcell${w === todayW ? " today" : ""}${sun ? " sun" : ""}${n === 0 && !sun ? " rest" : ""}${sel}" data-act="previewday" data-i="${w}" title="${dayTooltip(game, w)}">` +
          `<div class="wd">${WEEKDAYS[w]}</div><div class="wtag">${tag}</div>` +
          (n > 0 ? `<div class="wavg" title="average field OVR">~${avg}</div>` : "") +
          `</div>`
        );
      })
      .join("") +
    `</div>`
  );
}

// Multi-line hover tooltip for a calendar day: its races and their levels.
function dayTooltip(game: Game, w: number): string {
  const races = game.schedule[w]?.races ?? [];
  if (!races.length) return "Rest day — no races";
  const lines = races.map((r) => {
    const cls = game.classByKey(r.classKey).label;
    const lock = game.licensedFor(r.classKey) ? "" : " (locked)";
    const cost = r.licensing ? "license-up, FREE" : `$${r.fee}`;
    return `${cls} · ${cost} · field ~${r.fieldAvg}${lock}`;
  });
  return `${WEEKDAYS[w]} — ${races.length} race${races.length === 1 ? "" : "s"}&#10;${lines.join("&#10;")}`;
}

// Read-only look-ahead at any day's program (from the week calendar).
function dayProgramPreview(game: Game, w: number): string {
  const meet = game.schedule[w];
  const races = meet ? meet.races : [];
  const isToday = w === weekdayIndex(game.day);
  const head =
    `<div class="dp-head"><b>${WEEKDAYS[w]}${isToday ? " · today" : ""}</b>` +
    `<span class="dp-sub">${races.length ? `${races.length} race${races.length === 1 ? "" : "s"}` : "rest day"}</span>` +
    `<button class="mini" data-act="previewday" data-i="${w}">✕</button></div>`;
  if (!races.length) return `<div class="day-preview">${head}<div class="muted small">No races — a day to rest, breed, and shop.</div></div>`;
  const rows = races
    .map((r) => {
      const cls = game.classByKey(r.classKey);
      const licensed = game.licensedFor(r.classKey);
      const tag = r.licensing
        ? `<span class="rm-lock dp-lic">LICENSE-UP</span>`
        : licensed
          ? ""
          : `<span class="rm-lock">🔒</span>`;
      return (
        `<div class="rm-row${licensed ? "" : " locked"}">` +
        `<span class="rm-cls cls-${r.classKey}">${cls.label}</span>` +
        `<span class="rm-meta">${r.licensing ? "FREE" : "$" + r.fee} · purse ~$${r.purseBase} · field ~${r.fieldAvg}</span>` +
        tag +
        `</div>`
      );
    })
    .join("");
  return `<div class="day-preview">${head}${rows}</div>`;
}

// Today's race program across class levels — pick what to enter (license-gated).
function raceMenu(game: Game): string {
  const races = game.dayRaces();
  if (!races.length) return `<div class="muted small">Rest day — no races. End the day when you're ready.</div>`;
  const rows = races
    .map((r, i) => {
      const cls = game.classByKey(r.classKey);
      const licensed = game.licensedFor(r.classKey);
      const enterLabel = game.isChampionship(r) ? "🏆 Championship" : r.licensing ? "Run licensing" : "View / bet";
      const right = r.done
        ? `<span class="rm-done">✓ ran</span>`
        : !licensed
          ? `<span class="rm-lock">🔒 needs ${cls.label}</span>`
          : `<button class="mini" data-act="pickrace" data-i="${i}">${enterLabel}</button>`;
      const cost = r.licensing ? "FREE · licenses up" : `$${r.fee} fee`;
      return (
        `<div class="rm-row${r.done ? " done" : ""}${!licensed ? " locked" : ""}">` +
        `<button class="rm-cls cls-${r.classKey}" data-act="racecard" data-i="${i}" title="View race card">${cls.label} ▾</button>` +
        `<span class="rm-meta">${cost} · purse ~$${r.purseBase} · field ~${r.fieldAvg}</span>` +
        right +
        `</div>`
      );
    })
    .join("");
  return `<div class="race-menu"><div class="rm-head">Pick a race — higher classes pay more</div>${rows}</div>`;
}

export function render(game: Game, els: UIEls): void {
  // Two screens: the calm dashboard (managing) and the dedicated race screen.
  const inRace = game.phase !== "select";
  els.dashboard.classList.toggle("hidden", inRace);
  els.raceview.classList.toggle("hidden", !inRace);

  els.hud.innerHTML = statusBar(game);

  // Dashboard cards (fixed layout; content updates in place).
  els.program.innerHTML = programCard(game);
  els.stable.innerHTML = stablePanel(game);
  els.standings.innerHTML = standingsPanel(game);
  els.news.innerHTML = newsTeaser(game);
  els.breed.innerHTML = breedPanel(game);
  els.shop.innerHTML = shopPanel(game);

  // Race screen.
  els.racecontrols.innerHTML = raceControls(game);
  els.racestandings.innerHTML = raceStandings(game);
  renderTracer(game, els.tracer);

  els.toast.innerHTML = game.message ? `<div class="toast">${game.message}</div>` : "";
  els.toast.classList.toggle("show", !!game.message);
}

// The persistent status bar — same shape every frame.
function statusBar(game: Game): string {
  const chip = (label: string, val: string, title = "") =>
    `<span class="chip"${title ? ` title="${title}"` : ""}><small>${label}</small><b>${val}</b></span>`;
  const relics = game.relics.length
    ? game.relics.map((r) => r.emoji).join(" ")
    : "—";
  const relicTitle = game.relics.map((r) => `${r.emoji} ${r.name} — ${r.desc}`).join("&#10;");
  return (
    `<div class="status-id"><span class="status-stable">${game.stableEmoji(0)} ${game.stableName(0)}</span>` +
    `<span class="status-doctrine">${game.doctrine.emoji} ${game.doctrine.name}</span></div>` +
    `<div class="status-stats">` +
    chip("License", game.classDef().label) +
    chip("Cash", `$${game.money}`) +
    chip("Year", `${game.gameYear()}`) +
    chip("Day", `${game.day} · ${game.weekday()}`) +
    chip("Week", `${game.week}`) +
    chip("Stalls", `${game.petStalls().length}/${game.stable.length}`) +
    chip("Upkeep", `$${game.weeklyUpkeep()}`) +
    chip("Relics", relics, relicTitle) +
    `</div>` +
    `<div class="status-actions">` +
    `<button class="hud-btn" data-act="news" title="News">📰</button>` +
    `<button class="hud-btn" data-act="hof" title="Hall of Fame">🏆</button>` +
    `<button class="hud-btn" data-act="save" title="Save">💾</button>` +
    `</div>`
  );
}

// Dashboard "program" card: ladder + week calendar + today's races (or the
// opened race) + the select-phase action row.
function programCard(game: Game): string {
  const cur = game.currentRace();
  // Only the select phase shows the betting input here (avoids a duplicate
  // #betAmount id with the race screen during pick).
  const selected = game.phase === "select" && game.selectedRace >= 0 && !!cur;
  const racesLeft = game.racesLeft();
  const head =
    `<div class="card-head2"><b>Race program</b>` +
    `<span class="muted">${game.weekday()}, Day ${game.day} · ${racesLeft} race${racesLeft === 1 ? "" : "s"} left</span></div>`;
  const plan = ladder(game) + weekCalendar(game) + (game.previewWeekday >= 0 ? dayProgramPreview(game, game.previewWeekday) : "");

  let mid: string;
  if (selected && cur) {
    const cls = game.classByKey(cur.classKey);
    const badge = game.isChampionship(cur)
      ? `<span class="lic-badge champ">🏆 CHAMPIONSHIP</span>`
      : cur.licensing
        ? `<span class="lic-badge">LICENSING · FREE</span>`
        : `<span class="fee-badge">Entry $${cur.fee}</span>`;
    const hint = game.isChampionship(cur)
      ? "The Elite Championship — win it to win the run."
      : cur.licensing
        ? "Free — finishing 1st licenses you up a class."
        : "Higher classes pay more.";
    mid =
      `<div class="sel-race"><div class="today-top"><b>${cls.label} race</b>${badge}</div>` +
      `<div class="muted small">${hint} Field avg ~${cur.fieldAvg} OVR.</div></div>` +
      bettingHtml(game);
  } else {
    mid = raceMenu(game);
  }

  const canSim = !!game.currentRace() && game.canEnter();
  const canWatch = !!game.currentRace();
  const controls =
    `<div class="controls-row">` +
    `<button class="action primary big" data-act="action"${game.actionDisabled() ? " disabled" : ""}>${game.actionLabel()}</button>` +
    (canSim ? `<button class="action" data-act="sim">⏩ Sim</button>` : "") +
    (canWatch ? `<button class="action" data-act="spectate">👁 Watch &amp; bet</button>` : "") +
    (game.canSkip() ? `<button class="action" data-act="skip">← Back</button>` : "") +
    `</div>`;
  return head + plan + mid + controls;
}

// Race-screen controls (qualifying / pick / racing / result).
function raceControls(game: Game): string {
  const readout =
    `<div class="readout">` +
    (game.track ? `<span>Track <b>${game.track.numTurns} turns</b></span><span>Laps <b>${game.laps}</b></span>` : "") +
    (game.purse ? `<span>Purse <b>$${game.purse}</b></span>` : "") +
    `</div>`;
  return (
    `<div class="controls-row">` +
    `<button class="action primary big" data-act="action"${game.actionDisabled() ? " disabled" : ""}>${game.actionLabel()}</button>` +
    (game.phase === "pick" ? `<button class="action" data-act="sim">⏩ Sim race</button>` : "") +
    (game.running ? `<button class="action" data-act="simfinish">⏭ Sim to finish</button>` : "") +
    `</div>` +
    readout
  );
}

// Race-screen standings: qualifying pick list, live field, or the payout.
function raceStandings(game: Game): string {
  if (game.phase === "pick") {
    return (
      `<div class="standings-head">Qualifying — pick one to enter</div>` +
      game.qualRows
        .map((q, i) => {
          const entered = game.entries.some((ix) => {
            const s = game.stable[ix];
            return s && s.kind === "pet" && s.pet === q.pet;
          });
          return (
            `<div class="st-row${entered ? " mine" : ""}" data-act="entry" data-i="${game.stable.findIndex((s) => s && s.kind === "pet" && s.pet === q.pet)}">` +
            `<span class="st-pos">${i + 1}</span>${rEmoji(q.pet.emoji, q.pet.color)}` +
            `<span class="st-name">${q.pet.given}${entered ? " ✓" : ""}</span><span class="st-lap">${lapFmt(q.bestLap)}</span>` +
            `<span class="bet-odds">${q.pet.odds ? q.pet.odds.toFixed(1) + ":1" : ""}</span>` +
            `<span class="ovr sm ${ovrClass(q.pet.ovr)}">${q.pet.ovr}</span></div>`
          );
        })
        .join("") +
      `<p class="reward-msg">Tap a racer to enter it. Your odds set your share of the payout.</p>` +
      bettingHtml(game)
    );
  }
  if (game.phase === "result") {
    const head = game.spectating ? "Payout — you watched from the rail" : `Payout — you earned $${game.lastEarned}${game.lastPromo}`;
    return (
      `<div class="standings-head">${head}</div>` +
      `<div class="payout-hd"><span class="po-pos"></span><span class="po-name">Racer</span>` +
      `<span class="po-odds">odds</span><span class="po-cell">purse</span><span class="po-cell">pool</span><span class="po-cell tot">total</span></div>` +
      game.resultRows
        .map((row, i) => {
          const r = row.racer;
          const place = i < 3 ? ["🥇", "🥈", "🥉"][i] : `${i + 1}`;
          return (
            `<div class="st-row po${row.mine ? " mine" : ""}" data-act="racercard" data-id="${r.id}"><span class="po-pos">${place}</span>` +
            `${rEmoji(r.emoji, r.color)}<span class="po-name">${r.given}${row.mine ? " (you)" : ""}</span>` +
            `<span class="po-odds">${row.odds ? row.odds.toFixed(1) + ":1" : "—"}</span>` +
            `<span class="po-cell">${row.main ? "$" + row.main : "—"}</span>` +
            `<span class="po-cell">${row.oddsShare ? "$" + row.oddsShare : "—"}</span>` +
            `<span class="po-cell tot">${row.prize ? "$" + row.prize : "—"}</span></div>`
          );
        })
        .join("") +
      (game.betResult ? `<div class="bet-current">${game.betResult}</div>` : "")
    );
  }
  // qualifying / racing: show the field
  if (game.opponents.length) {
    return (
      `<div class="standings-head">The field</div>` +
      game
        .usedOpponents()
        .map(
          (r) =>
            `<div class="st-row" data-act="racercard" data-id="${r.id}"><span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
            `${rEmoji(r.emoji, r.color, game.hasBet(r))}<span class="st-name">${r.given} <span class="opp-stable" title="${game.stableName(r.stableId)}">${game.stableEmoji(r.stableId)}</span></span>` +
            `<span class="bet-odds">${r.odds ? r.odds.toFixed(1) + ":1" : ""}</span></div>`
        )
        .join("")
    );
  }
  return "";
}

// Live timing tower — updated every frame during qualifying / the race.
export function renderTracer(game: Game, el: HTMLElement): void {
  if (!game.track || game.phase === "select" || game.phase === "result") {
    el.innerHTML = `<div class="tracer-head">Live timing</div><p class="tracer-empty">Shows during qualifying &amp; the race.</p>`;
    return;
  }
  const target = game.phase === "qual" ? 1 : game.laps;
  const ranked = game.racers
    .map((r) => ({ r, prog: r.lap * (r.line ? r.line.length : 1) + r.s }))
    .sort((a, b) => b.prog - a.prog);
  el.innerHTML =
    `<div class="tracer-head">Live timing <span class="muted">· ${game.phase === "qual" ? "qualifying" : game.phase === "pick" ? "grid" : "racing"}</span></div>` +
    ranked
      .map((e, i) => {
        const r = e.r;
        const mine = game.isOwned(r);
        const lap = Math.min(r.done ? r.lap : r.lap + 1, target);
        const st = Math.round(r.stamina);
        return (
          `<div class="trow${mine ? " mine" : ""}${r.done ? " done" : ""}" data-act="racercard" data-id="${r.id}">` +
          `<span class="tpos">${i + 1}</span>${rEmoji(r.emoji, r.color, game.hasBet(r))}` +
          `<span class="tname">${r.given}</span><span class="tlap">L${lap}/${target}</span>` +
          `<span class="tsta"><span class="tsta-fill${r.boosting ? " boost" : ""}" style="width:${st}%"></span></span>` +
          `</div>`
        );
      })
      .join("");
}

function stablePanel(game: Game): string {
  const manage = !game.meetLocked();
  const cards: string[] = [];
  for (let i = 0; i < game.stable.length; i++) {
    const s = game.stable[i];
    if (!s) {
      cards.push(
        `<div class="pet-spot empty"><span class="empty-ico">＋</span><span>Empty stall</span>` +
        (manage && game.stable.length > 1 ? `<button class="sellstall" data-act="sellstall" data-i="${i}">Sell stall $${game.stallSaleValue()}</button>` : "") +
        `</div>`
      );
      continue;
    }
    if (s.kind === "egg") {
      const left = Math.max(0, s.egg.hatchDay - game.day);
      const legacy = s.egg.legacy ? STAT_DEFS.reduce((sum, d) => sum + (s.egg.legacy![d.key] || 0), 0) : 0;
      cards.push(
        `<div class="pet-spot egg" data-i="${i}">` +
        `<div class="egg-row"><span class="egg-emoji">🥚</span><span>Egg — hatches in <b>${left}</b>d${legacy ? ` · legacy <b>+${legacy}</b>` : ""}</span></div>` +
        (manage
          ? `<div class="card-actions"><button class="putdown" data-act="release" data-i="${i}">Discard</button>` +
            `<button class="putdown" data-act="sellstall" data-i="${i}">Sell stall</button></div>`
          : "") +
        `</div>`
      );
      continue;
    }
    const r = s.pet;
    const entered = game.entries.indexOf(i) >= 0;
    const ready = game.petReady(r);
    const stage = ageStage(r, game.day);
    const bars = STAT_DEFS.map((d) => statBar(d.label, r.stats[d.key], r.lastGain ? r.lastGain[d.key] || 0 : 0)).join("");
    const entryBtn =
      game.phase === "pick"
        ? ready
          ? `<button class="mini${entered ? " on" : ""}" data-act="entry" data-i="${i}">${entered ? "✓ Entered" : "Enter"}</button>`
          : `<span class="muted small">${r.tired > 0 ? "tired" : "didn't qualify"}</span>`
        : "";
    cards.push(
      `<div class="pet-spot st-${stage.toLowerCase()}${entered ? " selected" : ""}" data-i="${i}">` +
      `<div class="card-head"><span class="ovr ${ovrClass(r.ovr)}">${r.ovr}</span>` +
      `${rEmoji(r.emoji, r.color)}<span class="r-name"><b>${r.given}</b> <span class="lineage">${r.sire} · ${r.dam}</span></span>` +
      sexTag(r.sex) + `</div>` +
      ageBadge(r, game.day) +
      `<div class="form-row"><span class="form-label">Last 5</span><span class="form-chips">${formChips(r)}</span></div>` +
      bars +
      genomeHtml(r) +
      `<div class="card-actions">` +
      entryBtn +
      `<button class="mini" data-act="tree" data-i="${i}">🌳 Tree</button>` +
      (manage
        ? `<button class="putdown" data-act="sell" data-i="${i}">Sell $${sellValue(r)}</button>` +
          `<button class="putdown" data-act="putdown" data-i="${i}">Put down</button>`
        : "") +
      `</div></div>`
    );
  }
  const unlock = game.atMaxStalls()
    ? `<button class="action" disabled>Max stalls (${game.maxStalls()})</button>`
    : `<button class="action" data-act="unlock"${game.money < game.nextStallCost() || game.meetLocked() ? " disabled" : ""}>Unlock stall — $${game.nextStallCost()}</button>`;
  return `<h2>Your stable</h2><div class="pet-spots">${cards.join("")}</div><div class="unlock-row">${unlock}</div>`;
}

function shopPanel(game: Game): string {
  if (game.doctrine.noBuying)
    return `<h2 class="sect">Studbook <span class="muted">— ${game.doctrine.emoji} closed</span></h2><p class="reward-msg">${game.doctrine.name}: homegrown only — no outside studs.</p>`;
  if (game.meetLocked()) return `<h2 class="sect">Studbook</h2><p class="reward-msg">Closed during a race.</p>`;
  const items = game.shop
    .map((it) => {
      const r = it.pet;
      return (
        `<div class="shop-card">` +
        `<div class="rc-head"><span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>${rEmoji(r.emoji, r.color)}` +
        `<span class="rc-name">${r.given} <span class="opp-stable" title="${game.stableName(r.stableId)}">${game.stableEmoji(r.stableId)}</span></span>${sexTag(r.sex)}</div>` +
        `<div class="shop-meta">pot <b class="grade">${potentialGrade(r)}</b> · form <span class="form-chips">${formChips(r)}</span></div>` +
        genomeHtml(r) +
        `<div class="stud-actions"><button class="mini" data-act="treeid" data-id="${r.id}">🌳 Pedigree</button>` +
        `<span class="rc-take stud">🧬 Rights $${it.price}</span></div>` +
        `</div>`
      );
    })
    .join("");
  const ceil = `<p class="reward-msg">Studs up to <b>OVR ${game.buyCeiling()}</b> (within 10 of your best). Pair one in the breeding pen.</p>`;
  return `<h2 class="sect">Studbook <span class="muted">— breeding rights</span></h2>${ceil}<div class="reward-list">${items}</div>`;
}

function breedPanel(game: Game): string {
  if (game.meetLocked()) return "";
  const pets = game.petStalls();
  if (!pets.length) return `<h2>Breeding pen</h2><p class="breed-msg">No pets to breed yet.</p>`;
  const tired = (p: { pet: Racer }) => (p.pet.bredToday ? " (tired)" : "");
  const aOpts = pets.map((p) => `<option value="${p.idx}">${p.pet.emoji} ${p.pet.given} · ${p.pet.sex}${tired(p)}</option>`).join("");
  const petB = pets.map((p) => `<option value="p${p.idx}">${p.pet.emoji} ${p.pet.given} · ${p.pet.sex}${tired(p)}</option>`).join("");
  const studB = game.doctrine.noBuying
    ? ""
    : game.shop.map((it, i) => `<option value="r${i}">🧬 ${it.pet.given} · ${it.pet.sex} — rights $${it.price}</option>`).join("");
  const bOpts = petB + (studB ? `<optgroup label="Studbook (rights)">${studB}</optgroup>` : "");
  return (
    `<h2>Breeding pen <span class="muted">— a pet × a pet or a stud</span></h2><div class="breed-pen">` +
    `<label class="label">Parent A (your pet)</label><select id="penA" class="racer-select">${aOpts}</select>` +
    `<label class="label">Parent B (pet or stud)</label><select id="penB" class="racer-select">${bOpts}</select>` +
    `<button class="action primary" data-act="breed">❤ Breed — from $${game.breedFee()}</button></div>`
  );
}

function msgPanel(game: Game): string {
  return game.message ? `<div class="toast">${game.message}</div>` : "";
}

// Stable standings — the season leaderboard across the whole circuit.
function standingsPanel(game: Game): string {
  const ranked = game.rankedStandings();
  const rows = ranked
    .map((s, i) => {
      const mine = s.id === 0;
      return (
        `<div class="stand-row${mine ? " mine" : ""}"><span class="stand-rank">${i + 1}</span>` +
        `<span class="stand-emoji">${game.stableEmoji(s.id)}</span>` +
        `<span class="stand-name">${game.stableName(s.id)}${mine ? " (you)" : ""}</span>` +
        `<span class="stand-stat" title="championships">${s.titles}🏆</span>` +
        `<span class="stand-stat" title="wins">${s.wins}W</span>` +
        `<span class="stand-stat">$${s.earnings}</span></div>`
      );
    })
    .join("");
  return `<h2 class="sect">Stable standings</h2><div class="standings-board">${rows}</div>`;
}

// A few latest headlines inline; the 📰 News button opens the full feed.
function newsTeaser(game: Game): string {
  if (!game.news.length) return "";
  const items = game.news
    .slice(0, 3)
    .map((n) => `<div class="news-line news-${n.kind}">${n.text}</div>`)
    .join("");
  return `<h2 class="sect">Latest news <span class="muted">— 📰 for more</span></h2><div class="news-teaser">${items}</div>`;
}

// Breeding reveal — animates which gene each pair drew from which parent, plus
// the legacy head-start. (CSS staggers the gene rows in.)
export function breedRevealHtml(game: Game): string {
  const b = game.breedReveal;
  if (!b) return modalShell("Breeding", "<p class='muted'>—</p>");
  const parent = (p: { given: string; emoji: string; color: string }, tag: string) =>
    `<div class="br-parent"><div class="br-tag tag-${tag}">Parent ${tag}</div>${rEmoji(p.emoji, p.color)}<div class="br-pname">${p.given}</div></div>`;
  const genes = b.recipe
    .map((g, i) => {
      const col = g.source === "A" ? b.parentA.color : b.parentB.color;
      const from = g.source === "A" ? b.parentA.given : b.parentB.given;
      return (
        `<div class="br-gene" style="animation-delay:${(i * 0.14).toFixed(2)}s;border-left-color:${col}">` +
        `<span class="br-glabel">${SHORT[g.minKey]}↓ × ${SHORT[g.maxKey]}↑</span>` +
        `<span class="br-gsrc">← ${from} <b class="tag-${g.source}">${g.source}</b></span></div>`
      );
    })
    .join("");
  const body =
    `<div class="breed-reveal">` +
    `<div class="br-parents">${parent(b.parentA, "A")}<span class="br-plus">×</span>${parent(b.parentB, "B")}</div>` +
    `<div class="br-genes">${genes}</div>` +
    `<div class="br-child">${rEmoji(b.childEmoji, b.childColor)} <b>${b.childGiven}</b> takes shape…</div>` +
    `<div class="br-legacy">Legacy head-start <b>+${b.legacy}</b> stat points · hatches <b>Day ${b.hatchDay}</b></div>` +
    `<button class="action primary big" data-act="closebreed">Beautiful</button></div>`;
  return `<div class="modal-box breed-modal"><div class="go-head">🥚 A foal is conceived</div>${body}</div>`;
}

// Any racer's detail card (opened by clicking a competitor in a race).
export function racerCardHtml(game: Game, id: number): string {
  const r = game.findRacer(id);
  if (!r) return modalShell("Racer", `<p class="muted">That racer has left the circuit.</p>`);
  const bars = STAT_DEFS.map((d) => statBar(d.label, r.stats[d.key], 0)).join("");
  const body =
    `<div class="rc-detail">` +
    `<div class="rcd-head"><span class="ovr ${ovrClass(r.ovr)}">${r.ovr}</span>${rEmoji(r.emoji, r.color)}` +
    `<div class="rcd-id"><b>${r.given}</b><small>${game.stableEmoji(r.stableId)} ${game.stableName(r.stableId)}</small></div>${sexTag(r.sex)}</div>` +
    `<div class="rcd-meta">pot <b class="grade">${potentialGrade(r)}</b> · ${r.wins}🏆 ${r.podiums}🥉 · ${r.careerRaces} races` +
    `<span class="form-chips">${formChips(r)}</span></div>` +
    bars +
    genomeHtml(r) +
    `<div class="card-actions"><button class="mini" data-act="treeid" data-id="${r.id}">🌳 Pedigree</button></div></div>`;
  return modalShell(`${r.given}${game.isOwned(r) ? " (yours)" : ""}`, body);
}

// A race's stat card (opened by clicking a race name in the program).
export function raceCardHtml(game: Game, idx: number): string {
  const r = game.dayRaces()[idx];
  if (!r) return modalShell("Race card", `<p class="muted">No race here.</p>`);
  const cls = game.classByKey(r.classKey);
  const type = game.isChampionship(r)
    ? "🏆 Elite Championship — win it to win the run"
    : r.licensing
      ? "Licensing — finish 1st to license up"
      : "Class race for purse money";
  const elig = game.licensedFor(r.classKey) ? "✓ You're licensed for this class" : `🔒 Needs a ${cls.label} license`;
  const stat = (k: string, v: string) => `<div class="rc-stat"><span>${k}</span><b>${v}</b></div>`;
  const body =
    `<div class="race-card">` +
    stat("Class", `${cls.label} <span class="muted">(OVR ${cls.lo}–${cls.hi})</span>`) +
    stat("Type", type) +
    stat("Entry fee", r.fee > 0 ? `$${r.fee}` : "Free") +
    stat("Purse (base)", `~$${r.purseBase}`) +
    stat("Field average", `~${r.fieldAvg} OVR`) +
    stat("Field size", `${10} runners · 1 of yours`) +
    stat("Payout", "Win 60% · Place 25% · Show 15% + odds pool") +
    stat("Grid", "Reversed — slowest qualifier on pole") +
    stat("Eligibility", elig) +
    `</div>`;
  return modalShell(`${cls.label} race — card`, body);
}

export function newsHtml(game: Game): string {
  const body = game.news.length
    ? game.news
        .map(
          (n) =>
            `<div class="news-item news-${n.kind}"><span class="news-when">Wk${n.week} D${n.day}</span><span class="news-text">${n.text}</span></div>`
        )
        .join("")
    : `<p class="muted">No news yet — race, breed, and the headlines will write themselves.</p>`;
  return modalShell("📰 The Racing Post", body);
}

// A bet slip — stake any amount on multiple win/place/show bets at once. The
// stake is read from the shared amount input when a W/P/S button is clicked.
function bettingHtml(game: Game): string {
  const rivals = game.bettableRivals();
  if (!rivals.length) return "";
  const rows = rivals
    .map(
      (r, i) =>
        `<div class="bet-row${game.hasBet(r) ? " betted" : ""}"><span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
        `${rEmoji(r.emoji, r.color, game.hasBet(r))}` +
        `<span class="bet-name" data-act="racercard" data-id="${r.id}">${r.given}<span class="bet-stable">${game.stableEmoji(r.stableId)}</span></span>` +
        `<span class="bet-odds">${r.odds.toFixed(1)}:1</span>` +
        `<button class="mini" data-act="bet" data-i="${i}" data-type="win" title="finish 1st (full odds)">W</button>` +
        `<button class="mini" data-act="bet" data-i="${i}" data-type="place" title="finish top 2 (×0.45)">P</button>` +
        `<button class="mini" data-act="bet" data-i="${i}" data-type="show" title="finish top 3 (×0.30)">S</button></div>`
    )
    .join("");
  const stake =
    `<div class="bet-stake"><label>Stake $</label>` +
    `<input id="betAmount" class="bet-input" type="number" min="1" value="50" /></div>`;
  let slip: string;
  if (game.bets.length) {
    const items = game.bets
      .map((b, i) => {
        const pot = Math.round(b.amount * b.odds * Game.betFactor(b.type) * game.betMult()) + b.amount;
        return (
          `<div class="slip-row"><span class="slip-type t-${b.type}">${b.type.toUpperCase()}</span>` +
          `<span class="slip-name">${b.racer.given}</span><span class="slip-amt">$${b.amount} → $${pot}</span>` +
          `<button class="mini" data-act="removebet" data-i="${i}" title="remove">✕</button></div>`
        );
      })
      .join("");
    slip = `<div class="bet-slip"><div class="slip-head">Bet slip — staked <b>$${game.betStaked()}</b></div>${items}</div>`;
  } else {
    slip = `<div class="muted small">Win = 1st · Place = top 2 · Show = top 3. Add as many as you like.</div>`;
  }
  return `<div class="bet-box"><div class="standings-head">🎰 Bet slip — win / place / show</div>${stake}${rows}${slip}</div>`;
}

function modalShell(title: string, body: string): string {
  return (
    `<div class="modal-box"><div class="modal-head"><b>${title}</b>` +
    `<button class="modal-x" data-act="closemodal">✕</button></div>` +
    `<div class="modal-body">${body}</div></div>`
  );
}

export function hofHtml(game: Game): string {
  const list = game.meta.hallOfFame.slice().sort((a, b) => b.wins - a.wins || b.earnings - a.earnings);
  const body = list.length
    ? list
        .map(
          (h, i) =>
            `<div class="hof-row"><span class="hof-rank">${i + 1}</span>` +
            `${rEmoji(h.emoji, h.color)}` +
            `<span class="hof-name"><b>${h.given}</b> <span class="lineage">${h.sire} · ${h.dam}</span></span>` +
            `<span class="ovr sm ${ovrClass(h.peakOvr)}">${h.peakOvr}</span>` +
            `<span class="hof-stat">${h.wins}🏆</span><span class="hof-stat">${h.podiums}🥉</span>` +
            `<span class="hof-stat">$${h.earnings}</span><span class="hof-stat muted">d${h.bornDay}–${h.diedDay}</span></div>`
        )
        .join("")
    : `<p class="muted">No inductees yet — champions enter here when they pass on (peak OVR, wins, earnings recorded).</p>`;
  return modalShell("🏆 Hall of Fame", body);
}

// Run-start overlay: choose the doctrine that defines this run. Non-dismissible.
export function doctrinePickerHtml(game: Game): string {
  const cards = DOCTRINES.map((d) => {
    const unlocked = isDoctrineUnlocked(d.key, game.meta);
    const action = unlocked
      ? `<button class="action primary" data-act="doctrine" data-key="${d.key}">Choose</button>`
      : `<button class="action" disabled>🔒 ${doctrineUnlockHint(d.key)}</button>`;
    return (
      `<div class="doctrine-card${unlocked ? "" : " locked"}"><div class="dc-head"><span class="dc-emoji">${d.emoji}</span><b>${d.name}</b></div>` +
      `<p class="dc-blurb">${d.blurb}</p>` +
      `<ul class="dc-perks">${d.perks.map((p) => `<li>${p}</li>`).join("")}</ul>` +
      action +
      `</div>`
    );
  }).join("");
  const nameRow =
    `<div class="stable-name-row"><label>Name your biostable</label>` +
    `<input id="stableNameInput" class="stable-name-input" maxlength="28" placeholder="e.g. Helix Bioworks" value="${game.meta.playerStableName}" /></div>`;
  return (
    `<div class="modal-box doctrine-pick"><div class="go-head">Found your biostable — Year 2</div>` +
    `<p class="go-sub">The first expansion franchise joins a circuit that's already run a season. <span class="meta-stat">Runs ${game.meta.runs} · Wins ${game.meta.wins}</span></p>` +
    nameRow +
    `<div class="doctrine-grid">${cards}</div></div>`
  );
}

// Run-start overlay: re-found a bloodline from a past champion (or start fresh).
export function founderPickerHtml(game: Game): string {
  const cards = game.meta.founders
    .map(
      (f) =>
        `<div class="doctrine-card"><div class="dc-head"><span class="dc-emoji">${f.emoji}</span><b>${f.given}</b></div>` +
        `<p class="dc-blurb">${f.sire} · ${f.dam}<br>Champion of run ${f.wonRun} · peak OVR <b>${f.peakOvr}</b></p>` +
        `<button class="action primary" data-act="founder" data-key="${f.id}">Re-found</button></div>`
    )
    .join("");
  return (
    `<div class="modal-box doctrine-pick"><div class="go-head">Found a bloodline</div>` +
    `<p class="go-sub">Reborn a past champion as a fresh foal — its genetics carry, you grow it anew.</p>` +
    `<div class="doctrine-grid">${cards}</div>` +
    `<button class="action" data-act="founder" data-key="">Start with fresh stock instead</button></div>`
  );
}

// Mid-run relic draft (one per license-up). Non-dismissible until you pick.
export function relicDraftHtml(game: Game): string {
  const cards = game.relicChoices
    .map(
      (r) =>
        `<div class="doctrine-card"><div class="dc-head"><span class="dc-emoji">${r.emoji}</span><b>${r.name}</b></div>` +
        `<p class="dc-blurb">${r.desc}</p>` +
        `<button class="action primary" data-act="relic" data-key="${r.key}">Take it</button></div>`
    )
    .join("");
  return (
    `<div class="modal-box doctrine-pick"><div class="go-head">Draft a relic</div>` +
    `<p class="go-sub">Your reward for licensing up — keep one for the rest of the run.</p>` +
    `<div class="doctrine-grid">${cards}</div></div>`
  );
}

// End-of-run overlay: victory (Elite Championship) or bankruptcy. Non-dismissible.
export function gameOverHtml(game: Game): string {
  const won = game.runOutcome === "champion";
  const title = won ? "🏆 ELITE CHAMPIONS" : "💸 BANKRUPT";
  const sub = won
    ? `${game.runChampion} took the Elite Championship — the run is won!`
    : `You couldn't make Sunday payroll. The stable folds.`;
  const stat = (label: string, val: string) => `<div class="go-stat"><span>${label}</span><b>${val}</b></div>`;
  const stats =
    stat("Survived", `Week ${game.week}, Day ${game.day}`) +
    stat("Reached", `${game.classDef().label} license`) +
    stat("Hall of Fame", `${game.meta.hallOfFame.length} inducted`) +
    stat("Cash", `$${game.money}`);
  return (
    `<div class="modal-box gameover ${won ? "win" : "lose"}">` +
    `<div class="go-head">${title}</div><p class="go-sub">${sub}</p>` +
    `<div class="go-stats">${stats}</div>` +
    `<button class="action primary big" data-act="newrun">Start a new run</button></div>`
  );
}

export function treeHtml(game: Game, id: number): string {
  const node = (nid: number, depth: number): string => {
    if (!nid || depth > 3) return "";
    const n = game.lineage[nid];
    if (!n) return `<div class="tnode unk"><div class="tlabel">? unknown</div></div>`;
    const parents = n.sireId || n.damId ? `<div class="tparents">${node(n.sireId, depth + 1)}${node(n.damId, depth + 1)}</div>` : "";
    return `<div class="tnode"><div class="tlabel">${n.emoji} <b>${n.given}</b> <small>${n.sex}</small></div>${parents}</div>`;
  };
  const root = game.lineage[id];
  return modalShell(root ? `🌳 ${root.given} — family tree` : "Family tree", `<div class="tree">${node(id, 0)}</div>`);
}
