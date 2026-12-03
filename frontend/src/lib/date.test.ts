import {
  currentMonth,
  formatDate,
  formatDayHeader,
  formatDayMonth,
  formatMonth,
  maskDateInput,
  parseDateInput,
  addDays,
  shiftMonth,
  today,
} from "./date";

it("formats dates", () => {
  expect(formatDate("2026-10-03")).toBe("03/10/2026");
  expect(formatDayMonth("2026-10-03")).toBe("03/10");
  expect(formatDayHeader("2026-10-02")).toBe("Sex, 02/10");
  expect(formatDayHeader("2026-10-03")).toBe("Sáb, 03/10");
});

it("uses the Sao Paulo day, not UTC", () => {
  // 01:00 UTC is still the previous evening in Sao Paulo (UTC-3).
  expect(today(new Date("2026-10-04T01:00:00Z"))).toBe("2026-10-03");
  expect(currentMonth(new Date("2026-11-01T01:00:00Z"))).toBe("2026-10");
});

it("parses typed dates", () => {
  expect(parseDateInput("03/10/2026")).toBe("2026-10-03");
  expect(parseDateInput("31/02/2026")).toBeNull();
  expect(parseDateInput("3/10/2026")).toBeNull();
});

it("shifts and formats months", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  expect(formatMonth("2026-10")).toBe("Outubro 2026");
});

it("adds days across month and year ends", () => {
  expect(addDays("2026-10-28", 6)).toBe("2026-11-03");
  expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
});

it("masks typed dates as dd/MM/yyyy", () => {
  expect(maskDateInput("")).toBe("");
  expect(maskDateInput("02")).toBe("02");
  expect(maskDateInput("021")).toBe("02/1");
  expect(maskDateInput("02112026")).toBe("02/11/2026");
  expect(maskDateInput("02/11/2026999")).toBe("02/11/2026");
  expect(maskDateInput("ab0x2")).toBe("02");
});
