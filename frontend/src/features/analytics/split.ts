import type { SplitMonth, SplitShare } from "@spendual/shared";
import { toCents } from "../../lib/currency";
import type { StackColumn, StackSegment } from "./StackedChart";

/** A person in the split charts. `id` null = household spending with no payer recorded. */
export interface SplitPerson {
  id: number | null;
  name: string;
  color: string;
}

const amountOf = (shares: SplitShare[], id: number | null): bigint =>
  shares.reduce((sum, s) => (s.userId === id ? sum + toCents(s.amount) : sum), 0n);

/**
 * "Quem pagou": one part per person. Household spending counts for its payer; with
 * `includePersonal`, personal spending counts for its owner.
 */
export function columnsByPerson(
  months: SplitMonth[],
  people: SplitPerson[],
  includePersonal: boolean,
): StackColumn[] {
  return months.map((m) => ({
    month: m.month,
    partial: m.partial,
    segments: people.map((p) => ({
      key: `person:${p.id ?? "none"}`,
      label: p.name,
      color: p.color,
      cents:
        amountOf(m.household, p.id) +
        (includePersonal && p.id !== null ? amountOf(m.personal, p.id) : 0n),
    })),
  }));
}

/**
 * "Casa e pessoais": household spending as one part at the bottom, then, with
 * `includePersonal`, one part per person for their personal spending.
 */
export function columnsByScope(
  months: SplitMonth[],
  people: SplitPerson[],
  includePersonal: boolean,
  household: { label: string; color: string },
  personalLabel: (name: string) => string,
): StackColumn[] {
  return months.map((m) => ({
    month: m.month,
    partial: m.partial,
    segments: [
      {
        key: "household",
        label: household.label,
        color: household.color,
        cents: m.household.reduce((sum, s) => sum + toCents(s.amount), 0n),
      },
      ...(includePersonal
        ? people
            .filter((p) => p.id !== null)
            .map((p) => ({
              key: `personal:${p.id}`,
              label: personalLabel(p.name),
              color: p.color,
              cents: amountOf(m.personal, p.id),
            }))
        : []),
    ],
  }));
}

/** Each part's sum over the period and its whole percent of the period total. */
export function periodTotals(
  columns: StackColumn[],
): { segment: StackSegment; percent: number | null }[] {
  const sums = new Map<string, StackSegment>();
  for (const c of columns) {
    for (const s of c.segments) {
      const prev = sums.get(s.key);
      sums.set(s.key, { ...s, cents: (prev?.cents ?? 0n) + s.cents });
    }
  }
  const all = [...sums.values()];
  const total = all.reduce((sum, s) => sum + (s.cents > 0n ? s.cents : 0n), 0n);
  return all.map((segment) => ({
    segment,
    // Rounded half up, integer math.
    percent: total === 0n ? null : Number((segment.cents * 200n + total) / (2n * total)),
  }));
}
