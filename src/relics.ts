// Run-scoped boons drafted at milestones (one per license-up). They stack on
// top of the doctrine. Multiplier fields compound; flat fields add; grant*
// fields fire once, the moment the relic is acquired.

export interface Relic {
  key: string;
  name: string;
  emoji: string;
  desc: string;
  // passive modifiers
  growthMult?: number;
  purseMult?: number;
  betPayoutMult?: number;
  upkeepMult?: number;
  legacyMult?: number; // multiplies the legacy head-start bred foals inherit
  staminaRegen?: number; // extra boost regen for your racers
  birthFracBonus?: number; // newborns start this much closer to potential
  // one-time grants on acquire
  grantCash?: number;
  grantStall?: boolean;
}

export const RELICS: Relic[] = [
  { key: "horseshoe", name: "Lucky Horseshoe", emoji: "🍀", desc: "+2 stamina regen to your racers.", staminaRegen: 2 },
  { key: "prepotency", name: "Prepotency", emoji: "🧬", desc: "Bred foals inherit +50% more legacy from their parents.", legacyMult: 1.5 },
  { key: "sponsor", name: "Sponsor Deal", emoji: "💰", desc: "+20% race purses.", purseMult: 1.2 },
  { key: "trainer", name: "Master Trainer", emoji: "🏋️", desc: "+25% stat growth from racing.", growthMult: 1.25 },
  { key: "insider", name: "Insider Tip", emoji: "🎯", desc: "Winning bets pay +40%.", betPayoutMult: 1.4 },
  { key: "taxbreak", name: "Tax Break", emoji: "📉", desc: "−30% weekly upkeep.", upkeepMult: 0.7 },
  { key: "vigor", name: "Hybrid Vigor", emoji: "🧬", desc: "Newborns hatch +15% closer to potential.", birthFracBonus: 0.15 },
  { key: "warchest", name: "War Chest", emoji: "💵", desc: "Instantly gain $800.", grantCash: 800 },
  { key: "endowment", name: "Endowment", emoji: "🏟️", desc: "Instantly unlock a free stall.", grantStall: true },
];

export function findRelic(key: string): Relic | undefined {
  return RELICS.find((r) => r.key === key);
}
