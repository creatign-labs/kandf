import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => {
  const { makeSupabaseMock } = await import("@/test/supabaseMock");
  const { format: fmt } = await import("date-fns");
  const today = fmt(new Date(), "yyyy-MM-dd");
  return {
    supabase: makeSupabaseMock(
      {
        profiles: [{ id: "student-1", first_name: "Asha", last_name: "Verma" }],
        bookings: [
          { id: "b1", student_id: "student-1", course_id: "c1", recipe_id: "r1", recipe_ids: ["r1", "r2", "r3"], assigned_chef_id: "chef-1", assigned_chef_ids: ["chef-1"], time_slot: "10:00 AM - 1:00 PM", status: "confirmed", booking_date: today, courses: { title: "Bakery Diploma" } },
        ],
        recipes: [{ id: "r1", title: "Sourdough Loaf" }, { id: "r2", title: "Butter Croissant" }, { id: "r3", title: "Fruit Tart" }],
        // The chef has marked the student present for Sourdough Loaf only
        recipe_attendance: [{ booking_id: "b1", recipe_id: "r1", status: "present" }],
        recipe_ingredients: [
          { id: "ri1", recipe_id: "r1", quantity_per_student: 250, unit: "g", notes: null, inventory: { name: "Flour", unit: "g" } },
          { id: "ri2", recipe_id: "r2", quantity_per_student: 150, unit: "g", notes: null, inventory: { name: "Flour", unit: "g" } },
          { id: "ri3", recipe_id: "r2", quantity_per_student: 100, unit: "g", notes: null, inventory: { name: "Butter", unit: "g" } },
          { id: "ri4", recipe_id: "r3", quantity_per_student: 2, unit: "pieces", notes: null, inventory: { name: "Eggs", unit: "pieces" } },
        ],
      },
      {},
      "chef-1"
    ),
  };
});
vi.mock("@/components/Header", () => ({ Header: () => null }));

import Attendance from "./Attendance";

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><Attendance /></MemoryRouter>
    </QueryClientProvider>
  );

const cardFor = (title: string) => screen.getByRole("heading", { name: title }).closest("div.rounded-lg") as HTMLElement;

describe("Attendance is recorded for each recipe separately", () => {
  it("A student marked present for one of three recipes still shows as not marked for the other two", async () => {
    renderPage();
    await screen.findByRole("heading", { name: "Sourdough Loaf" });
    expect(within(cardFor("Sourdough Loaf")).getByText("Already Completed")).toBeInTheDocument();
    for (const title of ["Butter Croissant", "Fruit Tart"]) {
      const card = within(cardFor(title));
      expect(card.getByText("Not Marked")).toBeInTheDocument();
      expect(card.getByRole("button", { name: /Confirm Batch Completion/ })).toBeInTheDocument();
      expect(card.queryByText("Already Completed")).not.toBeInTheDocument();
    }
  });
});

describe("Chefs see the full ingredient list and quantities for their recipes", () => {
  it("A chef who clicks a student's name sees each of the student's three recipes separately and one combined ingredient total", async () => {
    renderPage();
    const names = await screen.findAllByRole("button", { name: "Asha Verma" });
    fireEvent.click(names[0]);
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("3 recipes scheduled", { exact: false })).toBeInTheDocument();
    expect(dialog.getByRole("heading", { name: "1. Sourdough Loaf" })).toBeInTheDocument();
    expect(dialog.getByRole("heading", { name: "2. Butter Croissant" })).toBeInTheDocument();
    expect(dialog.getByRole("heading", { name: "3. Fruit Tart" })).toBeInTheDocument();
    const totals = within(await dialog.findByRole("region", { name: "Total ingredients for all recipes" }));
    expect(totals.getByText("400 g")).toBeInTheDocument(); // Flour 250 g + 150 g
    expect(totals.getByText("100 g")).toBeInTheDocument();
    expect(totals.getByText("2 pieces")).toBeInTheDocument();
  });
});
