import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { addMonths, format, parse } from "date-fns";
import { ArrowLeft, ClipboardList, FileDown } from "lucide-react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useUserRoles } from "@/hooks/useUserRoles";
import { ExportButton } from "@/components/ExportButton";
import { BakeryLoader } from "@/components/BakeryLoader";

type Row = {
  inventory_id: string; item_name: string; category: string | null; unit: string;
  required_quantity: number; closing_stock: number; to_purchase: number; rate: number | null;
  estimated_amount: number; purchase_amount: number;
};
const BASES: Record<string, string> = {
  scheduled: "Classes booked in this month",
  last_month: "Actual usage in the month before",
};
const q = (n: number) => String(Number(Number(n || 0).toFixed(3)));
const money = (n: number) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MonthlyRequirement = () => {
  const { data: roles } = useUserRoles();
  const [params, setParams] = useSearchParams();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") || "") ? params.get("month")! : format(addMonths(new Date(), 1), "yyyy-MM");
  const basis = BASES[params.get("basis") || ""] ? params.get("basis")! : "scheduled";
  const setParam = (k: string, v: string) =>
    setParams((prev) => { const next = new URLSearchParams(prev); next.set(k, v); return next; }, { replace: true });
  const monthLabel = format(parse(month + "-01", "yyyy-MM-dd", new Date()), "MMMM yyyy");

  const { data: rows, isLoading, isError, error } = useQuery({
    queryKey: ["monthly-requirement", month, basis],
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await supabase.rpc("monthly_requirement_report", { p_month: `${month}-01`, p_basis: basis }).range(0, 4999);
      if (error) throw error;
      return ((data as Row[]) || []).map((r) => ({
        ...r,
        required_quantity: Number(r.required_quantity), closing_stock: Number(r.closing_stock), to_purchase: Number(r.to_purchase),
        rate: r.rate == null ? null : Number(r.rate), estimated_amount: Number(r.estimated_amount), purchase_amount: Number(r.purchase_amount),
      }));
    },
  });

  const list = rows || [];
  const totalEstimated = list.reduce((s, r) => s + r.estimated_amount, 0);
  const totalPurchase = list.reduce((s, r) => s + r.purchase_amount, 0);
  const noRate = list.filter((r) => !r.rate).length;

  const downloadPdf = async () => {
    try {
      const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      doc.setFontSize(16);
      doc.text("Knead & Frost - Monthly Requirement Sheet", 14, 16);
      doc.setFontSize(10);
      doc.text(`Month: ${monthLabel}`, 14, 23);
      doc.text(`Based on: ${BASES[basis]}`, 14, 28);
      doc.text(`Prepared on: ${format(new Date(), "d MMM yyyy")}`, 14, 33);
      autoTable(doc, {
        startY: 38,
        head: [["#", "Item", "Category", "Required Qty", "Closing Stock", "To Purchase", "Rate (Rs.)", "Estimated Amount (Rs.)", "Purchase Amount (Rs.)"]],
        body: list.map((r, i) => [
          i + 1, r.item_name, r.category || "-", `${q(r.required_quantity)} ${r.unit}`, `${q(r.closing_stock)} ${r.unit}`,
          `${q(r.to_purchase)} ${r.unit}`, r.rate ? money(r.rate) : "-", money(r.estimated_amount), money(r.purchase_amount),
        ]),
        foot: [["", "Total", "", "", "", "", "", money(totalEstimated), money(totalPurchase)]],
        styles: { fontSize: 8, cellPadding: 1.5 },
        headStyles: { fillColor: [180, 110, 40] },
        footStyles: { fillColor: [240, 228, 205], textColor: 20, fontStyle: "bold" },
        columnStyles: { 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { halign: "right" } },
      });
      const endY = (doc as any).lastAutoTable?.finalY || 40;
      doc.setFontSize(9);
      doc.text("Estimated Amount = required quantity x rate. Purchase Amount = quantity to purchase (after Closing Stock) x rate.", 14, Math.min(endY + 8, 200));
      doc.text("Approved by: ______________________        Date: ______________", 14, Math.min(endY + 18, 205));
      doc.save(`monthly_requirement_${month}.pdf`);
    } catch (e) {
      toast({ title: "Could not create the PDF", description: (e as Error).message, variant: "destructive" });
    }
  };

  const backTo = roles && !roles.isAdmin && roles.roles.includes("inventory_manager") ? "/inventory-manager" : "/admin/inventory";

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" />
      <main className="container mx-auto px-4 py-8 space-y-6">
        <div>
          <Button variant="ghost" size="sm" asChild className="mb-2 -ml-2">
            <Link to={backTo}><ArrowLeft className="h-4 w-4 mr-1" />Back to Inventory</Link>
          </Button>
          <h1 className="text-3xl font-bold flex items-center gap-2"><ClipboardList className="h-7 w-7 text-primary" />Monthly Requirement Report</h1>
          <p className="text-muted-foreground">Required quantities and estimated amounts for a month, ready to share for approval.</p>
        </div>

        <Card className="p-4 md:p-6 space-y-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="mr-month">Month</Label>
                <Input id="mr-month" type="month" value={month} onChange={(e) => e.target.value && setParam("month", e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label>Calculate from</Label>
                <Select value={basis} onValueChange={(v) => setParam("basis", v)}>
                  <SelectTrigger className="w-full sm:w-72" aria-label="Calculate from"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(BASES).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <ExportButton
                filename={`monthly_requirement_${month}`}
                label="Download Excel"
                size="default"
                data={[
                  ...list.map((r) => ({
                    item_name: r.item_name, category: r.category ?? "", unit: r.unit, required_quantity: r.required_quantity,
                    closing_stock: r.closing_stock, to_purchase: r.to_purchase, rate: r.rate ?? "",
                    estimated_amount: r.estimated_amount, purchase_amount: r.purchase_amount,
                  })),
                  ...(list.length ? [{ item_name: "TOTAL", category: "", unit: "", required_quantity: "", closing_stock: "", to_purchase: "", rate: "", estimated_amount: Math.round(totalEstimated * 100) / 100, purchase_amount: Math.round(totalPurchase * 100) / 100 }] : []),
                ]}
                columns={[
                  { key: "item_name", label: "Item Name" }, { key: "category", label: "Category" }, { key: "unit", label: "Unit" },
                  { key: "required_quantity", label: "Required Quantity" }, { key: "closing_stock", label: "Closing Stock" },
                  { key: "to_purchase", label: "To Purchase" }, { key: "rate", label: "Rate (Rs.)" },
                  { key: "estimated_amount", label: "Estimated Amount (Rs.)" }, { key: "purchase_amount", label: "Purchase Amount (Rs.)" },
                ]}
              />
              <Button variant="outline" onClick={downloadPdf} disabled={list.length === 0}>
                <FileDown className="h-4 w-4 mr-1" />Download PDF
              </Button>
            </div>
          </div>

          {isLoading ? (
            <BakeryLoader className="py-10" />
          ) : isError ? (
            <p className="text-sm text-destructive">Could not load the report: {(error as Error)?.message}</p>
          ) : list.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {basis === "scheduled"
                ? `No classes with recipes are booked in ${monthLabel} yet. Try "Actual usage in the month before" to estimate from past consumption.`
                : `No stock was consumed in the month before ${monthLabel}.`}
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Card className="p-3"><p className="text-xs text-muted-foreground">Items required</p><p className="text-xl font-bold">{list.length}</p></Card>
                <Card className="p-3"><p className="text-xs text-muted-foreground">Estimated amount (all required)</p><p className="text-xl font-bold">₹{money(totalEstimated)}</p></Card>
                <Card className="p-3"><p className="text-xs text-muted-foreground">Amount to purchase (after Closing Stock)</p><p className="text-xl font-bold">₹{money(totalPurchase)}</p></Card>
              </div>
              {noRate > 0 && (
                <p className="text-sm text-muted-foreground">
                  {noRate} item{noRate === 1 ? " has" : "s have"} no rate yet, so the amount shows as 0. The rate is filled in automatically from the latest Purchase Entry.
                </p>
              )}
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Item</TableHead><TableHead>Category</TableHead>
                      <TableHead className="text-right">Required Qty</TableHead><TableHead className="text-right">Closing Stock</TableHead>
                      <TableHead className="text-right">To Purchase</TableHead><TableHead className="text-right">Rate (₹)</TableHead>
                      <TableHead className="text-right">Estimated Amount (₹)</TableHead><TableHead className="text-right">Purchase Amount (₹)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.map((r) => (
                      <TableRow key={r.inventory_id}>
                        <TableCell className="font-medium">{r.item_name}</TableCell>
                        <TableCell>{r.category || "—"}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{q(r.required_quantity)} {r.unit}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{q(r.closing_stock)} {r.unit}</TableCell>
                        <TableCell className={`text-right whitespace-nowrap ${r.to_purchase > 0 ? "font-semibold text-destructive" : ""}`}>{q(r.to_purchase)} {r.unit}</TableCell>
                        <TableCell className="text-right">{r.rate ? money(r.rate) : "—"}</TableCell>
                        <TableCell className="text-right">{money(r.estimated_amount)}</TableCell>
                        <TableCell className="text-right">{money(r.purchase_amount)}</TableCell>
                      </TableRow>
                    ))}
                    <TableRow className="bg-muted/50 font-semibold">
                      <TableCell colSpan={6}>Total</TableCell>
                      <TableCell className="text-right">{money(totalEstimated)}</TableCell>
                      <TableCell className="text-right">{money(totalPurchase)}</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </Card>
      </main>
    </div>
  );
};

export default MonthlyRequirement;
