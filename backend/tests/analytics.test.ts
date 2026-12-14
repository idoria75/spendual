import type { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { categoryTrendsSchema, spendingSplitSchema, trendMonthsSchema } from "@spendual/shared";
import { editBudget } from "../src/services/budget.js";
import { makeApp } from "./helpers/authApp.js";
import { resetDb, testPrisma } from "./helpers/testDb.js";
import { send, setup, type Ctx } from "./helpers/txApp.js";

let prisma: PrismaClient;
let ctx: Ctx;
beforeAll(() => {
  prisma = testPrisma();
});
afterAll(() => prisma.$disconnect());
beforeEach(async () => {
  await resetDb(prisma);
  ctx = await setup(prisma, { now: () => new Date("2027-03-15T12:00:00Z") });
});

const tx = (body: Record<string, unknown>) =>
  send(ctx.ana, "post", "/api/transactions", {
    scope: "household",
    categoryId: ctx.categoryId,
    description: "x",
    ...body,
  });
const trends = async (from = "2027-01", to = "2027-03") => {
  const res = await ctx.ana.get(`/api/analytics/categories?from=${from}&to=${to}`);
  expect(res.status).toBe(200);
  return categoryTrendsSchema.parse(res.body);
};
const amounts = (s: { points: { amount: string }[] }) => s.points.map((p) => p.amount);

describe("category trends", () => {
  it("needs a session and a valid range", async () => {
    const app = makeApp(prisma);
    expect(
      (await request(app).get("/api/analytics/categories?from=2027-01&to=2027-03")).status,
    ).toBe(401);
    const bad = (q: string) => ctx.ana.get(`/api/analytics/categories?${q}`);
    expect((await bad("")).status).toBe(400);
    expect((await bad("from=2027-13&to=2027-03")).status).toBe(400);
    expect((await bad("from=2027-03&to=2027-01")).status).toBe(400); // from after to
    expect((await bad("from=2027-01&to=2027-04")).status).toBe(400); // to after the current month
    expect((await bad("from=2021-02&to=2027-03")).status).toBe(400); // 62 months, too far back
    expect((await bad("from=2022-03&to=2027-03")).status).toBe(400); // 61 months
    expect((await bad("from=2022-04&to=2027-03")).status).toBe(200); // 60 months
    expect((await bad("from=2026-03&to=2027-03")).status).toBe(200); // 13 months now fine
    expect((await bad("from=2026-04&to=2027-03")).status).toBe(200); // 12 months
  });

  it("sums confirmed household expenses per month, net of refunds in the expense's month", async () => {
    const other = await prisma.category.create({ data: { name: "Lazer" } });
    const jan = await tx({ type: "expense", amount: "100.00", transactionDate: "2027-01-10" });
    await tx({ type: "expense", amount: "50.00", transactionDate: "2027-03-02" });
    await tx({
      type: "expense",
      amount: "30.00",
      categoryId: other.id,
      transactionDate: "2027-03-03",
    });
    // The refund is dated in March but belongs to January.
    await tx({
      type: "refund",
      amount: "20.00",
      relatedTransactionId: jan.body.id,
      transactionDate: "2027-03-04",
    });
    // Personal, voided and out-of-range rows do not count.
    await tx({
      type: "expense",
      amount: "999.00",
      scope: "personal",
      ownerId: ctx.anaId,
      transactionDate: "2027-02-05",
    });
    const v = await tx({ type: "expense", amount: "888.00", transactionDate: "2027-02-06" });
    await send(ctx.ana, "post", `/api/transactions/${v.body.id}/void`, { reason: "x" });
    await tx({ type: "expense", amount: "77.00", transactionDate: "2026-12-31" });

    const t = await trends();
    expect(t.overall.points.map((p) => p.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(amounts(t.overall)).toEqual(["80.00", "0.00", "80.00"]);
    const main = t.categories.find((c) => c.categoryId === ctx.categoryId)!;
    const lazer = t.categories.find((c) => c.categoryId === other.id)!;
    expect(amounts(main)).toEqual(["80.00", "0.00", "50.00"]);
    expect(amounts(lazer)).toEqual(["0.00", "0.00", "30.00"]);
  });

  it("lists only months that have household spending", async () => {
    expect((await ctx.ana.get("/api/analytics/months")).body).toEqual({ months: [] });
    await tx({ type: "expense", amount: "10.00", transactionDate: "2027-03-02" });
    await tx({ type: "expense", amount: "10.00", transactionDate: "2027-03-20" });
    await tx({ type: "expense", amount: "10.00", transactionDate: "2027-01-10" });
    // Not counted: income, personal, voided, and spending before the 60 month limit.
    await tx({
      type: "income",
      amount: "500.00",
      transactionDate: "2027-02-01",
      categoryId: ctx.incomeCategoryId,
    });
    await tx({
      type: "expense",
      amount: "9.00",
      scope: "personal",
      ownerId: ctx.anaId,
      transactionDate: "2026-12-05",
    });
    const v = await tx({ type: "expense", amount: "8.00", transactionDate: "2026-11-06" });
    await send(ctx.ana, "post", `/api/transactions/${v.body.id}/void`, { reason: "x" });
    await prisma.transaction.create({
      data: {
        type: "expense",
        status: "confirmed",
        amount: "7.00",
        description: "old",
        transactionDate: new Date("2022-02-10T00:00:00Z"),
        scope: "household",
        categoryId: ctx.categoryId,
        payerId: ctx.anaId,
        createdById: ctx.anaId,
        updatedById: ctx.anaId,
      },
    });
    const res = await ctx.ana.get("/api/analytics/months");
    expect(res.status).toBe(200);
    expect(trendMonthsSchema.parse(res.body).months).toEqual(["2027-03", "2027-01"]);
    expect((await request(makeApp(prisma)).get("/api/analytics/months")).status).toBe(401);
  });

  it("flags the current month as partial", async () => {
    const t = await trends();
    expect(t.overall.points.map((p) => p.partial)).toEqual([false, false, true]);
  });

  it("lists uncategorized spending as categoryId null, and only categories that have data", async () => {
    await prisma.category.create({ data: { name: "Vazia" } });
    await prisma.transaction.create({
      data: {
        type: "expense",
        status: "confirmed",
        amount: "50.55",
        description: "old",
        transactionDate: new Date("2027-02-07T00:00:00Z"),
        scope: "household",
        payerId: ctx.anaId,
        createdById: ctx.anaId,
        updatedById: ctx.anaId,
      },
    });
    const t = await trends();
    expect(t.categories.map((c) => c.categoryId)).toEqual([null]);
    expect(amounts(t.categories[0]!)).toEqual(["0.00", "50.55", "0.00"]);
    expect(amounts(t.overall)).toEqual(["0.00", "50.55", "0.00"]);
  });

  it("shows the budget in force each month as a step, null before the first row", async () => {
    await tx({ type: "expense", amount: "10.00", transactionDate: "2027-01-10" });
    await editBudget(prisma, {
      categoryId: ctx.categoryId,
      period: "2027-02",
      amount: "120.00",
      mode: "going_forward",
    });
    await editBudget(prisma, {
      categoryId: ctx.categoryId,
      period: "2027-03",
      amount: "130.00",
      mode: "going_forward",
    });
    await editBudget(prisma, {
      categoryId: null,
      period: "2027-01",
      amount: "500.00",
      mode: "going_forward",
    });
    const t = await trends();
    const main = t.categories.find((c) => c.categoryId === ctx.categoryId)!;
    expect(main.points.map((p) => p.budget)).toEqual([null, "120.00", "130.00"]);
    expect(t.overall.points.map((p) => p.budget)).toEqual(["500.00", "500.00", "500.00"]);
  });

  it("keeps a category that has a budget but no spending, and gives null without any budget", async () => {
    await editBudget(prisma, {
      categoryId: ctx.categoryId,
      period: "2027-01",
      amount: "90.00",
      mode: "going_forward",
    });
    const t = await trends();
    const main = t.categories.find((c) => c.categoryId === ctx.categoryId)!;
    expect(amounts(main)).toEqual(["0.00", "0.00", "0.00"]);
    expect(main.points.map((p) => p.budget)).toEqual(["90.00", "90.00", "90.00"]);
    expect(t.overall.points.map((p) => p.budget)).toEqual([null, null, null]);
  });
});

describe("spending split", () => {
  const split = async (from = "2027-01", to = "2027-03") => {
    const res = await ctx.ana.get(`/api/analytics/split?from=${from}&to=${to}`);
    expect(res.status).toBe(200);
    return spendingSplitSchema.parse(res.body);
  };

  it("needs a session and a valid range", async () => {
    const app = makeApp(prisma);
    expect((await request(app).get("/api/analytics/split?from=2027-01&to=2027-03")).status).toBe(
      401,
    );
    const bad = (q: string) => ctx.ana.get(`/api/analytics/split?${q}`);
    expect((await bad("")).status).toBe(400);
    expect((await bad("from=2027-03&to=2027-01")).status).toBe(400);
    expect((await bad("from=2027-01&to=2027-04")).status).toBe(400);
    expect((await bad("from=2022-03&to=2027-03")).status).toBe(400);
  });

  it("sums household spending per payer and personal spending per owner", async () => {
    await tx({ type: "expense", amount: "100.00", transactionDate: "2027-01-10" }); // payer ana
    const beto = await tx({
      type: "expense",
      amount: "60.00",
      payerId: ctx.betoId,
      transactionDate: "2027-01-11",
    });
    await tx({
      type: "expense",
      amount: "40.00",
      scope: "personal",
      ownerId: ctx.betoId,
      payerId: ctx.anaId,
      transactionDate: "2027-01-12",
    });
    // The refund is dated in March but belongs to Beto's January expense.
    await tx({
      type: "refund",
      amount: "10.00",
      relatedTransactionId: beto.body.id,
      transactionDate: "2027-03-04",
    });
    // Voided, income and out-of-range rows do not count.
    const v = await tx({ type: "expense", amount: "888.00", transactionDate: "2027-02-06" });
    await send(ctx.ana, "post", `/api/transactions/${v.body.id}/void`, { reason: "x" });
    await tx({
      type: "income",
      amount: "500.00",
      categoryId: ctx.incomeCategoryId,
      transactionDate: "2027-02-07",
    });
    await tx({ type: "expense", amount: "77.00", transactionDate: "2026-12-31" });

    const s = await split();
    expect(s.months.map((m) => m.month)).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(s.months.map((m) => m.partial)).toEqual([false, false, true]);
    const [jan, feb, mar] = s.months;
    const byUser = (shares: { userId: number | null; amount: string }[]) =>
      Object.fromEntries(shares.map((x) => [String(x.userId), x.amount]));
    expect(byUser(jan!.household)).toEqual({
      [ctx.anaId]: "100.00",
      [ctx.betoId]: "50.00",
    });
    // Personal counts for the owner, not the payer.
    expect(byUser(jan!.personal)).toEqual({ [ctx.betoId]: "40.00" });
    expect(feb!.household).toEqual([]);
    expect(feb!.personal).toEqual([]);
    expect(mar!.household).toEqual([]);
  });
});
