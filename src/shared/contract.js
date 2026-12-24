// What the site needs from the portal's data contract. This is the only file outside the portal
// that reads portal-api/: when the portal moves to its own repo, these values stay here.
import { SCHEMA } from "../../portal-api/lib/schema.js";

export {
  GREEK_LETTERS,
  ID_PREFIX,
  PROGRAM_SUGGESTIONS,
  VENTURE_SECTORS,
  VENTURE_STATUSES,
  classIndex,
  isSitePhoto,
  ventureNameKey,
} from "../../portal-api/lib/schema.js";

// Up to this many sectors per venture, most important first.
export const MAX_SECTORS = SCHEMA.ventures.fields.sectors.maxItems;

// The longest program name a venture can list.
export const MAX_PROGRAM_LENGTH = SCHEMA.ventures.fields.programs.max;
