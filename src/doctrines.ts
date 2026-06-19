// Run-defining stable doctrines. Each is a bundle of economy/growth modifiers
// plus (sometimes) a restriction, chosen at the start of a run.

export interface Doctrine {
  key: string;
  name: string;
  emoji: string;
  blurb: string;
  perks: string[]; // human-readable modifier list for the picker
  startMoney: number;
  startStalls: number;
  breedFeeMult: number;
  eggDays: number;
  upkeepMult: number;
  purseMult: number;
  betPayoutMult: number;
  growthMult: number;
  noBuying: boolean;
}

const base = {
  startMoney: 800,
  startStalls: 3,
  breedFeeMult: 1,
  eggDays: 4, // incubation; breeding is now a longer-term investment
  upkeepMult: 1,
  purseMult: 1,
  betPayoutMult: 1,
  growthMult: 1,
  noBuying: false,
};

export const DOCTRINES: Doctrine[] = [
  {
    ...base,
    key: "breeders",
    name: "Breeder's Guild",
    emoji: "🥚",
    blurb: "Cheap, fast breeding and an extra stall — but lean purses.",
    perks: ["Breeding ½ price", "Eggs hatch in 2 days", "+1 starting stall", "−15% purses"],
    breedFeeMult: 0.5,
    eggDays: 2,
    startStalls: 4,
    purseMult: 0.85,
  },
  {
    ...base,
    key: "cartel",
    name: "Speed Cartel",
    emoji: "⚡",
    blurb: "Your racers train harder and peak higher — at a steep payroll.",
    perks: ["+30% stat growth", "+$400 starting cash", "+50% weekly upkeep"],
    growthMult: 1.3,
    startMoney: 1200,
    upkeepMult: 1.5,
  },
  {
    ...base,
    key: "bookmaker",
    name: "Bookmaker",
    emoji: "🎰",
    blurb: "Live off the betting window; race purses are an afterthought.",
    perks: ["Bets pay +50%", "+$700 starting cash", "−20% purses"],
    betPayoutMult: 1.5,
    startMoney: 1500,
    purseMult: 0.8,
  },
  {
    ...base,
    key: "purists",
    name: "Bloodline Purists",
    emoji: "🧬",
    blurb: "Homegrown only — no outside studs — but your stock grows fast.",
    perks: ["+40% stat growth", "Breeding 40% off", "No outside studs"],
    growthMult: 1.4,
    breedFeeMult: 0.6,
    noBuying: true,
  },
];

export const DEFAULT_DOCTRINE = DOCTRINES[0];

export function findDoctrine(key: string): Doctrine {
  return DOCTRINES.find((d) => d.key === key) || DEFAULT_DOCTRINE;
}
