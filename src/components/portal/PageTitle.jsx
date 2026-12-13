export default function PageTitle({ children, aside }) {
  return (
    <header className="portal-title">
      <div>
        <p className="portal-eyebrow">Epsilon Nu Tau, internal</p>
        <h1>{children}</h1>
      </div>
      {aside}
    </header>
  );
}
