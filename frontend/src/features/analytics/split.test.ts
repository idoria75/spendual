import type { SplitMonth } from "@spendual/shared";
import { columnsByPerson, columnsByScope, periodTotals, type SplitPerson } from "./split";

const people: SplitPerson[] = [
  { id: 1, name: "Ana", color: "a" },
  { id: 2, name: "Beto", color: "b" },
  { id: null, name: "Sem pagador", color: "n" },
];

const months: SplitMonth[] = [
  {
    month: "2027-01",
    partial: false,
    household: [
      { userId: 1, amount: "100.00" },
      { userId: 2, amount: "50.00" },
    ],
    personal: [{ userId: 2, amount: "40.00" }],
  },
  { month: "2027-02", partial: true, household: [{ userId: null, amount: "10.00" }], personal: [] },
];

const cents = (cols: ReturnType<typeof columnsByPerson>) =>
  cols.map((c) => c.segments.map((s) => `${s.key}=${s.cents}`));

describe("columnsByPerson", () => {
  it("adds personal spending to its owner only when asked", () => {
    expect(cents(columnsByPerson(months, people, true))).toEqual([
      ["person:1=10000", "person:2=9000", "person:none=0"],
      ["person:1=0", "person:2=0", "person:none=1000"],
    ]);
    expect(cents(columnsByPerson(months, people, false))[0]).toEqual([
      "person:1=10000",
      "person:2=5000",
      "person:none=0",
    ]);
  });
});

describe("columnsByScope", () => {
  const household = { label: "Casa", color: "h" };
  const label = (n: string) => `Pessoal ${n}`;

  it("puts the household first, then one personal part per person", () => {
    const cols = columnsByScope(months, people, true, household, label);
    expect(cents(cols)[0]).toEqual(["household=15000", "personal:1=0", "personal:2=4000"]);
    expect(cols[0]!.segments[2]!.label).toBe("Pessoal Beto");
  });

  it("keeps only the household part without personal spending", () => {
    expect(cents(columnsByScope(months, people, false, household, label))).toEqual([
      ["household=15000"],
      ["household=1000"],
    ]);
  });
});

describe("periodTotals", () => {
  it("sums each part over the period with a rounded percent", () => {
    const totals = periodTotals(columnsByPerson(months, people, false));
    expect(totals.map((x) => [x.segment.key, x.segment.cents, x.percent])).toEqual([
      ["person:1", 10000n, 63], // 62.5 rounds up
      ["person:2", 5000n, 31],
      ["person:none", 1000n, 6],
    ]);
  });

  it("gives no percent when the period has no spending", () => {
    expect(periodTotals(columnsByPerson([], people, true))).toEqual([]);
    const empty: SplitMonth[] = [{ month: "2027-01", partial: false, household: [], personal: [] }];
    expect(periodTotals(columnsByPerson(empty, people, true))[0]!.percent).toBeNull();
  });
});
