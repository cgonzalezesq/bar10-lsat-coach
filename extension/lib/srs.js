// Spaced review for missed questions: 1, 3, 7, 14, 30 days, then monthly.
// A miss drops the item back to step 0 (1 day); "shaky" holds its step.

export const LADDER_DAYS = [1, 3, 7, 14, 30];
const MONTH = 30;
const DAY_MS = 86_400_000;

export function nextReview(item, outcome, now = Date.now()) {
  // outcome: "missed" | "shaky" | "solid"
  let step = item.step ?? -1;
  if (outcome === "missed") step = 0;
  else if (outcome === "shaky") step = Math.max(step, 0);
  else step = step + 1;
  const days = step < LADDER_DAYS.length ? LADDER_DAYS[step] : MONTH;
  return { ...item, step, lastReviewed: now, due: now + days * DAY_MS, reviews: (item.reviews ?? 0) + 1 };
}

export function newItem(fields, now = Date.now()) {
  return nextReview({ id: fields.id ?? String(now), ...fields }, "missed", now);
}

export function dueItems(items, now = Date.now()) {
  return items.filter((i) => i.due <= now).sort((a, b) => a.due - b.due);
}
