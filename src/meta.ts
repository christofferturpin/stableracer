// Cross-run meta-progression. This persists in its own localStorage slot and
// survives a new run: a permanent Hall of Fame, the champions you can re-found a
// bloodline from, and win-gated unlocks.

import type { HofEntry, Genes, Sex } from "./types";

export interface Founder {
  id: number;
  given: string;
  sire: string;
  dam: string;
  emoji: string;
  color: string;
  sex: Sex;
  genes: Genes;
  peakOvr: number;
  wonRun: number; // which run number it won
}

export interface Meta {
  v: number;
  playerStableName: string; // the player's stable, named at the start
  hallOfFame: HofEntry[]; // permanent, accumulates across runs
  founders: Founder[]; // champions available to seed a new bloodline
  runs: number;
  wins: number;
}

export const HOF_CAP = 50;
export const FOUNDER_CAP = 8;

export function freshMeta(): Meta {
  return { v: 1, playerStableName: "", hallOfFame: [], founders: [], runs: 0, wins: 0 };
}

// Win-gated content. Everything is available except a couple of items that
// unlock once you've taken a championship.
export function isDoctrineUnlocked(key: string, meta: Meta): boolean {
  if (key === "purists") return meta.wins >= 1;
  return true;
}
export function doctrineUnlockHint(key: string): string {
  return key === "purists" ? "Win a championship to unlock" : "";
}
export function isRelicUnlocked(key: string, meta: Meta): boolean {
  if (key === "insider" || key === "warchest") return meta.wins >= 1;
  return true;
}
