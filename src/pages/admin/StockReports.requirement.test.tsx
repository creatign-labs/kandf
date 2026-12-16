import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => {
  const { makeSupabaseMock } = await import("@/test/supabaseMock");
  return {
    supabase: makeSupabaseMock(
      {
        courses: [{ id: "c1", title: "Bakery Diploma" }],
        stock_consumption_report: [
          { id: "u1", usage_date: "2026-12-10", item_name: "Flour", unit: "g", quantity_used: 250, course_id: "c1", course_title: "Bakery Diploma", recipe_title: "Sourdough Loaf", recipe_code: "RCP-001", student_name: "Asha Verma", student_code: "2026-BD-001", recorded_by: "Chef Kiran", notes: null },
        ],
      },
      {
        stock_course_daily_summary: [
          { usage_date: "2026-12-10", course_id: "c1", course_title: "Bakery Diploma", inventory_id: "i1", item_name: "Flour", unit: "g", total_quantity: 750, students: 3, closing_stock: 4250 },
        ],
      }
    ),
  };
});
vi.mock("@/components/Header", () => ({ Header: () => null }));

import StockReports from "./StockReports";

const renderPage = (url: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}><StockReports /></MemoryRouter>
    </QueryClientProvider>
  );

describe("Stock reports show what was consumed by date, course and student", () => {
  it("An admin sees the day's consumption grouped under its course with the quantity used", async () => {
    renderPage("/admin/stock-reports?from=2026-12-01&to=2026-12-15");
    expect(await screen.findByText("Thu, 10 Dec 2026")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Bakery Diploma" })).toBeInTheDocument();
    expect(screen.getByText("750 g")).toBeInTheDocument();
  });

  it("An admin sees each consumption record with its date, quantity, course, recipe and student", async () => {
    renderPage("/admin/stock-reports?from=2026-12-01&to=2026-12-15&tab=details");
    expect(await screen.findByText("Asha Verma")).toBeInTheDocument();
    expect(screen.getByText("10 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("250 g")).toBeInTheDocument();
    expect(screen.getByText("Sourdough Loaf")).toBeInTheDocument();
    expect(screen.getByText("2026-BD-001")).toBeInTheDocument();
  });

  it("An admin searching for another item no longer sees the Flour record", async () => {
    renderPage("/admin/stock-reports?from=2026-12-01&to=2026-12-15&tab=details");
    await screen.findByText("Asha Verma");
    fireEvent.change(screen.getByLabelText("Search"), { target: { value: "sugar" } });
    expect(screen.queryByText("Asha Verma")).not.toBeInTheDocument();
  });
});
