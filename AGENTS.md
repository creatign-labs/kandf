# Project Notes

## Architecture
- Email sending (send-email, send-enquiry-ack, send-branded-email) calls the Resend API directly at `https://api.resend.com/emails` using the `RESEND_API_KEY` secret — NOT the connector gateway. Why: the Resend connector connection was removed, which made the gateway fail with "Credential not found".
- Sender address defaults to `Knead & Frost <noreply@kneadandfrost.com>` (env `RESEND_FROM_EMAIL`); `kneadandfrost.com` must stay verified in the Resend dashboard for user-facing emails to deliver.
- `import-real-users` also calls Resend directly with the same key.

- Every role in the app_role enum must have a portal route and a login redirect (Login.tsx, ProtectedRoute.tsx, Header.tsx). Why: a role without one sends users to a 404 after login.
- Staff page access is permission-driven via `src/lib/staffAccess.ts` (route→permission map used by ProtectedRoute and the Header nav) plus `has_permission()` RLS policies. Why: permissions granted in Staff → Permissions must actually open those pages; any new permission key or admin page must be added to that map and its tables' policies.
