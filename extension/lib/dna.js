// Bar10 Mistake DNA: the wrong-answer tags students are profiled on.
export const DNA_TAGS = {
  "Too Strong": "The answer claims more than the premises can carry (most becomes all, some becomes most).",
  "Reversal Error": "It flips a conditional or a 'most A are B' into its converse.",
  "Outside Scope": "It brings in something the stimulus never addressed.",
  "Scope Creep": "It stretches a claim about one group or situation to a wider one.",
  "Comparison Flaw": "It compares things the stimulus never ranked or measured against each other.",
  "Too Weak": "It may be true, but it does not do the job the stem asks for.",
};

export function dnaStats(items) {
  const counts = {};
  for (const i of items) if (i.dna) counts[i.dna] = (counts[i.dna] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}
