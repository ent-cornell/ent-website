// The brothers portal's data contract, shared by the API (validation) and the site (forms,
// labels and filters). Pure data and small helpers, with no Node or browser APIs, so both
// sides import the same file and can never disagree about a field.
//
// Every record also carries system fields the server sets: id, createdAt, updatedAt,
// createdBy, updatedBy and deletedAt. People also carry `claimed`, true once a member's own
// sign-in is linked to the profile; see the README.

export const COLLECTIONS = [
  "people",
  "ventures",
  "contacts",
  "interactions",
  "competitions",
  "resources",
  "classes",
];

// The collections an admin approves for entcornell.com: a venture for the Student Ventures page,
// a person for the Brothers page (showOnSite, siteApproved and siteApprovedAt on both).
export const SITE_APPROVAL = new Set(["people", "ventures"]);

// Record ids look like `p_k3x9m2q7wd`: the collection's prefix, then 10 random characters.
export const ID_PREFIX = {
  people: "p",
  ventures: "v",
  contacts: "c",
  interactions: "i",
  competitions: "pc",
  resources: "r",
  classes: "k",
};

export const ID_PATTERN = /^(p|v|c|i|pc|r|k)_[a-z0-9]{10}$/;

export const LIMITS = {
  maxRecordsPerCollection: 5000,
  maxBodyBytes: 256 * 1024,
  maxImportBytes: 4 * 1024 * 1024,
  maxPhotoBytes: 1_500_000,
  minPasswordLength: 8,
  maxActorLength: 80,
};

export const PERSON_STATUS = [
  { value: "new_member", label: "New member" },
  { value: "active", label: "Active brother" },
  { value: "away", label: "Away" },
  { value: "alumni", label: "Alumni" },
];

// The people the Brothers page on entcornell.com may list (GET /public/people): current members.
// Alumni leave it.
export const SITE_PERSON_STATUSES = ["active", "new_member", "away"];

// Whether a person's card is on the Brothers page today (GET /public/people lists them): a
// live current member, not hidden, who shows the card and whom an admin approved.
export function isSiteCardShown(person) {
  return Boolean(
    person &&
    !person.deletedAt &&
    !person.hidden &&
    person.showOnSite &&
    person.siteApprovedAt &&
    SITE_PERSON_STATUSES.includes(person.status),
  );
}

export const OPEN_TO = [
  { value: "coffee_chats", label: "Coffee chats" },
  { value: "mentoring", label: "Mentoring" },
  { value: "referrals", label: "Referrals" },
  { value: "cofounder", label: "Finding a cofounder" },
  { value: "hiring", label: "Hiring" },
  { value: "advising", label: "Advising ventures" },
];

// A venture's sectors, most important first (at most 3). The public Student Ventures page
// filters on them, so the list stays short and every venture fits in one to three of them.
export const VENTURE_SECTORS = [
  "AI",
  "B2B",
  "Consumer apps",
  "Consumer goods",
  "Fintech",
  "Healthcare",
  "Biotech",
  "Deeptech",
  "Climate",
  "Education",
  "Hospitality",
  "Marketplaces",
  "Media",
  "Social impact",
];

// Where a venture stands today, as the public page shows it.
export const VENTURE_STATUSES = [
  { value: "active", label: "Active" },
  { value: "acquired", label: "Acquired" },
  { value: "closed", label: "Closed" },
];

// Programs and accelerators the forms suggest for `programs`, which takes any name.
export const PROGRAM_SUGGESTIONS = [
  "eLab",
  "Pre-eLab",
  "Life Changing Labs",
  "Cornell Tech Startup Studio",
  "Kessler Fellows",
  "Big Red Ventures",
];

export const VENTURE_STAGES = [
  { value: "idea", label: "Idea" },
  { value: "building", label: "Building" },
  { value: "launched", label: "Launched" },
  { value: "revenue", label: "Revenue" },
  { value: "funded", label: "Funded" },
  { value: "acquired", label: "Acquired" },
  { value: "closed", label: "Closed" },
];

