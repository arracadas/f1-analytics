// F1 Analytics Dive — unofficial fan-made dashboard over f1_analytics.analytics.
// Not affiliated with, approved, or endorsed by Formula 1. Data: f1api.dev.
// Runtime contract per get_dive_guide: default export, useSQLQuery, static
// Tailwind classes + inline styles, imports only from the allowed libraries.
import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, Check, Download, Moon, Sun } from "lucide-react";

export const REQUIRED_DATABASES = [{ type: "database", path: "md:f1_analytics", alias: "f1_analytics" }];

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const THEMES = {
  light: {
    canvas: "#f4f5f7", text: "#101418", muted: "#5b6470", grid: "#dde1e6",
    accent: "#0e7490", skeleton: "#e6e9ec", control: "#ffffff", border: "#d5dae0",
    danger: "#b42318",
    lines: ["#0e7490", "#d97706", "#7c3aed", "#16a34a", "#db2777"],
  },
  dark: {
    canvas: "#0b0e11", text: "#eef2f5", muted: "#8b95a1", grid: "#232a31",
    accent: "#22d3ee", skeleton: "#1a2027", control: "#141a20", border: "#2b333c",
    danger: "#ff8a7a",
    lines: ["#22d3ee", "#fbbf24", "#a78bfa", "#4ade80", "#f472b6"],
  },
};
type Theme = typeof THEMES.light;

const N = (value: unknown): number => (value == null ? 0 : Number(value));
const rowsOf = (query: { data?: unknown }) => (Array.isArray(query.data) ? query.data : []);
const asText = (value: unknown): string => (value == null ? "" : String(value));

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

