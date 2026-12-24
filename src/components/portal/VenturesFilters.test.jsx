import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { VENTURE_SECTORS } from "../../shared/contract";

// The Ventures page's filters, in their popup. A fake portal API with made-up names and ids:
// the repository is public. The popup's own behavior is the same on /studentVentures
// (StudentVentures.test.jsx).
const READER = {
  authenticated: true,
  kind: "password",
  role: "reader",
  status: "active",
  account: null,
  person: null,
  expiresAt: null,
  features: { google: false },
};
const BOOTSTRAP = {
  people: [
    { id: "p_patexample", name: "Pat Example", status: "active", version: 1 },
    { id: "p_samexample", name: "Sam Sample", status: "active", version: 1 },
  ],
  ventures: [
    {
      id: "v_ledgerly00",
      name: "Ledgerly",
      sectors: ["Fintech", "B2B"],
      status: "active",
      foundedYear: 2025,
      founderIds: ["p_samexample"],
      programs: ["eLab"],
      hiring: true,
      createdAt: "2026-01-01T00:00:00Z",
      version: 4,
    },
    {
      id: "v_brightpth0",
      name: "Brightpath",
      sectors: ["AI", "Education"],
      status: "acquired",
      foundedYear: 2023,
      founderIds: ["p_patexample"],
      programs: ["Kessler Fellows"],
      createdAt: "2025-01-01T00:00:00Z",
      version: 2,
    },
  ],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function open(path) {
  const answers = { "auth/session": READER, bootstrap: BOOTSTRAP };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) => {
      const answer = answers[url.replace("/api/portal/", "").split("?")[0]];
      return answer ? json(answer) : json({ error: { code: "not_found", message: "No." } }, 404);
    }),
  );
  window.history.pushState({}, "", path);
  render(<App />);
  return { user: userEvent.setup() };
}
const shownVentures = () =>
  [...document.querySelectorAll(".portal-venture h2")].map((heading) => heading.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ventures page filters", () => {
  it("reads its filters from the address, shows them as chips and keeps them there", async () => {
    const { user } = open("/portal/ventures?sector=AI&sort=name");
    await screen.findByRole("heading", { name: "Brightpath" });
    expect(shownVentures()).toEqual(["Brightpath"]);
    const toggle = screen.getByRole("button", { name: "Filters, 1 on" });
    // The popup starts closed: the page shows the chips instead.
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const chips = within(screen.getByRole("list", { name: "Filters on" })).getAllByRole("button");
    expect(chips.map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Remove AI",
      "Remove Sort: A to Z",
      "Clear all",
    ]);
    await user.click(toggle);
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", popup.id);
    expect(popup).toHaveFocus();
    const group = (name) => within(popup).getByRole("group", { name });
    // Every sector and status, the programs the ventures carry, hiring and sort.
    expect(within(group("Sectors")).getAllByRole("button")).toHaveLength(VENTURE_SECTORS.length);
    expect(within(group("Status")).getAllByRole("button")).toHaveLength(3);
    const programs = within(group("Program")).getAllByRole("button");
    expect(programs.map((b) => b.textContent)).toEqual(["eLab", "Kessler Fellows"]);
    expect(within(group("Hiring")).getByRole("button", { name: "Hiring now" })).toBeVisible();
    await user.click(within(group("Sectors")).getByRole("button", { name: "Fintech" }));
    expect(shownVentures()).toEqual(["Brightpath", "Ledgerly"]);
    expect(window.location.search).toBe("?sector=AI&sector=Fintech&sort=name");
    expect(within(popup).getByRole("button", { name: "Show 2 ventures" })).toBeInTheDocument();
    await user.click(within(group("Sort by")).getByRole("button", { name: "Most recent" }));
    expect(shownVentures()).toEqual(["Ledgerly", "Brightpath"]);
    expect(window.location.search).toBe("?sector=AI&sector=Fintech");
    await user.click(within(group("Status")).getByRole("button", { name: "Acquired" }));
    expect(shownVentures()).toEqual(["Brightpath"]);
    expect(within(popup).getByRole("button", { name: "Show 1 venture" })).toBeInTheDocument();
    expect(toggle).toHaveAccessibleName("Filters, 3 on");
    await user.click(within(popup).getByRole("button", { name: "Clear all" }));
    expect(window.location.search).toBe("");
    expect(within(popup).getByRole("button", { name: "Clear all" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await user.click(within(popup).getByRole("button", { name: "Show 2 ventures" }));
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });
  it("searches founders and filters by program and hiring, and removes a chip", async () => {
    const { user } = open("/portal/ventures");
    await user.type(await screen.findByLabelText("Search ventures"), "pat");
    expect(shownVentures()).toEqual(["Brightpath"]);
    await user.clear(screen.getByLabelText("Search ventures"));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    await user.click(within(popup).getByRole("button", { name: "Kessler Fellows" }));
    expect(shownVentures()).toEqual(["Brightpath"]);
    expect(window.location.search).toBe("?program=Kessler+Fellows");
    // A second click turns the program off again.
    await user.click(within(popup).getByRole("button", { name: "Kessler Fellows" }));
    await user.click(within(popup).getByRole("button", { name: "Hiring now" }));
    expect(shownVentures()).toEqual(["Ledgerly"]);
    expect(window.location.search).toBe("?hiring=1");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Remove Hiring now" }));
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("list", { name: "Filters on" })).not.toBeInTheDocument();
  });

  it("closes the phone sheet on its backdrop's click and moves focus between chips", async () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(max-width: 600px)" }));
    const { user } = open("/portal/ventures?sector=AI&sector=Fintech");
    await screen.findByRole("heading", { name: "Brightpath" });
    const toggle = screen.getByRole("button", { name: "Filters, 2 on" });
    await user.click(toggle);
    expect(document.documentElement.style.overflow).toBe("hidden");
    const backdrop = document.querySelector(".filter-popover-backdrop");
    fireEvent.pointerDown(backdrop);
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe("");

    screen.getByRole("button", { name: "Remove AI" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Remove Fintech" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(window.location.search).toBe("");
    expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus();
  });

  it("closes the popup on a click outside", async () => {
    const { user } = open("/portal/ventures");
    await user.click(await screen.findByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    await user.click(screen.getByRole("heading", { level: 1, name: "Ventures" }));
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
