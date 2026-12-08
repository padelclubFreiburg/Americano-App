/**
 * Seiten:
 *   /                    Startseite
 *   /admin               Turniere (Cloudflare Access)
 *   /admin/t/:id         ein Turnier (?tab=…)
 *   /eingabe/:token      Ergebniseingabe vor Ort (PIN)
 *   /live/:token         öffentliche Live-Ansicht
 */
import { AdminList } from "./pages/AdminList";
import { AdminTournament } from "./pages/AdminTournament";
import { EntryPage } from "./pages/Entry";
import { Home, NotFound } from "./pages/Home";
import { LivePage } from "./pages/Live";
import { useLocation } from "./router";

export function App() {
  const { path } = useLocation();
  const p = path.replace(/\/+$/, "") || "/";
  let m: RegExpMatchArray | null;
  if (p === "/") return <Home />;
  if (p === "/admin") return <AdminList />;
  if ((m = p.match(/^\/admin\/t\/([\w-]+)$/))) return <AdminTournament key={m[1]} id={m[1]!} />;
  if ((m = p.match(/^\/eingabe\/([\w-]+)$/))) return <EntryPage key={m[1]} token={m[1]!} />;
  if ((m = p.match(/^\/live\/([\w-]+)$/))) return <LivePage key={m[1]} token={m[1]!} />;
  return <NotFound />;
}
