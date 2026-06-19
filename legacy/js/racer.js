/* racer.js — racer stats, stat->physics mapping, racing line, and AI driving.
 * Version 0.1
 *
 * Stats are 1..100. Mapping to physics lives in deriveParams(); tweak freely.
 * Implemented now: Speed, Acceleration, Turning, Vision.
 * Stored but TBD (no effect yet): Jostling, Stamina, Recovery.
 */

const STAT_DEFS = [
  { key: "speed",        label: "Speed",        short: "SPD", desc: "Max speed" },
  { key: "vision",       label: "Vision",       short: "VIS", desc: "Quality of the racing line" },
  { key: "acceleration", label: "Acceleration", short: "ACC", desc: "How fast it reaches max speed" },
  { key: "turning",      label: "Turning",      short: "TRN", desc: "How little it slows to corner" },
  { key: "jostling",     label: "Jostling",     short: "JST", desc: "Contact / shoving power" },
  { key: "stamina",      label: "Stamina",      short: "STA", desc: "Max boost time" },
  { key: "recovery",     label: "Recovery",     short: "REC", desc: "Boost refill & spin recovery" },
];

const SHORT = {};
STAT_DEFS.forEach((d) => (SHORT[d.key] = d.short));

/* Genetic profile: each gene couples one stat's MIN allele with another stat's
 * MAX allele. (Vis = Vision, Acc = Acceleration, Recoup/Recouperation = Recovery.) */
const GENE_PAIRS = [
  { min: "speed",        max: "stamina" },
  { min: "stamina",      max: "acceleration" },
  { min: "turning",      max: "recovery" },     // Recoup Max
  { min: "recovery",     max: "jostling" },
  { min: "vision",       max: "turning" },
  { min: "recovery",     max: "vision" },        // Recouperation Min
  { min: "acceleration", max: "recovery" },
  { min: "jostling",     max: "recovery" },      // Recoup Max
];

/* For each stat, roll a min allele in [v-15, v] and a max allele in [v, v+15],
 * clamped to 1..100. Rolled once when the racer is created. */
function rollGenes(stats) {
  const g = {};
  STAT_DEFS.forEach((d) => {
    const v = stats[d.key];
    g[d.key] = {
      min: clampStat(v - Math.random() * 15),
      max: clampStat(v + Math.random() * 15),
    };
  });
  return g;
}

function defaultStats() {
  return {
    speed: 50, vision: 50, acceleration: 50, turning: 50,
    jostling: 50, stamina: 50, recovery: 50,
  };
}

function clampStat(v) {
  v = Math.round(v);
  return v < 1 ? 1 : v > 100 ? 100 : v;
}

/* OVR: average of all stats, 0-100. */
function statsOvr(stats) {
  let sum = 0;
  STAT_DEFS.forEach((d) => (sum += stats[d.key]));
  return sum / STAT_DEFS.length;
}

const FOUNDER_OVR_CAP = 35; // generated (non-bred) creatures must be below this

/* Random founder stats whose OVR is < FOUNDER_OVR_CAP. Roll freely, then if the
 * average is too high, scale every stat down toward a low target. */
function generateFounderStats(rng) {
  const r = rng || Math.random;
  const stats = {};
  STAT_DEFS.forEach((d) => (stats[d.key] = 1 + Math.floor(r() * 100)));
  let ovr = statsOvr(stats);
  if (ovr >= FOUNDER_OVR_CAP) {
    const target = 16 + r() * 16; // aim for 16..32
    const f = target / ovr;
    STAT_DEFS.forEach((d) => (stats[d.key] = clampStat(stats[d.key] * f)));
    // Clamping to a min of 1 can nudge the average up; scale again if needed.
    while (statsOvr(stats) >= FOUNDER_OVR_CAP) {
      STAT_DEFS.forEach((d) => (stats[d.key] = clampStat(stats[d.key] * 0.92)));
    }
  }
  return stats;
}

