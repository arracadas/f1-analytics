// F1 Analytics Dive — unofficial fan-made dashboard over f1_analytics.analytics.
// Not affiliated with, approved, or endorsed by Formula 1. Data: f1api.dev.
// Runtime contract per get_dive_guide: default export, useSQLQuery, static
// Tailwind classes + inline styles, imports only from the allowed libraries.
import { useMemo, useState } from "react";
import { useDiveState, useSQLQuery } from "@motherduck/react-sql-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDown, ArrowUp, CalendarClock, Check, Download, Info, Minus, Moon, Sun } from "lucide-react";

export const REQUIRED_DATABASES = [{ type: "database", path: "md:f1_analytics", alias: "f1_analytics" }];

const FONT_SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const THEMES = {
  light: {
    canvas: "#f4f5f7", text: "#101418", muted: "#5b6470", grid: "#dde1e6",
    accent: "#0e7490", skeleton: "#e6e9ec", control: "#ffffff", border: "#d5dae0",
    danger: "#b42318", good: "#15803d",
    lines: ["#0e7490", "#d97706", "#7c3aed", "#16a34a", "#db2777"],
  },
  dark: {
    canvas: "#0b0e11", text: "#eef2f5", muted: "#8b95a1", grid: "#232a31",
    accent: "#22d3ee", skeleton: "#1a2027", control: "#141a20", border: "#2b333c",
    danger: "#ff8a7a", good: "#4ade80",
    lines: ["#22d3ee", "#fbbf24", "#a78bfa", "#4ade80", "#f472b6"],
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

// Deterministic fallback if the AI query is capped/disabled (prompt() returns NULL).
function fallbackCommentary(rows: Record<string, unknown>[], seasonId: number): string {
  if (!rows.length) return "";
  const byDriver = new Map<string, { name: string; byRound: Map<number, number> }>();
  for (const r of rows) {
    const id = asText(r.driver_id);
    const d = byDriver.get(id) ?? { name: asText(r.driver_name), byRound: new Map() };
    d.byRound.set(N(r.round), N(r.cum_points));
    byDriver.set(id, d);
  }
  const rounds = [...new Set(rows.map((r) => N(r.round)))].sort((a, b) => a - b);
  const mid = rounds[Math.floor(rounds.length / 2)];
  let leader = "", bestMover = "", bestDelta = -Infinity, leaderPts = -1;
  for (const d of byDriver.values()) {
    const last = d.byRound.get(rounds[rounds.length - 1]) ?? 0;
    if (last > leaderPts) { leaderPts = last; leader = d.name; }
    const delta = last - (d.byRound.get(mid) ?? 0);
    if (delta > bestDelta) { bestDelta = delta; bestMover = d.name; }
  }
  return `${leader} leads the ${seasonId} championship with ${leaderPts} race points` +
    (bestMover ? `; ${bestMover} made the biggest move since round ${mid} (+${bestDelta} pts).` : ".");
}

export default function F1AnalyticsDive() {
  const [dark, setDark] = useState<boolean>(prefersDark());
  const theme = dark ? THEMES.dark : THEMES.light;
  const [season, setSeason] = useDiveState<number>("season", 2026);
  // Interpolate only a guarded integer into SQL; data values are never raw user input.
  const seasonId = Number.isInteger(Number(season)) && Number(season) > 1900 && Number(season) < 2200 ? Number(season) : 2026;
  const [showTitles, setShowTitles] = useState(false);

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
           COALESCE(r.wins, 0) AS wins, COALESCE(r.podiums, 0) AS podiums
    FROM "f1_analytics"."analytics"."driver_standings" s
    LEFT JOIN (
      SELECT season, driver_id,
             COUNT(*) FILTER (WHERE position = 1) AS wins,
             COUNT(*) FILTER (WHERE position <= 3) AS podiums
      FROM "f1_analytics"."analytics"."race_results"
      WHERE season = ${seasonId}
      GROUP BY season, driver_id
    ) r ON r.season = s.season AND r.driver_id = s.driver_id
    WHERE s.season = ${seasonId}
    ORDER BY s.position
  `);

  const teamStandings = useSQLQuery(`
    SELECT ts.position, ts.team_id, ts.team_name, ts.points, ts.wins,
           t.constructors_championships, t.drivers_championships
    FROM "f1_analytics"."analytics"."team_standings" ts
    JOIN "f1_analytics"."analytics"."team_stats" t ON t.season = ts.season AND t.team_id = ts.team_id
    WHERE ts.season = ${seasonId}
    ORDER BY ts.position
  `);

  const cumPoints = useSQLQuery(`
    WITH top5 AS (SELECT driver_id, driver_name FROM "f1_analytics"."analytics"."driver_standings" WHERE season = ${seasonId} ORDER BY position LIMIT 5)
    SELECT rr."round", strftime(s.race_date, '%d %b') AS race_label, rr.driver_id, d.driver_name,
           SUM(rr.points) OVER (PARTITION BY rr.driver_id ORDER BY rr."round") AS cum_points
    FROM "f1_analytics"."analytics"."race_results" rr
    JOIN top5 d ON d.driver_id = rr.driver_id
    JOIN "f1_analytics"."analytics"."race_schedule" s ON s.season = rr.season AND s."round" = rr."round"
    WHERE rr.season = ${seasonId}
    ORDER BY rr."round", rr.driver_id
  `);

  // AI commentary (server-side prompt(); NULL when capped/disabled -> JS fallback).
  const seasonHighlights = useSQLQuery(`
    WITH top5 AS MATERIALIZED (SELECT position, driver_id, driver_name, points AS final_points FROM "f1_analytics"."analytics"."driver_standings" WHERE season = ${seasonId} ORDER BY position LIMIT 5),
    series AS MATERIALIZED (
      SELECT rr."round", CAST(s.race_date AS VARCHAR) AS race_date, d.driver_name,
             SUM(rr.points) OVER (PARTITION BY rr.driver_id ORDER BY rr."round") AS cum_points
      FROM "f1_analytics"."analytics"."race_results" rr
      JOIN top5 d ON d.driver_id = rr.driver_id
      JOIN "f1_analytics"."analytics"."race_schedule" s ON s.season = rr.season AND s."round" = rr."round"
      WHERE rr.season = ${seasonId}
    )
    SELECT COALESCE(prompt(
      'You are a Formula 1 commentator. Input JSON has "standings" (official final championship table: position, driver_name, final_points) and "series" (rows {round, race_date, driver_name, cum_points} with cumulative RACE points by round; sprint points are not in race results, so cum_points ordering can differ from the official standings). Write a 2 to 3 sentence highlight reel of the ${seasonId} season. Rules: use "position" verbatim when naming P1, P2, P3 and never infer standings from points; use final_points for season totals. Plain text only, no markdown, no bullet points. JSON: '
      || (SELECT to_json({
           "standings": (SELECT LIST({"position": position, "driver_name": driver_name, "final_points": final_points} ORDER BY position) FROM top5),
           "series": (SELECT LIST({"round": "round", "race_date": race_date, "driver_name": driver_name, "cum_points": cum_points} ORDER BY "round", driver_name) FROM series)
         }))
    ), '') AS text
  `);

  const chartComment = useSQLQuery(`
    WITH top5 AS MATERIALIZED (SELECT position, driver_id, driver_name, points AS final_points FROM "f1_analytics"."analytics"."driver_standings" WHERE season = ${seasonId} ORDER BY position LIMIT 5),
    series AS MATERIALIZED (
      SELECT rr."round", d.driver_name,
             SUM(rr.points) OVER (PARTITION BY rr.driver_id ORDER BY rr."round") AS cum_points
      FROM "f1_analytics"."analytics"."race_results" rr
      JOIN top5 d ON d.driver_id = rr.driver_id
      WHERE rr.season = ${seasonId}
    )
    SELECT COALESCE(prompt(
      'You are a Formula 1 commentator. Input JSON has "standings" (official final championship table: position, driver_name, final_points) and "series" (rows {round, driver_name, cum_points} with cumulative RACE points by round for the top 5 drivers of the ${seasonId} season; cum_points ordering can differ from official standings because sprint points are not in race results). Write one or two sentences about the shape of the title fight: who controlled the early rounds, who closed the gap late, and where the decisive swings happened. Never infer standings from points; use "position" verbatim if you name P1, P2, P3. Plain text only, no markdown. JSON: '
      || (SELECT to_json({
           "standings": (SELECT LIST({"position": position, "driver_name": driver_name, "final_points": final_points} ORDER BY position) FROM top5),
           "series": (SELECT LIST({"round": "round", "driver_name": driver_name, "cum_points": cum_points} ORDER BY "round", driver_name) FROM series)
         }))
    ), '') AS text
  `);

  const latestResults = useSQLQuery(`
    SELECT rr."round", rr.race_name, CAST(rr.race_date AS VARCHAR) AS race_date, rr.position,
           rr.grid_position, rr.finishing_time, rr.driver_name, rr.team_name, rr.points, s.circuit
    FROM "f1_analytics"."analytics"."race_results" rr
    JOIN "f1_analytics"."analytics"."race_schedule" s ON s.season = rr.season AND s."round" = rr."round"
    WHERE rr.season = ${seasonId}
      AND rr."round" = (SELECT MAX("round") FROM "f1_analytics"."analytics"."race_schedule" WHERE season = ${seasonId} AND completed_flag)
      AND rr.position IS NOT NULL
    ORDER BY rr.position
    LIMIT 10
  `);

  const schedule = useSQLQuery(`
    SELECT "round", race_name, circuit, CAST(race_date AS VARCHAR) AS race_date, completed_flag
    FROM "f1_analytics"."analytics"."race_schedule"
    WHERE season = ${seasonId}
    ORDER BY "round"
  `);

  const anyFetching = [kpis, driverStandings, teamStandings, cumPoints, seasonHighlights, chartComment, latestResults, schedule].some((q) => q.isFetching);

  const k = rowsOf(kpis)[0] ?? {};
  const kpiItems = [
    { label: `Championship leader · ${seasonId}`, value: asText(k.leader), sub: `${N(k.leader_points)} pts` },
    { label: "Gap to P2", value: `${N(k.gap_to_p2)}`, sub: "points" },
    { label: "Races completed", value: `${N(k.races_done)} / ${N(k.races_total)}`, sub: "this season" },
  ];

  const driverRows = rowsOf(driverStandings).map((r) => ({
    position: N(r.position), driver: asText(r.driver_name), team: asText(r.team_name),
    points: N(r.points), wins: N(r.wins), podiums: N(r.podiums),
  }));
  const teamRows = rowsOf(teamStandings).map((r) => ({
    position: N(r.position), teamId: asText(r.team_id), team: asText(r.team_name), points: N(r.points), wins: N(r.wins),
    cc: N(r.constructors_championships), dc: N(r.drivers_championships),
  }));
  const resultRows = rowsOf(latestResults).map((r) => ({
    position: N(r.position), grid: N(r.grid_position),
    time: asText(r.finishing_time) || "—", driver: asText(r.driver_name), team: asText(r.team_name),
    points: N(r.points),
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
      const row = byRound.get(round) ?? { round, label: asText(r.race_label) };
      row[id] = N(r.cum_points);
      byRound.set(round, row);
    }
    const rounds = [...byRound.keys()].sort((a, b) => a - b);
    return { data: rounds.map((rd) => byRound.get(rd) as Record<string, number | string>), names };
  }, [cumPoints.data]);
  const lineIds = [...chartData.names.keys()];

  const asOf = asText(rowsOf(freshness)[0]?.as_of);
  const aiHighlights = asText(rowsOf(seasonHighlights)[0]?.text);
  const highlights = aiHighlights || fallbackCommentary(rowsOf(cumPoints) as Record<string, unknown>[], seasonId);
  const aiChart = asText(rowsOf(chartComment)[0]?.text);
  const chartNote = aiChart || fallbackCommentary(rowsOf(cumPoints) as Record<string, unknown>[], seasonId);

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
    <main className="min-h-screen" style={{ background: theme.canvas, color: theme.text, fontFamily: FONT_SANS, padding: "2cm" }}>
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

      <section aria-label="Season highlights" className="mt-4 border-l-2 pl-3" style={{ borderColor: theme.accent }}>
        <p className="text-xs uppercase tracking-widest" style={{ color: theme.muted }}>
          Season highlights · {aiHighlights ? "AI-generated" : "auto-summary"}
        </p>
        {seasonHighlights.isPending ? <Skeleton theme={theme} height={20} /> : (
          <p className="mt-1 text-sm" style={{ color: theme.text }}>{highlights}</p>
        )}
      </section>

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
            <SectionTitle theme={theme}>Driver standings · points, wins, podiums ({seasonId})</SectionTitle>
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
                    <th style={{ ...headCell, textAlign: "right" }}>Wins</th><th style={{ ...headCell, textAlign: "right" }}>Podiums</th>
                  </tr>
                </thead>
                <tbody>
                  {driverRows.map((r) => (
                    <tr key={r.position} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.position}</td>
                      <td style={cell}>{r.driver}</td>
                      <td style={{ ...cell, color: theme.muted }}>{r.team}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums font-semibold">{r.points}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.wins}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.podiums}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>

        <section aria-label="Constructors' standings">
          <div className="mb-2 flex items-center gap-2">
            <div className="relative flex items-center gap-2">
              <SectionTitle theme={theme}>Constructors&apos; standings · points ({seasonId})</SectionTitle>
              <button
                aria-label="What are WCC and WDC titles?" aria-expanded={showTitles}
                onClick={() => setShowTitles((v) => !v)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-full border focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                style={{ background: theme.control, color: theme.muted, borderColor: theme.border }}
              >
                <Info size={13} />
              </button>
              {showTitles && (
                <div role="dialog" aria-label="Championship titles definitions"
                  className="p-3 text-xs shadow-lg"
                  style={{ position: "absolute", top: "100%", left: 0, zIndex: 20, width: 260, background: theme.control, color: theme.text, border: `1px solid ${theme.border}`, borderRadius: 4 }}>
                  <p><strong>WCC titles</strong> — World Constructors&apos; Championships won by this team, all-time.</p>
                  <p className="mt-1"><strong>WDC titles</strong> — World Drivers&apos; Championships won by the drivers of this team, all-time.</p>
                  <p className="mt-2" style={{ color: theme.muted }}>All-time counts as of {seasonId}, from the teams endpoint.</p>
                </div>
              )}
            </div>
          </div>
          <SectionState query={teamStandings} theme={theme} height={280} empty={`No team standings for ${seasonId}.`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${theme.border}` }}>
                    <th style={headCell}>Pos</th><th style={headCell}>Team</th>
                    <th style={{ ...headCell, textAlign: "right" }}>Points</th><th style={{ ...headCell, textAlign: "right" }}>Wins</th>
                    <th style={{ ...headCell, textAlign: "right" }}>WCC titles</th><th style={{ ...headCell, textAlign: "right" }}>WDC titles</th>
                  </tr>
                </thead>
                <tbody>
                  {teamRows.map((r) => (
                    <tr key={r.position} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                      <td style={{ ...cell }} className="tabular-nums">{r.position}</td>
                      <td style={cell}>
                        <span aria-hidden style={{ display: "inline-block", width: 10, height: 10, borderRadius: 2, background: TEAM_COLORS[r.teamId] ?? theme.accent, marginRight: 8 }} />
                        {r.team}
                      </td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums font-semibold">{r.points}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.wins}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.cc}</td>
                      <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.dc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionState>
        </section>
      </div>

      <section aria-label="Cumulative points by round" className="mt-8">
        <SectionTitle theme={theme}>Cumulative points by race date · top 5 drivers ({seasonId})</SectionTitle>
        <SectionState query={cumPoints} theme={theme} height={260} empty={`No race results for ${seasonId}.`}>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={chartData.data} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={theme.grid} />
              <XAxis dataKey="label" fontSize={11} stroke={theme.muted} tickLine={false} minTickGap={24} />
              <YAxis fontSize={11} stroke={theme.muted} tickLine={false} width={44} tickFormatter={(v) => String(Math.round(N(v)))} />
              <Tooltip
                labelFormatter={(label, payload) => {
                  const p = payload?.[0]?.payload as Record<string, unknown> | undefined;
                  return p ? `Round ${String(p.round)} · ${String(label)}` : String(label);
                }}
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
        {chartComment.isPending ? <Skeleton theme={theme} height={18} /> : (
          <p className="mt-2 text-xs" style={{ color: theme.muted }}>
            {aiChart ? "AI comment · " : "Auto comment · "}{chartNote}
          </p>
        )}
      </section>

      <div className="mt-8 grid gap-8 lg:grid-cols-2">
        <section aria-label="Latest race results">
          <SectionTitle theme={theme}>
            Latest race results · round {N(latestMeta.round) || "—"} {asText(latestMeta.race_name)} · top 10 finishers
          </SectionTitle>
          <p className="mb-2 text-xs" style={{ color: theme.muted }}>
            {asText(latestMeta.circuit)}{asText(latestMeta.race_date) ? ` · ${asText(latestMeta.race_date)}` : ""}
          </p>
          <SectionState query={latestResults} theme={theme} height={280} empty="No completed race yet this season.">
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
                  {resultRows.map((r, i) => {
                    const change = r.grid === 0 ? null : r.grid - r.position;
                    return (
                      <tr key={`${r.driver}-${i}`} style={{ borderBottom: `1px solid ${theme.grid}` }}>
                        <td style={{ ...cell }} className="tabular-nums">{r.position}</td>
                        <td style={cell}>{r.driver}</td>
                        <td style={{ ...cell, color: theme.muted }}>{r.team}</td>
                        <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.grid === 0 ? "PL" : r.grid}</td>
                        <td style={{ ...cell }} className="tabular-nums">{r.time}</td>
                        <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">{r.points}</td>
                        <td style={{ ...cell, textAlign: "right" }} className="tabular-nums">
                          {change === null ? "—" : change === 0 ? (
                            <span className="inline-flex items-center gap-1" style={{ color: theme.muted }}><Minus size={14} />0</span>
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
