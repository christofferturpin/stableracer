import type { Genes, Racer, Stats, StatKey, BreedGene } from "./types";
import { STAT_KEYS, GENE_PAIRS, EMOJIS } from "./constants";
import { clampStat, createRacer, randomWord } from "./racer";
import { mixColor } from "./color";

const MUT_RATE = 0.18;
const MUT_AMOUNT = 8;

function mutateAllele(v: number): number {
  if (Math.random() < MUT_RATE) {
    return clampStat(v + Math.round((Math.random() * 2 - 1) * MUT_AMOUNT));
  }
  return v;
}

// Child emoji number from two parents' numbers (index+1, two digits).
export function combineEmoji(idxA: number, idxB: number): number {
  const numA = idxA + 1;
  const numB = idxB + 1;
  const tens = [Math.floor(numA / 10), Math.floor(numB / 10)];
  const ones = [numA % 10, numB % 10];
  const cands = new Set<number>();
  for (const t of tens) {
    for (const o of ones) {
      const num = t * 10 + o;
      if (num >= 1 && num <= EMOJIS.length && num !== numA && num !== numB) cands.add(num);
    }
  }
  let num: number;
  if (cands.size) {
    const arr = Array.from(cands);
    num = arr[Math.floor(Math.random() * arr.length)];
  } else {
    num = Math.random() < 0.5 ? numA : numB;
  }
  return num - 1;
}

// Breed two racers; linked gene-pair inheritance + mutation; phenotype = midpoint.
// Returns the child plus a "recipe" — which parent each gene pair came from —
// for the breeding reveal animation.
export function breed(a: Racer, b: Racer): { child: Racer; recipe: BreedGene[] } {
  const partial: Record<StatKey, { min: number | null; max: number | null }> = {} as any;
  for (const k of STAT_KEYS) partial[k] = { min: null, max: null };

  const recipe: BreedGene[] = [];
  for (const pair of GENE_PAIRS) {
    const fromA = Math.random() < 0.5;
    const src = fromA ? a : b;
    if (partial[pair.min].min == null) partial[pair.min].min = src.genes[pair.min].min;
    if (partial[pair.max].max == null) partial[pair.max].max = src.genes[pair.max].max;
    recipe.push({
      minKey: pair.min,
      maxKey: pair.max,
      source: fromA ? "A" : "B",
      min: src.genes[pair.min].min,
      max: src.genes[pair.max].max,
    });
  }
  for (const k of STAT_KEYS) {
    if (partial[k].min == null) partial[k].min = (Math.random() < 0.5 ? a : b).genes[k].min;
    if (partial[k].max == null) partial[k].max = (Math.random() < 0.5 ? a : b).genes[k].max;
  }

  const genes = {} as Genes;
  for (const k of STAT_KEYS) {
    let mn = mutateAllele(partial[k].min as number);
    let mx = mutateAllele(partial[k].max as number);
    if (mn > mx) {
      const t = mn;
      mn = mx;
      mx = t;
    }
    genes[k] = { min: mn, max: mx };
  }

  const stats = {} as Stats;
  for (const k of STAT_KEYS) stats[k] = clampStat((genes[k].min + genes[k].max) / 2);

  const child = createRacer(stats, {
    given: randomWord(),
    sire: a.given,
    dam: b.given,
    color: mixColor(a.color, b.color),
    emojiIndex: combineEmoji(a.emojiIndex, b.emojiIndex),
  });
  child.genes = genes;
  child.parents = [a.name, b.name];
  child.sireId = a.id;
  child.damId = b.id;
  return { child, recipe };
}
