import { alumni } from "../AlumniData";
import { brotherhood, eboard } from "../BrothersData";

const roles = new Map(eboard.map((m) => [m.name, m.role]));

// Majors are written freely ("ORIE, Business", "AEM/Entrepreneurship"), so the filter offers
// fields of study instead. Someone with a double major appears under both.
const FIELDS = [
  ["Business & AEM", /\bAEM\b|applied economics|business|finance|entrepreneurship/i],
  ["Computer Science & Data", /computer science|\bCS\b|data science|artificial|statistics/i],
  ["Design, Fashion & Arts", /design|fashion|fiber|\bart\b|music/i],
  ["Economics", /(?<!applied )economics/i],
  ["Engineering", /engineering|\bORIE\b|\bECE\b|operations research/i],
  ["Hotel & Hospitality", /hotel|hospitality/i],
  ["ILR", /\bILR\b|industrial (&|and) labor/i],
  ["Information Science", /information science|\bISST\b/i],
  [
    "Life Sciences & Health",
    /biolog|biomed|biometry|\bHBHS\b|nutrition|animal|agricult|viticulture|food/i,
  ],
  [
    "Social Sciences & Humanities",
    /communication|psychology|policy|philosophy|history|french|spanish|classics|asian|society/i,
  ],
];

function fieldsOf(major) {
  const fields = FIELDS.filter(([, pattern]) => pattern.test(major)).map(([name]) => name);
  return fields.length ? fields : ["Other"];
}

// Accents are ignored: typing "jose" also finds the accented spelling.
const plain = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function toPerson(member, pledgeClass, isAlum) {
  const major = [member.major, member.minors].filter(Boolean).join("; ");
  const role = roles.get(member.name);
  return {
    ...member,
    major,
    role,
    pledgeClass,
    isAlum,
    fields: fieldsOf(major),
    searchText: plain(
      [
        member.name,
        member.year,
        major,
        role,
        pledgeClass,
        isAlum && "alumni",
        member.location,
        member.involvement,
        member.hobbies,
      ]
        .filter(Boolean)
        .join(" "),
    ),
  };
}

/** Everyone: active brothers and alumni, by name. */
export const people = [
  ...brotherhood.flatMap((group) =>
    group.members.map((m) => toPerson(m, group.className.replace(/ Class$/, ""), false)),
  ),
  ...alumni.map((m) => toPerson(m, m.pledgeClass, true)),
].sort((a, b) => a.name.localeCompare(b.name));

const valuesOf = (get) => [...new Set(people.flatMap(get).filter(Boolean))];

const CLASS_ORDER = ["Zeta", "Eta", "Theta", "Iota", "Kappa", "Lambda", "Mu", "Nu"];
const classRank = (name) => (CLASS_ORDER.includes(name) ? CLASS_ORDER.indexOf(name) : Infinity);

// Each filter's options come from the data. One with no data yet (location) isn't shown.
export const FILTERS = [
  {
    id: "status",
    label: "Status",
    options: ["Active", "Alumni"],
    get: (p) => [p.isAlum ? "Alumni" : "Active"],
  },
  { id: "year", label: "Year", options: valuesOf((p) => p.year).sort(), get: (p) => [p.year] },
  {
    id: "pledgeClass",
    label: "Class",
    options: valuesOf((p) => p.pledgeClass).sort((a, b) => classRank(a) - classRank(b)),
    get: (p) => [p.pledgeClass],
  },
  { id: "field", label: "Major", options: valuesOf((p) => p.fields).sort(), get: (p) => p.fields },
  {
    id: "location",
    label: "Location",
    options: valuesOf((p) => p.location).sort(),
    get: (p) => [p.location],
  },
].filter((filter) => filter.options.length > 0);

/** People matching every word of `query` and every chosen filter. */
export function findPeople(query, chosen) {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return people.filter(
    (p) =>
      words.every((word) => p.searchText.includes(word)) &&
      FILTERS.every(({ id, get }) => !chosen[id] || get(p).includes(chosen[id])),
  );
}
