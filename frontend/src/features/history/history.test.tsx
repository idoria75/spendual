import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "../../App";
import { resetCsrfToken } from "../../lib/api-client";
import { json, mockFetch, shellStubs, user, type Handler } from "../../test/fetch-mock";
import i18n from "../../i18n";
import { changedFields, entitySummary, fieldLabel, showValue } from "./history";

const event = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  actorId: 1,
  entityType: "Transaction",
  entityId: "5",
  action: "transaction.update",
  before: { description: "Pão", amount: "10.00", updatedAt: "a" },
  after: { description: "Pão francês", amount: "10.00", updatedAt: "b" },
  reason: null,
  createdAt: "2027-03-15T15:00:00.000Z",
  ...over,
});

describe("history helpers", () => {
  it("names the entity and lists only the fields that changed", () => {
    const e = event(1);
    const t = i18n.t;
    expect(entitySummary(e, t)).toBe("Pão francês");
    expect(entitySummary(event(2, { before: null, after: {}, entityType: "SavingsGoal" }), t)).toBe(
      "Meta #5",
    );
    expect(changedFields(e)).toEqual([
      { field: "description", before: "Pão", after: "Pão francês" },
    ]);
  });

  it("shows every field name and value in PT-BR", () => {
    const t = i18n.t;
    const lookups = {
      users: [{ id: 1, displayName: "Ana" }],
      categories: [{ id: 4, name: "Casa" }],
      accounts: [],
      paymentMethods: [{ id: 2, name: "Pix" }],
    } as never;
    const ctx = { t, entityType: "Transaction", lookups };
    expect(fieldLabel("currency", t)).toBe("Moeda");
    expect(fieldLabel("relatedTransactionId", t)).toBe("Despesa reembolsada");
    expect(fieldLabel("somethingNew", t)).toBe("Outro campo");
    expect(showValue("status", "confirmed", ctx)).toBe("Confirmado");
    expect(showValue("status", "active", { ...ctx, entityType: "SavingsGoal" })).toBe("Ativa");
    expect(showValue("type", "expense", ctx)).toBe("Despesa");
    expect(showValue("scope", "household", ctx)).toBe("Casa");
    expect(showValue("currency", "BRL", ctx)).toBe("Real (R$)");
    expect(showValue("amount", "59.9", ctx)).toMatch(/^R\$\s59,90$/);
    expect(showValue("transactionDate", "2026-11-02", ctx)).toBe("02/11/2026");
    expect(showValue("categoryId", 4, ctx)).toBe("Casa");
    expect(showValue("paymentMethodId", 2, ctx)).toBe("Pix");
    expect(showValue("payerId", 1, ctx)).toBe("Ana");
    expect(showValue("relatedTransactionId", 9, ctx)).toBe("Lançamento #9");
    expect(showValue("notes", null, ctx)).toBe("–");
  });
});

let urls: string[] = [];
const handler: Handler = (req) => {
  const path = req.url.split("?")[0];
  if (path === "/api/auth/me") return json(200, user);
  if (path === "/api/auth/csrf") return json(200, { csrfToken: "tok" });
  if (path === "/api/audit") {
    urls.push(req.url);
    const older = req.url.includes("before=");
    return json(
      200,
      older
        ? {
            items: [
              event(1, {
                action: "transaction.create",
                before: null,
                after: { description: "Pão" },
              }),
            ],
            nextBefore: null,
          }
        : { items: [event(2, { reason: "Erro de digitação" })], nextBefore: 2 },
    );
  }
  return shellStubs(req.url) ?? json(404, {});
};

describe("Histórico", () => {
  it("lists events, filters, pages and opens the changes", async () => {
    urls = [];
    resetCsrfToken();
    mockFetch(handler);
    const u = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/historico"]}>
        <App />
      </MemoryRouter>,
    );
    const row = await screen.findByRole("button", { name: /Pão francês/ });
    expect(row).toHaveTextContent("Lançamento alterado");

    await u.click(screen.getByRole("button", { name: "Ver mais antigos" }));
    expect(await screen.findByText(/Lançamento criado/)).toBeInTheDocument();
    expect(urls[1]).toContain("before=2");
    expect(screen.queryByRole("button", { name: "Ver mais antigos" })).toBeNull();

    await u.click(screen.getByRole("button", { name: "Metas" }));
    await screen.findByRole("button", { name: /Pão francês/ });
    expect(urls[urls.length - 1]).toContain("entityType=SavingsGoal");

    await u.click(screen.getByRole("button", { name: /Pão francês/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Erro de digitação")).toBeInTheDocument();
    expect(within(sheet).getByText("Descrição")).toBeInTheDocument();
    expect(within(sheet).queryByText("Valor")).toBeNull();
  });
});
