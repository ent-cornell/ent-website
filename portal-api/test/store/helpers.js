// Shared setup for the store tests: a store on the test database, a raw pool for checks the
// store does not offer, and empty tables before every case. All data here is made up.
import pg from "pg";
import { afterAll, beforeAll, beforeEach } from "vitest";
import { newRecordId } from "../../lib/ids.js";
import { createStore } from "../../lib/store/index.js";
import { assertTestDatabase } from "../test-database.js";

// Throws before any connection when these files run outside portal-api's vitest config.
const url = assertTestDatabase(process.env.DATABASE_URL);

export function testDatabase() {
  const db = { store: null, sql: null };
  let tables = [];
  beforeAll(async () => {
    db.store = createStore({ connectionString: url });
    db.sql = new pg.Pool({ connectionString: url, max: 2 });
    const { rows } = await db.sql.query(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'",
    );
    tables = rows.map((row) => `"${row.tablename}"`);
  });
  beforeEach(async () => {
    await db.sql.query(`truncate ${tables.join(", ")} restart identity cascade`);
  });
  afterAll(async () => {
    await db.store?.close();
    await db.sql?.end();
  });
  return db;
}

export function newId(collection) {
  return newRecordId(collection);
}

// The smallest valid record of each collection. Venture names are unique (ventureNameKey), so
// each minimal venture gets its own.
export function minimal(collection, overrides = {}) {
  const id = newId(collection);
  const base = {
    people: { name: "Ada Example", status: "active" },
    ventures: { name: `Minimal Venture ${id.slice(2)}` },
    contacts: { name: "Grace Sample" },
    interactions: { date: "2026-11-02", type: "speaker", title: "Founder talk" },
    competitions: { name: "Fall Pitch Night" },
    resources: { title: "Deck template", category: "templates" },
    classes: { name: "Xi" },
  }[collection];
  return { id, ...base, ...overrides };
}

// Every field of each collection set to a non-default value, for round-trip checks.
// links: ids the refs fields point at ({ people: [...], contacts: [...], ventures: [...] }).
export function complete(collection, links = {}) {
  const people = links.people ?? [];
  const contacts = links.contacts ?? [];
  const ventures = links.ventures ?? [];
  const sources = [{ kind: "linkedin", ref: "https://example.com/profile", asOf: "2026-12-01" }];
  const records = {
    people: {
      name: "Ada Example",
      status: "alumni",
      pledgeClass: "Xi",
      gradYear: 2027,
      email: "ada@example.com",
      netid: "ae123",
      majors: "Computer Science",
      minors: "Business",
      college: "Engineering",
      hometown: "Ithaca, NY",
      location: "New York, NY",
      headline: "Builds tools for founders",
      currentTitle: "Engineer",
      currentCompany: "Example Co",
      industries: ["Fintech", "AI"],
      skills: ["Python", "Sales"],
      interests: ["Climbing", "Chess"],
      experience: [{ title: "Intern", org: "Example Co", start: "2025-06", end: "2025-08" }],
      positions: [{ title: "Treasurer", term: "Fall 2026" }],
      linkedin: "https://www.linkedin.com/in/example",
      website: "https://example.com",
      bio: "Two lines\nof bio.",
      askMeAbout: "Fundraising",
      lookingFor: "A technical cofounder",
      openTo: ["mentoring", "coffee_chats"],
      involvement: "Robotics team",
      hobbies: "Running",
      bigId: people[0] ?? null,
      family: "Red",
      photo: "/headshots-fall2026/example.webp",
      hidden: true,
      showOnSite: true,
      showEmailOnSite: true,
      photoFocus: 35,
      siteRole: "Treasurer",
      siteRoleOrder: 4,
      siteNote: "Currently Away",
      siteOrder: 3,
      sources,
    },
    ventures: {
      name: "Example Ventures",
      tagline: "Tools for founders",
      description: "A longer description.",
      sectors: ["Fintech", "AI"],
      stage: "launched",
      status: "active",
      foundedYear: 2025,
      location: "Ithaca, NY",
      founderIds: people,
      otherFounders: "A friend from home",
      website: "https://example.com",
      instagram: "https://instagram.com/example",
      linkedin: "https://www.linkedin.com/company/example",
      deckUrl: "https://example.com/deck.pdf",
      programs: ["eLab"],
      awards: ["Best Pitch"],
      funding: "Pre-seed",
      hiring: true,
      lookingFor: "Designers",
      logo: "upload:AbCdEfGhIjKlMnOpQrStUv",
      showOnSite: true,
      sources,
    },
    contacts: {
      name: "Grace Sample",
      title: "Partner",
      organization: "Sample Capital",
      category: "investor",
      email: "grace@example.org",
      linkedin: "https://www.linkedin.com/in/sample",
      website: "https://example.org",
      location: "Boston, MA",
      tags: ["Seed", "Fintech"],
      canHelpWith: "Intros to angels",
      notes: "Met at the fall trek.",
      ownerIds: people,
      warmth: "warm",
      doNotContact: true,
      sources,
    },
    interactions: {
      date: "2026-11-02",
      type: "speaker",
      title: "Founder talk",
      organization: "Sample Capital",
      contactIds: contacts,
      personIds: people,
      summary: "A talk about seed rounds.",
      outcome: "Follow up in January.",
      links: ["https://example.com/recording"],
      sources,
    },
    competitions: {
      name: "Fall Pitch Night",
      date: "2026-11-20",
      semester: "Fall 2026",
      pledgeClass: "Xi",
      location: "Duffield Hall",
      format: "Five minutes each, then questions.",
      judgeIds: contacts,
      judgeNames: "A visiting judge",
      placements: [
        {
          place: "1st",
          ventureId: ventures[0] ?? null,
          ventureName: "Example Ventures",
          personIds: people,
          teamNames: "Ada and friends",
          prize: "$500",
        },
      ],
      notes: "Ran long.",
      links: ["https://example.com/photos"],
      sources,
    },
    resources: {
      title: "Deck template",
      url: "https://example.com/template",
      category: "templates",
      description: "A ten-slide deck.",
      tags: ["Pitching"],
      pinned: true,
      sources,
    },
    classes: { name: "Xi", semester: "Fall 2026", order: 13, notes: "Thirteenth class." },
  };
  return { id: newId(collection), ...records[collection] };
}

const SYSTEM_FIELDS = new Set([
  "id",
  "createdAt",
  "createdBy",
  "createdByPersonId",
  "updatedAt",
  "updatedBy",
  "updatedByPersonId",
  "deletedAt",
  "version",
  "claimed",
  "reviewedAt",
  "enrichedFields",
  "siteApprovedAt",
  "siteApprovedBy",
]);

// The schema fields of a record, without the system fields.
export function fieldsOf(record) {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !SYSTEM_FIELDS.has(key)));
}
