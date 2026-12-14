import { errorText } from "./useLoad";

/** "Loading..." while a useLoad() call runs, or its error with a way to try again. */
export default function LoadStatus({ load }) {
  if (load.error) {
    return (
      <div className="portal-empty">
        <p>{errorText(load.error)}</p>
        <button type="button" className="portal-button" onClick={load.retry}>
          Try again
        </button>
      </div>
    );
  }
  return load.value ? null : <output>Loading...</output>;
}