export const CONTACT_CATEGORIES = [
  { value: "investor", label: "Investor / VC" },
  { value: "founder", label: "Founder" },
  { value: "operator", label: "Operator / executive" },
  { value: "corporate", label: "Corporate partner" },
  { value: "faculty", label: "Faculty / staff" },
  { value: "program", label: "Cornell program" },
  { value: "recruiter", label: "Recruiter" },
  { value: "alumni", label: "Cornell alum (not ENT)" },
  { value: "other", label: "Other" },
];

export const WARMTH = [
  { value: "cold", label: "Cold" },
  { value: "warm", label: "Warm" },
  { value: "strong", label: "Strong" },
];

export const INTERACTION_TYPES = [
  { value: "speaker", label: "Speaker event" },
  { value: "judge", label: "Pitch comp judge" },
  { value: "trek", label: "Trek / company visit" },
  { value: "workshop", label: "Workshop" },
  { value: "panel", label: "Panel" },
  { value: "coffee_chat", label: "Coffee chat" },
  { value: "mentorship", label: "Mentorship" },
  { value: "sponsorship", label: "Sponsorship" },
  { value: "outreach", label: "Outreach" },
  { value: "networking", label: "Networking event" },
  { value: "other", label: "Other" },
];

export const RESOURCE_CATEGORIES = [
  { value: "nme", label: "NME curriculum" },
  { value: "pitching", label: "Pitching and decks" },
  { value: "fundraising", label: "Fundraising" },
  { value: "legal", label: "Legal and incorporation" },
  { value: "product", label: "Product and engineering" },
  { value: "design", label: "Design and branding" },
  { value: "growth", label: "Marketing and growth" },
  { value: "cornell", label: "Cornell programs" },
  { value: "perks", label: "Perks and credits" },
  { value: "careers", label: "Recruiting and careers" },
  { value: "templates", label: "Templates" },
  { value: "reading", label: "Reading" },
  { value: "other", label: "Other" },
];

// Field types and what the server accepts for each:
//   string  one line, trimmed, at most `max` characters
//   text    multi-line, trimmed, at most `max` characters
//   email   an email address, lowercased
//   url     an absolute http(s) URL, at most 500 characters
//   urls    a list of such URLs, at most `maxItems`
//   date    YYYY-MM-DD
//   year    a whole year from 1950 to 2100
//   int     a whole number from `min` to `max`
//   bool    true or false
//   enum    one `options` value
//   enumList  a list of `options` values, no repeats
//   tags    a list of short strings (each at most `max`), at most `maxItems`, no repeats;
//           with `options` (a list of strings), only those, spelled as the list spells them
//   ref     the id of one record in collection `of`
//   refs    ids of records in collection `of`, at most `maxItems`, no repeats
//   objects a list of objects shaped by `fields`, at most `maxItems`
//   photo   a site image path ("/headshots-fall2026/x.webp", isSitePhoto) or an upload ("upload:<id>")
//   sources where a fact came from: [{ kind, ref, asOf }], at most 10
// Fields marked `adminOnly` can only be set by an admin session.
// Fields marked `virtual` have no column of their own: the store turns them into others.
// Fields marked `signIn` match a Google sign-in to the person, so only an admin sets them on
// someone else's profile; a member may set them on their own. Fields marked `ownOnly` follow
// the same rule: a member's own choices about their public card.
// Fields marked `membersOnly` are left out for sessions that only know the shared password.
// Fields marked `cardOnly` (a card's note and class order, which admins write) reach anyone but
// an admin only while the card is on the Brothers page (isSiteCardShown), and the member's own.
const SOURCES = { type: "sources", label: "Sources" };

