import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import NavBar from "./NavBar";

function open() {
  render(
    <MemoryRouter initialEntries={["/about"]}>
      <NavBar />
      <p>The page</p>
    </MemoryRouter>,
  );
  return { user: userEvent.setup(), menu: screen.getByRole("button", { name: "Toggle menu" }) };
}

describe("NavBar's phone menu", () => {
  it("holds the page still while open and closes on Escape, with focus back on its button", async () => {
    const { user, menu } = open();
    await user.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(menu).toHaveAttribute("aria-controls", screen.getByRole("list").id);
    expect(document.body.style.overflow).toBe("hidden");

    screen.getByRole("link", { name: "BROTHERS" }).focus();
    await user.keyboard("{Escape}");
    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(menu).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("closes on a tap outside the navbar, not on one inside it", async () => {
    const { user, menu } = open();
    await user.click(menu);
    await user.click(screen.getByRole("list"));
    expect(menu).toHaveAttribute("aria-expanded", "true");
    await user.click(screen.getByText("The page"));
    expect(menu).toHaveAttribute("aria-expanded", "false");
    expect(document.body.style.overflow).toBe("");
  });
});
