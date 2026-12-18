import { describe, expect, it } from "vitest";
import { newRecordId } from "../../lib/ids.js";
import { SCHEMA } from "../../lib/schema.js";
import { validateBody, validateImport, validateRecord } from "../../lib/validate.js";

const PERSON = "p_abcdefghij";
const VENTURE = "v_abcdefghij";
const CONTACT = "c_abcdefghij";

// The 400's field errors for an input, or null when it passes. Any other error fails the test.
function problems(run) {
  try {
    run();
  } catch (error) {
    if (error.status !== 400) throw error;
    return error.fields;
  }
  return null;
}

const createPerson = (fields, options) =>
  validateRecord("people", { name: "A Brother", status: "active", ...fields }, options);
const patchPerson = (fields, options) =>
  validateRecord("people", fields, { mode: "patch", ...options });

describe("records on create", () => {
  it("fill every schema field, empty ones as null, [] or false", () => {
    const values = validateRecord("ventures", { name: "Acme" });
    expect(Object.keys(values).sort()).toEqual(Object.keys(SCHEMA.ventures.fields).sort());
    expect(values).toMatchObject({ name: "Acme", tagline: null, founderIds: [], hiring: false });
  });

  it("require the required fields", () => {
    expect(problems(() => validateRecord("people", {}))).toEqual({
      name: "required",
      status: "required",
    });
    expect(problems(() => validateRecord("resources", { title: "  " }))).toEqual({
      title: "required",
      category: "required",
    });
  });

  it("refuse unknown and server-owned fields", () => {
    const fields = problems(() =>
      createPerson({
        favoriteColor: "blue",
        id: PERSON,
        createdAt: "2026-01-01",
        updatedAt: "x",
        createdBy: "x",
        updatedBy: "x",
        createdByPersonId: PERSON,
        updatedByPersonId: PERSON,
        deletedAt: null,
        version: 1,
        claimed: true,
        reviewedAt: "x",
        enrichedFields: [],
      }),
    );
    expect(fields).toEqual({
      favoriteColor: "unknown field",
      id: "set by the server",
      createdAt: "set by the server",
      updatedAt: "set by the server",
      createdBy: "set by the server",
      updatedBy: "set by the server",
      createdByPersonId: "set by the server",
      updatedByPersonId: "set by the server",
      deletedAt: "set by the server",
      version: "set by the server",
      claimed: "set by the server",
      reviewedAt: "set by the server",
      enrichedFields: "set by the server",
    });
  });

  it("refuse adminOnly fields from non-admins", () => {
    expect(problems(() => createPerson({ hidden: true }))).toEqual({ hidden: "admin only" });
    expect(createPerson({ hidden: true }, { isAdmin: true }).hidden).toBe(true);
  });

  it("take the sign-in fields from admins, or from members on their own profile only", () => {
    const signIn = { email: "pat@example.com", netid: "pb123" };
    expect(problems(() => createPerson(signIn))).toEqual({
      email: "admin only",
      netid: "admin only",
    });
    expect(problems(() => patchPerson({ email: "pat@example.com" }))).toEqual({
      email: "admin only",
    });
    expect(createPerson(signIn, { ownProfile: true })).toMatchObject(signIn);
    expect(patchPerson(signIn, { ownProfile: true })).toEqual(signIn);
    expect(patchPerson(signIn, { isAdmin: true })).toEqual(signIn);
  });
});

describe("records on patch", () => {
  it("check only the given fields and need at least one", () => {
    expect(patchPerson({ headline: " Builder " })).toEqual({ headline: "Builder" });
    expect(() => patchPerson({})).toThrow("Send at least one field to change.");
  });

  it("refuse clearing a required field", () => {
    expect(problems(() => patchPerson({ name: "  " }))).toEqual({ name: "required" });
  });

  it("keep explicit clears", () => {
    expect(patchPerson({ industries: null, bigId: "", gradYear: "" })).toEqual({
      industries: [],
      bigId: null,
      gradYear: null,
    });
  });

  it("refuse a body that isn't an object", () => {
    expect(() => validateRecord("people", [], { mode: "patch" })).toThrow("JSON object");
    expect(() => validateRecord("people", null)).toThrow("JSON object");
  });
});

