// Talks to the Bar10 Coach API. Falls back to offline practice mode when the
// API is not configured or cannot be reached.
import { demoGrade, demoHint } from "./demo.js";
import { DEFAULT_API_URL } from "../config.js";

async function settings() {
  const { apiUrl = "", accessToken = "" } = await chrome.storage.local.get(["apiUrl", "accessToken"]);
  return { apiUrl: (apiUrl || DEFAULT_API_URL).replace(/\/+$/, ""), accessToken };
}

async function post(path, body) {
  const { apiUrl, accessToken } = await settings();
  if (!apiUrl) return null;
  const res = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || `Bar10 Coach returned ${res.status}`);
  }
  return res.json();
}

export async function getHint(question, type, work, hintsSoFar) {
  try {
    const r = await post("/v1/hint", { question, type: type.id, work, hints_so_far: hintsSoFar });
    if (r) return { ...r, mode: "coach" };
  } catch (e) {
    console.warn("[Bar10] hint fell back to practice mode:", e.message);
  }
  return { hint: demoHint(type.id, hintsSoFar.length), mode: "practice" };
}

export async function gradeWork(question, type, work, officialAnswer) {
  try {
    const r = await post("/v1/grade", { question, type: type.id, work, official_answer: officialAnswer || null });
    if (r) return { ...r, mode: "coach" };
  } catch (e) {
    console.warn("[Bar10] grade fell back to practice mode:", e.message);
  }
  return demoGrade({ work, officialAnswer });
}
