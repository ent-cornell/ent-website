import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import StudentVentures from "./StudentVentures";
import { studentventures } from "./StudentVenturesData";
import { MAX_SECTORS, VENTURE_SECTORS } from "./portal/ventureOptions";

const shown = () =>
  [...document.querySelectorAll(".venture-card .venture-caption")].map((c) => c.textContent);

describe("Student Ventures", () => {
  it("gives each venture up to three known sectors and no old category", () => {
    const problems = studentventures.flatMap(({ title, sectors = [], ...venture }) => [
      ...("category" in venture ? [`${title}: category`] : []),
      ...(sectors.length > MAX_SECTORS ? [`${title}: more than ${MAX_SECTORS}`] : []),
      ...(new Set(sectors).size < sectors.length ? [`${title}: a sector twice`] : []),
      ...sectors.filter((s) => !VENTURE_SECTORS.includes(s)).map((s) => `${title}: ${s}`),
    ]);
    expect(problems).toEqual([]);
  });

  it("filters by sector, showing a venture under each of its sectors", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <StudentVentures />
      </MemoryRouter>,
    );
    expect(shown()).toHaveLength(studentventures.length);

    const buttons = screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent);
    expect(buttons).toEqual(
      VENTURE_SECTORS.filter((s) => studentventures.some((v) => v.sectors?.includes(s))),
    );

    // Every venture with a second sector shows under it too.
    const multi = studentventures.find((v) => v.sectors?.length > 1);
    for (const sector of multi.sectors) {
      await user.click(screen.getByRole("button", { name: sector }));
      expect(shown()).toContain(multi.title);
      expect(shown()).toEqual(
        studentventures.filter((v) => v.sectors?.includes(sector)).map((v) => v.title),
      );
    }
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(shown()).toHaveLength(studentventures.length);
  });
});
