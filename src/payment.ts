import { nanoid } from "nanoid";
import { z } from "zod";
import { config } from "./config.js";
import { Candidate, Payment, Vote } from "./models.js";

export const VOTE_PRICE = 1000; // 1000 FCFA par vote (minimum GeniusPay : 1000 FCFA)

export const initiatePaymentSchema = z.object({
  candidateId: z.string(),
  duelId: z.string().optional(),
  voteQuantity: z.number().int().positive().max(10000),
  customerName: z.string().min(2).optional(),
  customerEmail: z.string().email().optional(),
  paymentMethod: z.string().optional()
});

export function calculateAmount(voteQuantity: number) {
  return voteQuantity * VOTE_PRICE;
}

const GENIUSPAY_BASE_URL = "https://pay.genius.ci/api/v1/merchant";

export async function createPaymentIntent(input: z.infer<typeof initiatePaymentSchema>) {
  const candidate = await Candidate.findOne({ _id: input.candidateId, isActive: true });
  if (!candidate) {
    throw new Error("Candidate not found");
  }

  const reference = `MISS-${Date.now()}-${nanoid(8).toUpperCase()}`;
  const amount = calculateAmount(input.voteQuantity);

  const payment = await Payment.create({
    reference,
    candidateId: input.candidateId,
    duelId: input.duelId,
    voteQuantity: input.voteQuantity,
    amount,
    method: input.paymentMethod ?? "GeniusPay"
  });

  // Mode simulation (pas de clés réelles)
  if (config.geniuspay.simulation) {
    return {
      payment,
      paymentUrl: `${config.geniuspay.successUrl}?reference=${reference}&status=pending`,
      simulation: true
    };
  }

  // Appel réel à l'API GeniusPay
  const body: Record<string, unknown> = {
    amount,
    description: `Vote pour ${candidate.firstName} ${candidate.lastName} — ${input.voteQuantity} vote(s)`,
    success_url: `${config.geniuspay.successUrl}?reference=${reference}`,
    error_url: `${config.geniuspay.errorUrl}&reference=${reference}`,
    metadata: {
      reference,
      candidateId: String(input.candidateId),
      duelId: input.duelId ?? null,
      voteQuantity: input.voteQuantity
    }
  };

  if (input.customerName) {
    body.customer = {
      name: input.customerName,
      ...(input.customerEmail ? { email: input.customerEmail } : {})
    };
  }

  if (input.paymentMethod) {
    body.payment_method = input.paymentMethod;
  }

  const response = await fetch(`${GENIUSPAY_BASE_URL}/payments`, {
    method: "POST",
    headers: {
      "X-API-Key": config.geniuspay.apiKey,
      "X-API-Secret": config.geniuspay.apiSecret,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(`GeniusPay error: ${JSON.stringify(error)}`);
  }

  console.log("GeniusPay Response URL:", response.url);
  console.log("GeniusPay Response Status:", response.status);
  console.log("GeniusPay API Key Prefix:", config.geniuspay.apiKey ? config.geniuspay.apiKey.slice(0, 12) : "MISSING", "Length:", config.geniuspay.apiKey.length);
  console.log("GeniusPay API Secret Prefix:", config.geniuspay.apiSecret ? config.geniuspay.apiSecret.slice(0, 12) : "MISSING", "Length:", config.geniuspay.apiSecret.length);

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    console.error("GeniusPay non-JSON response body:", text);
    throw new Error(`GeniusPay returned non-JSON response: ${text.slice(0, 300)}`);
  }

  const checkoutUrl: string = data?.data?.checkout_url ?? data?.data?.payment_url;

  if (!checkoutUrl) {
    throw new Error("GeniusPay did not return a checkout URL");
  }

  return {
    payment,
    paymentUrl: checkoutUrl,
    simulation: false
  };
}

export async function validatePayment(reference: string, providerTransactionId?: string) {
  const payment = await Payment.findOne({ reference });
  if (!payment) {
    throw new Error("Payment not found");
  }

  if (payment.status === "validated") {
    return { payment, alreadyValidated: true };
  }

  payment.status = "validated";
  payment.providerTransactionId = providerTransactionId ?? payment.providerTransactionId;
  payment.paidAt = new Date();
  await payment.save();

  await Vote.create({
    candidateId: payment.candidateId,
    duelId: payment.duelId,
    paymentId: payment._id,
    quantity: payment.voteQuantity,
    amount: payment.amount
  });

  await Candidate.updateOne({ _id: payment.candidateId }, { $inc: { voteCount: payment.voteQuantity } });
  return { payment, alreadyValidated: false };
}

export async function failPayment(reference: string) {
  return Payment.findOneAndUpdate({ reference, status: "pending" }, { status: "failed" }, { new: true });
}
