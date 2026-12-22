import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface StudentDayRecipe {
  recipeId: string | null;
  title: string;
  timeSlot: string;
  status: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  studentName: string;
  dateLabel: string;
  recipes: StudentDayRecipe[];
}

type Line = { recipeId: string; name: string; unit: string; qty: number; notes: string | null };
const fmt = (n: number) => String(Number(n.toFixed(2)));

const statusBadge = (status: string) =>
  status === "attended" ? <Badge className="bg-green-600 hover:bg-green-600">Present</Badge>
  : status === "no_show" ? <Badge variant="destructive">Absent</Badge>
  : <Badge variant="outline" className="text-muted-foreground">Not marked</Badge>;

/** Everything one student is making on a day: each recipe on its own, plus one combined ingredient list. */
export const StudentDayRecipesDialog = ({ open, onClose, studentName, dateLabel, recipes }: Props) => {
  const recipeIds = Array.from(new Set(recipes.map((r) => r.recipeId).filter(Boolean))) as string[];

  const { data: lines, isLoading, isError } = useQuery({
    queryKey: ["chef-student-day-ingredients", [...recipeIds].sort()],
    enabled: open && recipeIds.length > 0,
    queryFn: async (): Promise<Line[]> => {
      const { data, error } = await supabase
        .from("recipe_ingredients")
        .select("id, recipe_id, quantity_per_student, unit, notes, inventory:inventory_id(name, unit)")
        .in("recipe_id", recipeIds)
        .order("id");
      if (error) throw error;
      return (data || []).map((ri: any) => ({
        recipeId: ri.recipe_id,
        name: ri.inventory?.name || "Ingredient",
        unit: ri.unit || ri.inventory?.unit || "",
        qty: Number(ri.quantity_per_student) || 0,
        notes: ri.notes,
      }));
    },
  });

  const combined = Object.values(
    (lines || []).reduce<Record<string, { name: string; unit: string; qty: number }>>((acc, l) => {
      const key = `${l.name}__${l.unit}`;
      acc[key] = acc[key] || { name: l.name, unit: l.unit, qty: 0 };
      acc[key].qty += l.qty;
      return acc;
    }, {})
  ).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{studentName}</DialogTitle>
          <DialogDescription>
            {recipes.length} recipe{recipes.length === 1 ? "" : "s"} scheduled on {dateLabel}
          </DialogDescription>
        </DialogHeader>

        {isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        {isError && <p className="text-sm text-destructive">Could not load the ingredients.</p>}

        <div className="space-y-4">
          {recipes.map((r, i) => {
            const own = (lines || []).filter((l) => l.recipeId === r.recipeId).sort((a, b) => a.name.localeCompare(b.name));
            return (
              <section key={`${r.recipeId}-${r.timeSlot}-${i}`} className="rounded-lg border p-3" aria-label={r.title}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <h4 className="font-semibold">{i + 1}. {r.title}</h4>
                    <p className="text-xs text-muted-foreground">{r.timeSlot}</p>
                  </div>
                  {statusBadge(r.status)}
                </div>
                {!r.recipeId ? (
                  <p className="text-sm text-muted-foreground">No recipe assigned yet.</p>
                ) : own.length === 0 && !isLoading ? (
                  <p className="text-sm text-muted-foreground">No ingredients are linked to this recipe yet.</p>
                ) : (
                  <ul className="text-sm divide-y">
                    {own.map((l, j) => (
                      <li key={j} className="flex justify-between gap-3 py-1">
                        <span>{l.name}{l.notes && <span className="text-xs text-muted-foreground"> ({l.notes})</span>}</span>
                        <span className="whitespace-nowrap font-medium">{fmt(l.qty)} {l.unit}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        {combined.length > 0 && (
          <section className="rounded-lg border border-primary/40 bg-primary/5 p-3" aria-label="Total ingredients for all recipes">
            <h4 className="font-semibold mb-2">Total ingredients for all {recipeIds.length} recipe{recipeIds.length === 1 ? "" : "s"}</h4>
            <ul className="text-sm divide-y">
              {combined.map((c) => (
                <li key={`${c.name}-${c.unit}`} className="flex justify-between gap-3 py-1">
                  <span>{c.name}</span>
                  <span className="whitespace-nowrap font-semibold">{fmt(c.qty)} {c.unit}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
};
