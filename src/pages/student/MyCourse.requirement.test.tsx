import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";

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
  ],
}));

import MyCourse from "./MyCourse";

const renderPage = (progress: unknown[]) => {
  db.tables = {
    enrollments: [{ id: "e1", course_id: "c1", status: "active", enrollment_date: "2026-06-01T00:00:00Z", courses: { title: "Bakery Diploma", duration: "3 months" }, batches: null }],
    student_recipe_progress: progress,
    bookings: [],
    profiles: { enrollment_status: "active" },
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><MyCourse /></MemoryRouter>
    </QueryClientProvider>
  );
};

describe("Students see only their pending recipes, not completed ones", () => {
  it("A student who completed Sourdough Loaf sees Butter Croissant as pending and no longer sees Sourdough Loaf", async () => {
    renderPage([{ recipe_id: "r1", status: "completed", completed_at: "2026-06-10T00:00:00Z" }]);
    expect(await screen.findByText("Butter Croissant")).toBeInTheDocument();
    expect(screen.queryByText("Sourdough Loaf")).not.toBeInTheDocument();
    expect(screen.getByText("1 pending")).toBeInTheDocument();
  });

  it("A student who completed every recipe is told nothing is pending", async () => {
    renderPage([
      { recipe_id: "r1", status: "completed", completed_at: "2026-06-10T00:00:00Z" },
      { recipe_id: "r2", status: "completed", completed_at: "2026-06-12T00:00:00Z" },
    ]);
    expect(await screen.findByText(/Nothing is pending/)).toBeInTheDocument();
    expect(screen.queryByText("Butter Croissant")).not.toBeInTheDocument();
  });
});
