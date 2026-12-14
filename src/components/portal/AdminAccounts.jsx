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

// One Google account. Every change goes to the API with the version this page saw, and the
// API's own message shows when it says no (an admin can't demote or disable themself).
function AccountRow({ account, people, taken, isSelf, onSaved, onStale }) {
  const { peopleById } = usePortal();
  const [personId, setPersonId] = useState(account.personId ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
  const { data, session } = usePortal();
  const load = useLoad("admin/accounts");
  const accounts = [...(load.value?.accounts ?? [])].sort(
    (a, b) =>
      (STATUS[a.status]?.order ?? 3) - (STATUS[b.status]?.order ?? 3) ||
      String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")),
  );
  const taken = new Set(accounts.map((a) => a.personId).filter(Boolean));
  const people = [...data.people].sort(byName);
  const waiting = accounts.filter((a) => a.status === "pending").length;

  const replace = (next) =>
    load.set((value) => ({
      accounts: value.accounts.map((a) => (a.id === next.id ? next : a)),
    }));

  return (
    <section aria-labelledby="admin-accounts">
      <h2 id="admin-accounts">Accounts</h2>
      <p className="portal-intro">
        Everyone who signed in with Google. Approve someone and pick their profile in one step;
        disable an account to keep it out.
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
                isSelf={session.kind === "account" && session.account?.id === account.id}
                onSaved={replace}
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
