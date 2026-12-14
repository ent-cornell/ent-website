import { useId, useLayoutEffect, useRef } from "react";

// An eye, struck through once the password shows. Drawn here: an icon from Font Awesome would
// land in the site's main download, which every visitor gets.
function Eye({ struck }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {struck && <path d="M4 4l16 16" />}
    </svg>
  );
}

/**
 * A password input with an eye button that shows and hides what was typed. The form holds
 * `shown`, so it can hide the password again after a sign-in or a save. Every other prop goes
 * to the input. The button sits outside the label, so the input's name stays the label's.
 */
export default function PasswordInput({ label, shown, onShownChange, ...input }) {
  const id = useId();
  const inputRef = useRef(null);
  // Where the cursor was when the button was used, to put it back in the switched input.
  const cursor = useRef(null);

  // After the switch, the cursor goes back where it was.
  useLayoutEffect(() => {
    const at = cursor.current;
    cursor.current = null;
    if (!at || document.activeElement !== inputRef.current) return;
    inputRef.current.setSelectionRange(at.start, at.end, at.direction);
  });

  const toggle = () => {
    const field = inputRef.current;
    if (document.activeElement === field) {
      cursor.current = {
        start: field.selectionStart,
        end: field.selectionEnd,
        direction: field.selectionDirection,
      };
    }
    onShownChange(!shown);
  };

  return (
    <div className="portal-field portal-password">
      <label htmlFor={id}>{label}</label>
      <div className="portal-password-box">
        <input
          ref={inputRef}
          {...input}
          id={id}
          type={shown ? "text" : "password"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <button
          type="button"
          className="portal-password-toggle"
          aria-pressed={shown}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-controls={id}
          // A click leaves focus in the input, where the typing goes on.
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggle}
        >
          <Eye struck={shown} />
        </button>
      </div>
    </div>
  );
}
