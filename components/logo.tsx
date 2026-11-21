// Logo de SimplyCount: tres barras que crecen (índigo claro, menta e índigo).
export default function LogoMark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 34 34" aria-hidden="true" className={className}>
      <rect x="4" y="19" width="7" height="11" rx="3.5" fill="#8b95ff" />
      <rect x="13.5" y="12" width="7" height="18" rx="3.5" fill="#16c7a2" />
      <rect x="23" y="4" width="7" height="26" rx="3.5" fill="#6c79ff" />
    </svg>
  );
}
