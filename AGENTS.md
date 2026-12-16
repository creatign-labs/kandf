# Project Notes

## Architecture
- Email sending (send-email, send-enquiry-ack, send-branded-email) calls the Resend API directly at `https://api.resend.com/emails` using the `RESEND_API_KEY` secret — NOT the connector gateway. Why: the Resend connector connection was removed, which made the gateway fail with "Credential not found".
- Sender address defaults to `Knead & Frost <noreply@kneadandfrost.com>` (env `RESEND_FROM_EMAIL`); `kneadandfrost.com` must stay verified in the Resend dashboard for user-facing emails to deliver.
- `import-real-users` also calls Resend directly with the same key.

- Every role in the app_role enum must have a portal route and a login redirect (Login.tsx, ProtectedRoute.tsx, Header.tsx). Why: a role without one sends users to a 404 after login.
- Staff page access is permission-driven via `src/lib/staffAccess.ts` (route→permission map used by ProtectedRoute and the Header nav) plus `has_permission()` RLS policies. Why: permissions granted in Staff → Permissions must actually open those pages; any new permission key or admin page must be added to that map and its tables' policies.
- Stock consumed in class is written by `confirm_batch_completion` as one `inventory_usage` row per present student per ingredient (with course, recipe, student, booking and the class date); reports read the `stock_consumption_report` view and `stock_course_daily_summary()` RPC, both security-invoker. Why: reports need date/course/student detail and must respect each viewer's access; any new deduction path must fill those columns too.
- Bulk student upload goes through the `bulk-import-students` edge function (admin/super_admin only, max 25 per call, rolls a student back if any step fails) and `studentsImport` in `src/lib/importConfigs.ts`. Why: creating logins needs the service role, and it must stay course-only (no batch).
- Lists over `recipe_ingredients` must be filtered by recipe or paged. Why: the table holds several thousand rows and an unfiltered read silently stops at 1,000.
- Tests run with Vitest 3 (`bunx vitest run --maxWorkers=2`); page tests mock the database with `src/test/supabaseMock.ts`. Why: Vitest 4+ needs a newer Vite than this project has.
- Every Razorpay "verify" function checks the signature AND reads the order back with `fetchOrder`/`orderMatches` from `supabase/functions/_shared/razorpay.ts` (purpose, person and amount in the order notes); "create order" functions compute the amount from stored data and ignore any amount in the request. Why: a valid signature for one order was being accepted as payment for something else.
- Edge functions run only by the scheduler start with `authenticateCronRequest` from `_shared/cron-auth.ts` and are scheduled with the HTTP schedule tools, never hand-written cron SQL with a key. Why: the old jobs used the public key, so anyone could trigger them.
- Students and vendors never write `enrollments`, `bookings` (insert), `addon_purchases`, or their own status/approval columns directly; those go through RPCs or edge functions using server credentials, and RPCs taking `p_student_id` call `can_act_for_student`. Why: direct writes skipped payment, capacity and approval.
- New account passwords come from `_shared/password.ts` (`generateSecurePassword`), never `Math.random`.
- Spreadsheet imports read Excel date cells as YYYY-MM-DD (cellNF + SSF.parse_date_code in ImportButton), match headers ignoring case/spacing, and parse amounts with `stripMoney`/`toNum` (₹, Rs, commas). Why: real client sheets use their own formats and "7/1/26" date text is ambiguous.
