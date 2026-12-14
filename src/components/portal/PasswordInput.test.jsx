import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import PasswordInput from "./PasswordInput";

// The eye button on every password in the portal. The Admin page's two are in Admin.test.jsx.
function Field() {
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  return (
    <PasswordInput
      label="Password"
      shown={shown}
      onShownChange={setShown}
      value={value}
      onChange={(e) => setValue(e.target.value)}
    />
  );
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("PasswordInput", () => {
  it("shows and hides the password, keeping focus and the cursor", async () => {
    const user = userEvent.setup();
    render(<Field />);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await user.type(input, "made-up");
    input.setSelectionRange(2, 4);
    const button = screen.getByRole("button", { name: "Show password" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(button).toHaveAttribute("aria-controls", input.id);

    await user.click(button);
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveFocus();
    expect([input.selectionStart, input.selectionEnd]).toEqual([2, 4]);
    // One name with a pressed state, so a screen reader hears "Show password, pressed" and never
    // a name that says the opposite of the state.
    expect(button).toHaveAccessibleName("Show password");
    expect(button).toHaveAttribute("aria-pressed", "true");
    // Typing goes on where the cursor was.
    await user.keyboard("X");
    expect(input).toHaveValue("maX-up");

    // From the keyboard, focus stays on the button.
    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(input).toHaveAttribute("type", "password");
    expect(button).toHaveAccessibleName("Show password");
    expect(button).toHaveFocus();
  });

  it("is on the portal's sign-in, and a wrong password leaves it shown to fix", async () => {
    const signedOut = { authenticated: false, kind: null, role: null, features: { google: false } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url, init = {}) =>
        init.method === "POST"
          ? json({ error: { code: "bad_password", message: "No." } }, 401)
          : json(signedOut),
      ),
    );
    window.history.pushState({}, "", "/portal");
    render(<App />);
    const user = userEvent.setup();
    const input = await screen.findByLabelText("Password");
    await user.type(input, "guess");
    await user.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/not the password/i)).toBeInTheDocument();
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("autocomplete", "current-password");
  });
});
