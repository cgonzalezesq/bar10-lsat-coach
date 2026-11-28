import { parseQuestion } from "./lib/parser.js";
import { classifyStem } from "./lib/classifier.js";
import { nextReview, dueItems } from "./lib/srs.js";
import { DNA_TAGS, dnaStats } from "./lib/dna.js";
import { getHint, gradeWork } from "./lib/api.js";
import { DEFAULT_API_URL } from "./config.js";

const $ = (id) => document.getElementById(id);
const LETTERS = ["A", "B", "C", "D", "E"];
const MAX_HINTS = 3;
let state = { question: null, type: null, pick: "", hints: [], grade: null };

// Tabs
document.querySelectorAll(".tab").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === b));
    for (const t of ["coach", "review", "settings"]) $(`tab-${t}`).hidden = t !== b.dataset.tab;
    if (b.dataset.tab === "review") renderReview();
  })
);

// Mode banner
async function renderMode() {
  const { apiUrl, accessToken } = await chrome.storage.local.get(["apiUrl", "accessToken"]);
  $("modeBanner").textContent = (apiUrl || DEFAULT_API_URL) && accessToken
    ? "Your Wrong Answer Journal is on. Hints and grades come from the Bar10 server."
    : "Practice mode: built-in Bar10 question stacks and a checklist score, no AI. Add your access code in Settings for full coaching.";
}

// Selection from the right-click menu
async function takePending() {
  const { pendingQuestion } = await chrome.storage.session.get("pendingQuestion");
  if (pendingQuestion) {
    $("raw").value = pendingQuestion;
    await chrome.storage.session.remove(["pendingQuestion", "pendingAt"]);
    readQuestion();
  }
}
chrome.storage.session.onChanged?.addListener((c) => c.pendingQuestion?.newValue && takePending());

// Step 1: read the question
$("parseBtn").addEventListener("click", readQuestion);
function readQuestion() {
  const q = parseQuestion($("raw").value);
  if (!q.stimulus && !q.stem) return;
  state = { question: q, type: classifyStem(q.stem), pick: "", hints: [], grade: null };
  $("parsed").hidden = false;
  $("result").hidden = true;
  $("typeLabel").textContent = state.type.label;
  $("typeMethod").textContent = state.type.method;
  $("stemText").textContent = q.stem || "(No question stem found.)";
  $("parseWarn").hidden = q.complete;
  for (const id of ["conclusion", "prediction", "why"]) $(id).value = "";
  $("hints").innerHTML = "";
  $("official").value = "";
  renderPicks();
  renderElims();
  checkLock();
}

function renderPicks() {
  const wrap = $("picks");
  wrap.innerHTML = "";
  for (const L of LETTERS) {
    const b = document.createElement("button");
    b.textContent = L;
    b.title = state.question.choices[L] || "";
    b.className = state.pick === L ? "on" : "";
    b.addEventListener("click", () => { state.pick = L; renderPicks(); renderElims(); checkLock(); });
    wrap.appendChild(b);
  }
}

function renderElims() {
  const wrap = $("elims");
  const keep = {};
  wrap.querySelectorAll("textarea").forEach((t) => (keep[t.dataset.letter] = t.value));
  wrap.innerHTML = "";
  for (const L of LETTERS.filter((l) => l !== state.pick)) {
    const lab = document.createElement("label");
    const choice = state.question.choices[L];
    lab.textContent = `Why (${L}) is out${choice ? `: ${choice.slice(0, 70)}${choice.length > 70 ? "…" : ""}` : ""}`;
    const t = document.createElement("textarea");
    t.rows = 1;
    t.dataset.letter = L;
    t.value = keep[L] || "";
    t.addEventListener("input", checkLock);
    wrap.append(lab, t);
  }
}

function work() {
  const eliminations = {};
  $("elims").querySelectorAll("textarea").forEach((t) => (eliminations[t.dataset.letter] = t.value.trim()));
  return {
    conclusion: $("conclusion").value.trim(),
    prediction: $("prediction").value.trim(),
    pick: state.pick,
    why: $("why").value.trim(),
    eliminations,
  };
}

// Retrieval Lock: coaching stays locked until real reasoning is written.
const words = (s) => s.split(/\s+/).filter(Boolean).length;
function checkLock() {
  const w = work();
  const hintReady = words(w.conclusion) >= 4;
  const gradeReady = hintReady && words(w.prediction) >= 4 && w.pick && words(w.why) >= 4;
  $("hintBtn").disabled = !hintReady || state.hints.length >= MAX_HINTS;
  $("gradeBtn").disabled = !gradeReady;
  $("hintsLeft").textContent = MAX_HINTS - state.hints.length;
  $("lockMsg").textContent = !hintReady
    ? "Write the conclusion in your own words to unlock a hint."
    : !gradeReady
    ? "Add your prediction, your pick and why it works to unlock grading."
    : "";
}
for (const id of ["conclusion", "prediction", "why"]) $(id).addEventListener("input", checkLock);

$("hintBtn").addEventListener("click", async () => {
  $("hintBtn").disabled = true;
  const r = await getHint(state.question, state.type, work(), state.hints);
  state.hints.push(r.hint);
  const li = document.createElement("li");
  li.textContent = r.hint;
  $("hints").appendChild(li);
  checkLock();
});

$("gradeBtn").addEventListener("click", async () => {
  $("gradeBtn").disabled = true;
  $("gradeBtn").textContent = "Grading…";
  const g = await gradeWork(state.question, state.type, work(), $("official").value);
  state.grade = g;
  $("gradeBtn").textContent = "Grade my reasoning";
  checkLock();
  renderGrade(g);
});

