import { Fragment } from "react";
import { semesterForDate } from "../../../portal-api/lib/schema.js";
import { pastEboards } from "./historyData";
import PageTitle from "./PageTitle";
import { classRanker, semesterRank, useDirectory } from "./people";
import { usePortal } from "./PortalContext";

// Each name is { name, id }: with an id it opens that person's profile.
function Names({ names }) {
  const { openPerson } = usePortal();
  return names.map(({ name, id }, i) => (
    <Fragment key={id ?? name}>
      {i > 0 && ", "}
      {id ? (
        <button type="button" className="portal-link" onClick={() => openPerson(id)}>
          {name}
        </button>
      ) : (
        name
      )}
    </Fragment>
  ));
}

function Semester({ name, when, open, children }) {
  return (
    <details className="portal-semester" open={open}>
      <summary>
        {name}
        {when && <span className="portal-when"> {when}</span>}
      </summary>
      {children}
    </details>
  );
}

const dateLabel = (date) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

const semesterOf = (comp) => comp.semester || semesterForDate(comp.date);

// Newest first: by date, then by semester for comps without one.
const newestFirst = (a, b) =>
  (b.date ?? "").localeCompare(a.date ?? "") ||
  semesterRank(semesterOf(b)) - semesterRank(semesterOf(a));

const listed = (text) => (text ? text.split(/\s*,\s*/).filter(Boolean) : []);

function PitchComp({ comp, data }) {
  const contacts = new Map(data.contacts.map((c) => [c.id, c]));
  const ventures = new Map(data.ventures.map((v) => [v.id, v]));
  const people = new Map(data.people.map((p) => [p.id, p]));
  const judges = [
    ...(comp.judgeIds ?? []).map((id) => contacts.get(id)?.name).filter(Boolean),
    ...listed(comp.judgeNames),
  ];
  const semester = semesterOf(comp);
  const details = [
    ["Date", comp.date && dateLabel(comp.date)],
    ["Location", comp.location],
    ["Judges", judges.join(", ")],
  ].filter(([, value]) => value);
  const results = comp.placements ?? [];

  return (
    <Semester name={comp.name} when={comp.name.includes(semester) ? null : semester}>
      {details.length > 0 && (
        <dl className="portal-positions">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {results.length > 0 ? (
        <dl className="portal-positions">
          {results.map((result, i) => {
            const team = [
              ...(result.personIds ?? [])
                .filter((id) => people.has(id))
                .map((id) => ({ id, name: people.get(id).name })),
              ...listed(result.teamNames).map((name) => ({ name })),
            ];
            const venture = ventures.get(result.ventureId)?.name ?? result.ventureName;
            return (
              <div key={`${result.place}-${i}`}>
                <dt>{result.place}</dt>
                <dd>
                  {venture && <strong>{venture}</strong>}
                  {venture && team.length > 0 && " - "}
                  <Names names={team} />
                  {result.prize && ` (${result.prize})`}
                </dd>
              </div>
            );
          })}
        </dl>
      ) : (
        <p className="portal-empty">
          Results haven't been added yet. Were you there?{" "}
          <a
            href={`mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(`${comp.name} results`)}`}
          >
            Send them to us
          </a>
          .
        </p>
      )}
    </Semester>
  );
}

export default function History() {
  const { data } = usePortal();
  const { people, named } = useDirectory();
  const withId = (name) => ({ name, id: named(name)?.id });

  const comps = [...data.competitions].sort(newestFirst);
  // Every class the portal knows, newest first, with the people who pledged in it.
  const rank = classRanker(data.classes ?? []);
  const semesters = new Map((data.classes ?? []).map((c) => [c.name, c.semester]));
  const classes = [
    ...new Set([...(data.classes ?? []).map((c) => c.name), ...people.map((p) => p.pledgeClass)]),
  ]
    .filter(Boolean)
    .sort((a, b) => rank(b) - rank(a));

  return (
    <>
      <PageTitle>History</PageTitle>

      <section aria-labelledby="past-eboards">
        <h2 id="past-eboards">Past E-Boards</h2>
        {pastEboards.map(({ semester, positions }, i) => (
          <Semester key={semester} name={semester} open={i === 0}>
            <dl className="portal-positions">
              {positions.map(({ role, people: names }) => (
                <div key={role}>
                  <dt>{role}</dt>
                  <dd>
                    <Names names={names.map(withId)} />
                  </dd>
                </div>
              ))}
            </dl>
          </Semester>
        ))}
      </section>

      <section aria-labelledby="pitch-comps">
        <h2 id="pitch-comps">Pitch Comps</h2>
        {comps.map((comp) => (
          <PitchComp key={comp.id} comp={comp} data={data} />
        ))}
        {comps.length === 0 && <p className="portal-empty">No pitch comps have been added yet.</p>}
      </section>

      {classes.length > 0 && (
        <section aria-labelledby="pledge-classes">
          <h2 id="pledge-classes">Pledge Classes</h2>
          {classes.map((name) => {
            const members = people.filter((p) => p.pledgeClass === name);
            return (
              <Semester key={name} name={`${name} Class`} when={semesters.get(name)}>
                {members.length > 0 ? (
                  <p className="portal-class">
                    <Names names={members} />
                  </p>
                ) : (
                  <p className="portal-empty">Nobody from this class is in the portal yet.</p>
                )}
              </Semester>
            );
          })}
        </section>
      )}
    </>
  );
}