/* Translate 1..100 stats into the constants the simulation actually uses. */
function deriveParams(stats) {
  return {
    maxSpeed: 120 + stats.speed * 3.0,        // px/s   (1->123, 100->420)
    accel: 60 + stats.acceleration * 3.4,     // px/s^2 (1->63,  100->400)
    brake: (60 + stats.acceleration * 3.4) * 1.7, // braking is stronger than accel
    latGrip: 300 + stats.turning * 12,        // corner speed = sqrt(latGrip / curvature)
    visionFrac: stats.vision / 100,           // 0..1, shapes the racing line
    // Vision also gates how fast a corner can be taken at all: a low-Vision
    // racer can't read the apex and corners conservatively, a high-Vision one
    // commits. 0.65x (Vision 1) -> 1.25x (Vision 100): a big, dramatic spread.
    visionMult: 0.65 + (stats.vision / 100) * 0.6,
    // Boost gives a fixed top-speed bonus for everyone. The meter is a 0-100%
    // pool. Stamina sets how LONG a full meter lasts (boost time), so drain in
    // %/sec = 100 / boostTime: a bigger pool empties more slowly in % terms.
    boostBonus: 70,                          // +px/s top speed while boosting (fixed)
    boostTime: 2 + stats.stamina * 0.1,      // seconds of boost at a full meter
    drain: 100 / (2 + stats.stamina * 0.1),  // %/sec spent while boosting
    // Recovery refills the meter in PERCENT/sec, independent of pool size — so
    // two racers with equal Recovery refill the meter in the same time whatever
    // their boost time. (Recovery also drives spin-out recovery.)
    regen: 3 + stats.recovery * 0.15,        // %/sec refilled when not boosting
  };
}

/* A racer's display name has three parts: its own name, then its sire's and
 * dam's names. Founders get three random words; offspring inherit parts 2 & 3
 * from their parents. All parts are drawn from this single word pool. */
const WORDS = [
  "Swift", "Mighty", "Lucky", "Shadow", "Golden", "Crimson", "Silent", "Wild",
  "Iron", "Lunar", "Solar", "Frost", "Ember", "Rapid", "Brave", "Noble",
  "Feral", "Cosmic", "Turbo", "Vivid", "Royal", "Savage", "Mystic", "Atomic",
  "Electric", "Velvet", "Granite", "Phantom", "Radiant", "Rogue", "Bolt",
  "Comet", "Arrow", "Blaze", "Thunder", "Storm", "Fang", "Talon", "Dash",
  "Vortex", "Mirage", "Rocket", "Tide", "Quake", "Falcon", "Viper", "Drift",
  "Nova", "Specter", "Jet", "Maple", "Cinder", "Gale", "Onyx", "Reef", "Pulse",
  "Tempo", "Ridge", "Echo", "Zephyr", "Ash", "Flint", "Hawk", "Wolf", "Raven",
  "Lynx", "Cobra", "Jaguar", "Puma", "Bison", "Titan", "Apollo", "Hyper",
  "Neon", "Pixel", "Quartz", "Amber", "Jade", "Coral", "Slate", "Dusk", "Dawn",
  "Nimbus", "Cyclone", "Meteor", "Glacier", "Magma", "Inferno", "Riptide",
  "Boulder", "Canyon", "Mesa", "Sable", "Ivory", "Scarlet", "Indigo", "Cobalt",
  "Copper", "Steel", "Diesel", "Nitro", "Spark", "Surge", "Volt", "Rumble",
  "Havoc", "Fury", "Chaos", "Omen", "Ghost", "Banshee", "Goblin", "Sprint",
  "Charge", "Vega", "Orion", "Sirius", "Atlas", "Zenith", "Solstice", "Equinox",
  "Maverick", "Renegade", "Outlaw", "Bandit", "Nomad", "Ranger", "Scout",
  "Pioneer", "Aspen", "Willow", "Birch", "Cedar", "Hollow", "Thorn", "Bramble",
];

function randomWord() {
  return WORDS[Math.floor(Math.random() * WORDS.length)];
}

/* Three sexes. Breeding requires two DIFFERENT sexes, which yields exactly the
 * intended rules: Boi+Gurl, Boi+Glompo, Gurl+Glompo all breed; same-sex pairs
 * (incl. Glompo+Glompo) cannot. */
const SEXES = ["Boi", "Gurl", "Glompo"];

function randomSex() {
  return SEXES[Math.floor(Math.random() * SEXES.length)];
}

function canBreed(a, b) {
  return !!a && !!b && a !== b && a.sex !== b.sex;
}

/* 99 animal emojis, numbered 01..99 (index 0 = "01"). The number drives
 * emoji inheritance during breeding (see combineEmoji). */
