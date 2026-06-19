import type { Racer, Egg, Stats } from "./types";
import { potentialOvr } from "./racer";
import { EGG_DAYS, PURSE_SPLIT } from "./constants";

export function makeEgg(pet: Racer, day: number, startFrac: number, eggDays = EGG_DAYS, legacy?: Partial<Stats>): Egg {
  return { pet, hatchDay: day + eggDays, startFrac, legacy };
}

// Gold from selling a critter outright (you lose it).
export function sellValue(pet: Racer): number {
  return Math.round(40 + potentialOvr(pet) * 5);
}

// Purse from the qualifying field: a faster field pays more.
export function computePurse(bestLaps: number[], purseBase: number, trackLength: number): number {
  const laps = bestLaps.filter((t) => isFinite(t));
  const avg = laps.length ? laps.reduce((a, b) => a + b, 0) / laps.length : 1;
  const ref = trackLength / 200; // baseline lap time
  const ratio = Math.max(0.5, Math.min(2, ref / Math.max(0.001, avg)));
  return Math.round(purseBase * ratio);
}

export function purseShare(pos: number): number {
  return PURSE_SPLIT[pos - 1] ?? 0;
}
