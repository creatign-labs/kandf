import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

interface Props {
  recipeId: string | null;
  studentCount: number;
}

const fmt = (n: number) => String(Number(n.toFixed(2)));

/** Full ingredient list for one recipe: quantity per student and the total for the class. No stock or cost info. */
export const RecipeIngredientsList = ({ recipeId, studentCount }: Props) => {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["chef-recipe-ingredients", recipeId],
    enabled: !!recipeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipe_ingredients")
        .select("id, quantity_per_student, unit, notes, inventory:inventory_id(name, unit)")
        .eq("recipe_id", recipeId)
        .order("id");
      if (error) throw error;
      return (data || [])
        .map((ri: any) => ({
          id: ri.id as string,
          name: (ri.inventory?.name as string) || "Ingredient",
          unit: (ri.unit || ri.inventory?.unit || "") as string,
          perStudent: Number(ri.quantity_per_student) || 0,
          notes: ri.notes as string | null,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });

  if (!recipeId) return <p className="text-sm text-muted-foreground">No recipe assigned yet.</p>;
  if (isLoading) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  if (isError) return <p className="text-sm text-destructive">Could not load the ingredients.</p>;
  if (!data || data.length === 0) {
    return <p className="text-sm text-muted-foreground">No ingredients are linked to this recipe yet.</p>;
  }

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 font-medium">Ingredient</th>
            <th className="px-3 py-2 font-medium text-right whitespace-nowrap">Per student</th>
            <th className="px-3 py-2 font-medium text-right whitespace-nowrap">
              Total for {studentCount} student{studentCount === 1 ? "" : "s"}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {data.map((ing) => (
            <tr key={ing.id}>
              <td className="px-3 py-2">
                {ing.name}
                {ing.notes && <span className="block text-xs text-muted-foreground">{ing.notes}</span>}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap">{fmt(ing.perStudent)} {ing.unit}</td>
              <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                {fmt(ing.perStudent * studentCount)} {ing.unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
