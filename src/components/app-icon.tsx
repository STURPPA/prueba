/** Ícono de la app para ImageResponse: avión amarillo sobre rosa de rumbos. */
export function AppIconArt({ size }: { size: number }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0a0e13" }}>
      <svg width={size * 0.78} height={size * 0.78} viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10.5" fill="none" stroke="#3ec7ff" strokeWidth="0.8" />
        <path d="M12 0.8 13 3.2h-2Z" fill="#e040fb" />
        <path d="M12 3.5c.8 0 1.2.9 1.2 1.9v4.4l6.3 3.8v1.8l-6.3-1.9v3.7l1.9 1.5v1.4L12 19.4l-3.1.7v-1.4l1.9-1.5v-3.7l-6.3 1.9v-1.8l6.3-3.8V5.4c0-1 .4-1.9 1.2-1.9Z" fill="#ffd60a" />
      </svg>
    </div>
  );
}
