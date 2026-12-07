const DELAYS = ["", "motion-safe:[animation-delay:0.15s]", "motion-safe:[animation-delay:0.3s]"];

/** Three bouncing dots for a pending reply; only the dots show, the word stays for screen readers. */
export function ThinkingDots({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-1 align-middle">
      <span className="sr-only">{label}</span>
      {DELAYS.map((delay, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`inline-block size-1.5 rounded-full bg-current motion-safe:animate-[tk-dot-bounce_1.2s_ease-in-out_infinite] motion-reduce:animate-none ${delay}`}
        />
      ))}
    </span>
  );
}
