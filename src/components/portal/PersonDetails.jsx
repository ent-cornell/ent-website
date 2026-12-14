// Some members' `style` also sizes the large photo on the Brothers page: only the crop applies.
export function Avatar({ person }) {
  return (
    <img
      className="portal-avatar"
      src={person.image}
      alt=""
      style={{ objectPosition: person.style?.objectPosition }}
      loading="lazy"
    />
  );
}

/** The full profile: used by the person dialog and by the account page. */
export default function PersonDetails({ person }) {
  const rows = [
    ["Position", person.role ?? person.extra],
    ["Class", person.pledgeClass],
    ["Year", person.year],
    ["Major", person.major],
    ["Building", person.ventures.join(", ")],
    ["Location", person.location],
    ["Involvements", person.involvement],
    ["Interests", person.hobbies],
    ["E-boards", person.eboards.join(", ")],
  ].filter(([, value]) => value);
  return (
    <div className="portal-details">
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {/* The brother password doesn't see emails. */}
      {person.email && (
        <a className="portal-button" href={`mailto:${person.email}`}>
          Email {person.name.split(" ")[0]}
        </a>
      )}
    </div>
  );
}
