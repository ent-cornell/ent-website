import { alumni } from "../AlumniData";
import { brotherhood, eboard } from "../BrothersData";
import { studentventures } from "../StudentVenturesData";
import { pastEboards } from "./historyData";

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

// Hobbies are free text too ("Playing Basketball and Spikeball"), so they are grouped here.
const INTERESTS = [
  [
    "Art & Making",
    /\barts?\b|paint|pottery|ceramic|crochet|quilling|embroidery|sketch|cartoon|\bDIY\b|flower|graphic design/i,
  ],
  ["Baking", /baking/i],
  ["Cars & F1", /\bcars\b|\bF1\b|formula 1|driving/i],
  ["Coffee & Matcha", /coffee|cafe|matcha/i],
  ["Combat Sports", /\bUFC\b|jiu-jitsu|taekwon/i],
  [
    "Cooking & Food",
    /cook|food|dining|eating|hot sauce|recipes|grilling|yogurt|peanut butter|wine/i,
  ],
  ["Dance", /\bdanc|breakdanc|ballet|gymnastics/i],
  ["Entrepreneurship & Investing", /entrepreneurship|investing|\bVC\b|markets|real estate/i],
  ["Fashion & Thrifting", /fashion|thrift|beauty|perfume/i],
  ["Fitness", /fitness|\bgym\b|weight ?lifting|working out|pilates|calisthenics|triathlon/i],
  ["Games & Trivia", /chess|poker|games|gaming|trivia/i],
  ["Golf", /golf/i],
  ["Hiking & Outdoors", /hiking|outdoor|backpack|camping|climbing|nature|fishing/i],
  ["Movies & TV", /movies|saturday night|bollywood|watching tv|screenplay|\bATLA\b/i],
  ["Music", /music|guitar|piano|flute|concert|jazz|DJing|\brap\b|karaoke|travis scott/i],
  [
    "Photography & Content",
    /photography|content creation|creating media|social media|influencer|digital creation/i,
  ],
  ["Reading & Writing", /reading|writing/i],
  ["Running", /running|triathlon|endurance/i],
  ["Skiing & Snowboarding", /\bski|snowboard/i],
  ["Team Sports", /basketball|soccer|volleyball|spikeball|hockey/i],
  [
    "Tech & Building",
    /coding|programming|robot|3D printing|development|\btech(nology)?\b|agritech/i,
  ],
  ["Tennis & Pickleball", /tennis|pickleball|badminton/i],
  ["Travel", /travel/i],
  ["Water Sports", /surf|sailing|swim|rowing|diving/i],
];

const matching = (groups, text) =>
  groups.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);

function fieldsOf(major) {
  const fields = matching(FIELDS, major);
  return fields.length ? fields : ["Other"];
}

// A venture's founders are written "First Last & First Last".
const venturesOf = (name) =>
  studentventures.filter((v) => v.founder?.split(" & ").includes(name)).map((v) => v.title);

const eboardsOf = (name) =>
  pastEboards
    .filter((e) => e.positions.some((p) => p.people.includes(name)))
    .map((e) => e.semester);

// Accents are ignored: typing "jose" also finds the accented spelling.
const plain = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

function toPerson(member, pledgeClass, isAlum) {
  const major = [member.major, member.minors].filter(Boolean).join("; ");
  const role = roles.get(member.name);
  const ventures = venturesOf(member.name);
  return {
    ...member,
    major,
    role,
    pledgeClass,
    isAlum,
    fields: fieldsOf(major),
    interests: matching(INTERESTS, member.hobbies),
    ventures,
    eboards: eboardsOf(member.name),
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
        ...ventures,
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
    id: "interest",
    label: "Interest",
    options: valuesOf((p) => p.interests).sort(),
    get: (p) => p.interests,
  },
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

export const personNamed = (name) => people.find((p) => p.name === name);

/** The people who share the most interests with `person`, best match first. */
export function inCommonWith(person, limit = 4) {
  return people
    .filter((p) => p !== person)
    .map((p) => ({ person: p, shared: p.interests.filter((i) => person.interests.includes(i)) }))
    .filter(({ shared }) => shared.length > 1)
    .sort((a, b) => b.shared.length - a.shared.length)
    .slice(0, limit);
}

/** What the Connections graph can group people by. */
export const CONNECTIONS = [
  { id: "interests", label: "Interests", get: (p) => p.interests },
  { id: "ventures", label: "Ventures", get: (p) => p.ventures },
  { id: "majors", label: "Majors", get: (p) => p.fields },
  { id: "classes", label: "Pledge class", get: (p) => (p.pledgeClass ? [p.pledgeClass] : []) },
  { id: "years", label: "Class year", get: (p) => [p.year] },
  { id: "eboards", label: "E-boards", get: (p) => p.eboards },
];

function inSections(list, keyOf, titleOf, compare) {
  const keys = [...new Set(list.map(keyOf))].sort(compare);
  return keys.map((key) => ({
    title: titleOf(key),
    people: list.filter((p) => keyOf(p) === key),
  }));
}

/** The ways to order the directory. Each one splits a list into titled sections. */
export const SORTS = [
  {
    id: "year",
    label: "Year",
    sections: (list) =>
      inSections(
        list,
        (p) => p.year,
        (year) => `Class of ${year}`,
      ),
  },
  {
    id: "class",
    label: "Class",
    sections: (list) =>
      inSections(
        list,
        (p) => p.pledgeClass ?? "",
        (name) => (name ? `${name} Class` : "Class not recorded"),
        (a, b) => classRank(a) - classRank(b),
      ),
  },
  {
    id: "name",
    label: "Name",
    sections: (list) => (list.length ? [{ title: "Everyone", people: list }] : []),
  },
];
