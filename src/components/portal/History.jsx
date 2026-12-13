import { Fragment } from "react";
import { pastEboards, pitchComps } from "./historyData";
import PageTitle from "./PageTitle";
import { personNamed } from "./people";
import { usePersonDialog } from "./usePersonDialog";

function Names({ names, onOpen }) {
  return names.map((name, i) => {
    const person = personNamed(name);
    return (
      <Fragment key={name}>
        {i > 0 && ", "}
        {person ? (
          <button type="button" className="portal-link" onClick={() => onOpen(person)}>
            {name}
          </button>
        ) : (
          name
        )}
      </Fragment>
    );
  });
}

function Semester({ name, open, children }) {
  return (
    <details className="portal-semester" open={open}>
      <summary>{name}</summary>
      {children}
    </details>
  );
}

export default function History() {
  const [dialog, openPerson] = usePersonDialog();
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
                    <Names names={names} onOpen={openPerson} />
                  </dd>
                </div>
              ))}
            </dl>
          </Semester>
        ))}
      </section>

      <section aria-labelledby="pitch-comps">
        <h2 id="pitch-comps">Pitch Comps</h2>
        {pitchComps.map(({ semester, results }) => (
          <Semester key={semester} name={semester}>
            {results.length > 0 ? (
              <dl className="portal-positions">
                {results.map(({ place, venture, people: names }) => (
                  <div key={`${place}-${venture}`}>
                    <dt>{place}</dt>
                    <dd>
                      <strong>{venture}</strong>
                      {names?.length > 0 && " - "}
                      <Names names={names ?? []} onOpen={openPerson} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="portal-empty">
                Results haven't been added yet. Were you there?{" "}
                <a
                  href={`mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(`${semester} pitch comp results`)}`}
                >
                  Send them to us
                </a>
                .
              </p>
            )}
          </Semester>
        ))}
      </section>
      {dialog}
    </>
  );
}
