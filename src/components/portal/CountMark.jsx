export default function CountMark({ number, label }) {
  return (
    <p className="portal-count-mark">
      <img src="/emblem.svg" alt="" width="64" height="64" />
      <span>
        <strong>{number}</strong> {label}
      </span>
    </p>
  );
}
