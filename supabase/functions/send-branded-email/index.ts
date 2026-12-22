import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderTemplate, FROM_ADDRESS, GATEWAY_URL, type TemplateName } from "../_shared/email-brand.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PUBLIC_TEMPLATES: TemplateName[] = ["enquiry_ack"]; // callable without auth

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY_1") || Deno.env.get("RESEND_API_KEY");
    if (!LOVABLE_API_KEY || !RESEND_API_KEY) {
      return new Response(JSON.stringify({ error: "Email service not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { template, to, data = {}, triggered_by = null } = body as {
      template: TemplateName; to: string; data?: Record<string, any>; triggered_by?: string | null;
    };

    if (typeof template !== "string" || typeof to !== "string" || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to) || to.length > 254
        || typeof data !== "object" || data === null || Array.isArray(data)) {
      return new Response(JSON.stringify({ error: "Invalid request" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!template || !to) {
      return new Response(JSON.stringify({ error: "template and to are required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth check unless public template
    let actorId: string | null = null;
    if (PUBLIC_TEMPLATES.includes(template)) {
      // The enquiry acknowledgement only goes to someone who has just submitted the enquiry form
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { data: recentLead } = await admin.from("leads").select("id")
        .ilike("email", to.replace(/[\\%_]/g, (m) => "\\" + m)).gte("created_at", since).limit(1);
      if (!recentLead?.length) {
        return new Response(JSON.stringify({ error: "No recent enquiry for this address" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { count: alreadySent } = await admin.from("email_logs").select("id", { count: "exact", head: true })
        .eq("template", template).ilike("recipient", to.replace(/[\\%_]/g, (m) => "\\" + m)).gte("created_at", since);
      if ((alreadySent || 0) > 0) {
        return new Response(JSON.stringify({ success: true, skipped: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else {
      const authHeader = req.headers.get("Authorization");
      if (!authHeader) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
      }
      const token = authHeader.replace(/^Bearer\s+/i, "");
      // Allow service-role internal calls
      if (token !== serviceRoleKey) {
        const { data: u } = await admin.auth.getUser(token);
        if (!u?.user) {
          return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });
        }
        actorId = u.user.id;
        // Staff may email anyone on record; everyone else may only email themselves
        const { data: staff } = await admin.from("user_roles").select("role")
          .eq("user_id", u.user.id).in("role", ["admin", "super_admin"]);
        if (!staff?.length && (u.user.email || "").toLowerCase() !== to.toLowerCase()) {
          return new Response(JSON.stringify({ error: "Forbidden" }), {
            status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else {
        actorId = typeof triggered_by === "string" ? triggered_by : null;
      }
    }

    const { subject, html } = renderTemplate(template, data);

    // Insert pending log
    const { data: logRow } = await admin.from("email_logs").insert({
      template, recipient: to, subject, status: "pending",
      triggered_by: actorId, metadata: data,
    }).select("id").single();

    const logId = logRow?.id;

    const resp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${RESEND_API_KEY}`,
      },
      body: JSON.stringify({ from: FROM_ADDRESS, to: [to], subject, html }),
    });

    const text = await resp.text();
    let parsed: any = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch { parsed = { raw: text }; }

    if (!resp.ok) {
      const errorMessage = parsed?.message || parsed?.error || `HTTP ${resp.status}`;
      if (logId) {
        await admin.from("email_logs").update({
          status: "failed", error_message: String(errorMessage).slice(0, 1000),
        }).eq("id", logId);
      }
      console.error("Resend error:", resp.status, parsed);
      return new Response(JSON.stringify({ error: "Failed to send email", details: parsed }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (logId) {
      await admin.from("email_logs").update({
        status: "sent", sent_at: new Date().toISOString(), provider_message_id: parsed?.id || null,
      }).eq("id", logId);
    }

    return new Response(JSON.stringify({ success: true, id: parsed?.id, log_id: logId }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unknown error";
    console.error("send-branded-email error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
