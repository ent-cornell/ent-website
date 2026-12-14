// The venture options the portal's forms and filters use, and the public Student Ventures page
// too. The lists come from the API's contract (portal-api/lib/schema.js), which checks them;
// this file adds only what the site shows with them.
import { SCHEMA, VENTURE_STAGES } from "../../../portal-api/lib/schema.js";

export {
  PROGRAM_SUGGESTIONS,
  VENTURE_SECTORS,
  VENTURE_STATUSES,
} from "../../../portal-api/lib/schema.js";

// Up to this many sectors per venture, most important first.
export const MAX_SECTORS = SCHEMA.ventures.fields.sectors.maxItems;

// The longest program name a venture can list.
export const MAX_PROGRAM_LENGTH = SCHEMA.ventures.fields.programs.max;

// What each sector covers, shown when a member picks one. A test checks it names every sector.
export const SECTOR_RUBRIC = {
  AI: "The product's core is machine learning.",
  B2B: "Sells mainly to businesses or institutions.",
  "Consumer apps": "Software for individuals.",
  "Consumer goods": "Physical products for consumers: fashion, food and drink, beauty, retail.",
  Fintech: "Payments, banking, investing, insurance, crypto.",
  Healthcare: "Care, medical devices, digital health, wellness.",
  Biotech: "Life sciences, drugs, diagnostics, lab tools.",
  Deeptech: "Hard engineering or science: hardware, robotics, materials, space, energy tech.",
  Climate: "Sustainability, energy, environment.",
  Education: "Learning and edtech.",
  Hospitality: "Travel, stays, restaurants, bars, venues and events.",
  Marketplaces: "Platforms matching two sides.",
  Media: "Content, entertainment, creative work.",
  "Social impact": "Mission-first or nonprofit.",
};

// The stages a form offers. Acquired and closed are a venture's status instead.
export const STAGE_OPTIONS = VENTURE_STAGES.filter(
  ({ value }) => !["acquired", "closed"].includes(value),
);
