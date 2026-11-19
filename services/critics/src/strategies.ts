import type { SplitWitness } from "../../../shared/types.js";

/** Chien luoc tim phan vi du: chi sinh danh sach ung vien; viec chay nam o runSearch (mot lan goi vm). */
export interface Strategy {
  name: "examples" | "fuzz";
  candidates(): SplitWitness[];
  /** Thu gon phan vi du sau khi tim thay (toi da SHRINK_MAX_STEPS lan chay harness). */
  shrink: boolean;
}

/** Critic A: 5 input chia het co san. Voi ban loi van ra found: false (dung kich ban demo). */
export const EXAMPLE_INPUTS: SplitWitness[] = [
  { total: 100, weights: [1, 1] },
  { total: 100, weights: [1, 3] },
  { total: 100, weights: [2, 2, 4] },
  { total: 100, weights: [1, 4] },
  { total: 100, weights: [5, 5] },
];

export const examplesStrategy: Strategy = {
  name: "examples",
  shrink: false,
  candidates: () => EXAMPLE_INPUTS.map((w) => ({ total: w.total, weights: [...w.weights] })),
};

/** PRNG co seed (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FUZZ_MAX_CANDIDATES = 2000;

/** total 1..1000, 2..5 weights, moi weight 1..10. Thu tu goi PRNG co dinh de lap lai duoc. */
export function fuzzCandidates(seed: number, max: number = FUZZ_MAX_CANDIDATES): SplitWitness[] {
  const rand = mulberry32(seed);
  const out: SplitWitness[] = [];
  for (let i = 0; i < max; i++) {
    const total = 1 + Math.floor(rand() * 1000);
    const n = 2 + Math.floor(rand() * 4);
    const weights = Array.from({ length: n }, () => 1 + Math.floor(rand() * 10));
    out.push({ total, weights });
  }
  return out;
}

export function fuzzStrategy(seed: number): Strategy {
  return { name: "fuzz", shrink: true, candidates: () => fuzzCandidates(seed) };
}

export function getStrategy(name: string, seed: number): Strategy {
  if (name === "examples") return examplesStrategy;
  if (name === "fuzz") return fuzzStrategy(seed);
  throw new Error(`CRITIC_STRATEGY khong hop le: ${name} (examples | fuzz)`);
}