describe("field types", () => {
  it("string: trims, folds line breaks, drops control characters, empty becomes null", () => {
    expect(createPerson({ headline: "  Builds\r\n\tthings\u0000 " }).headline).toBe(
      "Builds things",
    );
    expect(createPerson({ headline: "   " }).headline).toBeNull();
    expect(problems(() => createPerson({ headline: 7 }))).toEqual({ headline: "must be text" });
    expect(problems(() => createPerson({ headline: "x".repeat(161) }))).toEqual({
      headline: "too long (max 160 characters)",
    });
  });

  it("text: keeps line breaks", () => {
    expect(createPerson({ bio: " One\r\nTwo\n\nThree " }).bio).toBe("One\nTwo\n\nThree");
    expect(problems(() => createPerson({ bio: "x".repeat(1501) }))).toEqual({
      bio: "too long (max 1500 characters)",
    });
  });

  it("string: refuses a value far over the limit before cleaning it", () => {
    // Mostly whitespace, so it would clean down to one character.
    expect(problems(() => createPerson({ headline: `${" ".repeat(1000)}x` }))).toEqual({
      headline: "too long (max 160 characters)",
    });
    // A whole request body of spaces answers at once.
    const started = performance.now();
    expect(problems(() => createPerson({ headline: `${" ".repeat(400_000)}x` }))).toEqual({
      headline: "too long (max 160 characters)",
    });
    expect(performance.now() - started).toBeLessThan(100);
  });

  it("string: folds whitespace in linear time", () => {
    const fields = { note: { type: "string" } };
    const started = performance.now();
    expect(validateBody(fields, { note: `${" ".repeat(20_000)}x` })).toEqual({ note: "x" });
    expect(validateBody(fields, { note: ` a \t\n b${"\t ".repeat(5000)}c ` })).toEqual({
      note: "a b c",
    });
    expect(performance.now() - started).toBeLessThan(50);
    expect(problems(() => validateBody(fields, { note: " ".repeat(30_000) }))).toEqual({
      note: "too long",
    });
  });

  it("email: lowercased and checked", () => {
    const admin = { isAdmin: true };
    expect(createPerson({ email: " Pat.Brother@Cornell.EDU " }, admin).email).toBe(
      "pat.brother@cornell.edu",
    );
    expect(problems(() => createPerson({ email: "not an email" }, admin))).toEqual({
      email: "not a valid email",
    });
    expect(createPerson({ email: "pat.o'brien+ent@mail.example.com" }, admin).email).toBe(
      "pat.o'brien+ent@mail.example.com",
    );
    // Nothing a mailto: link would read as more recipients, a subject or a body.
    for (const email of [
      "judge@example.com?bcc=spy%40evil.example",
      "judge@example.com,spy@evil.example",
      "judge@example.com&body=hi",
      "judge%40x@example.com",
      "judge@example.com#x",
      "judge@example.com/x",
      "judge@example",
    ]) {
      expect(problems(() => createPerson({ email }, admin))).toEqual({
        email: "not a valid email",
      });
    }
  });

  it("url: http or https only, at most 500 characters", () => {
    expect(createPerson({ linkedin: "https://linkedin.com/in/pat" }).linkedin).toBe(
      "https://linkedin.com/in/pat",
    );
    for (const bad of ["javascript:alert(1)", "ftp://x.com", "linkedin.com/in/pat", "https://"]) {
      expect(problems(() => createPerson({ linkedin: bad }))).toEqual({
        linkedin: "must be an http(s) link",
      });
    }
    expect(problems(() => createPerson({ website: `https://x.com/${"a".repeat(490)}` }))).toEqual({
      website: "too long (max 500 characters)",
    });
  });

  it("urls: a list of links without repeats", () => {
    const links = ["https://a.com", "", "https://a.com", "https://b.com"];
    const values = validateRecord("interactions", {
      date: "2026-12-01",
      type: "coffee_chat",
      title: "Coffee",
      links,
    });
    expect(values.links).toEqual(["https://a.com", "https://b.com"]);
    const bad = { date: "2026-12-01", type: "coffee_chat", title: "x", links: ["mailto:a@b.c"] };
    expect(problems(() => validateRecord("interactions", bad))).toEqual({
      links: "must be an http(s) link",
    });
  });

  it("date: a real calendar date", () => {
    const base = { type: "coffee_chat", title: "Coffee" };
    expect(validateRecord("interactions", { ...base, date: "2024-02-29" }).date).toBe("2024-02-29");
    for (const bad of ["2026-02-30", "12/01/2026", "2026-1-5", 20261201]) {
      expect(problems(() => validateRecord("interactions", { ...base, date: bad }))).toEqual({
        date: "use a date like 2026-12-31",
      });
    }
  });

  it("year: 1950 to 2100, from a number or digits", () => {
    expect(createPerson({ gradYear: "2028" }).gradYear).toBe(2028);
    expect(createPerson({ gradYear: 2029 }).gradYear).toBe(2029);
    for (const bad of [1949, 2101, 2028.5, "20x8"]) {
      expect(problems(() => createPerson({ gradYear: bad }))).toEqual({
        gradYear: "must be a year from 1950 to 2100",
      });
    }
  });

  it("int: within the field's min and max", () => {
    const asAdmin = { isAdmin: true };
    expect(validateRecord("classes", { name: "Xi", order: 12 }, asAdmin).order).toBe(12);
    expect(problems(() => validateRecord("classes", { name: "Xi", order: 1000 }, asAdmin))).toEqual(
      { order: "must be a whole number from 0 to 999" },
    );
  });

  it("bool: true or false only", () => {
    expect(validateRecord("ventures", { name: "A", hiring: true }).hiring).toBe(true);
    expect(validateRecord("ventures", { name: "A", hiring: null }).hiring).toBe(false);
    expect(problems(() => validateRecord("ventures", { name: "A", hiring: "yes" }))).toEqual({
      hiring: "must be true or false",
    });
  });

  it("enum: one of the options", () => {
    expect(problems(() => createPerson({ status: "president" }))).toEqual({
      status: "not one of the options",
    });
    expect(createPerson({ status: "alumni" }).status).toBe("alumni");
  });

  it("enumList: options only, without repeats", () => {
    const values = createPerson({ openTo: ["mentoring", "mentoring", "hiring"] });
    expect(values.openTo).toEqual(["mentoring", "hiring"]);
    expect(problems(() => createPerson({ openTo: ["mentoring", "bribes"] }))).toEqual({
      openTo: "not one of the options",
    });
    expect(problems(() => createPerson({ openTo: "mentoring" }))).toEqual({
      openTo: "must be a list",
    });
  });

  it("tags: repeats dropped without case, first spelling kept, limits checked", () => {
    const values = createPerson({
      industries: ["FinTech", " fintech ", "AI  Safety", "", "ai safety"],
    });
    expect(values.industries).toEqual(["FinTech", "AI Safety"]);
    const many = Array.from({ length: 13 }, (_, index) => `Industry ${index}`);
    expect(problems(() => createPerson({ industries: many }))).toEqual({
      industries: "too many (max 12)",
    });
    expect(problems(() => createPerson({ skills: ["x".repeat(41)] }))).toEqual({
      skills: "too long (max 40 characters)",
    });
  });

  it("tags with options: those only, spelled as the list spells them, in the order sent", () => {
    const venture = (fields) => validateRecord("ventures", { name: "Example", ...fields });
    expect(venture({ sectors: [" fintech ", "AI", "FINTECH", "social  impact"] }).sectors).toEqual([
      "Fintech",
      "AI",
      "Social impact",
    ]);
    expect(venture({}).sectors).toEqual([]);
    expect(problems(() => venture({ sectors: ["Fintech", "Crypto"] }))).toEqual({
      sectors: "not one of the options",
    });
    expect(problems(() => venture({ sectors: ["AI", "B2B", "Media", "Climate"] }))).toEqual({
      sectors: "too many (max 3)",
    });
    expect(problems(() => venture({ category: "Fintech" }))).toEqual({
      category: "unknown field",
    });
  });

  it("ventures: status from its options, showOnSite for any member, false unless set", () => {
    const values = validateRecord("ventures", { name: "Example" });
    expect(values).toMatchObject({ status: null, showOnSite: false });
    const patch = validateRecord(
      "ventures",
      { status: "acquired", showOnSite: true },
      { mode: "patch", isAdmin: false },
    );
    expect(patch).toEqual({ status: "acquired", showOnSite: true });
    expect(problems(() => validateRecord("ventures", { name: "X", status: "launched" }))).toEqual({
      status: "not one of the options",
    });
    expect(problems(() => validateRecord("ventures", { name: "X", showOnSite: "yes" }))).toEqual({
      showOnSite: "must be true or false",
    });
  });

  it("ref and refs: ids of the right collection", () => {
    expect(createPerson({ bigId: PERSON }).bigId).toBe(PERSON);
    expect(problems(() => createPerson({ bigId: VENTURE }))).toEqual({ bigId: "not a valid id" });
    const venture = validateRecord("ventures", { name: "A", founderIds: [PERSON, PERSON] });
    expect(venture.founderIds).toEqual([PERSON]);
    expect(
      problems(() => validateRecord("ventures", { name: "A", founderIds: [CONTACT] })),
    ).toEqual({
      founderIds: "not a valid id",
    });
  });

  it("objects: validated per item, blank items dropped, errors keyed by path", () => {
    const values = createPerson({
      experience: [
        { title: " Analyst ", org: "Bank", start: "2025", end: "", description: "" },
        { title: "", org: "", start: "", end: "", description: "" },
      ],
    });
    expect(values.experience).toEqual([
      { title: "Analyst", org: "Bank", start: "2025", end: null, description: null },
    ]);
    expect(problems(() => createPerson({ experience: [{ title: "Analyst" }, "x"] }))).toEqual({
      "experience.0.org": "required",
      "experience.1": "must be an object",
    });
    expect(
      problems(() => createPerson({ experience: [{ title: "A", org: "B", salary: 1 }] })),
    ).toEqual({
      "experience.0.salary": "unknown field",
    });
  });

  it("objects: refs inside are checked too", () => {
    const competition = {
      name: "Pitch night",
      placements: [{ place: "1st", ventureId: VENTURE, personIds: [PERSON] }],
    };
    expect(validateRecord("competitions", competition).placements[0]).toMatchObject({
      ventureId: VENTURE,
      personIds: [PERSON],
    });
    const bad = { name: "x", placements: [{ place: "1st", ventureId: PERSON }] };
    expect(problems(() => validateRecord("competitions", bad))).toEqual({
      "placements.0.ventureId": "not a valid id",
    });
  });

  it("photo: a site path or an upload id", () => {
    expect(createPerson({ photo: "/headshots/pat-brother.webp" }).photo).toBe(
      "/headshots/pat-brother.webp",
    );
    expect(createPerson({ photo: "/headshots/pat-o'brien.webp" }).photo).toBe(
      "/headshots/pat-o'brien.webp",
    );
    expect(createPerson({ photo: "upload:AAAAAAAAAAAAAAAAAAAAAA" }).photo).toBe(
      "upload:AAAAAAAAAAAAAAAAAAAAAA",
    );
    const bad = [
      "/../etc/passwd",
      "//evil.example/x.png",
      "https://evil.example/x.png",
      "upload:short",
      "headshots/x.webp",
      "/x y.png",
      '/x"y.png',
      "/x(y).png",
    ];
    for (const photo of bad) {
      expect(problems(() => createPerson({ photo }))).toEqual({ photo: "not a valid photo" });
    }
  });

  it("sources: kind, ref and asOf, at most 10", () => {
    const values = createPerson({
      sources: [{ kind: "linkedin", ref: "https://linkedin.com/in/pat", asOf: "2026-12-01" }, {}],
    });
    expect(values.sources).toEqual([
      { kind: "linkedin", ref: "https://linkedin.com/in/pat", asOf: "2026-12-01" },
    ]);
    const tooMany = Array.from({ length: 11 }, (_, index) => ({ kind: "web", ref: `r${index}` }));
    expect(problems(() => createPerson({ sources: tooMany }))).toEqual({
      sources: "too many (max 10)",
    });
    expect(problems(() => createPerson({ sources: [{ kind: "x".repeat(21) }] }))).toEqual({
      "sources.0.kind": "too long (max 20 characters)",
    });
    expect(problems(() => createPerson({ sources: [{ kind: "web", asOf: "yesterday" }] }))).toEqual(
      {
        "sources.0.asOf": "use a date like 2026-12-31",
      },
    );
  });

  it("netid: lowercased and shaped like a Cornell NetID", () => {
    const admin = { isAdmin: true };
    expect(createPerson({ netid: "ABC123" }, admin).netid).toBe("abc123");
    for (const bad of ["a1", "abcde1", "abc", "abc1234567", "ab-12"]) {
      expect(problems(() => createPerson({ netid: bad }, admin))).toEqual({
        netid: "not a valid NetID",
      });
    }
  });

  it("report at most 50 problems", () => {
    const input = Object.fromEntries(Array.from({ length: 70 }, (_, index) => [`f${index}`, 1]));
    expect(Object.keys(problems(() => createPerson(input)))).toHaveLength(50);
  });
});

