import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchRecipesForCourse } from "@/lib/courseRecipes";
import { toast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props {
  open: boolean;
  onClose: () => void;
  studentId: string;
  studentName: string;
  courseId: string;
  courseTitle: string;
}

/** Lets an admin tick the recipes a student has already finished, so only the rest stay pending for them. */
export const RecipeCompletionDialog = ({ open, onClose, studentId, studentName, courseId, courseTitle }: Props) => {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const { data, isLoading, isError } = useQuery({
    queryKey: ["admin-recipe-completion", studentId, courseId],
    enabled: open && !!studentId && !!courseId,
    queryFn: async () => {
      const recipes = await fetchRecipesForCourse(courseId);
      const { data: progress, error } = await supabase
        .from("student_recipe_progress")
        .select("recipe_id, status, marked_by")
        .eq("student_id", studentId)
        .eq("status", "completed");
      if (error) throw error;
      return {
        recipes: recipes as { id: string; title: string; recipe_code?: string | null }[],
        completed: new Map((progress || []).map((p: any) => [p.recipe_id as string, !!p.marked_by])),
      };
    },
  });

  useEffect(() => {
    if (data) setChecked(new Set(data.recipes.filter((r) => data.completed.has(r.id)).map((r) => r.id)));
  }, [data]);
  useEffect(() => { if (!open) setSearch(""); }, [open]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.recipes || [])
      .map((r, i) => ({ ...r, no: i + 1 }))
      .filter((r) => !q || r.title.toLowerCase().includes(q) || (r.recipe_code || "").toLowerCase().includes(q));
  }, [data, search]);

  const toComplete = (data?.recipes || []).filter((r) => checked.has(r.id) && !data!.completed.has(r.id)).map((r) => r.id);
  const toReopen = (data?.recipes || []).filter((r) => !checked.has(r.id) && data!.completed.has(r.id)).map((r) => r.id);
  const changes = toComplete.length + toReopen.length;

  const save = useMutation({
    mutationFn: async () => {
      if (toComplete.length) {
        const { error } = await supabase.rpc("admin_set_recipe_completion", { p_student_id: studentId, p_recipe_ids: toComplete, p_completed: true });
        if (error) throw error;
      }
      if (toReopen.length) {
        const { error } = await supabase.rpc("admin_set_recipe_completion", { p_student_id: studentId, p_recipe_ids: toReopen, p_completed: false });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-recipe-completion", studentId] });
      toast({
        title: "Recipes updated",
        description: `${toComplete.length} marked completed${toReopen.length ? `, ${toReopen.length} set back to pending` : ""} for ${studentName}.`,
      });
      onClose();
    },
    onError: (e: Error) => toast({ title: "Could not save", description: e.message, variant: "destructive" }),
  });

  const toggle = (id: string, on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(id); else next.delete(id);
      return next;
    });

  const setAllVisible = (on: boolean) =>
    setChecked((prev) => {
      const next = new Set(prev);
      visible.forEach((r) => (on ? next.add(r.id) : next.delete(r.id)));
      return next;
    });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Completed recipes: {studentName}</DialogTitle>
          <DialogDescription>
            {courseTitle}. Tick every recipe this student has already completed. Ticked recipes are locked as Completed and the
            student sees only the remaining ones as pending.
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : isError ? (
          <p className="text-sm text-destructive">Could not load the recipes for this course.</p>
        ) : (
          <>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input className="pl-9" placeholder="Search recipe name or code" maxLength={100} value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Button variant="outline" size="sm" onClick={() => setAllVisible(true)}>Select all</Button>
              <Button variant="outline" size="sm" onClick={() => setAllVisible(false)}>Clear all</Button>
            </div>
            <p className="text-sm text-muted-foreground">
              {checked.size} of {data?.recipes.length || 0} completed · {(data?.recipes.length || 0) - checked.size} pending
            </p>
            <div className="flex-1 min-h-0 overflow-y-auto rounded-md border divide-y">
              {visible.map((r) => {
                const wasDone = data!.completed.has(r.id);
                const byHand = data!.completed.get(r.id);
                return (
                  <label key={r.id} className="flex items-center gap-3 p-3 cursor-pointer hover:bg-accent/40">
                    <Checkbox checked={checked.has(r.id)} onCheckedChange={(v) => toggle(r.id, v === true)} aria-label={r.title} />
                    <span className="text-xs font-mono text-muted-foreground w-7">{r.no}.</span>
                    <span className="flex-1 text-sm">
                      {r.title}
                      {r.recipe_code && <span className="ml-2 text-xs text-muted-foreground">{r.recipe_code}</span>}
                    </span>
                    {wasDone && (
                      <Badge variant="secondary" className="text-xs">{byHand ? "Marked by admin" : "Completed in class"}</Badge>
                    )}
                  </label>
                );
              })}
              {visible.length === 0 && (
                <p className="p-6 text-center text-sm text-muted-foreground">
                  {data?.recipes.length ? "No recipe matches your search." : "No recipes are linked to this course yet."}
                </p>
              )}
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending || changes === 0}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Save{changes > 0 ? ` (${changes} change${changes === 1 ? "" : "s"})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
