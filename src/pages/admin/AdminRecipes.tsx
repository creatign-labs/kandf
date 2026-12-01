import { useEffect, useMemo, useState } from "react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { Search, ChefHat, Clock, Loader2, Package, Plus, Trash2, Youtube, IndianRupee, Copy, Check } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { VideoPlayer } from "@/components/VideoPlayer";
import { Link } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ExportButton } from "@/components/ExportButton";
import { ImportButton } from "@/components/ImportButton";
import { useUserRoles } from "@/hooks/useUserRoles";
import { recipesImport } from "@/lib/importConfigs";
import { getDetailedErrorMessage } from "@/lib/errors";
import { BakeryLoader } from "@/components/BakeryLoader";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const AdminRecipes = () => {
  const queryClient = useQueryClient();
  const { data: roles } = useUserRoles();
  const queryClientDel = useQueryClient();
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const deleteRecipesMutation = useMutation({
    mutationFn: async (ids: string[] | null) => {
      const { data, error } = await supabase.rpc("admin_delete_recipes", { p_recipe_ids: ids as any });
      if (error) throw new Error(await getDetailedErrorMessage(error));
      return data as number;
    },
    onSuccess: (count) => {
      toast({ title: "Deleted", description: `${count} recipe(s) deleted.` });
      ["admin-recipes", "recipes", "recipe-ingredient-counts", "chef-recipes"].forEach((k) =>
        queryClientDel.invalidateQueries({ queryKey: [k] })
      );
      setDeleteTarget(null);
      setConfirmDeleteAll(false);
    },
    onError: (e: Error) => toast({ title: "Could not delete", description: e.message, variant: "destructive" }),
  });
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  const [courseFilter, setCourseFilter] = useState("all");
  const [selectedRecipe, setSelectedRecipe] = useState<any>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopyCode = async (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      toast({ title: "Copied", description: `Recipe code "${code}" copied to clipboard.` });
      setTimeout(() => setCopiedCode((c) => (c === code ? null : c)), 1500);
    } catch {
      toast({ title: "Copy failed", description: "Could not access clipboard.", variant: "destructive" });
    }
  };
  const [formData, setFormData] = useState({
    title: "",
    recipe_code: "",
    video_url: "",
    cost: "",
  });
  const [openIngredientPopover, setOpenIngredientPopover] = useState<number | null>(null);
  const [selectedIngredients, setSelectedIngredients] = useState<
    { inventory_id: string; quantity_per_student: number; unit: string }[]
  >([]);

  const { data: recipes, isLoading } = useQuery({
    queryKey: ["admin-recipes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("recipes")
        .select("*, course_recipes(courses(id, title)), modules(id, title), recipe_ingredients(id, quantity_per_student, unit, notes, inventory(name, unit))")
        .order("title");
      if (error) throw error;
      return data;
    },
  });

  const { data: courses } = useQuery({
    queryKey: ["courses-list"],
    queryFn: async () => {
      const { data, error } = await supabase.from("courses").select("id, title").order("title");
      if (error) throw error;
      return data;
    },
  });

  const { data: inventoryItems } = useQuery({
    queryKey: ["inventory-items-for-recipe"],
    queryFn: async () => {
      const { data, error } = await supabase.from("inventory").select("id, name, unit").order("name");
      if (error) throw error;
      return data;
    },
  });

  const { data: ingredientUsage } = useQuery({
    queryKey: ["ingredient-usage-counts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("recipe_ingredients").select("inventory_id");
      if (error) throw error;
      const counts: Record<string, number> = {};
      (data || []).forEach((r: any) => {
        if (r.inventory_id) counts[r.inventory_id] = (counts[r.inventory_id] || 0) + 1;
      });
      return counts;
    },
  });

  const sortedInventoryItems = useMemo(() => {
    if (!inventoryItems) return [];
    const counts = ingredientUsage || {};
    return [...inventoryItems].sort((a, b) => {
      const diff = (counts[b.id] || 0) - (counts[a.id] || 0);
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }, [inventoryItems, ingredientUsage]);

  const ingredientCounts: Record<string, number> = Object.fromEntries(
    (recipes || []).map((r: any) => [r.id, (r.recipe_ingredients || []).length])
  );

  const createRecipeMutation = useMutation({
    mutationFn: async () => {
      const code = formData.recipe_code.trim();
      const { data: newRecipe, error } = await supabase
        .from("recipes")
        .insert({
          title: formData.title,
          recipe_code: code || null,
          video_url: formData.video_url || null,
          cost: formData.cost === "" ? null : Number(formData.cost),
        } as any)
        .select()
        .single();
      if (error) {
        if ((error as any).code === "23505" || /duplicate key|recipes_recipe_code_unique/i.test(error.message)) {
          throw new Error(`Recipe code "${code}" is already in use. Please enter a unique code.`);
        }
        throw error;
      }

      // Add ingredients
      if (selectedIngredients.length > 0 && newRecipe) {
        const { error: ingError } = await supabase.from("recipe_ingredients").insert(
          selectedIngredients.map((ing) => ({
            recipe_id: newRecipe.id,
            inventory_id: ing.inventory_id,
            quantity_per_student: ing.quantity_per_student,
            unit: ing.unit || null,
          }))
        );
        if (ingError) throw ingError;
      }
      return newRecipe;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-recipes"] });
      queryClient.invalidateQueries({ queryKey: ["recipe-ingredient-counts"] });
      toast({ title: "Recipe created successfully" });
      setIsAddDialogOpen(false);
      resetForm();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const resetForm = () => {
    setFormData({
      title: "", recipe_code: "", video_url: "", cost: "",
    });
    setSelectedIngredients([]);
  };

  const addIngredient = () => {
    setSelectedIngredients([...selectedIngredients, { inventory_id: "", quantity_per_student: 0, unit: "g" }]);
  };

  const updateIngredient = (index: number, field: string, value: any) => {
    setSelectedIngredients((prev) =>
      prev.map((ing, i) => (i === index ? { ...ing, [field]: value } : ing))
    );
  };

  const removeIngredient = (index: number) => {
    setSelectedIngredients((prev) => prev.filter((_, i) => i !== index));
  };

  const validateCost = (raw: string): string | null => {
    if (raw === "" || raw == null) return null; // optional
    if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
      return "Enter a valid amount with up to 2 decimal places (e.g., 250 or 99.50)";
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) return "Enter a valid number";
    if (n < 0) return "Cost cannot be negative";
    if (n > 1_000_000) return "Cost must be ₹10,00,000 or less";
    return null;
  };
  const costError = validateCost(formData.cost);

  const normalizeCode = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const recipeCodeError: string | null = (() => {
    const raw = formData.recipe_code.trim();
    if (!raw) return null;
    if (raw.length > 20) return "Recipe code must be 20 characters or less";
    const target = normalizeCode(raw);
    const dup = recipes?.find((r: any) => r.recipe_code && normalizeCode(r.recipe_code) === target);
    if (dup) return `Recipe code "${raw}" is already used by "${dup.title}". Please enter a unique code.`;
    return null;
  })();

  const formatINR = (val: number | null | undefined) => {
    if (val == null) return null;
    return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(val));
  };

  const normalize = (s: string) => s.toLowerCase().replace(/[\s-]+/g, "");
  const filteredRecipes = recipes?.filter((recipe) => {
    const q = searchQuery.toLowerCase();
    const qNorm = normalize(searchQuery);
    const code = (recipe as any).recipe_code as string | null | undefined;
    const matchesSearch =
      q === "" ||
      recipe.title.toLowerCase().includes(q) ||
      recipe.description?.toLowerCase().includes(q) ||
      (code && (code.toLowerCase().includes(q) || normalize(code).includes(qNorm)));
    const linkedCourseIds = ((recipe as any).course_recipes || [])
      .map((cr: any) => cr.courses?.id)
      .filter(Boolean);
    const matchesCourse = courseFilter === "all" || linkedCourseIds.includes(courseFilter);
    return matchesSearch && matchesCourse;
  });

  const getDifficultyColor = (difficulty: string | null) => {
    switch (difficulty?.toLowerCase()) {
      case "easy": return "bg-green-500";
      case "medium": return "bg-yellow-500";
      case "hard": return "bg-red-500";
      default: return "bg-muted";
    }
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

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" userName="Admin" />

      <main className="container mx-auto px-4 py-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-4xl font-bold text-foreground mb-2">Recipe Library</h1>
            <p className="text-muted-foreground">Manage all recipes and their ingredients</p>
          </div>
          <div className="flex gap-2 flex-wrap justify-end">
            <Button
              variant="destructive"
              className="gap-2"
              disabled={!recipes?.length || deleteRecipesMutation.isPending}
              onClick={() => setConfirmDeleteAll(true)}
            >
              <Trash2 className="h-4 w-4" /> Delete All
            </Button>
            {(
              <ExportButton
                filename="all-recipes"
                label="Download All Recipes"
                columns={[
                  { key: "Recipe Title", label: "Recipe Title" },
                  { key: "Recipe Code", label: "Recipe Code" },
                  { key: "YouTube Video URL", label: "YouTube Video URL" },
                  { key: "Ingredient Name", label: "Ingredient Name" },
                  { key: "Quantity per Student", label: "Quantity per Student" },
                  { key: "Unit", label: "Unit" },
                ]}
                data={(recipes || []).flatMap((r: any) => {
                  const ings = (r.recipe_ingredients || []).map((ri: any) => ({ ...ri, inventory: ri.inventory }));
                  const base = {
                    "Recipe Title": r.title,
                    "Recipe Code": r.recipe_code ?? "",
                    "YouTube Video URL": r.video_url ?? "",
                  };
                  if (ings.length === 0) {
                    return [{ ...base, "Ingredient Name": "", "Quantity per Student": "", "Unit": "" }];
                  }
                  return ings.map((ri: any) => ({
                    ...base,
                    "Ingredient Name": ri.inventory?.name ?? "",
                    "Quantity per Student": ri.quantity_per_student ?? "",
                    "Unit": ri.unit ?? "",
                  }));
                })}
              />
            )}
            {roles?.can("manage_recipes") && (
              <ImportButton
                table="recipes"
                label="Import Recipes"
                templateColumns={recipesImport.templateColumns}
                requiredColumns={recipesImport.requiredColumns}
                buildPayload={recipesImport.buildPayload}
                validateRow={recipesImport.validateRow}
                insertRows={recipesImport.insertRows}
                templateSample={recipesImport.templateSample}
                templateHint={recipesImport.templateHint}
                invalidateKeys={[["recipes"], ["admin-recipes"], ["recipe-ingredient-counts"], ["ingredient-usage-counts"]]}
              />
            )}
            <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
              <DialogTrigger asChild>
                <Button className="gap-2" onClick={resetForm}>
                  <Plus className="h-4 w-4" />
                  Add New Recipe
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add New Recipe</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Recipe Title *</Label>
                      <Input
                        value={formData.title}
                        onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                        placeholder="e.g., Apple Pie"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Recipe Code</Label>
                      <Input
                        value={formData.recipe_code}
                        onChange={(e) => setFormData({ ...formData, recipe_code: e.target.value })}
                        placeholder="e.g., RCP-001"
                        maxLength={20}
                        aria-invalid={!!recipeCodeError}
                        className={recipeCodeError ? "border-destructive focus-visible:ring-destructive" : ""}
                      />
                      {recipeCodeError && (
                        <p className="text-xs text-destructive">{recipeCodeError}</p>
                      )}
                    </div>
                  </div>
                  {/* Cost field removed per request */}

                  <div className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <Youtube className="h-4 w-4 text-red-500" />
                      YouTube Video URL
                    </Label>
                    <Input
                      value={formData.video_url}
                      onChange={(e) => setFormData({ ...formData, video_url: e.target.value })}
                      placeholder="https://www.youtube.com/watch?v=..."
                      maxLength={500}
                    />
                  </div>

                  {/* Ingredients Section */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="flex items-center gap-2">
                        <Package className="h-4 w-4" />
                        Ingredients (from Inventory)
                      </Label>
                      <Button type="button" variant="outline" size="sm" onClick={addIngredient} className="gap-1">
                        <Plus className="h-3 w-3" /> Add Ingredient
                      </Button>
                    </div>
                    {selectedIngredients.length > 0 ? (
                      <div className="space-y-2 border rounded-md p-3">
                        {selectedIngredients.map((ing, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <Popover
                              open={openIngredientPopover === idx}
                              onOpenChange={(open) => setOpenIngredientPopover(open ? idx : null)}
                            >
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  role="combobox"
                                  className="flex-1 justify-between font-normal"
                                >
                                  {ing.inventory_id
                                    ? (() => {
                                        const item = inventoryItems?.find((i) => i.id === ing.inventory_id);
                                        return item ? `${item.name} (${item.unit})` : "Select ingredient";
                                      })()
                                    : "Select ingredient"}
                                  <Search className="ml-2 h-3 w-3 shrink-0 opacity-50" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[300px] p-0">
                                <Command
                                  filter={(value, search) => {
                                    const item = inventoryItems?.find((i) => i.id === value);
                                    if (!item) return 0;
                                    const text = `${item.name} ${item.unit}`.toLowerCase();
                                    return text.includes(search.toLowerCase()) ? 1 : 0;
                                  }}
                                >
                                  <CommandInput placeholder="Search ingredient..." />
                                  <CommandList>
                                    <CommandEmpty>No ingredient found.</CommandEmpty>
                                    <CommandGroup>
                                      {sortedInventoryItems?.map((item) => (
                                        <CommandItem
                                          key={item.id}
                                          value={item.id}
                                          onSelect={(currentValue) => {
                                            updateIngredient(idx, "inventory_id", currentValue);
                                            setOpenIngredientPopover(null);
                                          }}
                                        >
                                          {item.name} ({item.unit})
                                        </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            <Input
                              type="number"
                              placeholder="Qty/student"
                              className="w-24"
                              value={ing.quantity_per_student || ""}
                              onChange={(e) => updateIngredient(idx, "quantity_per_student", Number(e.target.value))}
                            />
                            <Select
                              value={ing.unit}
                              onValueChange={(v) => updateIngredient(idx, "unit", v)}
                            >
                              <SelectTrigger className="w-24">
                                <SelectValue placeholder="Unit" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="ml">ml</SelectItem>
                                <SelectItem value="g">g</SelectItem>
                                <SelectItem value="pieces">pieces</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="text-destructive h-8 w-8"
                              onClick={() => removeIngredient(idx)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">No ingredients added yet</p>
                    )}
                  </div>

                  <Button
                    className="w-full"
                    onClick={() => createRecipeMutation.mutate()}
                    disabled={!formData.title || !!costError || !!recipeCodeError || createRecipeMutation.isPending}
                  >
                    {createRecipeMutation.isPending ? (
                      <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Creating...</>
                    ) : (
                      "Create Recipe"
                    )}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            <Button variant="outline" asChild>
              <Link to="/admin/recipe-ingredients">
                <Package className="h-4 w-4 mr-2" />
                Manage Ingredients
              </Link>
            </Button>
          </div>
        </div>

        {/* Filters */}
        <Card className="p-4 mb-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search by recipe code (e.g., TRCP-001, RCP-023) or name…"
                className="pl-10"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              <p className="text-xs text-muted-foreground mt-1">
                Case-insensitive. Try a code like <span className="font-mono">TRCP-001</span> or <span className="font-mono">RCP-023</span>.
              </p>
            </div>
            <Select value={courseFilter} onValueChange={setCourseFilter}>
              <SelectTrigger className="w-full md:w-48">
                <SelectValue placeholder="Filter by course" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Courses</SelectItem>
                {courses?.map((course) => (
                  <SelectItem key={course.id} value={course.id}>{course.title}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Card>

        {/* Recipe Grid */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRecipes?.map((recipe) => (
            <Card
              key={recipe.id}
              className="overflow-hidden border-border/60 hover:shadow-md transition-shadow cursor-pointer"
              onClick={() => setSelectedRecipe(recipe)}
            >
              <div className="h-40 bg-gradient-to-br from-primary/20 to-accent/20 flex items-center justify-center relative">
                <ChefHat className="h-16 w-16 text-primary/50" />
                {recipe.video_url && (
                  <Badge className="absolute top-2 right-2 bg-red-500 gap-1">
                    <Youtube className="h-3 w-3" /> Video
                  </Badge>
                )}
              </div>
              <div className="p-4">
                <div className="flex items-start justify-between mb-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold truncate flex items-center gap-1">
                      <span className="truncate">{recipe.title}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 text-destructive"
                        aria-label={`Delete ${recipe.title}`}
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget({ id: recipe.id, title: recipe.title }); }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </h3>
                    {(recipe as any).recipe_code && (
                      <button
                        type="button"
                        onClick={(e) => handleCopyCode(e, (recipe as any).recipe_code)}
                        className="mt-1 inline-flex items-center gap-1 rounded border border-border/60 bg-muted/40 px-1.5 py-0.5 text-xs font-mono text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                        title="Click to copy recipe code"
                        aria-label={`Copy recipe code ${(recipe as any).recipe_code}`}
                      >
                        <span>{(recipe as any).recipe_code}</span>
                        {copiedCode === (recipe as any).recipe_code ? (
                          <Check className="h-3 w-3 text-green-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    )}
                  </div>
                  {recipe.difficulty && (
                    <Badge className={getDifficultyColor(recipe.difficulty)}>{recipe.difficulty}</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
                  {recipe.description || "No description available"}
                </p>
                <div className="flex items-center gap-4 text-sm text-muted-foreground">
                  {recipe.prep_time && (
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" />Prep: {recipe.prep_time}m</span>
                  )}
                  {recipe.cook_time && (
                    <span className="flex items-center gap-1"><Clock className="h-3 w-3" />Cook: {recipe.cook_time}m</span>
                  )}
                </div>
                <div className="mt-3 pt-3 border-t border-border flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex flex-wrap gap-1">
                    {((recipe as any).course_recipes || [])
                      .map((cr: any) => cr.courses)
                      .filter(Boolean)
                      .map((c: any) => (
                        <Badge key={c.id} variant="outline">{c.title}</Badge>
                      ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {(recipe as any).cost != null && (
                      <Badge variant="outline" className="gap-1">
                        <IndianRupee className="h-3 w-3" />
                        {formatINR((recipe as any).cost)}
                      </Badge>
                    )}
                    <Badge variant="secondary" className="gap-1">
                      <Package className="h-3 w-3" />
                      {ingredientCounts?.[recipe.id] || 0} linked
                    </Badge>
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {filteredRecipes?.length === 0 && (
          <Card className="p-8 text-center">
            <ChefHat className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-semibold mb-2">No recipes found</h3>
            <p className="text-muted-foreground">Try adjusting your search or filter criteria</p>
          </Card>
        )}

        {/* Recipe Detail Dialog */}
        <Dialog open={!!selectedRecipe} onOpenChange={() => setSelectedRecipe(null)}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ChefHat className="h-5 w-5 text-primary" />
                {selectedRecipe?.title}
                {(selectedRecipe as any)?.recipe_code && (
                  <Badge variant="outline" className="font-mono text-xs">{(selectedRecipe as any).recipe_code}</Badge>
                )}
              </DialogTitle>
            </DialogHeader>
            <div className="space-y-6 py-4">
              {selectedRecipe?.video_url && (
                <VideoPlayer videoUrl={selectedRecipe.video_url} title={selectedRecipe.title} />
              )}
              <div className="flex flex-wrap gap-3">
                {selectedRecipe?.difficulty && (
                  <Badge className={getDifficultyColor(selectedRecipe.difficulty)}>{selectedRecipe.difficulty}</Badge>
                )}
                {selectedRecipe?.prep_time && <Badge variant="outline">Prep: {selectedRecipe.prep_time} min</Badge>}
                {selectedRecipe?.cook_time && <Badge variant="outline">Cook: {selectedRecipe.cook_time} min</Badge>}
                {(selectedRecipe as any)?.cost != null && (
                  <Badge variant="outline" className="gap-1">
                    <IndianRupee className="h-3 w-3" />
                    Cost: ₹{formatINR((selectedRecipe as any).cost)}
                  </Badge>
                )}
              </div>
              {selectedRecipe?.description && (
                <div>
                  <h4 className="font-semibold mb-2">Description</h4>
                  <p className="text-muted-foreground">{selectedRecipe.description}</p>
                </div>
              )}
              <div>
                <h4 className="font-semibold mb-2">Ingredients (per student)</h4>
                {((selectedRecipe as any)?.recipe_ingredients || []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No ingredients linked yet.</p>
                ) : (
                  <div className="rounded-md border border-border overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-muted/50"><tr><th className="text-left p-2">Ingredient</th><th className="text-right p-2">Quantity</th><th className="text-left p-2">Unit</th></tr></thead>
                      <tbody>
                        {((selectedRecipe as any).recipe_ingredients as any[]).map((ri) => (
                          <tr key={ri.id} className="border-t border-border">
                            <td className="p-2">{ri.inventory?.name ?? "—"}{ri.notes ? <span className="block text-xs text-muted-foreground">{ri.notes}</span> : null}</td>
                            <td className="p-2 text-right">{ri.quantity_per_student}</td>
                            <td className="p-2">{ri.unit || ri.inventory?.unit || ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              {((selectedRecipe as any)?.course_recipes || []).length > 0 && (
                <div>
                  <h4 className="font-semibold mb-2">Courses</h4>
                  <div className="flex flex-wrap gap-1">
                    {(selectedRecipe as any).course_recipes.map((cr: any) => cr.courses).filter(Boolean).map((c: any) => <Badge key={c.id} variant="outline">{c.title}</Badge>)}
                  </div>
                </div>
              )}
              {selectedRecipe?.instructions && (
                <div>
                  <h4 className="font-semibold mb-2">Instructions</h4>
                  <div className="prose prose-sm text-muted-foreground whitespace-pre-line">{selectedRecipe.instructions}</div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
        <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete "{deleteTarget?.title}"?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes the recipe, its ingredient list and its course links. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={(e) => { e.preventDefault(); if (deleteTarget) deleteRecipesMutation.mutate([deleteTarget.id]); }}
              >
                {deleteRecipesMutation.isPending ? "Deleting..." : "Delete"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <AlertDialog open={confirmDeleteAll} onOpenChange={setConfirmDeleteAll}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete all {recipes?.length ?? 0} recipes?</AlertDialogTitle>
              <AlertDialogDescription>
                Every recipe, with its ingredient list and course links, will be permanently deleted. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={(e) => { e.preventDefault(); deleteRecipesMutation.mutate(null); }}
              >
                {deleteRecipesMutation.isPending ? "Deleting..." : "Yes, delete all"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
    </div>
  );
};

export default AdminRecipes;
