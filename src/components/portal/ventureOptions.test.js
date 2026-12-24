import { describe, expect, it } from "vitest";
import * as schema from "../../../portal-api/lib/schema.js";
import * as contract from "../../shared/contract";
import { SECTOR_RUBRIC, STAGE_OPTIONS } from "./ventureOptions";

describe("venture options", () => {
  it("takes its options from the API's schema and explains every sector", () => {
    expect(contract.VENTURE_SECTORS).toBe(schema.VENTURE_SECTORS);
    expect(contract.VENTURE_STATUSES).toBe(schema.VENTURE_STATUSES);
    expect(contract.PROGRAM_SUGGESTIONS).toBe(schema.PROGRAM_SUGGESTIONS);
    expect(contract.MAX_SECTORS).toBe(schema.SCHEMA.ventures.fields.sectors.maxItems);
    expect(contract.MAX_PROGRAM_LENGTH).toBe(schema.SCHEMA.ventures.fields.programs.max);
    expect(Object.keys(SECTOR_RUBRIC)).toEqual(schema.VENTURE_SECTORS);
    expect(STAGE_OPTIONS).toEqual(
      schema.VENTURE_STAGES.filter((s) => !["acquired", "closed"].includes(s.value)),
    );
  });
});
