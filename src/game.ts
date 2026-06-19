import type { Racer, Stall, Track, ShopItem, RaceDef, DayMeet, StatKey, Stats, LineageNode, HofEntry, NewsItem, StableStanding, BreedReveal } from "./types";
import { generateTrack } from "./track";
import {
  createRacer,
  createRandomRacer,
  createOpponent,
  birthPet,
  ageTick,
  ageStage,
  petAge,
  canRacePet,
  canBreed,
  raceXp,
  potentialOvr,
  restRaces,
  peekNextId,
  setNextId,
  deriveParams,
  refreshDerived,
  statsOvr,
} from "./racer";
import { breed } from "./breeding";
import { type Doctrine, DEFAULT_DOCTRINE, findDoctrine } from "./doctrines";
import { type Relic, RELICS, findRelic } from "./relics";
import { NPC_STABLES, STABLE_COUNT, AMBIENT_NEWS, npcStable } from "./universe";
import { type Meta, type Founder, freshMeta, isDoctrineUnlocked, isRelicUnlocked, HOF_CAP, FOUNDER_CAP } from "./meta";
import { buildRacingLine, stepRacer, updateOvertaking, resolveJostles, positionRacer } from "./sim";
import { VIEW_W, VIEW_H } from "./render";
import { makeEgg, computePurse, sellValue } from "./economy";
import {
  STAT_KEYS,
  LEGACY_FRAC,
  EGG_DAYS,
  BABY_RACES,
  BASE_STALLS,
  MAX_STALLS,
  UPKEEP_PER_STALL,
  BREED_FEE,
  CLASS_ECON,
  PURSE_SPLIT,
  ODDS_POOL_FRAC,
  ODDS_POOL_PLACES,
  weekdayName,
  weekdayIndex,
  isSunday,
  stallCost,
} from "./constants";

export const TIME_SCALE = 1.5;
export const FIELD_SIZE = 10;
export const MAX_ENTRIES = 1; // one racer per race
export const QUAL_LAPS = 1;
const FINISH_PLACES = 3;
const SHOP_SIZE = 4;
const BUY_OVR_WINDOW = 10; // auction only shows racers within this many OVR of your best

export interface RaceClass {
  key: string;
  label: string;
  lo: number;
  hi: number;
}
export const RACE_CLASSES: RaceClass[] = [
  { key: "baby", label: "Baby", lo: 4, hi: 15 },
  { key: "30s", label: "30s", lo: 28, hi: 40 },
  { key: "60s", label: "60s", lo: 58, hi: 70 },
  { key: "90s", label: "90s", lo: 86, hi: 96 },
  { key: "elite", label: "Elite", lo: 94, hi: 100 },
];

export type Phase = "select" | "qual" | "pick" | "race" | "result";

export interface ResultRow {
  racer: Racer;
  pos: number;
  odds: number;
  main: number; // win/place/show share
  oddsShare: number; // odds-pool share
  prize: number; // total payout for this position
  mine: boolean;
}
export interface QualRow { pet: Racer; bestLap: number; start: number; }

export class Game {
  day = 1;
  week = 1;
  money = 800;
  bestOvr = 0; // highest OVR you've ever owned this run — gates the auction
  breedReveal: BreedReveal | null = null; // pending breeding-animation overlay
  stable: Stall[] = new Array(BASE_STALLS).fill(null);
  shop: ShopItem[] = [];
  lineage: Record<number, LineageNode> = {};
  meta: Meta;
  rivals: Racer[] = []; // persistent NPC circuit you can bet on & buy
  bets: { racer: Racer; amount: number; odds: number; type: "win" | "place" | "show" }[] = [];
  betResult = "";
  spectating = false; // watching a race you didn't enter (bet-only)
  stableStandings: StableStanding[] = []; // per-stable season tally (index = stable id)
  news: NewsItem[] = []; // generated universe headlines (rolling feed)

  licenseClass = 0;
  schedule: DayMeet[] = [];
  selectedRace = -1; // which of today's races the player has opened (-1 = race menu)
  previewWeekday = -1; // week-calendar day being previewed (UI only, not saved)

  isLicensing = false;
  entries: number[] = [];

  track: Track | null = null;
  laps = 3;
  racers: Racer[] = [];
  opponents: Racer[] = [];
  enteredPets: Racer[] = [];
  finishOrder: Racer[] = [];
  raceTime = 0;

  phase: Phase = "select";
  running = false;
  purse = 0;
  qualRows: QualRow[] = [];
  resultRows: ResultRow[] = [];
  lastEarned = 0;
  lastPromo = "";
  message = "";

  // ---- run state (roguelike loop) ----
  runOver = false;
  runOutcome: "" | "bankrupt" | "champion" = "";
  runChampion = "";
  doctrine: Doctrine = DEFAULT_DOCTRINE;
  choosingDoctrine = false;
  choosingFounder = false;
  relics: Relic[] = [];
  relicChoices: Relic[] = [];
  choosingRelic = false;

  // ---- combined run modifiers (doctrine × relics) ----
  private relicProd(field: keyof Relic): number {
    return this.relics.reduce((m, r) => m * ((r[field] as number) ?? 1), 1);
  }
  private relicSum(field: keyof Relic): number {
    return this.relics.reduce((s, r) => s + ((r[field] as number) ?? 0), 0);
  }
  growthMult(): number { return this.doctrine.growthMult * this.relicProd("growthMult"); }
  purseMult(): number { return this.doctrine.purseMult * this.relicProd("purseMult"); }
  betMult(): number { return this.doctrine.betPayoutMult * this.relicProd("betPayoutMult"); }
  upkeepMult(): number { return this.doctrine.upkeepMult * this.relicProd("upkeepMult"); }
  legacyMult(): number { return this.relicProd("legacyMult"); }
  regenBonus(): number { return this.relicSum("staminaRegen"); }
  birthFrac(): number { return 0.25 + this.relicSum("birthFracBonus"); }

