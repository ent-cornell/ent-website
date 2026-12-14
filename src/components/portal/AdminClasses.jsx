import { useState } from "react";
import { semesterForDate } from "../../../portal-api/lib/schema.js";
import { semesterEnd } from "../../../portal-api/lib/semester.js";
import { api } from "./api";
import { usePortal } from "./PortalContext";
import { errorText } from "./useLoad";

const today = () => new Date().toISOString().slice(0, 10);

// One class and its semester. The semester update turns the class's new members active when
// it ends, so a class with no semester, or one it can't read, never moves on.
function ClassRow({ item, onSaved }) {
  const [semester, setSemester] = useState(item.semester ?? "");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const readable = semesterEnd(item.semester) !== null;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.patch(`classes/${item.id}`, { semester }, { version: item.version });
      setStatus("Saved.");
      onSaved();
    } catch (error) {
      setStatus(errorText(error));
    }
    setBusy(false);
  };

  return (
    <li className="portal-admin-item">
      <form className="portal-admin-row" onSubmit={save}>
        <strong>{item.name}</strong>
        <label className="portal-field">
          Semester
          <input
            maxLength={40}
            placeholder="Fall 2026"
            value={semester}
            onChange={(e) => {
              setSemester(e.target.value);
              setStatus("");
            }}
          />
        </label>
        <button type="submit" className="portal-button" disabled={busy}>
          Save
        </button>
      </form>
      {!readable && (
        <p className="portal-admin-meta">
          No semester the update can read, so its new members stay new members.
        </p>
      )}
      <output className="portal-admin-status">{status}</output>
    </li>
  );
}

// Pledge classes and their semesters: what the semester update reads to turn a class's new
// members into active brothers. A class named on people but not added here is listed to add.
export default function AdminClasses() {
  const { data, reload } = usePortal();
  const classes = data?.classes ?? [];
  const known = new Set(classes.map((c) => c.name.trim().toLowerCase()));
  const missing = [
    ...new Set(
      (data?.people ?? [])
        .map((p) => p.pledgeClass?.trim())
        .filter((name) => name && !known.has(name.toLowerCase())),
    ),
  ];
  const [name, setName] = useState(data?.suggestedNextClass ?? "");
  const [semester, setSemester] = useState(semesterForDate(today()));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post("classes", { name: name.trim(), semester: semester.trim() });
      setStatus(`Added ${name.trim()}.`);
      setName("");
      reload();
    } catch (error) {
      setStatus(errorText(error));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="admin-classes-title">
      <h2 id="admin-classes-title">Pledge classes</h2>
      <p className="portal-intro">
        When a class's semester ends (Fall on January 1, Spring on June 1, Summer on September 1),
        its new members become active brothers on their own. On June 1 of their graduation year,
        current members become alumni. Write the semester as a season and a year, such as Fall 2026.
      </p>
      <form className="portal-admin-form" onSubmit={add}>
        <h3>Add a class</h3>
        <div className="portal-admin-row">
          <label className="portal-field">
            Name
            <input
              required
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setStatus("");
              }}
            />
          </label>
          <label className="portal-field">
            Semester
            <input
              required
              maxLength={40}
              placeholder="Fall 2026"
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value);
                setStatus("");
              }}
            />
          </label>
        </div>
        <output className="portal-admin-status">{status}</output>
        <div>
          <button type="submit" className="portal-button" disabled={busy}>
            Add class
          </button>
        </div>
      </form>
      {missing.length > 0 && (
        <p className="portal-hint">
          Named on people but not added yet: {missing.join(", ")}. Add each with its semester.
        </p>
      )}
      <ul className="portal-list" aria-label="Pledge classes">
        {classes.map((item) => (
          <ClassRow key={`${item.id}-${item.version}`} item={item} onSaved={reload} />
        ))}
      </ul>
    </section>
  );
}
