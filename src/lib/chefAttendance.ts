import { supabase } from "@/integrations/supabase/client";

/** Attendance is kept per recipe: key is `${bookingId}__${recipeId}`. */
export type RecipeMarks = { marks: Map<string, "present" | "absent">; bookings: Set<string> };

export async function fetchRecipeMarks(bookingIds: string[]): Promise<RecipeMarks> {
  const marks = new Map<string, "present" | "absent">();
  const bookings = new Set<string>();
  for (let i = 0; i < bookingIds.length; i += 100) {
    const { data, error } = await supabase
      .from("recipe_attendance")
      .select("booking_id, recipe_id, status")
      .in("booking_id", bookingIds.slice(i, i + 100));
    if (error) throw error;
    (data || []).forEach((r: any) => {
      marks.set(`${r.booking_id}__${r.recipe_id}`, r.status);
      bookings.add(r.booking_id);
    });
  }
  return { marks, bookings };
}

/**
 * Status of ONE recipe inside a booking: "attended", "no_show" or "confirmed" (not marked yet).
 * Bookings closed before recipe-wise attendance existed fall back to the booking's own status.
 */
export function recipeStatus(bookingStatus: string, bookingId: string, recipeId: string | null, m: RecipeMarks): string {
  if (!recipeId) return bookingStatus;
  const mark = m.marks.get(`${bookingId}__${recipeId}`);
  if (mark) return mark === "present" ? "attended" : "no_show";
  if (m.bookings.has(bookingId)) return "confirmed";
  return bookingStatus;
}
