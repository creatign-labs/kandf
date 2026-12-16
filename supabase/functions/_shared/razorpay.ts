// Shared Razorpay helpers. A payment is only accepted when its signature is valid AND the
// order it paid for was created by our server for exactly this purpose, person and amount.

function credentials() {
  const keyId = Deno.env.get("RAZORPAY_KEY_ID");
  const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
  if (!keyId || !keySecret) throw new Error("Razorpay credentials not configured");
  return { keyId, keySecret };
}

export function razorpayAuthHeader(): string {
  const { keyId, keySecret } = credentials();
  return `Basic ${btoa(`${keyId}:${keySecret}`)}`;
}

/** Rupees -> paise, as an integer. */
export function toPaise(rupees: number | string): number {
  return Math.round(Number(rupees) * 100);
}

/** Checks the signature Razorpay Checkout returns for order_id|payment_id. */
export async function verifyCheckoutSignature(
  orderId: string,
  paymentId: string,
  signature: string,
): Promise<boolean> {
  const { keySecret } = credentials();
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(keySecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${orderId}|${paymentId}`));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return expected === signature;
}

export interface RazorpayOrder {
  id: string;
  amount: number; // paise
  currency: string;
  status: string;
  notes: Record<string, string>;
}

/** Reads the order back from Razorpay so its amount and notes can be trusted. */
export async function fetchOrder(orderId: string): Promise<RazorpayOrder> {
  const res = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: razorpayAuthHeader() },
  });
  if (!res.ok) {
    console.error("Razorpay order lookup failed:", res.status, await res.text());
    throw new Error("Could not confirm the payment order");
  }
  const order = await res.json();
  const notes = order.notes && !Array.isArray(order.notes) ? order.notes : {};
  return { id: order.id, amount: Number(order.amount), currency: order.currency, status: order.status, notes };
}

/**
 * True when the order was created for exactly these notes and this amount.
 * Every expected note must match; the amount is compared in paise.
 */
export function orderMatches(
  order: RazorpayOrder,
  expectedNotes: Record<string, string>,
  expectedPaise?: number,
): boolean {
  for (const [k, v] of Object.entries(expectedNotes)) {
    if (String(order.notes[k] ?? "") !== String(v)) return false;
  }
  if (expectedPaise !== undefined && order.amount !== expectedPaise) return false;
  return order.currency === "INR";
}
