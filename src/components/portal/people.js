import { useMemo } from "react";
import { PERSON_STATUS, classIndex, optionLabel } from "../../../portal-api/lib/schema.js";
import { photoUrl } from "./api";
import { pastEboards } from "./historyData";
import { usePortal } from "./PortalContext";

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

// Hobbies are free text too ("Playing Basketball and Spikeball"), so they are grouped here,
// and so are the interests members tag themselves with.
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
  if (!major) return [];
  const fields = matching(FIELDS, major);
  return fields.length ? fields : ["Other"];
}

// A tag that fits no group, like "Chess" before there was one, still counts on its own.
function interestsOf({ hobbies, interests = [] }) {
  const grouped = matching(INTERESTS, [hobbies, ...interests].filter(Boolean).join(". "));
  const alone = interests.filter((tag) => !INTERESTS.some(([, pattern]) => pattern.test(tag)));
  return [...new Set([...grouped, ...alone])];
}

const SEASONS = ["Spring", "Summer", "Fall"];

/** "Fall 2026" as a number that sorts semesters in order; 0 when it isn't one. */
export function semesterRank(term) {
  const match = /^(Spring|Summer|Fall)\s+(\d{4})$/i.exec(String(term ?? "").trim());
  if (!match) return 0;
  const season = SEASONS.findIndex((s) => s.toLowerCase() === match[1].toLowerCase());
  return Number(match[2]) * 3 + season + 1;
}

// Accents are ignored: typing "jose" also finds the accented spelling.
const plain = (text) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

const unique = (list) => [...new Set(list.filter(Boolean))];

/**
 * An API person in the shape the directory shows. `current` is the newest e-board term: a
 * position held then is the person's role.
 */
export function toPerson(person, data, current = currentTerm(data.people)) {
  const major = [person.majors, person.minors].filter(Boolean).join("; ");
  const positions = person.positions ?? [];
  const role = current ? positions.find((p) => p.term === current)?.title : undefined;
  const ventures = data.ventures
    .filter((v) => v.founderIds?.includes(person.id))
    .map((v) => v.name);
  // E-boards from the profile and from the History page, which may know older ones.
  const eboards = unique([
    ...positions.map((p) => p.term),
    ...pastEboards
      .filter((e) => e.positions.some((p) => p.people.includes(person.name)))
      .map((e) => e.semester),
  ]).sort((a, b) => semesterRank(b) - semesterRank(a));
  const statusLabel = optionLabel(PERSON_STATUS, person.status);
  const industries = person.industries ?? [];
  return {
    id: person.id,
    name: person.name,
    email: person.email ?? null,
    image: photoUrl(person.photo) ?? "/emblem.svg",
    status: person.status,
    statusLabel,
    isAlum: person.status === "alumni",
    hidden: Boolean(person.hidden),
    year: person.gradYear ? String(person.gradYear) : null,
    major,
    role,
    extra: [person.currentTitle, person.currentCompany].filter(Boolean).join(", ") || null,
    pledgeClass: person.pledgeClass ?? null,
    location: person.location ?? null,
    involvement: person.involvement ?? null,
    hobbies: person.hobbies ?? null,
    industries,
    fields: fieldsOf(major),
    interests: interestsOf(person),
    ventures,
    eboards,
    searchText: plain(
      [
        person.name,
        person.gradYear,
        major,
        person.college,
        role,
        person.pledgeClass,
        statusLabel,
        person.location,
        person.hometown,
        person.headline,
        person.currentTitle,
        person.currentCompany,
        person.involvement,
        person.hobbies,
        ...(person.interests ?? []),
        ...industries,
        ...(person.skills ?? []),
        ...ventures,
      ]
        .filter(Boolean)
        .join(" "),
    ),
  };
}

/** The newest term anyone held a position in, like "Fall 2026". */
function currentTerm(people) {
  const terms = people.flatMap((p) => (p.positions ?? []).map((pos) => pos.term));
  return terms.filter(semesterRank).sort((a, b) => semesterRank(b) - semesterRank(a))[0] ?? null;
}

// Classes go in Greek order; a name that isn't Greek letters goes after, by its own order.
export function classRanker(classes) {
  const order = new Map(classes.map((c) => [c.name, c.order]));
  return (name) => {
    if (!name) return Infinity;
    const index = classIndex(name);
    if (index >= 0) return index;
    return 1000 + (order.get(name) ?? 999);
  };
}

function inSections(list, keyOf, titleOf, compare) {
  const keys = [...new Set(list.map(keyOf))].sort(compare);
  return keys.map((key) => ({
    title: titleOf(key),
    people: list.filter((p) => keyOf(p) === key),
  }));
}

// People without a year go last.
const byYear = (a, b) => (a ?? "9999").localeCompare(b ?? "9999");

/**
 * The directory, built from the portal's data: everyone by name, the filters and the ways to
 * order them. Filters only offer what the data has; one with nothing in it isn't shown.
 */
export function directoryFrom(data) {
  const current = currentTerm(data.people);
  const people = data.people
    .map((p) => toPerson(p, data, current))
    .sort((a, b) => a.name.localeCompare(b.name));
  const classRank = classRanker(data.classes ?? []);
  const valuesOf = (get) => unique(people.flatMap(get));
  const statusOrder = PERSON_STATUS.map((s) => s.label);

  const filters = [
    {
      id: "status",
      label: "Status",
      options: valuesOf((p) => p.statusLabel).sort(
        (a, b) => statusOrder.indexOf(a) - statusOrder.indexOf(b),
      ),
      get: (p) => [p.statusLabel],
    },
    { id: "year", label: "Year", options: valuesOf((p) => p.year).sort(), get: (p) => [p.year] },
    {
      id: "pledgeClass",
      label: "Class",
      options: valuesOf((p) => p.pledgeClass).sort((a, b) => classRank(a) - classRank(b)),
      get: (p) => [p.pledgeClass],
    },
    {
      id: "field",
      label: "Major",
      options: valuesOf((p) => p.fields).sort(),
      get: (p) => p.fields,
    },
    {
      id: "industry",
      label: "Industry",
      options: valuesOf((p) => p.industries).sort(),
      get: (p) => p.industries,
    },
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

  const sorts = [
    {
      id: "year",
      label: "Year",
      sections: (list) =>
        inSections(
          list,
          (p) => p.year,
          (year) => (year ? `Class of ${year}` : "Year not recorded"),
          byYear,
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

  /** People matching every word of `query` and every chosen filter. */
  const find = (query, chosen) => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    return people.filter(
      (p) =>
        words.every((word) => p.searchText.includes(word)) &&
        filters.every(({ id, get }) => !chosen[id] || get(p).includes(chosen[id])),
    );
  };

  return {
    people,
    filters,
    sorts,
    find,
    named: (name) => people.find((p) => p.name === name),
  };
}

/** The directory for the portal's current data. */
export function useDirectory() {
  const { data } = usePortal();
  return useMemo(() => directoryFrom(data), [data]);
}

/** What the Connections graph can group people by. */
export const CONNECTIONS = [
  { id: "interests", label: "Interests", get: (p) => p.interests },
  { id: "ventures", label: "Ventures", get: (p) => p.ventures },
  { id: "majors", label: "Majors", get: (p) => p.fields },
  { id: "industries", label: "Industries", get: (p) => p.industries },
  { id: "classes", label: "Pledge class", get: (p) => (p.pledgeClass ? [p.pledgeClass] : []) },
  { id: "years", label: "Class year", get: (p) => (p.year ? [p.year] : []) },
  { id: "eboards", label: "E-boards", get: (p) => p.eboards },
];
