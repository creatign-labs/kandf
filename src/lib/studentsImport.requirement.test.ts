import { vi } from "vitest";

const calls = vi.hoisted(() => ({ invoke: [] as any[] }));

vi.mock("@/integrations/supabase/client", async () => {
  const { makeSupabaseMock } = await import("@/test/supabaseMock");
  return {
    supabase: makeSupabaseMock({
      courses: [{ id: "c1", title: "Bakery Diploma", course_code: "BD" }],
      profiles: [{ id: "p1", email: "existing@example.com" }],
    }),
  };
});
vi.mock("@/lib/errors", () => ({
  invokeEdgeFunction: async (_name: string, body: any) => {
    calls.invoke.push(body);
    return { results: body.students.map((s: any, i: number) => ({ email: s.email, success: true, studentCode: `2026-BD-00${i + 1}`, password: "pw" })) };
  },
}));
vi.mock("xlsx", () => ({ utils: { book_new: () => ({}), aoa_to_sheet: () => ({}), book_append_sheet: () => {} }, writeFile: vi.fn() }));

import * as XLSX from "xlsx";
import { studentsImport } from "./importConfigs";

const row = (over: Record<string, string> = {}) => ({
  "First Name": "Asha", "Last Name": "Verma", Email: "asha@example.com", Phone: "9876543210", City: "Chennai",
  Course: "Bakery Diploma", "Date of Joining": "15/06/2026", "Total Fee": "50000", "Amount Paid": "20000", ...over,
});

describe("Current students can be uploaded in bulk and get Student IDs", () => {
  it("A correctly filled student row is accepted", async () => {
    const r = row();
    expect(await studentsImport.validateRow(r, 0, [r])).toBeNull();
  });

  it("A student row with a course that doesn't exist is rejected", async () => {
    const r = row({ Course: "Pottery" });
    expect(await studentsImport.validateRow(r, 0, [r])).toMatch(/not found/);
  });

  it("A student whose email already has an account is rejected", async () => {
    const r = row({ Email: "existing@example.com" });
    expect(await studentsImport.validateRow(r, 0, [r])).toMatch(/already exists/);
  });

  it("A student row where the amount paid is more than the total fee is rejected", async () => {
    const r = row({ "Amount Paid": "60000" });
    expect(await studentsImport.validateRow(r, 0, [r])).toMatch(/can't be more than Total Fee/);
  });

  it("A sheet with a single Name column, Mobile and Fees written as ₹50,000 is accepted", async () => {
    const r = studentsImport.prepareRow({
      Name: "Asha Verma", "Email ID": "asha@example.com", Mobile: "9876543210", "Course Name": "bakery-diploma",
      "Joining Date": "15-Jun-2026", Fees: "₹50,000", Paid: "Rs. 20,000/-",
    });
    expect(r).toMatchObject({ "First Name": "Asha", "Last Name": "Verma", Email: "asha@example.com", Phone: "9876543210", "Total Fee": "50000", "Amount Paid": "20000" });
    expect(await studentsImport.validateRow(r, 0, [r])).toBeNull();
    const [p] = await studentsImport.buildPayload([r]);
    expect(p).toMatchObject({ courseId: "c1", dateOfJoining: "2026-06-15", totalFee: 50000, amountPaid: 20000 });
  });

  it("A student with only one name and no last name is accepted", async () => {
    const r = studentsImport.prepareRow({ "First Name": "Priya", Email: "priya@example.com", Course: "BD" });
    expect(await studentsImport.validateRow(r, 0, [r])).toBeNull();
  });

  it("Uploading two students creates both and downloads the sheet of Student IDs and logins", async () => {
    const payload = await studentsImport.buildPayload([row(), row({ Email: "ravi@example.com", "First Name": "Ravi", Course: "bd" })]);
    const added = await studentsImport.insertRows(payload);
    expect(added).toBe(2);
    expect(calls.invoke[0].students).toHaveLength(2);
    expect(calls.invoke[0].students[1]).toMatchObject({ courseId: "c1", dateOfJoining: "2026-06-15", totalFee: 50000, amountPaid: 20000 });
    expect(XLSX.writeFile).toHaveBeenCalledWith(expect.anything(), "student_ids_and_logins.xlsx");
  });
});
