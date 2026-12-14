import { useState } from "react";
import { api } from "./api";
import LoadStatus from "./LoadStatus";
import { usePortal } from "./PortalContext";
import { errorText, fieldError, shortDate, useLoad } from "./useLoad";

// What the API allows: member links last 14 days by default and up to 60; an admin link is for
// one named person, once, within 2 days.
const DAYS = { member: 14, admin: 2 };
const MAX_DAYS = { member: 60, admin: 2 };
const EMPTY = {
  label: "",
  pledgeClass: "",
  personId: "",
  role: "member",
  maxUses: "1",
  expiresInDays: String(DAYS.member),
};

function inviteState(invite) {
  if (invite.revokedAt) return "Turned off";
  if (invite.valid) return "Open";
  return invite.uses >= invite.maxUses ? "Used up" : "Expired";
}

function FieldNote({ error, name }) {
  const text = fieldError(error, name);
  return text ? <small className="portal-admin-field-error">{text}</small> : null;
}

function InviteForm({ people, classes, onCreated }) {
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const admin = form.role === "admin";
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const setRole = (e) => {
    const role = e.target.value;
    setForm({
      ...form,
      role,
      maxUses: role === "admin" ? "1" : form.maxUses,
      expiresInDays: String(DAYS[role]),
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    const body = {
      label: form.label.trim(),
      role: form.role,
      maxUses: admin ? 1 : Number(form.maxUses),
      expiresInDays: Number(form.expiresInDays),
    };
    if (form.pledgeClass.trim()) body.pledgeClass = form.pledgeClass.trim();
    if (form.personId) body.personId = form.personId;
    setBusy(true);
    try {
      onCreated(await api.post("admin/invites", body));
      setForm(EMPTY);
      setError(null);
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  };

  return (
    <form className="portal-admin-form" onSubmit={submit}>
      <h3>New invite link</h3>
      <datalist id="admin-classes">
        {classes.map((c) => (
          <option key={c.id} value={c.name}>
            {c.name}
          </option>
        ))}
      </datalist>
      <label className="portal-field">
        Note
        <input
          required
          maxLength={80}
          placeholder="Omicron class, or who it's for"
          value={form.label}
          onChange={set("label")}
        />
        <FieldNote error={error} name="label" />
      </label>
      <div className="portal-admin-row">
        <label className="portal-field">
          Pledge class
          <input
            list="admin-classes"
            maxLength={40}
            value={form.pledgeClass}
            onChange={set("pledgeClass")}
          />
          <FieldNote error={error} name="pledgeClass" />
        </label>
        <label className="portal-field">
          Makes a
          <select value={form.role} onChange={setRole}>
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
      </div>
      <label className="portal-field">
        {admin ? "For (needed for an admin link)" : "For one person (optional)"}
        <select value={form.personId} required={admin} onChange={set("personId")}>
          <option value="">Anyone with the link</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <FieldNote error={error} name="personId" />
      </label>
      <div className="portal-admin-row">
        <label className="portal-field">
          Uses
          <input
            type="number"
            min={1}
            max={admin ? 1 : 500}
            required
            disabled={admin}
            value={form.maxUses}
            onChange={set("maxUses")}
          />
          <FieldNote error={error} name="maxUses" />
        </label>
        <label className="portal-field">
          Days it works
          <input
            type="number"
            min={1}
            max={MAX_DAYS[form.role]}
            required
            value={form.expiresInDays}
            onChange={set("expiresInDays")}
          />
          <FieldNote error={error} name="expiresInDays" />
        </label>
      </div>
      <p className="portal-admin-error" role="alert">
        {error ? errorText(error) : ""}
      </p>
      <div>
        <button type="submit" className="portal-button" disabled={busy}>
          Make link
        </button>
      </div>
    </form>
  );
}

// The API shows a link's token once, so the page does too.
function NewLink({ url, onDone }) {
  const [copied, setCopied] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("Copied.");
    } catch {
      setCopied("Select the link and copy it.");
    }
  };
  return (
    <div className="portal-admin-link">
      <p>
        <strong>Copy this link now.</strong> It won't be shown again.
      </p>
      <div className="portal-admin-copy">
        <input readOnly aria-label="Invite link" value={url} onFocus={(e) => e.target.select()} />
        <button type="button" className="portal-button" onClick={copy}>
          Copy
        </button>
      </div>
      <output className="portal-admin-status">{copied}</output>
      <button type="button" className="portal-link" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

function InviteRow({ invite, onSaved }) {
  const { peopleById } = usePortal();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const revoke = async () => {
    setBusy(true);
    try {
      onSaved((await api.post(`admin/invites/${invite.id}/revoke`)).invite);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  const person = invite.personId ? peopleById.get(invite.personId) : null;
  const state = inviteState(invite);
  const meta = [
    invite.pledgeClass,
    person && `For ${person.name}`,
    `${invite.uses} of ${invite.maxUses} used`,
    invite.valid && `Works until ${shortDate(invite.expiresAt)}`,
    state === "Expired" && `Ended ${shortDate(invite.expiresAt)}`,
    invite.createdBy && `Made by ${invite.createdBy}`,
  ].filter(Boolean);

  return (
    <li className="portal-admin-item">
      <div className="portal-admin-head">
        <strong>{invite.label}</strong>
        <span className="portal-tag">{state}</span>
        {invite.role === "admin" && <span className="portal-tag is-role">Admin</span>}
      </div>
      <p className="portal-admin-meta">{meta.join(" · ")}</p>
      {invite.valid && (
        <div className="portal-admin-actions">
          <button
            type="button"
            className="portal-button is-outline"
            disabled={busy}
            onClick={revoke}
          >
            Turn off
          </button>
        </div>
      )}
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </li>
  );
}

export default function AdminInvites() {
  const { data } = usePortal();
  const load = useLoad("admin/invites");
  const [created, setCreated] = useState(null);
  const people = [...data.people].sort((a, b) => a.name.localeCompare(b.name));
  const invites = load.value?.invites ?? [];

  const add = ({ invite, url }) => {
    setCreated(url);
    load.set((value) => ({ invites: [invite, ...(value?.invites ?? [])] }));
  };
  const replace = (next) =>
    load.set((value) => ({ invites: value.invites.map((i) => (i.id === next.id ? next : i)) }));

  return (
    <section aria-labelledby="admin-invites">
      <h2 id="admin-invites">Invites</h2>
      <p className="portal-intro">
        Whoever signs in with Google from an invite link gets in right away. Make one link per
        pledge class with as many uses as people, or one for a single person.
      </p>
      {created ? (
        <NewLink url={created} onDone={() => setCreated(null)} />
      ) : (
        <InviteForm people={people} classes={data.classes ?? []} onCreated={add} />
      )}
      <h3 className="portal-admin-subtitle">Links</h3>
      <LoadStatus load={load} />
      {load.value && (
        <>
          <ul className="portal-list">
            {invites.map((invite) => (
              <InviteRow key={invite.id} invite={invite} onSaved={replace} />
            ))}
          </ul>
          {invites.length === 0 && <p className="portal-empty">No invite links yet.</p>}
        </>
      )}
    </section>
  );
}
