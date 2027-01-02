/**
 * Logo de FlyWithFer: una F hecha de dos alas, con la estela magenta de la ruta, sobre el cielo.
 * Es un cuadrado a sangre (cada sistema le redondea las esquinas) y el dibujo queda dentro del
 * círculo central que Android no recorta. Los PNG de ios/App/App/Assets.xcassets salen de aquí.
 * Con dos logos en la misma página cada uno lleva su gradientId: si uno está oculto, el otro pierde el cielo.
 */
export function Logo({ size, className, gradientId = "fwf-cielo" }: { size: number; className?: string; gradientId?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0a1f5c" />
          <stop offset="0.6" stopColor="#1f6bff" />
          <stop offset="1" stopColor="#35d0ff" />
        </linearGradient>
      </defs>
      <rect width="100" height="100" fill={`url(#${gradientId})`} />
      <g transform="translate(50 50) scale(0.79) translate(-51 -52)">
        <path d="M25.5 52 30 37C33 27 39 22 49 22H89C81 34 72 39 60 39H51C48 39 46.5 40 45.6 43L44.7 46H72C65 56.5 58 61 48 61H40L39.6 62Z" fill="#fff" />
        <path d="M25.5 52 39.6 62C36 73 27 81 11 83C19 75 22.5 64 25.5 52Z" fill="#ff5df0" />
      </g>
    </svg>
  );
}

/** Ícono de la app para ImageResponse. */
export function AppIconArt({ size }: { size: number }) {
  return <div style={{ width: "100%", height: "100%", display: "flex" }}><Logo size={size} /></div>;
}
