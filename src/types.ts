// Shared types for the whole game.

export type StatKey =
  | "speed"
  | "vision"
  | "acceleration"
  | "turning"
  | "jostling"
  | "stamina"
  | "recovery";

export type Stats = Record<StatKey, number>;

export interface Gene {
  min: number;
  max: number;
}
export type Genes = Record<StatKey, Gene>;

export interface Params {
  maxSpeed: number;
  accel: number;
  brake: number;
  latGrip: number;
  visionFrac: number;
  visionMult: number;
  boostBonus: number;
  boostTime: number;
  drain: number;
  regen: number;
}

export interface Pt {
  x: number;
  y: number;
}
export interface Tangent {
  x: number;
  y: number;
  angle: number;
}

export interface Track {
  numTurns: number;
  seed: number;
  points: Pt[];
  normals: Pt[];
  trackWidth: number;
  length: number;
}

export interface Line {
  points: Pt[];
  tangents: Tangent[];
  kappa: number[];
  cum: number[];
  length: number;
  offset: number[];
  halfUsable: number;
}

export interface Pose {
  x: number;
  y: number;
  angle: number;
  kappa: number;
  index: number;
}

export type Sex = "Boi" | "Gurl" | "Glompo";
export type Stage = "Baby" | "Adult" | "Old" | "Ancient" | "Dead";

export interface RaceRec {
  pos: number;
  field: number;
  day: number;
}

export interface Racer {
  id: number;
  sireId: number; // 0 = unknown/founder
  damId: number;
  stableId: number; // 0 = the player's stable, 1..5 = NPC stables
  stats: Stats;
  ovr: number;
  genes: Genes;
  params: Params;
  given: string;
  sire: string;
  dam: string;
  name: string;
  sex: Sex;
  color: string;
  emojiIndex: number;
  emoji: string;
  races: RaceRec[];
  parents?: [string, string];

  // race sim state
  line: Line | null;
  s: number;
  speed: number;
  lap: number;
  stamina: number;
  boosting: boolean;
  finished: boolean;
  lat: number;
  targetLat: number;
  passDir: number;
  passTimer: number;
  x: number;
  y: number;
  heading: number;
  steer: number; // visual yaw from lateral velocity (cars angle into lane changes)
  spin: number;
  spinAngle: number;
  spinDir: number;
  cooldown: number;
  done: boolean;

  // lap timing (per meet/race)
  bestLap: number;
  lapStart: number;
  prevLap: number;
  meetPoints: number;

  // pet lifecycle
  bornDay: number;
  stage: Stage;
  oldUntil: number | null; // day it dies once Old (set when it turns Old)
  lastGain: Partial<Record<StatKey, number>> | null;
  tired: number; // races still to rest before it can race again
  bredToday: boolean;
  racedToday: boolean; // already ran a race in today's meet
  gradeOffset: number; // 0..2, obscures where the true potential grade sits in its range
  odds: number; // odds-against from qualifying (set per race)

  // career
  wins: number;
  podiums: number;
  careerRaces: number;
  earnings: number;
  peakOvr: number;
}

export interface NewsItem {
  day: number;
  week: number;
  text: string;
  kind: "race" | "stable" | "you" | "ambient";
}

export interface StableStanding {
  id: number;
  wins: number;
  podiums: number;
  races: number;
  earnings: number;
  titles: number; // championships
}

export interface LineageNode {
  id: number;
  given: string;
  emoji: string;
  sex: Sex;
  sireId: number;
  damId: number;
}

export interface HofEntry {
  given: string;
  sire: string;
  dam: string;
  emoji: string;
  color: string;
  sex: Sex;
  peakOvr: number;
  wins: number;
  podiums: number;
  races: number;
  earnings: number;
  bornDay: number;
  diedDay: number;
  id: number;
}

export interface JostleResult {
  winner: Racer;
  loser: Racer;
  wRoll: number;
  lRoll: number;
  rear: "winner" | "loser" | null;
}

// ---- economy / stable ----

export interface Egg {
  pet: Racer; // the racer that will hatch (genetics rolled; born at hatch)
  hatchDay: number;
  startFrac: number; // birth fraction applied when it hatches
  legacy?: Partial<Stats>; // inherited head-start from the parents' current stats
}

// What gene each pair contributed, for the breeding reveal animation.
export interface BreedGene {
  minKey: StatKey;
  maxKey: StatKey;
  source: "A" | "B";
  min: number;
  max: number;
}
export interface BreedReveal {
  childGiven: string;
  childEmoji: string;
  childColor: string;
  parentA: { given: string; emoji: string; color: string };
  parentB: { given: string; emoji: string; color: string };
  recipe: BreedGene[];
  legacy: number; // total legacy stat points granted
  hatchDay: number;
}

export type Stall =
  | null
  | { kind: "pet"; pet: Racer }
  | { kind: "egg"; egg: Egg };

// Shop now sells living racers (not eggs).
export interface ShopItem {
  pet: Racer;
  price: number;
  potential: number;
}

export interface RaceOption {
  key: string;
  classKey: string;
  label: string;
  fee: number;
  purseBase: number;
  mandatory: boolean;
}

// One scheduled race on a calendar day.
export interface RaceDef {
  classKey: string;
  fee: number;
  purseBase: number;
  licensing: boolean;
  fieldAvg: number; // average opponent OVR (shown as a difficulty preview)
  done?: boolean; // already entered/watched today
}
// A day's meet: zero races (rest day), one race, or several.
export interface DayMeet {
  races: RaceDef[];
}
