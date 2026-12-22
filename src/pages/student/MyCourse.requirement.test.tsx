import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { addDays, format } from "date-fns";

const db = vi.hoisted(() => ({ tables: {} as Record<string, unknown> }));

vi.mock("@/integrations/supabase/client", async () => {
  const { makeSupabaseMock } = await import("@/test/supabaseMock");
  return { supabase: new Proxy({}, { get: (_t, k) => (makeSupabaseMock(db.tables, {}, "student-1") as any)[k] }) };
});
vi.mock("@/components/Header", () => ({ Header: () => null }));
vi.mock("@/lib/courseRecipes", () => ({
  fetchRecipesForCourse: async () => [
    { id: "r1", title: "Sourdough Loaf" },
    { id: "r2", title: "Butter Croissant" },
    { id: "r3", title: "Fruit Tart" },
  ],
}));

import MyCourse from "./MyCourse";

const classDay = addDays(new Date(), 3);

const renderPage = (progress: unknown[], bookings: unknown[] = []) => {
  db.tables = {
    enrollments: [{ id: "e1", course_id: "c1", status: "active", enrollment_date: "2026-06-01T00:00:00Z", courses: { title: "Bakery Diploma", duration: "3 months" }, batches: null }],
    student_recipe_progress: progress,
    bookings,
    profiles: { enrollment_status: "active" },
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><MyCourse /></MemoryRouter>
    </QueryClientProvider>
  );
};

describe("Students see upcoming and completed recipes separately", () => {
  it("A student who completed Sourdough Loaf sees Butter Croissant as upcoming and no longer sees Sourdough Loaf in that list", async () => {
    renderPage([{ recipe_id: "r1", status: "completed", completed_at: "2026-06-10T00:00:00Z" }]);
    expect(await screen.findByText("Butter Croissant")).toBeInTheDocument();
    expect(screen.queryByText("Sourdough Loaf")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Upcoming (2)" })).toBeInTheDocument();
  });

  it("A student sees the class date next to an upcoming recipe that is scheduled, and 'Not scheduled yet' next to one that is not", async () => {
    renderPage([], [{ recipe_id: "r2", recipe_ids: ["r2", "r3"], booking_date: format(classDay, "yyyy-MM-dd"), time_slot: "10:00 AM - 1:00 PM", status: "confirmed" }]);
    const expected = `Scheduled: ${format(classDay, "EEE, d MMM yyyy")} · 10:00 AM - 1:00 PM`;
    expect(await screen.findAllByText(expected)).toHaveLength(2);
    expect(screen.getAllByText("Not scheduled yet")).toHaveLength(1);
  });

  it("A student finds a completed recipe under the Completed tab with the date it was completed", async () => {
    renderPage([{ recipe_id: "r1", status: "completed", completed_at: "2026-06-10T00:00:00Z" }]);
    const tab = await screen.findByRole("tab", { name: "Completed (1)" });
    fireEvent.mouseDown(tab, { button: 0 });
    expect(await screen.findByText("Sourdough Loaf")).toBeInTheDocument();
    expect(screen.getByText("Completed: Wed, 10 Jun 2026")).toBeInTheDocument();
    expect(screen.queryByText("Butter Croissant")).not.toBeInTheDocument();
  });

  it("A student who completed every recipe is told nothing is pending", async () => {
    renderPage([
      { recipe_id: "r1", status: "completed", completed_at: "2026-06-10T00:00:00Z" },
      { recipe_id: "r2", status: "completed", completed_at: "2026-06-12T00:00:00Z" },
      { recipe_id: "r3", status: "completed", completed_at: "2026-06-13T00:00:00Z" },
    ]);
    expect(await screen.findByText(/Nothing is pending/)).toBeInTheDocument();
    expect(screen.queryByText("Butter Croissant")).not.toBeInTheDocument();
  });
});
