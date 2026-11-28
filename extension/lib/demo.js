// Offline practice mode: Bar10 Socratic question stacks and a checklist grade.
// Used when the Bar10 Coach API is not set up or cannot be reached.
// It is labeled in the panel as practice mode, not AI coaching.

const COMMON = [
  "What exactly is the author trying to prove? Say it in one sentence.",
  "What evidence is offered for that, and what does the author take for granted in between?",
  "Before you read the answers again: what would the right answer have to do?",
];

const STACKS = {
  must_be_true: [
    "Which statements can you chain together? Write them as arrows.",
    "Is there an answer that only repeats or combines what you were told, with nothing added?",
    "For your pick: can you imagine every premise true and your answer false? If yes, cut it.",
  ],
  most_strongly_supported: [
    "Which facts carry the most weight in the stimulus?",
    "Which answer stays closest to those facts, with the softest language that still fits?",
    "Is your pick stronger than the evidence (all, never, always)? If so, look again.",
  ],
  necessary_assumption: [
    "Where is the jump between the evidence and the conclusion?",
    "Negate your pick. Does the argument fall apart, or just get a little weaker?",
    "Does your answer need to be true, or would it merely be nice for the author?",
  ],
  sufficient_assumption: [
    "Diagram premise and conclusion. Which new term shows up only in the conclusion?",
    "What single rule would connect them so the conclusion is guaranteed?",
    "Add your pick to the premises. Does the conclusion now have to follow?",
  ],
  flaw: [
    "Describe the mistake in plain words before you look at the answers.",
    "Is it a classic pattern: correlation to cause, part to whole, sufficient versus necessary, attacking the person?",
    "Does your pick describe something the author actually did?",
  ],
  weaken: [
    "What is the conclusion resting on? Name the link, not the facts.",
    "Is there another explanation the author ignored?",
    "If your pick were true, would a reasonable person believe the conclusion less?",
  ],
  strengthen: [
    "What gap would a skeptic poke at?",
    "Which answer closes that gap or rules out the rival explanation?",
    "Does your pick touch the conclusion, or only a side detail?",
  ],
  resolve: [
    "State both facts that seem to clash.",
    "What missing fact would make both of them true at once?",
    "Does your pick explain both sides, or only one?",
  ],
  evaluate: [
    "What is the argument's weakest link?",
    "Answer your pick's question both ways. Does one answer help and the other hurt?",
    "If both answers leave the argument unchanged, cut it.",
  ],
  parallel: [
    "Strip the content: what is the shape of the argument (if A then B; A; so B)?",
    "Does the conclusion's strength (must, probably, some) match?",
    "Map your pick term for term. Does every piece line up?",
  ],
  parallel_flaw: [
    "Name the flaw in the original in abstract terms.",
    "Which answer makes the same error, not just a similar topic?",
    "Check the conclusion type matches too.",
  ],
  main_point: [
    "Which sentence do all the others support?",
    "Put 'because' after your candidate. Do the other sentences follow naturally?",
    "Is your pick the author's claim, or someone else's view the author rejects?",
  ],
  role: [
    "Where does the statement sit: premise, conclusion, sub-conclusion, or background?",
    "Does anything support it? Does it support anything?",
    "Does your pick describe that role, and only that role?",
  ],
  method: [
    "Describe each move the author makes, in order, without the topic.",
    "Which answer describes those moves in the same order?",
    "Is every part of your pick something the author actually did?",
  ],
  principle_apply: [
    "Rewrite the principle as an if-then rule.",
    "Which answer meets the 'if' and reaches the 'then'?",
    "Did your pick trigger the rule, or just talk about the same subject?",
  ],
  principle_justify: [
    "What is the conclusion, and what is the evidence?",
    "Which rule, if true, would force that conclusion from that evidence?",
    "Does your pick cover this case exactly, without needing extra facts?",
  ],
  point_at_issue: [
    "What does each speaker actually commit to?",
    "Which claim does one affirm and the other deny?",
    "Would both speakers have an opinion on your pick? If one is silent, cut it.",
  ],
};

export function demoHint(typeId, n) {
  const stack = STACKS[typeId] || COMMON;
  return stack[Math.min(n, stack.length - 1)];
}

// A checklist grade on the four Retrieval Lock dimensions (25 points each).
export function demoGrade({ work, officialAnswer }) {
  const w = work || {};
  const words = (s) => String(s || "").trim().split(/\s+/).filter(Boolean).length;
  const eliminations = Object.values(w.eliminations || {}).filter((r) => words(r) >= 3).length;

  let accuracy = 0;
  if (officialAnswer && w.pick) accuracy = officialAnswer === w.pick ? 25 : 5;
  else accuracy = words(w.conclusion) >= 5 ? 15 : 5;
  const elimination = Math.min(25, eliminations * 6 + (eliminations === 4 ? 1 : 0));
  const vague = /\b(seems|kind of|sort of|maybe|i think|probably)\b/i;
  const precision = Math.max(0, Math.min(25, (words(w.prediction) >= 6 ? 15 : 5) + (vague.test(`${w.prediction} ${w.why}`) ? 0 : 10)));
  const lock = (words(w.conclusion) >= 5 ? 9 : 0) + (words(w.prediction) >= 5 ? 8 : 0) + (words(w.why) >= 5 ? 8 : 0);

  const scores = { logical_accuracy: accuracy, elimination_reasoning: elimination, precision, retrieval_lock_standard: lock };
  const total = Object.values(scores).reduce((a, b) => a + b, 0);
  const missed = officialAnswer && w.pick && officialAnswer !== w.pick;
  return {
    mode: "practice",
    scores,
    total,
    verdict: verdictFor(total),
    correct: officialAnswer ? !missed : null,
    dna_tag: null,
    feedback: missed
      ? `You picked ${w.pick}; the key says ${officialAnswer}. Write one line on what ${officialAnswer} does that ${w.pick} does not.`
      : "Practice-mode checklist score. Add your access code for a full read of your reasoning.",
    next_question: "What would you tell yourself to look for the next time you see this question type?",
  };
}

export function verdictFor(total) {
  if (total >= 85) return "LOCKED";
  if (total >= 60) return "PARTIAL";
  return "UNLOCKED";
}
