/** Frise géométrique inspirée des pagnes d'Afrique de l'Ouest : triangles et losanges, indigo et terre cuite. */
export function Frieze() {
  const items = Array.from({ length: 80 }, (_, i) => i);
  return (
    <svg className="frieze" aria-hidden="true" viewBox="0 0 2240 18" preserveAspectRatio="xMinYMid slice">
      {items.map((i) => (
        <g key={i}>
          <path d={`M${i * 28} 14 L${i * 28 + 14} 2 L${i * 28 + 28} 14 Z`} fill={i % 2 ? "#b4502a" : "#2e3c8c"} />
          <rect x={i * 28 + 11} y={13} width={6} height={6} transform={`rotate(45 ${i * 28 + 14} 16)`} fill={i % 2 ? "#2e3c8c" : "#b4502a"} />
        </g>
      ))}
    </svg>
  );
}
