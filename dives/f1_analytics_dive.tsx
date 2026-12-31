import { useSQLQuery } from "@motherduck/react-sql-query";

export default function F1AnalyticsDive() {
  const { data, isPending } = useSQLQuery(`
    SELECT 1 AS placeholder
  `);

  if (isPending) {
    return <main>Loading F1 analytics...</main>;
  }

  return (
    <main>
      <h1>F1 Analytics</h1>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </main>
  );
}
