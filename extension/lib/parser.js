// Splits a pasted or highlighted Logical Reasoning question into its parts:
// stimulus, question stem, and answer choices A to E.

// "(A) text" anywhere, or "A. text" / "A) text" at the start of a line.
const MARKER_RE = /\(([A-E])\)\s*|(?:^|\n)\s*([A-E])[.)]\s+/g;

export function parseQuestion(raw) {
  const text = String(raw || "").replace(/\r/g, "").replace(/[ \t]+/g, " ").trim();
  if (!text) return { stimulus: "", stem: "", choices: {}, complete: false };

  const markers = [];
  for (const m of text.matchAll(MARKER_RE)) {
    const letter = m[1] || m[2];
    const lead = m[0].length - m[0].trimStart().length;
    markers.push({ letter, start: m.index + lead, bodyStart: m.index + m[0].length });
  }

  // Use the last "A" that is followed by B, C... in order (stimuli rarely contain that run).
  let seq = [];
  for (let i = markers.length - 1; i >= 0 && !seq.length; i--) {
    if (markers[i].letter !== "A") continue;
    const run = [markers[i]];
    for (let j = i + 1; j < markers.length; j++) {
      const want = String.fromCharCode(run[run.length - 1].letter.charCodeAt(0) + 1);
      if (markers[j].letter === want) run.push(markers[j]);
    }
    if (run.length >= 2) seq = run;
  }

  const choices = {};
  let before = text;
  if (seq.length) {
    before = text.slice(0, seq[0].start).trim();
    seq.forEach((mk, k) => {
      const end = k + 1 < seq.length ? seq[k + 1].start : text.length;
      choices[mk.letter] = text.slice(mk.bodyStart, end).trim();
    });
  }

  const { stimulus, stem } = splitStem(before);
  return {
    stimulus,
    stem,
    choices,
    complete: Boolean(stimulus && stem && Object.keys(choices).length === 5),
  };
}

function splitStem(before) {
  const lines = before.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (lines.length > 1) {
    const last = lines[lines.length - 1];
    if (/\?\s*$/.test(last) || looksLikeStem(last)) {
      return { stimulus: lines.slice(0, -1).join("\n"), stem: last };
    }
  }
  // One block of text: the stem is the final sentence ending in "?".
  const q = before.lastIndexOf("?");
  if (q > -1) {
    const head = before.slice(0, q);
    const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf(".\" "), head.lastIndexOf("! "));
    if (cut > -1) {
      const stemStart = before.indexOf(" ", cut + 1) + 1;
      return { stimulus: before.slice(0, stemStart).trim(), stem: before.slice(stemStart).trim() };
    }
  }
  return { stimulus: before, stem: "" };
}

function looksLikeStem(s) {
  return /which one of the following|the argument|the reasoning|most strongly supported|must also be true|is an assumption|logically complete|weaken|strengthen/i.test(s);
}
