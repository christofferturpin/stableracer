import type { StatKey, Sex } from "./types";

export interface StatDef {
  key: StatKey;
  label: string;
  short: string;
  desc: string;
}

export const STAT_DEFS: StatDef[] = [
  { key: "speed", label: "Speed", short: "SPD", desc: "Max speed" },
  { key: "vision", label: "Vision", short: "VIS", desc: "Quality of the racing line" },
  { key: "acceleration", label: "Acceleration", short: "ACC", desc: "How fast it reaches max speed" },
  { key: "turning", label: "Turning", short: "TRN", desc: "How little it slows to corner" },
  { key: "jostling", label: "Jostling", short: "JST", desc: "Contact / shoving power" },
  { key: "stamina", label: "Stamina", short: "STA", desc: "Max boost time" },
  { key: "recovery", label: "Recovery", short: "REC", desc: "Boost refill & spin recovery" },
];

export const STAT_KEYS: StatKey[] = STAT_DEFS.map((d) => d.key);

export const SHORT: Record<StatKey, string> = STAT_DEFS.reduce((acc, d) => {
  acc[d.key] = d.short;
  return acc;
}, {} as Record<StatKey, string>);

// Each gene couples one stat's MIN allele with another stat's MAX allele.
export const GENE_PAIRS: { min: StatKey; max: StatKey }[] = [
  { min: "speed", max: "stamina" },
  { min: "stamina", max: "acceleration" },
  { min: "turning", max: "recovery" },
  { min: "recovery", max: "jostling" },
  { min: "vision", max: "turning" },
  { min: "recovery", max: "vision" },
  { min: "acceleration", max: "recovery" },
  { min: "jostling", max: "recovery" },
];

export const SEXES: Sex[] = ["Boi", "Gurl", "Glompo"];

export const WORDS = [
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

// 99 animal emojis, numbered 01..99 (index 0 = "01").
export const EMOJIS = [
  "🐶", "🐱", "🐭", "🐹", "🐰", "🦊", "🐻", "🐼", "🐨", "🐯",
  "🦁", "🐮", "🐷", "🐗", "🐵", "🐒", "🦍", "🦧", "🐕", "🐩",
  "🐺", "🦝", "🐈", "🐅", "🐆", "🐴", "🦄", "🐎", "🦓", "🦌",
  "🦬", "🐂", "🐃", "🐄", "🐖", "🐏", "🐑", "🐐", "🐪", "🐫",
  "🦙", "🦒", "🐘", "🦣", "🦏", "🦛", "🐁", "🐀", "🐇", "🐿",
  "🦫", "🦔", "🦇", "🦥", "🦦", "🦨", "🦘", "🦡", "🐓", "🐔",
  "🐣", "🐤", "🐥", "🐦", "🐧", "🕊", "🦅", "🦆", "🦢", "🦉",
  "🦩", "🦚", "🦜", "🦃", "🐸", "🐊", "🐢", "🦎", "🐍", "🐉",
  "🐲", "🐳", "🐋", "🐬", "🦭", "🐟", "🐠", "🐡", "🦈", "🐙",
  "🐌", "🦀", "🦞", "🦐", "🦑", "🦋", "🐛", "🐝", "🐞",
];

export const EMOJI_FONT =
  '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';

// ---- race-driven lifecycle ----
// A career is ~6 races (2 Baby, 4 Adult), then a short veteran "Old" window
// before death. Day backstops still age pets that rarely race.
export const BABY_RACES = 2; // races 1-2: Baby
export const ADULT_RACES = 4; // races 3-6: Adult
export const OLD_DAYS = 4; // days alive after turning Old, then Dead
export const BABY_DAYS = 8; // backstop: an unraced Baby turns Adult by this age
export const ADULT_DAYS = 24; // backstop: an unraced Adult turns Old by this age

export const FOUNDER_OVR_CAP = 35;

// ---- economy ----
export const EGG_DAYS = 4; // an egg incubates this many days before it hatches
export const LEGACY_FRAC = 0.5; // a foal inherits this share of its parents' current stats
export const UPKEEP_PER_STALL = 50; // weekly fee charged for EVERY stall
export const BREED_FEE = 150; // cost to breed (on top of taking a stall)
export const BASE_STALLS = 3; // starting stall count
export const MAX_STALLS = 12; // hard cap — you can only unlock up to this many

// ---- calendar ----
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export function weekdayIndex(day: number): number {
  return (day - 1) % 7;
}
export function weekdayName(day: number): string {
  return WEEKDAYS[weekdayIndex(day)];
}
export function isSunday(day: number): boolean {
  return weekdayIndex(day) === 6;
}
// Which Sunday this is (1st, 2nd, ...). Only meaningful when isSunday(day).
export function sundayNumber(day: number): number {
  return Math.floor(day / 7);
}

// Cost to unlock the Nth extra stall (n = stalls already bought beyond BASE).
export function stallCost(n: number): number {
  if (n === 0) return 100;
  if (n === 1) return 500;
  return 1000 * (n - 1); // 1000, 2000, 3000, 4000, ...
}

// Per race-class economy: entry fee + base purse.
export const CLASS_ECON: Record<string, { fee: number; purseBase: number }> = {
  baby: { fee: 20, purseBase: 350 },
  "30s": { fee: 45, purseBase: 700 },
  "60s": { fee: 90, purseBase: 1500 },
  "90s": { fee: 180, purseBase: 3000 },
  elite: { fee: 320, purseBase: 6000 },
};

// Win / place / show — the standard purse pays the top three.
export const PURSE_SPLIT = [0.6, 0.25, 0.15];
// A separate pool split among the top finishers weighted by their ODDS, so a
// long-shot that runs well takes a bigger slice. Sized as a fraction of purse.
export const ODDS_POOL_FRAC = 0.5;
export const ODDS_POOL_PLACES = 5;
