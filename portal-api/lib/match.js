// Who a person should meet: brothers and professionals ranked by what they share. Pure and
// deterministic: the same records always give the same list, in the same order. Every point of
// a score comes with a reason naming the shared item, so the result explains itself.
//
// People score:  industries in common 3 each, interests 3, founders of ventures in the same
// sector 2 each, their openTo answering what my lookingFor asks for 2, skills 1, what they study
// 1 (the same college or any major in common, counted once), an alum open to mentoring an
// active brother 1, same family 0.5.
// Contacts score: tags matching my industries or interests 3 (venture sectors 2, skills 1),
// canHelpWith answering my lookingFor 2, a category that fits what I'm looking for 2.
// Hidden and deleted people, the person themselves and contacts marked doNotContact never
// appear, and nobody with a score of 0 does.
import { CONTACT_CATEGORIES, OPEN_TO, optionLabel } from "./schema.js";
import { byText, effectiveFamilies } from "./lineage.js";

export const WEIGHTS = {
  industry: 3,
  interest: 3,
  venture: 2,
  goal: 2,
  skill: 1,
  studies: 1,
  mentoring: 1,
  family: 0.5,
  contactTopic: 2,
  contactCategory: 2,
};

// What someone can be looking for, and the words that say so. The first six match openTo.
const GOALS = {
  mentoring: {
    label: "mentoring",
    words: ["mentor", "mentors", "mentoring", "mentorship", "guidance"],
  },
  coffee_chats: { label: "coffee chats", words: ["coffee", "chat", "chats", "networking"] },
  cofounder: {
    label: "a cofounder",
    words: ["cofounder", "cofounders", "co-founder", "co-founders"],
  },
  advising: {
    label: "advice",
    words: ["advice", "advisor", "advisors", "adviser", "advising", "feedback"],
  },
  referrals: {
    label: "referrals and intros",
    words: ["referral", "referrals", "intro", "intros", "introduction", "introductions"],
  },
  hiring: {
    label: "jobs and internships",
    words: ["job", "jobs", "internship", "internships", "recruiting", "hire", "hiring", "career"],
  },
  funding: {
    label: "funding",
    words: ["funding", "fundraising", "investor", "investors", "investment", "seed", "capital"],
  },
  product: {
    label: "product and engineering",
    words: ["product", "engineering", "technical", "software", "prototype"],
  },
  growth: { label: "marketing and growth", words: ["marketing", "growth", "sales", "branding"] },
  legal: { label: "legal questions", words: ["legal", "incorporation", "lawyer", "patent"] },
  research: { label: "research", words: ["research", "lab", "phd", "academic"] },
};

// The goals each openTo answer helps with.
const OPEN_TO_GOALS = {
  mentoring: ["mentoring", "advising"],
  coffee_chats: ["coffee_chats", "mentoring"],
  cofounder: ["cofounder"],
  advising: ["advising", "funding", "product", "growth", "legal"],
  referrals: ["referrals", "hiring"],
  hiring: ["hiring"],
};

// The goals each kind of professional is a good fit for.
const CATEGORY_GOALS = {
  investor: ["funding"],
  founder: ["cofounder", "advising", "funding"],
  operator: ["mentoring", "advising", "hiring"],
  corporate: ["hiring", "growth"],
  faculty: ["research", "mentoring"],
  program: ["funding", "advising"],
  recruiter: ["hiring"],
  alumni: ["mentoring", "referrals"],
};

const ACTIVE_STATUSES = new Set(["active", "new_member"]);

const norm = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

function words(text) {
  return new Set(
    String(text ?? "")
      .toLowerCase()
      .match(/[a-z0-9]+(?:-[a-z0-9]+)*/g) ?? [],
  );
}

// The goal keys whose words appear in a piece of text, in GOALS order.
function goalsIn(text) {
  const found = words(text);
  return Object.keys(GOALS).filter((key) => GOALS[key].words.some((word) => found.has(word)));
}

