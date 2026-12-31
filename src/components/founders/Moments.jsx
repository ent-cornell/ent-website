import { momentRows } from "./homeData";

const HEIGHT = 600; // of the photo files

/** Three slow rows of photos of the chapter together, every other one the opposite way. */
export default function Moments() {
  // Each row is drawn twice, so it can loop without a gap. The link beside it names the page.
  return (
    <div className="home-moments" aria-hidden="true">
      {momentRows.map((row) => (
        <div key={row[0][0]} className="home-moments-row">
          {[...row, ...row].map(([name, width], i) => (
            <img
              key={`${i < row.length ? "a" : "b"}-${name}`}
              src={`/images/home/moments/${name}.webp`}
              alt=""
              width={width}
              height={HEIGHT}
              loading="lazy"
            />
          ))}
        </div>
      ))}
    </div>
  );
}
