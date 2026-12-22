import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format, startOfMonth } from "date-fns";
import { ArrowLeft, IndianRupee, Loader2, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { useUserRoles } from "@/hooks/useUserRoles";
import { ExportButton } from "@/components/ExportButton";
import { BakeryLoader } from "@/components/BakeryLoader";
import { ItemCombobox, type ComboItem } from "@/components/admin/ItemCombobox";

type Entry = {
  id: string; purchase_date: string; vendor_name: string; item_name: string; unit: string;
  quantity: number; rate: number; total_amount: number; invoice_number: string | null; notes: string | null;
};
type Line = { key: number; inventory_id: string; quantity: string; rate: string };

const money = (n: number) => Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number) => String(Number(Number(n || 0).toFixed(3)));
const todayStr = () => format(new Date(), "yyyy-MM-dd");
const newLine = (key: number): Line => ({ key, inventory_id: "", quantity: "", rate: "" });
const PAGE = 50;

const PurchaseEntries = () => {
  const queryClient = useQueryClient();
  const { data: roles } = useUserRoles();
  const canAdd = !!roles && (roles.isAdmin || roles.roles.includes("inventory_manager") || roles.permissions.includes("manage_inventory"));
  const [params, setParams] = useSearchParams();
  const from = params.get("from") || format(startOfMonth(new Date()), "yyyy-MM-dd");
  const to = params.get("to") || todayStr();
  const vendorQ = params.get("vendor") || "";
  const itemQ = params.get("item") || "";
  const page = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const setParam = (k: string, v: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set(k, v); else next.delete(k);
      if (k !== "page") next.delete("page");
      return next;
    }, { replace: true });

  const [purchaseDate, setPurchaseDate] = useState(todayStr());
  const [vendor, setVendor] = useState("");
  const [invoice, setInvoice] = useState("");
  const [lines, setLines] = useState<Line[]>([newLine(1)]);
  const [toDelete, setToDelete] = useState<Entry | null>(null);

  const { data: items } = useQuery({
    queryKey: ["purchase-inventory-items"],
    queryFn: async (): Promise<ComboItem[]> => {
      const { data, error } = await supabase.from("inventory").select("id, name, unit").order("name").range(0, 4999);
      if (error) throw error;
      return data || [];
    },
  });

  const { data: entries, isLoading, isError } = useQuery({
    queryKey: ["purchase-entries", from, to],
    queryFn: async (): Promise<Entry[]> => {
      const out: Entry[] = [];
      for (let start = 0; ; start += 1000) {
        const { data, error } = await supabase
          .from("purchase_entries")
          .select("id, purchase_date, vendor_name, item_name, unit, quantity, rate, total_amount, invoice_number, notes")
          .gte("purchase_date", from)
          .lte("purchase_date", to)
          .order("purchase_date", { ascending: false })
          .order("id")
          .range(start, start + 999);
        if (error) throw error;
        out.push(...((data as Entry[]) || []));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });

  const vendors = useMemo(() => Array.from(new Set((entries || []).map((e) => e.vendor_name))).sort(), [entries]);
  const filtered = useMemo(
    () => (entries || []).filter((e) =>
      (!vendorQ || e.vendor_name.toLowerCase().includes(vendorQ.toLowerCase())) &&
      (!itemQ || e.item_name.toLowerCase().includes(itemQ.toLowerCase()))),
    [entries, vendorQ, itemQ]
  );
  const totalAmount = filtered.reduce((s, e) => s + Number(e.total_amount || 0), 0);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice((Math.min(page, pages) - 1) * PAGE, Math.min(page, pages) * PAGE);

  const lineTotal = (l: Line) => (Number(l.quantity) || 0) * (Number(l.rate) || 0);
  const formTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const updateLine = (key: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: async () => {
      if (!purchaseDate) throw new Error("Choose the purchase date.");
      if (purchaseDate > todayStr()) throw new Error("The purchase date cannot be in the future.");
      if (!vendor.trim()) throw new Error("Enter the vendor name.");
      const filled = lines.filter((l) => l.inventory_id || l.quantity || l.rate);
      if (filled.length === 0) throw new Error("Add at least one item.");
      for (const l of filled) {
        if (!l.inventory_id) throw new Error("Choose the item on every line.");
        if (!(Number(l.quantity) > 0)) throw new Error("Quantity must be more than zero on every line.");
        if (l.rate === "" || Number(l.rate) < 0 || Number.isNaN(Number(l.rate))) throw new Error("Enter the rate on every line.");
      }
      const { data, error } = await supabase.rpc("record_purchase_entries", {
        p_purchase_date: purchaseDate,
        p_vendor_name: vendor.trim(),
        p_items: filled.map((l) => ({
          inventory_id: l.inventory_id,
          quantity: Number(l.quantity),
          rate: Number(l.rate),
          total_amount: Math.round(lineTotal(l) * 100) / 100,
        })),
        p_invoice_number: invoice.trim() || null,
      });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ["purchase-entries"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["im-inventory"] });
      toast({ title: "Purchase saved", description: `${count} item${count === 1 ? "" : "s"} added to Closing Stock.` });
      setLines([newLine(Date.now())]);
      setInvoice("");
    },
    onError: (e: Error) => toast({ title: "Could not save the purchase", description: e.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("delete_purchase_entry", { p_entry_id: id });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-entries"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["im-inventory"] });
      toast({ title: "Entry removed", description: "The quantity was taken back out of Closing Stock." });
      setToDelete(null);
    },
    onError: (e: Error) => { toast({ title: "Could not remove the entry", description: e.message, variant: "destructive" }); setToDelete(null); },
  });

  const backTo = roles && !roles.isAdmin && roles.roles.includes("inventory_manager") ? "/inventory-manager" : "/admin/inventory";

  return (
    <div className="min-h-screen bg-background">
      <Header role="admin" />
      <main className="container mx-auto px-4 py-8 space-y-6">
        <div>
          <Button variant="ghost" size="sm" asChild className="mb-2 -ml-2">
            <Link to={backTo}><ArrowLeft className="h-4 w-4 mr-1" />Back to Inventory</Link>
          </Button>
          <h1 className="text-3xl font-bold flex items-center gap-2"><ShoppingCart className="h-7 w-7 text-primary" />Purchase Entry</h1>
          <p className="text-muted-foreground">Record what was bought from each vendor. Saved quantities are added to Closing Stock.</p>
        </div>

        {canAdd && (
          <Card className="p-4 md:p-6 space-y-4">
            <h2 className="text-xl font-semibold">New purchase</h2>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="pe-date">Purchase Date</Label>
                <Input id="pe-date" type="date" max={todayStr()} value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="pe-vendor">Vendor Name</Label>
                <Input id="pe-vendor" list="pe-vendors" maxLength={100} value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="e.g. Sri Lakshmi Traders" />
                <datalist id="pe-vendors">{vendors.map((v) => <option key={v} value={v} />)}</datalist>
              </div>
              <div className="space-y-1">
                <Label htmlFor="pe-invoice">Bill / Invoice No. (optional)</Label>
                <Input id="pe-invoice" maxLength={100} value={invoice} onChange={(e) => setInvoice(e.target.value)} />
              </div>
            </div>

            <div className="space-y-3">
              {lines.map((l, idx) => (
                <div key={l.key} className="grid gap-3 rounded-lg border p-3 md:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto] md:items-end">
                  <div className="space-y-1">
                    <Label>Item Name</Label>
                    <ItemCombobox items={items || []} value={l.inventory_id} onChange={(id) => updateLine(l.key, { inventory_id: id })} label={`Item ${idx + 1}`} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`pe-qty-${l.key}`}>Quantity Purchased</Label>
                    <Input id={`pe-qty-${l.key}`} type="number" min="0" step="any" inputMode="decimal" value={l.quantity}
                      onChange={(e) => updateLine(l.key, { quantity: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor={`pe-rate-${l.key}`}>Rate (₹ per unit)</Label>
                    <Input id={`pe-rate-${l.key}`} type="number" min="0" step="any" inputMode="decimal" value={l.rate}
                      onChange={(e) => updateLine(l.key, { rate: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label>Total Amount</Label>
                    <div className="flex h-10 items-center rounded-md border bg-muted/40 px-3 text-sm font-medium" aria-label={`Total amount for item ${idx + 1}`}>
                      <IndianRupee className="h-3.5 w-3.5 mr-0.5" />{money(lineTotal(l))}
                    </div>
                  </div>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Remove item ${idx + 1}`} disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button type="button" variant="outline" onClick={() => setLines((prev) => [...prev, newLine(Date.now())])}>
                <Plus className="h-4 w-4 mr-1" />Add another item
              </Button>
              <div className="flex items-center gap-4">
                <span className="text-sm text-muted-foreground">Bill total: <span className="font-semibold text-foreground">₹{money(formTotal)}</span></span>
                <Button onClick={() => save.mutate()} disabled={save.isPending}>
                  {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}Save Purchase
                </Button>
              </div>
            </div>
          </Card>
        )}

        <Card className="p-4 md:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Purchase history</h2>
            <ExportButton
              filename="purchase_entries"
              label="Export Excel"
              data={filtered.map((e) => ({
                purchase_date: e.purchase_date, vendor_name: e.vendor_name, item_name: e.item_name, unit: e.unit,
                quantity: Number(e.quantity), rate: Number(e.rate), total_amount: Number(e.total_amount), invoice_number: e.invoice_number ?? "",
              }))}
              columns={[
                { key: "purchase_date", label: "Purchase Date" }, { key: "vendor_name", label: "Vendor Name" },
                { key: "item_name", label: "Item Name" }, { key: "unit", label: "Unit" },
                { key: "quantity", label: "Quantity Purchased" }, { key: "rate", label: "Rate" },
                { key: "total_amount", label: "Total Amount" }, { key: "invoice_number", label: "Bill / Invoice No." },
              ]}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1"><Label htmlFor="pe-from">From</Label><Input id="pe-from" type="date" value={from} onChange={(e) => setParam("from", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pe-to">To</Label><Input id="pe-to" type="date" value={to} onChange={(e) => setParam("to", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pe-fv">Vendor</Label><Input id="pe-fv" maxLength={100} placeholder="Search vendor" value={vendorQ} onChange={(e) => setParam("vendor", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pe-fi">Item</Label><Input id="pe-fi" maxLength={100} placeholder="Search item" value={itemQ} onChange={(e) => setParam("item", e.target.value)} /></div>
          </div>

          {isLoading ? (
            <BakeryLoader className="py-10" />
          ) : isError ? (
            <p className="text-sm text-destructive">Could not load the purchases. Please refresh the page.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {filtered.length} entr{filtered.length === 1 ? "y" : "ies"} · Total ₹{money(totalAmount)}
              </p>
              <div className="rounded-md border overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead><TableHead>Vendor</TableHead><TableHead>Item</TableHead>
                      <TableHead className="text-right">Quantity</TableHead><TableHead className="text-right">Rate (₹)</TableHead>
                      <TableHead className="text-right">Total (₹)</TableHead><TableHead>Bill No.</TableHead>
                      {roles?.isAdmin && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="whitespace-nowrap">{format(new Date(e.purchase_date + "T00:00:00"), "d MMM yyyy")}</TableCell>
                        <TableCell>{e.vendor_name}</TableCell>
                        <TableCell>{e.item_name}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">{qty(e.quantity)} {e.unit}</TableCell>
                        <TableCell className="text-right">{money(e.rate)}</TableCell>
                        <TableCell className="text-right font-medium">{money(e.total_amount)}</TableCell>
                        <TableCell>{e.invoice_number || "—"}</TableCell>
                        {roles?.isAdmin && (
                          <TableCell className="text-right">
                            <Button variant="ghost" size="icon" aria-label={`Remove purchase of ${e.item_name}`} onClick={() => setToDelete(e)}>
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                    {shown.length === 0 && (
                      <TableRow><TableCell colSpan={8} className="py-8 text-center text-muted-foreground">No purchases found for these dates.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              {pages > 1 && (
                <div className="flex items-center justify-end gap-3 text-sm">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setParam("page", String(page - 1))}>Previous</Button>
                  <span>Page {Math.min(page, pages)} of {pages}</span>
                  <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setParam("page", String(page + 1))}>Next</Button>
                </div>
              )}
            </>
          )}
        </Card>
      </main>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && !remove.isPending && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this purchase entry?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && `${qty(toDelete.quantity)} ${toDelete.unit} of ${toDelete.item_name} from ${toDelete.vendor_name} will be taken back out of Closing Stock.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} onClick={(e) => { e.preventDefault(); if (toDelete) remove.mutate(toDelete.id); }}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default PurchaseEntries;
