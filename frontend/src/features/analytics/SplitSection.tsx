import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import { Segmented } from "../../components/ui/segmented";
import { formatMoney, fromCents } from "../../lib/currency";
import { fetchSpendingSplit } from "../planning/api";
import { useLoad } from "../planning/use-load";
import { toneColor } from "../transactions/display";
import { useLookups } from "../transactions/lookups";
import { StackedChart, type StackColumn } from "./StackedChart";
import { columnsByPerson, columnsByScope, periodTotals, type SplitPerson } from "./split";
import { formatRange } from "./trend";

/** Used when a person has no tone yet, in user id order. */
const FALLBACK_TONES = ["blue", "rose", "sage", "sand"];

type Personal = "with" | "without";

/** Análises: how spending was split per month, by person and by household vs personal. */
export function SplitSection({ from, to }: { from: string; to: string }) {
  const { t } = useTranslation();
  const { data: lookups } = useLookups();
  const [personal, setPersonal] = useState<Personal>("with");
  const { data, failed, reload } = useLoad(() => fetchSpendingSplit(from, to), [from, to]);
  const includePersonal = personal === "with";

  const users = [...(lookups?.users ?? [])].sort((a, b) => a.id - b.id);
  const people: SplitPerson[] = users.map((u, i) => ({
    id: u.id,
    name: u.displayName,
    color: toneColor(u.tonePalette ?? FALLBACK_TONES[i % FALLBACK_TONES.length]),
  }));
  // Ids in the data that lookups does not know, and household rows with no payer.
  const known = new Set(people.map((p) => p.id));
  for (const m of data?.months ?? []) {
    for (const s of [...m.household, ...m.personal]) {
      if (!known.has(s.userId)) {
        known.add(s.userId);
        people.push({
          id: s.userId,
          name: s.userId === null ? t("analytics.split.noPayer") : `#${s.userId}`,
          color: "var(--muted)",
        });
      }
    }
  }

  const range = formatRange(from, to);
  const byPerson = data ? columnsByPerson(data.months, people, includePersonal) : [];
  const byScope = data
    ? columnsByScope(
        data.months,
        people,
        includePersonal,
        { label: t("analytics.split.household"), color: "var(--accent)" },
        (name) => t("analytics.split.personalOf", { name }),
      )
    : [];
  const hasData = periodTotals(byScope).some((x) => x.segment.cents > 0n);

  return (
    <section aria-labelledby="split-title" className="flex flex-col gap-3">
      <h2 id="split-title" className="pt-2 text-[17px] font-bold">
        {t("analytics.split.title")}
      </h2>
      <Segmented
        label={t("analytics.split.filter")}
        value={personal}
        options={[
          { value: "with", label: t("analytics.split.withPersonal") },
          { value: "without", label: t("analytics.split.householdOnly") },
        ]}
        onChange={setPersonal}
      />
      {failed ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-err">
          <p>{t("analytics.split.failed")}</p>
          <Button variant="ghost" onClick={reload}>
            {t("common.retry")}
          </Button>
        </div>
      ) : data === null ? (
        <p role="status" className="py-6 text-muted">
          {t("common.loading")}
        </p>
      ) : !hasData ? (
        <p className="rounded-card bg-surface p-4 text-[0.85rem] text-muted">
          {t("analytics.split.empty")}
        </p>
      ) : (
        <>
          <SplitCard
            title={t("analytics.split.byPerson")}
            hint={t(
              includePersonal
                ? "analytics.split.byPersonHint"
                : "analytics.split.byPersonHintHousehold",
            )}
            range={range}
            columns={byPerson}
            testId="split-person"
          />
          <SplitCard
            title={t("analytics.split.byScope")}
            hint={includePersonal ? null : t("analytics.split.byScopeHintHousehold")}
            range={range}
            columns={byScope}
            testId="split-scope"
          />
        </>
      )}
    </section>
  );
}

function SplitCard({
  title,
  hint,
  range,
  columns,
  testId,
}: {
  title: string;
  hint: string | null;
  range: string;
  columns: StackColumn[];
  testId: string;
}) {
  const { t } = useTranslation();
  const totals = periodTotals(columns).filter((x) => x.segment.cents !== 0n);
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-card bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-bold">{title}</h3>
        <span className="whitespace-nowrap text-[0.78rem] text-muted">{range}</span>
      </div>
      {hint ? <p className="text-[0.78rem] text-muted">{hint}</p> : null}
      <StackedChart
        columns={columns}
        label={t("analytics.split.chartLabel", { name: title, range })}
        testId={testId}
      />
      <ul aria-label={t("analytics.split.totals")} className="flex flex-col text-[0.85rem]">
        {totals.map(({ segment, percent }) => (
          <li
            key={segment.key}
            className="grid grid-cols-[auto_1fr_auto_3rem] items-center gap-2 border-t border-line py-1.5 first:border-t-0"
          >
            <svg aria-hidden viewBox="0 0 12 12" className="h-3 w-3">
              <rect width="12" height="12" rx="2" style={{ fill: segment.color }} />
            </svg>
            <span>{segment.label}</span>
            <span className="font-semibold tabular-nums">
              {formatMoney(fromCents(segment.cents))}
            </span>
            <span className="text-right tabular-nums text-muted">
              {percent === null ? "–" : `${percent}%`}
            </span>
          </li>
        ))}
      </ul>
      {columns.some((c) => c.partial) ? (
        <p className="text-[0.78rem] text-muted">{t("analytics.split.partialNote")}</p>
      ) : null}
    </section>
  );
}
