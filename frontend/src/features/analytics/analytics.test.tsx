import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "../../App";
import { resetCsrfToken } from "../../lib/api-client";
import { currentMonth, shiftMonth } from "../../lib/date";
import { json, mockFetch, shellStubs, user, type Handler } from "../../test/fetch-mock";

const to = currentMonth();
const months = (n: number) => Array.from({ length: n }, (_, i) => shiftMonth(to, i - (n - 1)));

const series = (categoryId: number | null, amounts: string[], budgets: (string | null)[]) => ({
  categoryId,
  points: amounts.map((amount, i) => ({
    month: months(amounts.length)[i]!,
    amount,
    budget: budgets[i] ?? null,
    partial: i === amounts.length - 1,
  })),
});

const lookups = {
  users: [user, { id: 2, displayName: "Beto", tonePalette: "rose" }],
  categories: [
    { id: 1, name: "Mercado", kind: "expense", active: true },
    { id: 2, name: "Lazer", kind: "expense", active: true },
  ],
  accounts: [],
  paymentMethods: [],
};

// Closed months of Mercado: 100, 120, 150 (average 123,33). Budget 120 then 130.
const trends = (from: string) => ({
  from,
  to,
  overall: series(
    null,
    ["200.00", "250.00", "300.00", "50.00"],
    ["400.00", "400.00", "400.00", "400.00"],
  ),
  categories: [
    series(2, ["10.00", "20.00", "30.00", "5.00"], [null, null, null, null]),
    series(1, ["100.00", "120.00", "150.00", "60.00"], ["120.00", "120.00", "130.00", "130.00"]),
  ],
});

// Months with spending: every month of the last 2 years but 2 gaps.
const gaps = [shiftMonth(to, -3), shiftMonth(to, -9)];
const dataMonths = Array.from({ length: 24 }, (_, i) => shiftMonth(to, -i)).filter(
  (m) => !gaps.includes(m),
);
let queries: string[] = [];
let splitQueries: string[] = [];
// Ana paid 100 for the house, Beto 50 plus 40 personal; 10 this month with no payer.
const split = {
  from: shiftMonth(to, -5),
  to,
  months: [
    {
      month: shiftMonth(to, -1),
      partial: false,
      household: [
        { userId: 1, amount: "100.00" },
        { userId: 2, amount: "50.00" },
      ],
      personal: [{ userId: 2, amount: "40.00" }],
    },
    { month: to, partial: true, household: [{ userId: null, amount: "10.00" }], personal: [] },
  ],
};
const handler: Handler = (req) => {
  const [path, query = ""] = req.url.split("?");
  if (path === "/api/auth/me") return json(200, user);
  if (path === "/api/auth/csrf") return json(200, { csrfToken: "tok" });
  if (path === "/api/lookups") return json(200, lookups);
  if (path === "/api/analytics/months") return json(200, { months: dataMonths });
  if (path === "/api/analytics/split") {
    splitQueries.push(query);
    return json(200, split);
  }
  if (path === "/api/analytics/categories") {
    queries.push(query);
    return json(200, trends(new URLSearchParams(query).get("from") ?? to));
  }
  return shellStubs(req.url) ?? json(404, {});
};

beforeEach(() => {
  resetCsrfToken();
  localStorage.clear();
  queries = [];
  splitQueries = [];
});
afterEach(() => vi.unstubAllGlobals());

