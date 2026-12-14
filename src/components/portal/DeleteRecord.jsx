import { useEffect, useId, useRef, useState } from "react";
import { api } from "./api";
import { usePortal } from "./PortalContext";
import { errorText } from "./useLoad";

/**
 * An admin's "Delete" for one record, asking first. Deletes are soft: the record waits in
 * Admin, Deleted until an admin restores it. Renders nothing for anyone but admins. `note`
 * says what else the delete does, under the question.
 */
export default function DeleteRecord({ collection, id, label, note, onDeleted }) {
  const { isAdmin, reload } = usePortal();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const deleteRef = useRef(null);
  const noteId = useId();
  const cancelRef = useRef(null);
  const asked = useRef(false);

  // Focus follows the question: onto Cancel when it opens, back to Delete when it closes.
  useEffect(() => {
    if (asking) cancelRef.current?.focus();
    else if (asked.current) deleteRef.current?.focus();
    asked.current = asking;
  }, [asking]);

  if (!isAdmin) return null;

  const cancel = () => {
    setAsking(false);
    setError(null);
  };

  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.del(`${collection}/${id}`);
      await reload();
      onDeleted?.();
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <div className="portal-delete">
        <button
          ref={deleteRef}
          type="button"
          className="portal-button is-outline portal-delete-button"
          onClick={() => setAsking(true)}
        >
          Delete
        </button>
      </div>
    );
  }

  // Escape takes the question back without closing the form around it.
  const onKeyDown = (e) => {
    if (e.key !== "Escape" || busy) return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  };

  return (
    <fieldset className="portal-delete is-asking" aria-describedby={note ? noteId : undefined}>
      <legend>Delete {label}? An admin can restore it from Admin, Deleted.</legend>
      {note && <p id={noteId}>{note}</p>}
      <div className="portal-delete-actions">
        <button
          type="button"
          className="portal-button portal-delete-button"
          disabled={busy}
          onClick={remove}
          onKeyDown={onKeyDown}
        >
          {busy ? "Deleting..." : "Yes, delete"}
        </button>
        <button
          ref={cancelRef}
          type="button"
          className="portal-button is-outline"
          disabled={busy}
          onClick={cancel}
          onKeyDown={onKeyDown}
        >
          Cancel
        </button>
      </div>
      <p className="portal-delete-error" role="alert">
        {error ? errorText(error) : ""}
      </p>
    </fieldset>
  );
}
