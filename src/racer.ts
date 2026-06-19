import type { Stats, StatKey, Genes, Params, Racer, Sex, Stage } from "./types";
import {
  STAT_DEFS,
  STAT_KEYS,
  SEXES,
  WORDS,
  EMOJIS,
  FOUNDER_OVR_CAP,
  BABY_RACES,
  ADULT_RACES,
  OLD_DAYS,
  BABY_DAYS,
  ADULT_DAYS,
} from "./constants";
import { randomColor } from "./color";

export function clampStat(v: number): number {
  v = Math.round(v);
  return v < 1 ? 1 : v > 100 ? 100 : v;
}

export function defaultStats(): Stats {
  return { speed: 50, vision: 50, acceleration: 50, turning: 50, jostling: 50, stamina: 50, recovery: 50 };
}

export function statsOvr(stats: Stats): number {
  let sum = 0;
  for (const k of STAT_KEYS) sum += stats[k];
  return sum / STAT_KEYS.length;
}

export function potentialOvr(pet: Racer): number {
  let sum = 0;
  for (const k of STAT_KEYS) sum += pet.genes[k].max;
  return Math.round(sum / STAT_KEYS.length);
}

export function randomWord(): string {
  return WORDS[Math.floor(Math.random() * WORDS.length)];
}
export function randomSex(): Sex {
  return SEXES[Math.floor(Math.random() * SEXES.length)];
}
export function canBreed(a: Racer | undefined, b: Racer | undefined): boolean {
  return !!a && !!b && a !== b && a.sex !== b.sex;
}

export function rollGenes(stats: Stats): Genes {
  const g = {} as Genes;
  for (const k of STAT_KEYS) {
    g[k] = { min: clampStat(stats[k] - Math.random() * 15), max: clampStat(stats[k] + Math.random() * 15) };
  }
  return g;
}

export function deriveParams(stats: Stats): Params {
  const accel = 60 + stats.acceleration * 3.4;
  return {
    maxSpeed: 120 + stats.speed * 3.0,
    accel,
    brake: accel * 1.7,
    latGrip: 300 + stats.turning * 12,
    visionFrac: stats.vision / 100,
    visionMult: 0.65 + (stats.vision / 100) * 0.6,
    boostBonus: 70,
    boostTime: 2 + stats.stamina * 0.1,
    drain: 100 / (2 + stats.stamina * 0.1),
    regen: 3 + stats.recovery * 0.15,
  };
}

// Random founder stats whose OVR is < FOUNDER_OVR_CAP.
export function generateFounderStats(rng: () => number = Math.random): Stats {
  const stats = {} as Stats;
  for (const k of STAT_KEYS) stats[k] = 1 + Math.floor(rng() * 100);
  let ovr = statsOvr(stats);
  if (ovr >= FOUNDER_OVR_CAP) {
    const target = 16 + rng() * 16;
    const f = target / ovr;
    for (const k of STAT_KEYS) stats[k] = clampStat(stats[k] * f);
    while (statsOvr(stats) >= FOUNDER_OVR_CAP) {
      for (const k of STAT_KEYS) stats[k] = clampStat(stats[k] * 0.92);
    }
  }
  return stats;
}

export interface RacerOpts {
  given?: string;
  sire?: string;
  dam?: string;
  sex?: Sex;
  color?: string;
  emojiIndex?: number;
}

let nextId = 1;
export function peekNextId(): number {
  return nextId;
}
export function setNextId(n: number): void {
  nextId = n;
}