export default function F1AnalyticsDive() {
  const [dark, setDark] = useState<boolean>(prefersDark());
  const theme = dark ? THEMES.dark : THEMES.light;
  const [season, setSeason] = useDiveState<number>("season", 2026);
  // Interpolate only a guarded integer into SQL; data values are never raw user input.
  const seasonId = Number.isInteger(Number(season)) && Number(season) > 1900 && Number(season) < 2200 ? Number(season) : 2026;

  const seasons = useSQLQuery(`SELECT DISTINCT season FROM "f1_analytics"."analytics"."race_schedule" ORDER BY season DESC`);
  const freshness = useSQLQuery(`SELECT CAST(MAX(race_date) AS VARCHAR) AS as_of FROM "f1_analytics"."analytics"."race_schedule" WHERE completed_flag`);

  const kpis = useSQLQuery(`
    WITH s AS (SELECT position, driver_name, points FROM "f1_analytics"."analytics"."driver_standings" WHERE season = ${seasonId}),
         r AS (SELECT COUNT(*) FILTER (WHERE completed_flag) AS done, COUNT(*) AS total FROM "f1_analytics"."analytics"."race_schedule" WHERE season = ${seasonId})
    SELECT (SELECT driver_name FROM s ORDER BY position LIMIT 1) AS leader,
           (SELECT points FROM s ORDER BY position LIMIT 1) AS leader_points,
           COALESCE((SELECT points FROM s ORDER BY position LIMIT 1) - (SELECT points FROM s ORDER BY position LIMIT 1 OFFSET 1), 0) AS gap_to_p2,
           (SELECT done FROM r) AS races_done,
           (SELECT total FROM r) AS races_total
  `);

  const driverStandings = useSQLQuery(`
    SELECT s.position, s.driver_name, s.team_name, s.points,
           t.constructors_championships, t.drivers_championships
    FROM "f1_analytics"."analytics"."driver_standings" s
    JOIN "f1_analytics"."analytics"."team_stats" t ON t.season = s.season AND t.team_id = s.team_id
    WHERE s.season = ${seasonId}
    ORDER BY s.position
  `);

  const teamStandings = useSQLQuery(`
    SELECT position, team_name, points, wins
    FROM "f1_analytics"."analytics"."team_standings"
    WHERE season = ${seasonId}
    ORDER BY position
  `);

  const cumPoints = useSQLQuery(`
    WITH top5 AS (SELECT driver_id, driver_name FROM "f1_analytics"."analytics"."driver_standings" WHERE season = ${seasonId} ORDER BY position LIMIT 5)
    SELECT rr."round", rr.driver_id, d.driver_name,
           SUM(rr.points) OVER (PARTITION BY rr.driver_id ORDER BY rr."round") AS cum_points
    FROM "f1_analytics"."analytics"."race_results" rr
    JOIN top5 d ON d.driver_id = rr.driver_id
    WHERE rr.season = ${seasonId}
    ORDER BY rr."round", rr.driver_id
  `);

  const latestResults = useSQLQuery(`
    SELECT rr."round", rr.race_name, CAST(rr.race_date AS VARCHAR) AS race_date, rr.position,
           rr.grid_position, rr.finishing_time, rr.driver_name, rr.team_name, rr.points, rr.retired
    FROM "f1_analytics"."analytics"."race_results" rr
    WHERE rr.season = ${seasonId}
      AND rr."round" = (SELECT MAX("round") FROM "f1_analytics"."analytics"."race_schedule" WHERE season = ${seasonId} AND completed_flag)
    ORDER BY rr.position NULLS LAST, rr.driver_name
  `);

  const schedule = useSQLQuery(`
    SELECT "round", race_name, circuit, CAST(race_date AS VARCHAR) AS race_date, completed_flag
    FROM "f1_analytics"."analytics"."race_schedule"
    WHERE season = ${seasonId}
    ORDER BY "round"
  `);

  const anyFetching = [kpis, driverStandings, teamStandings, cumPoints, latestResults, schedule].some((q) => q.isFetching);

  const k = rowsOf(kpis)[0] ?? {};
  const kpiItems = [
    { label: `Championship leader · ${seasonId}`, value: asText(k.leader), sub: `${N(k.leader_points)} pts` },
    { label: "Gap to P2", value: `${N(k.gap_to_p2)}`, sub: "points" },
    { label: "Races completed", value: `${N(k.races_done)} / ${N(k.races_total)}`, sub: "this season" },
  ];

  const driverRows = rowsOf(driverStandings).map((r) => ({
    position: N(r.position), driver: asText(r.driver_name), team: asText(r.team_name),
    points: N(r.points), cc: N(r.constructors_championships), dc: N(r.drivers_championships),
  }));
  const teamRows = rowsOf(teamStandings).map((r) => ({
    position: N(r.position), team: asText(r.team_name), points: N(r.points), wins: N(r.wins),
  }));
  const resultRows = rowsOf(latestResults).map((r) => ({
    position: r.position == null ? null : N(r.position), grid: N(r.grid_position),
    time: asText(r.finishing_time) || "—", driver: asText(r.driver_name), team: asText(r.team_name),
    points: N(r.points), retired: !!r.retired,
  }));
  const latestMeta = rowsOf(latestResults)[0] ?? {};
  const scheduleRows = rowsOf(schedule).map((r) => ({
    round: N(r.round), race: asText(r.race_name), circuit: asText(r.circuit),
    date: asText(r.race_date), completed: !!r.completed_flag,
  }));
  const seasonOptions = rowsOf(seasons).map((r) => N(r.season));

  const chartData = useMemo(() => {
    const byRound = new Map<number, Record<string, number | string>>();
    const names = new Map<string, string>();
    for (const r of rowsOf(cumPoints)) {
      const round = N(r.round);
      const id = asText(r.driver_id);
      names.set(id, asText(r.driver_name));
      const row = byRound.get(round) ?? { round };
      row[id] = N(r.cum_points);
      byRound.set(round, row);
    }
    const rounds = [...byRound.keys()].sort((a, b) => a - b);
    return { data: rounds.map((rd) => byRound.get(rd) as Record<string, number | string>), names };
  }, [cumPoints.data]);
  const lineIds = [...chartData.names.keys()];

  const asOf = asText(rowsOf(freshness)[0]?.as_of);

  const [exportError, setExportError] = useState<string | null>(null);
  async function exportStandings() {
    try {
      setExportError(null);
      await driverStandings.exportAs({ format: "csv", title: `F1 driver standings ${seasonId}`, filename: `f1-driver-standings-${seasonId}` });
    } catch (e) {
      setExportError(String(e));
    }
  }

  const cell = { padding: "6px 8px" } as const;
  const headCell = { ...cell, color: theme.muted, fontWeight: 400, textAlign: "left" as const };

  return (
    <main className="min-h-screen p-4 md:p-6" style={{ background: theme.canvas, color: theme.text, fontFamily: FONT_SANS }}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold uppercase italic tracking-tight" style={{ borderBottom: `3px solid ${theme.accent}`, display: "inline-block" }}>
            F1 Analytics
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
            <Control key={s} theme={theme} aria-pressed={s === seasonId} onClick={() => setSeason(s)}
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

      <section aria-label="Key metrics" className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-3">
        {kpiItems.map((item) => (
          <div key={item.label} className="border-l-2 pl-3" style={{ borderColor: theme.accent }}>
            {kpis.isPending ? <Skeleton theme={theme} height={36} /> : (
              <>
                <p className="text-2xl font-bold tabular-nums md:text-3xl" style={{ fontFamily: FONT_MONO }}>
                  {kpis.isError ? "–" : item.value}
                </p>
                <p className="text-sm tabular-nums" style={{ color: theme.muted }}>{kpis.isError ? "" : item.sub}</p>
              </>
            )}
            <p className="mt-1 text-xs uppercase tracking-widest" style={{ color: theme.muted }}>{item.label}</p>
          </div>
        ))}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-label="Driver standings">
          <div className="mb-2 flex items-center justify-between gap-2">
            <SectionTitle theme={theme}>Driver standings · points ({seasonId})</SectionTitle>
            <Control theme={theme} onClick={exportStandings} disabled={driverStandings.isPending}>
              <Download size={16} /> CSV
            </Control>
          </div>
          {exportError && <p role="alert" className="mb-2 text-sm" style={{ color: theme.danger }}>{exportError}</p>}
          <SectionState query={driverStandings} theme={theme} height={280} empty={`No standings for ${seasonId}.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th style={headCell}>Pos</th><th style={headCell}>Driver</th><th style={headCell}>Team</th>
                    <th style={{ ...headCell, textAlign: "right" }}>Points</th>
                    <th style={{ ...headCell, textAlign: "right" }}>WCC titles</th><th style={{ ...headCell, textAlign: "right" }}>WDC titles</th>
                  </tr>
                </thead>
                <tbody>
                  {driverRows.map((r) => (
                    <tr key={r.position} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.position}</td>
                      <td style={cell}>{r.driver}</td>
                      <td style={{ ...cell, color: theme.muted }}>{r.team}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums font-semibold">{r.points}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.cc}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.dc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>

        <section aria-label="Constructors' standings">
          <SectionTitle theme={theme}>Constructors&apos; standings · points ({seasonId})</SectionTitle>
          <SectionState query={teamStandings} theme={theme} height={280} empty={`No team standings for ${seasonId}.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th style={headCell}>Pos</th><th style={headCell}>Team</th>
                    <th style={{ ...headCell, textAlign: "right" }}>Points</th><th style={{ ...headCell, textAlign: "right" }}>Wins</th>
                  </tr>
                </thead>
                <tbody>
                  {teamRows.map((r) => (
                    <tr key={r.position} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.position}</td>
                      <td style={cell}>{r.team}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums font-semibold">{r.points}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.wins}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>
      </div>

      <section aria-label="Cumulative points by round" className="mt-8">
        <SectionTitle theme={theme}>Cumulative points by round · top 5 drivers ({seasonId})</SectionTitle>
        <SectionState query={cumPoints} theme={theme} height={260} empty={`No race results for ${seasonId}.`}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData.data} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
              <XAxis dataKey="round" fontSize={11} stroke={theme.muted} tickLine={false} />
              <YAxis fontSize={11} stroke={theme.muted} tickLine={false} width={44} tickFormatter={(v) => String(Math.round(N(v)))} />
              <Tooltip
                formatter={(v, name) => [String(v), chartData.names.get(String(name)) ?? String(name)]}
                contentStyle={{ background: theme.control, borderColor: theme.border, color: theme.text, borderRadius: 2 }}
              />
              {lineIds.map((id, i) => (
                <Line key={id} type="monotone" dataKey={id} name={chartData.names.get(id) ?? id}
                  stroke={theme.lines[i % theme.lines.length]} strokeWidth={2} dot={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </SectionState>
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-label="Latest race results">
          <SectionTitle theme={theme}>
            Latest race results · round {N(latestMeta.round) || "—"} {asText(latestMeta.race_name)} {asText(latestMeta.race_date)}
          </SectionTitle>
          <SectionState query={latestResults} theme={theme} height={280} empty="No completed race yet this season.">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th style={headCell}>Pos</th><th style={headCell}>Driver</th><th style={headCell}>Team</th>
                    <th style={{ ...headCell, textAlign: "right" }}>Grid</th><th style={headCell}>Time</th>
                    <th style={{ ...headCell, textAlign: "right" }}>Points</th><th style={headCell}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {resultRows.map((r, i) => (
                    <tr key={`${r.driver}-${i}`} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.position ?? "DNF"}</td>
                      <td style={cell}>{r.driver}</td>
                      <td style={{ ...cell, color: theme.muted }}>{r.team}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.grid}</td>
                      <td style={{ ...cell }} className="tabular-nums">{r.time}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.points}</td>
                      <td style={cell}>{r.retired ? <span style={{ color: theme.danger }}>Retired</span> : <span style={{ color: theme.muted }}>Finished</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>

        <section aria-label="Race schedule">
          <SectionTitle theme={theme}>Race schedule · {seasonId}</SectionTitle>
          <SectionState query={schedule} theme={theme} height={280} empty={`No schedule for ${seasonId}.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th style={headCell}>Rd</th><th style={headCell}>Race</th><th style={headCell}>Circuit</th>
                    <th style={headCell}>Date</th><th style={headCell}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {scheduleRows.map((r) => (
                    <tr key={r.round} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.round}</td>
                      <td style={cell}>{r.race}</td>
                      <td style={{ ...cell, color: theme.muted }}>{r.circuit}</td>
                      <td style={{ ...cell }} className="tabular-nums">{r.date}</td>
                      <td style={cell}>
                        {r.completed
                          ? <span className="inline-flex items-center gap-1" style={{ color: theme.muted }}><Check size={14} /> Completed</span>
                          : <span className="inline-flex items-center gap-1" style={{ color: theme.accent }}><CalendarClock size={14} /> Upcoming</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>
      </div>
    </main>
  );
}
