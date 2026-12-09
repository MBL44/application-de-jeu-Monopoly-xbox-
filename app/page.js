const applications = [
  ["Hub CITADELLE", "/index.html#hub"],
  ["CITADELLE Banque", "/apps/banque/index.html"],
  ["CITADELLE Voyages", "/apps/voyages/index.html"],
  ["Déclaration de propriété", "/apps/declaration/index.html"],
  ["CITADELLE Pay", "/apps/pay/index.html"],
  ["CITADELLE Parties", "/apps/parties/index.html"],
];

export default function Home() {
  return (
    <main
      style={{
        maxWidth: 760,
        margin: "10vh auto",
        padding: 24,
        fontFamily: "Arial, sans-serif",
        color: "#28352d",
      }}
    >
      <p style={{ color: "#648072", letterSpacing: ".12em", fontSize: 12 }}>
        JEU DE SOCIÉTÉ · ÉCOSYSTÈME MODULAIRE
      </p>
      <h1>CITADELLE</h1>
      <p>Toutes les applications sont réunies sur ce site. Choisissez celle à ouvrir :</p>
      <ul style={{ display: "grid", gap: 12, paddingLeft: 20 }}>
        {applications.map(([name, href]) => (
          <li key={href}>
            <a href={href}>{name} ↗</a>
          </li>
        ))}
      </ul>
    </main>
  );
}
