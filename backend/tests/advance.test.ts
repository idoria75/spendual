import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { dashboardSchema, planInstallmentListSchema } from "@spendual/shared";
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

async function plan() {
  const created = await send(ctx.ana, "post", "/api/installment-plans", {
    description: "Geladeira",
    totalAmount: "400.00",
    installmentCount: 4,
    firstDueDate: "2027-03-10",
    scope: "household",
    categoryId: ctx.categoryId,
  });
  expect(created.status).toBe(201);
  return { id: created.body.id as number, items: created.body.items as { id: number }[] };
}

describe("installments paid in advance", () => {
  it("lists every installment and pays the chosen ones on the day they were paid", async () => {
    const { id, items } = await plan();
    const [first, , third, fourth] = items;
    await send(ctx.ana, "post", `/api/bills/installment/${first!.id}/confirm`, {});

    const before = planInstallmentListSchema.parse(
      (await ctx.ana.get(`/api/installment-plans/${id}/installments`)).body,
    );
    expect(before.items.map((i) => [i.sequenceNumber, i.status, i.paidDate])).toEqual([
      [1, "confirmed", "2027-03-10"],
      [2, "planned", null],
      [3, "planned", null],
      [4, "planned", null],
    ]);

    const res = await send(ctx.beto, "post", `/api/installment-plans/${id}/advance`, {
      ids: [fourth!.id, third!.id],
      transactionDate: "2027-03-20",
    });
    expect(res.status).toBe(200);
    const after = planInstallmentListSchema.parse(res.body);
    expect(after.items.map((i) => [i.sequenceNumber, i.status, i.dueDate, i.paidDate])).toEqual([
      [1, "confirmed", "2027-03-10", "2027-03-10"],
      [2, "planned", "2027-04-10", null],
      [3, "confirmed", "2027-05-10", "2027-03-20"],
      [4, "confirmed", "2027-06-10", "2027-03-20"],
    ]);

    // The money counts in the month it was paid, not the due month.
    const txs = await prisma.transaction.findMany({ orderBy: { id: "asc" } });
    expect(txs).toHaveLength(3);
    const march = dashboardSchema.parse((await ctx.ana.get("/api/dashboard?month=2027-03")).body);
    expect(march.overallBudget.spent).toBe("300.00");
    const may = dashboardSchema.parse((await ctx.ana.get("/api/dashboard?month=2027-05")).body);
    expect(may.plannedBillsTotal).toBe("0.00");

    const audits = await prisma.auditEvent.findMany({ where: { action: "bill.advance" } });
    expect(audits).toHaveLength(2);
    expect(audits.every((a) => a.actorId === ctx.betoId)).toBe(true);
  });

  it("pays none when one of the installments is not planned or not in the plan", async () => {
    const { id, items } = await plan();
    const other = await plan();
    await send(ctx.ana, "post", `/api/bills/installment/${items[0]!.id}/confirm`, {});

    const paidOne = await send(ctx.ana, "post", `/api/installment-plans/${id}/advance`, {
      ids: [items[1]!.id, items[0]!.id],
      transactionDate: "2027-03-20",
    });
    expect(paidOne.status).toBe(409);
    const otherPlan = await send(ctx.ana, "post", `/api/installment-plans/${id}/advance`, {
      ids: [items[1]!.id, other.items[1]!.id],
      transactionDate: "2027-03-20",
    });
    expect(otherPlan.status).toBe(409);
    expect(await prisma.transaction.count()).toBe(1);

    const empty = await send(ctx.ana, "post", `/api/installment-plans/${id}/advance`, {
      ids: [],
      transactionDate: "2027-03-20",
    });
    expect(empty.status).toBe(400);
    const badDate = await send(ctx.ana, "post", `/api/installment-plans/${id}/advance`, {
      ids: [items[1]!.id],
      transactionDate: "20/03/2027",
    });
    expect(badDate.status).toBe(400);
    expect((await ctx.ana.get("/api/installment-plans/9999/installments")).status).toBe(404);
  });
});
