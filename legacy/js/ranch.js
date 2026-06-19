/* ranch.js — the player "control space".
 *
 * Shows your stable of pets (with stats) and the daily race: each day a track
 * is auto-generated along with 5 random AI opponents. Pick a pet, race it
 * against the field, and the day advances.
 *
 * Reuses pure logic from track.js (generateTrack, createRNG) and racer.js
 * (createRandomRacer, buildRacingLine, poseAt, stepRacer, resolveJostle). The
 * rendering + sim glue here mirrors debug's engine, kept self-contained.
 */

(function () {
  const canvas = document.getElementById("track");
  const ctx = canvas.getContext("2d");
  const petsEl = document.getElementById("pets");
  const oppEl = document.getElementById("opponents");
  const standingsEl = document.getElementById("standings");
  const rewardEl = document.getElementById("reward");
  const readout = document.getElementById("readout");
  const raceBtn = document.getElementById("race");
  const dayNumEl = document.getElementById("dayNum");
  const penA = document.getElementById("penA");
  const penB = document.getElementById("penB");
  const penBreed = document.getElementById("penBreed");
  const penMsg = document.getElementById("penMsg");

  const VIEW_W = 1000, VIEW_H = 600;
  const TOUCH_DIST = 16;
  const QUAL_LAPS = 1;     // qualifying is a single lap to set the grid
  const PET_CAPACITY = 6;
  const FIELD_SIZE = 10;   // racers per race
  const MAX_ENTRIES = 2;   // pets the player may enter
  const MEET_RACES = 2;    // races per meet; rewards come after the last one
  const POINTS = [12, 9, 8, 7, 6, 5, 4, 3, 2, 1]; // points by finishing position
  const TIME_SCALE = 1.5;  // sim runs faster than real time (race ~2/3 the wall clock)
  const GAIN_BIG = 3;      // stat gain at/above this shows blue ("a lot"), else green
  const EMOJI_FONT = '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

  // OVR classes the player can enter: opponents are generated within the band.
  const RACE_CLASSES = [
    { key: "baby", label: "Baby", lo: 4, hi: 15 },
    { key: "30s", label: "30s", lo: 28, hi: 40 },
    { key: "60s", label: "60s", lo: 58, hi: 70 },
    { key: "90s", label: "90s", lo: 86, hi: 96 },
    { key: "elite", label: "Elite", lo: 94, hi: 100 },
  ];

  const state = {
    day: 1,
    raceClass: "baby",
    pets: [],         // the player's stable
    opponents: [],    // today's 5 AI racers
    track: null,
    laps: 3,          // laps for this meet's points races (random per meet)
    racers: [],       // current race field (selected pet + opponents)
    finishOrder: [],  // racers in the order they cross the finish
    entries: [],      // indices into pets of the entered pets (up to MAX_ENTRIES)
    meetRace: 0,      // 0 = qualifying/pick, 1..MEET_RACES = points races
    qualified: false, // has the field qualified this meet (then you pick entries)
    raceTime: 0,      // sim-time clock for the current race (for lap timing)
    reward: null,     // { claimable: [racers] } when the player may recruit one
    running: false,
    finished: false,
    winner: null,
    lastT: 0,
  };

  const FINISH_PLACES = 3; // race ends once this many racers finish

  /* ---------- canvas ---------- */
  function setupCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = VIEW_W * dpr;
    canvas.height = VIEW_H * dpr;
    canvas.style.aspectRatio = VIEW_W + " / " + VIEW_H;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ---------- meet generation ---------- */
  // One random track per meet: random 2/3/4 turns and a random lap count.
  function generateMeetTrack() {
    const numTurns = 2 + Math.floor(Math.random() * 3);  // 2, 3 or 4
    const seed = Math.floor(Math.random() * 1e9);
    state.track = generateTrack({ numTurns, seed, width: VIEW_W, height: VIEW_H });
    state.laps = 2 + Math.floor(Math.random() * 4);       // 2..5 laps for the points races
  }

  // True once a meet has begun (qualifying running or between/through its races).
  function meetLocked() {
    return state.running || (state.meetRace >= 1 && !state.finished);
  }

  // Begin a fresh meet: new track, new opponents, points + best laps reset.
  // The meet opens with a qualifying lap (meetRace = 0).
  function startNewMeet() {
    state.meetRace = 0;           // qualifying
    state.qualified = false;
    state.finished = false;
    state.winner = null;
    state.reward = null;
    state.entries = [];           // entries are picked AFTER qualifying
    state.pets.forEach((p) => { if (p) p.lastGain = null; }); // clear last race's gain marks
    generateMeetTrack();
    generateOpponents();
    setupQualifying();            // all eligible pets line up to qualify
    standingsEl.innerHTML = "";
    renderReward();
    renderOpponents();
    renderPets();
    draw();
    updateRaceBtn();
  }

  // Next race of the meet: SAME track + field + points + best laps, reset grid.
  function nextMeetRace() {
    state.meetRace++;
    state.finished = false;
    relineField();
    draw();
  }

  function currentClass() {
    return RACE_CLASSES.find((c) => c.key === state.raceClass) || RACE_CLASSES[0];
  }

  // Generate the day's 5 opponents within the chosen OVR class band.
  function generateOpponents() {
    const cls = currentClass();
    state.opponents = [];
    for (let i = 0; i < FIELD_SIZE; i++) {
      let target = cls.lo + Math.random() * (cls.hi - cls.lo);
      if (cls.key === "baby") target += 3 + Math.random() * 2; // baby-class NPCs get +3..+5 OVR
      state.opponents.push(createOpponent(target));
    }
  }

  function setClass(key) {
    if (meetLocked()) return;                       // not while racing
    if (state.qualified && !state.finished) return; // not after qualifying
    state.raceClass = key;
    document.querySelectorAll(".class-btn").forEach((b) =>
      b.classList.toggle("active", b.dataset.class === key)
    );
    if (state.finished) {
      startNewMeet();             // begin configuring a fresh meet at the new class
    } else {
      generateOpponents();        // pre-meet: re-roll the field at the new class
      setupQualifying();
      renderOpponents();
      draw();
      updateRaceBtn();
    }
  }

  // Every stable pet eligible to run (Ancient/dead excluded) — these all qualify.
  function eligiblePets() {
    return state.pets.filter((p) => p && canRacePet(p, state.day));
  }

  // The entered pets (picked after qualifying) that can race.
  function racingPets() {
    return state.entries
      .map((i) => state.pets[i])
      .filter((p) => p && canRacePet(p, state.day));
  }

  // Opponents used to fill the field around the entered pets (total = FIELD_SIZE).
  function usedOpponents() {
    return state.opponents.slice(0, Math.max(0, FIELD_SIZE - racingPets().length));
  }

  // Rough qualifying lap time for an NPC (they don't actually run a solo lap).
  // Derived from top speed + cornering ability over the track, with a little noise.
  function estimateLapTime(r) {
    // Avg-speed fraction of top speed over a standing lap, nudged by cornering
    // skill. Tuned to land near a pet's real solo qualifying lap.
    const factor = 0.5 + (r.stats.turning / 100) * 0.08 + (r.stats.vision / 100) * 0.05;
    const avg = r.params.maxSpeed * factor;
    const noise = 0.96 + Math.random() * 0.08;
    return (state.track.length / avg) * noise;
  }

  // Reset the meet's point totals + best laps. Every eligible pet gets a clean
  // best lap (set by its qualifying run); NPCs get an estimate.
  function resetMeetTotals() {
    eligiblePets().forEach((p) => { p.meetPoints = 0; p.bestLap = Infinity; });
    state.opponents.forEach((o) => { o.meetPoints = 0; o.bestLap = estimateLapTime(o); });
  }

  // Qualifying field = ALL eligible stable pets (no NPCs on track).
  function setupQualifying() {
    resetMeetTotals();
    state.racers = eligiblePets();
    state.racers.forEach((r) => { r.line = buildRacingLine(state.track, r.params.visionFrac); });
    resetField();
  }

  // After picking entries, build the race grid: entries + NPCs ordered by lap time.
  function buildRaceGrid() {
    const field = racingPets().concat(usedOpponents());
    field.sort((a, b) => (a.bestLap == null ? Infinity : a.bestLap) - (b.bestLap == null ? Infinity : b.bestLap));
    state.racers = field;
    state.racers.forEach((r) => { r.line = buildRacingLine(state.track, r.params.visionFrac); });
    resetField();
  }

  // Rebuild lines for the existing field on a new track (race 2 of a meet),
  // dropping any pet that died between races. Keeps meetPoints.
  function relineField() {
    state.racers = state.racers.filter(
      (r) => !(r.bornDay != null && ageStage(petAge(r, state.day)) === "Dead")
    );
    state.racers.forEach((r) => {
      r.line = buildRacingLine(state.track, r.params.visionFrac);
    });
    resetField();
  }

  function resetField() {
    const n = state.racers.length;
    state.racers.forEach((r, i) => {
      const L = r.line ? r.line.length : 1;
      r.s = (n - 1 - i) * 24;
      r.lat = (i % 2 === 0 ? -1 : 1) * 13;
      r.targetLat = 0; r.passDir = 0; r.passTimer = 0;
      r.speed = 0; r.lap = 0;
      r.spin = 0; r.spinAngle = 0; r.cooldown = 0;
      r.stamina = 100; r.boosting = false;
      r.done = false;
      r.lapStart = 0; r.prevLap = 0;   // lap-timing state (per race)
      if (r.line) writePose(r, r.line);
    });
    state.raceTime = 0;
    state.finishOrder = [];
    state.finished = false;
    state.winner = null;
  }

  /* ---------- track edges / drawing ---------- */
  function buildEdges(track) {
    const hw = track.trackWidth / 2;
    const left = [], right = [];
    for (let i = 0; i < track.points.length; i++) {
      const p = track.points[i], nrm = track.normals[i];
      left.push({ x: p.x + nrm.x * hw, y: p.y + nrm.y * hw });
      right.push({ x: p.x - nrm.x * hw, y: p.y - nrm.y * hw });
    }
    return { left, right };
  }

  function tracePath(points) {
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  function draw() {
    if (!state.track) return;
    ctx.clearRect(0, 0, VIEW_W, VIEW_H);
    ctx.fillStyle = "#214d2b";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    drawGrassTexture();

    const { left, right } = buildEdges(state.track);
    ctx.beginPath();
    tracePath(left);
    tracePath(right);
    ctx.fillStyle = "#3a3f47";
    ctx.fill("evenodd");

    drawCurb(left);
    drawCurb(right);

    ctx.beginPath();
    tracePath(state.track.points);
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 16]);
    ctx.stroke();
    ctx.setLineDash([]);

    drawStartLine(left[0], right[0]);
    state.racers.forEach(drawRacer);
  }

  function drawCurb(edge) {
    ctx.lineWidth = 6;
    ctx.lineCap = "butt";
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i], b = edge[(i + 1) % edge.length];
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

  let _oc = null, _octx = null;
  function emojiTinted(emoji, size, color) {
    const dpr = window.devicePixelRatio || 1;
    const pad = Math.ceil(size * 1.7);
    if (!_oc) { _oc = document.createElement("canvas"); _octx = _oc.getContext("2d"); }
    if (_oc.width !== pad * dpr) { _oc.width = pad * dpr; _oc.height = pad * dpr; }
    const o = _octx;
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.clearRect(0, 0, pad, pad);
    o.filter = "grayscale(1) contrast(1.15)";
    o.textAlign = "center";
    o.textBaseline = "middle";
    o.font = `${size}px ${EMOJI_FONT}`;
    o.fillText(emoji, pad / 2, pad / 2);
    o.filter = "none";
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
    const isPet = state.pets.indexOf(r) >= 0; // any of the player's pets
    if (r.boosting && r.spin <= 0) drawPoof(r);
    const size = 22 * (isPet ? 1.15 : 1);
    const pad = emojiTinted(r.emoji, size, r.color);
    ctx.save();
    ctx.translate(r.x, r.y);
    ctx.rotate(r.spinAngle);
    if (isPet) {
      ctx.beginPath();
      ctx.arc(0, 0, pad * 0.42, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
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

  /* ---------- overtaking + jostling (mirrors debug engine) ---------- */
  const PASS_LOOK = 58, PASS_WIDTH = 22, PASS_CLEAR = 19, PASS_HOLD = 0.85;
  const LAT_TAU = 0.16, LAT_MAX = 95, DEADBAND = 2, ALIGN_DIST = 9;

  function updateOvertaking(dt) {
    state.racers.forEach((r) => {
      if (r.done) return; // finished racers are parked
      if (r.spin > 0) { r.passTimer = 0; r.passDir = 0; r.targetLat = 0; }
      const hx = Math.cos(r.heading), hy = Math.sin(r.heading);
      let nearest = Infinity, blockLat = 0, found = false;
      if (r.spin <= 0) {
        for (const o of state.racers) {
          if (o === r) continue;
          const relx = o.x - r.x, rely = o.y - r.y;
          const fwd = relx * hx + rely * hy;
          if (fwd <= 4 || fwd > PASS_LOOK) continue;
          const lateral = hx * rely - hy * relx;
          if (Math.abs(lateral) > PASS_WIDTH) continue;
          if (fwd < nearest) { nearest = fwd; blockLat = lateral; found = true; }
        }
      }
      if (found) {
        if (r.passTimer <= 0) {
          const pose = poseAt(r.line, r.s);
          const off = r.line.offset[pose.index];
          const roomLeft = r.line.halfUsable - off;
          const roomRight = r.line.halfUsable + off;
          if (blockLat > DEADBAND) r.passDir = -1;
          else if (blockLat < -DEADBAND) r.passDir = 1;
          else r.passDir = roomLeft >= roomRight ? 1 : -1;
        }
        r.passTimer = PASS_HOLD;
      } else if (r.passTimer > 0) {
        r.passTimer -= dt;
        if (r.passTimer <= 0) r.passDir = 0;
      }
      let target;
      if (found && r.passDir !== 0) target = r.lat + blockLat + r.passDir * PASS_CLEAR;
      else if (r.passDir !== 0) target = r.passDir * PASS_CLEAR;
      else target = 0;
      const ease = 1 - Math.exp(-dt / LAT_TAU);
      let delta = (target - r.lat) * ease;
      const cap = LAT_MAX * dt;
      if (delta > cap) delta = cap; else if (delta < -cap) delta = -cap;
      r.lat += delta;
      r.targetLat = target;
      writePose(r, r.line);
    });
  }

  function rearAttacker(a, b) {
    const relx = b.x - a.x, rely = b.y - a.y;
    const ax = Math.cos(a.heading), ay = Math.sin(a.heading);
    const bx = Math.cos(b.heading), by = Math.sin(b.heading);
    const aFwd = relx * ax + rely * ay;
    const aLat = ax * rely - ay * relx;
    const bFwd = -relx * bx - rely * by;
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
        // Your own pets never spin each other out.
        if (state.pets.indexOf(a) >= 0 && state.pets.indexOf(b) >= 0) continue;
        if (a.cooldown > 0 || b.cooldown > 0) continue;
        if (a.spin > 0 || b.spin > 0) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < TOUCH_DIST) {
          resolveJostle(a, b, rearAttacker(a, b));
        }
      }
    }
  }

  function leaderOf(racers) {
    let best = null, bestProg = -Infinity;
    racers.forEach((r) => {
      const prog = r.lap * (r.line ? r.line.length : 1) + r.s;
      if (prog > bestProg) { bestProg = prog; best = r; }
    });
    return best;
  }

  function rankField() {
    // Finishers in crossing order, then the rest by distance covered.
    const rest = state.racers
      .filter((r) => !r.done)
      .map((r) => ({ r, prog: r.lap * (r.line ? r.line.length : 1) + r.s }))
      .sort((a, b) => b.prog - a.prog)
      .map((e) => e.r);
    return state.finishOrder.concat(rest);
  }

  /* ---------- race loop ---------- */
  function tick(now) {
    const real = Math.min(0.05, (now - state.lastT) / 1000 || 0);
    state.lastT = now;
    const dt = real * TIME_SCALE;

    if (state.running && !state.finished) {
      const qualifying = state.meetRace === 0;
      const lapTarget = qualifying ? QUAL_LAPS : state.laps;
      const raceCtx = { totalLaps: lapTarget };
      state.raceTime += dt;
      state.racers.forEach((r) => { if (!r.done) stepRacer(r, dt, raceCtx); });
      updateOvertaking(dt);
      resolveJostles();

      state.racers.forEach((r) => {
        if (r.done) return;
        // Lap completed this frame? Record the split and update the best lap.
        if (r.lap > r.prevLap) {
          const lt = state.raceTime - r.lapStart;
          r.lapStart = state.raceTime;
          r.prevLap = r.lap;
          if (lt < (r.bestLap == null ? Infinity : r.bestLap)) r.bestLap = lt;
        }
        if (r.lap >= lapTarget) { r.done = true; r.boosting = false; state.finishOrder.push(r); }
      });
      // Qualifying runs until the entered pets finish; races to 3rd place.
      const needed = qualifying ? state.racers.length : Math.min(FINISH_PLACES, state.racers.length);
      if (state.finishOrder.length >= needed) finishPhase();
    }
    draw();
    requestAnimationFrame(tick);
  }

  function startRace() {
    if (state.running) return;

    if (state.finished) {
      // Last meet is over — begin a fresh meet (opens with qualifying).
      if (eligiblePets().length === 0) return;
      startNewMeet();
      // fall through to run qualifying immediately
    }

    if (state.meetRace === 0 && !state.qualified) {
      // Qualifying: all eligible stable pets run.
      if (eligiblePets().length === 0) return;
      setupQualifying();
    } else if (state.meetRace === 0 && state.qualified) {
      // Entries picked — build the grid and start Race 1.
      if (racingPets().length === 0) return;
      buildRaceGrid();
      state.meetRace = 1;
    }
    // (meetRace >= 1 already racing: field set by buildRaceGrid / nextMeetRace)

    if (state.racers.length === 0) return;
    state.running = true;
    state.lastT = performance.now();
    updateRaceBtn();
    updatePenBreedability();
  }

  // Age every pet to the new day: Old loss on transition, remove the dead.
  function agePets() {
    for (let i = 0; i < state.pets.length; i++) {
      const p = state.pets[i];
      if (!p) continue;
      if (ageTick(p, state.day) === "Dead") {
        state.pets[i] = undefined;
        const at = state.entries.indexOf(i);
        if (at >= 0) state.entries.splice(at, 1); // drop dead pet from entries
      }
    }
  }

  function finishPhase() {
    state.running = false;
    if (state.meetRace === 0) finishQualifying();
    else finishMeetRace();
  }

  // All eligible pets have qualified — show their times and let the player pick
  // up to MAX_ENTRIES to enter the races (best two pre-selected as a default).
  function finishQualifying() {
    state.qualified = true;
    const ranked = eligiblePets()
      .slice()
      .sort((a, b) => (a.bestLap == null ? Infinity : a.bestLap) - (b.bestLap == null ? Infinity : b.bestLap));
    state.entries = ranked.slice(0, MAX_ENTRIES).map((p) => state.pets.indexOf(p));
    renderMeetStandings(ranked, "Qualifying times — pick up to " + MAX_ENTRIES + " to enter", false);
    renderPets();
    renderBreedPen();
    updateRaceBtn();
    updatePenBreedability();
    draw();
  }

  function finishMeetRace() {
    const ranked = rankField();
    const field = state.racers.length;
    const racedDay = state.day;

    // Award points for this race's finishing order.
    ranked.forEach((r, i) => { r.meetPoints = (r.meetPoints || 0) + (POINTS[i] || 0); });

    // Every entered pet that raced gains experience and records its result.
    state.racers.filter((r) => state.pets.indexOf(r) >= 0).forEach((pet) => {
      const before = {};
      STAT_DEFS.forEach((d) => (before[d.key] = pet.stats[d.key]));
      raceXp(pet, racedDay);
      pet.lastGain = {};
      STAT_DEFS.forEach((d) => (pet.lastGain[d.key] = pet.stats[d.key] - before[d.key]));
      const pos = ranked.indexOf(pet) + 1;
      if (!pet.races) pet.races = [];
      pet.races.unshift({ pos, field, day: racedDay });
      if (pet.races.length > 5) pet.races.length = 5;
    });

    state.day++;
    updateDay();
    agePets();                          // Old 25% loss / death at the new day

    if (state.meetRace < MEET_RACES) {
      // Meet continues — no reward yet, just standings + points so far.
      nextMeetRace();
      renderMeetStandings(ranked, `Race ${state.meetRace - 1} of ${MEET_RACES} — points so far`, false);
      renderPets();
      renderBreedPen();
      updateRaceBtn();
      updatePenBreedability();
      return;
    }

    // Meet complete — final placing is by TOTAL points across the meet.
    state.finished = true;
    const finalRank = state.racers.slice().sort((a, b) => (b.meetPoints || 0) - (a.meetPoints || 0));
    state.winner = finalRank[0];
    renderMeetStandings(finalRank, `Meet final (Day ${racedDay})`, true);

    // Win / place / show by points: claim a racer that finished outside the top 3.
    const podium = finalRank.slice(0, 3);
    const playerPodiumed = podium.some((r) => state.pets.indexOf(r) >= 0);
    const claimable = finalRank.slice(3).filter((r) => state.pets.indexOf(r) < 0);
    state.reward = playerPodiumed && claimable.length ? { claimable } : null;
    renderReward();

    renderPets();
    renderBreedPen();
    renderOpponents();
    updateRaceBtn();
    updatePenBreedability();
  }

  /* ---------- UI: pets, opponents, standings ---------- */
  const STAT_KEYS = STAT_DEFS;

  function ovrClass(o) {
    return o >= 80 ? "ovr-elite" : o >= 60 ? "ovr-high" : o >= 40 ? "ovr-mid" : "ovr-low";
  }
  function sexTag(sex) {
    const cls = sex === "Boi" ? "sx-boi" : sex === "Gurl" ? "sx-gurl" : "sx-glompo";
    return `<span class="sex ${cls}">${sex}</span>`;
  }
  function statBar(label, val, gain) {
    const v = Math.round(val);
    const g = gain || 0;
    const gw = Math.max(0, Math.min(v, g));   // gained slice (clamped into the bar)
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

  function ageBadge(r) {
    const age = petAge(r, state.day);
    const stage = ageStage(age);
    const qual = r.bestLap != null && r.bestLap !== Infinity ? ` · ⏱ ${r.bestLap.toFixed(2)}s` : "";
    return (
      `<div class="age-line">` +
      `<span class="age-badge ag-${stage.toLowerCase()}">${stage}</span>` +
      `<span class="age-meta">OVR <b>${r.ovr}</b> · pot ${potentialOvr(r)} · ${age}d${qual}</span>` +
      `</div>`
    );
  }
  function formChips(r) {
    if (!r.races || !r.races.length) return '<span class="form-none">no races</span>';
    return r.races
      .map((x) => `<span class="form-chip p${Math.min(x.pos, 4)}" title="Day ${x.day}: P${x.pos}/${x.field}">${x.pos}</span>`)
      .join("");
  }

  function renderPets() {
    let html = "";
    for (let i = 0; i < PET_CAPACITY; i++) {
      const r = state.pets[i];
      if (!r) {
        html += `<div class="pet-spot empty">Empty stall</div>`;
        continue;
      }
      const slot = state.entries.indexOf(i);
      const sel = slot >= 0 ? " selected" : "";
      const tag = slot >= 0 ? `<span class="entered">Entered</span>` : "";
      const bars = STAT_KEYS.map((d) => statBar(d.label, r.stats[d.key], r.lastGain ? r.lastGain[d.key] : 0)).join("");
      html +=
        `<div class="pet-spot${sel}" data-i="${i}">` +
        tag +
        `<div class="card-head"><span class="ovr ${ovrClass(r.ovr)}">${r.ovr}</span>` +
        `<span class="r-emoji">${r.emoji}</span>` +
        `<span class="r-name"><b>${r.given}</b> <span class="lineage">${r.sire} · ${r.dam}</span></span>` +
        sexTag(r.sex) + `</div>` +
        ageBadge(r) +
        `<div class="form-row"><span class="form-label">Last 5</span><span class="form-chips">${formChips(r)}</span></div>` +
        bars +
        `<button class="putdown" data-pd="${i}" title="Remove this pet">Put down</button>` +
        `</div>`;
    }
    petsEl.innerHTML = html;
  }

  function putDownPet(i) {
    if (meetLocked()) return;       // can't put down mid-meet
    const pet = state.pets[i];
    if (!pet) return;
    if (!window.confirm(`Put down ${pet.given}? This cannot be undone.`)) return;
    state.pets[i] = undefined;
    const at = state.entries.indexOf(i);
    if (at >= 0) state.entries.splice(at, 1);
    // Only re-stage the qualifying field before a meet has qualified.
    if (!state.qualified && !state.finished) { setupQualifying(); draw(); }
    renderPets();
    renderOpponents();
    renderReward();   // freeing a stall may re-enable a pending claim
    renderBreedPen();
    updateRaceBtn();
  }

  // After qualifying, click a pet to toggle it into the race (up to MAX_ENTRIES).
  petsEl.addEventListener("click", (e) => {
    const pd = e.target.closest(".putdown[data-pd]");
    if (pd) { putDownPet(parseInt(pd.dataset.pd, 10)); return; }
    if (meetLocked()) return;       // locked while racing
    if (!state.qualified) return;   // entries are picked only after qualifying
    const spot = e.target.closest(".pet-spot[data-i]");
    if (!spot) return;
    const i = parseInt(spot.dataset.i, 10);
    const pet = state.pets[i];
    if (!pet || !canRacePet(pet, state.day)) return;
    const at = state.entries.indexOf(i);
    if (at >= 0) {
      state.entries.splice(at, 1);                 // un-enter
    } else {
      if (state.entries.length >= MAX_ENTRIES) state.entries.shift(); // drop oldest
      state.entries.push(i);
    }
    renderPets();
    updateRaceBtn();
  });

  function renderOpponents() {
    oppEl.innerHTML = usedOpponents()
      .map(
        (r) =>
          `<div class="opp-card"><span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
          `<span class="r-emoji">${r.emoji}</span>` +
          `<span class="opp-name"><b>${r.given}</b></span>${sexTag(r.sex)}</div>`
      )
      .join("");
  }

  function lapFmt(t) {
    return t == null || t === Infinity ? "—" : t.toFixed(2) + "s";
  }

  function renderMeetStandings(list, title, final) {
    if (!list) { standingsEl.innerHTML = ""; return; }
    standingsEl.innerHTML =
      `<div class="standings-head">${title}</div>` +
      list
        .map((r, i) => {
          const mine = state.pets.indexOf(r) >= 0 ? " mine" : "";
          const place = final && i < 3 ? ["🥇", "🥈", "🥉"][i] : `${i + 1}`;
          return (
            `<div class="st-row${mine}"><span class="st-pos">${place}</span>` +
            `<span class="r-emoji">${r.emoji}</span>` +
            `<span class="st-name">${r.given}${mine ? " (you)" : ""}</span>` +
            `<span class="st-lap" title="best lap this meet">${lapFmt(r.bestLap)}</span>` +
            `<span class="st-pts">${r.meetPoints || 0} pts</span>` +
            `<span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span></div>`
          );
        })
        .join("");
  }

  // Turn a claimed opponent into a pet — it joins as an established adult.
  function recruitOpponent(opp) {
    const age = 10 + Math.floor(Math.random() * 15); // 10..24 days (Adult)
    opp.bornDay = state.day - age;
    opp.stage = ageStage(age);
    if (!opp.races) opp.races = [];
    return opp;
  }

  function genomeHtml(r) {
    const genes = GENE_PAIRS.map((p) => {
      const lo = Math.round(r.genes[p.min].min);
      const hi = Math.round(r.genes[p.max].max);
      return (
        `<div class="gene"><span class="g-cell"><i>${SHORT[p.min]}</i>` +
        `<span class="g-tag lo">min</span><b>${lo}</b></span><span class="g-x">×</span>` +
        `<span class="g-cell"><i>${SHORT[p.max]}</i><span class="g-tag hi">max</span><b>${hi}</b></span></div>`
      );
    }).join("");
    return `<details class="genome"><summary>Genome</summary><div class="genes">${genes}</div></details>`;
  }

  function renderReward() {
    if (!state.reward || !state.reward.claimable.length) { rewardEl.innerHTML = ""; return; }
    const full = emptyStallIndex() < 0;
    rewardEl.innerHTML =
      `<div class="reward-head">🏆 Podium reward — take a racer that didn't place</div>` +
      (full ? `<div class="reward-msg">Stable full — put down a pet to claim.</div>` : "") +
      `<div class="reward-list">` +
      state.reward.claimable
        .map(
          (r, idx) =>
            `<div class="reward-card">` +
            `<div class="rc-head"><span class="ovr sm ${ovrClass(r.ovr)}">${r.ovr}</span>` +
            `<span class="r-emoji">${r.emoji}</span>` +
            `<span class="rc-name">${r.given}</span>${sexTag(r.sex)}</div>` +
            genomeHtml(r) +
            `<button class="rc-take" data-claim="${idx}"${full ? " disabled" : ""}>Take</button>` +
            `</div>`
        )
        .join("") +
      `</div>`;
  }

  rewardEl.addEventListener("click", (e) => {
    const btn = e.target.closest("button.rc-take");
    if (!btn || btn.disabled || !state.reward) return;
    const opp = state.reward.claimable[parseInt(btn.dataset.claim, 10)];
    const stall = emptyStallIndex();
    if (stall < 0 || !opp) return;
    recruitOpponent(opp);
    state.pets[stall] = opp;
    state.reward = null;
    renderReward();
    renderPets();
    renderBreedPen();
    draw();
    updateRaceBtn();
  });

  function updateDay() { if (dayNumEl) dayNumEl.textContent = state.day; }

  function updateRaceBtn() {
    if (state.running) {
      raceBtn.disabled = true;
      raceBtn.textContent = state.meetRace === 0 ? "Qualifying…" : "Racing…";
    } else if (state.meetRace >= 1 && !state.finished) {
      raceBtn.disabled = false;
      raceBtn.textContent = `Race ${state.meetRace} of ${MEET_RACES}`;
    } else if (state.finished) {
      const ok = eligiblePets().length > 0;
      raceBtn.disabled = !ok;
      raceBtn.textContent = ok ? `Start next meet (Day ${state.day})` : "No pets to race";
    } else if (!state.qualified) {
      const ok = eligiblePets().length > 0;
      raceBtn.disabled = !ok;
      raceBtn.textContent = ok ? "Start qualifying" : "No pets to qualify";
    } else {
      // Pick phase — choose entries from the qualified field.
      const ok = racingPets().length > 0;
      raceBtn.disabled = !ok;
      raceBtn.textContent = ok ? `Start Race 1 of ${MEET_RACES}` : `Pick 1–${MAX_ENTRIES} pets to enter`;
    }
    const t = state.track;
    if (t) {
      const phase = state.meetRace === 0
        ? (state.qualified ? "Pick entries" : "Qualifying")
        : `Race ${state.meetRace}/${MEET_RACES}`;
      readout.innerHTML =
        `<span>Class: <b>${currentClass().label}</b></span>` +
        `<span>Phase: <b>${phase}</b></span>` +
        `<span>Track: <b>${t.numTurns} turns</b></span>` +
        `<span>Laps: <b>${state.laps}</b></span>` +
        `<span>Field: <b>${FIELD_SIZE}</b></span>`;
    }
  }

  /* ---------- breeding pen ---------- */
  function emptyStallIndex() {
    for (let i = 0; i < PET_CAPACITY; i++) if (!state.pets[i]) return i;
    return -1;
  }

  function fillPenSelect(sel, selIdx) {
    sel.innerHTML = state.pets
      .map((r, i) => (r
        ? `<option value="${i}"${i === selIdx ? " selected" : ""}>${r.emoji} ${r.given} · ${r.sex}</option>`
        : ""))
      .join("");
  }

  function renderBreedPen() {
    const filled = state.pets.map((r, i) => (r ? i : -1)).filter((i) => i >= 0);
    let aIdx = parseInt(penA.value, 10);
    if (!filled.includes(aIdx)) aIdx = filled[0];
    let bIdx = parseInt(penB.value, 10);
    if (!filled.includes(bIdx) || bIdx === aIdx) {
      const a = state.pets[aIdx];
      bIdx = filled.find((i) => i !== aIdx && a && state.pets[i].sex !== a.sex);
      if (bIdx === undefined) bIdx = filled.find((i) => i !== aIdx);
      if (bIdx === undefined) bIdx = aIdx;
    }
    fillPenSelect(penA, aIdx);
    fillPenSelect(penB, bIdx);
    updatePenBreedability();
  }

  function updatePenBreedability() {
    const a = state.pets[parseInt(penA.value, 10)];
    const b = state.pets[parseInt(penB.value, 10)];
    let msg = "", disabled = false;
    if (state.running) { disabled = true; msg = "Finish the race first."; }
    else if (!a || !b || a === b) { disabled = true; msg = "Pick two different pets."; }
    else if (a.sex === b.sex) {
      disabled = true;
      msg = a.sex === "Glompo" ? "Glompos can't breed with Glompos." : `Two ${a.sex}s can't breed.`;
    } else if (emptyStallIndex() < 0) { disabled = true; msg = "Stable full — no empty stall."; }
    penBreed.disabled = disabled;
    penMsg.textContent = msg;
  }

  function doBreedPen() {
    if (state.running) return;
    const a = state.pets[parseInt(penA.value, 10)];
    const b = state.pets[parseInt(penB.value, 10)];
    if (!canBreed(a, b)) return;
    const idx = emptyStallIndex();
    if (idx < 0) { penMsg.textContent = "Stable full — no empty stall."; return; }
    const child = breed(a, b);
    state.pets[idx] = child;
    let note = `Foal born: ${child.given}!`;
    // Before a meet qualifies, the foal joins the qualifying field.
    if (!state.qualified && !state.finished && !meetLocked()) {
      setupQualifying();
      draw();
      note += " It'll qualify this meet.";
    }
    renderPets();
    renderOpponents();
    renderBreedPen();
    updateRaceBtn();
    penMsg.textContent = note;
  }

  penA.addEventListener("change", renderBreedPen);
  penB.addEventListener("change", updatePenBreedability);
  penBreed.addEventListener("click", doBreedPen);

  document.getElementById("classBtns").addEventListener("click", (e) => {
    const btn = e.target.closest(".class-btn");
    if (btn) setClass(btn.dataset.class);
  });

  raceBtn.addEventListener("click", startRace);
  document.getElementById("reset").addEventListener("click", () => {
    if (state.running) return;
    startNewMeet();   // abandon and re-roll the current meet
  });

  /* ---------- init ---------- */
  setupCanvas();
  for (let i = 0; i < 3; i++) {
    const p = createRandomRacer(i);
    // Starting stable start near baby-class level, a touch below the NPCs
    // (OVR ~10-15) so they regularly finish around 3rd-4th.
    const target = 10 + Math.random() * 5;
    const frac = Math.max(0.03, Math.min(0.95, target / Math.max(1, potentialOvr(p))));
    birthPet(p, state.day, frac);
    state.pets.push(p);
  }
  updateDay();
  startNewMeet();           // sets up the first meet (qualifying) — entries picked after
  renderPets();
  renderBreedPen();
  state.lastT = performance.now();
  requestAnimationFrame(tick);
})();