export const SCHEMA = {
  people: {
    label: "People",
    singular: "Person",
    titleField: "name",
    fields: {
      name: { type: "string", label: "Full name", max: 120, required: true },
      status: { type: "enum", label: "Status", options: PERSON_STATUS, required: true },
      pledgeClass: { type: "string", label: "Pledge class", max: 40 },
      gradYear: { type: "year", label: "Graduation year" },
      // A member's Google sign-in is matched against email and netid@cornell.edu.
      email: { type: "email", label: "Email", membersOnly: true, signIn: true },
      netid: { type: "string", label: "Cornell NetID", max: 12, membersOnly: true, signIn: true },
      majors: { type: "string", label: "Major(s)", max: 200 },
      minors: { type: "string", label: "Minor(s)", max: 200 },
      college: { type: "string", label: "College", max: 120 },
      hometown: { type: "string", label: "Hometown", max: 120 },
      location: { type: "string", label: "Current city", max: 120 },
      headline: { type: "string", label: "Headline", max: 160 },
      currentTitle: { type: "string", label: "Current title", max: 120 },
      currentCompany: { type: "string", label: "Current company", max: 120 },
      industries: { type: "tags", label: "Industries", max: 40, maxItems: 12 },
      skills: { type: "tags", label: "Skills", max: 40, maxItems: 20 },
      interests: { type: "tags", label: "Interests", max: 40, maxItems: 15 },
      experience: {
        type: "objects",
        label: "Experience",
        maxItems: 15,
        fields: {
          title: { type: "string", label: "Title", max: 120, required: true },
          org: { type: "string", label: "Organization", max: 120, required: true },
          start: { type: "string", label: "Start", max: 20 },
          end: { type: "string", label: "End", max: 20 },
          description: { type: "text", label: "Description", max: 400 },
        },
      },
      positions: {
        type: "objects",
        label: "ENT positions",
        maxItems: 10,
        fields: {
          title: { type: "string", label: "Position", max: 80, required: true },
          term: { type: "string", label: "Term", max: 40 },
        },
      },
      linkedin: { type: "url", label: "LinkedIn" },
      website: { type: "url", label: "Website" },
      bio: { type: "text", label: "Bio", max: 1500 },
      askMeAbout: { type: "text", label: "Ask me about", max: 400 },
      lookingFor: { type: "text", label: "Looking for", max: 400, membersOnly: true },
      openTo: { type: "enumList", label: "Open to", options: OPEN_TO },
      involvement: { type: "text", label: "Campus involvement", max: 400 },
      hobbies: { type: "text", label: "Hobbies", max: 400 },
      // The lineage map draws a tree from bigId: a person's big, and through them the line.
      // The server rejects a big that would make a loop (yourself, or one of your littles).
      bigId: { type: "ref", label: "Big", of: "people" },
      family: { type: "string", label: "Family name", max: 60 },
      photo: { type: "photo", label: "Photo" },
      hidden: { type: "bool", label: "Hidden from the directory", adminOnly: true },
      // The member's card on entcornell.com/brothers (GET /public/people): shown when the member
      // turns showOnSite on and an admin approves it (siteApproved), with only the card's fields:
      // name, photo, pledge class, graduation year, majors, minors, involvement and hobbies, and
      // the email only with showEmailOnSite. `ownOnly` fields are set by the member on their own
      // profile and by admins, never by a member on someone else's.
      showOnSite: { type: "bool", label: "Show my profile on entcornell.com", ownOnly: true },
      showEmailOnSite: { type: "bool", label: "Show my email on entcornell.com", ownOnly: true },
      // Where the card's crop sits on the photo, from the top (0) to the bottom (100).
      photoFocus: { type: "int", label: "Photo position", min: 0, max: 100, ownOnly: true },
      // The e-board role the card shows ("President"), and where it comes in the e-board, lowest
      // first. Only admins set them.
      siteRole: {
        type: "string",
        label: "E-board role on entcornell.com",
        max: 60,
        adminOnly: true,
      },
      siteRoleOrder: { type: "int", label: "E-board order", min: 0, max: 999, adminOnly: true },
      // A short line the card shows above the name ("Currently Away"), and where the card comes
      // in its pledge class, lowest first. Only admins set them.
      siteNote: {
        type: "string",
        label: "Card note on entcornell.com",
        max: 60,
        adminOnly: true,
        cardOnly: true,
      },
      siteOrder: {
        type: "int",
        label: "Order in pledge class",
        min: 0,
        max: 999,
        adminOnly: true,
        cardOnly: true,
      },
      // As for ventures: not a column. A member's change to their name or photo, or turning their
      // email on, takes the approval away (siteApprovalChange); see the README.
      siteApproved: {
        type: "bool",
        label: "Approved for entcornell.com",
        adminOnly: true,
        virtual: true,
      },
      sources: SOURCES,
    },
  },
  ventures: {
    label: "Ventures",
    singular: "Venture",
    titleField: "name",
    fields: {
      name: { type: "string", label: "Name", max: 120, required: true },
      tagline: { type: "string", label: "One-liner", max: 200 },
      description: { type: "text", label: "Description", max: 2000 },
      sectors: { type: "tags", label: "Sectors", options: VENTURE_SECTORS, maxItems: 3 },
      stage: { type: "enum", label: "Stage", options: VENTURE_STAGES },
      status: { type: "enum", label: "Status", options: VENTURE_STATUSES },
      foundedYear: { type: "year", label: "Founded" },
      location: { type: "string", label: "Based in", max: 120 },
      founderIds: { type: "refs", label: "Founders in ENT", of: "people", maxItems: 10 },
      otherFounders: { type: "string", label: "Other founders", max: 200 },
      website: { type: "url", label: "Website" },
      instagram: { type: "url", label: "Instagram" },
      linkedin: { type: "url", label: "LinkedIn" },
      deckUrl: { type: "url", label: "Pitch deck", membersOnly: true },
      programs: { type: "tags", label: "Programs and accelerators", max: 60, maxItems: 10 },
      awards: { type: "tags", label: "Awards", max: 80, maxItems: 10 },
      funding: { type: "string", label: "Funding", max: 120, membersOnly: true },
      hiring: { type: "bool", label: "Hiring" },
      lookingFor: { type: "text", label: "Looking for", max: 400, membersOnly: true },
      logo: { type: "photo", label: "Logo" },
      // GET /public/ventures lists the venture on entcornell.com, with only its public fields.
      showOnSite: { type: "bool", label: "Show on entcornell.com" },
      // An admin's check before the venture shows on entcornell.com: GET /public/ventures lists
      // only ventures with showOnSite and an approval. Not a column (`virtual`): true approves
      // it now, false takes the approval away, and the server keeps when and who
      // (siteApprovedAt, siteApprovedBy). A member's change to the founders, the name, the
      // other founders or the logo takes it away too (siteApprovalChange); see the README.
      siteApproved: {
        type: "bool",
        label: "Approved for entcornell.com",
        adminOnly: true,
        virtual: true,
      },
      sources: SOURCES,
    },
  },
  contacts: {
    label: "Network",
    singular: "Professional",
    titleField: "name",
    fields: {
      name: { type: "string", label: "Full name", max: 120, required: true },
      title: { type: "string", label: "Title", max: 120 },
      organization: { type: "string", label: "Organization", max: 120 },
      category: { type: "enum", label: "Category", options: CONTACT_CATEGORIES },
      email: { type: "email", label: "Email", membersOnly: true },
      linkedin: { type: "url", label: "LinkedIn" },
      website: { type: "url", label: "Website" },
      location: { type: "string", label: "City", max: 120 },
      tags: { type: "tags", label: "Tags", max: 40, maxItems: 10 },
      canHelpWith: { type: "text", label: "Can help with", max: 400 },
      notes: { type: "text", label: "Notes", max: 2000, membersOnly: true },
      ownerIds: { type: "refs", label: "Point of contact", of: "people", maxItems: 10 },
      warmth: { type: "enum", label: "Relationship", options: WARMTH },
      doNotContact: { type: "bool", label: "Do not contact" },
      sources: SOURCES,
    },
  },
  interactions: {
    label: "Interactions",
    singular: "Interaction",
    titleField: "title",
    fields: {
      date: { type: "date", label: "Date", required: true },
      type: { type: "enum", label: "Type", options: INTERACTION_TYPES, required: true },
      title: { type: "string", label: "Title", max: 160, required: true },
      organization: { type: "string", label: "Organization", max: 120 },
      contactIds: { type: "refs", label: "Professionals", of: "contacts", maxItems: 20 },
      personIds: { type: "refs", label: "Brothers involved", of: "people", maxItems: 60 },
      summary: { type: "text", label: "What happened", max: 2000 },
      outcome: { type: "text", label: "Outcome and follow-ups", max: 600 },
      links: { type: "urls", label: "Links", maxItems: 5 },
      sources: SOURCES,
    },
  },
  competitions: {
    label: "Pitch competitions",
    singular: "Pitch competition",
    titleField: "name",
    fields: {
      name: { type: "string", label: "Name", max: 120, required: true },
      date: { type: "date", label: "Date" },
      semester: { type: "string", label: "Semester", max: 40 },
      pledgeClass: { type: "string", label: "Pledge class", max: 40 },
      location: { type: "string", label: "Location", max: 120 },
      format: { type: "text", label: "Format", max: 400 },
      judgeIds: { type: "refs", label: "Judges", of: "contacts", maxItems: 12 },
      judgeNames: { type: "string", label: "Other judges", max: 400 },
      placements: {
        type: "objects",
        label: "Results",
        maxItems: 10,
        fields: {
          place: { type: "string", label: "Place", max: 40, required: true },
          ventureId: { type: "ref", label: "Venture", of: "ventures" },
          ventureName: { type: "string", label: "Venture name", max: 120 },
          personIds: { type: "refs", label: "Team", of: "people", maxItems: 8 },
          teamNames: { type: "string", label: "Team (names)", max: 200 },
          prize: { type: "string", label: "Prize", max: 120 },
        },
      },
      notes: { type: "text", label: "Notes", max: 2000 },
      links: { type: "urls", label: "Links", maxItems: 5 },
      sources: SOURCES,
    },
  },
  resources: {
    label: "Resources",
    singular: "Resource",
    titleField: "title",
    fields: {
      title: { type: "string", label: "Title", max: 160, required: true },
      url: { type: "url", label: "Link" },
      category: {
        type: "enum",
        label: "Category",
        options: RESOURCE_CATEGORIES,
        required: true,
      },
      description: { type: "text", label: "Description", max: 600 },
      tags: { type: "tags", label: "Tags", max: 40, maxItems: 10 },
      pinned: { type: "bool", label: "Pinned" },
      sources: SOURCES,
    },
  },
  classes: {
    label: "Pledge classes",
    singular: "Pledge class",
    titleField: "name",
    fields: {
      // People belong to a class by its name, and when its semester ends the class's new
      // members turn active (lib/semester.js), so only admins name a class or set its semester.
      name: { type: "string", label: "Name", max: 40, required: true, adminOnly: true },
      semester: { type: "string", label: "Semester", max: 40, adminOnly: true },
      order: { type: "int", label: "Order", min: 0, max: 999 },
      notes: { type: "text", label: "Notes", max: 400 },
    },
  },
};

