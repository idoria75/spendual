import { CalendarDays } from "lucide-react";
import { forwardRef, useId, useRef, useState } from "react";
import type { InputHTMLAttributes } from "react";
import { useTranslation } from "react-i18next";
import { dateOnlySchema } from "@spendual/shared";
import { formatDate, maskDateInput, parseDateInput } from "../../lib/date";
import { Input } from "./input";
import { Label } from "./field";

type NativeProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "inputMode" | "min" | "max"
>;

interface DateInputProps extends NativeProps {
  /** "YYYY-MM-DD", "" when empty, or the typed text while it is not a full valid date. */
  value: string;
  onValueChange: (value: string) => void;
  min?: string | undefined;
  max?: string | undefined;
}

/** True when the value is "" or a valid "YYYY-MM-DD". */
export function isDateValue(value: string): boolean {
  return value === "" || dateOnlySchema.safeParse(value).success;
}

function toText(value: string): string {
  return dateOnlySchema.safeParse(value).success ? formatDate(value) : value;
}

/**
 * Date field typed as dd/MM/yyyy, whatever the browser language. The calendar button opens
 * the browser's date picker. The value is always "YYYY-MM-DD" once the date is complete.
 */
export const DateInput = forwardRef<HTMLInputElement, DateInputProps>(function DateInput(
  { value, onValueChange, min, max, disabled, className, ...props },
  ref,
) {
  const { t } = useTranslation();
  const [text, setText] = useState(() => toText(value));
  const [seen, setSeen] = useState(value);
  const picker = useRef<HTMLInputElement>(null);

  // A new value from outside (reset, picker, edit) replaces the typed text.
  if (value !== seen) {
    setSeen(value);
    setText(toText(value));
  }

  const emit = (next: string) => {
    setSeen(next);
    onValueChange(next);
  };

  const show = (next: string) => {
    setText(toText(next));
    emit(next);
  };

  const onType = (raw: string, caret: number | null) => {
    // Typing into a full date starts a new date with the typed keys, not an edit of the old one.
    const added = raw.length - text.length;
    const fresh =
      parseDateInput(text) !== null && added > 0
        ? raw.slice(Math.max(0, (caret ?? raw.length) - added), caret ?? raw.length)
        : raw;
    const masked = maskDateInput(fresh);
    setText(masked);
    emit(masked === "" ? "" : (parseDateInput(masked) ?? masked));
  };

  const openPicker = () => {
    const el = picker.current;
    if (!el) return;
    if (typeof el.showPicker === "function") {
      try {
        el.showPicker();
        return;
      } catch {
        // Some browsers refuse; fall back to focus.
      }
    }
    el.focus();
  };

  return (
    <div className="relative">
      <Input
        ref={ref}
        inputMode="numeric"
        autoComplete="off"
        placeholder={t("form.datePlaceholder")}
        disabled={disabled}
        className={`pr-[44px] ${className ?? ""}`}
        {...props}
        value={text}
        onChange={(e) => onType(e.target.value, e.target.selectionStart)}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled}
        aria-label={t("form.datePicker")}
        className="absolute right-0 top-0 flex h-[44px] w-[44px] items-center justify-center text-muted disabled:opacity-50"
      >
        <CalendarDays aria-hidden className="h-5 w-5" />
      </button>
      <input
        ref={picker}
        type="date"
        tabIndex={-1}
        aria-hidden
        min={min}
        max={max}
        disabled={disabled}
        value={dateOnlySchema.safeParse(value).success ? value : ""}
        onChange={(e) => show(e.target.value)}
        className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
      />
    </div>
  );
});

interface DateFieldProps extends DateInputProps {
  label: string;
  error?: string | undefined;
}

/** Label + DateInput + error text. */
export function DateField({ label, error, ...inputProps }: DateFieldProps) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-[3px]">
      <Label htmlFor={id}>{label}</Label>
      <DateInput
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...inputProps}
      />
      {error ? (
        <p id={errorId} className="text-[0.75rem] text-err">
          {error}
        </p>
      ) : null}
    </div>
  );
}
