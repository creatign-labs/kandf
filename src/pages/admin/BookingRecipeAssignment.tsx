import { useEffect, useRef, useState } from "react";
import { escapeHtml } from "@/lib/emailTemplates";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { Calendar as CalendarIcon, Users, ChefHat, Loader2, Send, ChevronDown, CheckCircle2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { BakeryLoader } from "@/components/BakeryLoader";

// Generic multi-select with checkbox rows inside a popover.
function MultiSelectCheckbox({
  options,
  values,
  onChange,
  placeholder,
  width = "w-[200px]",
  disabled = false,
  emptyLabel = "No options",
}: {
  options: { id: string; label: string }[];
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  width?: string;
  disabled?: boolean;
  emptyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [selectedValues, setSelectedValues] = useState(values);
  const hasLocalChanges = useRef(false);
  const selectedKey = values.join("|");

  useEffect(() => {
    if (hasLocalChanges.current) return;
    hasLocalChanges.current = false;
    setSelectedValues(selectedKey ? selectedKey.split("|") : []);
  }, [selectedKey]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen && hasLocalChanges.current) {
      hasLocalChanges.current = false;
      onChange(selectedValues);
    }
  };

  const toggle = (id: string) => {
    hasLocalChanges.current = true;
    setSelectedValues((current) => {
      const next = current.includes(id)
        ? current.filter((v) => v !== id)
        : [...current, id];
      return next;
    });
  };

  const summary =
    selectedValues.length === 0
      ? placeholder
      : selectedValues.length <= 2
      ? options
          .filter((o) => selectedValues.includes(o.id))
          .map((o) => o.label)
          .join(", ")
      : `${selectedValues.length} selected`;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          disabled={disabled}
          className={cn(width, "justify-between font-normal h-9")}
        >
          <span className="truncate text-left">{summary}</span>
          <ChevronDown className="h-4 w-4 opacity-50 flex-shrink-0 ml-2" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[260px] p-0 bg-background border shadow-lg z-50" align="start">
        <div className="max-h-[280px] overflow-y-auto overscroll-contain p-1">
            {options.length === 0 ? (
              <div className="px-3 py-2 text-sm text-muted-foreground">{emptyLabel}</div>
            ) : (
              options.map((opt) => {
                const checked = selectedValues.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className="flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer hover:bg-accent"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggle(opt.id)}
                    />
                    <span className="text-sm">{opt.label}</span>
                  </label>
                );
              })
            )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Returns the recipes that the student has not yet completed (plus any
// currently assigned recipes so they remain visible).
function useVisibleRecipes(studentId: string, currentSelectedIds: string[], allRecipes: { id: string; title: string }[]) {
  const { data: completedRecipeIds = [] } = useQuery({
    queryKey: ["student-completed-recipes", studentId],
    queryFn: async () => {
      const { data: att } = await supabase
        .from("attendance")
        .select("class_date")
        .eq("student_id", studentId)
        .eq("status", "present");
      const dates = (att || []).map((a) => a.class_date);
      if (dates.length === 0) return [] as string[];
      const { data: bks } = await supabase
        .from("bookings")
        .select("recipe_id, recipe_ids, booking_date")
        .eq("student_id", studentId)
        .in("booking_date", dates)
      return [...new Set((bks || []).flatMap((b: any) => [b.recipe_id, ...((b.recipe_ids as string[]) || [])].filter(Boolean)))];
    },
    enabled: !!studentId,
  });

  return allRecipes.filter((r) =>
    currentSelectedIds.includes(r.id) || !completedRecipeIds.includes(r.id)
  );
}

// Recipe multi-select scoped to a single booking — restricts options to the
// booking's course recipes and filters out recipes the student already completed.
function BookingRecipeMultiSelect({
  studentId,
  courseId,
  recipes,
  values,
  onChange,
  disabled = false,
}: {
  studentId: string;
  courseId: string | null;
  recipes: { id: string; title: string; course_ids: string[] }[];
  values: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  // Restrict to recipes belonging to this booking's course
  const courseScoped = courseId
    ? recipes.filter((r) => r.course_ids.includes(courseId) || values.includes(r.id))
    : recipes;
  const visible = useVisibleRecipes(studentId, values, courseScoped);
  return (
    <MultiSelectCheckbox
      options={visible.map((r) => ({ id: r.id, label: r.title }))}
      values={values}
      onChange={onChange}
      placeholder="Select recipes"
      width="w-[200px]"
      disabled={disabled}
      emptyLabel="No recipes for this course"
    />
  );
}

const BookingRecipeAssignment = () => {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isNotifying, setIsNotifying] = useState(false);
  const queryClient = useQueryClient();

  // Fetch bookings for selected date with student and recipe details
  const { data: bookings, isLoading } = useQuery({
    queryKey: ['bookings-with-recipes', format(selectedDate, 'yyyy-MM-dd')],
    queryFn: async () => {
      const { data: bookingsData, error } = await supabase
        .from('bookings')
        .select(`
          *,
          recipes (id, title),
          courses (title)
        `)
        .eq('booking_date', format(selectedDate, 'yyyy-MM-dd'))
        .in('status', ['confirmed', 'cancelled'])
        .order('time_slot');

      if (error) throw error;

      // Fetch profile data for each booking (student and assigned chef)
      const bookingsWithProfiles = await Promise.all(
        (bookingsData || []).map(async (booking) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('first_name, last_name')
            .eq('id', booking.student_id)
            .single();
          
          let assignedChef = null;
          if (booking.assigned_chef_id) {
            const { data: chefProfile } = await supabase
              .from('profiles')
              .select('first_name, last_name')
              .eq('id', booking.assigned_chef_id)
              .single();
            assignedChef = chefProfile;
          }
          
          return { ...booking, profile, assignedChef };
        })
      );

      return bookingsWithProfiles;
    }
  });

  // Fetch all recipes + their course mappings for assignment dropdown
  const { data: recipes } = useQuery({
    queryKey: ['all-recipes-with-courses'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recipes')
        .select('id, title, course_recipes(course_id)')
        .order('title');

      if (error) throw error;
      return (data || []).map((r: any) => ({
        id: r.id,
        title: r.title,
        course_ids: (r.course_recipes || []).map((cr: any) => cr.course_id),
      }));
    }
  });

  // Fetch all chefs with their specializations
  const { data: chefsWithSpecializations } = useQuery({
    queryKey: ['chefs-specializations'],
    queryFn: async () => {
      // Get all chef user_ids
      const { data: chefRoles, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id')
        .eq('role', 'chef');

      if (rolesError) throw rolesError;

      // Get profiles and specializations for each chef
      const chefs = await Promise.all(
        (chefRoles || []).map(async (role) => {
          const { data: profile } = await supabase
            .from('profiles')
            .select('id, first_name, last_name')
            .eq('id', role.user_id)
            .single();

          const { data: specializations } = await supabase
            .from('chef_specializations')
            .select('recipe_id, recipes (id, title)')
            .eq('chef_id', role.user_id);

          return {
            ...profile,
            specializations: specializations || []
          };
        })
      );

      return chefs.filter(c => c.id);
    }
  });

  const recipesById = new Map((recipes || []).map((r: any) => [r.id, r]));
  const getBookingRecipeIds = (booking: any) =>
    Array.from(new Set([booking.recipe_id, ...((booking.recipe_ids as string[]) || [])].filter(Boolean))) as string[];
  const getBookingChefIds = (booking: any) =>
    Array.from(new Set([booking.assigned_chef_id, ...((booking.assigned_chef_ids as string[]) || [])].filter(Boolean))) as string[];
  const getBookingTableNumbers = (booking: any) =>
    Array.from(new Set([booking.table_number, ...((booking.table_numbers as string[]) || [])].filter(Boolean))) as string[];

  const invalidateBookingDependents = () => {
    queryClient.invalidateQueries({ queryKey: ['bookings-with-recipes'] });
    queryClient.invalidateQueries({ queryKey: ['required-daily-ingredients'] });
    queryClient.invalidateQueries({ queryKey: ['tomorrow-ingredient-shortages'] });
    queryClient.invalidateQueries({ queryKey: ['daily-inventory-requirements'] });
  };

  const assignRecipesMutation = useMutation({
    mutationFn: async ({ bookingId, recipeIds }: { bookingId: string; recipeIds: string[] }) => {
      // Clear legacy singular recipe_id so removed recipes don't linger in aggregations
      const { error } = await supabase
        .from('bookings')
        .update({ recipe_ids: recipeIds, recipe_id: null } as any)
        .eq('id', bookingId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateBookingDependents();
    },
    onError: (error: Error) => {
      toast({ title: "Failed to assign recipes", description: error.message, variant: "destructive" });
    }
  });

  const assignChefsMutation = useMutation({
    mutationFn: async ({ bookingId, chefIds }: { bookingId: string; chefIds: string[] }) => {
      const { error } = await supabase
        .from('bookings')
        .update({ assigned_chef_ids: chefIds, assigned_chef_id: null } as any)
        .eq('id', bookingId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateBookingDependents();
    },
    onError: (error: Error) => {
      toast({ title: "Failed to assign chefs", description: error.message, variant: "destructive" });
    }
  });

  const assignTablesMutation = useMutation({
    mutationFn: async ({ bookingId, tableNumbers }: { bookingId: string; tableNumbers: string[] }) => {
      const { error } = await supabase
        .from('bookings')
        .update({ table_numbers: tableNumbers, table_number: null } as any)
        .eq('id', bookingId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateBookingDependents();
    },
    onError: (error: Error) => {
      toast({ title: "Failed to assign tables", description: error.message, variant: "destructive" });
    }
  });

  // Confirm assignment for a single booking — sends emails to student + assigned chefs
  const confirmAssignmentMutation = useMutation({
    mutationFn: async ({ bookingId }: { bookingId: string }) => {
      const booking: any = (bookings || []).find((b: any) => b.id === bookingId);
      if (!booking) throw new Error("Booking not found");

      const recipeIds = getBookingRecipeIds(booking);
      const chefIds = getBookingChefIds(booking);
      const tableNumbers = getBookingTableNumbers(booking);

      if (recipeIds.length === 0) throw new Error("Please assign at least one recipe before confirming");
      if (chefIds.length === 0) throw new Error("Please assign at least one chef before confirming");

      const recipeTitles = recipeIds.map((rid) => recipesById.get(rid)?.title || "Recipe");
      const chefNames = chefIds
        .map((cid) => {
          const c: any = (chefsWithSpecializations || []).find((x: any) => x.id === cid);
          return c ? `${c.first_name} ${c.last_name}` : "Chef";
        });

      // Fetch student email
      const { data: studentProfile } = await supabase
        .from("profiles")
        .select("email, first_name, last_name")
        .eq("id", booking.student_id)
        .single();

      // Fetch chef emails
      const { data: chefProfiles } = await supabase
        .from("profiles")
        .select("id, email, first_name, last_name")
        .in("id", chefIds);

      const dateStr = format(selectedDate, "MMMM d, yyyy");
      const timeSlot = booking.time_slot;
      const recipesList = recipeTitles.join(", ");
      const chefsList = chefNames.join(", ");
      const tablesList = tableNumbers.length ? tableNumbers.map((t) => `Table ${t}`).join(", ") : "TBD";

      const baseStyles = `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width:600px; margin:0 auto; background:#ffffff; border:1px solid #e8d5c4; border-radius:8px; overflow:hidden;">
          <div style="background:#d4a574; color:#fff; padding:24px; text-align:center;">
            <h1 style="margin:0; font-size:22px;">🧁 Knead & Frost</h1>
            <p style="margin:4px 0 0; font-size:13px; opacity:0.9;">Slot Assignment Confirmation</p>
          </div>
      `;
      const detailRows = `
        <table style="width:100%; border-collapse:collapse; margin:16px 0;">
          <tr><td style="padding:8px; border-bottom:1px solid #f0e6d8; color:#71717a;">Date</td><td style="padding:8px; border-bottom:1px solid #f0e6d8; font-weight:600;">${escapeHtml(dateStr)}</td></tr>
          <tr><td style="padding:8px; border-bottom:1px solid #f0e6d8; color:#71717a;">Time Slot</td><td style="padding:8px; border-bottom:1px solid #f0e6d8; font-weight:600;">${escapeHtml(timeSlot)}</td></tr>
          <tr><td style="padding:8px; border-bottom:1px solid #f0e6d8; color:#71717a;">Recipe(s)</td><td style="padding:8px; border-bottom:1px solid #f0e6d8; font-weight:600;">${escapeHtml(recipesList)}</td></tr>
          <tr><td style="padding:8px; border-bottom:1px solid #f0e6d8; color:#71717a;">Chef(s)</td><td style="padding:8px; border-bottom:1px solid #f0e6d8; font-weight:600;">${escapeHtml(chefsList)}</td></tr>
          <tr><td style="padding:8px; color:#71717a;">Table</td><td style="padding:8px; font-weight:600;">${escapeHtml(tablesList)}</td></tr>
        </table>
      `;

      const sends: Promise<any>[] = [];

      // Student email
      if (studentProfile?.email) {
        const studentHtml = `${baseStyles}
          <div style="padding:24px;">
            <h2 style="color:#1a1a1a; margin-top:0;">Hi ${escapeHtml(studentProfile.first_name || "there")},</h2>
            <p style="color:#3f3f46;">Your slot has been confirmed. Here are the details:</p>
            ${detailRows}
            <p style="color:#71717a; font-size:13px;">Please arrive on time and reach out to the academy if you have any questions.</p>
          </div>
          <div style="padding:16px; text-align:center; color:#a1a1aa; font-size:12px; border-top:1px solid #f0e6d8;">Knead & Frost — Global Baking Academy</div>
        </div>`;
        sends.push(
          supabase.functions.invoke("send-email", {
            body: {
              to: studentProfile.email,
              subject: `Slot Confirmed — ${recipesList} on ${dateStr}`,
              html: studentHtml,
            },
          })
        );
      }

      // Chef emails
      (chefProfiles || []).forEach((chef: any) => {
        if (!chef.email) return;
        const chefHtml = `${baseStyles}
          <div style="padding:24px;">
            <h2 style="color:#1a1a1a; margin-top:0;">Hi Chef ${escapeHtml(chef.first_name || "")},</h2>
            <p style="color:#3f3f46;">You have been assigned to the following session:</p>
            ${detailRows.replace(
              `<tr><td style="padding:8px; color:#71717a;">Table</td>`,
              `<tr><td style="padding:8px; border-bottom:1px solid #f0e6d8; color:#71717a;">Student</td><td style="padding:8px; border-bottom:1px solid #f0e6d8; font-weight:600;">${escapeHtml(`${studentProfile?.first_name || ""} ${studentProfile?.last_name || ""}`)}</td></tr><tr><td style="padding:8px; color:#71717a;">Table</td>`
            )}
            <p style="color:#71717a; font-size:13px;">Please prepare accordingly.</p>
          </div>
          <div style="padding:16px; text-align:center; color:#a1a1aa; font-size:12px; border-top:1px solid #f0e6d8;">Knead & Frost — Global Baking Academy</div>
        </div>`;
        sends.push(
          supabase.functions.invoke("send-email", {
            body: {
              to: chef.email,
              subject: `New Assignment — ${recipesList} on ${dateStr}`,
              html: chefHtml,
            },
          })
        );
      });

      // In-app notifications
      const notifRows = [
        {
          user_id: booking.student_id,
          title: `Slot Confirmed — ${dateStr}`,
          message: `Your slot for ${recipesList} at ${timeSlot} has been confirmed. Chef: ${chefsList}. ${tablesList}.`,
          type: "info",
          read: false,
        },
        ...chefIds.map((cid) => ({
          user_id: cid,
          title: `New Assignment — ${dateStr}`,
          message: `Assigned: ${recipesList} at ${timeSlot}. ${tablesList}.`,
          type: "info",
          read: false,
        })),
      ];
      sends.push(supabase.from("notifications").insert(notifRows) as any);

      const results = await Promise.allSettled(sends);
      const failed = results.filter((r) => r.status === "rejected" || (r as any).value?.error);
      if (failed.length === results.length) {
        throw new Error("Failed to send notifications");
      }
    },
    onSuccess: () => {
      toast({ title: "Assignment confirmed", description: "Student and chef(s) have been notified by email." });
    },
    onError: (error: Error) => {
      toast({ title: "Could not confirm assignment", description: error.message, variant: "destructive" });
    },
  });

  // Notify only assigned chefs about their bookings
  const notifyChefs = async () => {
    if (!bookings || bookings.length === 0) {
      toast({ title: "No bookings to notify about", variant: "destructive" });
      return;
    }

    setIsNotifying(true);

    try {
      // Filter bookings that have at least one recipe and one assigned chef
      const assignedBookings = bookings.filter((b: any) => getBookingRecipeIds(b).length > 0 && getBookingChefIds(b).length > 0);

      if (assignedBookings.length === 0) {
        toast({ title: "No chef assignments found", description: "Assign chefs to bookings before notifying", variant: "destructive" });
        setIsNotifying(false);
        return;
      }

      // Group by assigned chef
      const chefBookings: Record<string, { recipes: Set<string>; studentCount: number }> = {};
      assignedBookings.forEach((b: any) => {
        const recipeTitles = getBookingRecipeIds(b).map((rid) => recipesById.get(rid)?.title || 'Unknown Recipe');
        getBookingChefIds(b).forEach((chefId) => {
          if (!chefBookings[chefId]) {
            chefBookings[chefId] = { recipes: new Set(), studentCount: 0 };
          }
          recipeTitles.forEach((title) => chefBookings[chefId].recipes.add(title));
          chefBookings[chefId].studentCount++;
        });
      });

      const dateStr = format(selectedDate, 'MMMM d, yyyy');

      // Create one notification per assigned chef
      const notifications = Object.entries(chefBookings).map(([chefId, data]) => ({
        user_id: chefId,
        title: `Recipe Assignments for ${dateStr}`,
        message: `You have been assigned: ${Array.from(data.recipes).join(', ')}. Total: ${data.studentCount} student(s).`,
        type: 'info',
        read: false
      }));

      const { error } = await supabase
        .from('notifications')
        .insert(notifications);

      if (error) throw error;

      toast({ 
        title: "Chefs notified successfully", 
        description: `${notifications.length} chef(s) have been notified about their assignments` 
      });
    } catch (error: any) {
      toast({
        title: "Failed to notify chefs",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsNotifying(false);
    }
  };

  // Group bookings by recipe and time slot for display
  const groupedByRecipe = bookings?.reduce((acc, booking: any) => {
    const bookingRecipeIds = getBookingRecipeIds(booking);
    const recipeKeys = bookingRecipeIds.length > 0 ? bookingRecipeIds : ['unassigned'];

    recipeKeys.forEach((recipeKey) => {
      const slotKey = booking.time_slot;
      const key = `${recipeKey}-${slotKey}`;
      const recipe = recipeKey === 'unassigned' ? null : recipesById.get(recipeKey) || booking.recipes;

      if (!acc[key]) {
        acc[key] = {
          recipe,
          recipeId: recipeKey === 'unassigned' ? null : recipeKey,
          timeSlot: booking.time_slot,
          students: [],
        };
      }
      acc[key].students.push({
        id: booking.id,
        name: `${booking.profile?.first_name || ''} ${booking.profile?.last_name || ''}`,
        course: booking.courses?.title,
        tables: getBookingTableNumbers(booking),
      });
    });
    return acc;
  }, {} as Record<string, { recipe: any; recipeId: string | null; timeSlot: string; students: any[] }>) || {};

  const groupedBookings = Object.values(groupedByRecipe);

  // Find chef(s) for a given recipe
  const getChefsForRecipe = (recipeId: string | null) => {
    if (!recipeId || !chefsWithSpecializations) return [];
    return chefsWithSpecializations.filter(chef => 
      chef.specializations.some((s: any) => s.recipe_id === recipeId)
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" />
      
      <main className="container mx-auto px-4 py-8">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-foreground mb-2">Recipe Assignment</h1>
            <p className="text-muted-foreground">Assign recipes to student bookings and notify chefs</p>
          </div>
          <Button 
            onClick={notifyChefs} 
            disabled={isNotifying || !bookings || bookings.length === 0}
            className="gap-2"
          >
            {isNotifying ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Notify Chefs
          </Button>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {/* Date Selector & Grouped View */}
          <div className="lg:col-span-1 space-y-6">
            <Card className="p-4">
              <h2 className="font-semibold mb-4 flex items-center gap-2">
                <CalendarIcon className="h-5 w-5" />
                Select Date
              </h2>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "w-full justify-start text-left font-normal",
                      !selectedDate && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {selectedDate ? format(selectedDate, "PPP") : "Pick a date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar
                    mode="single"
                    selected={selectedDate}
                    onSelect={(date) => date && setSelectedDate(date)}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </Card>

            {/* Chef Specializations */}
            <Card className="p-4">
              <h2 className="font-semibold mb-4 flex items-center gap-2">
                <ChefHat className="h-5 w-5" />
                Chef Specializations
              </h2>
              {chefsWithSpecializations && chefsWithSpecializations.length > 0 ? (
                <div className="space-y-3">
                  {chefsWithSpecializations.map((chef) => (
                    <div key={chef.id} className="p-3 border rounded-lg">
                      <div className="font-medium text-sm mb-1">
                        {chef.first_name} {chef.last_name}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {chef.specializations.length > 0 ? (
                          chef.specializations.map((s: any) => (
                            <Badge key={s.recipe_id} variant="secondary" className="text-xs">
                              {s.recipes?.title}
                            </Badge>
                          ))
                        ) : (
                          <span className="text-xs text-muted-foreground">No specializations</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No chef specializations found
                </p>
              )}
            </Card>

            {/* Grouped by Recipe Summary */}
            <Card className="p-4">
              <h2 className="font-semibold mb-4 flex items-center gap-2">
                <Users className="h-5 w-5" />
                Grouped by Recipe
              </h2>
              {groupedBookings.length > 0 ? (
                <div className="space-y-4">
                  {groupedBookings.map((group, index) => {
                    const assignedChefs = getChefsForRecipe(group.recipeId);
                    return (
                      <div key={index} className="p-3 border rounded-lg">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge variant={group.recipe ? "default" : "secondary"}>
                            {group.timeSlot}
                          </Badge>
                          <span className="font-medium text-sm">
                            {group.recipe?.title || "No Recipe Assigned"}
                          </span>
                        </div>
                        {assignedChefs.length > 0 && (
                          <div className="flex items-center gap-1 text-xs text-primary mb-1">
                            <ChefHat className="h-3 w-3" />
                            {assignedChefs.map(c => `${c.first_name}`).join(', ')}
                          </div>
                        )}
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Users className="h-4 w-4" />
                          <span>{group.students.length} student(s)</span>
                        </div>
                        <div className="mt-2 text-xs text-muted-foreground">
                          {group.students.map(s => s.name).join(", ")}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No bookings for this date
                </p>
              )}
            </Card>
          </div>

          {/* Booking List with Recipe Assignment */}
          <Card className="lg:col-span-2 p-6">
            <h2 className="font-semibold mb-4">Assign Recipes to Bookings</h2>
            
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <BakeryLoader />
              </div>
            ) : bookings && bookings.length > 0 ? (
              <Table>
                 <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Time Slot</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Course</TableHead>
                    <TableHead>Assigned Recipe</TableHead>
                    <TableHead>Assigned Chef</TableHead>
                    <TableHead>Table No.</TableHead>
                    <TableHead className="text-right">Confirm</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bookings.map((booking) => (
                    <TableRow key={booking.id}>
                      <TableCell className="font-medium">
                        {booking.profile?.first_name} {booking.profile?.last_name}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{booking.time_slot}</Badge>
                      </TableCell>
                      <TableCell>
                        {booking.status === 'cancelled' ? (
                          <Badge variant="destructive">Cancelled by Student</Badge>
                        ) : (
                          <Badge variant="secondary">{booking.status}</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {booking.courses?.title}
                      </TableCell>
                      <TableCell>
                        <BookingRecipeMultiSelect
                          studentId={booking.student_id}
                          courseId={booking.course_id || null}
                          recipes={recipes || []}
                          values={getBookingRecipeIds(booking)}
                          disabled={booking.status === 'cancelled'}
                          onChange={(ids) =>
                            assignRecipesMutation.mutate({ bookingId: booking.id, recipeIds: ids })
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <MultiSelectCheckbox
                          options={(chefsWithSpecializations || []).map((c: any) => ({
                            id: c.id,
                            label: `${c.first_name} ${c.last_name}`,
                          }))}
                          values={getBookingChefIds(booking)}
                          onChange={(ids) =>
                            assignChefsMutation.mutate({ bookingId: booking.id, chefIds: ids })
                          }
                          placeholder="Select chefs"
                          width="w-[200px]"
                          disabled={booking.status === 'cancelled'}
                        />
                      </TableCell>
                      <TableCell>
                        <MultiSelectCheckbox
                          options={Array.from({ length: 25 }, (_, i) => ({
                            id: String(i + 1),
                            label: `Table ${i + 1}`,
                          }))}
                          values={getBookingTableNumbers(booking)}
                          onChange={(ids) =>
                            assignTablesMutation.mutate({ bookingId: booking.id, tableNumbers: ids })
                          }
                          placeholder="Tables"
                          width="w-[140px]"
                          disabled={booking.status === 'cancelled'}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        {(() => {
                          const pending =
                            confirmAssignmentMutation.isPending &&
                            (confirmAssignmentMutation.variables as any)?.bookingId === booking.id;
                          const canConfirm =
                            booking.status !== 'cancelled' &&
                            getBookingRecipeIds(booking).length > 0 &&
                            getBookingChefIds(booking).length > 0;
                          return (
                            <Button
                              size="sm"
                              className="gap-2"
                              disabled={!canConfirm || pending}
                              onClick={() =>
                                confirmAssignmentMutation.mutate({ bookingId: booking.id })
                              }
                            >
                              {pending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-4 w-4" />
                              )}
                              Confirm
                            </Button>
                          );
                        })()}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className="text-center py-12">
                <CalendarIcon className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">No bookings</h3>
                <p className="text-muted-foreground">No students have booked slots for this date.</p>
              </div>
            )}
          </Card>
        </div>
      </main>
    </div>
  );
};

export default BookingRecipeAssignment;