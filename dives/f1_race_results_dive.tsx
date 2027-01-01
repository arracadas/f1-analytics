// F1 Race Results Dive — unofficial fan-made dashboard over f1_analytics.analytics.
// Not affiliated with, approved, or endorsed by Formula 1. Data: f1api.dev.
// Runtime contract per get_dive_guide: default export, useSQLQuery, static
// Tailwind classes + inline styles, imports only from the allowed libraries.
// Circuit images are NOT inlined (the Dive runtime blocks external <img>);
// each card links out to the PNG hosted on the public GitHub repo, which the
// viewer opens in a new tab.
import { useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";
import { ArrowDown, ArrowUp, CalendarClock, Check, ExternalLink, Moon, Sun, Medal, Trophy } from "lucide-react";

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

// Circuit images live in the public GitHub repo under docs/f1_circuits/.
// Keyed by the analytics.race_schedule circuit name; unknown circuits get the dummy tile.
const IMAGE_BASE = "https://raw.githubusercontent.com/arracadas/f1-analytics/main/docs/f1_circuits/";
const DUMMY_IMAGE = "dummy.png";
const CIRCUIT_IMAGE: Record<string, string> = {
  "Albert Park Circuit": "01 - Melbourne.png",
  "Shanghai International Circuit": "02 - Shanghai.png",
  "Suzuka International Circuit": "03 - Suzuka.png",
  "Bahrain International Circuit": "04 - Sakhir.png",
  "Jeddah Corniche Circuit": "05 - Jeddah.png",
  "Miami International Autodrome": "06 - Miami.png",
  "Circuit Gilles Villeneuve": "07 - Montreal.png",
  "Circuit de Monaco": "08 - Monte Carlo.png",
  "Circuit de Barcelona-Catalunya": "09 - Barcelona.png",
  "Red Bull Ring": "10 - Spielberg.png",
  "Silverstone Circuit": "11 - Silverstone.png",
  "Circuit de Spa-Francorchamps": "12 - Spa.png",
  "Hungaroring": "13 - Hungaroring.png",
  "Circuit Zandvoort": "14 - Zandvoort.png",
  "Autodromo Nazionale Monza": "15 - Monza.png",
  "Circuito de Madring": "16 - Madrid.png",
  "Baku City Circuit": "17 - Baku.png",
  "Marina Bay Street Circuit": "18 - Marina Bay.png",
  "Circuit of The Americas": "19 - Austin.png",
  "Autódromo Hermanos Rodríguez": "20 - Mexico City.png",
  "Autodromo José Carlos Pace | Interlagos": "21 - Interlagos.png",
  "Las Vegas Strip Circuit": "22 - Las Vegas.png",
  "Lusail International Circuit": "23 - Lusail.png",
  "Yas Marina Circuit": "24 - Yas Marina.png",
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

  const top10 = useSQLQuery(`
    SELECT rr.position, rr.grid_position, rr.finishing_time, rr.driver_name, rr.team_name, rr.team_id, rr.points
    FROM "f1_analytics"."analytics"."analytics".race_results rr
    WHERE rr.season = ${seasonId} AND rr."round" = ${roundId} AND rr.position IS NOT NULL
    ORDER BY rr.position
    LIMIT 10
  `, { enabled: roundId > 0 });

  const anyFetching = [rounds, top10].some((q) => q.isFetching);
  const asOf = asText(rowsOf(freshness)[0]?.as_of);
  const seasonOptions = rowsOf(seasons).map((r) => N(r.season));

  const roundRows = rowsOf(rounds).map((r) => {
    const circuit = asText(r.circuit);
    const file = CIRCUIT_IMAGE[circuit] ?? DUMMY_IMAGE;
    return {
      round: N(r.round), race: shortRace(asText(r.race_name)), circuit,
      date: asText(r.race_date), completed: !!r.completed_flag,
      laps: LAPS_BY_CIRCUIT[circuit] ?? null,
      winner: asText(r.winner), winnerTeam: asText(r.winner_team), winnerTeamId: asText(r.winner_team_id),
      imageUrl: IMAGE_BASE + encodeURI(file),
    };
  });
  const selected = roundRows.find((r) => r.round === roundId);

  const topRows = rowsOf(top10).map((r) => ({
    position: N(r.position), grid: N(r.grid_position), time: asText(r.finishing_time) || "—",
    driver: asText(r.driver_name), team: asText(r.team_name), teamId: asText(r.team_id), points: N(r.points),
  }));

  const cell = { padding: "6px 8px" } as const;
  const headCell = { ...cell, color: theme.muted, fontWeight: 400, textAlign: "left" as const };

  return (
    <main className="min-h-screen" style={{ background: theme.canvas, color: theme.text, fontFamily: FONT_SANS, padding: "2cm" }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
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

      <section aria-label="Race cards" className="mt-6">
        <SectionTitle theme={theme}>Races · {seasonId} — select a card for the top 10</SectionTitle>
        <SectionState query={rounds} theme={theme} height={220} empty={`No schedule for ${seasonId}.`}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {roundRows.map((r) => (
              <div
                key={r.round}
                role="button"
                tabIndex={0}
                aria-pressed={r.round === roundId}
                onClick={() => setSelectedRound(r.round === roundId ? 0 : r.round)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedRound(r.round === roundId ? 0 : r.round); } }}
                className="border p-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{
                  background: theme.control, borderColor: r.round === roundId ? theme.accent : theme.border,
                  borderRadius: 2, cursor: "pointer", minHeight: 44,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold tabular-nums" style={{ color: theme.accent, fontFamily: FONT_MONO }}>R{r.round}</span>
                  {r.completed
                    ? <span className="inline-flex items-center gap-1 text-xs" style={{ color: theme.muted }}><Check size={13} /> Completed</span>
                    : <span className="inline-flex items-center gap-1 text-xs" style={{ color: theme.accent }}><CalendarClock size={13} /> Upcoming</span>}
                </div>
                <p className="mt-1 text-sm font-semibold leading-snug">{r.race}</p>
                <p className="mt-1 text-xs" style={{ color: theme.muted }}>{r.circuit}</p>
                <p className="text-xs tabular-nums" style={{ color: theme.muted }}>
                  {r.date}{r.laps ? ` · ${r.laps} laps` : ""}
                </p>
                {r.winner && (
                  <p className="mt-2 flex items-center gap-1 text-xs">
                    <Trophy size={13} style={{ color: theme.accent, flexShrink: 0 }} />
                    <span className="truncate">{r.winner}</span>
                    <span aria-hidden style={{ display: "inline-block", width: 9, height: 9, borderRadius: 2, background: TEAM_COLORS[r.winnerTeamId] ?? theme.accent, flexShrink: 0 }} />
                    <span className="truncate" style={{ color: theme.muted }}>{r.winnerTeam}</span>
                  </p>
                )}
                <a
                  href={r.imageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="mt-2 inline-flex min-h-11 items-center gap-1 text-xs underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  style={{ color: theme.accent }}
                >
                  Circuit image <ExternalLink size={12} />
                </a>
              </div>
            ))}
          </div>
        </SectionState>
      </section>

      <section aria-label="Selected race top 10" className="mt-8">
        {roundId === 0 ? (
          <>
            <SectionTitle theme={theme}>Top 10 · selected race</SectionTitle>
            <p className="text-sm" style={{ color: theme.muted }}>Select a race card above to see its top 10 finishers.</p>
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
    </main>
  );
}
