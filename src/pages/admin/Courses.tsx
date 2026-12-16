import { useState } from "react";
import { Header } from "@/components/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Edit, Clock, Users, IndianRupee, Loader2, Trash2, ChefHat, Search, Archive, ArchiveRestore } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { ExportButton } from "@/components/ExportButton";
import { ImportButton } from "@/components/ImportButton";
import { useUserRoles } from "@/hooks/useUserRoles";
import { coursesImport } from "@/lib/importConfigs";
import { BakeryLoader } from "@/components/BakeryLoader";

const DAYS_OF_WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const Courses = () => {
  const queryClient = useQueryClient();
  const { data: roles } = useUserRoles();
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [editingCourse, setEditingCourse] = useState<any>(null);
  const [formData, setFormData] = useState({
    title: "",
    course_code: "",
    description: "",
    duration: "",
    duration_months: 0,
    duration_days: 0,
    level: "Beginner",
    base_fee: "",
    days_of_week: [] as string[],
  });
  const [selectedRecipeIds, setSelectedRecipeIds] = useState<string[]>([]);
  const [recipeSearchQuery, setRecipeSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const toggleCourseDay = (day: string) => {
    setFormData(prev => ({
      ...prev,
      days_of_week: prev.days_of_week.includes(day)
        ? prev.days_of_week.filter(d => d !== day)
        : [...prev.days_of_week, day],
    }));
  };

  const formatDuration = (months: number, days: number) => {
    const parts: string[] = [];
    if (months > 0) parts.push(`${months} month${months > 1 ? "s" : ""}`);
    if (days > 0) parts.push(`${days} day${days > 1 ? "s" : ""}`);
    return parts.join(" ") || "0 days";
  };

  const parseDuration = (val: string | null | undefined): { months: number; days: number } => {
    if (!val) return { months: 0, days: 0 };
    const m = /(\d+)\s*month/i.exec(val);
    const d = /(\d+)\s*day/i.exec(val);
    return { months: m ? parseInt(m[1]) : 0, days: d ? parseInt(d[1]) : 0 };
  };

  const toggleRecipe = (id: string) => {
    setSelectedRecipeIds((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  };



  // Ingredient count per recipe, shown in the recipe picker (paged: there are thousands of lines)
  const { data: recipeIngredientCounts } = useQuery({
    queryKey: ["recipe-ingredient-counts-for-course"],
    queryFn: async () => {
      const counts: Record<string, number> = {};
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase
          .from("recipe_ingredients")
          .select("id, recipe_id")
          .order("id")
          .range(from, from + 999);
        if (error) throw error;
        (data || []).forEach((r) => { counts[r.recipe_id] = (counts[r.recipe_id] || 0) + 1; });
        if (!data || data.length < 1000) break;
      }
      return counts;
    },
  });

  // Fetch all recipes for selection
  const { data: allRecipes } = useQuery({
    queryKey: ["all-recipes-for-course"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("id, title, difficulty, course_id, recipe_code")
        .order("recipe_code", { nullsFirst: false });

      if (error) throw error;
      return data;
    },
  });

  // Fetch courses with modules and batches
  const { data: courses, isLoading } = useQuery({
    queryKey: ["admin-courses"],
    queryFn: async () => {
      const { data: coursesData, error: coursesError } = await supabase
        .from("courses")
        .select("*")
        .order("created_at");

      if (coursesError) throw coursesError;

      // Fetch related data for each course
      const coursesWithRelations = await Promise.all(
        (coursesData || []).map(async (course) => {
          const [modulesResult, batchesResult, enrollmentsResult, recipesResult] = await Promise.all([
            supabase
              .from("modules")
              .select("*, recipes(*)")
              .eq("course_id", course.id)
              .order("order_index"),
            supabase
              .from("batches")
              .select("*")
              .eq("course_id", course.id),
            supabase
              .from("enrollments")
              .select("id")
              .eq("course_id", course.id)
              .eq("status", "active"),
            supabase
              .from("course_recipes")
              .select("recipe:recipes(id, title, difficulty, recipe_code)")
              .eq("course_id", course.id),
          ]);

          return {
            ...course,
            modules: modulesResult.data || [],
            batches: batchesResult.data || [],
            recipes: (recipesResult.data || [])
              .map((row: any) => row.recipe)
              .filter(Boolean),
            studentCount: enrollmentsResult.data?.length || 0,
          };
        })
      );

      return coursesWithRelations;
    },
  });

  const syncRecipesForCourse = async (courseId: string, recipeIds: string[]) => {
    // Read existing junction rows for this course
    const { data: existing, error: fetchErr } = await supabase
      .from("course_recipes")
      .select("recipe_id")
      .eq("course_id", courseId);
    if (fetchErr) throw fetchErr;
    const existingIds = (existing || []).map((r: any) => r.recipe_id);
    const toUnlink = existingIds.filter((id: string) => !recipeIds.includes(id));
    const toLink = recipeIds.filter((id) => !existingIds.includes(id));

    if (toUnlink.length > 0) {
      const { error } = await supabase
        .from("course_recipes")
        .delete()
        .eq("course_id", courseId)
        .in("recipe_id", toUnlink);
      if (error) throw error;
    }
    if (toLink.length > 0) {
      const { error } = await supabase
        .from("course_recipes")
        .insert(toLink.map((rid) => ({ course_id: courseId, recipe_id: rid })));
      if (error) throw error;
    }
  };

  const createCourseMutation = useMutation({
    mutationFn: async (data: typeof formData) => {
      const { data: newCourse, error } = await supabase.from("courses").insert({
        title: data.title,
        course_code: data.course_code || null,
        description: data.description,
        duration: data.duration,
        level: data.level,
        base_fee: parseFloat(data.base_fee),
        days_of_week: data.days_of_week,
      } as any).select().single();

      if (error) throw error;

      if (selectedRecipeIds.length > 0) {
        await syncRecipesForCourse(newCourse.id, selectedRecipeIds);
      }

      return newCourse;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-courses"] });
      queryClient.invalidateQueries({ queryKey: ["all-recipes-for-course"] });
      toast({ title: "Course created successfully" });
      setIsAddDialogOpen(false);
      resetForm();
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const updateCourseMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: typeof formData }) => {
      const { error } = await supabase
        .from("courses")
        .update({
          title: data.title,
          course_code: data.course_code || null,
          description: data.description,
          duration: data.duration,
          level: data.level,
          base_fee: parseFloat(data.base_fee),
          days_of_week: data.days_of_week,
        } as any)
        .eq("id", id);
      if (error) throw error;

      await syncRecipesForCourse(id, selectedRecipeIds);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-courses"] });
      queryClient.invalidateQueries({ queryKey: ["all-recipes-for-course"] });
      toast({ title: "Course updated successfully" });
      setEditingCourse(null);
      resetForm();
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });
  const deleteCourseMutation = useMutation({
    mutationFn: async (id: string) => {
      // Pre-check dependent records so we can show a friendly message
      const sb = supabase as any;
      const [payments, enrollments, batches, leads, certs, advance] = await Promise.all([
        sb.from("payments").select("id", { count: "exact", head: true }).eq("course_id", id),
        sb.from("enrollments").select("id", { count: "exact", head: true }).eq("course_id", id),
        sb.from("batches").select("id", { count: "exact", head: true }).eq("course_id", id),
        sb.from("leads").select("id", { count: "exact", head: true }).eq("course_id", id),
        sb.from("certificates").select("id", { count: "exact", head: true }).eq("course_id", id),
        sb.from("advance_payments").select("id", { count: "exact", head: true }).eq("course_id", id),
      ]);

      const blockers: string[] = [];
      if ((advance.count || 0) > 0) blockers.push(`${advance.count} registration payment(s)`);
      if ((payments.count || 0) > 0) blockers.push(`${payments.count} payment record(s)`);
      if ((enrollments.count || 0) > 0) blockers.push(`${enrollments.count} enrollment(s)`);
      if ((certs.count || 0) > 0) blockers.push(`${certs.count} certificate(s)`);
      if ((batches.count || 0) > 0) blockers.push(`${batches.count} batch(es)`);
      if ((leads.count || 0) > 0) blockers.push(`${leads.count} lead(s)`);

      if (blockers.length > 0) {
        throw new Error(
          `This course has ${blockers.join(", ")} linked to it. To preserve historical records, deletion is blocked. Please archive or reassign these first, then try again.`
        );
      }

      const { error } = await supabase.from("courses").delete().eq("id", id);
      if (error) {
        if ((error as any).code === "23503") {
          throw new Error(
            "This course is still referenced by other records (payments, enrollments, batches, leads, or certificates) and cannot be deleted. Please archive or reassign those records first."
          );
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-courses"] });
      toast({ title: "Course deleted successfully" });
    },
    onError: (error: Error) => {
      toast({ title: "Cannot delete course", description: error.message, variant: "destructive" });
    },
  });

  const archiveCourseMutation = useMutation({
    mutationFn: async ({ id, archive }: { id: string; archive: boolean }) => {
      const { data: userData } = await supabase.auth.getUser();
      const { error } = await (supabase as any)
        .from("courses")
        .update({
          is_archived: archive,
          archived_at: archive ? new Date().toISOString() : null,
          archived_by: archive ? userData?.user?.id ?? null : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id);
      if (error) throw error;

      // Archiving a course also archives its batches (and closes booking)
      const { error: batchError } = await (supabase as any)
        .from("batches")
        .update({
          is_archived: archive,
          archived_at: archive ? new Date().toISOString() : null,
          archived_by: archive ? userData?.user?.id ?? null : null,
          booking_enabled: archive ? false : true,
          updated_at: new Date().toISOString(),
        })
        .eq("course_id", id);
      if (batchError) throw batchError;
    },
    onSuccess: (_, { archive }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-courses"] });
      queryClient.invalidateQueries({ queryKey: ["admin-batches"] });
      toast({
        title: archive ? "Course archived" : "Course restored",
        description: archive
          ? "The course and its batches are hidden from active lists. Existing records are untouched."
          : "The course and its batches are active again.",
      });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({
      title: "",
      course_code: "",
      description: "",
      duration: "",
      duration_months: 0,
      duration_days: 0,
      level: "Beginner",
      base_fee: "",
      days_of_week: [],
    });
    setSelectedRecipeIds([]);
    setRecipeSearchQuery("");
  };

  const handleEdit = (course: any) => {
    setEditingCourse(course);
    const parsed = parseDuration(course.duration);
    setFormData({
      title: course.title,
      course_code: course.course_code || "",
      description: course.description,
      duration: course.duration,
      duration_months: parsed.months,
      duration_days: parsed.days,
      level: course.level,
      base_fee: course.base_fee.toString(),
      days_of_week: Array.isArray(course.days_of_week) ? course.days_of_week : [],
    });
    setSelectedRecipeIds((course.recipes || []).map((r: any) => r.id));
    setRecipeSearchQuery("");
  };


  const validateForm = (): string | null => {
    const title = formData.title.trim();
    const duration = formData.duration.trim();
    const fee = parseFloat(formData.base_fee);

    if (!title) return "Course title is required";
    if (!duration) return "Course duration is required";
    if (!formData.base_fee || Number.isNaN(fee) || fee <= 0) return "Course fee must be a positive number";
    return null;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const error = validateForm();
    if (error) {
      toast({ title: "Please fix the form", description: error, variant: "destructive" });
      return;
    }
    const cleaned = {
      ...formData,
      title: formData.title.trim(),
      course_code: formData.course_code.trim().toUpperCase(),
      description: formData.description.trim(),
      duration: formData.duration.trim(),
    };
    if (editingCourse) {
      updateCourseMutation.mutate({ id: editingCourse.id, data: cleaned });
    } else {
      createCourseMutation.mutate(cleaned);
    }
  };

  const activeCourses = (courses || []).filter((c: any) => !c.is_archived);
  const archivedCourses = (courses || []).filter((c: any) => !!c.is_archived);
  const visibleCourses = showArchived ? archivedCourses : activeCourses;

  // Stats calculation
  const stats = {
    totalCourses: activeCourses.length,
    totalStudents: activeCourses.reduce((acc, c) => acc + c.studentCount, 0),
    activeBatches: activeCourses.reduce((acc, c) => acc + c.batches.length, 0),
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header role="admin" userName="Admin" />
        <div className="flex items-center justify-center h-96">
          <BakeryLoader />
        </div>
      </div>
    );
  }


  const courseFormJSX = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="course-title">Course Title</Label>
          <Input
            id="course-title"
            value={formData.title}
            onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
            placeholder="e.g., Basic Baking Fundamentals"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="course-code">Course Code</Label>
          <Input
            id="course-code"
            value={formData.course_code}
            onChange={(e) => setFormData(prev => ({ ...prev, course_code: e.target.value }))}
            placeholder="e.g., BK-101"
            maxLength={20}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label>Duration</Label>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={String(formData.duration_months)}
              onValueChange={(v) => {
                const months = parseInt(v);
                setFormData(prev => ({
                  ...prev,
                  duration_months: months,
                  duration: formatDuration(months, prev.duration_days),
                }));
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Months" />
              </SelectTrigger>
              <SelectContent className="bg-popover">
                {Array.from({ length: 13 }, (_, i) => i).map((m) => (
                  <SelectItem key={`m-${m}`} value={String(m)}>
                    {m} month{m === 1 ? "" : "s"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={String(formData.duration_days)}
              onValueChange={(v) => {
                const days = parseInt(v);
                setFormData(prev => ({
                  ...prev,
                  duration_days: days,
                  duration: formatDuration(prev.duration_months, days),
                }));
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Days" />
              </SelectTrigger>
              <SelectContent className="bg-popover">
                {Array.from({ length: 31 }, (_, i) => i).map((d) => (
                  <SelectItem key={`d-${d}`} value={String(d)}>
                    {d} day{d === 1 ? "" : "s"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">Total: {formatDuration(formData.duration_months, formData.duration_days)}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="course-base-fee">Base Fee (₹)</Label>
          <Input
            id="course-base-fee"
            type="number"
            value={formData.base_fee}
            onChange={(e) => setFormData(prev => ({ ...prev, base_fee: e.target.value }))}
            placeholder="e.g., 15000"
            required
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="course-level">Level</Label>
        <Select value={formData.level} onValueChange={(v) => setFormData(prev => ({ ...prev, level: v }))}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-popover">
            <SelectItem value="Beginner">Beginner</SelectItem>
            <SelectItem value="Intermediate">Intermediate</SelectItem>
            <SelectItem value="Advanced">Advanced</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <Label>Course Days of the Week</Label>
        <p className="text-xs text-muted-foreground">
          Select the days this course runs. Batches and bookings will be restricted to these days.
        </p>
        <div className="flex flex-wrap gap-2">
          {DAYS_OF_WEEK.map((day) => {
            const active = formData.days_of_week.includes(day);
            return (
              <Button
                key={day}
                type="button"
                variant={active ? "default" : "outline"}
                size="sm"
                onClick={() => toggleCourseDay(day)}
                className="min-w-[60px]"
              >
                {day}
              </Button>
            );
          })}
        </div>
      </div>







      <div className="space-y-2">
        <Label>Select Recipes for this Course</Label>
        <p className="text-xs text-muted-foreground">
          Choose recipes to link. A recipe can be linked to multiple courses.
        </p>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search by recipe name or code..."
            value={recipeSearchQuery}
            onChange={(e) => setRecipeSearchQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        <ScrollArea className="h-64 rounded-md border p-2">
          <div className="space-y-1">
            {(allRecipes || [])
              .filter((r: any) => {
                const q = recipeSearchQuery.toLowerCase();
                return (
                  (r.recipe_code || "").toLowerCase().includes(q) ||
                  r.title.toLowerCase().includes(q)
                );
              })
              .map((recipe: any) => {
                const isSelected = selectedRecipeIds.includes(recipe.id);
                return (
                  <label
                    key={recipe.id}
                    className="flex items-center gap-2 rounded p-2 hover:bg-muted cursor-pointer"
                  >
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => toggleRecipe(recipe.id)}
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium break-words">{recipe.title}</span>
                      <span className="block text-xs text-muted-foreground font-mono">
                        {recipe.recipe_code || "No code"}
                        {recipeIngredientCounts?.[recipe.id] !== undefined && (
                          <span className="font-sans"> · {recipeIngredientCounts[recipe.id]} ingredient{recipeIngredientCounts[recipe.id] === 1 ? "" : "s"}</span>
                        )}
                      </span>
                    </span>
                    {recipe.difficulty && (
                      <Badge variant="outline" className="text-xs">
                        {recipe.difficulty}
                      </Badge>
                    )}
                  </label>
                );
              })}
            {(!allRecipes || allRecipes.length === 0) && (
              <p className="text-sm text-muted-foreground p-2">No recipes available.</p>
            )}
          </div>
        </ScrollArea>
        <p className="text-xs text-muted-foreground">{selectedRecipeIds.length} recipe{selectedRecipeIds.length === 1 ? "" : "s"} selected</p>
        {selectedRecipeIds.length > 0 && (
          <div className="flex flex-wrap gap-1 pt-1 max-h-32 overflow-y-auto">
            {selectedRecipeIds.map((id) => {
              const r = allRecipes?.find((x) => x.id === id);
              if (!r) return null;
              return (
                <Badge key={id} variant="secondary" className="gap-1">
                  {r.recipe_code ? `${r.recipe_code} · ` : ""}{r.title}
                  <button
                    type="button"
                    onClick={() => toggleRecipe(id)}
                    className="ml-1 text-xs hover:text-destructive"
                  >
                    ×
                  </button>
                </Badge>
              );
            })}
          </div>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={createCourseMutation.isPending || updateCourseMutation.isPending}>
        {createCourseMutation.isPending || updateCourseMutation.isPending ? (
          <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Saving...</>
        ) : editingCourse ? (
          "Update Course"
        ) : (
          "Create Course"
        )}
      </Button>
    </form>
  );

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" userName="Admin" />
      
      <main className="container mx-auto px-4 py-8">
        <div className="mb-8 flex justify-between items-center">
          <div>
            <p className="text-muted-foreground">Create and manage course curriculum, modules, and pricing</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-md border overflow-hidden">
              <Button
                variant={showArchived ? "ghost" : "secondary"}
                size="sm"
                className="rounded-none"
                onClick={() => setShowArchived(false)}
              >
                Active ({activeCourses.length})
              </Button>
              <Button
                variant={showArchived ? "secondary" : "ghost"}
                size="sm"
                className="rounded-none gap-2"
                onClick={() => setShowArchived(true)}
              >
                <Archive className="h-4 w-4" />
                Archived ({archivedCourses.length})
              </Button>
            </div>
            {roles?.isSuperAdmin && (
              <ExportButton
                filename="courses"
                data={(courses || []).map((c: any) => ({
                  title: c.title,
                  course_code: c.course_code ?? "",
                  duration: c.duration,
                  level: c.level,
                  base_fee: c.base_fee,
                  days_of_week: (c.days_of_week || []).join("|"),
                  description: c.description ?? "",
                }))}
              />
            )}
            {roles?.isAdmin && (
              <ImportButton
                table="courses"
                label="Import Courses"
                templateColumns={coursesImport.templateColumns}
                requiredColumns={coursesImport.requiredColumns}
                buildPayload={coursesImport.buildPayload}
                  validateRow={coursesImport.validateRow}
                  templateSample={coursesImport.templateSample}
                  templateHint={coursesImport.templateHint}
                  insertRows={coursesImport.insertRows}
                invalidateKeys={[["courses"], ["admin-courses"], ["all-recipes-for-course"]]}
              />
            )}
            <Dialog open={isAddDialogOpen} onOpenChange={(open) => { setIsAddDialogOpen(open); if (!open) resetForm(); }}>
              <DialogTrigger asChild>
                <Button className="gap-2" onClick={resetForm}>
                  <Plus className="h-4 w-4" />
                  Add New Course
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Create New Course</DialogTitle>
                </DialogHeader>
                {courseFormJSX}
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div className="space-y-6">
          {visibleCourses.map((course: any, index: number) => (

            <Card key={course.id} className={`p-6 ${course.is_archived ? "opacity-75 border-dashed" : ""}`}>
              <div className="flex justify-between items-start mb-4">
                <div>
                  <div className="flex items-center gap-3 mb-2">
                    <Badge className="text-lg px-3 py-1">Course {String.fromCharCode(65 + index)}</Badge>
                    <h2 className="text-2xl font-bold text-foreground">{course.title}</h2>
                    {course.is_archived && (
                      <Badge variant="outline" className="gap-1">
                        <Archive className="h-3 w-3" />
                        Archived
                      </Badge>
                    )}
                  </div>
                  <p className="text-muted-foreground mb-3">{course.description}</p>
                  <div className="flex gap-6 text-sm text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4" />
                      {course.duration}
                    </div>
                    <div className="flex items-center gap-2">
                      <IndianRupee className="h-4 w-4" />
                      ₹{course.base_fee.toLocaleString()}
                    </div>
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4" />
                      {course.studentCount} enrolled
                    </div>
                    <Badge variant="outline">{course.level}</Badge>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Dialog open={editingCourse?.id === course.id} onOpenChange={(open) => { if (!open) { setEditingCourse(null); resetForm(); } }}>
                    <DialogTrigger asChild>
                      <Button variant="outline" className="gap-2" onClick={() => handleEdit(course)}>
                        <Edit className="h-4 w-4" />
                        Edit
                      </Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader>
                        <DialogTitle>Edit Course</DialogTitle>
                      </DialogHeader>
                      {courseFormJSX}
                    </DialogContent>
                  </Dialog>
                  <Button
                    variant="outline"
                    className="gap-2"
                    disabled={archiveCourseMutation.isPending}
                    onClick={() => {
                      const archive = !course.is_archived;
                      if (
                        confirm(
                          archive
                            ? "Archive this course? It will be hidden from active lists and its batches will stop accepting bookings. Existing student records stay intact."
                            : "Restore this course and its batches?"
                        )
                      ) {
                        archiveCourseMutation.mutate({ id: course.id, archive });
                      }
                    }}
                  >
                    {course.is_archived ? (
                      <><ArchiveRestore className="h-4 w-4" />Restore</>
                    ) : (
                      <><Archive className="h-4 w-4" />Archive</>
                    )}
                  </Button>
                  <Button
                    variant="destructive"
                    size="icon"
                    onClick={() => {
                      if (confirm("Are you sure you want to delete this course?")) {
                        deleteCourseMutation.mutate(course.id);
                      }
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {course.batches.length > 0 && (
                <div className="mb-4">
                  <h3 className="font-semibold mb-2">Available Batches</h3>
                  <div className="flex flex-wrap gap-2">
                    {course.batches.map((batch: any) => (
                      <Badge key={batch.id} variant="outline">
                        {batch.batch_name} ({batch.time_slot}) - {batch.available_seats}/{batch.total_seats} seats
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Linked Recipes Section */}
              {course.recipes && course.recipes.length > 0 && (
                <div className="mb-4">
                  <h3 className="font-semibold mb-2 flex items-center gap-2">
                    <ChefHat className="h-4 w-4 text-primary" />
                    Linked Recipes ({course.recipes.length})
                  </h3>
                  <div className="max-h-56 overflow-y-auto rounded-md border divide-y">
                    {course.recipes.map((recipe: any, i: number) => (
                      <div key={recipe.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                        <span className="w-7 shrink-0 text-xs text-muted-foreground">{i + 1}.</span>
                        <span className="w-24 shrink-0 font-mono text-xs text-muted-foreground truncate">{recipe.recipe_code || "No code"}</span>
                        <span className="flex-1 min-w-0 break-words">{recipe.title}</span>
                        {recipe.difficulty && <Badge variant="outline" className="text-xs shrink-0">{recipe.difficulty}</Badge>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {course.modules.length > 0 && (
                <Accordion type="single" collapsible className="w-full">
                  <AccordionItem value="modules">
                    <AccordionTrigger className="text-lg font-semibold">
                      Course Modules & Recipes ({course.modules.length} modules)
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="space-y-4 pt-4">
                        {course.modules.map((module: any) => (
                          <div key={module.id} className="border-l-2 border-primary pl-4">
                            <h4 className="font-semibold text-foreground mb-2">{module.title}</h4>
                            {module.description && (
                              <p className="text-sm text-muted-foreground mb-2">{module.description}</p>
                            )}
                            <div className="flex flex-wrap gap-2">
                              {module.recipes?.map((recipe: any) => (
                                <Badge key={recipe.id} variant="secondary">
                                  {recipe.title}
                                </Badge>
                              ))}
                              {(!module.recipes || module.recipes.length === 0) && (
                                <span className="text-sm text-muted-foreground">No recipes added yet</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              )}

              {course.modules.length === 0 && (
                <p className="text-muted-foreground text-sm">No modules added to this course yet.</p>
              )}
            </Card>
          ))}

          {(!courses || courses.length === 0) && (
            <Card className="p-8 text-center">
              <p className="text-muted-foreground">No courses created yet. Click "Add New Course" to get started.</p>
            </Card>
          )}
        </div>

        <Card className="p-6 mt-6">
          <h2 className="text-xl font-bold mb-4">Course Statistics</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="border-l-4 border-blue-500 pl-4">
              <div className="text-sm text-muted-foreground">Total Courses</div>
              <div className="text-2xl font-bold">{stats.totalCourses}</div>
            </div>
            <div className="border-l-4 border-green-500 pl-4">
              <div className="text-sm text-muted-foreground">Total Students</div>
              <div className="text-2xl font-bold">{stats.totalStudents}</div>
            </div>
            <div className="border-l-4 border-purple-500 pl-4">
              <div className="text-sm text-muted-foreground">Active Batches</div>
              <div className="text-2xl font-bold">{stats.activeBatches}</div>
            </div>
          </div>
        </Card>
      </main>
    </div>
  );
};

export default Courses;
