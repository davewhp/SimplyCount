// Íconos de línea de la app (24×24, trazo redondeado). Un solo juego para el menú, las pestañas,
// los indicadores y el ícono de cada sección en el encabezado de la página.
const PATHS = {
  home: "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z",
  cart: "M3 4h2.2l2.1 10.1a1.6 1.6 0 0 0 1.6 1.3h8.2a1.6 1.6 0 0 0 1.5-1.2L20.4 8H6.1M9.5 20.2h.01M17 20.2h.01",
  file: "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M9.5 13h5M9.5 17h5",
  coins:
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM14.7 9.3c-.5-.9-1.5-1.4-2.7-1.4-1.6 0-2.8.8-2.8 2 0 2.8 5.7 1.6 5.7 4.3 0 1.2-1.3 2-2.9 2-1.3 0-2.4-.6-2.9-1.5M12 6.3v1.6M12 16.2v1.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2",
  contacts:
    "M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6zM3.5 7.5h2.5M3.5 12h2.5M3.5 16.5h2.5M12 11a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM8.6 16.2c.5-1.8 1.8-2.8 3.4-2.8s2.9 1 3.4 2.8",
  box: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
  bank: "M3 9l9-5 9 5M5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18",
  briefcase: "M4 8h16v11H4zM9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 13h16",
  book: "M5 5a2 2 0 0 1 2-2h12v15H7a2 2 0 0 0-2 2zM5 20a2 2 0 0 0 2 1h12v-3M9 7h6",
  scale: "M12 4v16M8 20h8M5 7h14M7 7l-2.8 6.2a2.8 2.8 0 0 0 5.6 0zM17 7l-2.8 6.2a2.8 2.8 0 0 0 5.6 0z",
  pie: "M12 3v9h9A9 9 0 1 1 12 3zM15 3.5a8.5 8.5 0 0 1 5.5 5.5H15z",
  swap: "M4 7.5h13M14 4.5l3 3-3 3M20 16.5H7M10 13.5l-3 3 3 3",
  flag: "M5 21V4M5 4h12l-2.5 4L17 12H5",
  people: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c.6-3 3-5 6-5s5.4 2 6 5M17 11a2.5 2.5 0 1 0 0-5M21 19c-.4-2.3-1.9-3.9-4-4.5",
  sliders: "M4 7h9M17 7h3M15 5v4M4 12h3M11 12h9M9 10v4M4 17h11M19 17h1M17 15v4",
  building: "M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18M8 8h3M8 12h3M8 16h3",
  shield: "M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6zM9 12l2 2 4-4",
  bell: "M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0",
  "chev-down": "M6 9l6 6 6-6",
  "chev-left": "M15 6l-6 6 6 6",
  "chev-right": "M9 6l6 6-6 6",
  updown: "M8 9.5l4-4 4 4M8 14.5l4 4 4-4",
  "arrow-right": "M5 12h14M13 6l6 6-6 6",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  percent: "M19 5 5 19M9 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  calendar: "M7 3v3M17 3v3M4 9h16M5 5h14v15H5z",
  plus: "M12 5v14M5 12h14",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  alert: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V13M12 16.5v.01",
  warn: "M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.2v.01",
  "check-circle": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.2 12.3l2.5 2.5 5.1-5.3",
  check: "M5 12.5l4.5 4.5L19 7.5",
  half: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v18",
  pencil: "M4 20l4-1 11-11-3-3L5 16zM14 6l3 3",
  ban: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.7 5.7l12.6 12.6",
  menu: "M4 7h16M4 12h16M4 17h16",
  x: "M6 6l12 12M18 6L6 18",
  bars: "M5 20V11M10 20V5M15 20v-7M20 20V8",
  logout: "M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3M10 16l4-4-4-4M14 12H4",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3",
  upload: "M12 15V4M7.5 8.5 12 4l4.5 4.5M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5v.01",
  lock: "M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5M6.5 10.5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM12 14.5v2.5",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  trash: "M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13M10 11v5M14 11v5",
  money:
    "M12 3v18M16.5 7.5c-.7-1.2-2.4-2-4.5-2-2.5 0-4.5 1.3-4.5 3.2 0 4.6 9 2.6 9 7.1 0 1.9-2 3.2-4.5 3.2-2.1 0-3.8-.8-4.5-2",
  play: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 8.5v7l5.5-3.5z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, stroke = 1.7, className }: { name: IconName; size?: number; stroke?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

// El mismo ícono como imagen para una máscara CSS (el color lo pone la hoja de estilos)
export function iconMask(name: IconName) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[name]}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
