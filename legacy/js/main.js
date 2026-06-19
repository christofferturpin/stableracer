/* main.js — renders the track + a field of 3 AI racers, resolves jostles. */

(function () {
  const canvas = document.getElementById("track");
  const ctx = canvas.getContext("2d");
  const readout = document.getElementById("readout");
  const cardsEl = document.getElementById("cards");
  const leaderboardEl = document.getElementById("leaderboard");
  const eventsEl = document.getElementById("events");

  const VIEW_W = 1000;
  const VIEW_H = 600;
  const TOUCH_DIST = 16;       // world px: racers closer than this jostle
  const NUM_RACERS = 3;
  const TIME_SCALE = 1.5;      // sim runs faster than real time (race ~2/3 the wall clock)

  const state = {
    numTurns: 2,
    seed: 1,
    showCenter: false,
    showLine: true,
    track: null,
    racers: [],        // current race lineup
    finishOrder: [],   // racers in the order they cross the finish
    roster: [],        // breeding pool (includes the lineup + bred offspring)
    lastRaced: [],     // most recent race field, ordered by finish after a race
    lastChild: null,
    events: [],
    day: 1,            // advances by 1 each completed race
    totalLaps: 3,
    finished: false,
    winner: null,
    running: false,
    lastT: 0,
  };

  /* ---------- canvas ---------- */
  function setupCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = VIEW_W * dpr;
    canvas.height = VIEW_H * dpr;
    canvas.style.aspectRatio = VIEW_W + " / " + VIEW_H;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ---------- track edges ---------- */
  function buildEdges(track) {
    const hw = track.trackWidth / 2;
    const left = [], right = [];
    for (let i = 0; i < track.points.length; i++) {
      const p = track.points[i];
      const n = track.normals[i];
      left.push({ x: p.x + n.x * hw, y: p.y + n.y * hw });
      right.push({ x: p.x - n.x * hw, y: p.y - n.y * hw });
    }
    return { left, right };
  }

  function tracePath(points) {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  /* ---------- drawing ---------- */
  function draw(now) {
    now = now || performance.now();
    const track = state.track;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = "#214d2b";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    drawGrassTexture();

    const { left, right } = buildEdges(track);

    ctx.beginPath();
    tracePath(left);
    tracePath(right);
    ctx.fillStyle = "#3a3f47";
    ctx.fill("evenodd");

    drawCurb(left);
    drawCurb(right);

    // Lane divider down the centerline.
    ctx.beginPath();
    tracePath(track.points);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 16]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (state.showCenter) {
      ctx.beginPath();
      tracePath(track.points);
      ctx.strokeStyle = "rgba(76,194,255,0.9)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // Each racer's own racing line, faint, in its colour.
    if (state.showLine) {
      state.racers.forEach((r) => {
        if (!r.line) return;
        ctx.beginPath();
        tracePath(r.line.points);
        ctx.strokeStyle = hexAlpha(r.color, 0.35);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    }

    drawStartLine(left[0], right[0]);
    state.racers.forEach((r) => drawRacer(r, now));
    updateReadout();
  }

  function drawCurb(edge) {
    ctx.lineWidth = 6;
    ctx.lineCap = "butt";
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = Math.floor(i / 3) % 2 === 0 ? "#d63b3b" : "#f2f2f2";
      ctx.stroke();
    }
    ctx.lineWidth = 1;
  }

  function drawStartLine(a, b) {
    const squares = 6;
    for (let i = 0; i < squares; i++) {
      const t0 = i / squares, t1 = (i + 1) / squares;
      const x0 = a.x + (b.x - a.x) * t0, y0 = a.y + (b.y - a.y) * t0;
      const x1 = a.x + (b.x - a.x) * t1, y1 = a.y + (b.y - a.y) * t1;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ox = (-dy / len) * 9, oy = (dx / len) * 9;
      ctx.beginPath();
      ctx.moveTo(x0 - ox, y0 - oy);
      ctx.lineTo(x1 - ox, y1 - oy);
      ctx.lineTo(x1 + ox, y1 + oy);
      ctx.lineTo(x0 + ox, y0 + oy);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? "#101216" : "#f2f2f2";
      ctx.fill();
    }
  }

  const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

  // Offscreen buffer: render the emoji in grayscale, then lay the racer's own
  // (fixed) colour over only its pixels (source-atop) -> colour overlay on B&W.
  let _oc = null, _octx = null;
  function emojiTinted(emoji, size, color) {
    const dpr = window.devicePixelRatio || 1;
    const pad = Math.ceil(size * 1.7);
    if (!_oc) { _oc = document.createElement("canvas"); _octx = _oc.getContext("2d"); }
    if (_oc.width !== pad * dpr) { _oc.width = pad * dpr; _oc.height = pad * dpr; }
    const o = _octx;
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.clearRect(0, 0, pad, pad);
    // 1) grayscale emoji
    o.filter = "grayscale(1) contrast(1.15)";
    o.textAlign = "center";
    o.textBaseline = "middle";
    o.font = `${size}px ${EMOJI_FONT}`;
    o.fillText(emoji, pad / 2, pad / 2);
    o.filter = "none";
    // 2) colour overlay, clipped to the emoji's own pixels
    o.globalCompositeOperation = "source-atop";
    o.globalAlpha = 0.62;
    o.fillStyle = color;
    o.fillRect(0, 0, pad, pad);
    o.globalAlpha = 1;
    o.globalCompositeOperation = "source-over";
    return pad;
  }

  function drawPoof(r) {
    const hx = Math.cos(r.heading), hy = Math.sin(r.heading);
    ctx.save();
    for (let k = 0; k < 3; k++) {
      const back = 11 + k * 6 + Math.random() * 3;
      const px = r.x - hx * back, py = r.y - hy * back;
      const rad = 7 - k * 1.6 + Math.random() * 2;
      ctx.globalAlpha = 0.5 - k * 0.13;
      ctx.fillStyle = "rgba(225,230,240,0.9)";
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawRacer(r) {
    if (r.boosting && r.spin <= 0) drawPoof(r);
    const size = 22;
    const pad = emojiTinted(r.emoji, size, r.color);

    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.spinAngle); // upright unless spinning out
    ctx.drawImage(_oc, -pad / 2, -pad / 2, pad, pad);
    ctx.restore();

    if (r.spin > 0) {
      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px system-ui";
      ctx.textAlign = "center";
      ctx.fillText("SPIN!", r.x, r.y - 18);
      ctx.textAlign = "start";
    }
  }

  let grassPattern = null;
  function drawGrassTexture() {
    if (!grassPattern) {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 24;
      const tctx = tile.getContext("2d");
      tctx.fillStyle = "#214d2b";
      tctx.fillRect(0, 0, 24, 24);
      tctx.fillStyle = "rgba(255,255,255,0.025)";
      tctx.fillRect(0, 0, 12, 12);
      tctx.fillRect(12, 12, 12, 12);
      grassPattern = ctx.createPattern(tile, "repeat");
    }
    ctx.fillStyle = grassPattern;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  }

  function hexAlpha(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  /* ---------- overtaking: steer smoothly around the racer ahead ---------- */
  const PASS_LOOK = 58;    // px ahead to watch for a blocker
  const PASS_WIDTH = 22;   // lateral corridor counted as "in my path"
  const PASS_CLEAR = 19;   // lateral gap we aim to open up to clear them
  const PASS_HOLD = 0.85;  // s to stay committed after the blocker drops away
  const LAT_TAU = 0.16;    // easing time constant (smaller = quicker, less smooth)
  const LAT_MAX = 95;      // max lateral speed (px/s)
  const DEADBAND = 2;      // |lateral| below this counts as "dead ahead"
  const ALIGN_DIST = 9;    // alignment tolerance for a "directly behind" hit

  function updateOvertaking(dt) {
    const rs = state.racers;
    rs.forEach((r) => {
      if (r.done) return; // finished racers are parked
      if (r.spin > 0) { r.passTimer = 0; r.passDir = 0; r.targetLat = 0; }

      const hx = Math.cos(r.heading), hy = Math.sin(r.heading);
      let nearest = Infinity, blockLat = 0, found = false;
      if (r.spin <= 0) {
        for (const o of rs) {
          if (o === r) continue;
          const relx = o.x - r.x, rely = o.y - r.y;
          const fwd = relx * hx + rely * hy;       // >0 => o is ahead of r
          if (fwd <= 4 || fwd > PASS_LOOK) continue;
          const lateral = hx * rely - hy * relx;   // signed left distance to o
          if (Math.abs(lateral) > PASS_WIDTH) continue;
          if (fwd < nearest) { nearest = fwd; blockLat = lateral; found = true; }
        }
      }

      // Commit to a side (with hysteresis) and pick a target offset.
      if (found) {
        if (r.passTimer <= 0) {
          const pose = poseAt(r.line, r.s);
          const off = r.line.offset[pose.index];
          const roomLeft = r.line.halfUsable - off;   // room to increase lat
          const roomRight = r.line.halfUsable + off;  // room to decrease lat
          if (blockLat > DEADBAND) r.passDir = -1;        // blocker on the left -> go right
          else if (blockLat < -DEADBAND) r.passDir = 1;   // blocker on the right -> go left
          else r.passDir = roomLeft >= roomRight ? 1 : -1; // dead ahead -> roomier side
        }
        r.passTimer = PASS_HOLD;
      } else if (r.passTimer > 0) {
        r.passTimer -= dt;
        if (r.passTimer <= 0) r.passDir = 0;
      }

      // Target lateral offset: only as far as needed to open PASS_CLEAR of gap.
      let target;
      if (found && r.passDir !== 0) target = r.lat + blockLat + r.passDir * PASS_CLEAR;
      else if (r.passDir !== 0) target = r.passDir * PASS_CLEAR; // hold clear while passing
      else target = 0;                                          // path clear -> back to line

      // Critically-damped easing toward the target, capped to LAT_MAX.
      const ease = 1 - Math.exp(-dt / LAT_TAU);
      let delta = (target - r.lat) * ease;
      const cap = LAT_MAX * dt;
      if (delta > cap) delta = cap; else if (delta < -cap) delta = -cap;
      r.lat += delta;
      r.targetLat = target;
      writePose(r, r.line);
    });
  }

  /* ---------- jostling ---------- */
  // Is one racer directly behind and aligned with the other? Returns the
  // rear attacker (who earns the +25), or null for side-by-side contact.
  function rearAttacker(a, b) {
    const relx = b.x - a.x, rely = b.y - a.y;
    const ax = Math.cos(a.heading), ay = Math.sin(a.heading);
    const bx = Math.cos(b.heading), by = Math.sin(b.heading);
    const aFwd = relx * ax + rely * ay;          // >0 => b ahead of a
    const aLat = ax * rely - ay * relx;          // a's lateral distance to b
    const bFwd = -relx * bx - rely * by;         // >0 => a ahead of b
    const bLat = bx * -rely - by * -relx;
    const aBehind = aFwd > 0 && Math.abs(aLat) < ALIGN_DIST;
    const bBehind = bFwd > 0 && Math.abs(bLat) < ALIGN_DIST;
    if (aBehind && !bBehind) return a;
    if (bBehind && !aBehind) return b;
    return null;
  }

  function resolveJostles() {
    const rs = state.racers;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.done || b.done) continue;
        if (a.cooldown > 0 || b.cooldown > 0) continue;
        if (a.spin > 0 || b.spin > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < TOUCH_DIST) {
          const res = resolveJostle(a, b, rearAttacker(a, b));
          logEvent(res);
        }
      }
    }
  }

  function logEvent(res) {
    state.events.unshift(res);
    if (state.events.length > 6) state.events.pop();
    renderEvents();
  }

  // Finishers in crossing order, then the rest by distance covered.
  function finalRanking() {
    const rest = state.racers
      .filter((r) => !r.done)
      .map((r) => ({ r, prog: r.lap * (r.line ? r.line.length : 1) + r.s }))
      .sort((a, b) => b.prog - a.prog)
      .map((e) => e.r);
    return state.finishOrder.concat(rest);
  }

  // Record final standings (given the ranked order) onto each racer's form.
  function recordRaceResults(ranked) {
    const n = state.racers.length;
    ranked.forEach((r, i) => {
      if (!r.races) r.races = [];
      r.races.unshift({ pos: i + 1, field: n, day: state.day });
      if (r.races.length > 5) r.races.length = 5;
    });
    // Keep the most-recent field in finishing order (winner first) for breeding.
    state.lastRaced = ranked.slice();
  }

  /* ---------- generation ---------- */
  function buildLines() {
    state.racers.forEach((r) => {
      r.line = buildRacingLine(state.track, r.params.visionFrac);
    });
  }

  function generate() {
    state.track = generateTrack({
      numTurns: state.numTurns,
      seed: state.seed,
      width: VIEW_W,
      height: VIEW_H,
    });
    buildLines();
    resetRacers();
    draw();
  }

  function newRacers() {
    const fresh = [];
    for (let i = 0; i < NUM_RACERS; i++) fresh.push(createRandomRacer(i));
    fresh.forEach((r) => state.roster.push(r));
    setRaceLineup(fresh);
    refreshBreedUI();
  }

  // Put a set of racers on the grid (any of the roster).
  function setRaceLineup(racers) {
    pause();
    state.racers = racers.slice();
    state.lastRaced = state.racers.slice(); // the field that's about to race
    if (state.track) buildLines();
    resetRacers();
    renderCards();
    draw();
  }

  const ROW_GAP = 24;   // arc-length spacing between grid rows (px)
  const GRID_LAT = 13;  // lateral stagger of the starting grid (px)

  function resetRacers() {
    state.finished = false;
    state.winner = null;
    const n = state.racers.length;
    state.racers.forEach((r, i) => {
      // Staggered grid just past the start line; pole (racer 0) at the front.
      r.s = (n - 1 - i) * ROW_GAP;
      r.lat = (i % 2 === 0 ? -1 : 1) * GRID_LAT;
      r.targetLat = 0;
      r.passDir = 0;
      r.passTimer = 0;
      r.speed = 0;
      r.lap = 0;
      r.spin = 0;
      r.spinAngle = 0;
      r.cooldown = 0;
      r.stamina = 100;
      r.boosting = false;
      r.finished = false;
      r.done = false;
      if (r.line) writePose(r, r.line);
    });
    state.finishOrder = [];
    state.events = [];
    renderEvents();
    renderLeaderboard();
  }

  /* ---------- animation ---------- */
  function leaderOf(racers) {
    let best = null, bestProg = -Infinity;
    racers.forEach((r) => {
      const prog = r.lap * (r.line ? r.line.length : 1) + r.s;
      if (prog > bestProg) { bestProg = prog; best = r; }
    });
    return best;
  }

  // Continuous render loop: always draws (so the RGB glow keeps cycling), but
  // only advances the simulation while running.
  function tick(now) {
    const real = Math.min(0.05, (now - state.lastT) / 1000 || 0);
    state.lastT = now;
    const dt = real * TIME_SCALE;

    if (state.running && !state.finished) {
      const raceCtx = { totalLaps: state.totalLaps };
      state.racers.forEach((r) => { if (!r.done) stepRacer(r, dt, raceCtx); });
      updateOvertaking(dt);
      resolveJostles();

      // Record finishers; the race runs until 3rd place crosses the line.
      state.racers.forEach((r) => {
        if (!r.done && r.lap >= state.totalLaps) { r.done = true; r.boosting = false; state.finishOrder.push(r); }
      });
      const needed = Math.min(3, state.racers.length);
      if (state.finishOrder.length >= needed) {
        const ranked = finalRanking();
        state.finished = true;
        state.winner = ranked[0];
        recordRaceResults(ranked);
        state.day++;              // a completed race advances the calendar
        updateDay();
        pause();
        renderCards();
        renderHallOfFame();
      }
      renderLeaderboard();
    }

    draw(now);
    requestAnimationFrame(tick);
  }

  function play() {
    if (state.running) return;
    if (state.finished) resetRacers(); // restart a finished race
    state.running = true;
    document.getElementById("play").textContent = "Pause";
  }

  function pause() {
    state.running = false;
    document.getElementById("play").textContent = "Play";
  }

  /* ---------- panel rendering ---------- */
  function statBar(label, val, tbd) {
    return (
      `<div class="bar-row${tbd ? " tbd" : ""}">` +
      `<span class="bar-label">${label}</span>` +
      `<span class="bar-track"><span class="bar-fill" style="width:${val}%"></span></span>` +
      `<span class="bar-val">${val}</span>` +
      `</div>`
    );
  }

  function genomeHtml(r) {
    const genes = GENE_PAIRS.map((p) => {
      const lo = r.genes[p.min].min;
      const hi = r.genes[p.max].max;
      return (
        `<div class="gene">` +
        `<span class="g-cell"><i>${SHORT[p.min]}</i><span class="g-tag lo">min</span><b>${lo}</b></span>` +
        `<span class="g-x">×</span>` +
        `<span class="g-cell"><i>${SHORT[p.max]}</i><span class="g-tag hi">max</span><b>${hi}</b></span>` +
        `</div>`
      );
    }).join("");
    return `<details class="genome"><summary>Genome</summary><div class="genes">${genes}</div></details>`;
  }

  function ovrClass(o) {
    return o >= 80 ? "ovr-elite" : o >= 60 ? "ovr-high" : o >= 40 ? "ovr-mid" : "ovr-low";
  }

  function sexTag(sex) {
    const cls = sex === "Boi" ? "sx-boi" : sex === "Gurl" ? "sx-gurl" : "sx-glompo";
    return `<span class="sex ${cls}">${sex}</span>`;
  }

  function formHtml(r) {
    if (!r.races || !r.races.length) {
      return `<div class="form-row"><span class="form-label">Last 5</span><span class="form-none">no races yet</span></div>`;
    }
    const chips = r.races
      .map((x) =>
        `<span class="form-chip p${Math.min(x.pos, 4)}" title="Day ${x.day != null ? x.day : "?"}: P${x.pos} of ${x.field}">${x.pos}</span>`
      )
      .join("");
    return `<div class="form-row"><span class="form-label">Last 5</span><span class="form-chips">${chips}</span></div>`;
  }

  function racerCardHtml(r) {
    const bars = STAT_DEFS.map((d) => statBar(d.label, r.stats[d.key], false)).join("");
    return (
      `<div class="card">` +
      `<div class="card-head"><span class="ovr ${ovrClass(r.ovr)}">${r.ovr}</span>` +
      `<span class="r-emoji">${r.emoji}</span>` +
      `<span class="dot" style="background:${r.color}"></span>` +
      `<span class="r-name"><b>${r.given}</b> <span class="lineage">${r.sire} · ${r.dam}</span></span>` +
      sexTag(r.sex) +
      `<code class="color-val">${r.color}</code></div>` +
      formHtml(r) +
      `${bars}${genomeHtml(r)}</div>`
    );
  }

  function renderCards() {
    cardsEl.innerHTML = state.racers.map(racerCardHtml).join("");
  }

  function renderLeaderboard() {
    const total = state.totalLaps;
    const ranked = state.racers
      .map((r) => ({ r, prog: r.lap * (r.line ? r.line.length : 1) + r.s }))
      .sort((a, b) => b.prog - a.prog);

    const banner =
      state.finished && state.winner
        ? `<div class="winner-banner">🏁 <b style="color:${state.winner.color}">${state.winner.given}</b> wins!</div>`
        : "";

    leaderboardEl.innerHTML =
      banner +
      ranked
        .map((e, i) => {
          const r = e.r;
          const win = state.finished && state.winner === r;
          const status =
            r.spin > 0 ? '<span class="spin">spin</span>'
            : r.boosting ? '<span class="boost-tag">BOOST</span>'
            : `${Math.round(r.speed)} px/s`;
          return (
            `<div class="lb-row${win ? " win" : ""}">` +
            `<span class="lb-pos">${i + 1}</span>` +
            `<span class="r-emoji">${r.emoji}</span>` +
            `<span class="lb-name">${r.given}${win ? " 🏁" : ""}</span>` +
            `<span class="lb-lap">${Math.min(r.lap, total)}/${total}</span>` +
            `<span class="lb-stat">${status}</span>` +
            `<span class="sta" title="stamina ${Math.round(r.stamina)}%">` +
            `<span class="sta-fill${r.boosting ? " on" : ""}" style="width:${Math.round(r.stamina)}%"></span>` +
            `</span>` +
            `</div>`
          );
        })
        .join("");
  }

  function renderEvents() {
    if (state.events.length === 0) {
      eventsEl.innerHTML = '<div class="event muted">No contact yet.</div>';
      return;
    }
    eventsEl.innerHTML = state.events
      .map(
        (e) =>
          `<div class="event"><b style="color:${e.winner.color}">${e.winner.given}</b>` +
          ` beats <b style="color:${e.loser.color}">${e.loser.given}</b> ` +
          `<span class="muted">(${e.wRoll} vs ${e.lRoll})</span>` +
          (e.rear ? ` <span class="rear">rear +25</span>` : "") +
          `</div>`
      )
      .join("");
  }

  function updateReadout() {
    const t = state.track;
    const meters = Math.round(t.length * 0.5);
    readout.innerHTML =
      `<span>Turns: <b>${t.numTurns}</b></span>` +
      `<span>Seed: <b>${t.seed}</b></span>` +
      `<span>Lap length: <b>~${meters} m</b></span>`;
  }

  /* ---------- breed view ---------- */
  const parentASel = document.getElementById("parentA");
  const parentBSel = document.getElementById("parentB");
  const cardAEl = document.getElementById("cardA");
  const cardBEl = document.getElementById("cardB");
  const childPanel = document.getElementById("childPanel");
  const recentListEl = document.getElementById("recentList");

  function fillParentSelect(sel, selectedIdx) {
    sel.innerHTML = state.roster
      .map((r, i) =>
        `<option value="${i}"${i === selectedIdx ? " selected" : ""}>${r.emoji} ${r.given} (${r.sire}·${r.dam})</option>`
      )
      .join("");
  }

  function refreshBreedUI() {
    let ai = parseInt(parentASel.value, 10);
    let bi = parseInt(parentBSel.value, 10);
    if (!Number.isFinite(ai) || ai >= state.roster.length) ai = 0;
    if (!Number.isFinite(bi) || bi >= state.roster.length) bi = Math.min(1, state.roster.length - 1);
    fillParentSelect(parentASel, ai);
    fillParentSelect(parentBSel, bi);
    renderParentCards();
  }

  // The most-recent race field, with quick A/B assign buttons.
  function renderRecentList() {
    const recent = state.lastRaced.length ? state.lastRaced : state.racers;
    recentListEl.innerHTML = recent
      .map((r) => {
        const idx = state.roster.indexOf(r);
        const last = r.races && r.races.length ? r.races[0] : null;
        const posChip = last
          ? `<span class="form-chip p${Math.min(last.pos, 4)}">${last.pos}</span>`
          : `<span class="form-chip p4">–</span>`;
        return (
          `<div class="recent-item">` +
          posChip +
          `<span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
          `<span class="r-emoji">${r.emoji}</span>` +
          `<span class="recent-name"><b>${r.given}</b> <span class="lineage">${r.sire}·${r.dam}</span></span>` +
          sexTag(r.sex) +
          `<button class="mini" data-slot="A" data-idx="${idx}">A</button>` +
          `<button class="mini" data-slot="B" data-idx="${idx}">B</button>` +
          `</div>`
        );
      })
      .join("");
  }

  // Default the parent slots to the most recent race (winner x runner-up).
  function setRecentParents() {
    const recent = state.lastRaced.length ? state.lastRaced : state.roster;
    let ai = state.roster.indexOf(recent[0]);
    let bi = state.roster.indexOf(recent[1] || recent[0]);
    if (ai < 0) ai = 0;
    if (bi < 0) bi = Math.min(1, state.roster.length - 1);
    if (bi === ai) bi = Math.min(ai + 1, state.roster.length - 1);
    fillParentSelect(parentASel, ai);
    fillParentSelect(parentBSel, bi);
    renderParentCards();
  }

  function openBreed() {
    renderRecentList();
    setRecentParents();
  }

  recentListEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button.mini");
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx, 10);
    const sel = btn.dataset.slot === "A" ? parentASel : parentBSel;
    sel.value = idx;
    renderParentCards();
  });

  function renderParentCards() {
    const a = state.roster[parseInt(parentASel.value, 10)];
    const b = state.roster[parseInt(parentBSel.value, 10)];
    cardAEl.innerHTML = a ? racerCardHtml(a) : "";
    cardBEl.innerHTML = b ? racerCardHtml(b) : "";
    updateBreedability(a, b);
  }

  function updateBreedability(a, b) {
    const btn = document.getElementById("breedBtn");
    const msg = document.getElementById("breedMsg");
    if (!a || !b) { btn.disabled = true; msg.textContent = ""; return; }
    if (a === b) { btn.disabled = true; msg.textContent = "Pick two different racers."; return; }
    if (a.sex === b.sex) {
      btn.disabled = true;
      msg.textContent =
        a.sex === "Glompo"
          ? "Glompos can't breed with Glompos."
          : `Two ${a.sex}s can't breed — needs different sexes.`;
      return;
    }
    btn.disabled = false;
    msg.textContent = "";
  }

  function doBreed() {
    const a = state.roster[parseInt(parentASel.value, 10)];
    const b = state.roster[parseInt(parentBSel.value, 10)];
    if (!canBreed(a, b)) return;
    const child = breed(a, b);
    state.lastChild = child;
    renderChildPanel(child, a, b);
  }

  function ensureRostered(racer) {
    if (state.roster.indexOf(racer) === -1) state.roster.push(racer);
  }

  // Put the child into a parent slot so it can be interbred with a chosen parent.
  function childToSlot(sel, child) {
    ensureRostered(child);
    refreshBreedUI();
    sel.value = state.roster.indexOf(child);
    renderParentCards();
  }

  function renderChildPanel(child, a, b) {
    childPanel.innerHTML =
      `<div class="child-head">Offspring of <b>${a.given}</b> × <b>${b.given}</b></div>` +
      `<div class="child-body">${racerCardHtml(child)}</div>` +
      `<div class="child-actions">` +
      `<button id="keepChild" class="action primary">Add to roster</button>` +
      `<button id="childToA" class="action">Breed as Parent A →</button>` +
      `<button id="childToB" class="action">← Breed as Parent B</button>` +
      `<button id="raceTrio" class="action">Race A · B · child</button>` +
      `</div>`;
    document.getElementById("keepChild").addEventListener("click", () => {
      ensureRostered(child);
      refreshBreedUI();
    });
    document.getElementById("childToA").addEventListener("click", () => childToSlot(parentASel, child));
    document.getElementById("childToB").addEventListener("click", () => childToSlot(parentBSel, child));
    document.getElementById("raceTrio").addEventListener("click", () => {
      ensureRostered(child);
      setRaceLineup([a, b, child]);
      showView("race");
    });
  }

  parentASel.addEventListener("change", renderParentCards);
  parentBSel.addEventListener("change", renderParentCards);
  document.getElementById("breedBtn").addEventListener("click", doBreed);
  document.getElementById("addRandom").addEventListener("click", () => {
    state.roster.push(createRandomRacer(state.roster.length));
    refreshBreedUI();
  });

  /* ---------- day counter ---------- */
  const dayNumEl = document.getElementById("dayNum");
  function updateDay() {
    if (dayNumEl) dayNumEl.textContent = state.day;
  }

  /* ---------- leaderboard (hall of fame) ---------- */
  const hofEl = document.getElementById("hof");

  function scoreOf(r) {
    let pts = 0, wins = 0, podiums = 0;
    (r.races || []).forEach((x) => {
      if (x.pos === 1) { pts += 5; wins++; }
      else if (x.pos === 2) pts += 3;
      else if (x.pos === 3) pts += 2;
      else pts += 1;
      if (x.pos <= 3) podiums++;
    });
    return { pts, wins, podiums, races: (r.races || []).length };
  }

  function renderHallOfFame() {
    const ranked = state.roster
      .map((r) => Object.assign({ r }, scoreOf(r)))
      .filter((e) => e.races > 0)
      .sort((a, b) => b.pts - a.pts || b.wins - a.wins || b.podiums - a.podiums)
      .slice(0, 10);

    if (!ranked.length) {
      hofEl.innerHTML = '<p class="hof-empty">No races completed yet — run a race to populate the standings.</p>';
      return;
    }
    hofEl.innerHTML =
      `<div class="hof-row hof-head"><span>#</span><span></span><span class="hof-name">Racer</span>` +
      `<span title="Overall">OVR</span><span title="Wins">W</span><span title="Podiums">Pod</span><span title="Races">R</span><span>Pts</span></div>` +
      ranked
        .map((e, i) => {
          const r = e.r;
          return (
            `<div class="hof-row">` +
            `<span class="hof-rank">${i + 1}</span>` +
            `<span class="r-emoji">${r.emoji}</span>` +
            `<span class="hof-name"><b>${r.given}</b> <span class="lineage">${r.sire} · ${r.dam}</span></span>` +
            `<span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
            `<span>${e.wins}</span><span>${e.podiums}</span><span>${e.races}</span>` +
            `<span class="hof-pts">${e.pts}</span>` +
            `</div>`
          );
        })
        .join("");
  }

  /* ---------- view tabs ---------- */
  function showView(name) {
    document.querySelectorAll(".view").forEach((v) =>
      v.classList.toggle("active", v.id === "view-" + name)
    );
    document.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.dataset.view === name)
    );
    if (name === "breed") openBreed();
    if (name === "leaderboard") renderHallOfFame();
  }
  document.querySelectorAll(".tab").forEach((t) =>
    t.addEventListener("click", () => showView(t.dataset.view))
  );

  /* ---------- controls ---------- */
  const turnButtons = document.querySelectorAll(".turn-btn");
  const seedInput = document.getElementById("seed");

  function setTurns(n) {
    state.numTurns = n;
    turnButtons.forEach((b) =>
      b.classList.toggle("active", Number(b.dataset.turns) === n)
    );
    generate();
  }

  turnButtons.forEach((btn) =>
    btn.addEventListener("click", () => setTurns(Number(btn.dataset.turns)))
  );

  seedInput.addEventListener("input", () => {
    const v = parseInt(seedInput.value, 10);
    state.seed = Number.isFinite(v) ? v : 0;
    generate();
  });

  document.getElementById("laps").addEventListener("input", (e) => {
    const v = parseInt(e.target.value, 10);
    state.totalLaps = Number.isFinite(v) && v >= 1 ? v : 1;
    pause();
    resetRacers();
    draw();
  });

  document.getElementById("randomize").addEventListener("click", () => {
    state.seed = Math.floor(Math.random() * 100000);
    seedInput.value = state.seed;
    generate();
  });

  document.getElementById("regen").addEventListener("click", generate);
  document.getElementById("reroll").addEventListener("click", newRacers);

  document.getElementById("show-center").addEventListener("change", (e) => {
    state.showCenter = e.target.checked;
    if (!state.running) draw();
  });

  document.getElementById("show-line").addEventListener("change", (e) => {
    state.showLine = e.target.checked;
    if (!state.running) draw();
  });

  document.getElementById("play").addEventListener("click", () => {
    state.running ? pause() : play();
  });

  document.getElementById("reset").addEventListener("click", () => {
    resetRacers();
    if (!state.running) draw();
  });

  /* ---------- init ---------- */
  setupCanvas();
  state.roster = [];
  for (let i = 0; i < 6; i++) state.roster.push(createRandomRacer(i));
  state.racers = state.roster.slice(0, NUM_RACERS);
  state.lastRaced = state.racers.slice();
  updateDay();
  renderCards();
  openBreed();
  setTurns(2);
  state.lastT = performance.now();
  requestAnimationFrame(tick);
})();
