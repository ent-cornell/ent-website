import "./Facts.css";

const FACTS = [
  { value: "$1M+", label: "Raised by members" },
  { value: "20+", label: "eLab startups" },
  { value: "200+", label: "Alumni" },
  { value: "2020", label: "Founded at Cornell" },
];

/** ENT in four figures, on the home and About pages. */
export default function Facts() {
  return (
    <dl className="facts">
      {FACTS.map(({ value, label }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
