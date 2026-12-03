import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/button";
import { DateField, isDateValue } from "../../components/ui/date-input";

/** Builds the download address. Empty dates are left out; both empty = everything. */
export function exportHref(from: string, to: string): string {
  const q = new URLSearchParams();
  if (from) q.set("from", from);
  if (to) q.set("to", to);
  const query = q.toString();
  return `/api/export/transactions.csv${query ? `?${query}` : ""}`;
}

/** Download of all transactions as CSV, optionally between two dates. */
export function ExportRow() {
  const { t } = useTranslation();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const badFrom = !isDateValue(from);
  const badTo = !isDateValue(to);
  const badRange = !badFrom && !badTo && from !== "" && to !== "" && from > to;
  const invalid = badFrom || badTo || badRange;
  return (
    <div className="flex flex-col gap-3 rounded-card bg-surface p-4">
      <p className="text-[0.72rem] font-semibold text-muted">{t("settings.export.title")}</p>
      <p className="text-[0.88rem]">{t("settings.export.hint")}</p>
      <div className="grid grid-cols-2 gap-3">
        <DateField
          label={t("settings.export.from")}
          value={from}
          onValueChange={setFrom}
          error={badFrom ? t("form.errors.date") : undefined}
        />
        <DateField
          label={t("settings.export.to")}
          value={to}
          onValueChange={setTo}
          error={badTo ? t("form.errors.date") : badRange ? t("settings.export.range") : undefined}
        />
      </div>
      {invalid ? (
        <Button disabled className="self-start">
          {t("settings.export.button")}
        </Button>
      ) : (
        <Button asChild className="self-start">
          <a href={exportHref(from, to)} download>
            {t("settings.export.button")}
          </a>
        </Button>
      )}
    </div>
  );
}
