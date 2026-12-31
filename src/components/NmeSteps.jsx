import "./NmeSteps.css";

const STEPS = [
  { title: "Ideation", text: "Find a problem worth solving." },
  { title: "Validation", text: "Take it to real people and listen." },
  { title: "Execution", text: "Build it, then change it." },
  { title: "Pitch", text: "Present it at our Pitch Competition." },
];

/** New member education in four steps, on the home and About pages. */
export default function NmeSteps() {
  return (
    <ol className="nme-steps">
      {STEPS.map(({ title, text }) => (
        <li key={title}>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ol>
  );
}