const EMOJIS = [
  "🐶","🐱","🐭","🐹","🐰","🦊","🐻","🐼","🐨","🐯",
  "🦁","🐮","🐷","🐗","🐵","🐒","🦍","🦧","🐕","🐩",
  "🐺","🦝","🐈","🐅","🐆","🐴","🦄","🐎","🦓","🦌",
  "🦬","🐂","🐃","🐄","🐖","🐏","🐑","🐐","🐪","🐫",
  "🦙","🦒","🐘","🦣","🦏","🦛","🐁","🐀","🐇","🐿",
  "🦫","🦔","🦇","🦥","🦦","🦨","🦘","🦡","🐓","🐔",
  "🐣","🐤","🐥","🐦","🐧","🕊","🦅","🦆","🦢","🦉",
  "🦩","🦚","🦜","🦃","🐸","🐊","🐢","🦎","🐍","🐉",
  "🐲","🐳","🐋","🐬","🦭","🐟","🐠","🐡","🦈","🐙",
  "🐌","🦀","🦞","🦐","🦑","🦋","🐛","🐝","🐞",
];

function createRacer(stats, opts) {
  const o = opts || {};
  const s = Object.assign(defaultStats(), stats || {});
  const given = o.given || randomWord();
  const sire = o.sire || randomWord();   // parent A's name (random for founders)
  const dam = o.dam || randomWord();     // parent B's name
  return {
    stats: s,
    ovr: Math.round(statsOvr(s)),
    genes: rollGenes(s),
    params: deriveParams(s),
    given, sire, dam,
    name: `${given} ${sire} ${dam}`,
    sex: o.sex || randomSex(),
    color: o.color || "#888888",
    emojiIndex: o.emojiIndex != null ? o.emojiIndex : 0,
    emoji: EMOJIS[o.emojiIndex != null ? o.emojiIndex : 0] || "🐾",
    races: [],          // last races (most recent first), capped at 5
    line: null,        // each racer follows its own racing line (Vision differs)
    s: 0,              // arc-length position along its line (px)
    speed: 0,          // current speed (px/s)
    lap: 0,
    stamina: 100,      // boost pool, 0..100
    boosting: false,
    finished: false,
    lat: 0,            // lateral offset from its line (px) for going around
    targetLat: 0,      // where the overtake AI wants the lateral offset to be
    passDir: 0,        // committed dodge side: +1 left, -1 right, 0 none
    passTimer: 0,      // hysteresis: keep the committed side until this expires
    x: 0, y: 0, heading: 0,   // world pose, updated each step (for collisions)
    spin: 0,           // remaining spin-out time (s); >0 means spinning
    spinAngle: 0,      // extra visual rotation while spinning
    spinDir: 1,
    cooldown: 0,       // jostle cooldown so a touch doesn't re-roll every frame
  };
}

/* A racer with random stats, identified by index (color/name). */
function createRandomRacer(index, rng) {
  const r = rng || Math.random;
  const potential = generateFounderStats(r); // genetic ceiling, OVR < 35
  const racer = createRacer(potential, {
    color: randomColor(),
    emojiIndex: Math.floor(r() * EMOJIS.length),
  });
  // The genetic MAX allele IS the potential; min sits below it.
  STAT_DEFS.forEach((d) => {
    const mx = potential[d.key];
    racer.genes[d.key] = { min: clampStat(mx - r() * 15), max: mx };
  });
  racer.ovr = Math.round(statsOvr(racer.stats));
  return racer;
}

/* An opponent built around a target OVR (for race classes). Not a pet — it
 * doesn't age or gain experience; it just races at the given level. */
function createOpponent(targetOvr) {
  const stats = {};
  STAT_DEFS.forEach((d) => (stats[d.key] = clampStat(targetOvr + (Math.random() * 24 - 12))));
  const racer = createRacer(stats, {
    color: randomColor(),
    emojiIndex: Math.floor(Math.random() * EMOJIS.length),
  });
  racer.ovr = Math.round(statsOvr(stats));
  return racer;
}

/* ---------- age & experience ---------- */
const AGE_ADULT = 10;    // Baby:   age < 10
const AGE_OLD = 30;      // Adult:  10..29
const AGE_ANCIENT = 50;  // Old:    30..49
const AGE_DEATH = 60;    // Ancient:50..59,  Dead: >=60