  // Offer a draft of 3 unowned relics (called on each license-up).
  private offerRelicDraft(): void {
    const owned = new Set(this.relics.map((r) => r.key));
    const picks = RELICS.filter((r) => !owned.has(r.key) && isRelicUnlocked(r.key, this.meta))
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);
    if (!picks.length) return;
    this.relicChoices = picks;
    this.choosingRelic = true;
  }
  acquireRelic(key: string): void {
    if (!this.choosingRelic) return;
    const r = this.relicChoices.find((x) => x.key === key);
    if (!r) return;
    this.relics.push(r);
    if (r.grantCash) this.money += r.grantCash;
    if (r.grantStall && !this.atMaxStalls()) this.stable.push(null);
    this.choosingRelic = false;
    this.relicChoices = [];
    this.message = `Acquired relic: ${r.emoji} ${r.name}.`;
  }

  constructor(meta?: Meta) {
    this.meta = meta ?? freshMeta();
    this.newRun();
  }

  // Begin a new run: seed a valid default board, then ask for a doctrine.
  newRun(): void {
    this.doctrine = DEFAULT_DOCTRINE;
    this.choosingFounder = false;
    this.seedRun();
    this.choosingDoctrine = true;
  }

  // Lock in the chosen doctrine (and the stable name on the first run); then
  // pick a bloodline founder (if any), else go.
  chooseDoctrine(key: string, stableName?: string): void {
    if (!isDoctrineUnlocked(key, this.meta)) return;
    const name = (stableName ?? "").trim();
    if (name) this.meta.playerStableName = name.slice(0, 28);
    this.doctrine = findDoctrine(key);
    this.choosingDoctrine = false;
    this.meta.runs++;
    this.seedRun();
    if (this.meta.founders.length) this.choosingFounder = true;
  }

  // Re-found a bloodline: reborn the chosen champion as a fresh baby (its
  // genetics carry; you grow it again). Pass "" to start with random stock.
  chooseFounder(id: string): void {
    this.choosingFounder = false;
    if (!id) return;
    const f = this.meta.founders.find((x) => String(x.id) === id);
    if (!f) return;
    const pet = createRacer(undefined, { given: f.given, sire: f.sire, dam: f.dam, sex: f.sex, color: f.color, emojiIndex: 0 });
    pet.emoji = f.emoji;
    pet.genes = JSON.parse(JSON.stringify(f.genes));
    birthPet(pet, this.day, this.birthFrac()); // reborn as a baby with its bloodline's genes
    this.stable[0] = { kind: "pet", pet };
    this.register(pet);
    this.message = `${f.given}'s bloodline founds your stable.`;
  }

  // Reset run state and lay out a fresh run under the active doctrine.
  // (Hall of Fame, founders, and unlocks live in `meta` and survive this.)
  private seedRun(): void {
    const d = this.doctrine;
    this.day = 1;
    this.week = 1;
    this.money = d.startMoney;
    this.bestOvr = 0;
    this.breedReveal = null;
    this.licenseClass = 0;
    this.selectedRace = -1;
    this.previewWeekday = -1;
    this.stable = new Array(d.startStalls).fill(null);
    this.lineage = {};
    this.rivals = [];
    this.shop = [];
    this.bets = [];
    this.betResult = "";
    this.spectating = false;
    this.entries = [];
    this.enteredPets = [];
    this.racers = [];
    this.opponents = [];
    this.track = null;
    this.phase = "select";
    this.running = false;
    this.message = "";
    this.runOver = false;
    this.runOutcome = "";
    this.runChampion = "";
    this.relics = [];
    this.relicChoices = [];
    this.choosingRelic = false;
    this.stableStandings = this.freshStandings();
    this.news = [];
    for (let i = 0; i < 2; i++) {
      const pet = createRandomRacer();
      const target = 10 + Math.random() * 5;
      birthPet(pet, this.day, Math.max(0.03, Math.min(0.95, target / Math.max(1, potentialOvr(pet)))));
      this.stable[i] = { kind: "pet", pet };
      this.register(pet);
    }
    this.makeRivals();
    this.simWorldYear(); // a season of NPC history before you arrive
    this.addNews(`${this.stableEmoji(0)} ${this.stableName(0)} opens its doors — a ${this.doctrine.name} expansion franchise.`, "you");
    this.refreshShop();
    this.generateWeek();
    this.prepSelect();
  }

  // The Elite licensing race IS the championship — win it to win the run.
  isChampionship(r: RaceDef): boolean {
    return r.licensing && this.classIndex(r.classKey) >= RACE_CLASSES.length - 1;
  }

  // ---------- persistent rivals ----------
  private makeRivals(): void {
    this.rivals = [];
    for (let i = 0; i < 50; i++) {
      const ovr = 5 + Math.floor(Math.random() * 95); // spread across all classes
      const r = createOpponent(ovr);
      r.stableId = NPC_STABLES[i % NPC_STABLES.length].id; // evenly across the 5 NPC stables
      this.addLineage(r);
      this.rivals.push(r);
    }
  }
  // Breeding-rights fee for a rival stud — its genes for a foal, not the animal.
  // Cheaper than owning it; potential still dominates.
  private rivalPrice(r: Racer): number {
    const pot = potentialOvr(r);
    const potPremium = Math.round(Math.pow(Math.max(0, pot - 20) / 8, 2.4) * 6);
    const wins5 = r.races.slice(0, 5).filter((x) => x.pos === 1).length;
    const base = 60 + r.ovr * 3 + wins5 * 30 + potPremium;
    const fuzz = 0.85 + Math.random() * 0.3;
    return Math.max(40, Math.round(base * fuzz));
  }
  private refreshShop(): void {
    const ceiling = this.buyCeiling();
    const shuffled = this.rivals.slice().sort(() => Math.random() - 0.5);
    const picked: Racer[] = [];
    let highs = 0; // at most ONE 75+ OVR racer for sale at a time
    for (const r of shuffled) {
      if (picked.length >= SHOP_SIZE) break;
      if (r.ovr > ceiling) continue; // only within +10 OVR of your best-ever racer
      if (r.ovr >= 75) {
        if (highs >= 1) continue;
        highs++;
      }
      picked.push(r);
    }
    this.shop = picked.map((r) => ({ pet: r, price: this.rivalPrice(r), potential: potentialOvr(r) }));
  }
  bettableRivals(): Racer[] {
    return this.opponents.slice(0, FIELD_SIZE - MAX_ENTRIES); // always in the field
  }

  // ---------- world pre-simulation (Year 1, before the player joins) ----------
  // Runs the NPC circuit abstractly for a season so the world has form, a
  // standings table, pedigrees, and news the moment the player starts in Year 2.
  private simWorldYear(): void {
    for (let w = 0; w < 52; w++) {
      for (let i = 0; i < 3; i++) this.simAbstractRace();
      if (Math.random() < 0.85) this.simRivalBreeding();
      while (this.rivals.length > 64) this.retireRival();
    }
    const top = this.rankedStandings().find((s) => s.id !== 0);
    if (top) this.addNews(`🏆 ${this.stableEmoji(top.id)} ${this.stableName(top.id)} topped Year 1 with ${top.wins} wins.`, "ambient");
    const foals = this.rivals.filter((r) => r.sireId || r.damId).length;
    this.addNews(`📅 Year 2 opens — ${this.rivals.length} runners on the books, ${foals} born last season.`, "ambient");
  }
  private simAbstractRace(): Racer | null {
    if (this.rivals.length < 6) return null;
    const avg = 5 + Math.random() * 90;
    const field = this.rivals
      .slice()
      .sort((a, b) => Math.abs(a.ovr - avg) - Math.abs(b.ovr - avg))
      .slice(0, 10);
    const ranked = field
      .map((r) => ({ r, s: r.ovr + Math.random() * 30 }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.r);
    const purse = Math.round(300 + avg * 20);
    ranked.forEach((r, i) => {
      const pos = i + 1;
      r.careerRaces++;
      if (pos === 1) r.wins++;
      if (pos <= 3) r.podiums++;
      r.peakOvr = Math.max(r.peakOvr, r.ovr);
      r.races.unshift({ pos, field: ranked.length, day: 0 });
      if (r.races.length > 5) r.races.length = 5;
      const st = this.stableStandings[r.stableId];
      if (st) {
        st.races++;
        if (pos === 1) st.wins++;
        if (pos <= 3) st.podiums++;
        st.earnings += Math.round(purse * (PURSE_SPLIT[i] ?? 0));
      }
    });
    return ranked[0] ?? null;
  }

  // The rest of the circuit keeps racing & breeding each week of your run.
  private simWorldWeek(): void {
    let highlight: Racer | null = null;
    for (let i = 0; i < 8; i++) {
      const w = this.simAbstractRace();
      if (w && (!highlight || Math.random() < 0.3)) highlight = w;
    }
    if (Math.random() < 0.55) {
      this.simRivalBreeding();
      const foal = this.rivals[this.rivals.length - 1];
      if (foal && (foal.sireId || foal.damId)) {
        this.addNews(`🐣 ${this.stableEmoji(foal.stableId)} ${this.stableName(foal.stableId)} welcomes a foal, ${foal.given}.`, "stable");
      }
    }
    while (this.rivals.length > 64) this.retireRival();
    if (highlight) {
      this.addNews(`🏁 ${this.stableEmoji(highlight.stableId)} ${this.stableName(highlight.stableId)}'s ${highlight.given} wins on the road.`, "race");
    }
  }
  private simRivalBreeding(): void {
    const a = this.rivals[Math.floor(Math.random() * this.rivals.length)];
    const mates = this.rivals.filter((r) => r !== a && r.sex !== a.sex);
    if (!a || !mates.length) return;
    const b = mates[Math.floor(Math.random() * mates.length)];
    const { child } = breed(a, b);
    child.stableId = Math.random() < 0.5 ? a.stableId : b.stableId;
    // A foal that grew up over the year: developed toward its potential.
    for (const k of STAT_KEYS) child.stats[k] = Math.max(1, child.genes[k].max * (0.45 + Math.random() * 0.45));
    refreshDerived(child);
    child.peakOvr = child.ovr;
    this.addLineage(child);
    this.rivals.push(child);
  }
  private retireRival(): void {
    // Retire the most-campaigned veteran; its pedigree node stays for family trees.
    this.rivals.sort((a, b) => b.careerRaces - a.careerRaces);
    this.rivals.shift();
  }

  // ---------- stable helpers ----------
  petStalls(): { idx: number; pet: Racer }[] {
    const out: { idx: number; pet: Racer }[] = [];
    this.stable.forEach((s, idx) => {
      if (s && s.kind === "pet") out.push({ idx, pet: s.pet });
    });
    return out;
  }
  isOwned(r: Racer): boolean {
    return this.stable.some((s) => s && s.kind === "pet" && s.pet === r);
  }
  // Look up any racer by id — yours, in the current race, or out in the circuit.
  findRacer(id: number): Racer | undefined {
    for (const s of this.stable) if (s && s.kind === "pet" && s.pet.id === id) return s.pet;
    return this.racers.find((r) => r.id === id) || this.opponents.find((r) => r.id === id) || this.rivals.find((r) => r.id === id);
  }
  // Record a racer in the family-tree registry (every racer in the world, not
  // just yours, so any pedigree can be walked).
  private addLineage(r: Racer): void {
    this.lineage[r.id] = { id: r.id, given: r.given, emoji: r.emoji, sex: r.sex, sireId: r.sireId, damId: r.damId };
  }
  register(r: Racer): void {
    this.addLineage(r);
    this.noteOvr(r.ovr);
  }
  // Player joins as the first expansion franchise in Year 2; the pre-sim is Year 1.
  gameYear(): number { return 2 + Math.floor((this.week - 1) / 52); }

  // ---- stables & news (the fictional universe) ----
  stableName(id: number): string {
    return id === 0 ? this.meta.playerStableName || "Your Stable" : npcStable(id)?.name ?? "Independent";
  }
  stableEmoji(id: number): string {
    return id === 0 ? "🏠" : npcStable(id)?.emoji ?? "🐴";
  }
  private freshStandings(): StableStanding[] {
    return Array.from({ length: STABLE_COUNT }, (_, id) => ({ id, wins: 0, podiums: 0, races: 0, earnings: 0, titles: 0 }));
  }
  // Standings sorted best-first (titles, then wins, then earnings).
  rankedStandings(): StableStanding[] {
    return this.stableStandings.slice().sort((a, b) => b.titles - a.titles || b.wins - a.wins || b.earnings - a.earnings);
  }
  addNews(text: string, kind: NewsItem["kind"]): void {
    this.news.unshift({ day: this.day, week: this.week, text, kind });
    if (this.news.length > 60) this.news.length = 60;
  }
  private ord(n: number): string {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
  private rollAmbientNews(): void {
    const tmpl = AMBIENT_NEWS[Math.floor(Math.random() * AMBIENT_NEWS.length)];
    const s = NPC_STABLES[Math.floor(Math.random() * NPC_STABLES.length)];
    this.addNews(tmpl.replace("{S}", `${s.emoji} ${s.name}`), "ambient");
  }
  // Track the best OVR you've ever held (high-water mark; never drops).
  private noteOvr(o: number): void { if (o > this.bestOvr) this.bestOvr = o; }
  // Auction only stocks racers up to this ceiling.
  buyCeiling(): number { return this.bestOvr + BUY_OVR_WINDOW; }
  private inductHof(pet: Racer): void {
    this.meta.hallOfFame.push({
      id: pet.id, given: pet.given, sire: pet.sire, dam: pet.dam, emoji: pet.emoji, color: pet.color, sex: pet.sex,
      peakOvr: pet.peakOvr, wins: pet.wins, podiums: pet.podiums, races: pet.careerRaces, earnings: pet.earnings,
      bornDay: pet.bornDay, diedDay: this.day,
    });
    this.meta.hallOfFame.sort((a, b) => b.peakOvr - a.peakOvr || b.wins - a.wins);
    if (this.meta.hallOfFame.length > HOF_CAP) this.meta.hallOfFame.length = HOF_CAP;
  }
  // Enshrine a championship winner as a re-foundable bloodline.
  private addFounder(pet: Racer): void {
    const f: Founder = {
      id: pet.id, given: pet.given, sire: pet.sire, dam: pet.dam, emoji: pet.emoji, color: pet.color,
      sex: pet.sex, genes: JSON.parse(JSON.stringify(pet.genes)), peakOvr: pet.peakOvr, wonRun: this.meta.runs,
    };
    this.meta.founders.push(f);
    this.meta.founders.sort((a, b) => b.peakOvr - a.peakOvr);
    if (this.meta.founders.length > FOUNDER_CAP) this.meta.founders.length = FOUNDER_CAP;
  }
  emptyStall(): number {
    return this.stable.findIndex((s) => s === null);
  }
  petReady(p: Racer): boolean {
    return canRacePet(p, this.day) && p.tired <= 0 && !p.racedToday;
  }
  readyPets(): { idx: number; pet: Racer }[] {
    return this.petStalls().filter((p) => this.petReady(p.pet));
  }
  racingEntries(): Racer[] {
    return this.entries
      .map((i) => {
        const s = this.stable[i];
        return s && s.kind === "pet" ? s.pet : null;
      })
      .filter((p): p is Racer => !!p && this.petReady(p));
  }
  usedOpponents(): Racer[] {
    const n = this.enteredPets.length || this.racingEntries().length || 1;
    return this.opponents.slice(0, Math.max(0, FIELD_SIZE - n));
  }
  meetLocked(): boolean {
    return this.running || this.phase === "qual" || this.phase === "pick" || this.phase === "race";
  }

  // ---------- calendar ----------
  weekday(): string { return weekdayName(this.day); }
  isRaceDay(): boolean { return isSunday(this.day); }
  classDef(): RaceClass { return RACE_CLASSES[this.licenseClass]; }
  atTopClass(): boolean { return this.licenseClass >= RACE_CLASSES.length - 1; }
  weeklyUpkeep(): number { return Math.round(UPKEEP_PER_STALL * this.stable.length * this.upkeepMult()); }
  breedFee(): number { return Math.round(BREED_FEE * this.doctrine.breedFeeMult); }

  classIndex(key: string): number { return RACE_CLASSES.findIndex((c) => c.key === key); }
  classByKey(key: string): RaceClass { return RACE_CLASSES.find((c) => c.key === key) || this.classDef(); }
  licensedFor(key: string): boolean { return this.classIndex(key) <= this.licenseClass; }

  private mkRace(ci: number, licensing = false): RaceDef {
    const c = RACE_CLASSES[ci];
    const econ = CLASS_ECON[c.key];
    let fa = Math.round(c.lo + Math.random() * (c.hi - c.lo));
    if (c.key === "baby") fa += 3 + Math.round(Math.random() * 2);
    return {
      classKey: c.key,
      fee: licensing ? 0 : Math.round(econ.fee * (0.7 + Math.random() * 0.7)),
      purseBase: Math.round(econ.purseBase * (0.7 + Math.random() * 0.8)),
      licensing,
      fieldAvg: fa,
      done: false,
    };
  }

  // Each day offers a CARD of races at various class levels. You enter whichever
  // you're licensed for (higher classes pay more); licensing up unlocks more.
  private generateWeek(): void {
    const top = Math.min(RACE_CLASSES.length - 1, this.licenseClass + 1); // licensed + 1 teaser
    const sched: DayMeet[] = [];
    for (let w = 0; w < 7; w++) {
      const races: RaceDef[] = [];
      if (w === 6) races.push(this.mkRace(this.licenseClass, true)); // Sunday licensing
      const rest = w !== 6 && Math.random() < 0.15;
      const count = rest ? 0 : 2 + Math.floor(Math.random() * 3); // 2-4 races
      for (let k = 0; k < count; k++) races.push(this.mkRace(Math.floor(Math.random() * (top + 1))));
      // sort a day's card low class -> high so it reads like a race program
      races.sort((a, b) => this.classIndex(a.classKey) - this.classIndex(b.classKey) || (a.licensing ? -1 : 1));
      sched.push({ races });
    }
    this.schedule = sched;
  }

  todayMeet(): DayMeet {
    return this.schedule[weekdayIndex(this.day)] || { races: [] };
  }
  // Today's full program (every level), for the race menu.
  dayRaces(): RaceDef[] { return this.todayMeet().races; }
  // The race the player has opened (null = showing the menu).
  currentRace(): RaceDef | null {
    const r = this.todayMeet().races[this.selectedRace];
    return r || null;
  }
  racesLeft(): number { return this.dayRaces().filter((r) => !r.done).length; }

  // Open a race from the day's menu (must be licensed and not already run).
  selectRace(idx: number): void {
    if (this.phase !== "select") return;
    const r = this.todayMeet().races[idx];
    if (!r || r.done || !this.licensedFor(r.classKey)) return;
    this.selectedRace = idx;
    this.prepRaceCard();
  }
  // Back to the day's menu without entering.
  deselectRace(): void {
    if (this.phase !== "select") return;
    this.refundBets();
    this.selectedRace = -1;
    this.track = null;
    this.opponents = [];
    this.racers = [];
  }

  private prepSelect(): void {
    this.phase = "select";
    this.running = false;
    this.isLicensing = false;
    this.qualRows = [];
    this.resultRows = [];
    this.purse = 0;
    this.track = null;
    this.racers = [];
    this.opponents = [];
    this.enteredPets = [];
    this.spectating = false;
    this.refundBets(); // refund any unraced bets
    this.betResult = "";
    for (const { pet } of this.petStalls()) pet.lastGain = null;
    this.autoPickEntries();
    if (this.currentRace()) this.prepRaceCard(); // preview rivals/odds for betting
  }

  private autoPickEntries(): void {
    this.entries = this.readyPets()
      .slice()
      .sort((a, b) => b.pet.ovr - a.pet.ovr)
      .slice(0, MAX_ENTRIES)
      .map((p) => p.idx);
  }

  toggleEntry(idx: number): void {
    if (this.phase !== "pick") return;
    const s = this.stable[idx];
    if (!s || s.kind !== "pet" || !this.petReady(s.pet)) return;
    const at = this.entries.indexOf(idx);
    if (at >= 0) this.entries.splice(at, 1);
    else {
      if (this.entries.length >= MAX_ENTRIES) this.entries.shift();
      this.entries.push(idx);
    }
  }

  // ---------- race setup/sim ----------
  private makeTrack(): void {
    const numTurns = 2 + Math.floor(Math.random() * 3);
    const seed = Math.floor(Math.random() * 1e9);
    this.track = generateTrack({ numTurns, seed, width: VIEW_W, height: VIEW_H });
    this.laps = 2 + Math.floor(Math.random() * 4);
  }
  private makeOpponents(): void {
    const cur = this.currentRace();
    const avg = cur ? cur.fieldAvg : Math.round((this.classDef().lo + this.classDef().hi) / 2);
    // Draw the field from the persistent rival pool, nearest the target average.
    const pool = this.rivals
      .slice()
      .sort((a, b) => Math.abs(a.ovr - avg) + (Math.random() - 0.5) * 8 - (Math.abs(b.ovr - avg) + (Math.random() - 0.5) * 8));
    this.opponents = pool.slice(0, FIELD_SIZE);
    while (this.opponents.length < FIELD_SIZE) this.opponents.push(createOpponent(avg + (Math.random() * 16 - 8)));
  }
  // Build the day's race ahead of time so its rivals + odds are visible (and
  // bettable) in the select phase, whether or not you decide to enter.
  private prepRaceCard(): void {
    this.makeTrack();
    this.makeOpponents();
    if (!this.track || !this.opponents.length) return;
    const pace = (r: Racer) => r.params.maxSpeed * (0.6 + r.stats.turning * 0.002 + r.stats.vision * 0.0015);
    const fastest = this.opponents.reduce((a, b) => (pace(b) > pace(a) ? b : a), this.opponents[0]);
    fastest.bestLap = this.track.length / 200;
    this.calibrateOpp(fastest, this.opponents);
    this.assignOdds(this.opponents);
  }
  private resetField(): void {
    const n = this.racers.length;
    this.racers.forEach((r, i) => {
      r.s = (n - 1 - i) * 24;
      r.lat = (i % 2 === 0 ? -1 : 1) * 13;
      r.targetLat = 0; r.passDir = 0; r.passTimer = 0;
      r.speed = 0; r.lap = 0;
      r.spin = 0; r.spinAngle = 0; r.cooldown = 0;
      r.stamina = 100; r.boosting = false; r.done = false;
      r.lapStart = 0; r.prevLap = 0;
      positionRacer(r);
    });
    this.raceTime = 0;
    this.finishOrder = [];
  }

  canEnter(): boolean {
    const cur = this.currentRace();
    if (!cur) return false;
    if (this.readyPets().length === 0) return false;
    return this.money >= cur.fee;
  }

  // Pay the fee and qualify ALL your rested, race-eligible pets (you then pick).
  enterRace(): string {
    if (this.phase !== "select") return "";
    const cur = this.currentRace();
    if (!cur) return "";
    const pool = this.readyPets().map((p) => p.pet);
    if (pool.length === 0) return "No rested, race-eligible pet.";
    if (this.money < cur.fee) return "Can't afford the entry fee.";
    this.money -= cur.fee;
    this.isLicensing = cur.licensing;
    if (!this.track || !this.opponents.length) this.prepRaceCard(); // reuse the prepared card
    for (const p of pool) {
      p.bestLap = Infinity;
      p.line = buildRacingLine(this.track!, p.params.visionFrac);
    }
    this.racers = pool.slice(); // all eligible pets qualify together (no NPCs)
    this.enteredPets = [];
    this.resetField();
    this.phase = "qual";
    this.running = true;
    return "";
  }

  tick(dt: number): boolean {
    if (!this.running) return false;
    const qualifying = this.phase === "qual";
    const lapTarget = qualifying ? QUAL_LAPS : this.laps;
    this.raceTime += dt;
    for (const r of this.racers) if (!r.done) stepRacer(r, dt, lapTarget);
    updateOvertaking(this.racers, dt);
    resolveJostles(this.racers, (r) => this.isOwned(r));
    for (const r of this.racers) {
      if (r.done) continue;
      if (r.lap > r.prevLap) {
        const lt = this.raceTime - r.lapStart;
        r.lapStart = this.raceTime;
        r.prevLap = r.lap;
        if (lt < (r.bestLap ?? Infinity)) r.bestLap = lt;
      }
      if (r.lap >= lapTarget) { r.done = true; r.boosting = false; this.finishOrder.push(r); }
    }
    const needed = qualifying ? this.racers.length : Math.min(FINISH_PLACES, this.racers.length);
    if (this.finishOrder.length >= needed) {
      this.running = false;
      if (qualifying) this.finishQual();
      else this.finishRace();
      return true;
    }
    return false;
  }

  private rankField(): Racer[] {
    const rest = this.racers
      .filter((r) => !r.done)
      .map((r) => ({ r, prog: r.lap * (r.line ? r.line.length : 1) + r.s }))
      .sort((a, b) => b.prog - a.prog)
      .map((e) => e.r);
    return this.finishOrder.concat(rest);
  }

  private calibrateOpp(refPet: Racer, opp: Racer[]): void {
    const pace = (r: Racer) => r.params.maxSpeed * (0.6 + r.stats.turning * 0.002 + r.stats.vision * 0.0015);
    const refLap = isFinite(refPet.bestLap) ? refPet.bestLap : this.track!.length / 200;
    const refPace = pace(refPet);
    for (const o of opp) o.bestLap = refLap * (refPace / pace(o)) * (0.95 + Math.random() * 0.1);
  }
  // Odds-against from qualifying times (faster -> shorter odds).
  private assignOdds(field: Racer[]): void {
    const w = field.map((r) => Math.pow(1 / Math.max(0.01, r.bestLap), 3));
    const sum = w.reduce((a, b) => a + b, 0) || 1;
    field.forEach((r, i) => {
      const p = Math.max(0.0001, w[i] / sum);
      r.odds = Math.max(1.3, Math.min(50, (1 - p) / p));
    });
  }

  // All eligible pets have qualified — record times, estimate rivals, let you pick + bet.
  private finishQual(): void {
    const ranked = this.racers.slice().sort((a, b) => (a.bestLap ?? Infinity) - (b.bestLap ?? Infinity));
    this.qualRows = ranked.map((p) => ({ pet: p, bestLap: p.bestLap, start: 0 }));
    this.entries = ranked
      .slice(0, MAX_ENTRIES)
      .map((p) => this.stable.findIndex((s) => s && s.kind === "pet" && s.pet === p));
    this.calibrateOpp(ranked[0], this.opponents);
    this.assignOdds(ranked.concat(this.opponents));
    this.phase = "pick";
  }

  // After picking, build the actual race field (entries + NPCs) and reverse grid.
  startRaceFromPick(): void {
    if (this.phase !== "pick") return;
    const pets = this.racingEntries();
    if (pets.length === 0) return;
    this.enteredPets = pets;
    const opp = this.usedOpponents();
    const ref = pets.reduce((b, p) => (p.bestLap < b.bestLap ? p : b), pets[0]);
    this.calibrateOpp(ref, opp);
    const field = pets.concat(opp);
    this.purse = Math.round(
      computePurse(field.map((r) => r.bestLap), this.currentRace()!.purseBase, this.track!.length) * this.purseMult()
    );
    const regen = this.regenBonus();
    if (regen) for (const p of this.enteredPets) p.params.regen += regen; // relic: stamina regen
    field.sort((a, b) => (a.bestLap ?? Infinity) - (b.bestLap ?? Infinity));
    field.reverse(); // worst on pole
    this.racers = field;
    for (const r of this.racers) r.line = buildRacingLine(this.track!, r.params.visionFrac);
    this.assignOdds(this.racers);
    this.resetField();
    this.qualRows = this.enteredPets
      .map((p) => ({ pet: p, bestLap: p.bestLap, start: this.racers.indexOf(p) + 1 }))
      .sort((a, b) => a.bestLap - b.bestLap);
    this.phase = "race";
    this.running = true;
  }

  // Watch a race you didn't enter — run the rivals so a bet can resolve.
  spectateRace(): void {
    if (this.phase !== "select" || !this.currentRace()) return;
    if (!this.track || !this.opponents.length) this.prepRaceCard();
    if (!this.track) return;
    this.isLicensing = false;
    this.spectating = true;
    this.enteredPets = [];
    this.purse = 0;
    const field = this.opponents.slice(0, FIELD_SIZE);
    field.sort((a, b) => (a.bestLap ?? Infinity) - (b.bestLap ?? Infinity));
    field.reverse(); // worst on pole
    this.racers = field;
    for (const r of this.racers) r.line = buildRacingLine(this.track!, r.params.visionFrac);
    this.assignOdds(this.racers);
    this.resetField();
    this.phase = "race";
    this.running = true;
  }

  // ---------- betting (a slip of win / place / show bets, any stake) ----------
  placeBet(rivalIdx: number, amount: number, type: "win" | "place" | "show" = "win"): string {
    if (this.phase !== "pick" && this.phase !== "select") return "";
    const r = this.bettableRivals()[rivalIdx];
    if (!r) return "";
    amount = Math.max(1, Math.floor(amount || 0));
    if (amount > this.money) return "Not enough cash to bet.";
    this.money -= amount; // staked; added to the slip
    this.bets.push({ racer: r, amount, odds: r.odds, type });
    return `Added $${amount} ${type.toUpperCase()} on ${r.given} (${r.odds.toFixed(1)}:1).`;
  }
  removeBet(i: number): void {
    const b = this.bets[i];
    if (!b) return;
    this.money += b.amount; // refund
    this.bets.splice(i, 1);
  }
  refundBets(): void {
    for (const b of this.bets) this.money += b.amount;
    this.bets = [];
  }
  betStaked(): number { return this.bets.reduce((s, b) => s + b.amount, 0); }
  hasBet(r: Racer): boolean { return this.bets.some((b) => b.racer === r); }
  // Payout multiplier on the odds: safer bets pay less.
  static betFactor(type: "win" | "place" | "show"): number {
    return type === "win" ? 1 : type === "place" ? 0.45 : 0.3;
  }
  static betPlaces(type: "win" | "place" | "show"): number {
    return type === "win" ? 1 : type === "place" ? 2 : 3;
  }

  // Fast-forward the active sim (qual or race) to completion, no animation.
  private simToEnd(): void {
    let guard = 0;
    while (this.running && guard++ < 200000) this.tick(0.05);
  }
  // Skip to the finish of a race/qualifying that's already underway.
  simFinish(): void {
    if (this.running) this.simToEnd();
  }
  // One-shot: enter, qualify, auto-keep the default picks, and race to result.
  simRace(): void {
    if (this.phase === "select") {
      if (!this.currentRace() || !this.canEnter()) return;
      this.enterRace();
      this.simToEnd(); // qualifying -> pick
    }
    if (this.phase === "pick") {
      this.startRaceFromPick();
      this.simToEnd(); // race -> result
    }
  }

  private finishRace(): void {
    const ranked = this.rankField();
    const field = this.racers.length;
    const racedDay = this.day;

    // Win/place/show purse + a separate odds pool split among the top finishers
    // weighted by their odds (a long-shot that runs well takes a bigger slice).
    // The payout is computed for EVERY position; you collect it for your pets.
    const oddsPool = Math.round(this.purse * ODDS_POOL_FRAC);
    const topN = Math.min(ODDS_POOL_PLACES, ranked.length);
    const sumOdds = ranked.slice(0, topN).reduce((a, r) => a + (r.odds || 1), 0) || 1;

    let earned = 0;
    const rows: ResultRow[] = ranked.map((r, i) => {
      const main = Math.round(this.purse * (PURSE_SPLIT[i] ?? 0));
      const oddsShare = i < topN ? Math.round(oddsPool * ((r.odds || 1) / sumOdds)) : 0;
      const prize = main + oddsShare;
      const mine = this.isOwned(r);
      if (mine) earned += prize;
      return { racer: r, pos: i + 1, odds: r.odds || 0, main, oddsShare, prize, mine };
    });
    this.money += earned;

    // Resolve every bet on the slip.
    this.betResult = "";
    if (this.bets.length) {
      let staked = 0;
      let returned = 0;
      let hits = 0;
      for (const b of this.bets) {
        staked += b.amount;
        const pos = ranked.indexOf(b.racer) + 1;
        if (pos >= 1 && pos <= Game.betPlaces(b.type)) {
          const won = Math.round(b.amount * b.odds * Game.betFactor(b.type) * this.betMult()) + b.amount;
          returned += won;
          hits++;
        }
      }
      this.money += returned;
      const net = returned - staked;
      this.betResult = `🎰 Bet slip: ${hits}/${this.bets.length} hit — staked $${staked}, returned $${returned} (${net >= 0 ? "+" : "−"}$${Math.abs(net)}).`;
      this.bets = [];
    }

    // Update form/career + stable standings for ALL field racers.
    ranked.forEach((r, i) => {
      const pos = i + 1;
      r.races.unshift({ pos, field, day: racedDay });
      if (r.races.length > 5) r.races.length = 5;
      r.careerRaces++;
      if (pos === 1) r.wins++;
      if (pos <= 3) r.podiums++;
      r.peakOvr = Math.max(r.peakOvr, r.ovr);
      const st = this.stableStandings[r.stableId];
      if (st) {
        st.races++;
        if (pos === 1) st.wins++;
        if (pos <= 3) st.podiums++;
        st.earnings += rows[i].prize;
      }
    });
    // Headline the result.
    const w = ranked[0];
    const cls = this.currentRace() ? this.classByKey(this.currentRace()!.classKey).label : "";
    const upset = (w.odds || 0) >= 8 ? ` — a ${(w.odds || 0).toFixed(0)}:1 upset!` : ".";
    this.addNews(`🏁 ${this.stableEmoji(w.stableId)} ${this.stableName(w.stableId)}'s ${w.given} wins the ${cls} race${upset}`, "race");

    // XP + tiredness + earnings for the player's pets.
    for (const p of this.enteredPets) {
      const pos = ranked.indexOf(p) + 1;
      const perf = field > 1 ? 1 - (pos - 1) / (field - 1) : 1;
      const before: Partial<Record<StatKey, number>> = {};
      for (const k of STAT_KEYS) before[k] = p.stats[k];
      raceXp(p, racedDay, perf, this.growthMult());
      p.lastGain = {};
      for (const k of STAT_KEYS) p.lastGain[k] = p.stats[k] - (before[k] as number);
      p.racedToday = true;
      p.tired = restRaces(p.stats.stamina);
      p.earnings += rows[pos - 1].prize;
      this.noteOvr(p.ovr); // growth can raise the auction ceiling
    }

    let promo = "";
    if (this.isLicensing) {
      const won = this.isOwned(ranked[0]); // must WIN
      const myBest = this.enteredPets.length ? Math.min(...this.enteredPets.map((p) => ranked.indexOf(p) + 1)) : 0;
      if (this.atTopClass()) {
        // Elite Championship — the run's victory condition.
        if (won) {
          const champ = ranked[0];
          this.runOutcome = "champion";
          this.runChampion = `${champ.emoji} ${champ.given}`;
          this.runOver = true;
          this.meta.wins++;
          if (this.stableStandings[0]) this.stableStandings[0].titles++;
          this.addFounder(champ); // re-foundable bloodline
          this.inductHof(champ); // straight to the permanent Hall of Fame
          promo = ` 🏆 CHAMPIONS! ${champ.given} wins the Elite Championship!`;
          this.addNews(`🏆 ${this.stableEmoji(0)} ${this.stableName(0)} are crowned ELITE CHAMPIONS behind ${champ.given}!`, "you");
        } else {
          promo = ` Championship: you ran P${myBest} — win it to claim the title.`;
        }
      } else if (won) {
        this.licenseClass++;
        promo = ` 🏆 Won the licensing race — licensed up to ${this.classDef().label}!`;
        this.addNews(`📈 ${this.stableEmoji(0)} ${this.stableName(0)} earns its ${this.classDef().label} license.`, "you");
        this.offerRelicDraft(); // a relic for clearing a tier
      } else {
        promo = ` Licensing: you ran P${myBest} — must finish 1st to license up. Try again next Sunday.`;
      }
    }

    this.lastEarned = earned;
    this.lastPromo = promo;
    this.resultRows = rows;
    this.message = this.spectating ? this.betResult || "Watched the race." : `Earned $${earned}.${promo}`;
    this.phase = "result";
  }

  // Race finished — mark it run and return to the day's race menu.
  continueDay(): void {
    if (this.phase !== "result") return;
    const r = this.currentRace();
    if (r) r.done = true;
    this.selectedRace = -1;
    this.prepSelect();
  }
  // From a race card: go back to the menu (without running it).
  skipRace(): string {
    if (this.phase !== "select") return "";
    this.deselectRace();
    return "";
  }
  endDayAction(): void {
    if (this.phase !== "select" || this.selectedRace >= 0) return;
    this.endDay();
    this.prepSelect();
  }

  private endDay(): void {
    this.day++;
    this.selectedRace = -1;
    this.previewWeekday = -1;
    if (isSunday(this.day)) {
      this.money -= this.weeklyUpkeep();
      if (this.money < 0) { this.runOutcome = "bankrupt"; this.runOver = true; } // couldn't make payroll
    }
    if (weekdayIndex(this.day) === 0) {
      this.week++;
      this.generateWeek();
      this.simWorldWeek(); // the rest of the circuit races & breeds this week too
      if (Math.random() < 0.6) this.rollAmbientNews(); // weekly world flavor
    }
    this.stable.forEach((s, idx) => {
      if (!s) return;
      if (s.kind === "pet") {
        s.pet.bredToday = false;
        s.pet.racedToday = false;
        if (s.pet.tired > 0) s.pet.tired -= 1;
        if (ageTick(s.pet, this.day) === "Dead") {
          this.addNews(`🪦 ${this.stableEmoji(0)} ${s.pet.given} passes on, into the Hall of Fame.`, "you");
          this.inductHof(s.pet);
          this.stable[idx] = null;
        }
      } else if (this.day >= s.egg.hatchDay) {
        birthPet(s.egg.pet, this.day, s.egg.startFrac, s.egg.legacy);
        this.addNews(`🐣 ${this.stableEmoji(0)} ${this.stableName(0)}'s foal ${s.egg.pet.given} hatches (OVR ${s.egg.pet.ovr}).`, "you");
        this.stable[idx] = { kind: "pet", pet: s.egg.pet };
      }
    });
    this.refreshShop();
  }

  // ---------- action button ----------
  actionLabel(): string {
    switch (this.phase) {
      case "select": {
        const cur = this.currentRace();
        if (!cur) return `End day → Day ${this.day + 1}`;
        return cur.fee > 0 ? `Enter race ($${cur.fee})` : "Run licensing (free)";
      }
      case "qual": return "Qualifying…";
      case "pick": return this.racingEntries().length ? "Start race" : "Pick a racer";
      case "race": return "Racing…";
      case "result": return this.racesLeft() > 0 ? "Back to races" : "Continue";
    }
  }
  phaseLabelText(): string {
    switch (this.phase) {
      case "select": {
        const cur = this.currentRace();
        return cur ? `${this.classByKey(cur.classKey).label} race` : `${this.racesLeft()} race${this.racesLeft() === 1 ? "" : "s"} today`;
      }
      case "qual": return "Qualifying";
      case "pick": return "Pick entries";
      case "race": return `Racing · ${this.laps} laps`;
      case "result": return "Race over";
    }
  }
  actionDisabled(): boolean {
    if (this.phase === "select") return this.currentRace() ? !this.canEnter() : false;
    if (this.phase === "qual" || this.phase === "race") return true;
    if (this.phase === "pick") return this.racingEntries().length === 0;
    return false;
  }
  // Show a "back" control whenever a race card is open.
  canSkip(): boolean {
    return this.phase === "select" && this.selectedRace >= 0;
  }
  doAction(): void {
    switch (this.phase) {
      case "select":
        if (this.currentRace()) this.message = this.enterRace();
        else this.endDayAction();
        break;
      case "pick": this.startRaceFromPick(); break;
      case "result": this.continueDay(); break;
    }
  }

  // ---------- economy ----------
  nextStallCost(): number { return stallCost(this.stable.length - BASE_STALLS); }
  atMaxStalls(): boolean { return this.stable.length >= MAX_STALLS; }
  maxStalls(): number { return MAX_STALLS; }
  unlockStall(): string {
    if (this.meetLocked()) return "";
    if (this.atMaxStalls()) return `Max ${MAX_STALLS} stalls — can't unlock more.`;
    const cost = this.nextStallCost();
    if (this.money < cost) return "Not enough money.";
    this.money -= cost;
    this.stable.push(null);
    return `Unlocked a stall for $${cost}.`;
  }
  stallSaleValue(): number {
    const bought = this.stable.length - BASE_STALLS;
    return bought > 0 ? Math.round(stallCost(bought - 1) * 0.5) : 50;
  }
  sellStall(idx: number): string {
    if (this.meetLocked()) return "Can't sell during a race.";
    if (this.stable.length <= 1) return "You need at least one stall.";
    const had = this.stable[idx];
    const v = this.stallSaleValue();
    this.money += v;
    this.stable.splice(idx, 1);
    this.entries = this.entries.filter((e) => e !== idx).map((e) => (e > idx ? e - 1 : e));
    return `Sold a stall for $${v}${had ? " — lost the critter" : ""}.`;
  }
  // Stud rights fee for a studbook rival (the price stored on the shop item).
  studFee(shopIdx: number): number { return this.shop[shopIdx]?.price ?? 0; }
  // Free a stall (discard an egg, or release a pet you don't want to sell).
  releaseStall(idx: number): string {
    if (this.meetLocked()) return "Can't do that during a race.";
    const s = this.stable[idx];
    if (!s) return "";
    const what = s.kind === "pet" ? s.pet.given : "the egg";
    this.stable[idx] = null;
    const at = this.entries.indexOf(idx);
    if (at >= 0) this.entries.splice(at, 1);
    return `Released ${what}.`;
  }
  sellCritter(idx: number): string {
    if (this.meetLocked()) return "Can't sell during a race.";
    const s = this.stable[idx];
    if (!s) return "";
    const pet = s.kind === "pet" ? s.pet : s.egg.pet;
    const v = sellValue(pet);
    this.money += v;
    this.stable[idx] = null;
    const at = this.entries.indexOf(idx);
    if (at >= 0) this.entries.splice(at, 1);
    return `Sold ${pet.given} for $${v}.`;
  }
  // Parent A is always one of your pets (stall index). Parent B is encoded:
  // "p<idx>" = another of your pets, "r<shopIdx>" = a studbook rival (you pay
  // breeding rights — you never own the rival, just use its genes).
  doBreed(aIdx: number, bRef: string): string {
    if (this.meetLocked()) return "Can't breed during a race.";
    const sa = this.stable[aIdx];
    if (!sa || sa.kind !== "pet") return "Pick one of your pets as Parent A.";
    const a = sa.pet;
    let b: Racer;
    let rights = 0;
    let external = false;
    if (bRef.startsWith("r")) {
      if (this.doctrine.noBuying) return `${this.doctrine.name}: homegrown only — no outside studs.`;
      const item = this.shop[parseInt(bRef.slice(1), 10)];
      if (!item) return "That stud isn't available.";
      b = item.pet;
      rights = item.price;
      external = true;
    } else {
      const sb = this.stable[parseInt(bRef.slice(1), 10)];
      if (!sb || sb.kind !== "pet") return "Pick a second parent.";
      b = sb.pet;
    }
    if (a === b) return "Pick two different parents.";
    if (a.bredToday || (!external && b.bredToday)) return "A parent is tired out — bred already today.";
    if (!canBreed(a, b)) return "Those two can't breed (need different sexes).";
    const fee = this.breedFee() + rights;
    if (this.money < fee) return `That pairing costs $${fee}.`;
    const stall = this.emptyStall();
    if (stall < 0) return "Stable full — free or unlock a stall.";
    this.money -= fee;
    const { child, recipe } = breed(a, b);
    child.stableId = 0; // the foal is yours
    a.bredToday = true;
    if (!external) b.bredToday = true; // an outside stud isn't tired by your breeding
    this.register(child);
    // Legacy: a foal inherits ~half its parents' CURRENT stats as a head-start.
    const legMult = LEGACY_FRAC * this.legacyMult();
    const legacy: Partial<Stats> = {};
    let legTotal = 0;
    for (const k of STAT_KEYS) {
      const v = Math.round(((a.stats[k] + b.stats[k]) / 2) * legMult);
      legacy[k] = v;
      legTotal += v;
    }
    const eggDays = this.doctrine.eggDays;
    this.stable[stall] = { kind: "egg", egg: makeEgg(child, this.day, this.birthFrac(), eggDays, legacy) };
    this.breedReveal = {
      childGiven: child.given, childEmoji: child.emoji, childColor: child.color,
      parentA: { given: a.given, emoji: a.emoji, color: a.color },
      parentB: { given: b.given, emoji: b.emoji, color: b.color },
      recipe, legacy: legTotal, hatchDay: this.day + eggDays,
    };
    const partner = external ? `${b.given} (stud rights $${rights})` : b.given;
    this.addNews(`🥚 ${this.stableName(0)} pairs ${a.given} × ${partner} — a foal is on the way.`, "you");
    return `Egg laid: ${child.given} ($${fee}) — hatches Day ${this.day + eggDays}.`;
  }
  closeBreedReveal(): void { this.breedReveal = null; }
  putDown(idx: number): string {
    if (this.meetLocked()) return "Can't release during a race.";
    this.stable[idx] = null;
    const at = this.entries.indexOf(idx);
    if (at >= 0) this.entries.splice(at, 1);
    return "";
  }

  // ---------- save / load ----------
  toSave(): unknown {
    const cp = (p: Racer) => {
      const o = { ...p } as Record<string, unknown>;
      o.line = null;
      delete o.params;
      return o;
    };
    const cs = (s: Stall) =>
      !s ? null : s.kind === "pet" ? { kind: "pet", pet: cp(s.pet) } : { kind: "egg", egg: { ...s.egg, pet: cp(s.egg.pet) } };
    return {
      v: 1,
      day: this.day, week: this.week, money: this.money, bestOvr: this.bestOvr,
      licenseClass: this.licenseClass, doctrine: this.doctrine.key, relics: this.relics.map((r) => r.key),
      stable: this.stable.map(cs),
      rivals: this.rivals.map(cp),
      shop: this.shop.map((it) => ({ price: it.price, potential: it.potential, petId: it.pet.id })),
      schedule: this.schedule,
      lineage: this.lineage,
      stableStandings: this.stableStandings,
      news: this.news,
      nextId: peekNextId(),
    };
  }

  loadSave(data: unknown): boolean {
    try {
      const d = data as any;
      if (!d || !d.stable) return false;
      const rp = (p: any): Racer => {
        p.params = deriveParams(p.stats);
        p.line = null;
        return p as Racer;
      };
      this.day = d.day; this.week = d.week; this.money = d.money;
      this.licenseClass = d.licenseClass; this.selectedRace = -1;
      this.doctrine = findDoctrine(d.doctrine); this.choosingDoctrine = false;
      this.relics = ((d.relics as string[]) || []).map(findRelic).filter((r): r is Relic => !!r);
      this.choosingRelic = false; this.relicChoices = []; this.choosingFounder = false;
      this.stable = (d.stable as any[]).map((s) =>
        !s ? null : s.kind === "pet" ? { kind: "pet", pet: rp(s.pet) } : { kind: "egg", egg: { ...s.egg, pet: rp(s.egg.pet) } }
      );
      this.bestOvr = d.bestOvr || 0;
      for (const s of this.stable) if (s && s.kind === "pet") this.noteOvr(s.pet.peakOvr); // backfill old saves
      this.rivals = (d.rivals as any[] | undefined)?.map(rp) ?? [];
      if (!this.rivals.length) this.makeRivals();
      const byId: Record<number, Racer> = {};
      for (const r of this.rivals) byId[r.id] = r;
      this.shop = ((d.shop as any[]) || [])
        .map((it) => (byId[it.petId] ? { pet: byId[it.petId], price: it.price, potential: it.potential } : null))
        .filter((x): x is { pet: Racer; price: number; potential: number } => !!x);
      if (!this.shop.length) this.refreshShop();
      this.schedule = d.schedule;
      this.lineage = d.lineage || {};
      this.stableStandings = (d.stableStandings as StableStanding[]) || this.freshStandings();
      this.news = (d.news as NewsItem[]) || [];
      if (d.nextId) setNextId(d.nextId);
      this.prepSelect();
      return true;
    } catch {
      return false;
    }
  }
}
