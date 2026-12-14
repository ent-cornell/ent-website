// The venture categories the portal's forms and filters use, and the public Student Ventures
// page too. The API checks the same lists (portal-api/lib/schema.js); change both together.

// Up to three per venture, most important first.
//   AI: the product's core is machine learning.
//   B2B: sells mainly to businesses or institutions.
//   Consumer apps: software for individuals.
//   Consumer goods: physical products for consumers (fashion, food and drink, beauty, retail).
//   Fintech: payments, banking, investing, insurance, crypto.
//   Healthcare: care, medical devices, digital health, wellness.
//   Biotech: life sciences, drugs, diagnostics, lab tools.
//   Deeptech: hard engineering or science (hardware, robotics, materials, space, energy tech).
//   Climate: sustainability, energy, environment.
//   Education: learning and edtech.
//   Marketplaces: platforms matching two sides.
//   Media: content, entertainment, creative work, events.
//   Social impact: mission-first or nonprofit.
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
  "Marketplaces",
  "Media",
  "Social impact",
];

export const MAX_SECTORS = 3;

export const VENTURE_STATUSES = [
  { value: "active", label: "Active" },
  { value: "acquired", label: "Acquired" },
  { value: "closed", label: "Closed" },
];

// Programs are free tags; these are offered in forms. eLab is spelled "eLab".
export const PROGRAM_SUGGESTIONS = [
  "eLab",
  "Pre-eLab",
  "Life Changing Labs",
  "Cornell Tech Startup Studio",
  "Kessler Fellows",
  "Big Red Ventures",
];