function ageStage(ageDays) {
  if (ageDays >= AGE_DEATH) return "Dead";
  if (ageDays >= AGE_ANCIENT) return "Ancient";
  if (ageDays >= AGE_OLD) return "Old";
  if (ageDays >= AGE_ADULT) return "Adult";
  return "Baby";
}

function petAge(pet, currentDay) {
  return currentDay - (pet.bornDay || 0);
}

function canRacePet(pet, currentDay) {
  const st = ageStage(petAge(pet, currentDay));
  return st === "Baby" || st === "Adult" || st === "Old"; // Ancient/Dead can't race
}

function potentialOvr(pet) {
  let sum = 0;
  STAT_DEFS.forEach((d) => (sum += pet.genes[d.key].max));
  return Math.round(sum / STAT_DEFS.length);
}

function refreshDerived(pet) {
  pet.params = deriveParams(pet.stats);
  pet.ovr = Math.round(statsOvr(pet.stats));
}

/* Born as a baby at a fraction of genetic potential (default 25%). */
function birthPet(pet, day, startFrac) {
  const frac = startFrac == null ? 0.25 : startFrac;
  pet.bornDay = day;
  pet.stage = "Baby";
  STAT_DEFS.forEach((d) => (pet.stats[d.key] = Math.max(1, pet.genes[d.key].max * frac)));
  refreshDerived(pet);
}

/* Experience from finishing a race. Baby grows 10% of potential per race,
 * Adult 5%. At peak (cur >= max) a stat still grows 1% AND raises the genetic
 * max (genetics change). Old/Ancient gain nothing. */
function raceXp(pet, currentDay) {
  const stage = ageStage(petAge(pet, currentDay));
  if (stage !== "Baby" && stage !== "Adult") return;
  const rate = stage === "Baby" ? 0.10 : 0.05;
  STAT_DEFS.forEach((d) => {
    const g = pet.genes[d.key];
    let cur = pet.stats[d.key];
    if (cur < g.max) {
      cur = Math.min(g.max, cur + rate * g.max);
    } else {
      const inc = 0.01 * g.max;          // peak: push the ceiling up
      g.max = Math.min(100, g.max + inc);
      cur = Math.min(100, cur + inc);
    }
    pet.stats[d.key] = cur;
  });
  refreshDerived(pet);
}

/* Apply day-change age effects. On crossing into Old, lose 25% of all current
 * stats once (the genetic max is unchanged). Returns the current stage. */
function ageTick(pet, currentDay) {
  const stage = ageStage(petAge(pet, currentDay));
  if (stage !== pet.stage) {
    const prev = pet.stage;
    pet.stage = stage;
    if (stage === "Old" && prev !== "Old" && prev !== "Ancient" && prev !== "Dead") {
      STAT_DEFS.forEach((d) => (pet.stats[d.key] = Math.max(1, pet.stats[d.key] * 0.75)));
      refreshDerived(pet);
    }
  }
  return stage;
}

/* ---------- breeding ---------- */

const MUT_RATE = 0.18;   // chance an inherited allele mutates
const MUT_AMOUNT = 8;    // max +/- shift on mutation

function mutateAllele(v) {
  if (Math.random() < MUT_RATE) {
    return clampStat(v + Math.round((Math.random() * 2 - 1) * MUT_AMOUNT));
  }
  return v;
}

/* ---- colour helpers ---- */
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToHex(h, s, l) {
  let r, g, b;
  if (s === 0) { r = g = b = l; }
  else {
    const hue2rgb = (p, q, t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x) => Math.round(x * 255).toString(16).padStart(2, "0");
  return "#" + toHex(r) + toHex(g) + toHex(b);
}

function rgbToHex(r, g, b) {
  const h = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b);
}

/* Baby colour: 66% the average of the parents' colours + 33% a random add-in. */
function mixColor(hexA, hexB) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB), rnd = hexToRgb(randomColor());
  const W = 0.66, Wr = 1 - W; // 0.66 parents / 0.34 random
  const par = { r: (a.r + b.r) / 2, g: (a.g + b.g) / 2, b: (a.b + b.b) / 2 };
  return rgbToHex(
    par.r * W + rnd.r * Wr,
    par.g * W + rnd.g * Wr,
    par.b * W + rnd.b * Wr
  );
}

function randomColor() {
  return hslToHex(Math.random(), 0.4 + Math.random() * 0.6, 0.55);
}

