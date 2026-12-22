import { useEffect, useState } from "react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "react-router-dom";
import { Clock, CheckCircle, Loader2, CalendarCheck, Info, BookOpen } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchRecipesForCourse } from "@/lib/courseRecipes";
import { format, addMonths, parseISO } from "date-fns";
import { BakeryLoader } from "@/components/BakeryLoader";

const MyCourse = () => {
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string | null>(null);

  // Fetch ALL of the user's enrollments so they can switch between courses
  const { data: enrollments, isLoading: enrollmentLoading } = useQuery({
    queryKey: ['my-enrollments-all'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('enrollments')
        .select('*, courses(*), batches(start_date)')
        .eq('student_id', user.id)
        .in('status', ['active', 'completed'])
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data || [];
    }
  });

  // Default selection = newest enrollment
  useEffect(() => {
    if (!selectedEnrollmentId && enrollments && enrollments.length > 0) {
      setSelectedEnrollmentId(enrollments[0].id);
    }
  }, [enrollments, selectedEnrollmentId]);

  const enrollment = enrollments?.find(e => e.id === selectedEnrollmentId) || null;

  // Fetch recipes for the SELECTED course with progress + bookings
  const { data: recipesData, isLoading: recipesLoading } = useQuery({
    queryKey: ['course-recipes', enrollment?.course_id],
    queryFn: async () => {
      if (!enrollment?.course_id) return { recipes: [], progress: [], bookings: [] };

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const recipes = await fetchRecipesForCourse(enrollment.course_id);
      const recipeIds = recipes.map((r: any) => r.id);

      // Scope progress to only recipes in THIS course
      const { data: progress, error: progressError } = recipeIds.length > 0
        ? await supabase
            .from('student_recipe_progress')
            .select('*')
            .eq('student_id', user.id)
            .in('recipe_id', recipeIds)
        : { data: [], error: null } as any;

      if (progressError) throw progressError;

      const { data: bookings, error: bookingsError } = await supabase
        .from('bookings')
        .select('recipe_id, recipe_ids, booking_date, time_slot, status')
        .eq('student_id', user.id)
        .eq('course_id', enrollment.course_id)
        .in('status', ['confirmed', 'pending']);

      if (bookingsError) throw bookingsError;

      return { recipes, progress: progress || [], bookings: bookings || [] };
    },
    enabled: !!enrollment?.course_id
  });

  // Fetch profile for status check
  const { data: profile } = useQuery({
    queryKey: ['my-profile-status'],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data } = await supabase.from('profiles').select('enrollment_status').eq('id', user.id).single();
      return data;
    }
  });

  const isLoading = enrollmentLoading || (!!enrollment && recipesLoading);

  // Calculate progress
  const completedCount = recipesData?.progress?.filter(p => p.status === 'completed').length || 0;
  const totalCount = recipesData?.recipes?.length || 0;
  const overallProgress = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Compute enrollment dates
  const enrollmentDate = enrollment?.enrollment_date ? format(parseISO(enrollment.enrollment_date), 'MMM d, yyyy') : 'N/A';
  const courseStartDate = enrollment?.batches?.start_date ? format(parseISO(enrollment.batches.start_date), 'MMM d, yyyy') : enrollmentDate;

  const durationMonths = enrollment?.courses?.duration
    ? parseInt(enrollment.courses.duration.match(/(\d+)/)?.[1] || '3')
    : 3;
  const courseEndDate = enrollment?.enrollment_date
    ? format(addMonths(parseISO(enrollment.enrollment_date), durationMonths), 'MMM d, yyyy')
    : 'N/A';

  const today = format(new Date(), 'yyyy-MM-dd');

  // Earliest upcoming class in which this recipe is scheduled (a booking can hold several recipes)
  const getRecipeBooking = (recipeId: string) =>
    (recipesData?.bookings || [])
      .filter((b: any) => b.booking_date >= today && (b.recipe_id === recipeId || (b.recipe_ids || []).includes(recipeId)))
      .sort((x: any, y: any) => x.booking_date.localeCompare(y.booking_date))[0];

  const allRecipes = (recipesData?.recipes || []).map((recipe: any, index: number) => ({
    recipe,
    index,
    booking: getRecipeBooking(recipe.id),
    progress: recipesData?.progress?.find((p: any) => p.recipe_id === recipe.id && p.status === 'completed'),
  }));

  // Upcoming = not completed yet: scheduled ones first by date, then the rest in course order
  const upcomingRecipes = allRecipes
    .filter((r) => !r.progress)
    .sort((x, y) => {
      if (x.booking && y.booking) return x.booking.booking_date.localeCompare(y.booking.booking_date) || x.index - y.index;
      if (x.booking) return -1;
      if (y.booking) return 1;
      return x.index - y.index;
    });

  const completedRecipes = allRecipes
    .filter((r) => !!r.progress)
    .sort((x, y) => String(y.progress?.completed_at || '').localeCompare(String(x.progress?.completed_at || '')));

  if (enrollmentLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header role="student" />
        <div className="flex items-center justify-center h-96">
          <BakeryLoader />
        </div>
      </div>
    );
  }

  if (!enrollments || enrollments.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <Header role="student" />
        <div className="container px-6 py-8">
          <div className="max-w-5xl mx-auto">
            <Card className="p-8 text-center border-border/60">
              <h2 className="text-xl font-semibold mb-2">No Active Course</h2>
              <p className="text-muted-foreground mb-4">You haven't enrolled in any course yet.</p>
              <Button asChild>
                <Link to="/courses">Browse Courses</Link>
              </Button>
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Header role="student" />

      <div className="container px-4 md:px-6 py-6 md:py-8">
        <div className="max-w-5xl mx-auto">
          {/* Course Selector (only when 2+ enrollments) */}
          {enrollments.length > 1 && (
            <Card className="p-4 border-border/60 mb-4">
              <div className="flex items-center gap-3 flex-wrap">
                <BookOpen className="h-5 w-5 text-primary" />
                <span className="text-sm font-medium">Select course:</span>
                <Select value={selectedEnrollmentId || ''} onValueChange={setSelectedEnrollmentId}>
                  <SelectTrigger className="w-full sm:w-[320px]">
                    <SelectValue placeholder="Choose a course" />
                  </SelectTrigger>
                  <SelectContent>
                    {enrollments.map(e => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.courses?.title}
                        {e.status === 'completed' ? ' (Completed)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Card>
          )}

          <div className="mb-6">
            <h1 className="text-2xl md:text-3xl font-bold mb-2">{enrollment?.courses?.title}</h1>
            <p className="text-muted-foreground">{enrollment?.courses?.description}</p>
          </div>

          {/* Enrollment Info */}
          <Card className="p-5 border-border/60 mb-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <p className="text-muted-foreground mb-1">Enrollment Date</p>
                <p className="font-medium">{enrollmentDate}</p>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Course Start</p>
                <p className="font-medium">{courseStartDate}</p>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Course End</p>
                <p className="font-medium">{courseEndDate}</p>
              </div>
              <div>
                <p className="text-muted-foreground mb-1">Duration</p>
                <p className="font-medium">{enrollment?.courses?.duration}</p>
              </div>
            </div>
          </Card>

          {/* Progress */}
          <Card className="p-6 border-border/60 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-semibold">Overall Progress</h2>
              <span className="text-2xl font-bold text-primary">{overallProgress}%</span>
            </div>
            <Progress value={overallProgress} className="h-3 mb-2" />
            <p className="text-sm text-muted-foreground">
              {completedCount} of {totalCount} recipes completed
              {overallProgress === 100 && ' — Course Complete! 🎉'}
            </p>
          </Card>

          {/* Completion Note */}
          <div className="flex items-start gap-3 p-4 mb-6 rounded-xl bg-muted/50 border border-border/60">
            <Info className="h-5 w-5 text-muted-foreground flex-shrink-0 mt-0.5" />
            <p className="text-sm text-muted-foreground">
              A recipe moves to Completed automatically when you attend its class and the chef marks you present for that recipe.
            </p>
          </div>

          {/* Recipe List: upcoming and completed shown separately */}
          <Card className="p-6 border-border/60">
            {recipesLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : (
              <Tabs defaultValue="upcoming">
                <TabsList className="mb-4 grid w-full grid-cols-2 sm:w-auto sm:inline-grid">
                  <TabsTrigger value="upcoming">Upcoming ({upcomingRecipes.length})</TabsTrigger>
                  <TabsTrigger value="completed">Completed ({completedRecipes.length})</TabsTrigger>
                </TabsList>

                <TabsContent value="upcoming">
                  <p className="text-sm text-muted-foreground mb-4">
                    Recipes you still have to complete, with the class date once it is scheduled
                  </p>
                  <div className="space-y-3">
                    {upcomingRecipes.map(({ recipe, index, booking }) => (
                      <div key={recipe.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between p-4 border border-border rounded-lg bg-card">
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-mono text-muted-foreground w-6">{index + 1}.</span>
                          {booking ? (
                            <CalendarCheck className="h-5 w-5 text-primary flex-shrink-0" />
                          ) : (
                            <Clock className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                          )}
                          <div>
                            <span className="font-medium">{recipe.title}</span>
                            {recipe.difficulty && (
                              <span className="ml-2 text-xs text-muted-foreground">({recipe.difficulty})</span>
                            )}
                            <p className={`text-xs mt-0.5 ${booking ? 'text-primary' : 'text-muted-foreground'}`}>
                              {booking
                                ? `Scheduled: ${format(parseISO(booking.booking_date), 'EEE, d MMM yyyy')} · ${booking.time_slot}`
                                : 'Not scheduled yet'}
                            </p>
                          </div>
                        </div>
                        <Badge variant={booking ? "default" : "secondary"} className="self-start sm:self-auto">
                          {booking ? 'Scheduled' : 'Pending'}
                        </Badge>
                      </div>
                    ))}
                    {upcomingRecipes.length === 0 && totalCount > 0 && (
                      <p className="text-center text-muted-foreground py-4">
                        You have completed every recipe in this course. Nothing is pending.
                      </p>
                    )}
                    {totalCount === 0 && (
                      <p className="text-center text-muted-foreground py-4">
                        No recipes available for this course yet.
                      </p>
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="completed">
                  <p className="text-sm text-muted-foreground mb-4">Recipes you have finished</p>
                  <div className="space-y-3">
                    {completedRecipes.map(({ recipe, index, progress }) => (
                      <div key={recipe.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between p-4 border border-border rounded-lg bg-card">
                        <div className="flex items-center gap-3">
                          <span className="text-sm font-mono text-muted-foreground w-6">{index + 1}.</span>
                          <CheckCircle className="h-5 w-5 text-green-600 flex-shrink-0" />
                          <div>
                            <span className="font-medium">{recipe.title}</span>
                            <p className="text-xs text-green-700 mt-0.5">
                              {progress?.marked_by
                                ? 'Marked completed by the academy'
                                : progress?.completed_at
                                  ? `Completed: ${format(parseISO(progress.completed_at), 'EEE, d MMM yyyy')}`
                                  : 'Completed'}
                            </p>
                          </div>
                        </div>
                        <Badge className="bg-green-600 hover:bg-green-600 text-white gap-1 self-start sm:self-auto">
                          <CheckCircle className="h-3 w-3" />
                          Completed
                        </Badge>
                      </div>
                    ))}
                    {completedRecipes.length === 0 && (
                      <p className="text-center text-muted-foreground py-4">
                        No recipes completed yet. They will appear here as soon as the chef marks you present.
                      </p>
                    )}
                  </div>
                </TabsContent>
              </Tabs>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};

export default MyCourse;
