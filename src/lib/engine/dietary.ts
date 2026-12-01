import type { DietaryItem, DietaryType } from "../types";

/** Categories that always appear in the host report (even at 0), in this order. */
export const CORE_DIETARY_CATEGORIES = ["Vegetarian", "Vegan", "Jain", "Gluten-free", "Allergies", "Other"] as const;

/** Extra named categories that get their own line when found. Anything else rolls into "Other". */
const EXTRA_CATEGORIES: [RegExp, string][] = [
  [/\bhalal\b/i, "Halal"],
  [/\bkosher\b/i, "Kosher"],
  [/\bpescatarian|pescetarian\b/i, "Pescatarian"],
  [/\beggless|no[- ]egg|egg[- ]free\b/i, "Eggless"],
  [/\blactose|dairy[- ]free|no dairy\b/i, "Dairy-free"],
  [/\bno (onion|garlic)|onion[- ]garlic\b/i, "No onion/garlic"],
];

export function categorizeDietary(requirement: string, type: DietaryType): string {
  const r = requirement.toLowerCase();
  if (type === "allergy" || /allerg|anaphyla/.test(r)) return "Allergies";
  if (/\bvegan\b/.test(r)) return "Vegan";
  if (/\bjain\b/.test(r)) return "Jain";
  if (/gluten|coeliac|celiac/.test(r)) return "Gluten-free";
  if (/vegetarian|\bveg\b/.test(r)) return "Vegetarian";
  for (const [re, label] of EXTRA_CATEGORIES) if (re.test(r)) return label;
  return "Other";
}

export function toDietaryItems(
  raw: { person: "guest" | "plus_one"; requirement: string; type: DietaryType }[],
): DietaryItem[] {
  const seen = new Set<string>();
  const out: DietaryItem[] = [];
  for (const d of raw) {
    const requirement = d.requirement.trim();
    if (!requirement) continue;
    const key = `${d.person}|${requirement.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...d, requirement, category: categorizeDietary(requirement, d.type) });
  }
  return out;
}

/**
 * Count people (not mentions) per category for the given admitted guests.
 * One person with two requirements counts once in each of their categories.
 */
export function summariseDietary(
  admitted: { guestId: string; dietary: DietaryItem[] }[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of CORE_DIETARY_CATEGORIES) counts[c] = 0;
  for (const g of admitted) {
    const perPerson = new Map<string, Set<string>>();
    for (const d of g.dietary) {
      const key = `${g.guestId}|${d.person}`;
      if (!perPerson.has(key)) perPerson.set(key, new Set());
      perPerson.get(key)!.add(d.category);
    }
    for (const cats of perPerson.values()) for (const c of cats) counts[c] = (counts[c] ?? 0) + 1;
  }
  return counts;
}