function renderAnalises() {
  return render(
    <MemoryRouter
      initialEntries={["/analises"]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <App />
    </MemoryRouter>,
  );
}

describe("Análises", () => {
  it("asks for the last 6 months and shows the household total first", async () => {
    mockFetch(handler);
    renderAnalises();
    expect(await screen.findByRole("img", { name: /Gasto mensal de Todas/ })).toBeInTheDocument();
    expect(queries[0]).toBe(`from=${shiftMonth(to, -5)}&to=${to}`);
    expect(screen.getByRole("button", { name: "Todas" })).toHaveAttribute("aria-pressed", "true");
    // The category tiles stay hidden until asked for.
    expect(screen.queryByRole("button", { name: "Mercado" })).not.toBeInTheDocument();
    // 4 bars, the last one is the month in progress.
    const bars = screen.getAllByTestId("trend-bar");
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.getAttribute("data-partial"))).toEqual([
      "false",
      "false",
      "false",
      "true",
    ]);
    expect(screen.getByTestId("trend-average")).toBeInTheDocument();
    expect(screen.getByTestId("trend-budget")).toBeInTheDocument();
  });

  it("shows average, current budget and months above for a category", async () => {
    mockFetch(handler);
    renderAnalises();
    await userEvent.click(await screen.findByRole("button", { name: "Mostrar categorias ›" }));
    await userEvent.click(screen.getByRole("button", { name: "Mercado" }));
    const chart = await screen.findByRole("img", { name: /Gasto mensal de Mercado/ });
    expect(chart).toBeInTheDocument();
    expect(screen.getByText("R$ 123,33")).toBeInTheDocument();
    expect(screen.getByText("média, 3 meses")).toBeInTheDocument();
    expect(screen.getByText("orçamento atual")).toBeInTheDocument();
    expect(screen.getByText("1 de 3")).toBeInTheDocument();
    // The bar of the month with 150 against a budget of 130 is over; the others are not.
    const over = screen.getAllByTestId("trend-bar").map((b) => b.getAttribute("data-over"));
    expect(over).toEqual(["false", "false", "true", "false"]);
    const list = screen.getByRole("region", { name: "Mês a mês" });
    expect(within(list).getByText("▲ R$ 20,00 acima")).toBeInTheDocument();
    // Saved money is green in a closed month; the month in progress stays neutral.
    expect(within(list).getByText("▼ R$ 20,00 abaixo")).toHaveClass("text-pos");
    expect(within(list).getByText("▼ R$ 70,00 abaixo")).not.toHaveClass("text-pos");
  });

  it("says 'sem orçamento' and draws no budget line when the category has none", async () => {
    mockFetch(handler);
    renderAnalises();
    await userEvent.click(await screen.findByRole("button", { name: "Mostrar categorias ›" }));
    await userEvent.click(screen.getByRole("button", { name: "Lazer" }));
    await screen.findByRole("img", { name: /Gasto mensal de Lazer/ });
    expect(screen.queryByTestId("trend-budget")).not.toBeInTheDocument();
    expect(screen.getAllByText("sem orçamento").length).toBeGreaterThan(0);
    expect(screen.queryByText("Orçamento")).not.toBeInTheDocument();
  });

  it("goes back to Todas when the chosen tile is tapped again", async () => {
    mockFetch(handler);
    renderAnalises();
    await userEvent.click(await screen.findByRole("button", { name: "Mostrar categorias ›" }));
    await userEvent.click(screen.getByRole("button", { name: "Mercado" }));
    await screen.findByRole("img", { name: /Gasto mensal de Mercado/ });
    await userEvent.click(screen.getByRole("button", { name: "Mercado", pressed: true }));
    expect(await screen.findByRole("img", { name: /Gasto mensal de Todas/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "‹ Ocultar categorias" }));
    expect(screen.queryByRole("button", { name: "Mercado" })).not.toBeInTheDocument();
  });

  it("shows the net once, next to the Mês a mês title", async () => {
    mockFetch(handler);
    renderAnalises();
    await userEvent.click(await screen.findByRole("button", { name: "Mostrar categorias ›" }));
    await userEvent.click(screen.getByRole("button", { name: "Mercado" }));
    const list = await screen.findByRole("region", { name: "Mês a mês" });
    // Closed months: +20, 0, -20 against the budget, so the period nets 0. One line, not per month.
    expect(within(list).getAllByText(/Acumulado/)).toHaveLength(1);
    expect(
      within(list)
        .getByText(/Acumulado/)
        .textContent?.replace(/\s/g, " "),
    ).toBe("Acumulado +R$ 0,00");
    expect(within(list).getByText(/3 meses com orçamento/)).toBeInTheDocument();
  });

  it("takes a custom period and keeps From before Until", async () => {
    mockFetch((req) => {
      const [path, query = ""] = req.url.split("?");
      if (path !== "/api/analytics/categories") return handler(req);
      queries.push(query);
      const q = new URLSearchParams(query);
      const from = q.get("from") ?? to;
      const end = q.get("to") ?? to;
      const list: string[] = [];
      for (let m = from; m <= end; m = shiftMonth(m, 1)) list.push(m);
      return json(200, {
        from,
        to: end,
        overall: {
          categoryId: null,
          points: list.map((month) => ({
            month,
            amount: "100.00",
            budget: "120.00",
            partial: month === to,
          })),
        },
        categories: [],
      });
    });
    renderAnalises();
    await screen.findByRole("img", { name: /Gasto mensal/ });
    // 6 months fit the phone; no sideways scroll.
    expect(screen.getByTestId("trend-scroll")).toHaveAttribute("data-scrolls", "false");

    await userEvent.click(screen.getByRole("radio", { name: "Personalizado" }));
    expect(queries.at(-1)).toBe(`from=${shiftMonth(to, -5)}&to=${to}`);
    const fromBox = screen.getByLabelText("De");
    const untilBox = screen.getByLabelText("Até");
    // Only months that have spending are offered.
    const offered = within(fromBox)
      .getAllByRole("option")
      .map((o) => (o as HTMLOptionElement).value);
    expect(offered).toEqual(dataMonths);
    expect(offered).not.toContain(gaps[0]);
    expect(fromBox).toHaveValue(shiftMonth(to, -5));
    expect(untilBox).toHaveValue(to);

    await userEvent.selectOptions(fromBox, shiftMonth(to, -17));
    await screen.findAllByTestId("trend-bar");
    await vi.waitFor(() => expect(queries.at(-1)).toBe(`from=${shiftMonth(to, -17)}&to=${to}`));
    expect(await screen.findAllByTestId("trend-bar")).toHaveLength(18);
    // 18 months do not fit: the chart scrolls and says so.
    expect(screen.getByTestId("trend-scroll")).toHaveAttribute("data-scrolls", "true");
    expect(screen.getByText(/Arraste o gráfico/)).toBeInTheDocument();

    // Until before From moves From back, so the pair is always valid.
    await userEvent.selectOptions(untilBox, shiftMonth(to, -20));
    await vi.waitFor(() =>
      expect(queries.at(-1)).toBe(`from=${shiftMonth(to, -20)}&to=${shiftMonth(to, -20)}`),
    );
    expect(fromBox).toHaveValue(shiftMonth(to, -20));
  });

  it("asks for 12 months when chosen", async () => {
    mockFetch(handler);
    renderAnalises();
    await screen.findByRole("img", { name: /Gasto mensal/ });
    await userEvent.click(screen.getByRole("radio", { name: "12 meses" }));
    await screen.findByRole("img", { name: /Gasto mensal/ });
    expect(queries.at(-1)).toBe(`from=${shiftMonth(to, -11)}&to=${to}`);
  });

  it("shows an empty text when the household has no spending", async () => {
    mockFetch((req) =>
      req.url.startsWith("/api/analytics/categories")
        ? json(200, {
            from: shiftMonth(to, -5),
            to,
            overall: series(null, ["0.00", "0.00"], [null, null]),
            categories: [],
          })
        : handler(req),
    );
    renderAnalises();
    expect(await screen.findByText(/aparecem aqui, mês a mês/)).toBeInTheDocument();
    expect(screen.queryByTestId("trend-chart")).not.toBeInTheDocument();
  });

  it("is linked from Mais", async () => {
    mockFetch(handler);
    render(
      <MemoryRouter
        initialEntries={["/mais"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <App />
      </MemoryRouter>,
    );
    expect(
      await within(await screen.findByRole("main")).findByRole("link", { name: /Análises/ }),
    ).toHaveAttribute("href", "/analises");
  });
});

describe("Divisão dos gastos", () => {
  const rows = (name: string) =>
    within(within(screen.getByRole("region", { name })).getByRole("list")).getAllByRole("listitem");

  it("shows who paid and household vs personal, with personal spending by default", async () => {
    mockFetch(handler);
    renderAnalises();
    expect(await screen.findByRole("img", { name: /^Quem pagou,/ })).toBeInTheDocument();
    expect(splitQueries[0]).toBe(`from=${shiftMonth(to, -5)}&to=${to}`);
    expect(screen.getByRole("radio", { name: "Com pessoais" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // 200 in all: Ana 100, Beto 50 + 40, no payer 10.
    const person = rows("Quem pagou");
    expect(person).toHaveLength(3);
    expect(person[0]).toHaveTextContent(/Ana.*100,00.*50%/);
    expect(person[1]).toHaveTextContent(/Beto.*90,00.*45%/);
    expect(person[2]).toHaveTextContent(/Sem pagador.*10,00.*5%/);
    // Ana has no personal spending, so no row for her.
    const scope = rows("Casa e pessoais");
    expect(scope).toHaveLength(2);
    expect(scope[0]).toHaveTextContent(/Casa.*160,00.*80%/);
    expect(scope[1]).toHaveTextContent(/Pessoal Beto.*40,00.*20%/);
    const columns = screen.getAllByTestId("split-person-column");
    expect(columns.map((c) => c.getAttribute("data-partial"))).toEqual(["false", "true"]);
  });

  it("leaves personal spending out on Só da casa", async () => {
    mockFetch(handler);
    renderAnalises();
    await screen.findByRole("img", { name: /^Quem pagou,/ });
    await userEvent.click(screen.getByRole("radio", { name: "Só da casa" }));
    const person = rows("Quem pagou");
    expect(person[1]).toHaveTextContent(/Beto.*50,00.*31%/);
    const scope = rows("Casa e pessoais");
    expect(scope).toHaveLength(1);
    expect(scope[0]).toHaveTextContent(/Casa.*160,00.*100%/);
    // Changing the filter asks the server nothing new.
    expect(splitQueries).toHaveLength(1);
  });
});
