import { useTranslation } from "react-i18next";
import { cn } from "../../lib/cn";
import { formatMoney, fromCents } from "../../lib/currency";
import { usePlotScroll } from "./plot-scroll";
import { axisScale, shortMonth, wholeReais } from "./trend";

const H = 230;
const AXIS_W = 44;
const PAD_R = 8;
const MARGIN_TOP = 22;
/** Narrowest month column. Wider ranges scroll sideways instead of squeezing the bars. */
const BAND_MIN = 44;
/** Line between two stacked parts, so neighbours with close colors stay apart. */
const GAP = 1.5;

const axisFmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

export interface StackSegment {
  key: string;
  label: string;
  color: string;
  cents: bigint;
}

export interface StackColumn {
  month: string;
  partial: boolean;
  /** Bottom first. Zero or negative parts are not drawn. */
  segments: StackSegment[];
}

const columnTotal = (c: StackColumn): bigint =>
  c.segments.reduce((sum, s) => sum + (s.cents > 0n ? s.cents : 0n), 0n);

/**
 * Stacked bars per month with the month total on top. Same layout as TrendChart: plain SVG,
 * fixed y axis, the plot scrolls sideways when the months do not fit. The month in progress is
 * drawn lighter.
 */
export function StackedChart({
  columns,
  label,
  testId,
}: {
  columns: StackColumn[];
  label: string;
  testId: string;
}) {
  const { t } = useTranslation();
  const { scrollRef, plotW, scrolls, dragging, handlers } = usePlotScroll(
    columns.length * BAND_MIN + PAD_R,
    columns,
  );

  const top = columns.reduce((a, c) => {
    const total = columnTotal(c);
    return total > a ? total : a;
  }, 0n);
  const { max, step } = axisScale(top);
  const maxCents = BigInt(max) * 100n;
  const showYear = new Set(columns.map((c) => c.month.slice(0, 4))).size > 1;
  const marginBottom = showYear ? 40 : 26;
  const ih = H - MARGIN_TOP - marginBottom;
  const band = (plotW - PAD_R) / Math.max(columns.length, 1);
  const bw = Math.min(band * 0.58, 44);
  const y = (cents: bigint) => MARGIN_TOP + ih - (Number((cents * 10000n) / maxCents) / 10000) * ih;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);

  return (
    <>
      <div role="img" aria-label={label} data-testid={testId} className="flex">
        <svg width={AXIS_W} height={H} aria-hidden className="shrink-0">
          {ticks.map((tick) => (
            <text
              key={tick}
              x={AXIS_W - 6}
              y={y(BigInt(tick) * 100n) + 4}
              textAnchor="end"
              fontSize="11"
              style={{ fill: "var(--muted)" }}
            >
              {axisFmt.format(tick)}
            </text>
          ))}
        </svg>
        <div
          ref={scrollRef}
          data-scrolls={scrolls}
          {...handlers}
          className={cn(
            "min-w-0 flex-1 overflow-x-auto [scrollbar-width:thin]",
            scrolls && (dragging ? "cursor-grabbing select-none" : "cursor-grab"),
          )}
          style={{ touchAction: "pan-x" }}
        >
          <svg width={plotW} height={H} viewBox={`0 0 ${plotW} ${H}`} className="block max-w-none">
            {ticks.map((tick) => (
              <line
                key={tick}
                x1={0}
                x2={plotW}
                y1={y(BigInt(tick) * 100n)}
                y2={y(BigInt(tick) * 100n)}
                stroke="var(--line)"
              />
            ))}
            {columns.map((c, i) => {
              const x = i * band + (band - bw) / 2;
              const total = columnTotal(c);
              const yearLabel = c.month.endsWith("-01") || i === 0 ? c.month.slice(0, 4) : null;
              let base = 0n;
              return (
                <g key={c.month} data-testid={`${testId}-column`} data-partial={c.partial}>
                  {c.segments.map((s) => {
                    if (s.cents <= 0n) return null;
                    const y0 = y(base);
                    base += s.cents;
                    const y1 = y(base);
                    const height = Math.max(0, y0 - y1 - GAP);
                    return (
                      <rect
                        key={s.key}
                        data-segment={s.key}
                        x={x}
                        y={y1}
                        width={bw}
                        height={height}
                        rx="2"
                        fill={s.color}
                        fillOpacity={c.partial ? 0.5 : 1}
                      >
                        <title>
                          {t("analytics.split.segmentTitle", {
                            label: s.label,
                            amount: formatMoney(fromCents(s.cents)),
                          })}
                        </title>
                      </rect>
                    );
                  })}
                  {total > 0n ? (
                    <text
                      x={x + bw / 2}
                      y={y(total) - 6}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      style={{ fill: "var(--fg)" }}
                    >
                      {axisFmt.format(wholeReais(total))}
                    </text>
                  ) : null}
                  <text
                    x={x + bw / 2}
                    y={showYear ? H - 22 : H - 8}
                    textAnchor="middle"
                    fontSize="11"
                    style={{ fill: "var(--muted)" }}
                  >
                    {shortMonth(c.month)}
                    {c.partial ? "*" : ""}
                  </text>
                  {showYear && yearLabel ? (
                    <text
                      x={x + bw / 2}
                      y={H - 8}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      style={{ fill: "var(--muted)" }}
                    >
                      {yearLabel}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      {scrolls ? <p className="text-[0.75rem] text-muted">{t("analytics.dragHint")}</p> : null}
    </>
  );
}