describe("a venture's name and other founders", () => {
  it("refuse characters that show as blank or only change the one before them", () => {
    const blanks = ["\u115F", "\u1160", "\u3164", "\uFFA0", "\u2800", "\u034F"];
    const selectors = ["\uFE0F", "\uFE00", "\u{E0100}", "\u180B", "\u180F"];
    for (const char of [...blanks, ...selectors]) {
      for (const [field, value] of [
        ["name", `Fran${char}Labs`],
        ["otherFounders", `Ann${char}Roe`],
      ]) {
        const fields = problems(() =>
          validateRecord("ventures", { [field]: value }, { mode: "patch" }),
        );
        expect([JSON.stringify(value), fields]).toEqual([
          JSON.stringify(value),
          { [field]: "has a hidden character" },
        ]);
      }
    }
    expect(problems(() => validateRecord("ventures", { name: "Fran\u00A0Labs" }))).toBeNull();
  });
});

describe("a person's name and pledge class", () => {
  it("refuse hidden characters, since the Brothers page shows them as soon as they are saved", () => {
    for (const char of ["\u202E", "\u200B", "\u2028", "\u3164", "\uFE0F"]) {
      for (const [field, value] of [
        ["name", `Pat${char}Example`],
        ["pledgeClass", `X${char}i`],
      ]) {
        const fields = problems(() =>
          validateRecord("people", { [field]: value }, { mode: "patch" }),
        );
        expect([JSON.stringify(value), fields]).toEqual([
          JSON.stringify(value),
          { [field]: "has a hidden character" },
        ]);
      }
    }
    const fine = { name: "Jos\u00E9 N\u00FA\u00F1ez", pledgeClass: "Xi" };
    expect(problems(() => validateRecord("people", fine, { mode: "patch" }))).toBeNull();
  });
});