export function createRacer(stats?: Partial<Stats>, opts: RacerOpts = {}): Racer {
  const s: Stats = Object.assign(defaultStats(), stats || {});
  const given = opts.given || randomWord();
  const sire = opts.sire || randomWord();
  const dam = opts.dam || randomWord();
  const emojiIndex = opts.emojiIndex != null ? opts.emojiIndex : 0;
  const ovr = Math.round(statsOvr(s));
  return {
    id: nextId++,
    sireId: 0,
    damId: 0,
    stableId: 0,
    stats: s,
    ovr,
    genes: rollGenes(s),
    params: deriveParams(s),
    given,
    sire,
    dam,
    name: `${given} ${sire} ${dam}`,
    sex: opts.sex || randomSex(),
    color: opts.color || "#888888",
    emojiIndex,
    emoji: EMOJIS[emojiIndex] || "🐾",
    races: [],
    line: null,
    s: 0,
    speed: 0,
    lap: 0,
    stamina: 100,
    boosting: false,
    finished: false,
    lat: 0,
    targetLat: 0,
    passDir: 0,
    passTimer: 0,
    x: 0,
    y: 0,
    heading: 0,
    steer: 0,
    spin: 0,
    spinAngle: 0,
    spinDir: 1,
    cooldown: 0,
    done: false,
    bestLap: Infinity,
    lapStart: 0,
    prevLap: 0,
    meetPoints: 0,
    bornDay: 0,
    stage: "Baby",
    oldUntil: null,
    lastGain: null,
    tired: 0,
    bredToday: false,
    racedToday: false,
    gradeOffset: Math.floor(Math.random() * 3),
    odds: 0,
    wins: 0,
    podiums: 0,
    careerRaces: 0,
    earnings: 0,
    peakOvr: ovr,
  };
}

// Potential is shown to the player only as an obscured letter grade RANGE.
// Scale (low to high): F D C B A S X O.
export const GRADES = ["F", "D", "C", "B", "A", "S", "X", "O"];

function gradeIndex(ovr: number): number {
  return Math.max(0, Math.min(GRADES.length - 1, Math.floor(ovr / 13)));
}

// A single obscured letter grade (F..O) for any 0-100 value — used to fuzz the
// genome display so exact allele numbers stay hidden.
export function gradeLetter(value: number): string {
  return GRADES[gradeIndex(value)];
}

// A width-2 grade window that contains the true grade, positioned by the
// racer's fixed offset so the exact grade stays hidden (e.g. "B–S").
export function potentialGrade(pet: Racer): string {
  const g = gradeIndex(potentialOvr(pet));
  const off = Math.max(0, Math.min(2, pet.gradeOffset || 0));
  let high = Math.min(GRADES.length - 1, g - off + 2);
  let low = Math.max(0, high - 2);
  high = Math.min(GRADES.length - 1, low + 2);
  return `${GRADES[low]}–${GRADES[high]}`;
}

// Races a racer must rest after racing: low stamina -> 3, high stamina -> 1.
export function restRaces(stamina: number): number {
  const r = Math.round(3 - (stamina / 100) * 2);
  return Math.max(1, Math.min(3, r));
}

// A founder with random stats; the genetic MAX allele is its potential ceiling.
export function createRandomRacer(rng: () => number = Math.random): Racer {
  const potential = generateFounderStats(rng);
  const racer = createRacer(potential, {
    color: randomColor(),
    emojiIndex: Math.floor(rng() * EMOJIS.length),
  });
  for (const k of STAT_KEYS) {
    const mx = potential[k];
    racer.genes[k] = { min: clampStat(mx - rng() * 15), max: mx };
  }
  racer.ovr = Math.round(statsOvr(racer.stats));
  return racer;
}

// An NPC built around a target OVR (race classes). Doesn't age or gain XP.
export function createOpponent(targetOvr: number): Racer {
  const stats = {} as Stats;
  for (const k of STAT_KEYS) stats[k] = clampStat(targetOvr + (Math.random() * 24 - 12));
  const racer = createRacer(stats, { color: randomColor(), emojiIndex: Math.floor(Math.random() * EMOJIS.length) });
  racer.ovr = Math.round(statsOvr(stats));
  return racer;
}

// ---------- age & experience ----------