// The items of `mine` that also appear in `theirs`, compared without case, in my order and
// spelling.
function shared(mine, theirs) {
  const other = new Set((theirs ?? []).map(norm));
  const seen = new Set();
  return (mine ?? []).filter((item) => {
    const key = norm(item);
    if (!key || !other.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function majors(text) {
  return String(text ?? "")
    .split(/,|;|\/|&|\+|\band\b/i)
    .map((item) => item.trim())
    .filter(Boolean);
}

// The sectors of the live ventures each person founded.
function ventureSectors(ventures) {
  const byPerson = new Map();
  for (const venture of ventures) {
    if (venture.deletedAt) continue;
    for (const personId of venture.founderIds ?? []) {
      if (!byPerson.has(personId)) byPerson.set(personId, []);
      byPerson.get(personId).push(...(venture.sectors ?? []));
    }
  }
  return byPerson;
}

// Own keys only: an answer like "constructor" must not reach Object.prototype.
const lookup = (table, key) => (Object.hasOwn(table, key) ? table[key] : []);

// The reason two people's studies match, naming what matched, or null.
function studiesReason(me, other) {
  const college = norm(me.college) && norm(me.college) === norm(other.college);
  const both = shared(majors(me.majors), majors(other.majors)).join(", ");
  if (college && both) return `Same college (${me.college.trim()}), both study ${both}`;
  if (college) return `Same college: ${me.college.trim()}`;
  return both ? `Both study ${both}` : null;
}

class Score {
  constructor() {
    this.score = 0;
    this.reasons = [];
  }

  add(weight, reason) {
    if (this.reasons.includes(reason)) return;
    this.score += weight;
    this.reasons.push(reason);
  }
}

function scorePerson(me, other, context) {
  const result = new Score();
  for (const item of shared(me.industries, other.industries)) {
    result.add(WEIGHTS.industry, `Both in ${item}`);
  }
  for (const item of shared(me.interests, other.interests)) {
    result.add(WEIGHTS.interest, `Both interested in ${item}`);
  }
  const theirSectors = context.sectors.get(other.id) ?? [];
  for (const sector of shared(context.sectors.get(me.id) ?? [], theirSectors)) {
    result.add(WEIGHTS.venture, `Both founded ${sector} ventures`);
  }
  for (const value of other.openTo ?? []) {
    const helps = lookup(OPEN_TO_GOALS, value).some((goal) => context.myGoals.includes(goal));
    if (helps) result.add(WEIGHTS.goal, `Open to ${optionLabel(OPEN_TO, value).toLowerCase()}`);
  }
  for (const item of shared(me.skills, other.skills)) {
    result.add(WEIGHTS.skill, `Both skilled in ${item}`);
  }
  const studies = studiesReason(me, other);
  if (studies) result.add(WEIGHTS.studies, studies);
  const mentors =
    other.status === "alumni" &&
    ACTIVE_STATUSES.has(me.status) &&
    (other.openTo ?? []).includes("mentoring");
  if (mentors) result.add(WEIGHTS.mentoring, "Alum open to mentoring");
  const family = context.families.get(me.id);
  if (family && norm(family) === norm(context.families.get(other.id))) {
    result.add(WEIGHTS.family, `Both in the ${family} family`);
  }
  return result;
}

function scoreContact(me, contact, context) {
  const result = new Score();
  const topics = [
    [me.industries, WEIGHTS.industry],
    [me.interests, WEIGHTS.interest],
    [context.sectors.get(me.id) ?? [], WEIGHTS.venture],
    [me.skills, WEIGHTS.skill],
  ];
  for (const [mine, weight] of topics) {
    for (const tag of shared(contact.tags, mine)) result.add(weight, `Tagged ${tag}`);
  }
  for (const goal of goalsIn(contact.canHelpWith)) {
    if (context.myGoals.includes(goal)) {
      result.add(WEIGHTS.contactTopic, `Can help with ${GOALS[goal].label}`);
    }
  }
  const fits = lookup(CATEGORY_GOALS, contact.category).filter((goal) =>
    context.myGoals.includes(goal),
  );
  if (fits.length > 0) {
    const label = optionLabel(CONTACT_CATEGORIES, contact.category);
    result.add(WEIGHTS.contactCategory, `${label} for ${GOALS[fits[0]].label}`);
  }
  return result;
}

function rank(entries, limit) {
  return entries
    .filter((entry) => entry.result.score > 0)
    .sort(
      (a, b) =>
        b.result.score - a.result.score || byText(norm(a.name), norm(b.name)) || byText(a.id, b.id),
    )
    .slice(0, limit);
}

// Ranks `people` and `contacts` for `person`. Returns { people: [{ personId, score, reasons }],
// contacts: [{ contactId, score, reasons }] }, each at most `limit` long.
export function match({ person, people = [], contacts = [], ventures = [], limit = 12 }) {
  const includesMe = people.some((other) => other.id === person.id);
  const context = {
    sectors: ventureSectors(ventures),
    families: effectiveFamilies(includesMe ? people : [person, ...people]),
    myGoals: goalsIn(person.lookingFor),
  };
  const candidates = people.filter(
    (other) => other.id !== person.id && !other.hidden && !other.deletedAt,
  );
  const rankedPeople = rank(
    candidates.map((other) => ({
      id: other.id,
      name: other.name,
      result: scorePerson(person, other, context),
    })),
    limit,
  );
  const rankedContacts = rank(
    contacts
      .filter((contact) => !contact.doNotContact && !contact.deletedAt)
      .map((contact) => ({
        id: contact.id,
        name: contact.name,
        result: scoreContact(person, contact, context),
      })),
    limit,
  );
  return {
    people: rankedPeople.map(({ id, result }) => ({
      personId: id,
      score: result.score,
      reasons: result.reasons,
    })),
    contacts: rankedContacts.map(({ id, result }) => ({
      contactId: id,
      score: result.score,
      reasons: result.reasons,
    })),
  };
}
