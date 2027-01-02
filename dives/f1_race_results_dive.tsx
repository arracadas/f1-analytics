// F1 Race Results Dive — unofficial fan-made dashboard over f1_analytics.analytics.
// Not affiliated with, approved, or endorsed by Formula 1. Data: f1api.dev.
// Runtime contract per get_dive_guide: default export, useSQLQuery, static
// Tailwind classes + inline styles, imports only from the allowed libraries.
// Circuit images are stored as BLOBs in f1_analytics.assets.circuit_images and
// rendered inline via data: URIs (not external fetches, so the runtime allows
// them). The car silhouette is our own inline SVG — no third-party marks.
import { useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";
import { ArrowDown, ArrowUp, CalendarClock, Check, Moon, Sun, Medal, Trophy } from "lucide-react";

export const REQUIRED_DATABASES = [{ type: "database", path: "md:f1_analytics", alias: "f1_analytics" }];

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const THEMES = {
  light: {
    canvas: "#f4f5f7", text: "#101418", muted: "#5b6470", grid: "#dde1e6",
    accent: "#0e7490", skeleton: "#e6e9ec", control: "#ffffff", border: "#d5dae0",
    danger: "#b42318", good: "#15803d",
  },
  dark: {
    canvas: "#0b0e11", text: "#eef2f5", muted: "#8b95a1", grid: "#232a31",
    accent: "#22d3ee", skeleton: "#1a2027", control: "#141a20", border: "#2b333c",
    danger: "#ff8a7a", good: "#4ade80",
  },
};
type Theme = typeof THEMES.light;

// Team color chips stand in for logos: the Dive runtime blocks external
// images, and team logos are third-party marks we must not reproduce.
const TEAM_COLORS: Record<string, string> = {
  mercedes: "#27f4d2", ferrari: "#e8002d", red_bull: "#3671c6", rb: "#6692ff",
  mclaren: "#ff8000", aston_martin: "#229971", alpine: "#0093cc", williams: "#64c4ff",
  sauber: "#52e252", haas: "#b6babd", alfa: "#c92d4b", alphatauri: "#2b4562",
  audi: "#d5001c", cadillac: "#d4af37",
};

// Standard official race lap counts per circuit (researched; shortened or
// weather-affected editions can differ — these are the published distances).
// Marina Bay is 62 laps from 2025 (61 in 2023-24); Madring debuted in 2026 with 56.
const LAPS_BY_CIRCUIT: Record<string, number> = {
  "Albert Park Circuit": 58,
  "Shanghai International Circuit": 56,
  "Suzuka International Circuit": 53,
  "Bahrain International Circuit": 57,
  "Jeddah Corniche Circuit": 50,
  "Miami International Autodrome": 57,
  "Circuit Gilles Villeneuve": 70,
  "Circuit de Monaco": 78,
  "Circuit de Barcelona-Catalunya": 66,
  "Red Bull Ring": 71,
  "Silverstone Circuit": 52,
  "Circuit de Spa-Francorchamps": 44,
  "Hungaroring": 70,
  "Circuit Zandvoort": 72,
  "Autodromo Nazionale Monza": 53,
  "Circuito de Madring": 56,
  "Baku City Circuit": 51,
  "Sepang International Circuit": 56,
  "Marina Bay Street Circuit": 62,
  "Circuit of The Americas": 56,
  "Autódromo Hermanos Rodríguez": 71,
  "Autodromo José Carlos Pace | Interlagos": 71,
  "Las Vegas Strip Circuit": 50,
  "Lusail International Circuit": 57,
  "Yas Marina Circuit": 58,
};

const N = (value: unknown): number => (value == null ? 0 : Number(value));
const rowsOf = (query: { data?: unknown }) => (Array.isArray(query.data) ? query.data : []);
const asText = (value: unknown): string => (value == null ? "" : String(value));
const shortRace = (name: string): string => name.replace(/^Formula 1\s+/, "").replace(/\s*20\d{2}$/, "");

function prefersDark(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches;
}

function Skeleton({ theme, height }: { theme: Theme; height: number }) {
  return <div className="animate-pulse" style={{ height, background: theme.skeleton, borderRadius: 2 }} />;
}

function SectionState({ query, theme, height, empty, children }: {
  query: { isPending?: boolean; isError?: boolean; error?: unknown; data?: unknown };
  theme: Theme; height: number; empty: string; children: React.ReactNode;
}) {
  if (query.isPending) return <Skeleton theme={theme} height={height} />;
  if (query.isError) return <p role="alert" className="text-sm" style={{ color: theme.danger }}>Could not load: {String(query.error)}</p>;
  if (rowsOf(query).length === 0) return <p className="text-sm" style={{ color: theme.muted }}>{empty}</p>;
  return <>{children}</>;
}

function Control({ theme, style, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { theme: Theme }) {
  // The runtime strips default button styles; give every control a visible shape and focus ring.
  return (
    <button
      {...props}
      className="inline-flex h-11 items-center gap-2 border px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
      style={{ background: theme.control, color: theme.text, borderColor: theme.border, borderRadius: 2, ...style }}
    />
  );
}

function SectionTitle({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return (
    <h2 className="mb-2 text-xs font-semibold uppercase tracking-widest" style={{ color: theme.muted }}>
      {children}
    </h2>
  );
}

// Hand-drawn generic open-wheel silhouette (our own drawing, no livery, no logos).
function CarSilhouette({ theme }: { theme: Theme }) {
  return (
    <svg width="76" height="28" viewBox="0 0 76 28" aria-hidden style={{ color: theme.accent, flexShrink: 0 }}>
      <circle cx="17" cy="21" r="5.5" fill="currentColor" />
      <circle cx="59" cy="21" r="5.5" fill="currentColor" />
      <circle cx="17" cy="21" r="2.2" fill={theme.canvas} />
      <circle cx="59" cy="21" r="2.2" fill={theme.canvas} />
      <path d="M4 19 h11 l4 -3.5 h13 l6 -5 h9 l4.5 3.5 12 2 5.5 2 v3.5 H4 Z" fill="currentColor" opacity="0.92" />
      <rect x="0" y="20.5" width="11" height="2.6" rx="1.2" fill="currentColor" />
      <rect x="64" y="6.5" width="11" height="2.6" rx="1.2" fill="currentColor" />
      <rect x="66.5" y="9" width="2.2" height="7" fill="currentColor" />
    </svg>
  );
}

export default function F1RaceResultsDive() {
  const [dark, setDark] = useState<boolean>(prefersDark());
  const theme = dark ? THEMES.dark : THEMES.light;
  const [season, setSeason] = useDiveState<number>("rr_season", 2026);
  const [selectedRound, setSelectedRound] = useDiveState<number>("rr_round", 0);
  // Interpolate only guarded integers into SQL; data values are never raw user input.
  const seasonId = Number.isInteger(Number(season)) && Number(season) > 1900 && Number(season) < 2200 ? Number(season) : 2026;
  const roundId = Number.isInteger(Number(selectedRound)) && Number(selectedRound) >= 0 && Number(selectedRound) < 100 ? Number(selectedRound) : 0;

  const seasons = useSQLQuery(`SELECT DISTINCT season FROM "f1_analytics"."analytics"."race_schedule" ORDER BY season DESC`);
  const freshness = useSQLQuery(`SELECT CAST(MAX(race_date) AS VARCHAR) AS as_of FROM "f1_analytics"."analytics"."race_schedule" WHERE completed_flag`);

  const rounds = useSQLQuery(`
    SELECT s."round", s.race_name, s.circuit, CAST(s.race_date AS VARCHAR) AS race_date, s.completed_flag,
           w.driver_name AS winner, w.team_name AS winner_team, w.team_id AS winner_team_id
    FROM "f1_analytics"."analytics"."race_schedule" s
    LEFT JOIN "f1_analytics"."analytics"."race_results" w
      ON w.season = s.season AND w."round" = s."round" AND w.position = 1
    WHERE s.season = ${seasonId}
    ORDER BY s."round"
  `);

  // Circuit images as data URIs (BLOB -> base64 in SQL so it arrives as VARCHAR).
  const images = useSQLQuery(`
    SELECT circuit, 'data:image/png;base64,' || base64(image) AS img
    FROM "f1_analytics"."assets"."circuit_images"
  `);

  const top10 = useSQLQuery(`
    SELECT rr.position, rr.grid_position, rr.finishing_time, rr.driver_name, rr.team_name, rr.team_id, rr.points
    FROM "f1_analytics"."analytics"."race_results" rr
    WHERE rr.season = ${seasonId} AND rr."round" = ${roundId} AND rr.position IS NOT NULL
    ORDER BY rr.position
    LIMIT 10
  `, { enabled: roundId > 0 });

  const anyFetching = [rounds, top10, images].some((q) => q.isFetching);
  const asOf = asText(rowsOf(freshness)[0]?.as_of);
  const seasonOptions = rowsOf(seasons).map((r) => N(r.season));

  const imgMap = new Map(rowsOf(images).map((r) => [asText(r.circuit), asText(r.img)]));
  const imgFor = (circuit: string): string => imgMap.get(circuit) ?? imgMap.get("__dummy__") ?? "";

  const roundRows = rowsOf(rounds).map((r) => {
    const circuit = asText(r.circuit);
    return {
      round: N(r.round), race: shortRace(asText(r.race_name)), circuit,
      date: asText(r.race_date), completed: !!r.completed_flag,
      laps: LAPS_BY_CIRCUIT[circuit] ?? null,
      winner: asText(r.winner), winnerTeam: asText(r.winner_team), winnerTeamId: asText(r.winner_team_id),
      img: imgFor(circuit),
    };
  });
  // Two columns: early season vs late season, split at the midpoint round.
  const mid = Math.ceil(roundRows.length / 2);
  const columns = [
    { label: `Early season · rounds ${roundRows.length ? roundRows[0].round : "—"}–${roundRows.length ? roundRows[mid - 1]?.round ?? "" : ""}`, rows: roundRows.slice(0, mid) },
    { label: `Late season · rounds ${roundRows.length ? (roundRows[mid]?.round ?? "—") : "—"}–${roundRows.length ? roundRows[roundRows.length - 1].round : ""}`, rows: roundRows.slice(mid) },
  ];
  const selected = roundRows.find((r) => r.round === roundId);

  const topRows = rowsOf(top10).map((r) => ({
    position: N(r.position), grid: N(r.grid_position), time: asText(r.finishing_time) || "—",
    driver: asText(r.driver_name), team: asText(r.team_name), teamId: asText(r.team_id), points: N(r.points),
  }));

  const cell = { padding: "6px 8px" } as const;
  const headCell = { ...cell, color: theme.muted, fontWeight: 400, textAlign: "left" as const };

  const renderCard = (r: typeof roundRows[number]) => (
    <button
      key={r.round}
      type="button"
      aria-pressed={r.round === roundId}
      onClick={() => setSelectedRound(r.round === roundId ? 0 : r.round)}
      className="block w-full border p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      style={{
        background: theme.control, borderColor: r.round === roundId ? theme.accent : theme.border,
        borderRadius: 2, cursor: "pointer", minHeight: 44,
      }}
    >
      {r.img
        ? (
          <span style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 170, overflow: "hidden", margin: "-12px -12px 8px", borderRadius: "2px 2px 0 0", background: theme.skeleton }}>
            <img src={r.img} alt={`Circuit layout: ${r.circuit}`} style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", objectFit: "contain", display: "block" }} />
          </span>
        )
        : <Skeleton theme={theme} height={170} />}
      <span className="mt-2 flex items-center justify-between gap-2" style={{ display: "flex" }}>
        <span className="text-xs font-semibold tabular-nums" style={{ color: theme.accent, fontFamily: FONT_MONO }}>R{r.round}</span>
        {r.completed
          ? <span className="inline-flex items-center gap-1 text-xs" style={{ color: theme.muted }}><Check size={13} /> Completed</span>
          : <span className="inline-flex items-center gap-1 text-xs" style={{ color: theme.accent }}><CalendarClock size={13} /> Upcoming</span>}
      </span>
      <span className="mt-1 block text-sm font-semibold leading-snug">{r.race}</span>
      <span className="mt-1 block text-xs" style={{ color: theme.muted }}>{r.circuit}</span>
      <span className="block text-xs tabular-nums" style={{ color: theme.muted }}>
        {r.date}{r.laps ? ` · ${r.laps} laps` : ""}
      </span>
      {r.winner && (
        <span className="mt-2 flex items-center gap-1 text-xs" style={{ display: "flex" }}>
          <Trophy size={13} style={{ color: theme.accent, flexShrink: 0 }} />
          <span className="truncate">{r.winner}</span>
          <span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: TEAM_COLORS[r.winnerTeamId] ?? theme.accent, flexShrink: 0 }} />
          <span className="truncate" style={{ color: theme.muted }}>{r.winnerTeam}</span>
        </span>
      )}
    </button>
  );

  return (
    <main className="min-h-screen" style={{ background: theme.canvas, color: theme.text, fontFamily: FONT_SANS, padding: "2cm" }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <CarSilhouette theme={theme} />
          <div>
            <h1 className="text-2xl font-bold uppercase italic tracking-tight" style={{ borderBottom: `3px solid ${theme.accent}`, display: "inline-block" }}>
              F1 Race Results
            </h1>
            <p className="mt-2 text-xs" style={{ color: theme.muted }}>
              Season {seasonId}{asOf ? ` · data as of ${asOf}` : ""}{anyFetching ? " · updating…" : ""}
            </p>
            <p className="mt-1 text-xs" style={{ color: theme.muted }}>
              Unofficial fan-made dashboard — not affiliated with, approved, or endorsed by Formula 1. Data: f1api.dev.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Season and display">
          {seasonOptions.map((s) => (
            <Control key={s} theme={theme} aria-pressed={s === seasonId} onClick={() => { setSeason(s); setSelectedRound(0); }}
              style={s === seasonId ? { borderColor: theme.accent, color: theme.accent, fontWeight: 600 } : undefined}>
              {s}
            </Control>
          ))}
          <Control theme={theme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"} onClick={() => setDark(!dark)}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            <span className="sr-only md:not-sr-only">{dark ? "Light" : "Dark"}</span>
          </Control>
        </div>
      </header>

      <div className="mt-6" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 24, alignItems: "start" }}>
      <section aria-label="Race cards">
        <SectionTitle theme={theme}>Races · {seasonId} — select a card for the top 10</SectionTitle>
        <SectionState query={rounds} theme={theme} height={220} empty={`No schedule for ${seasonId}.`}>
          {images.isError && <p role="alert" className="mb-2 text-sm" style={{ color: theme.danger }}>Could not load circuit images: {String(images.error)}</p>}
          {columns.map((col) => (
            <div key={col.label} className="mb-6">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest" style={{ color: theme.muted }}>{col.label}</h3>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16 }}>
                {col.rows.map(renderCard)}
              </div>
            </div>
          ))}
        </SectionState>
      </section>

      <div>
      <section aria-label="Selected race top 10" style={{ position: "sticky", top: 16 }}>
        {roundId === 0 ? (
          <>
            <SectionTitle theme={theme}>Top 10 · selected race</SectionTitle>
            <p className="text-sm" style={{ color: theme.muted }}>Select a race card to see its top 10 finishers here.</p>
          </>
        ) : (
          <>
            <SectionTitle theme={theme}>
              Top 10 · round {roundId}{selected ? ` ${selected.race}` : ""} · {selected ? selected.circuit : ""}{selected?.date ? ` · ${selected.date}` : ""}
            </SectionTitle>
            <SectionState query={top10} theme={theme} height={280} empty={`No classified top 10 for round ${roundId}.`}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                      <th style={headCell}>Pos</th><th style={headCell}>Driver</th><th style={headCell}>Team</th>
                      <th style={{ ...headCell, textAlign: "right" }}>Grid</th><th style={headCell}>Time</th>
                      <th style={{ ...headCell, textAlign: "right" }}>Points</th><th style={{ ...headCell, textAlign: "right" }}>Δ Pos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topRows.map((r) => {
                      const change = r.grid === 0 ? null : r.grid - r.position;
                      return (
                        <tr key={r.position} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                          <td style={cell}>
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              {r.position === 1 && <Trophy size={14} style={{ color: theme.accent }} />}
                              {r.position > 1 && r.position <= 3 && <Medal size={14} style={{ color: theme.muted }} />}
                              {r.position}
                            </span>
                          </td>
                          <td style={cell}>{r.driver}</td>
                          <td style={cell}>
                            <span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: TEAM_COLORS[r.teamId] ?? theme.accent, marginRight: 8 }} />
                            <span style={{ color: theme.muted }}>{r.team}</span>
                          </td>
                          <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.grid === 0 ? "PL" : r.grid}</td>
                          <td style={{ ...cell }} className="tabular-nums">{r.time}</td>
                          <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.points}</td>
                          <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">
                            {change === null ? "—" : change === 0 ? (
                              <span className="inline-flex items-center gap-1" style={{ color: theme.muted }}>0</span>
                            ) : change > 0 ? (
                              <span className="inline-flex items-center gap-1" style={{ color: theme.good }}><ArrowUp size={14} />+{change}</span>
                            ) : (
                              <span className="inline-flex items-center gap-1" style={{ color: theme.danger }}><ArrowDown size={14} />{change}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </SectionState>
          </>
        )}
      </section>

      <section aria-label="Solution description" className="mt-8 border-t pt-4" style={{ borderColor: theme.grid }}>
        <SectionTitle theme={theme}>Solution description</SectionTitle>
        <p className="text-sm leading-relaxed" style={{ color: theme.text }}>
          This dashboard is powered by automated data pipelines that connect to a public Formula 1 results
          API (f1api.dev) and refresh weekly during the season, extracting the latest race results, standings
          and calendar and loading them into a cloud data warehouse. The data is organized in three layers —
          raw, staging and analytics: raw keeps the data exactly as it arrives, staging cleans and structures
          it, and analytics turns it into the ready-to-use tables behind the charts and tables you see here.
          The whole pipeline was built with AI-assisted code generation.
        </p>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: theme.text }}>
          <strong>Tech stack.</strong> MotherDuck, a cloud data warehouse built on DuckDB, stores and queries
          the data; small Python jobs handle the data ingestion and transformation; SQL defines the tables;
          and a React web dashboard renders everything you see on this page. The entire setup runs in the
          cloud end to end — there are no servers to maintain.
        </p>
      </section>
      </div>
      </div>
    </main>
  );
}
