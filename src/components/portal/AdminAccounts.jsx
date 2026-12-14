import { useState } from "react";
import { api } from "./api";
import LoadStatus from "./LoadStatus";
import { usePortal } from "./PortalContext";
import { errorText, shortDate, useLoad } from "./useLoad";

const STATUS = {
  pending: { order: 0, label: "Waiting" },
  active: { order: 1, label: "Active" },
  disabled: { order: 2, label: "Disabled" },
};

const byName = (a, b) => a.name.localeCompare(b.name);

// For a member who lost the Google account they signed in with and signed in with a new one:
// moves a profile here from the account that holds it, which is unlinked and disabled. Asks
// before it does, since the old account can't sign in afterwards.
function MoveProfile({ account, holders, onMoved }) {
  const { peopleById } = usePortal();
  const [open, setOpen] = useState(false);
  const [fromId, setFromId] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const from = holders.find((holder) => holder.id === fromId);
  const person = from ? peopleById.get(from.personId) : null;
  const here = account.email || account.name || "this account";

  const close = () => {
    setOpen(false);
    setConfirming(false);
    setFromId("");
    setError("");
  };

  const move = async () => {
    setBusy(true);
    setError("");
    try {
      onMoved(
        await api.post(`admin/accounts/${account.id}/move`, {
          fromAccountId: from.id,
          personId: from.personId,
        }),
      );
      close();
    } catch (err) {
      setError(errorText(err));
      setConfirming(false);
    }
    setBusy(false);
  };

  if (!open) {
    return (
      <button type="button" className="portal-button is-outline" onClick={() => setOpen(true)}>
        Move a profile here
      </button>
    );
  }
  return (
    <div className="portal-admin-move">
      {confirming && person ? (
        <>
          <p>
            Move {person.name}'s profile to {here}? {from.email || "The old account"} loses it and
            is disabled, so it can't sign in anymore.
          </p>
          <div className="portal-admin-actions">
            <button type="button" className="portal-button" disabled={busy} onClick={move}>
              Yes, move it
            </button>
            <button
              type="button"
              className="portal-button is-outline"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              Go back
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="portal-field">
            Profile to move here
            <select value={fromId} onChange={(e) => setFromId(e.target.value)}>
              <option value="">Pick a profile</option>
              {holders.map((holder) => (
                <option key={holder.id} value={holder.id}>
                  {peopleById.get(holder.personId)?.name}, now on {holder.email || holder.name}
                </option>
              ))}
            </select>
          </label>
          <div className="portal-admin-actions">
            <button
              type="button"
              className="portal-button"
              disabled={!person}
              onClick={() => setConfirming(true)}
            >
              Move profile
            </button>
            <button type="button" className="portal-button is-outline" onClick={close}>
              Cancel
            </button>
          </div>
        </>
      )}
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </div>
  );
}

