// The values the site shares with the portal's data contract (server/lib/schema.js in
// ent-cornell/ent-portal). Change both when one changes.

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

// How the ids in the portal's feeds start.
export const ID_PREFIX = { people: "p", ventures: "v" };

export const PROGRAM_SUGGESTIONS = [
  "eLab",
  "Pre-eLab",
  "Life Changing Labs",
  "Cornell Tech Startup Studio",
  "Kessler Fellows",
  "Big Red Ventures",
];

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

export const VENTURE_STATUSES = [
  { value: "active", label: "Active" },
  { value: "acquired", label: "Acquired" },
  { value: "closed", label: "Closed" },
];

// Up to this many sectors per venture, most important first.
export const MAX_SECTORS = 3;

// The longest program name a venture can list.
export const MAX_PROGRAM_LENGTH = 60;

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

// Two names with the same key are one venture: accents, spaces, case and punctuation aside.
export function ventureNameKey(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

// A file in the site's image folders, and nothing else: no API route, no "." or ".." segment a
// browser would resolve, no "//". Apostrophes are allowed, for headshots like O'Brien's.
const SITE_PHOTO_FOLDER = /^(images|studentbusinesses|ventures|headshots(-[a-z]+[0-9]{4})?)$/;
const SITE_PHOTO_PART = /^[A-Za-z0-9_.'-]+$/;
const MAX_SITE_PHOTO = 300;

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