// Lifecycle is driven mostly by RACES run, with day backstops so a benched pet
// still ages. Career ≈ 2 Baby races, 4 Adult races, then an Old window of a few
// days before death.
export function ageStage(pet: Racer, currentDay: number): Stage {
  const days = currentDay - (pet.bornDay || 0);
  const races = pet.careerRaces || 0;
  if (pet.oldUntil != null && currentDay > pet.oldUntil) return "Dead";
  if (races >= BABY_RACES + ADULT_RACES || days >= ADULT_DAYS) return "Old";
  if (races >= BABY_RACES || days >= BABY_DAYS) return "Adult";
  return "Baby";
}

export function petAge(pet: Racer, currentDay: number): number {
  return currentDay - (pet.bornDay || 0);
}

export function canRacePet(pet: Racer, currentDay: number): boolean {
  const st = ageStage(pet, currentDay);
  return st === "Baby" || st === "Adult" || st === "Old";
}

export function refreshDerived(pet: Racer): void {
  pet.params = deriveParams(pet.stats);
  pet.ovr = Math.round(statsOvr(pet.stats));
}

// Born as a baby at a fraction of genetic potential (default 25%). A bred foal
// also carries a `legacy` head-start (half its parents' current stats) — it
// starts at the higher of its birth fraction and that legacy, capped by its genes.
export function birthPet(pet: Racer, day: number, startFrac = 0.25, legacy?: Partial<Stats>): void {
  pet.bornDay = day;
  pet.stage = "Baby";
  pet.careerRaces = 0;
  pet.oldUntil = null;
  for (const k of STAT_KEYS) {
    const base = pet.genes[k].max * startFrac;
    const leg = legacy?.[k] ?? 0;
    pet.stats[k] = Math.max(1, Math.min(pet.genes[k].max, Math.max(base, leg)));
  }
  refreshDerived(pet);
}

// Experience from a race — grows even on a loss, and FAST: each race closes a
// big share of the gap to genetic potential, so a racer nears its ceiling over
// its short ~6-race career. Babies gain more the WORSE they place (catch-up);
// Adults more the BETTER they place (prime form); Old barely grows.
export function raceXp(pet: Racer, currentDay: number, perf: number, growthMult = 1): void {
  const stage = ageStage(pet, currentDay);
  let frac = 0;
  if (stage === "Baby") frac = 0.33 * (0.6 + 0.8 * (1 - perf)); // ~0.20..0.46 of the gap
  else if (stage === "Adult") frac = 0.27 * (0.6 + 0.8 * perf); // ~0.16..0.38 of the gap
  else if (stage === "Old") frac = 0.04 * (0.6 + 0.8 * (1 - perf)); // a sliver
  else return; // Dead: no growth
  frac = Math.min(0.9, frac * growthMult);
  for (const k of STAT_KEYS) {
    const g = pet.genes[k];
    let cur = pet.stats[k];
    if (cur < g.max) {
      cur = cur + frac * (g.max - cur); // close the gap toward potential
    } else {
      const inc = 0.01 * g.max;
      g.max = Math.min(100, g.max + inc);
      cur = Math.min(100, cur + inc);
    }
    pet.stats[k] = cur;
  }
  refreshDerived(pet);
}

// Day-change age effects: stamp the death day on turning Old, and take a
// veteran's decline (−20% stats) the first time it crosses into Old.
export function ageTick(pet: Racer, currentDay: number): Stage {
  const stage = ageStage(pet, currentDay);
  if (stage === "Old" && pet.oldUntil == null) pet.oldUntil = currentDay + OLD_DAYS;
  if (stage !== pet.stage) {
    const prev = pet.stage;
    pet.stage = stage;
    if (stage === "Old" && prev !== "Old" && prev !== "Dead") {
      for (const k of STAT_KEYS) pet.stats[k] = Math.max(1, pet.stats[k] * 0.8);
      refreshDerived(pet);
    }
  }
  return stage;
}
