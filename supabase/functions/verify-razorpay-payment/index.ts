// Supabase Edge Function: verify-razorpay-payment
// Handles BOTH 'advance' (first 50%) and 'final' (last 50%) payments securely.
// Security guarantees:
//   1. Computes expected amount server-side in paise (client cannot spoof amount).
//   2. Verifies payment directly against Razorpay API using RAZORPAY_KEY_SECRET.
//   3. Enforces UNIQUE razorpay_payment_id (prevents replay attacks across orders).
//   4. Writes tamper-proof audit row into public.payments (who paid, email, tracking ID, stage).
//   5. ONLY updates leads.advance_paid / leads.final_paid & status AFTER Razorpay confirms payment.
//
// Deploy:
//   supabase functions deploy verify-razorpay-payment
// Secrets (set in Supabase Dashboard → Edge Functions → Secrets — NEVER in frontend):
//   RAZORPAY_KEY_ID
//   RAZORPAY_KEY_SECRET
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY

import { serve } from 'https://deno.land/std@0.177.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: cors });
  }

  try {
    const body = await req.json();
    const tracking_id = String(body.tracking_id || '').trim().toUpperCase();
    const email = String(body.email || '').trim().toLowerCase();
    const stage = body.stage === 'final' ? 'final' : (body.stage === 'advance' ? 'advance' : '');
    const razorpay_payment_id = String(body.razorpay_payment_id || '').trim();
    const razorpay_order_id = String(body.razorpay_order_id || '').trim() || null;

    if (!tracking_id || !email || !stage || !/^pay_[A-Za-z0-9]+$/.test(razorpay_payment_id)) {
      return new Response(JSON.stringify({ error: 'Invalid payment payload' }), { status: 400, headers: cors });
    }

    const keyId = Deno.env.get('RAZORPAY_KEY_ID') || '';
    const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET') || '';
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';

    if (!keyId || !keySecret || !supabaseUrl || !serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Server payment secrets not configured' }), { status: 500, headers: cors });
    }

    const sb = createClient(supabaseUrl, serviceRoleKey);

    // 1. Lookup order & confirm matching email
    const { data: lead, error: leadErr } = await sb
      .from('leads')
      .select('id, tracking_id, email, advance_amount, final_amount, advance_paid, final_paid, status')
      .eq('tracking_id', tracking_id)
      .single();

    if (leadErr || !lead || String(lead.email || '').toLowerCase() !== email) {
      return new Response(JSON.stringify({ error: 'Order not found' }), { status: 404, headers: cors });
    }

    // Check stage eligibility
    if (stage === 'advance' && lead.advance_paid) {
      return new Response(JSON.stringify({ ok: true, verified: true, already_paid: true }), { status: 200, headers: cors });
    }
    if (stage === 'final' && lead.final_paid) {
      return new Response(JSON.stringify({ ok: true, verified: true, already_paid: true }), { status: 200, headers: cors });
    }
    if (stage === 'final' && !lead.advance_paid) {
      return new Response(JSON.stringify({ error: 'Advance payment must be verified first' }), { status: 400, headers: cors });
    }

    // 2. Anti-replay: ensure this Razorpay payment ID has NOT been used before
    const { data: existingPay } = await sb
      .from('payments')
      .select('id, tracking_id, stage, status')
      .eq('razorpay_payment_id', razorpay_payment_id)
      .maybeSingle();

    if (existingPay) {
      return new Response(
        JSON.stringify({ error: 'Payment ID already recorded for another order/stage' }),
        { status: 409, headers: cors }
      );
    }

    // 3. Server-computed exact 50% in paise (499 -> 24950, 999 -> 49950)
    const exactTotal = Number(lead.advance_amount || 0) + Number(lead.final_amount || 0);
    const totalPaise = Math.round(exactTotal * 100);
    const firstPaise = Math.floor(totalPaise / 2);
    const secondPaise = totalPaise - firstPaise;
    const expectedPaise = stage === 'advance' ? firstPaise : secondPaise;

    // 4. Verify directly against Razorpay API using secret key
    const auth = btoa(`${keyId}:${keySecret}`);
    const rzpRes = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`,
      { headers: { Authorization: `Basic ${auth}` } }
    );
    if (!rzpRes.ok) {
      return new Response(JSON.stringify({ error: 'Razorpay verification API rejected payment ID' }), { status: 400, headers: cors });
    }
    const payment = await rzpRes.json();

    if (
      payment.currency !== 'INR' ||
      Number(payment.amount) !== expectedPaise ||
      !['captured', 'authorized'].includes(payment.status)
    ) {
      // Log rejected/mismatched attempt for admin inspection
      await sb.from('payments').insert({
        lead_id: lead.id,
        tracking_id: lead.tracking_id,
        email,
        stage,
        amount_paise: Number(payment.amount || 0),
        amount_rupees: Number(payment.amount || 0) / 100,
        currency: String(payment.currency || 'INR'),
        razorpay_payment_id,
        razorpay_order_id,
        method: String(payment.method || ''),
        status: 'rejected',
        verified_by: 'razorpay_api',
      });
      return new Response(JSON.stringify({ error: 'Payment amount, currency, or capture status mismatch' }), { status: 400, headers: cors });
    }

    // 5. Record verified payment in public.payments
    const nowIso = new Date().toISOString();
    const { error: payInsErr } = await sb.from('payments').insert({
      lead_id: lead.id,
      tracking_id: lead.tracking_id,
      email,
      stage,
      amount_paise: expectedPaise,
      amount_rupees: expectedPaise / 100,
      currency: 'INR',
      razorpay_payment_id,
      razorpay_order_id,
      method: String(payment.method || 'upi'),
      status: 'verified',
      verified_by: 'razorpay_api',
      verified_at: nowIso,
    });

    if (payInsErr) {
      return new Response(JSON.stringify({ error: 'Could not save payment record (duplicate or DB error)' }), { status: 409, headers: cors });
    }

    // 6. Update lead status ONLY after verified payment is recorded
    const leadPatch = stage === 'advance'
      ? { advance_paid: true, advance_paid_at: nowIso, status: 'advance_paid' }
      : { final_paid: true, final_paid_at: nowIso, status: 'final_paid' };

    const { error: updErr } = await sb.from('leads').update(leadPatch).eq('id', lead.id);
    if (updErr) {
      return new Response(JSON.stringify({ error: 'Payment logged, but failed to update order status' }), { status: 500, headers: cors });
    }

    return new Response(
      JSON.stringify({
        ok: true,
        verified: true,
        stage,
        payment_id: razorpay_payment_id,
        amount_rupees: expectedPaise / 100,
        new_status: leadPatch.status,
      }),
      { status: 200, headers: cors }
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: cors });
  }
});