/* Child emoji number from two parents' numbers (index+1, two digits).
 * Cross the digits: child tens from either parent's tens, child ones from
 * either parent's ones — excluding both originals. e.g. 01 x 22 -> 02 or 21. */
function combineEmoji(idxA, idxB) {
  const numA = idxA + 1, numB = idxB + 1;
  const tens = [Math.floor(numA / 10), Math.floor(numB / 10)];
  const ones = [numA % 10, numB % 10];
  const cands = new Set();
  tens.forEach((t) =>
    ones.forEach((o) => {
      const num = t * 10 + o;
      if (num >= 1 && num <= EMOJIS.length && num !== numA && num !== numB) cands.add(num);
    })
  );
  let num;
  if (cands.size) {
    const arr = Array.from(cands);
    num = arr[Math.floor(Math.random() * arr.length)];
  } else {
    num = Math.random() < 0.5 ? numA : numB;       // fallback if no fresh combo
  }
  return num - 1;
}

/* Breed two racers into a new one.
 * - Each gene pair is inherited as a LINKED unit from one parent (50/50).
 * - Alleles no pair covers (e.g. Speed max) are inherited directly 50/50.
 * - Every inherited allele can mutate; min/max are kept ordered.
 * - The child's phenotype: each stat is the midpoint of its allele pair. */
function breed(a, b) {
  const genes = {};
  STAT_DEFS.forEach((d) => (genes[d.key] = { min: null, max: null }));

  GENE_PAIRS.forEach((pair) => {
    const src = Math.random() < 0.5 ? a : b;
    if (genes[pair.min].min == null) genes[pair.min].min = src.genes[pair.min].min;
    if (genes[pair.max].max == null) genes[pair.max].max = src.genes[pair.max].max;
  });

  STAT_DEFS.forEach((d) => {
    if (genes[d.key].min == null) genes[d.key].min = (Math.random() < 0.5 ? a : b).genes[d.key].min;
    if (genes[d.key].max == null) genes[d.key].max = (Math.random() < 0.5 ? a : b).genes[d.key].max;
  });

  STAT_DEFS.forEach((d) => {
    let mn = mutateAllele(genes[d.key].min);
    let mx = mutateAllele(genes[d.key].max);
    if (mn > mx) { const t = mn; mn = mx; mx = t; }
    genes[d.key] = { min: mn, max: mx };
  });

  const stats = {};
  STAT_DEFS.forEach((d) => (stats[d.key] = clampStat((genes[d.key].min + genes[d.key].max) / 2)));

  const child = createRacer(stats, {
    given: randomWord(),     // its own new name
    sire: a.given,           // parent A's name
    dam: b.given,            // parent B's name
    color: mixColor(a.color, b.color),
    emojiIndex: combineEmoji(a.emojiIndex, b.emojiIndex),
  });
  child.genes = genes;                 // inherited alleles, not freshly rolled
  child.parents = [a.name, b.name];
  return child;
}

/* Recovery defines spin-out duration: low Recovery = long spin. */
function spinDuration(stats) {
  return 2.2 - (stats.recovery / 100) * 1.3; // 1->2.19s, 100->0.9s
}

function roll1d100() {
  return 1 + Math.floor(Math.random() * 100);
}

const REAR_BONUS = 25;

/* Resolve a jostle between two touching racers.
 * Each rolls 1d100 + Jostling; higher wins, loser spins out.
 * If one racer hit from directly behind, it gets +REAR_BONUS to its roll. */
function resolveJostle(a, b, rearAttacker) {
  let rollA = roll1d100() + a.stats.jostling;
  let rollB = roll1d100() + b.stats.jostling;
  const rear = rearAttacker === a ? a : rearAttacker === b ? b : null;
  if (rear === a) rollA += REAR_BONUS;
  else if (rear === b) rollB += REAR_BONUS;

  let winner, loser, wRoll, lRoll;
  if (rollA >= rollB) { winner = a; loser = b; wRoll = rollA; lRoll = rollB; }
  else { winner = b; loser = a; wRoll = rollB; lRoll = rollA; }

  loser.spin = spinDuration(loser.stats);
  loser.spinDir = roll1d100() > 50 ? 1 : -1;
  loser.speed *= 0.2;
  loser.cooldown = loser.spin + 0.3;
  winner.speed *= 0.9;               // winner checks up a little
  winner.cooldown = 0.5;
  return { winner, loser, wRoll, lRoll, rear: rear === winner ? "winner" : rear === loser ? "loser" : null };
}

