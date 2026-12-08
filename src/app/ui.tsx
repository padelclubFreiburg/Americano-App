/**
 * Bausteine nach CI-Guide (Abschnitte 3 und 8): Buttons, Cards, Hinweisboxen, Formularfelder,
 * Badges. Andere Stile nicht erfinden, sondern diese Komponenten nutzen.
 */
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type InputHTMLAttributes } from "react";
import { X } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "signal" | "quiet";

const base =
  "inline-flex min-h-touch min-w-touch items-center justify-center gap-2 rounded-sm border-2 px-5 py-2 text-center text-base leading-tight font-semibold no-underline transition-colors disabled:cursor-not-allowed disabled:opacity-50";
const variants: Record<ButtonVariant, string> = {
  primary: "border-neutraldark bg-neutraldark text-white enabled:hover:border-primary-dark enabled:hover:bg-primary-dark",
  secondary: "border-neutraldark bg-white text-neutraldark enabled:hover:bg-primary-tint",
  signal: "border-signal bg-signal text-neutraldark enabled:hover:border-signal-hover enabled:hover:bg-signal-hover",
  quiet: "border-transparent bg-transparent px-3 text-primary-dark underline underline-offset-2 enabled:hover:bg-primary-tint",
};

export function buttonClass(variant: ButtonVariant = "secondary", extra = ""): string {
  return `${base} ${variants[variant]} ${extra}`;
}