describe("validateBody", () => {
  const fields = {
    password: { type: "secret", required: true, min: 8, max: 20 },
    label: { type: "string", max: 5 },
  };

  it("keeps secrets exactly as typed and checks their length", () => {
    expect(validateBody(fields, { password: "  spaced  " })).toEqual({
      password: "  spaced  ",
      label: null,
    });
    expect(problems(() => validateBody(fields, { password: "short" }))).toEqual({
      password: "too short (min 8 characters)",
    });
    expect(problems(() => validateBody(fields, {}))).toEqual({ password: "required" });
    expect(problems(() => validateBody(fields, { password: "longenough", extra: 1 }))).toEqual({
      extra: "unknown field",
    });
  });
});

describe("validateImport", () => {
  const person = (fields = {}) => ({
    id: newRecordId("people"),
    name: "Imported",
    status: "alumni",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdBy: "Admin",
    updatedBy: "Admin",
    deletedAt: null,
    version: 3,
    claimed: false,
    reviewedAt: null,
    enrichedFields: ["headline"],
    ...fields,
  });

  it("accepts an export: drops bookkeeping, keeps ids, history and enrichedFields", () => {
    const record = person({ reviewedAt: "2026-03-01T12:00:00+01:00" });
    const { collections, skipped } = validateImport({ people: [record] });
    expect(skipped).toEqual({});
    expect(collections.people[0]).toMatchObject({
      id: record.id,
      name: "Imported",
      createdAt: "2026-01-01T00:00:00.000Z",
      createdBy: "Admin",
      reviewedAt: "2026-03-01T11:00:00.000Z",
      enrichedFields: ["headline"],
    });
    for (const dropped of ["version", "deletedAt", "updatedAt", "updatedBy", "claimed"]) {
      expect(collections.people[0]).not.toHaveProperty(dropped);
    }
    // The author's person comes with the author's name; who changed it last never does.
    const author = newRecordId("people");
    const signed = validateImport({
      people: [
        person({ createdByPersonId: author, updatedByPersonId: author }),
        person({ createdBy: null, createdByPersonId: author }),
        person({ createdByPersonId: null }),
      ],
    }).collections.people;
    expect(signed[0]).toMatchObject({ createdBy: "Admin", createdByPersonId: author });
    expect(signed[0]).not.toHaveProperty("updatedByPersonId");
    expect(signed[1]).not.toHaveProperty("createdByPersonId");
    expect(signed[2]).toMatchObject({ createdBy: "Admin" });
    expect(signed[2]).not.toHaveProperty("createdByPersonId");
    // Only people are reviewed; a missing creation time or author means "now, by the importer".
    const venture = { id: newRecordId("ventures"), name: "Acme", reviewedAt: null };
    const plain = validateImport({
      people: [person({ createdAt: null, createdBy: null })],
      ventures: [venture],
    }).collections;
    expect(plain.people[0]).not.toHaveProperty("createdAt");
    expect(plain.people[0]).not.toHaveProperty("createdBy");
    expect(plain.ventures).toEqual([{ id: venture.id, name: "Acme" }]);
  });

  it("checks the history it keeps", () => {
    const fields = problems(() =>
      validateImport({
        people: [
          person({ createdAt: "yesterday" }),
          person({ createdBy: "x".repeat(121) }),
          person({ createdByPersonId: "someone" }),
        ],
      }),
    );
    expect(fields).toEqual({
      "people.0.createdAt": "use a time like 2026-12-31T12:00:00Z",
      "people.1.createdBy": "too long (max 120 characters)",
      "people.2.createdByPersonId": "not a valid id",
    });
  });

  it("keeps a partial record partial, so an enrichment batch merges", () => {
    const id = newRecordId("people");
    const batch = validateImport({
      people: [
        {
          id,
          linkedin: " https://www.linkedin.com/in/someone ",
          interests: ["Climate", "climate"],
          sources: [{ kind: "linkedin", ref: "https://www.linkedin.com/in/someone" }],
          enrichedFields: ["linkedin", "interests", "linkedin"],
        },
      ],
    });
    expect(batch.collections.people).toEqual([
      {
        id,
        linkedin: "https://www.linkedin.com/in/someone",
        interests: ["Climate"],
        sources: [{ kind: "linkedin", ref: "https://www.linkedin.com/in/someone", asOf: null }],
        enrichedFields: ["linkedin", "interests"],
      },
    ]);
    const plain = validateImport({ people: [{ id, headline: "Founder" }] });
    expect(plain.collections.people).toEqual([{ id, headline: "Founder" }]);
    expect(problems(() => validateImport({ people: [{ id, name: " " }] }))).toEqual({
      "people.0.name": "required",
    });
  });

  it("skips deleted records", () => {
    const result = validateImport({
      people: [person(), person({ deletedAt: "2026-02-01T00:00:00Z" })],
    });
    expect(result.collections.people).toHaveLength(1);
    expect(result.skipped).toEqual({ people: 1 });
  });

  it("keeps deleted records and their deletedAt for db:seed", () => {
    const deleted = person({ deletedAt: "2026-02-01T00:00:00Z" });
    const result = validateImport({ people: [deleted] }, { keepDeleted: true });
    expect(result.skipped).toEqual({});
    expect(result.collections.people).toMatchObject([
      { id: deleted.id, deletedAt: "2026-02-01T00:00:00.000Z" },
    ]);
  });

  it("refuses unknown collections, bad ids, repeated ids and unknown enriched fields", () => {
    const repeated = person();
    const fields = problems(() =>
      validateImport({
        accounts: [],
        ventures: "x",
        people: [
          repeated,
          repeated,
          person({ id: "v_abcdefghij" }),
          person({ enrichedFields: ["salary"] }),
          person({ status: "king" }),
          person({ enrichedFields: ["headline", "email"] }),
          person({ enrichedFields: ["netid"] }),
        ],
      }),
    );
    expect(fields).toEqual({
      accounts: "unknown collection",
      ventures: "must be a list",
      "people.1.id": "repeated id",
      "people.2.id": "not a valid id",
      "people.3.enrichedFields": "lists a field people don't have",
      "people.4.status": "not one of the options",
      "people.5.enrichedFields": "email and netid can't be marked enriched",
      "people.6.enrichedFields": "email and netid can't be marked enriched",
    });
  });

  it("turns an older file's venture category into sectors, as migration 0005 does", () => {
    const venture = (n, fields) => ({ id: `v_legacy000${n}`, name: "Old", ...fields });
    const { collections } = validateImport({
      ventures: [
        venture(1, { category: "Health" }),
        venture(2, { category: "Food & Beverage" }),
        venture(3, { category: "Tech" }),
        venture(4, { category: null }),
        venture(5, { category: "Health", sectors: ["AI", "B2B"] }),
        venture(6, { name: "Newer file" }),
      ],
    });
    expect(collections.ventures.map(({ id, sectors }) => [id, sectors])).toEqual([
      ["v_legacy0001", ["Healthcare"]],
      ["v_legacy0002", ["Consumer goods"]],
      ["v_legacy0003", []],
      ["v_legacy0004", []],
      ["v_legacy0005", ["AI", "B2B"]],
      ["v_legacy0006", undefined],
    ]);
    for (const record of collections.ventures) expect(record).not.toHaveProperty("category");
  });

  it("refuses a venture category that never was one", () => {
    expect(
      problems(() =>
        validateImport({ ventures: [{ id: VENTURE, name: "Old", category: "Crypto" }] }),
      ),
    ).toEqual({ "ventures.0.category": "not one of the options" });
  });

  it("needs an object of collections", () => {
    expect(problems(() => validateImport([]))).toEqual({ collections: "must be an object" });
  });
});
