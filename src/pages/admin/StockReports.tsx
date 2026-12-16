import { useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, subDays, parseISO } from "date-fns";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ClipboardList, Search } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ExportButton } from "@/components/ExportButton";
import { BakeryLoader } from "@/components/BakeryLoader";

type SummaryRow = {
  usage_date: string; course_id: string | null; course_title: string | null; inventory_id: string;
  item_name: string; unit: string; total_quantity: number; students: number; closing_stock: number;
};
type DetailRow = {
  id: string; usage_date: string; item_name: string; unit: string; quantity_used: number;
  course_id: string | null; course_title: string | null; recipe_title: string | null; recipe_code: string | null;
  student_name: string | null; student_code: string | null; recorded_by: string | null; notes: string | null;
};

const PAGE_SIZE = 50;
const NO_COURSE = "Not linked to a course";
const num = (n: number) => String(Number(Number(n || 0).toFixed(2)));
const day = (d: string) => format(parseISO(d), "EEE, d MMM yyyy");

/** Reads every page of a query — reports must cover all matching rows, not just the first 1,000. */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    const rows = (data as T[]) || [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

const StockReports = () => {
  const [params, setParams] = useSearchParams();
  const today = format(new Date(), "yyyy-MM-dd");
  const from = params.get("from") || format(subDays(new Date(), 6), "yyyy-MM-dd");
  const to = params.get("to") || today;
  const course = params.get("course") || "all";
  const tab = params.get("tab") || "summary";
  const q = (params.get("q") || "").toLowerCase();
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);

  const setParam = (key: string, value: string, resetPage = true) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      if (resetPage && key !== "page") next.delete("page");
      return next;
    }, { replace: true });

  const validRange = !!from && !!to && from <= to;
  const courseId = course === "all" ? null : course;

  const { data: courses } = useQuery({
    queryKey: ["stock-report-courses"],
    queryFn: async () => {
      const { data, error } = await supabase.from("courses").select("id, title").order("title");
      if (error) throw error;
      return data || [];
    },
  });

  const summaryQuery = useQuery({
    queryKey: ["stock-report-summary", from, to, courseId],
    enabled: validRange,
    queryFn: () =>
      fetchAll<SummaryRow>((a, b) =>
        (supabase as any)
          .rpc("stock_course_daily_summary", { p_from: from, p_to: to, p_course_id: courseId })
          .range(a, b)
      ),
  });

  const detailQuery = useQuery({
    queryKey: ["stock-report-details", from, to, courseId],
    enabled: validRange,
    queryFn: () =>
      fetchAll<DetailRow>((a, b) => {
        let query = (supabase as any)
          .from("stock_consumption_report")
          .select("id, usage_date, item_name, unit, quantity_used, course_id, course_title, recipe_title, recipe_code, student_name, student_code, recorded_by, notes")
          .gte("usage_date", from)
          .lte("usage_date", to);
        if (courseId) query = query.eq("course_id", courseId);
        return query.order("usage_date", { ascending: false }).order("id").range(a, b);
      }),
  });

  const summary = useMemo(
    () => (summaryQuery.data || []).filter((r) => !q || r.item_name.toLowerCase().includes(q)),
    [summaryQuery.data, q]
  );
  const details = useMemo(
    () =>
      (detailQuery.data || []).filter(
        (r) =>
          !q ||
          r.item_name.toLowerCase().includes(q) ||
          (r.student_name || "").toLowerCase().includes(q) ||
          (r.student_code || "").toLowerCase().includes(q) ||
          (r.recipe_title || "").toLowerCase().includes(q)
      ),
    [detailQuery.data, q]
  );

  // Date → course → item lines
  const grouped = useMemo(() => {
    const byDate = new Map<string, Map<string, SummaryRow[]>>();
    summary.forEach((r) => {
      const courseKey = r.course_title || NO_COURSE;
      if (!byDate.has(r.usage_date)) byDate.set(r.usage_date, new Map());
      const byCourse = byDate.get(r.usage_date)!;
      if (!byCourse.has(courseKey)) byCourse.set(courseKey, []);
      byCourse.get(courseKey)!.push(r);
    });
    return Array.from(byDate.entries());
  }, [summary]);

  const totalPages = Math.max(1, Math.ceil(details.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = details.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const loading = summaryQuery.isLoading || detailQuery.isLoading;
  const failed = summaryQuery.isError || detailQuery.isError;

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" userName="Admin" />
      <main className="container mx-auto px-4 py-8">
        <div className="mb-6">
          <h1 className="text-3xl md:text-4xl font-bold text-foreground mb-2 flex items-center gap-3">
            <ClipboardList className="h-8 w-8 text-primary" />
            Stock Reports
          </h1>
          <p className="text-muted-foreground">
            Stock consumed in classes, by date and by course, with the students it was used for.
          </p>
        </div>

        <Card className="p-4 mb-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="stock-from">From date</Label>
              <Input id="stock-from" type="date" value={from} max={to} onChange={(e) => setParam("from", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="stock-to">To date</Label>
              <Input id="stock-to" type="date" value={to} min={from} onChange={(e) => setParam("to", e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Course</Label>
              <Select value={course} onValueChange={(v) => setParam("course", v === "all" ? "" : v)}>
                <SelectTrigger aria-label="Course"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All courses</SelectItem>
                  {(courses || []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="stock-search">Search</Label>
              <div className="relative">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  id="stock-search"
                  className="pl-9"
                  maxLength={100}
                  placeholder="Item, student or recipe"
                  value={params.get("q") || ""}
                  onChange={(e) => setParam("q", e.target.value)}
                />
              </div>
            </div>
          </div>
          {!validRange && <p className="text-sm text-destructive mt-3">The "From" date must be on or before the "To" date.</p>}
        </Card>

        {loading ? (
          <BakeryLoader message="Loading stock reports..." />
        ) : failed ? (
          <Card className="p-8 text-center text-destructive">Could not load the stock reports. Please refresh and try again.</Card>
        ) : (
          <Tabs value={tab} onValueChange={(v) => setParam("tab", v === "summary" ? "" : v)}>
            <TabsList className="mb-4">
              <TabsTrigger value="summary">Daily course-wise report</TabsTrigger>
              <TabsTrigger value="details">Consumption details</TabsTrigger>
            </TabsList>

            <TabsContent value="summary" className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">
                  {summary.length} line{summary.length === 1 ? "" : "s"} across {grouped.length} day{grouped.length === 1 ? "" : "s"}
                </p>
                <ExportButton
                  filename={`stock_report_course_wise_${from}_to_${to}`}
                  data={summary.map((r) => ({ ...r, course_title: r.course_title || NO_COURSE }))}
                  columns={[
                    { key: "usage_date", label: "Date" },
                    { key: "course_title", label: "Course" },
                    { key: "item_name", label: "Item" },
                    { key: "total_quantity", label: "Quantity Consumed" },
                    { key: "unit", label: "Unit" },
                    { key: "students", label: "Students" },
                    { key: "closing_stock", label: "Closing Stock (now)" },
                  ]}
                />
              </div>
              {grouped.length === 0 && (
                <Card className="p-8 text-center text-muted-foreground">No stock was consumed in this period.</Card>
              )}
              {grouped.map(([date, byCourse]) => (
                <div key={date}>
                  <h2 className="text-lg font-semibold mb-3">{day(date)}</h2>
                  <div className="space-y-4">
                    {Array.from(byCourse.entries()).map(([courseTitle, rows]) => (
                      <Card key={courseTitle} className="p-4">
                        <div className="flex flex-wrap items-center gap-2 mb-3">
                          <h3 className="font-semibold">{courseTitle}</h3>
                          <Badge variant="secondary">{rows.length} item{rows.length === 1 ? "" : "s"}</Badge>
                        </div>
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>Item</TableHead>
                                <TableHead className="text-right">Quantity consumed</TableHead>
                                <TableHead className="text-right">Students</TableHead>
                                <TableHead className="text-right">Closing Stock (now)</TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {rows.map((r) => (
                                <TableRow key={r.inventory_id}>
                                  <TableCell className="font-medium">{r.item_name}</TableCell>
                                  <TableCell className="text-right whitespace-nowrap">{num(r.total_quantity)} {r.unit}</TableCell>
                                  <TableCell className="text-right">{r.students || "—"}</TableCell>
                                  <TableCell className="text-right whitespace-nowrap">{num(r.closing_stock)} {r.unit}</TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              ))}
            </TabsContent>

            <TabsContent value="details" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{details.length} consumption record{details.length === 1 ? "" : "s"}</p>
                <ExportButton
                  filename={`stock_consumption_${from}_to_${to}`}
                  data={details.map((r) => ({ ...r, course_title: r.course_title || NO_COURSE }))}
                  columns={[
                    { key: "usage_date", label: "Date" },
                    { key: "item_name", label: "Item" },
                    { key: "quantity_used", label: "Quantity" },
                    { key: "unit", label: "Unit" },
                    { key: "course_title", label: "Course" },
                    { key: "recipe_code", label: "Recipe Code" },
                    { key: "recipe_title", label: "Recipe" },
                    { key: "student_name", label: "Student" },
                    { key: "student_code", label: "Student ID" },
                    { key: "recorded_by", label: "Recorded By" },
                    { key: "notes", label: "Notes" },
                  ]}
                />
              </div>
              <Card className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Item</TableHead>
                      <TableHead className="text-right">Quantity</TableHead>
                      <TableHead>Course</TableHead>
                      <TableHead>Recipe</TableHead>
                      <TableHead>Student</TableHead>
                      <TableHead>Student ID</TableHead>
                      <TableHead>Recorded by</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageRows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap">{format(parseISO(r.usage_date), "d MMM yyyy")}</TableCell>
                        <TableCell className="font-medium">{r.item_name}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{num(r.quantity_used)} {r.unit}</TableCell>
                        <TableCell>{r.course_title || <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell>{r.recipe_title || <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell>{r.student_name || <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell className="font-mono text-xs">{r.student_code || "—"}</TableCell>
                        <TableCell>{r.recorded_by || "—"}</TableCell>
                      </TableRow>
                    ))}
                    {pageRows.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                          No stock was consumed in this period.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </Card>
              {totalPages > 1 && (
                <div className="flex items-center justify-end gap-3">
                  <Button variant="outline" size="sm" disabled={currentPage <= 1} onClick={() => setParam("page", String(currentPage - 1), false)}>
                    Previous
                  </Button>
                  <span className="text-sm text-muted-foreground">Page {currentPage} of {totalPages}</span>
                  <Button variant="outline" size="sm" disabled={currentPage >= totalPages} onClick={() => setParam("page", String(currentPage + 1), false)}>
                    Next
                  </Button>
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
};

export default StockReports;
