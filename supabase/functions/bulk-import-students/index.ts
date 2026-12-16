import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";

// Bulk upload of CURRENT students: creates the login, activates the profile,
// enrolls them in their course (course only, never a batch) and generates the Student ID.
// No emails are sent — the caller receives the generated logins.

const StudentSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(""),
  email: z.string().trim().toLowerCase().email().max(255),
  phone: z.string().trim().max(20).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  courseId: z.string().uuid(),
  dateOfJoining: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  totalFee: z.number().min(0).optional().nullable(),
  amountPaid: z.number().min(0).optional().nullable(),
});
const BodySchema = z.object({ students: z.array(StudentSchema).min(1).max(25) });

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const generatePassword = () => {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let pwd = "";
  for (const b of bytes) pwd += chars[b % chars.length];
  return pwd + "@" + (crypto.getRandomValues(new Uint8Array(1))[0] % 10);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const token = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    if (!token) return json({ error: "You are not signed in." }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "You are not signed in." }, 401);

    const { data: roleRows } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const roles = (roleRows || []).map((r) => r.role);
    if (!roles.includes("admin") && !roles.includes("super_admin")) {
      return json({ error: "Only admins can upload students." }, 403);
    }

    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid student data", fields: parsed.error.flatten() }, 400);

    const { data: courseRows } = await admin.from("courses").select("id, base_fee, is_archived");
    const courses = new Map((courseRows || []).map((c) => [c.id, c]));

    const results: { email: string; success: boolean; studentCode?: string | null; password?: string; error?: string }[] = [];

    for (const s of parsed.data.students) {
      const course = courses.get(s.courseId);
      if (!course || course.is_archived) {
        results.push({ email: s.email, success: false, error: "Course not found or archived" });
        continue;
      }

      const password = generatePassword();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: s.email,
        password,
        email_confirm: true,
        user_metadata: { first_name: s.firstName, last_name: s.lastName, phone: s.phone || null, role: "student" },
      });
      if (createError || !created?.user) {
        const msg = createError?.message || "Could not create login";
        results.push({
          email: s.email,
          success: false,
          error: /already|registered|exists/i.test(msg) ? "A user with this email already exists" : msg,
        });
        continue;
      }
      const uid = created.user.id;

      try {
        const { error: profileError } = await admin.from("profiles").update({
          enrollment_status: "active",
          phone: s.phone || null,
          email: s.email,
          city: s.city || null,
          date_of_joining: s.dateOfJoining || null,
          must_change_password: false,
        }).eq("id", uid);
        if (profileError) throw new Error("Profile: " + profileError.message);

        const { data: code, error: codeError } = await admin.rpc("generate_student_id", { p_course_id: s.courseId });
        if (codeError) throw new Error("Student ID: " + codeError.message);

        const totalFee = s.totalFee ?? null;
        const paid = totalFee !== null ? Math.min(s.amountPaid ?? 0, totalFee) : 0;
        const balance = totalFee !== null ? totalFee - paid : 0;

        const { data: enrollment, error: enrollError } = await admin.from("enrollments").insert({
          student_id: uid,
          course_id: s.courseId,
          batch_id: null,
          status: "active",
          progress: 0,
          student_code: code || null,
          enrollment_date: s.dateOfJoining ? `${s.dateOfJoining}T00:00:00.000Z` : new Date().toISOString(),
          fee_snapshot: totalFee ?? course.base_fee,
          payment_completed: totalFee !== null && totalFee > 0 && balance === 0,
          created_by: user.id,
        }).select("id").single();
        if (enrollError) throw new Error("Enrollment: " + enrollError.message);

        if (totalFee !== null && totalFee > 0) {
          const today = new Date();
          const due = new Date(today.getTime() + 30 * 86400000).toISOString().split("T")[0];
          const rows: Record<string, unknown>[] = [];
          if (paid > 0) {
            rows.push({
              enrollment_id: enrollment.id, student_id: uid, payment_stage: "registration", amount: paid,
              due_date: today.toISOString().split("T")[0], status: "paid", paid_at: today.toISOString(),
              payment_reference: "Recorded at bulk upload",
            });
          }
          if (balance > 0) {
            rows.push({
              enrollment_id: enrollment.id, student_id: uid, payment_stage: paid > 0 ? "balance_1" : "registration",
              amount: balance, due_date: due, status: "pending",
            });
          }
          if (rows.length) {
            const { error: scheduleError } = await admin.from("payment_schedules").insert(rows);
            if (scheduleError) throw new Error("Fees: " + scheduleError.message);
          }
        }

        const { error: approvalError } = await admin.from("student_access_approvals").upsert({
          student_id: uid,
          status: "approved",
          approved_by: user.id,
          approved_at: new Date().toISOString(),
          generated_password: password,
          updated_at: new Date().toISOString(),
        }, { onConflict: "student_id" });
        if (approvalError) throw new Error("Approval record: " + approvalError.message);

        results.push({ email: s.email, success: true, studentCode: code, password });
      } catch (e) {
        // Roll the half-created student back so the row can simply be re-uploaded
        await admin.auth.admin.deleteUser(uid);
        results.push({ email: s.email, success: false, error: e instanceof Error ? e.message : "Unknown error" });
      }
    }

    return json({ success: true, results });
  } catch (error) {
    console.error("bulk-import-students failed:", error);
    return json({ error: error instanceof Error ? error.message : "Internal server error" }, 500);
  }
});
