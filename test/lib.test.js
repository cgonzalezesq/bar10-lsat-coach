import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuestion } from "../extension/lib/parser.js";
import { classifyStem } from "../extension/lib/classifier.js";
import { nextReview, dueItems, LADDER_DAYS } from "../extension/lib/srs.js";
import { dnaStats } from "../extension/lib/dna.js";
import { demoGrade, demoHint, verdictFor } from "../extension/lib/demo.js";

// An original practice item written for these tests (not from any LSAT).
const SAMPLE = `Every bakery on Elm Street that opened before 2020 still uses a wood oven. Rosa's Bakery is on Elm Street and still uses a wood oven. Therefore, Rosa's Bakery opened before 2020.
The reasoning in the argument is most vulnerable to criticism on the grounds that the argument
(A) relies on a source that has a reason to exaggerate
(B) takes a condition sufficient for using a wood oven to be one that is necessary for it
(C) treats a necessary condition as if it were sufficient
(D) generalizes from too small a sample of bakeries
(E) fails to consider bakeries on other streets`;

test("parser splits stimulus, stem and five choices", () => {
  const q = parseQuestion(SAMPLE);
  assert.equal(q.complete, true);
  assert.match(q.stimulus, /^Every bakery/);
  assert.match(q.stem, /most vulnerable to criticism/);
  assert.deepEqual(Object.keys(q.choices), ["A", "B", "C", "D", "E"]);
  assert.match(q.choices.C, /^treats a necessary condition/);
  assert.match(q.choices.E, /other streets$/);
});

test("parser handles one pasted block with A. style choices", () => {
  const block = "Most cats sleep a lot. Tom is a cat. Which one of the following must be true? A. Tom sleeps. B. Tom eats. C. Tom is old. D. Tom is young. E. None";
  const q = parseQuestion(block.replace(/ ([B-E])\. /g, "\n$1. ").replace(" A. ", "\nA. "));
  assert.equal(Object.keys(q.choices).length, 5);
  assert.match(q.stem, /must be true\?$/);
  assert.match(q.stimulus, /Tom is a cat\.$/);
});

test("parser keeps stimulus parentheticals out of the choices", () => {
  const q = parseQuestion(`A study (A) of 40 towns found more parks meant less crime.\nWhich one of the following, if true, most weakens the argument?\n(A) one\n(B) two\n(C) three\n(D) four\n(E) five`);
  assert.equal(q.complete, true);
  assert.match(q.stimulus, /study \(A\) of 40 towns/);
  assert.equal(q.choices.A, "one");
});

test("parser marks an incomplete paste", () => {
  const q = parseQuestion("Just a stimulus with no question.");
  assert.equal(q.complete, false);
  assert.equal(q.stem, "");
});

test("classifier names common Logical Reasoning types", () => {
  const cases = {
    "Which one of the following, if true, most seriously weakens the argument?": "weaken",
    "Which one of the following, if true, most strengthens the argument?": "strengthen",
    "The argument relies on which one of the following assumptions?": "necessary_assumption",
    "The conclusion follows logically if which one of the following is assumed?": "sufficient_assumption",
    "The reasoning in the argument is flawed because the argument": "flaw",
    "If the statements above are true, which one of the following must also be true?": "must_be_true",
    "Which one of the following most accurately expresses the main conclusion of the argument?": "main_point",
    "Which one of the following, if true, most helps to resolve the apparent discrepancy described above?": "resolve",
    "Which one of the following arguments is most similar in its pattern of reasoning to the argument above?": "parallel",
  };
  for (const [stem, id] of Object.entries(cases)) assert.equal(classifyStem(stem).id, id, stem);
  assert.equal(classifyStem("").id, "unknown");
});

test("review ladder runs 1, 3, 7, 14, 30 days then monthly, and a miss resets", () => {
  const DAY = 86_400_000;
  let item = { id: "x" };
  const gaps = [];
  for (let i = 0; i < 7; i++) {
    item = nextReview(item, i === 0 ? "missed" : "solid", 0);
    gaps.push(item.due / DAY);
  }
  assert.deepEqual(gaps, [1, 3, 7, 14, 30, 30, 30]);
  assert.deepEqual(LADDER_DAYS, [1, 3, 7, 14, 30]);
  assert.equal(nextReview(item, "missed", 0).due / DAY, 1);
  assert.equal(nextReview({ step: 2 }, "shaky", 0).due / DAY, 7);
  assert.equal(dueItems([{ due: 5 }, { due: 1 }, { due: 99 }], 10).map((i) => i.due).join(), "1,5");
});

test("Mistake DNA stats count and sort tags", () => {
  assert.deepEqual(dnaStats([{ dna: "Too Strong" }, { dna: "Outside Scope" }, { dna: "Too Strong" }, {}]), [
    ["Too Strong", 2],
    ["Outside Scope", 1],
  ]);
});

test("practice mode gives hints and a 4 x 25 checklist score", () => {
  assert.ok(demoHint("weaken", 0).length > 10);
  assert.equal(demoHint("weaken", 9), demoHint("weaken", 2));
  assert.ok(demoHint("nope", 0));
  const g = demoGrade({
    work: {
      conclusion: "Rosa's Bakery opened before 2020",
      prediction: "The author confuses the necessary and sufficient conditions",
      pick: "C",
      why: "Using a wood oven is necessary, not sufficient, for being an old bakery",
      eliminations: { A: "no source in this argument", B: "backwards description of the oven", D: "no sample is used here", E: "other streets are irrelevant here" },
    },
    officialAnswer: "C",
  });
  assert.equal(Object.keys(g.scores).length, 4);
  for (const v of Object.values(g.scores)) assert.ok(v >= 0 && v <= 25);
  assert.equal(g.total, Object.values(g.scores).reduce((a, b) => a + b, 0));
  assert.equal(g.correct, true);
  assert.equal(g.verdict, "LOCKED");
  assert.equal(demoGrade({ work: { pick: "A" }, officialAnswer: "C" }).verdict, "UNLOCKED");
  assert.equal(verdictFor(85), "LOCKED");
  assert.equal(verdictFor(84), "PARTIAL");
  assert.equal(verdictFor(59), "UNLOCKED");
});
