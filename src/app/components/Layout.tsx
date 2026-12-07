import type { ReactNode } from "react";
import { onLinkClick } from "../router";
import { CourtLines } from "../ui";

const VEREIN = "https://www.padelclub-freiburg.de";

export function Footer() {
  return (
    <footer className="no-print mt-16 border-t border-border">
      <div className="mx-auto flex max-w-content flex-wrap items-center justify-between gap-4 px-4 py-6 text-text-muted sm:px-6">
        <p>© {new Date().getFullYear()} Padel Club Freiburg e.V.</p>
        <p className="flex gap-4">
          <a href={`${VEREIN}/impressum`}>Impressum</a>
          <a href={`${VEREIN}/datenschutz`}>Datenschutz</a>
        </p>
      </div>
    </footer>
  );
}

/** Heller Kopf mit Vereinslogo (Admin, Startseite) */
export function LightHeader({ right, home = "/" }: { right?: ReactNode; home?: string }) {
  return (
    <header className="no-print border-b border-border bg-white">
      <div className="mx-auto flex max-w-content items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <a href={home} onClick={onLinkClick} className="flex min-h-touch items-center gap-3 no-underline">
          <img src="/pcf-logo-horizontal-hell.svg" alt="Padel Club Freiburg e.V." className="h-9 w-auto sm:h-10" width="180" height="40" />
          <span className="hidden border-l border-border pl-3 font-semibold text-neutraldark sm:inline">Turnier</span>
        </a>
        {right}
      </div>
    </header>
  );
}

/** Dunkler Kopf mit Spielfeldlinien (Turniertag: Eingabe, Live-Ansicht) */
export function DarkHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="on-dark relative overflow-hidden bg-neutraldark text-white">
      <CourtLines className="pointer-events-none absolute top-0 right-0 h-full w-1/2 min-w-[16rem] opacity-80" />
      <div className="relative mx-auto max-w-content px-4 py-5 sm:px-6 sm:py-8">
        <img src="/pcf-logo-horizontal-dunkel.svg" alt="Padel Club Freiburg e.V." className="mb-4 h-8 w-auto" width="160" height="32" />
        <h1 className="type-hero break-words">{title}</h1>
        {subtitle && <p className="mt-2 text-lg text-border">{subtitle}</p>}
        {children && <div className="mt-4">{children}</div>}
      </div>
    </header>
  );
}

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-content px-4 sm:px-6 ${className}`}>{children}</div>;
}
