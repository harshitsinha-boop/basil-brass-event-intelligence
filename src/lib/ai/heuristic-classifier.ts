import type { Classification, DietaryType } from "../types";

/**
 * Deterministic natural-language interpreter used when Gemini is not configured (simulation) or unavailable.
 * It is intentionally conservative: anything it cannot be sure about becomes "unclear".
 */

const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const NUM_RE = "(\\d+|a|an|one|two|three|four|five|six|seven|eight)";
const SINGLE_REL = "wife|husband|spouse|partner|girlfriend|boyfriend|fianc[ée]e?|date|friend|colleague|coworker|co-worker|mother|father|mom|dad|son|daughter|brother|sister|assistant|plus[- ]?one|guest|child|kid";
const PLURAL_NOUN = "children|kids|guests|people|friends|colleagues|coworkers|family members|persons|adults";

export const OPT_OUT_RE =
  /(unsubscribe|remove me|take me off|stop (emailing|sending|contacting|messaging)|(do not|don't|dont) (email|contact|message|send)|no more (emails?|messages?|reminders?)|mailing list|leave me alone|opt[- ]?out|stop these (emails?|messages?))/i;
const UNCLEAR_RE =
  /(maybe|perhaps|probably|possibly|not sure|unsure|let me (check|see|confirm)|i'?ll (confirm|check|let you know|get back)|will (confirm|check|let you know|get back)|get back to you|tentative|might (be|come|make)|depends|can'?t say|yet to confirm|will try|try to make)/i;
const DECLINE_RE =
  /(can ?not|can'?t|cannot|won'?t|will not|unable|not able|unfortunately|regret|decline|not (be )?(coming|attending|joining|available|going)|won'?t be (there|able)|have to (skip|miss|pass)|must (skip|miss|pass)|sorry.*(miss|can'?t)|travelling|traveling|out of (town|station)|clash|prior commitment)/i;
const ATTEND_RE =
  /(\byes\b|\byep\b|\byeah\b|\bsure\b|absolutely|definitely|count (me|us) in|i'?ll be there|i will be there|will attend|happy to (attend|come|join)|looking forward|i'?ll (come|join|attend)|will (come|join)|\bconfirm(ed)?\b|see you|i'?m in\b|\bcoming\b|\bjoining\b|will be there|we'?ll be there|delighted|attend|(i'?ll|i will|we'?ll|will) bring|bringing|coming with)/i;

function wordToNum(w: string): number {
  const k = w.toLowerCase();
  return /^\d+$/.test(k) ? parseInt(k, 10) : (NUM_WORDS[k] ?? 0);
}

/** Returns number of plus-ones, or null when a group is mentioned without a count (we refuse to guess). */
export function extractPlusOnes(text: string): number | null {
  const t = text.toLowerCase();
  if (/\b(just me|only me|alone|by myself|on my own|solo)\b/.test(t)) return 0;
  let total = 0;
  let consumed = t;
  // "two children", "3 guests"
  const plural = new RegExp(`\\b${NUM_RE}\\s+(?:other\\s+|more\\s+|additional\\s+)?(?:${PLURAL_NOUN})\\b`, "g");
  consumed = consumed.replace(plural, (_m, n) => {
    total += wordToNum(n);
    return " ";
  });
  // "plus two", "+2"
  consumed = consumed.replace(new RegExp(`(?:\\bplus\\b|\\+)\\s*${NUM_RE}\\b(?!\\s*(?:children|kids))`, "g"), (_m, n) => {
    total += wordToNum(n);
    return " ";
  });
  // singular relations: "my wife", "a friend", "plus one"
  const single = new RegExp(`\\b(?:my|our|a|an|one)\\s+(${SINGLE_REL})\\b`, "g");
  const nouns = new Set<string>(); // "a colleague … my colleague" is the same person, not two
  consumed = consumed.replace(single, (_m, noun: string) => {
    nouns.add(noun.replace(/\s+/g, " "));
    return " ";
  });
  total += nouns.size;
  consumed = consumed.replace(/\bplus[- ]?one\b/g, () => {
    total += 1;
    return " ";
  });
  // "she will join me" / "he is coming with me" without a noun
  if (total === 0 && /\b(she|he|they)\b.*\b(join|come|coming|attend)/.test(t) && !/\bi\b.*\b(cannot|can't)\b/.test(t)) total = 1;
  // plural group without a count -> unknown
  if (new RegExp(`\\b(?:my|our|the)\\s+(?:${PLURAL_NOUN}|family|team|group|entourage)\\b`).test(consumed) || /\bbringing (?:the )?(?:family|team|group|some|few)\b/.test(consumed))
    return null;
  return total;
}

interface DietRule {
  re: RegExp;
  requirement: string;
  type: DietaryType;
}
const DIET_RULES: DietRule[] = [
  { re: /\bvegan\b/i, requirement: "vegan", type: "restriction" },
  { re: /\bvegetarian\b|\bveg only\b|\bpure veg\b/i, requirement: "vegetarian", type: "preference" },
  { re: /\bjain\b/i, requirement: "Jain", type: "restriction" },
  { re: /gluten[- ]?free|\bcoeliac\b|\bceliac\b|no gluten|gluten intoleran/i, requirement: "gluten-free", type: "restriction" },
  { re: /\bhalal\b/i, requirement: "halal", type: "restriction" },
  { re: /\bkosher\b/i, requirement: "kosher", type: "restriction" },
  { re: /\bpescatarian\b|\bpescetarian\b/i, requirement: "pescatarian", type: "preference" },
  { re: /\beggless\b|no eggs?\b|egg[- ]free/i, requirement: "eggless", type: "restriction" },
  { re: /lactose intoleran|dairy[- ]free|no dairy/i, requirement: "dairy-free", type: "restriction" },
  { re: /no (onion|garlic)|without (onion|garlic)/i, requirement: "no onion/garlic", type: "restriction" },
];
const ALLERGEN_RE = /(peanut|tree nut|nut|shellfish|prawn|shrimp|seafood|fish|dairy|milk|egg|soy|sesame|wheat|gluten|mustard|sulphite|sulfite|mushroom|strawberr(?:y|ies))s?/i;
const ALLERGY_CUE_RE = /(allerg|anaphyla|epipen|can'?t eat|cannot eat|intoleran)/i;

const PLUS_ONE_CLAUSE_RE = new RegExp(`\\b(she|he|they|her|his|my (?:${SINGLE_REL}|children|kids|guests?)|our (?:${SINGLE_REL}|children|kids)|the (?:kids|children))\\b`, "i");
const GUEST_CLAUSE_RE = /\b(i am|i'm|im|i have|i've|i do|i don'?t|i can'?t|i cannot|i need|i eat|me|myself|my own|i'll need|i would)\b|^\s*i\b/i;

export function extractDietary(text: string): Classification["dietary_requirements"] {
  const out: Classification["dietary_requirements"] = [];
  const clauses = text.split(/[.;!\n]|,|\bbut\b|\band\b(?=\s+(?:she|he|they|my|our)\b)|\bwhile\b|\bwhereas\b/i).map((c) => c.trim()).filter(Boolean);
  for (const clause of clauses) {
    const isPlus = PLUS_ONE_CLAUSE_RE.test(clause) && !GUEST_CLAUSE_RE.test(clause);
    const person = isPlus ? ("plus_one" as const) : ("guest" as const);
    const hasAllergyCue = ALLERGY_CUE_RE.test(clause);
    const allergen = clause.match(ALLERGEN_RE);
    if (hasAllergyCue && allergen) {
      let name = allergen[1].toLowerCase();
      if (name === "nut" || name === "peanut" || name === "tree nut") name = name === "nut" ? "nut" : name;
      const isIntolerance = /intoleran/i.test(clause) && !/allerg/i.test(clause);
      out.push({ person, requirement: `${name} ${isIntolerance ? "intolerance" : "allergy"}`, type: isIntolerance ? "restriction" : "allergy" });
      continue;
    }
    if (hasAllergyCue && !allergen && /allerg/i.test(clause)) {
      out.push({ person, requirement: "unspecified allergy", type: "allergy" });
      continue;
    }
    for (const rule of DIET_RULES) {
      if (rule.re.test(clause)) {
        // "no dairy" etc. should not duplicate when already captured as an allergy in the same clause
        out.push({ person, requirement: rule.requirement, type: rule.type });
      }
    }
  }
  // de-duplicate
  const seen = new Set<string>();
  return out.filter((d) => {
    const k = `${d.person}|${d.requirement}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function classifyHeuristically(message: string): Classification {
  const text = message.replace(/\s+/g, " ").trim();
  const base: Classification = { attendance: "unclear", plus_ones: 0, dietary_requirements: [], intent: "unclear", confidence: 0.5, reason: "" };
  if (!text) return { ...base, confidence: 0, reason: "Empty message — nothing to interpret." };

  if (OPT_OUT_RE.test(text))
    return { ...base, attendance: "declined", intent: "opt_out", confidence: 0.97, reason: "Guest asked not to be contacted again." };

  const dietary = extractDietary(text);
  const unclear = UNCLEAR_RE.test(text);
  const startsNo = /^\s*(no|nope|nah)\b(?![\s,.-]*(dietary|restriction|allerg|plus|need|requirement|special))/i.test(text);
  const decline = DECLINE_RE.test(text) || startsNo;
  const attend = ATTEND_RE.test(text);

  if (unclear)
    return { ...base, dietary_requirements: dietary, intent: "unclear", confidence: 0.45, reason: "Guest is non-committal and did not give a clear yes or no." };

  if (decline && !(attend && !startsNo && !/(unfortunately|cannot|can'?t|won'?t|unable)/i.test(text)))
    return { ...base, attendance: "declined", plus_ones: 0, dietary_requirements: [], intent: "clear", confidence: 0.93, reason: "Guest clearly declined the invitation." };

  if (attend) {
    const po = extractPlusOnes(text);
    if (po === null)
      return { ...base, attendance: "unclear", dietary_requirements: dietary, intent: "unclear", confidence: 0.55, reason: "Guest will attend but mentioned a group without saying how many people." };
    const bits = [`Attendance confirmed.`];
    if (po > 0) bits.push(`${po} additional guest${po === 1 ? "" : "s"} detected.`);
    if (dietary.length) bits.push(`${dietary.length} dietary requirement${dietary.length === 1 ? "" : "s"} identified.`);
    return { attendance: "attending", plus_ones: po, dietary_requirements: dietary, intent: "clear", confidence: dietary.length || po ? 0.95 : 0.92, reason: bits.join(" ") };
  }

  if (dietary.length)
    return { ...base, dietary_requirements: dietary, intent: "unclear", confidence: 0.5, reason: "Dietary details were shared, but the guest did not say whether they are attending." };
  return { ...base, reason: "The message does not state whether the guest is attending." };
}