/* ---------- geometry helpers ---------- */

function curvatureAt(points, i) {
  const n = points.length;
  const p0 = points[(i - 1 + n) % n];
  const p1 = points[i];
  const p2 = points[(i + 1) % n];
  const v1x = p1.x - p0.x, v1y = p1.y - p0.y;
  const v2x = p2.x - p1.x, v2y = p2.y - p1.y;
  const l1 = Math.hypot(v1x, v1y) || 1e-6;
  const l2 = Math.hypot(v2x, v2y) || 1e-6;
  const cross = v1x * v2y - v1y * v2x;
  const dot = v1x * v2x + v1y * v2y;
  const turn = Math.atan2(cross, dot);     // signed angle change
  return turn / ((l1 + l2) / 2);           // signed curvature (1/px), +ve = left
}

function movingAverageCircular(arr, window) {
  if (window < 1) return arr.slice();
  const n = arr.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -window; k <= window; k++) sum += arr[(i + k + n) % n];
    out[i] = sum / (window * 2 + 1);
  }
  return out;
}

/* Build the racing line: lateral offsets from the centerline shaped by Vision.
 * Higher Vision -> larger apex offset + heavier smoothing -> straighter, faster. */
function buildRacingLine(track, visionFrac) {
  const center = track.points;
  const normals = track.normals;
  const n = center.length;
  const hwUsable = track.trackWidth / 2 - 8; // keep the body off the kerb

  // Raw apex offset: toward the inside of each corner, scaled by curvature.
  const raw = new Array(n);
  for (let i = 0; i < n; i++) {
    const k = curvatureAt(center, i);
    const strength = Math.min(1, Math.abs(k) * 220);
    raw[i] = Math.sign(k) * strength * hwUsable * visionFrac;
  }
  // Smoothing window grows steeply with Vision -> the line straightens through
  // corners (much larger radius). Low Vision stays tight to the apex (slow).
  const window = Math.round(1 + visionFrac * visionFrac * 48);
  const offset = movingAverageCircular(raw, window);

  // Apply offsets to get racing-line points.
  const points = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = Math.max(-hwUsable, Math.min(hwUsable, offset[i]));
    points[i] = {
      x: center[i].x + normals[i].x * o,
      y: center[i].y + normals[i].y * o,
    };
  }

  // Precompute tangents, curvature, and cumulative arc length on the line.
  const tangents = new Array(n);
  const kappa = new Array(n);
  const cum = new Array(n + 1);
  cum[0] = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1e-6;
    tangents[i] = { x: dx / len, y: dy / len, angle: Math.atan2(dy, dx) };
    cum[i + 1] = cum[i] + len;
  }
  for (let i = 0; i < n; i++) kappa[i] = curvatureAt(points, i);

  return { points, tangents, kappa, cum, length: cum[n], offset, halfUsable: hwUsable };
}

/* Pose (position/heading/curvature) at arc-length s along the racing line. */
function poseAt(line, s) {
  const L = line.length;
  s = ((s % L) + L) % L;
  const cum = line.cum;
  // binary search for segment
  let lo = 0, hi = cum.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  const i = lo;
  const segLen = cum[i + 1] - cum[i] || 1e-6;
  const f = (s - cum[i]) / segLen;
  const a = line.points[i];
  const b = line.points[(i + 1) % line.points.length];
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    angle: line.tangents[i].angle,
    kappa: line.kappa[i],
    index: i,
  };
}

/* Max speed a corner of this curvature allows, given lateral grip. */
function cornerSpeed(kappa, params, effMax) {
  const cap = effMax || params.maxSpeed;
  const k = Math.abs(kappa);
  if (k < 1e-5) return cap;
  return Math.min(cap, Math.sqrt(params.latGrip / k) * params.visionMult);
}

/* Target speed: limited by the worst corner reachable within braking distance.
 * effMax is the current speed cap (raised while boosting). */
