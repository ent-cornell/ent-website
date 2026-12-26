import { Fragment } from "react";

/** Text split into words, each with its position in `--word`, so CSS can animate them in turn. */
export default function Words({ children }) {
  return children.split(" ").map((word, i) => (
    <Fragment key={`${i}-${word}`}>
      {i > 0 && " "}
      <span className="word" style={{ "--word": i }}>
        {word}
      </span>
    </Fragment>
  ));
}