export const GREEK_LETTERS = [
  "Alpha",
  "Beta",
  "Gamma",
  "Delta",
  "Epsilon",
  "Zeta",
  "Eta",
  "Theta",
  "Iota",
  "Kappa",
  "Lambda",
  "Mu",
  "Nu",
  "Xi",
  "Omicron",
  "Pi",
  "Rho",
  "Sigma",
  "Tau",
  "Upsilon",
  "Phi",
  "Chi",
  "Psi",
  "Omega",
];

// The position of a class name in the Greek sequence: "Xi" is 13, "Alpha Beta" is 25.
// Returns -1 for a name that isn't one or two Greek letters.
export function classIndex(name) {
  const words = String(name ?? "")
    .replace(/\s+class$/i, "")
    .trim()
    .split(/\s+/)
    .map((word) =>
      GREEK_LETTERS.findIndex((letter) => letter.toLowerCase() === word.toLowerCase()),
    );
  if (words.length === 1 && words[0] >= 0) return words[0];
  if (words.length === 2 && words.every((index) => index >= 0)) {
    return GREEK_LETTERS.length * (words[0] + 1) + words[1];
  }
  return -1;
}

// The class after the latest one: after "Xi" comes "Omicron", after "Omega" "Alpha Alpha".
export function nextClassName(existingNames) {
  const latest = Math.max(-1, ...existingNames.map(classIndex));
  const next = latest + 1;
  if (next < GREEK_LETTERS.length) return GREEK_LETTERS[next];
  const first = Math.floor(next / GREEK_LETTERS.length) - 1;
  return `${GREEK_LETTERS[first]} ${GREEK_LETTERS[next % GREEK_LETTERS.length]}`;
}

