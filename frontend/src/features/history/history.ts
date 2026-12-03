import type { AuditLogItem, Lookups } from "@spendual/shared";
import type { TFunction } from "i18next";
import { formatMoney } from "../../lib/currency";
import { formatDate } from "../../lib/date";

type Fields = Record<string, unknown>;

const IGNORED = new Set(["updatedAt", "updatedById", "createdAt", "createdById", "id", "parentId"]);

const MONEY_FIELDS = new Set([
  "amount",
  "expectedAmount",
  "totalAmount",
  "targetAmount",
  "finalAmount",
  "balance",
  "remainingAmount",
  "nextAmount",
]);

const DATE_FIELDS = new Set([
  "transactionDate",
  "startDate",
  "endDate",
  "firstDueDate",
  "dueDate",
  "targetDate",
  "effectiveDate",
]);

/** Fields whose values are codes with a PT-BR label under history.value.<field>. */
const CODE_FIELDS = new Set(["type", "scope", "state", "kind", "currency"]);

const USER_FIELDS = new Set(["payerId", "ownerId"]);
const RECORD_FIELDS = new Set(["relatedTransactionId", "transactionId"]);

const asFields = (value: unknown): Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Fields) : {};

/** What the event is about: the description or name inside it, else the entity and its id. */
export function entitySummary(item: AuditLogItem, t: TFunction): string {
  const fields = { ...asFields(item.before), ...asFields(item.after) };
  const text = fields.description ?? fields.name;
  if (typeof text === "string" && text !== "") return text;
  const entity = t(`history.entity.${item.entityType}`, {
    defaultValue: t("history.entity.other"),
  });
  return `${entity} #${item.entityId}`;
}

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

/** Fields that differ between the two snapshots. A create has no `before`; all its fields show. */
export function changedFields(item: AuditLogItem): FieldChange[] {
  const before = asFields(item.before);
  const after = asFields(item.after);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return keys
    .filter((k) => !IGNORED.has(k))
    .filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))
    .map((field) => ({ field, before: before[field], after: after[field] }));
}

/** Field name in PT-BR. Unknown fields get a generic label, never the code name. */
export function fieldLabel(field: string, t: TFunction): string {
  return t(`history.field.${field}`, { defaultValue: t("history.field.other") });
}

function plainMoney(value: string): string {
  // Snapshots may carry "59.9"; the formatter needs two decimals.
  const match = /^(-?\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return value;
  return formatMoney(`${match[1]}.${(match[2] ?? "").padEnd(2, "0")}`);
}

interface ValueContext {
  t: TFunction;
  entityType: string;
  lookups: Lookups | null;
}

/** A value as PT-BR text: money, dd/MM/yyyy dates, names instead of ids, labels for codes. */
export function showValue(field: string, value: unknown, ctx: ValueContext): string {
  const { t, entityType, lookups } = ctx;
  if (value === null || value === undefined || value === "") return "–";
  if (typeof value === "boolean") return t(value ? "history.yes" : "history.no");
  if (typeof value === "string" && MONEY_FIELDS.has(field)) return plainMoney(value);
  if (typeof value === "string" && DATE_FIELDS.has(field)) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDate(value) : value;
  }
  if (typeof value === "string" && field === "status") {
    return t(`history.value.status.${entityType}.${value}`, {
      defaultValue: t(`history.value.status.any.${value}`, { defaultValue: value }),
    });
  }
  if (typeof value === "string" && CODE_FIELDS.has(field)) {
    return t(`history.value.${field}.${value}`, { defaultValue: value });
  }
  if (typeof value === "number") {
    const name =
      field === "categoryId"
        ? lookups?.categories.find((c) => c.id === value)?.name
        : field === "accountId"
          ? lookups?.accounts.find((a) => a.id === value)?.name
          : field === "paymentMethodId"
            ? lookups?.paymentMethods.find((m) => m.id === value)?.name
            : USER_FIELDS.has(field)
              ? lookups?.users.find((u) => u.id === value)?.displayName
              : undefined;
    if (name) return name;
    if (RECORD_FIELDS.has(field)) return t("history.recordId", { id: value });
    return String(value);
  }
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}