export function Button({ variant = "secondary", className = "", type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={buttonClass(variant, className)} {...rest} />;
}

export function LinkButton({ href, variant = "secondary", className = "", children, ...rest }: { href: string; variant?: ButtonVariant; className?: string; children: ReactNode; target?: string; rel?: string }) {
  return (
    <a href={href} className={buttonClass(variant, className)} {...rest}>
      {children}
    </a>
  );
}

export function Card({ children, className = "", as: As = "section" }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" }) {
  return <As className={`rounded-lg border border-border bg-neutrallight p-4 sm:p-6 ${className}`}>{children}</As>;
}

export type NoticeKind = "info" | "success" | "warning" | "error";
const noticeLine: Record<NoticeKind, string> = { info: "border-l-secondary", success: "border-l-success", warning: "border-l-warning", error: "border-l-danger" };
const noticeWord: Record<NoticeKind, string> = { info: "Info", success: "Erfolg", warning: "Warnung", error: "Fehler" };

/** Hinweisbox: Statuslinie links, Statuswort vorn, nie nur Farbe. */
export function Notice({ kind = "info", title, children, className = "" }: { kind?: NoticeKind; title?: string; children?: ReactNode; className?: string }) {
  const urgent = kind === "error" || kind === "warning";
  return (
    <div role={urgent ? "alert" : "status"} className={`rounded-sm border border-border border-l-4 bg-white px-4 py-3 sm:px-6 sm:py-4 ${noticeLine[kind]} ${className}`}>
      <p>
        <span className="font-semibold">{title ?? noticeWord[kind]}:</span> {children}
      </p>
    </div>
  );
}

export function Badge({ children, kind = "default", className = "" }: { children: ReactNode; kind?: "default" | "live" | "muted"; className?: string }) {
  const cls =
    kind === "live"
      ? "bg-signal text-neutraldark"
      : kind === "muted"
        ? "bg-neutrallight text-text-muted border border-border"
        : "bg-primary-tint text-primary-dark";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-sm px-3 py-1 text-sm leading-5 font-semibold whitespace-nowrap ${cls} ${className}`}>
      {kind === "live" && <span aria-hidden="true" className="inline-block size-2 rounded-full bg-neutraldark" />}
      {children}
    </span>
  );
}

const fieldCls = "block w-full min-h-touch rounded-sm border bg-white px-3 py-2 text-base text-neutraldark";

export function Field({
  label,
  help,
  error,
  className = "",
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: string; help?: string; error?: string | null }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block font-semibold">
        {label}
      </label>
      {help && (
        <p id={`${id}-help`} className="mb-2 text-text-muted">
          {help}
        </p>
      )}
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[help ? `${id}-help` : "", error ? `${id}-err` : ""].filter(Boolean).join(" ") || undefined}
        className={`${fieldCls} ${error ? "border-2 border-danger" : "border-field-border"}`}
        {...rest}
      />
      {error && (
        <p id={`${id}-err`} className="mt-2 text-danger">
          Fehler: {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({ label, help, className = "", children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; help?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-2 block font-semibold">
        {label}
      </label>
      {help && <p className="mb-2 text-text-muted">{help}</p>}
      <select id={id} className={`${fieldCls} border-field-border`} {...rest}>
        {children}
      </select>
    </div>
  );
}

export function Checkbox({ label, help, checked, onChange, disabled }: { label: ReactNode; help?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex min-h-touch cursor-pointer items-start gap-3 py-2">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-neutraldark" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="font-semibold">{label}</span>
        {help && <span className="block text-text-muted">{help}</span>}
      </span>
    </label>
  );
}

/** Dialog über das native <dialog>-Element (Fokus, Esc, Hintergrund) */
export function Dialog({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onCancel={onClose}
      aria-labelledby={titleId}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? "max-w-3xl" : "max-w-lg"} rounded-lg border border-border bg-white p-0 text-neutraldark backdrop:bg-neutraldark/60`}
    >
      {open && (
        <div className="max-h-[85vh] overflow-y-auto p-4 sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={titleId} className="type-h3">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="-m-2 inline-flex size-touch shrink-0 items-center justify-center rounded-sm hover:bg-primary-tint" aria-label="Schließen">
              <X className="size-6" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Spielfeld-Muster nach CI 6: Padel-Court von oben, weiße Linien 6–22 %, Ball als Neon-Punkt. Nur auf dunklem Grund. */
export function CourtLines({ className = "" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 220 120" fill="none" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">
      <g stroke="#fff" strokeWidth="2" vectorEffect="non-scaling-stroke">
        <rect x="10" y="10" width="200" height="100" strokeOpacity="0.2" vectorEffect="non-scaling-stroke" />
        <line x1="110" y1="4" x2="110" y2="116" strokeOpacity="0.22" vectorEffect="non-scaling-stroke" />
        <line x1="40.5" y1="10" x2="40.5" y2="110" strokeOpacity="0.12" vectorEffect="non-scaling-stroke" />
        <line x1="179.5" y1="10" x2="179.5" y2="110" strokeOpacity="0.12" vectorEffect="non-scaling-stroke" />
        <line x1="40.5" y1="60" x2="179.5" y2="60" strokeOpacity="0.08" vectorEffect="non-scaling-stroke" />
      </g>
      <circle cx="152" cy="34" r="4" fill="#c8f000" />
    </svg>
  );
}

export function Spinner({ label = "Lädt …" }: { label?: string }) {
  return (
    <p className="py-8 text-center text-text-muted" role="status">
      {label}
    </p>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange, label }: { tabs: { id: T; label: string }[]; active: T; onChange: (id: T) => void; label: string }) {
  return (
    <nav aria-label={label} className="no-print -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1 border-b border-border">
        {tabs.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              aria-current={active === t.id ? "page" : undefined}
              onClick={() => onChange(t.id)}
              className={`min-h-touch border-b-4 px-3 py-2 font-semibold whitespace-nowrap ${active === t.id ? "border-neutraldark text-neutraldark" : "border-transparent text-text-muted hover:border-primary hover:text-neutraldark"}`}
            >
              {t.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Segmented<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-sm border-2 border-neutraldark">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-touch px-4 text-base font-semibold ${value === o.id ? "bg-neutraldark text-white" : "bg-white text-neutraldark hover:bg-primary-tint"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