function targetSpeed(racer, line, fromIndex, effMax) {
  const p = racer.params;
  const cap = effMax || p.maxSpeed;
  const n = line.points.length;
  const brakeDist = (cap * cap) / (2 * p.brake) + 30;

  let limit = cap;
  let d = 0;
  let j = fromIndex;
  for (let step = 0; step < n; step++) {
    const segLen = line.cum[(j % n) + 1] - line.cum[j % n] || 1;
    const vc = cornerSpeed(line.kappa[j % n], p, cap);
    // Speed we may carry now so we can brake down to vc in distance d.
    const allowed = Math.sqrt(vc * vc + 2 * p.brake * d);
    if (allowed < limit) limit = allowed;
    d += segLen;
    if (d > brakeDist) break;
    j++;
  }
  return Math.min(cap, limit);
}

/* Reserve floor: the minimum stamina the racer tries to keep at this point in
 * the race. Low early (spend freely), rising to 50 just before the last lap,
 * then 0 on the last lap (dump everything). */
function staminaFloor(progress, totalLaps) {
  if (totalLaps <= 1) return 0;
  const lastLapStart = (totalLaps - 1) / totalLaps;
  if (progress >= lastLapStart) return 0;
  const t = Math.min(1, progress / lastLapStart);
  return 12 + (50 - 12) * t;
}

/* Decide whether to boost, then drain or regenerate the pool. */
function applyStamina(racer, dt, ctx, index) {
  const line = racer.line;
  const p = racer.params;
  const total = ctx && ctx.totalLaps ? ctx.totalLaps : 1;
  const progress = (racer.lap + racer.s / line.length) / total;
  const floor = staminaFloor(progress, total);

  let boost = false;
  if (racer.stamina > floor + 0.5) {
    // Only worth boosting where top speed is the limiter (i.e. on a straight),
    // not where a corner caps the speed anyway.
    const straightTarget = targetSpeed(racer, line, index, p.maxSpeed);
    boost = straightTarget >= p.maxSpeed * 0.985;
  }
  racer.boosting = boost;
  if (boost) racer.stamina = Math.max(0, racer.stamina - p.drain * dt);
  else racer.stamina = Math.min(100, racer.stamina + p.regen * dt);
}

/* Advance the racer one timestep along its own line. */
function stepRacer(racer, dt, ctx) {
  const line = racer.line;
  const p = racer.params;

  if (racer.cooldown > 0) racer.cooldown -= dt;

  if (racer.spin > 0) {
    // Spinning out: no boost, bleed off speed, rotate, crawl forward.
    racer.boosting = false;
    racer.stamina = Math.min(100, racer.stamina + p.regen * dt);
    racer.spin -= dt;
    racer.speed = Math.max(0, racer.speed - p.brake * 2 * dt);
    racer.spinAngle += racer.spinDir * 11 * dt;
    advance(racer, line, dt);
    if (racer.spin <= 0) { racer.spin = 0; racer.spinAngle = 0; }
    return writePose(racer, line);
  }

  const pose = poseAt(line, racer.s);
  applyStamina(racer, dt, ctx, pose.index);
  const effMax = racer.boosting ? p.maxSpeed + p.boostBonus : p.maxSpeed;
  const accel = racer.boosting ? p.accel * 1.2 : p.accel;

  const target = targetSpeed(racer, line, pose.index, effMax);
  if (racer.speed < target) {
    racer.speed = Math.min(target, racer.speed + accel * dt);
  } else {
    racer.speed = Math.max(target, racer.speed - p.brake * dt);
  }
  advance(racer, line, dt);
  return writePose(racer, line);
}

function advance(racer, line, dt) {
  const prevS = racer.s;
  racer.s += racer.speed * dt;
  if (racer.s >= line.length) { racer.s -= line.length; racer.lap++; }
  else if (racer.s < prevS) { racer.lap++; }
}

/* Clamp a desired lateral offset so the racer body stays on the track. */
function clampLat(line, index, lat) {
  const off = line.offset[index];
  const hi = line.halfUsable - off;
  const lo = -line.halfUsable - off;
  return lat < lo ? lo : lat > hi ? hi : lat;
}

function writePose(racer, line) {
  const pose = poseAt(line, racer.s);
  racer.lat = clampLat(line, pose.index, racer.lat);
  // Offset perpendicular to heading (left normal) by the lateral amount.
  const nx = -Math.sin(pose.angle);
  const ny = Math.cos(pose.angle);
  racer.x = pose.x + nx * racer.lat;
  racer.y = pose.y + ny * racer.lat;
  racer.heading = pose.angle;
  return pose;
}
