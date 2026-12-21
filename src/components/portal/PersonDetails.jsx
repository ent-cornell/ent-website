import { OPEN_TO, optionLabel } from "../../../portal-api/lib/schema.js";
import { linkHref, mailHref } from "./api";
import { usePortal } from "./PortalContext";

// Some members' `style` also sizes the large photo on the Brothers page: only the crop applies.
// Someone with no photo gets the club's emblem, shown whole.
export function Avatar({ person }) {
  return (
    <img
      className={person.image === "/emblem.svg" ? "portal-avatar is-emblem" : "portal-avatar"}
      src={person.image}
      alt=""
      style={{ objectPosition: person.style?.objectPosition }}
      loading="lazy"
    />
  );
}

/**
 * The full profile: used by the person dialog and by the member's own Profile page. What it says
 * beyond the directory's columns comes from the API's own record: the directory's, or `record`,
 * the one Profile just saved.
 */
export default function PersonDetails({ person, record }) {
  const { peopleById } = usePortal();
  const profile = record ?? ((person.id && peopleById.get(person.id)) || {});
  const rows = [
    ["Position", person.role ?? person.extra],
    ["Class", person.pledgeClass],
    ["Year", person.year],
    ["Major", person.major],
    ["Building", person.ventures.join(", ")],
    ["Location", person.location],
    ["Industries", profile.industries?.join(", ")],
    ["Skills", profile.skills?.join(", ")],
    ["Involvements", person.involvement],
    ["Interests", profile.interests?.join(", ")],
    ["Hobbies", person.hobbies],
    ["Ask me about", profile.askMeAbout],
    ["Looking for", profile.lookingFor],
    ["Open to", profile.openTo?.map((value) => optionLabel(OPEN_TO, value)).join(", ")],
    ["E-boards", person.eboards.join(", ")],
  ].filter(([, value]) => value);
  const links = [
    ["LinkedIn", profile.linkedin],
    ["Website", profile.website],
  ]
    .map(([label, url]) => [label, linkHref(url)])
    .filter(([, url]) => url);
  const email = mailHref(person.email);
  return (
    <div className="portal-details">
      {profile.bio && <p className="portal-bio">{profile.bio}</p>}
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="portal-actions">
        {/* The brother password doesn't see emails. */}
        {email && (
          <a className="portal-button" href={email}>
            Email {person.name.split(" ")[0]}
          </a>
        )}
        {links.map(([label, url]) => (
          <a
            key={label}
            className="portal-button is-outline"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {label}
          </a>
        ))}
      </div>
    </div>
  );
}