const DIMENSIONS = [
  ["logical_accuracy", "Logical Accuracy"],
  ["elimination_reasoning", "Elimination Reasoning"],
  ["precision", "Precision"],
  ["retrieval_lock_standard", "Retrieval Lock Standard"],
];
function renderGrade(g) {
  $("result").hidden = false;
  $("verdict").textContent = g.verdict;
  $("verdict").className = `v-${g.verdict}`;
  $("total").textContent = `${g.total}/100${g.mode === "practice" ? " (practice score)" : ""}`;
  $("rubric").innerHTML = "";
  for (const [k, label] of DIMENSIONS) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td></td><td></td>`;
    tr.children[0].textContent = label;
    tr.children[1].textContent = `${g.scores[k]}/25`;
    $("rubric").appendChild(tr);
  }
  $("feedback").textContent = g.feedback || "";
  $("nextQ").textContent = g.next_question || "";
  const sel = $("dnaTag");
  sel.innerHTML = `<option value="">No mistake</option>`;
  for (const [tag, description] of Object.entries(DNA_TAGS)) {
    const o = document.createElement("option");
    o.value = tag;
    o.textContent = `${tag}: ${description}`;
    sel.appendChild(o);
  }
  sel.value = g.dna_tag || "";
  $("savedMsg").textContent = "";
}

// Save to the review queue
document.querySelectorAll(".save").forEach((b) =>
  b.addEventListener("click", async () => {
    const outcome = b.dataset.outcome;
    const { reviewItems = [] } = await chrome.storage.local.get("reviewItems");
    const item = nextReview({
      id: crypto.randomUUID(),
      stem: state.question.stem,
      stimulus: state.question.stimulus.slice(0, 600),
      type: state.type.id,
      typeLabel: state.type.label,
      dna: $("dnaTag").value || null,
      verdict: state.grade?.verdict || null,
    }, outcome);
    reviewItems.push(item);
    await chrome.storage.local.set({ reviewItems });
    $("savedMsg").textContent = `Saved. Next review: ${new Date(item.due).toLocaleDateString()}.`;
    renderDueCount();
  })
);

async function renderDueCount() {
  const { reviewItems = [] } = await chrome.storage.local.get("reviewItems");
  const n = dueItems(reviewItems).length;
  $("dueCount").textContent = n ? String(n) : "";
}

async function renderReview() {
  const { reviewItems = [] } = await chrome.storage.local.get("reviewItems");
  const due = dueItems(reviewItems);
  const list = $("dueList");
  list.innerHTML = due.length ? "" : `<li class="muted">Nothing due. Nice work.</li>`;
  for (const it of due) {
    const li = document.createElement("li");
    const title = document.createElement("div");
    title.textContent = `${it.typeLabel}${it.dna ? ` · ${it.dna}` : ""}`;
    const stem = document.createElement("div");
    stem.className = "muted small";
    stem.textContent = it.stem;
    const row = document.createElement("div");
    row.className = "row";
    for (const o of ["missed", "shaky", "solid"]) {
      const b = document.createElement("button");
      b.className = "secondary";
      b.textContent = o === "missed" ? "Missed" : o === "shaky" ? "Shaky" : "Solid";
      b.addEventListener("click", async () => {
        const idx = reviewItems.findIndex((x) => x.id === it.id);
        reviewItems[idx] = nextReview(reviewItems[idx], o);
        await chrome.storage.local.set({ reviewItems });
        renderReview();
        renderDueCount();
      });
      row.appendChild(b);
    }
    li.append(title, stem, row);
    list.appendChild(li);
  }
  const stats = dnaStats(reviewItems);
  $("dnaList").innerHTML = stats.length ? "" : `<li class="muted">No mistakes tagged yet.</li>`;
  for (const [tag, n] of stats) {
    const li = document.createElement("li");
    li.textContent = `${tag}: ${n}`;
    $("dnaList").appendChild(li);
  }
}

// Settings
async function loadSettings() {
  const { apiUrl = "", accessToken = "" } = await chrome.storage.local.get(["apiUrl", "accessToken"]);
  $("apiUrl").value = apiUrl || DEFAULT_API_URL;
  $("accessToken").value = accessToken;
}
$("saveSettings").addEventListener("click", async () => {
  const apiUrl = $("apiUrl").value.trim().replace(/\/+$/, "");
  const accessToken = $("accessToken").value.trim();
  if (apiUrl && !/^https?:\/\//.test(apiUrl)) {
    $("settingsMsg").textContent = "The address must start with http:// or https://.";
    return;
  }
  if (apiUrl && !apiUrl.startsWith("http://localhost")) {
    const ok = await chrome.permissions.request({ origins: [`${new URL(apiUrl).origin}/*`] }).catch(() => false);
    if (!ok) { $("settingsMsg").textContent = "Permission to reach that address was not granted."; return; }
  }
  await chrome.storage.local.set({ apiUrl, accessToken });
  let msg = "Saved.";
  if (apiUrl) {
    try {
      const r = await fetch(`${apiUrl}/health`);
      msg = r.ok ? "Saved. The Bar10 server is reachable." : `Saved, but the API answered ${r.status}.`;
    } catch { msg = "Saved, but the API could not be reached. Practice mode will be used until it can."; }
  }
  $("settingsMsg").textContent = msg;
  renderMode();
});

renderMode();
loadSettings();
renderDueCount();
takePending();