// "2026-12-03" is "Fall 2026"; January to May is Spring, June to August Summer.
export function semesterForDate(date) {
  const match = /^(\d{4})-(\d{2})/.exec(String(date ?? ""));
  if (!match) return "";
  const month = Number(match[2]);
  const season = month <= 5 ? "Spring" : month <= 8 ? "Summer" : "Fall";
  return `${season} ${match[1]}`;
}

// Two live ventures can't share a name key: the name decomposed with compatibility folding
// (NFKD, so "é" is "e" and a combining accent, "Ｆ" and "𝐅" are "F", "ﬁ" is "fi" and "Ⅸ" is
// "IX"), with everything but the letters a to z and the digits removed, in lowercase. "Café
// Labs", "cafe-labs", "CAFE LABS!" and "Ｃａｆé Labs" are one venture. Letters of other scripts
// that look Latin (Cyrillic "а") are dropped like any other, so they are not caught. The API
// refuses a name whose key is empty, and the database keeps the same key (ventures.name_key,
// migration 0008), so the site can warn about a clash before saving with this same function.
export function ventureNameKey(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

// What a rename must keep for a venture to stay approved for entcornell.com (siteApproved): the
// name in NFC, in lowercase, with ASCII spaces and tabs trimmed and each run of them made one
// space. Only a change of letter case or of that spacing keeps it. Punctuation, symbols, emoji,
// accents and styled letters (full-width, mathematical) all change what the public page shows,
// so they count, even though ventureNameKey, which only keeps names apart, ignores them. So does
// any other space or invisible character (no-break, ideographic, line and paragraph
// separators, byte order mark), which JavaScript's \s would read as spacing.
export function approvalNameKey(name) {
  return String(name ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/^[ \t]+|[ \t]+$/g, "")
    .replace(/[ \t]+/g, " ");
}

// Trims and removes control characters (Postgres rejects NUL); one-line fields also turn each
// run of line breaks and tabs, with the spaces around it, into one space. The API cleans every
// text field this way before saving (validate.js), and the site cleans a value the same way to
// judge what a save would change. Splitting and trimming is linear; a regex with \s* on both
// sides of the breaks backtracks quadratically over long runs of spaces.
export function cleanText(value, multiline = false) {
  let text = value.toWellFormed().replace(/\r\n?/g, "\n");
  if (!multiline) {
    text = text
      .split(/[\t\n]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .join(" ");
  }
  return text.replace(/\p{Cc}/gu, (char) => (char === "\n" || char === "\t" ? char : "")).trim();
}

// A photo or logo may be a file in the site's own image folders (public/ in this repo): page
// images, venture logos and the headshot folders, one per season. Nothing else: no API route
// (a member's photo there would skip the rule that a member links only their own upload), no
// "." or ".." segment a browser would resolve, no "//" and no other file the site serves.
// Apostrophes are allowed: the site has headshots named after surnames like O'Brien.
const SITE_PHOTO_FOLDER = /^(images|studentbusinesses|ventures|headshots(-[a-z]+[0-9]{4})?)$/;
const SITE_PHOTO_PART = /^[A-Za-z0-9_.'-]+$/;
export const MAX_SITE_PHOTO = 300;

export function isSitePhoto(value) {
  if (typeof value !== "string" || value.length > MAX_SITE_PHOTO) return false;
  const [root, folder, ...rest] = value.split("/");
  return (
    root === "" &&
    SITE_PHOTO_FOLDER.test(folder ?? "") &&
    rest.length > 0 &&
    rest.every((part) => SITE_PHOTO_PART.test(part) && part !== "." && part !== "..")
  );
}

export function optionLabel(options, value) {
  return options.find((option) => option.value === value)?.label ?? value ?? "";
}
