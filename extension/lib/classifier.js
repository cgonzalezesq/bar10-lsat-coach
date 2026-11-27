// Names the Logical Reasoning question type from its stem. LR only:
// Logic Games are no longer on the LSAT and are deliberately not covered.

export const TYPES = {
  must_be_true: { label: "Must Be True", method: "Use only the premises. The right answer cannot be false if they are true." },
  most_strongly_supported: { label: "Most Strongly Supported", method: "Pick the answer the facts back best. Softer than Must Be True, still no outside claims." },
  main_point: { label: "Main Point", method: "Find the claim everything else supports. Test it with 'why?' and 'because'." },
  necessary_assumption: { label: "Necessary Assumption", method: "Find the gap, then negate each answer. The right one wrecks the argument when negated." },
  sufficient_assumption: { label: "Sufficient Assumption", method: "Bridge premise to conclusion so the conclusion is guaranteed. Diagram the gap." },
  flaw: { label: "Flaw", method: "Name the mistake in general terms before you read the answers." },
  weaken: { label: "Weaken", method: "Attack the link between evidence and conclusion, not the premises themselves." },
  strengthen: { label: "Strengthen", method: "Shore up the gap. Rule out the alternative explanation." },
  resolve: { label: "Explain / Resolve", method: "Both facts are true. Find what lets them sit together." },
  evaluate: { label: "Evaluate", method: "Ask the YES/NO test: does each answer, either way, change the argument's strength?" },
  parallel: { label: "Parallel Reasoning", method: "Abstract the structure (A, B, conclusion type), then match it." },
  parallel_flaw: { label: "Parallel Flaw", method: "Name the flaw first, then find the answer that commits the same one." },
  principle_apply: { label: "Principle (Apply)", method: "Treat the principle as a rule. Find the case that triggers it exactly." },
  principle_justify: { label: "Principle (Justify)", method: "Find the rule that, if true, makes the conclusion follow. A Strengthen in disguise." },
  method: { label: "Method of Reasoning", method: "Describe what the author does, step by step, in abstract words." },
  role: { label: "Role of a Statement", method: "Locate the statement: premise, conclusion, intermediate conclusion or context." },
  point_at_issue: { label: "Point at Issue", method: "Both speakers must take a stance on the answer, and disagree about it." },
  unknown: { label: "Unclassified", method: "Read the stem again: what exactly is it asking you to do?" },
};

// Order matters: more specific patterns first.
const RULES = [
  ["parallel_flaw", /(flawed|questionable) (pattern of )?reasoning (in which one of the following )?(is )?most (closely )?(parallel|similar)|most similar to the flawed|exhibits a flawed pattern/i],
  ["parallel", /(most )?(closely )?parallel|most similar (in its|to the) (pattern of )?reasoning|pattern of reasoning .* most similar/i],
  ["point_at_issue", /(disagree|committed to disagreeing|point at issue|at issue between)/i],
  ["role", /(role played|plays which one of the following roles|figures in the argument|functions in the argument)/i],
  ["method", /(proceeds by|method of (reasoning|argument)|argumentative (strategy|technique)|responds to .* by|does which one of the following)/i],
  ["principle_justify", /principle.*(justif|helps? to justify|most supports|underlies)|justify the (reasoning|conclusion)/i],
  ["principle_apply", /(conforms|illustrates|in accordance with) .*principle|principle .*(illustrated|conforms)/i],
  ["sufficient_assumption", /(if assumed|allows the conclusion to be properly (drawn|inferred)|conclusion (above )?follows logically if)/i],
  ["necessary_assumption", /(assumption (on which|required|that the argument requires)|argument (relies|depends) on|requires the assumption|is (an )?assumption)/i],
  ["flaw", /(flaw|vulnerable to (criticism|the criticism)|questionable because|error(s)? (of|in) reasoning|reasoning is (most )?(vulnerable|flawed))/i],
  ["evaluate", /(most (useful|helpful|relevant) to (know|determine|evaluate)|evaluat(e|ing) the argument)/i],
  ["resolve", /(resolve|reconcile|explain|paradox|discrepancy|conflict|apparent)/i],
  ["weaken", /(weaken|undermine|cast(s)? (the most )?doubt|calls? into question|counter|argues? against)/i],
  ["strengthen", /(strengthen|support(s)? the (argument|conclusion|claim)|most justif)/i],
  ["main_point", /(main (point|conclusion)|overall conclusion|expresses the conclusion)/i],
  ["most_strongly_supported", /(most strongly supported|most supported|provide(s)? the most support for|most reasonably (be )?(drawn|concluded|inferred))/i],
  ["must_be_true", /(must (also )?be true|can be properly (inferred|concluded)|follows logically|could be true except|must be false)/i],
];

export function classifyStem(stem) {
  const s = String(stem || "");
  for (const [id, re] of RULES) if (re.test(s)) return { id, ...TYPES[id] };
  return { id: "unknown", ...TYPES.unknown };
}
