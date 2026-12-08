import { Container, Footer, LightHeader } from "../components/Layout";
import { LinkButton } from "../ui";

export function Home() {
  return (
    <>
      <LightHeader />
      <main id="inhalt">
        <Container className="py-10 sm:py-16">
          <h1 className="type-hero">Turnier-App</h1>
          <p className="mt-4 max-w-2xl text-lg text-text-muted">
            Spielplan, Ergebnisse und Rangliste für die Americano-Turniere des Padel Club Freiburg e.V. Den Link zur Live-Ansicht oder zur Ergebniseingabe bekommst du am
            Turniertag von der Turnierleitung, meist als QR-Code.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href="/admin" variant="primary">
              Zur Turnierleitung
            </LinkButton>
            <LinkButton href="https://www.padelclub-freiburg.de">Zur Vereinsseite</LinkButton>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
}

export function NotFound() {
  return (
    <>
      <LightHeader />
      <main id="inhalt">
        <Container className="py-16">
          <h1 className="type-hero">Nicht gefunden</h1>
          <p className="mt-4 text-lg text-text-muted">Diese Seite gibt es nicht. Prüf den Link oder frag die Turnierleitung.</p>
          <div className="mt-8">
            <LinkButton href="/" variant="primary">
              Zur Startseite
            </LinkButton>
          </div>
        </Container>
      </main>
      <Footer />
    </>
  );
}
