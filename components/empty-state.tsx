// Estado vacío: una ilustración sencilla (documento en un círculo índigo) con el título y la ayuda.
export default function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="sc-empty">
      <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true" className="sc-empty-img">
        <circle cx="56" cy="56" r="52" fill="#eef0ff" />
        <rect x="34" y="26" width="44" height="58" rx="8" fill="#ffffff" stroke="#c9d0ff" strokeWidth="2" />
        <rect x="42" y="38" width="22" height="5" rx="2.5" fill="#465bff" />
        <rect x="42" y="50" width="28" height="4" rx="2" fill="#d5dbe8" />
        <rect x="42" y="59" width="24" height="4" rx="2" fill="#d5dbe8" />
        <rect x="42" y="68" width="18" height="4" rx="2" fill="#d5dbe8" />
        <circle cx="78" cy="80" r="14" fill="#16c7a2" stroke="#ffffff" strokeWidth="4" />
        <path d="M72 80.5l4 4 8-8.5" fill="none" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <p className="sc-empty-title">{title}</p>
      {children && <div className="sc-empty-text">{children}</div>}
    </div>
  );
}
