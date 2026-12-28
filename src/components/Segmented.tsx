// A pill switch with a sliding highlight under the chosen one: the same
// control as Flux Nutrition's (components/Segmented.tsx). In Depends it's
// an open window in the frost (.sky-window.sky-clear).
export function Segmented<K extends string>({ label, value, options, onChange, className = '' }: {
  label: string
  value: K
  options: { key: K; label: string }[]
  onChange: (key: K) => void
  className?: string
}) {
  const at = Math.max(0, options.findIndex((o) => o.key === value))
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`sky-window sky-clear glass-panel relative grid w-full rounded-full p-[3px] ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-[3px] left-[3px] rounded-full bg-primary shadow-[0_0_10px_rgba(var(--primary-rgb),0.35)] transition-transform duration-300 ease-out motion-reduce:transition-none"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${at * 100}%)` }}
      />
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="tab"
          aria-selected={value === o.key}
          onClick={() => onChange(o.key)}
          className={`relative z-10 rounded-full py-2 text-[11px] font-bold uppercase tracking-wider transition-colors active:scale-95 ${value === o.key ? 'text-black' : 'text-muted hover:text-white'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
