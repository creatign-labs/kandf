import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { createHmac } from "https://deno.land/std@0.177.0/node/crypto.ts";
import { z } from "https://deno.land/x/zod@v3.22.4/mod.ts";
import { fetchOrder, orderMatches } from "../_shared/razorpay.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const paymentSchema = z.object({
  razorpay_order_id: z.string().min(1),
  razorpay_payment_id: z.string().min(1),
  razorpay_signature: z.string().min(1),
  courseId: z.string().uuid(),
  batchId: z.string().uuid(),
}).passthrough();

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET');
    
    if (!razorpayKeySecret) {
      throw new Error('Razorpay secret not configured');
    }
    
    const supabase = createClient(supabaseUrl, supabaseKey);
    
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: { user }, error: authError } = await supabase.auth.getUser(
      authHeader.replace('Bearer ', '')
    );
    
    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate input
    const body = await req.json();
    const validationResult = paymentSchema.safeParse(body);
    
    if (!validationResult.success) {
      return new Response(
        JSON.stringify({ error: 'Invalid input', details: validationResult.error.flatten() }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { 
      razorpay_order_id, 
      razorpay_payment_id, 
      razorpay_signature,
      courseId,
      batchId,
    } = validationResult.data;
    
    console.log('Verifying payment for user:', user.id);

    // Verify signature
    const generated_signature = createHmac('sha256', razorpayKeySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (generated_signature !== razorpay_signature) {
      throw new Error('Invalid payment signature');
    }

    // The order must be one our server created for this student, course and batch.
    // The amounts recorded come from that order, never from the request.
    const order = await fetchOrder(razorpay_order_id);
    if (!orderMatches(order, { type: 'course_enrollment', studentId: user.id, courseId, batchId })) {
      console.error('Order does not match this enrollment:', razorpay_order_id);
      return new Response(
        JSON.stringify({ error: 'This payment does not belong to this enrollment' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    const totalAmount = order.amount / 100;
    const amount = Math.round((totalAmount / 1.18) * 100) / 100;
    const gstAmount = Math.round((totalAmount - amount) * 100) / 100;

    // A payment can only be used once
    const { data: alreadyRecorded } = await supabase
      .from('payments').select('id, enrollment_id').eq('stripe_payment_id', razorpay_payment_id).maybeSingle();
    if (alreadyRecorded) {
      return new Response(
        JSON.stringify({ success: true, payment: alreadyRecorded, message: 'Already recorded' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Generate student ID using database function
    const { data: studentIdData, error: studentIdError } = await supabase
      .rpc('generate_student_id', { p_course_id: courseId });

    if (studentIdError) {
      console.error('Student ID generation error:', studentIdError);
    }

    const generatedStudentId = studentIdData || null;
    console.log('Generated student ID:', generatedStudentId);

    // Create enrollment with custom student code and payment flags
    const { data: enrollment, error: enrollmentError } = await supabase
      .from('enrollments')
      .insert({
        student_id: user.id,
        course_id: courseId,
        batch_id: batchId,
        status: 'active',
        progress: 0,
        student_code: generatedStudentId,
        is_advance_payment: false,
        payment_completed: true,
      })
      .select()
      .single();

    if (enrollmentError) {
      console.error('Enrollment error:', enrollmentError);
      throw new Error('Failed to create enrollment');
    }

    console.log('Enrollment created:', enrollment);

    // Generate invoice number using database function
    const { data: invoiceNumber, error: invoiceError } = await supabase
      .rpc('generate_invoice_number');

    if (invoiceError) {
      console.error('Invoice number generation error:', invoiceError);
    }

    console.log('Generated invoice number:', invoiceNumber);

    // Create payment record with invoice number
    const { data: payment, error: paymentError } = await supabase
      .from('payments')
      .insert({
        student_id: user.id,
        enrollment_id: enrollment.id,
        amount,
        gst_amount: gstAmount,
        total_amount: totalAmount,
        payment_method: 'razorpay',
        status: 'completed',
        stripe_payment_id: razorpay_payment_id,
        invoice_number: invoiceNumber || null,
      })
      .select()
      .single();

    if (paymentError) {
      console.error('Payment record error:', paymentError);
      throw new Error('Failed to create payment record');
    }

    console.log('Payment record created:', payment);

    // Update batch available seats
    const { error: batchError } = await supabase.rpc('decrement_batch_seats', {
      batch_id: batchId
    });

    if (batchError) {
      console.error('Batch update error:', batchError);
    }

    // Send branded payment success + enrollment confirmation emails (fire-and-forget)
    try {
      const { data: profile } = await supabase.from('profiles').select('first_name, last_name, email').eq('id', user.id).single();
      const { data: course } = await supabase.from('courses').select('title').eq('id', courseId).single();
      const recipientName = profile ? [profile.first_name, profile.last_name].filter(Boolean).join(' ') : 'there';
      const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
      const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
      if (profile?.email) {
        await fetch(`${supabaseUrl}/functions/v1/send-branded-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({
            template: 'payment_success', to: profile.email,
            data: { name: recipientName, amount: totalAmount, invoice_number: invoiceNumber, payment_id: razorpay_payment_id, course_title: course?.title },
          }),
        });
        await fetch(`${supabaseUrl}/functions/v1/send-branded-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${serviceRoleKey}` },
          body: JSON.stringify({
            template: 'enrollment_confirmation', to: profile.email,
            data: { name: recipientName, course_title: course?.title, student_code: enrollment.student_code },
          }),
        });
      }
    } catch (e) { console.error('Branded email send failed:', e); }

    return new Response(
      JSON.stringify({ 
        success: true, 
        enrollment,
        payment 
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error in verify-razorpay-payment:', errorMessage);
    return new Response(
      JSON.stringify({ error: errorMessage }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
