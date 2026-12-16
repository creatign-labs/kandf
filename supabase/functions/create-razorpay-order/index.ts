import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { razorpayAuthHeader, toPaise } from "../_shared/razorpay.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const GST_RATE = 0.18;

// The amount is never taken from the request: it is worked out here from the stored
// course fee or the stored instalment.
const orderSchema = z.object({
  scheduleId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  batchId: z.string().uuid().optional(),
}).passthrough();

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);
    const { data: { user }, error: authError } = await supabase.auth.getUser(authHeader.replace('Bearer ', ''));
    if (authError || !user) return json({ error: 'Unauthorized' }, 401);

    const parsed = orderSchema.safeParse(await req.json());
    if (!parsed.success) return json({ error: 'Invalid input', details: parsed.error.flatten() }, 400);
    const { scheduleId, courseId, batchId } = parsed.data;

    let amountPaise: number;
    let notes: Record<string, string>;
    let receipt: string;

    if (scheduleId) {
      // Instalment payment by the student who owes it
      const { data: schedule } = await supabase
        .from('payment_schedules')
        .select('id, student_id, enrollment_id, status, amount')
        .eq('id', scheduleId)
        .maybeSingle();
      if (!schedule) return json({ error: 'Payment schedule not found' }, 404);
      if (schedule.student_id !== user.id) return json({ error: 'Forbidden' }, 403);
      if (schedule.status === 'paid') return json({ error: 'This payment has already been completed' }, 400);

      amountPaise = toPaise(schedule.amount);
      notes = { type: 'schedule_payment', scheduleId, studentId: user.id, enrollmentId: schedule.enrollment_id };
      receipt = `sch_${scheduleId.substring(0, 8)}_${Date.now()}`;
    } else {
      // Full course fee
      if (!courseId || !batchId) return json({ error: 'Invalid input' }, 400);
      const { data: course } = await supabase
        .from('courses').select('id, base_fee, is_archived').eq('id', courseId).maybeSingle();
      if (!course || course.is_archived) return json({ error: 'Course not found' }, 404);
      const { data: batch } = await supabase
        .from('batches').select('id, course_id').eq('id', batchId).maybeSingle();
      if (!batch || batch.course_id !== courseId) return json({ error: 'Batch not found for this course' }, 404);

      amountPaise = toPaise(Number(course.base_fee) * (1 + GST_RATE));
      notes = { type: 'course_enrollment', courseId, batchId, studentId: user.id };
      receipt = `crs_${user.id.substring(0, 8)}_${Date.now()}`;
    }

    if (!amountPaise || amountPaise < 100) return json({ error: 'Nothing to pay' }, 400);

    const orderResponse = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { 'Authorization': razorpayAuthHeader(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
    });

    if (!orderResponse.ok) {
      console.error('Razorpay order creation failed:', await orderResponse.text());
      throw new Error('Failed to create Razorpay order');
    }

    const order = await orderResponse.json();
    return json({ order });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in create-razorpay-order:', errorMessage);
    return json({ error: errorMessage }, 500);
  }
});
