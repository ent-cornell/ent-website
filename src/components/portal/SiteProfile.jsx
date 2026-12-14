import { useId, useState } from "react";
import BrotherCard from "../BrotherCard";
import BrotherDetails from "../BrotherDetails";
import { classTitle } from "../brothersFeed";
import { api, photoUrl, waitMessage } from "./api";
import { SITE_PERSON_STATUSES } from "../../../portal-api/lib/schema.js";
import { personSiteStatus } from "./siteApproval";

// Where the card's crop sits when the member hasn't chosen: the middle, as the page's CSS has it.
const DEFAULT_FOCUS = 50;

const STATUS_TEXT = {
  shown: "On entcornell.com/brothers now.",
  held: "Approved, but not shown while your profile is hidden or you are alumni.",
  waiting: "Waiting for an admin to approve it. Your card shows once they do.",
  off: "Off. Nothing from your profile is on entcornell.com.",
};

const messageFor = (error) => (error.code === "rate_limited" ? waitMessage(error) : error.message);

/**
 * The member's card on entcornell.com/brothers: whether it shows (showOnSite), whether it shows
 * their email (showEmailOnSite), where the photo is cropped (photoFocus), a preview, and where it
 * stands (siteApproved). Saving sends only what changed.
 */
export default function SiteProfile({ person, onSaved, onRefresh }) {
  const [show, setShow] = useState(Boolean(person.showOnSite));
  const [showEmail, setShowEmail] = useState(Boolean(person.showEmailOnSite));
  const [focus, setFocus] = useState(person.photoFocus ?? DEFAULT_FOCUS);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();

  const body = {};
  if (show !== Boolean(person.showOnSite)) body.showOnSite = show;
  if (showEmail !== Boolean(person.showEmailOnSite)) body.showEmailOnSite = showEmail;
  if (focus !== (person.photoFocus ?? DEFAULT_FOCUS)) body.photoFocus = focus;
  const changed = Object.keys(body).length > 0;
  const status = personSiteStatus(person);
  const backToAdmin = (status === "shown" || status === "held") && body.showEmailOnSite === true;

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      onSaved(await api.patch("me/profile", body, { version: person.version }));
    } catch (err) {
      if (err.code === "version_conflict") {
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) onRefresh(fresh);
        setError("Your profile changed somewhere else. Check your choices and save again.");
      } else {
        setError(messageFor(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const card = {
    name: person.name,
    role: person.siteRole,
    className: person.pledgeClass ? classTitle(person.pledgeClass) : undefined,
    email: showEmail ? person.email : undefined,
    year: person.gradYear ? String(person.gradYear) : undefined,
    major: person.majors,
    minors: person.minors,
    involvement: person.involvement,
    hobbies: person.hobbies,
    image: photoUrl(person.photo) ?? "/emblem.svg",
    extra: person.siteNote,
    style: { objectPosition: `center ${focus}%` },
  };

  const note = person.hidden
    ? "An admin has hidden your profile, so it doesn't show while it is hidden."
    : SITE_PERSON_STATUSES.includes(person.status)
      ? null
      : "Alumni don't show on the Brothers page, which lists current members.";

  return (
    <section className="portal-site-profile" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Your card on entcornell.com</h3>
      <p className="portal-site-status" aria-live="polite">
        <strong>Status:</strong> {STATUS_TEXT[status]}
      </p>
      <label className="portal-check">
        <input
          type="checkbox"
          checked={show}
          aria-describedby={`${id}-what`}
          onChange={(e) => setShow(e.target.checked)}
        />
        Show my profile on entcornell.com
      </label>
      <p id={`${id}-what`} className="portal-site-what">
        Anyone on the internet can see this card on entcornell.com/brothers once an admin approves
        it. It shows your name, photo, pledge class, graduation year, majors and minors, campus
        involvement and hobbies, and your e-board role if you have one, on the card and on your own
        page that the card opens. Your email shows only if you choose it below. Nothing else from
        your portal profile is shown. A new name, pledge class or photo, or turning your email on,
        sends the card back to an admin first. Turning it off takes it off the site within a few
        minutes. The site also keeps a fixed list of brothers that it shows only when it can't reach
        the portal; if you are on it and want off, ask an admin.
      </p>
      {note && <p className="portal-site-what">{note}</p>}
      <label className="portal-check">
        <input
          type="checkbox"
          checked={showEmail}
          disabled={!person.email}
          onChange={(e) => setShowEmail(e.target.checked)}
        />
        Show my email ({person.email ?? "none on your profile"}) and a Contact button
      </label>
      <div className="portal-field">
        <label htmlFor={`${id}-focus`}>Photo position</label>
        <input
          id={`${id}-focus`}
          type="range"
          min={0}
          max={100}
          step={1}
          value={focus}
          aria-describedby={`${id}-focus-hint`}
          aria-valuetext={`${focus}% from the top`}
          onChange={(e) => setFocus(Number(e.target.value))}
        />
        <small id={`${id}-focus-hint`}>
          Moves the photo up or down in the card. 0 shows its top, 100 its bottom.
        </small>
      </div>
      {!person.photo && (
        <p className="portal-site-what">
          Your card has no photo yet. Add your headshot in Photo above.
        </p>
      )}
      {/* The card as /brothers shows it, and the page it opens. */}
      <figure className="portal-site-preview" aria-label="Preview of your card">
        <BrotherCard {...card} showRole={Boolean(person.siteRole)} />
        <BrotherDetails {...card} heading="h4" showPhoto={false} />
      </figure>
      {backToAdmin && (
        <p className="portal-site-what">Turning your email on sends your card back to an admin.</p>
      )}
      <div className="portal-actions">
        <button type="button" className="portal-button" disabled={!changed || busy} onClick={save}>
          {busy ? "Saving..." : "Save these choices"}
        </button>
      </div>
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
