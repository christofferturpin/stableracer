// The fictional racing world: the rival stables and ambient news flavor.
// Stable id 0 is always the player; ids 1..5 are the NPC stables below.

export interface StableInfo {
  id: number;
  name: string;
  emoji: string;
  tone: string; // flavor used by the news generator
}

export const NPC_STABLES: StableInfo[] = [
  { id: 1, name: "Morning Star Ranch", emoji: "🌅", tone: "wholesome" },
  { id: 2, name: "Biogenics", emoji: "🧪", tone: "clinical" },
  { id: 3, name: "Monstersanto", emoji: "🏭", tone: "corporate" },
  { id: 4, name: "Big Horse Inc", emoji: "🐴", tone: "brash" },
  { id: 5, name: "Good Neighbors", emoji: "🤝", tone: "folksy" },
];

export const STABLE_COUNT = NPC_STABLES.length + 1; // + the player

// Ambient, player-agnostic headlines that keep the world feeling alive. {S} is
// replaced with a random NPC stable name.
export const AMBIENT_NEWS: string[] = [
  "{S} unveils a high-altitude training regimen ahead of the season.",
  "Insiders whisper {S} is quietly fattening its breeding program.",
  "{S} spooked the paddock with a new feed formula — results pending.",
  "A prized {S} colt slipped its handlers but was recovered, unharmed.",
  "{S} hosts a charity meet; gate receipts go to the feed bank.",
  "Stewards fined {S} over a contested jostle in the back straight.",
  "{S} poached a star trainer from a rival outfit this week.",
  "Bookmakers shorten {S}'s odds after a strong gallop on the gallops.",
  "{S} retires a beloved veteran to stud amid fanfare.",
  "Rumors swirl that {S} is courting a foreign bloodline.",
  "{S} debuts a flashy new silks design — punters are divided.",
  "A {S} foal posts eye-catching times in a private trial.",
];

export function npcStable(id: number): StableInfo | undefined {
  return NPC_STABLES.find((s) => s.id === id);
}
