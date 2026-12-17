import Link from "next/link";
import type { Messages } from "@/i18n/messages";
import type { OpeningSummary } from "@/lib/openings";

export function OpeningTable({ stats, words }: { stats: OpeningSummary; words: Messages["openings"] }) {
  return (
    <section>
      <h2>{words.title}</h2>
      <p className="muted small">{words.sample(stats.sample)}</p>
      <div className="table-scroll catalog-table">
        <table className="stats ratings">
          <thead>
            <tr>
              <th scope="col">{words.sequence}</th>
              <th scope="col">{words.count}</th>
            </tr>
          </thead>
          <tbody>
            {stats.rows.map((row) => {
              const label = row.buildings.map((key) => words.buildings[key]).join(" → ");
              return (
                <tr key={row.buildings.join(":")}>
                  <th scope="row"><Link href={row.path} prefetch={false} title={words.watch}>{label}</Link></th>
                  <td>{row.count}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
