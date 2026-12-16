import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID');
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    if (!razorpayKeyId || !razorpayKeySecret) {
      throw new Error('Razorpay credentials not configured');
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Only signed-in staff who manage leads may create payment links
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const { data: { user }, error: authError } = await supabase.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    const [{ data: staffRoles }, { data: canManageLeads }] = await Promise.all([
      supabase.from('user_roles').select('role').eq('user_id', user.id).in('role', ['admin', 'super_admin']),
      supabase.rpc('has_permission', { _user_id: user.id, _permission_key: 'manage_leads' }),
    ]);
    if (!staffRoles?.length && canManageLeads !== true) {
      return new Response(JSON.stringify({ error: 'Forbidden' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const { installmentId, amount: requestedAmount } = await req.json();

    if (!installmentId) {
      return new Response(
        JSON.stringify({ error: 'Missing installmentId' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Fetch installment with lead info
    const { data: installment, error: instError } = await supabase
      .from('lead_installments')
      .select('*, leads(name, email, phone)')
      .eq('id', installmentId)
      .single();

    if (instError || !installment) {
      return new Response(
        JSON.stringify({ error: 'Installment not found' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (installment.status === 'paid') {
      return new Response(
        JSON.stringify({ error: 'This installment is already paid' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // The link is always for the saved instalment amount. If the screen shows a different
    // (unsaved) amount, the plan has to be saved first.
    const finalAmount = Number(installment.amount);
    if (requestedAmount != null && Math.abs(Number(requestedAmount) - finalAmount) >= 1) {
      return new Response(
        JSON.stringify({ error: 'The instalment amount has changed. Save the payment plan, then generate the link again.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (!finalAmount || finalAmount <= 0) {
      return new Response(
        JSON.stringify({ error: 'Amount must be greater than zero' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const auth = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);

    // Check if payment link already exists
    if (installment.payment_link_id) {
      const existingRes = await fetch(`https://api.razorpay.com/v1/payment_links/${installment.payment_link_id}`, {
        headers: { 'Authorization': `Basic ${auth}` },
      });

      if (existingRes.ok) {
        const existingLink = await existingRes.json();
        const existingAmountInRupees = existingLink.amount / 100;

        // If amount matches and link is still active, reuse it
        if (
          existingLink.status !== 'cancelled' &&
          existingLink.status !== 'expired' &&
          Math.abs(existingAmountInRupees - finalAmount) < 1
        ) {
          return new Response(
            JSON.stringify({ payment_link: existingLink }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Amount changed or link expired — cancel old link if still active
        if (existingLink.status !== 'cancelled' && existingLink.status !== 'expired') {
          try {
            await fetch(`https://api.razorpay.com/v1/payment_links/${installment.payment_link_id}/cancel`, {
              method: 'POST',
              headers: { 'Authorization': `Basic ${auth}` },
            });
            console.log('Cancelled old payment link:', installment.payment_link_id);
          } catch (cancelErr) {
            console.warn('Could not cancel old link, proceeding to create new one');
          }
        }
      }
    }

    const lead = installment.leads;
    const supabaseFunctionsUrl = `${supabaseUrl}/functions/v1/lead-payment-webhook`;

    // Sanitize phone for Razorpay (contact must be 8-14 chars)
    let contact: string | undefined = undefined;
    if (lead?.phone) {
      const raw = String(lead.phone).trim();
      const digits = raw.replace(/[^\d]/g, '');
      if (digits.length >= 8 && digits.length <= 14) {
        contact = raw.startsWith('+') ? `+${digits}` : digits;
      } else {
        console.warn(`Skipping invalid phone for Razorpay: "${raw}" (${digits.length} digits)`);
      }
    }

    // Create Razorpay Payment Link with the final amount
    const linkResponse = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: Math.round(finalAmount * 100), // paise
        currency: 'INR',
        description: `${installment.label} - ${lead?.name || 'Lead Payment'}`,
        customer: {
          name: lead?.name || undefined,
          email: lead?.email || undefined,
          contact,
        },
        notify: {
          sms: !!contact,
          email: !!lead?.email,
        },
        reminder_enable: true,
        notes: {
          installment_id: installmentId,
          lead_id: installment.lead_id,
          installment_number: String(installment.installment_number),
          label: installment.label,
        },
        callback_url: '',
        callback_method: '',
      }),
    });

    if (!linkResponse.ok) {
      const errorData = await linkResponse.text();
      console.error('Razorpay payment link creation failed:', errorData);
      throw new Error('Failed to create Razorpay payment link');
    }

    const paymentLink = await linkResponse.json();
    console.log('Razorpay payment link created:', paymentLink.id);

    // Store payment_link_id on the installment
    await supabase
      .from('lead_installments')
      .update({ payment_link_id: paymentLink.id })
      .eq('id', installmentId);

    return new Response(
      JSON.stringify({ payment_link: paymentLink }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in create-lead-payment-link:', errorMessage);
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