// One Google account. Every change goes to the API with the version this page saw, and the
// API's own message shows when it says no (an admin can't demote or disable themself).
function AccountRow({ account, people, taken, holders, isSelf, onSaved, onMoved, onStale }) {
  const { peopleById } = usePortal();
  const [personId, setPersonId] = useState(account.personId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // The profile picked follows the account when it changes from outside the row (a profile
  // moved away from it).
  const [shownLink, setShownLink] = useState(account.personId ?? "");
  if (shownLink !== (account.personId ?? "")) {
    setShownLink(account.personId ?? "");
    setPersonId(account.personId ?? "");
  }

  const save = async (changes) => {
    setBusy(true);
    setError("");
    try {
      const { account: next } = await api.patch(`admin/accounts/${account.id}`, changes, {
        version: account.version,
      });
      setPersonId(next.personId ?? "");
      onSaved(next);
    } catch (err) {
      setError(errorText(err));
      if (err.code === "version_conflict") onStale();
    }
    setBusy(false);
  };

  const choices = people.filter((p) => p.id === account.personId || !taken.has(p.id));
  const relinked = (personId || null) !== (account.personId ?? null);
  const linked = account.personId ? peopleById.get(account.personId) : null;
  const admin = account.role === "admin";
  // A profile can move to an account that is waiting, or in without one (through a code).
  const canReceive = account.status !== "disabled" && !linked;
  const sources = holders.filter((holder) => holder.id !== account.id);
  const meta = [
    account.email,
    linked ? `Profile: ${linked.name}` : "No profile",
    account.lastLoginAt && `Last in ${shortDate(account.lastLoginAt)}`,
  ].filter(Boolean);

  return (
    <li className="portal-admin-item">
      <div className="portal-admin-head">
        <strong>{account.name || account.email || "No name"}</strong>
        {isSelf && <span className="portal-tag">You</span>}
        <span className="portal-tag">{STATUS[account.status]?.label ?? account.status}</span>
        {admin && <span className="portal-tag is-role">Admin</span>}
      </div>
      <p className="portal-admin-meta">{meta.join(" · ")}</p>
      {account.requestNote && (
        <blockquote className="portal-admin-note">{account.requestNote}</blockquote>
      )}
      <div className="portal-admin-actions">
        <label className="portal-field">
          Profile
          <select value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="">No profile</option>
            {choices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {account.status === "pending" && (
          <button
            type="button"
            className="portal-button"
            disabled={busy}
            onClick={() => save(personId ? { status: "active", personId } : { status: "active" })}
          >
            Approve
          </button>
        )}
        {account.status !== "pending" && relinked && (
          <button
            type="button"
            className="portal-button"
            disabled={busy}
            onClick={() => save({ personId: personId || null })}
          >
            Save profile
          </button>
        )}
        {account.status === "active" && !isSelf && (
          <button
            type="button"
            className="portal-button is-outline"
            disabled={busy}
            onClick={() => save({ role: admin ? "member" : "admin" })}
          >
            {admin ? "Remove admin" : "Make admin"}
          </button>
        )}
        {account.status === "disabled" && (
          <button
            type="button"
            className="portal-button is-outline"
            disabled={busy}
            onClick={() => save({ status: "active" })}
          >
            Turn back on
          </button>
        )}
        {account.status !== "disabled" && !isSelf && (
          <button
            type="button"
            className="portal-button is-outline"
            disabled={busy}
            onClick={() => save({ status: "disabled" })}
          >
            Disable
          </button>
        )}
      </div>
      {canReceive && sources.length > 0 && (
        <MoveProfile account={account} holders={sources} onMoved={onMoved} />
      )}
      {/* The API refuses both for your own account, so they aren't offered. */}
      {isSelf && (
        <p className="portal-hint">
          Another admin has to remove your admin role or disable your account.
        </p>
      )}
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </li>
  );
}

export default function AdminAccounts() {
  const { data, session, peopleById } = usePortal();
  const load = useLoad("admin/accounts");
  const accounts = [...(load.value?.accounts ?? [])].sort(
    (a, b) =>
      (STATUS[a.status]?.order ?? 3) - (STATUS[b.status]?.order ?? 3) ||
      String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")),
  );
  const taken = new Set(accounts.map((a) => a.personId).filter(Boolean));
  const people = [...data.people].sort(byName);
  const waiting = accounts.filter((a) => a.status === "pending").length;

  const replace = (...changed) =>
    load.set((value) => ({
      accounts: value.accounts.map((a) => changed.find((next) => next.id === a.id) ?? a),
    }));
  // Accounts holding a profile, which an admin can move to another account. Not your own: that
  // would disable it.
  const holders = accounts
    .filter((a) => a.personId && peopleById.has(a.personId))
    .filter((a) => !(session.kind === "account" && session.account?.id === a.id))
    .sort((a, b) => byName(peopleById.get(a.personId), peopleById.get(b.personId)));

  return (
    <section aria-labelledby="admin-accounts">
      <h2 id="admin-accounts">Accounts</h2>
      <p className="portal-intro">
        Everyone who signed in with Google. Approve someone and pick their profile in one step;
        disable an account to keep it out. When a member loses the Google account they signed in
        with, have them sign in with a new one, then move their profile to it here.
      </p>
      <LoadStatus load={load} />
      {load.value && (
        <>
          <p className="portal-hint">
            {waiting === 0 ? "Nobody is waiting." : `${waiting} waiting for approval, shown first.`}
          </p>
          <ul className="portal-list">
            {accounts.map((account) => (
              <AccountRow
                key={account.id}
                account={account}
                people={people}
                taken={taken}
                holders={holders}
                isSelf={session.kind === "account" && session.account?.id === account.id}
                onSaved={replace}
                onMoved={({ from, to }) => replace(from, to)}
                onStale={load.retry}
              />
            ))}
          </ul>
          {accounts.length === 0 && <p className="portal-empty">No accounts yet.</p>}
        </>
      )}
    </section>
  );
}
