import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";

vi.mock("@/integrations/supabase/client", async () => {
  const { makeSupabaseMock } = await import("@/test/supabaseMock");
  const { format: fmt } = await import("date-fns");
  return {
    supabase: makeSupabaseMock(
      {
        profiles: [{ id: "student-1", first_name: "Asha", last_name: "Verma" }, { id: "student-2", first_name: "Ravi", last_name: "Nair" }],
        bookings: [
          { id: "b1", student_id: "student-1", course_id: "c1", recipe_id: "r1", recipe_ids: [], assigned_chef_id: "chef-1", assigned_chef_ids: [], time_slot: "10:00 AM - 1:00 PM", status: "confirmed", booking_date: fmt(new Date(), "yyyy-MM-dd"), courses: { title: "Bakery Diploma" } },
          { id: "b2", student_id: "student-2", course_id: "c1", recipe_id: "r1", recipe_ids: [], assigned_chef_id: "chef-1", assigned_chef_ids: [], time_slot: "10:00 AM - 1:00 PM", status: "confirmed", booking_date: fmt(new Date(), "yyyy-MM-dd"), courses: { title: "Bakery Diploma" } },
        ],
        recipes: [{ id: "r1", title: "Sourdough Loaf" }],
        recipe_ingredients: [
          { id: "ri1", recipe_id: "r1", quantity_per_student: 250, unit: "g", notes: null, inventory: { name: "Flour", unit: "g" } },
          { id: "ri2", recipe_id: "r1", quantity_per_student: 2, unit: "pieces", notes: null, inventory: { name: "Eggs", unit: "pieces" } },
        ],
      },
      {},
      "chef-1"
    ),
  };
});
vi.mock("@/components/Header", () => ({ Header: () => null }));
vi.mock("@/components/chef/AttendanceStatsWidget", () => ({ AttendanceStatsWidget: () => null, default: () => null }));

import ChefDashboard from "./ChefDashboard";

describe("Chefs see the full ingredient list and quantities for their recipes", () => {
  it("A chef with two students booked for Sourdough Loaf today sees each ingredient with the amount per student and the class total", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><ChefDashboard /></MemoryRouter>
      </QueryClientProvider>
    );
    expect((await screen.findAllByText("Total for 2 students")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("250 g").length).toBeGreaterThan(0);
    expect(screen.getAllByText("500 g").length).toBeGreaterThan(0);
    expect(screen.getAllByText("4 pieces").length).toBeGreaterThan(0);
  });
});
