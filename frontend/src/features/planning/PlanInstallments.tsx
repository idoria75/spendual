import type { InstallmentPlanSummary, PlanInstallment } from "@spendual/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { messageKeyFor } from "../../auth/error-messages";
import { Button } from "../../components/ui/button";
import { DateField } from "../../components/ui/date-input";
import { useToast } from "../../components/ui/toast";
import { cn } from "../../lib/cn";
import { formatMoney, fromCents, toCents } from "../../lib/currency";
import { formatDate, today } from "../../lib/date";
import { advanceInstallments, fetchPlanInstallments } from "./api";
import { MoneyOrUnknown } from "./display";
import { useLoad } from "./use-load";

type Mode = "view" | "pick" | "date";

function Status({ item }: { item: PlanInstallment }) {
  const { t } = useTranslation();
  if (item.status === "confirmed") {
    const early = item.paidDate !== null && item.paidDate < item.dueDate;
    return (
      <span className="block text-[12px] font-semibold text-pos">
        {item.paidDate
          ? t("bills.installments.paidOn", { date: formatDate(item.paidDate) })
          : t("bills.status.confirmed")}
        {early ? ` · ${t("bills.installments.early")}` : ""}
      </span>
    );
  }
  if (item.status === "cancelled") {
    return (
      <span className="block text-[12px] font-semibold text-err">
        {t("bills.installments.cancelled")}
      </span>
    );
  }
  return <span className="block text-[12px] text-muted">{t("bills.installments.planned")}</span>;
}

/**
 * Every installment of a plan, paid or not. "Adiantar" pays chosen planned installments ahead
 * of time: pick them, then give the day they were paid.
 */
export function PlanInstallments({
  plan,
  onChanged,
}: {
  plan: InstallmentPlanSummary;
  /** Called after installments were paid, so the screen behind can reload. */
  onChanged: () => void;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [version, setVersion] = useState(0);
  const list = useLoad(() => fetchPlanInstallments(plan.id), [plan.id, version]);
  const [mode, setMode] = useState<Mode>("view");
  const [picked, setPicked] = useState<number[]>([]);
  const [date, setDate] = useState(today());
  const [dateError, setDateError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = list.data?.items ?? [];
  const planned = items.filter((i) => i.status === "planned");
  const chosen = items.filter((i) => picked.includes(i.id));
  const chosenTotal = fromCents(
    chosen.reduce((sum, i) => sum + (i.expectedAmount ? toCents(i.expectedAmount) : 0n), 0n),
  );

  const stop = () => {
    setMode("view");
    setPicked([]);
    setError(null);
    setDateError(false);
  };
  const toggle = (id: number, on: boolean) =>
    setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  const save = async () => {
    if (busy) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setDateError(true);
      return;
    }
    setDateError(false);
    setBusy(true);
    setError(null);
    try {
      await advanceInstallments(plan.id, { ids: picked, transactionDate: date });
      showToast(t("bills.advance.done", { count: picked.length }));
      stop();
      setVersion((v) => v + 1);
      onChanged();
    } catch (e) {
      setError(t(messageKeyFor(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t("bills.installments.title")} className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.07em] text-muted">
        {t("bills.installments.title")}
      </h3>
      {list.failed ? (
        <p role="alert" className="text-[0.85rem] text-err">
          {t("bills.installments.failed")}
        </p>
      ) : list.data === null ? (
        <p role="status" className="text-[0.85rem] text-muted">
          {t("bills.installments.loading")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((item) => {
            const seq = item.sequenceNumber ?? 0;
            const count = item.installmentCount ?? plan.installmentCount;
            const canPick = mode === "pick" && item.status === "planned";
            const row = (
              <>
                {canPick ? (
                  <input
                    type="checkbox"
                    checked={picked.includes(item.id)}
                    onChange={(e) => toggle(item.id, e.target.checked)}
                    aria-label={t("bills.installments.checkbox", { seq, count })}
                    className="h-5 w-5"
                  />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.88rem] font-semibold tabular-nums">
                    {t("bills.installments.number", { seq, count })}
                    <span className="ml-1 font-normal text-muted">
                      {t("bills.installments.due", { date: formatDate(item.dueDate) })}
                    </span>
                  </span>
                  <Status item={item} />
                </span>
                <span
                  className={cn(
                    "whitespace-nowrap text-[0.88rem] tabular-nums",
                    item.status !== "planned" && "text-muted",
                    item.status === "cancelled" && "line-through",
                  )}
                >
                  <MoneyOrUnknown value={item.expectedAmount} />
                </span>
              </>
            );
            const box = cn(
              "flex min-h-[48px] items-center gap-3 rounded-input px-3 py-1",
              item.status === "planned" ? "bg-surface" : "bg-bg",
            );
            return (
              <li key={item.id}>
                {canPick ? (
                  <label className={cn(box, "cursor-pointer")}>{row}</label>
                ) : (
                  <div className={box}>{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {mode === "view" && planned.length > 0 ? (
        <Button variant="ghost" onClick={() => setMode("pick")}>
          {t("bills.advance.button")}
        </Button>
      ) : null}

      {mode === "pick" ? (
        <div className="flex flex-col gap-2">
          <p className="text-[0.85rem] text-muted">{t("bills.advance.pick")}</p>
          {picked.length > 0 ? (
            <p className="text-[0.88rem] font-semibold tabular-nums">
              {t("bills.advance.selected", {
                count: picked.length,
                amount: formatMoney(chosenTotal),
              })}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <Button variant="ghost" onClick={stop}>
              {t("bills.advance.cancel")}
            </Button>
            <Button disabled={picked.length === 0} onClick={() => setMode("date")}>
              {t("bills.advance.confirm")}
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "date" ? (
        <div className="flex flex-col gap-2 rounded-input bg-surface p-3">
          <p className="text-[0.88rem] font-semibold tabular-nums">
            {t("bills.advance.selected", {
              count: picked.length,
              amount: formatMoney(chosenTotal),
            })}
          </p>
          <DateField
            label={t("bills.advance.dateLabel")}
            value={date}
            onValueChange={setDate}
            error={dateError ? t("form.errors.date") : undefined}
          />
          <p className="text-[0.78rem] text-muted">{t("bills.advance.dateHint")}</p>
          {error ? (
            <p role="alert" className="text-[0.85rem] text-err">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-[1fr_1.7fr] gap-3">
            <Button variant="ghost" disabled={busy} onClick={() => setMode("pick")}>
              {t("bills.advance.back")}
            </Button>
            <Button disabled={busy} onClick={() => void save()}>
              {busy ? t("bills.advance.saving") : t("bills.advance.save")}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
