import path from "path";
import fs from "fs";
import bcrypt from "bcryptjs";
import { Router } from "express";
import { z } from "zod";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { requireAdmin, signAdminToken, loginSchema, type AuthRequest } from "./auth.js";
import { AuditLog, Candidate, Contest, Duel, Payment, Vote, Admin } from "./models.js";
import { createPaymentIntent, failPayment, initiatePaymentSchema, validatePayment } from "./payment.js";
import { config } from "./config.js";
import { rateLimiter } from "./rateLimit.js";


export const router = Router();

function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown) {
  return schema.parse(body) as z.infer<T>;
}

router.get("/health", (_req, res) => res.json({ ok: true }));

router.post("/auth/login", rateLimiter(5, 60 * 1000), async (req, res) => {
  const input = parseBody(loginSchema, req.body);
  const admin = await Admin.findOne({ email: input.email.toLowerCase() });
  if (!admin || !(await bcrypt.compare(input.password, admin.passwordHash))) {
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }
  res.json({ token: signAdminToken(String(admin._id)), admin: { id: admin._id, email: admin.email, name: admin.name } });
});

router.get("/contests/active", async (_req, res) => {
  const contest = await Contest.findOne({ isActive: true }).sort({ startDate: -1 });
  res.json({ contest });
});

router.get("/candidates", async (req, res) => {
  const filter = req.query.contestId ? { contestId: req.query.contestId, isActive: true } : { isActive: true };
  const candidates = await Candidate.find(filter).sort({ candidateNumber: 1 });
  res.json({ candidates });
});

router.get("/candidates/:id", async (req, res) => {
  const candidate = await Candidate.findById(req.params.id);
  if (!candidate) {
    res.status(404).json({ error: "Candidate not found" });
    return;
  }
  res.json({ candidate });
});

router.get("/duels/active", async (_req, res) => {
  const duels = await Duel.find({ status: "active" })
    .populate("candidateAId candidateBId contestId")
    .sort({ scheduledAt: 1 });
  res.json({ duels });
});

router.get("/duels/:id", async (req, res) => {
  const duel = await Duel.findById(req.params.id).populate("candidateAId candidateBId contestId");
  if (!duel) {
    res.status(404).json({ error: "Duel not found" });
    return;
  }
  res.json({ duel });
});

router.post("/payments/initiate", rateLimiter(10, 60 * 1000), async (req, res) => {
  const input = parseBody(initiatePaymentSchema, req.body);
  const intent = await createPaymentIntent(input);
  res.status(201).json({
    reference: intent.payment.reference,
    amount: intent.payment.amount,
    currency: intent.payment.currency,
    paymentUrl: intent.paymentUrl,
    simulation: intent.simulation
  });
});

router.post("/payments/geniuspay/webhook", async (req, res) => {
  const crypto = await import("crypto");

  // 1. Lire les headers requis selon le guide GeniusPay
  const signature = (req.headers["x-webhook-signature"] ?? req.headers["x-geniuspay-signature"]) as string | undefined;
  const timestamp  = (req.headers["x-webhook-timestamp"]  ?? req.headers["x-geniuspay-timestamp"])  as string | undefined;
  const event      = ((req.headers["x-webhook-event"]     ?? req.headers["x-geniuspay-event"]) as string | undefined)
                     ?? req.body?.event ?? "";

  // 2. Vérifier la présence des headers obligatoires
  if (!signature || !timestamp || !event) {
    console.warn("GeniusPay Webhook: Headers manquants", { signature: !!signature, timestamp: !!timestamp, event: !!event });
    res.status(400).json({ type: "about:blank", title: "Bad Request", status: 400, detail: "Required header is not present." });
    return;
  }

  // 3. Vérifier la signature HMAC (avec rawBody pour correspondance exacte)
  const webhookSecret = config.geniuspay.webhookSecret;
  if (!webhookSecret) {
    if (!config.geniuspay.simulation) {
      console.error("GeniusPay Webhook Error: GENIUSPAY_WEBHOOK_SECRET is not configured!");
      res.status(500).json({ error: "Webhook signature secret is not configured on the server" });
      return;
    }
    // Si en mode simulation et que la clé secrète n'est pas configurée, on bypass
    console.warn("GeniusPay Webhook: Bypass de la signature en mode simulation");
  } else {
    const rawBody = (req as any).rawBody
      ? (req as any).rawBody.toString("utf8")
      : JSON.stringify(req.body);

    const dataToSign = `${timestamp}.${rawBody}`;
    const expected = crypto.createHmac("sha256", webhookSecret).update(dataToSign).digest("hex");

    try {
      const expectedBuf = Buffer.from(expected);
      const signatureBuf = Buffer.from(signature);
      if (expectedBuf.length !== signatureBuf.length || !crypto.timingSafeEqual(expectedBuf, signatureBuf)) {
        console.warn("GeniusPay Webhook: Signature invalide", { event });
        res.status(401).json({ type: "about:blank", title: "Unauthorized", status: 401, detail: "Invalid signature" });
        return;
      }
    } catch {
      res.status(401).json({ type: "about:blank", title: "Unauthorized", status: 401, detail: "Signature verification failed" });
      return;
    }
  }

  // 4. Vérifier le timestamp (protection anti-replay attack — tolérance 5 minutes)
  const currentTime = Math.floor(Date.now() / 1000);
  const timeDiff = Math.abs(currentTime - parseInt(timestamp, 10));
  if (timeDiff > 300) {
    console.warn("GeniusPay Webhook: Timestamp trop ancien", { timeDiff });
    res.status(400).json({ type: "about:blank", title: "Bad Request", status: 400, detail: "Timestamp too old" });
    return;
  }

  // 5. Extraire la référence de la transaction
  const transaction = req.body?.data;
  // Support both nested data.transaction (old doc) and direct data (new webhook integration guide)
  const transactionData = transaction?.transaction ?? transaction;
  const reference: string = transactionData?.metadata?.reference ?? transactionData?.reference ?? "";
  const providerTransactionId: string = String(transactionData?.id ?? "");

  console.log("GeniusPay Webhook reçu", { event, reference, providerTransactionId });

  if (!reference) {
    res.status(400).json({ error: "Missing reference in metadata" });
    return;
  }

  // 6. Traiter selon le type d'événement
  if (event === "payment.success") {
    const result = await validatePayment(reference, providerTransactionId);
    console.log("Paiement validé", { reference, alreadyValidated: result.alreadyValidated });
    res.json({ success: true, message: "Webhook processed successfully", alreadyValidated: result.alreadyValidated });
    return;
  }

  if (event === "payment.failed" || event === "payment.cancelled") {
    await failPayment(reference);
    console.log("Paiement échoué/annulé", { reference, event });
    res.json({ success: true, message: "Webhook processed successfully" });
    return;
  }

  // Événement ignoré (payment.initiated, payment.refunded, webhook.test, etc.)
  console.log("GeniusPay Webhook: Événement ignoré", { event });
  res.json({ success: true, message: "Webhook processed successfully", ignored: true });
});

router.get("/rankings", async (_req, res) => {
  const candidates = await Candidate.find({ isActive: true }).sort({ voteCount: -1, candidateNumber: 1 });
  const totalVotes = candidates.reduce((sum, candidate) => sum + candidate.voteCount, 0);
  res.json({
    totalVotes,
    rankings: candidates.map((candidate, index) => ({
      id: candidate._id,
      rank: index + 1,
      name: `${candidate.firstName} ${candidate.lastName}`,
      candidateNumber: candidate.candidateNumber,
      photoUrl: candidate.photoUrl,
      region: candidate.region,
      voteCount: candidate.voteCount,
      percentage: totalVotes === 0 ? 0 : Math.round((candidate.voteCount / totalVotes) * 10000) / 100
    }))
  });
});

router.get("/stats/summary", async (_req, res) => {
  const [candidateCount, totalVotesAgg, paymentAgg, pendingPayments, failedPayments] = await Promise.all([
    Candidate.countDocuments({ isActive: true }),
    Vote.aggregate([{ $group: { _id: null, total: { $sum: "$quantity" } } }]),
    Payment.aggregate([{ $match: { status: "validated" } }, { $group: { _id: null, amount: { $sum: "$amount" }, count: { $sum: 1 } } }]),
    Payment.countDocuments({ status: "pending" }),
    Payment.countDocuments({ status: "failed" })
  ]);
  res.json({
    candidateCount,
    totalVotes: totalVotesAgg[0]?.total ?? 0,
    totalRevenue: paymentAgg[0]?.amount ?? 0,
    validatedPayments: paymentAgg[0]?.count ?? 0,
    pendingPayments,
    failedPayments
  });
});

const contestSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional(),
  rules: z.string().optional(),
  bannerUrl: z.string().optional(),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  isActive: z.boolean().optional()
});

const candidateSchema = z.object({
  contestId: z.string(),
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  candidateNumber: z.number().int().positive(),
  age: z.number().int().min(16),
  region: z.string().min(2),
  biography: z.string().optional(),
  photoUrl: z.string().url(),
  galleryUrls: z.array(z.string().url()).default([]),
  isActive: z.boolean().optional()
});

const duelSchema = z.object({
  contestId: z.string(),
  candidateAId: z.string(),
  candidateBId: z.string(),
  status: z.enum(["scheduled", "active", "closed"]).optional(),
  scheduledAt: z.coerce.date().optional()
});

router.use("/admin", requireAdmin);

// Configuration Cloudinary et Multer
const isCloudinaryConfigured = !!(
  process.env.CLOUDINARY_CLOUD_NAME &&
  process.env.CLOUDINARY_API_KEY &&
  process.env.CLOUDINARY_API_SECRET
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}

const upload = multer({ storage: multer.memoryStorage() });

router.post("/admin/upload", upload.single("image"), async (req: AuthRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: "Aucun fichier téléversé" });
      return;
    }

    if (isCloudinaryConfigured) {
      // Envoi vers Cloudinary
      const uploadStream = () => {
        return new Promise<string>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "miss-logouale" },
            (error, result) => {
              if (error) return reject(error);
              if (!result) return reject(new Error("Le téléversement Cloudinary a échoué"));
              resolve(result.secure_url);
            }
          );
          stream.end(req.file!.buffer);
        });
      };
      const secureUrl = await uploadStream();
      res.json({ url: secureUrl });
    } else {
      // Envoi en local (repli)
      const ext = path.extname(req.file.originalname);
      const filename = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}${ext}`;
      const localPath = path.join(process.cwd(), "public/uploads", filename);
      await fs.promises.writeFile(localPath, req.file.buffer);

      const apiUrl = `${req.protocol}://${req.get("host")}`;
      const localUrl = `${apiUrl}/uploads/${filename}`;
      res.json({ url: localUrl });
    }
  } catch (error: any) {
    console.error("Erreur de téléversement:", error);
    res.status(500).json({ error: error.message || "Le téléversement a échoué" });
  }
});

router.post("/admin/contests", async (req: AuthRequest, res) => {
  const contest = await Contest.create(parseBody(contestSchema, req.body));
  await AuditLog.create({ actorId: req.adminId, action: "create", entity: "contest", entityId: contest.id });
  res.status(201).json({ contest });
});

router.put("/admin/contests/:id", async (req: AuthRequest, res) => {
  const contest = await Contest.findByIdAndUpdate(req.params.id, parseBody(contestSchema.partial(), req.body), { new: true });
  await AuditLog.create({ actorId: req.adminId, action: "update", entity: "contest", entityId: req.params.id });
  res.json({ contest });
});

router.delete("/admin/contests/:id", async (req: AuthRequest, res) => {
  await Contest.findByIdAndUpdate(req.params.id, { isActive: false });
  await AuditLog.create({ actorId: req.adminId, action: "disable", entity: "contest", entityId: req.params.id });
  res.status(204).end();
});

router.post("/admin/candidates", async (req: AuthRequest, res) => {
  const candidate = await Candidate.create(parseBody(candidateSchema, req.body));
  await AuditLog.create({ actorId: req.adminId, action: "create", entity: "candidate", entityId: candidate.id });
  res.status(201).json({ candidate });
});

router.put("/admin/candidates/:id", async (req: AuthRequest, res) => {
  const candidate = await Candidate.findByIdAndUpdate(req.params.id, parseBody(candidateSchema.partial(), req.body), { new: true });
  await AuditLog.create({ actorId: req.adminId, action: "update", entity: "candidate", entityId: req.params.id });
  res.json({ candidate });
});

router.delete("/admin/candidates/:id", async (req: AuthRequest, res) => {
  await Candidate.findByIdAndUpdate(req.params.id, { isActive: false });
  await AuditLog.create({ actorId: req.adminId, action: "disable", entity: "candidate", entityId: req.params.id });
  res.status(204).end();
});

router.post("/admin/duels", async (req: AuthRequest, res) => {
  const input = parseBody(duelSchema, req.body);
  if (input.candidateAId === input.candidateBId) {
    res.status(400).json({ error: "A duel needs two different candidates" });
    return;
  }
  const duel = await Duel.create(input);
  await AuditLog.create({ actorId: req.adminId, action: "create", entity: "duel", entityId: duel.id });
  res.status(201).json({ duel });
});

router.put("/admin/duels/:id", async (req: AuthRequest, res) => {
  const duel = await Duel.findByIdAndUpdate(req.params.id, parseBody(duelSchema.partial(), req.body), { new: true });
  await AuditLog.create({ actorId: req.adminId, action: "update", entity: "duel", entityId: req.params.id });
  res.json({ duel });
});

router.get("/admin/votes", async (_req, res) => {
  const votes = await Vote.find().populate("candidateId duelId paymentId").sort({ createdAt: -1 }).limit(500);
  res.json({ votes });
});

router.get("/admin/payments", async (_req, res) => {
  const payments = await Payment.find().populate("candidateId duelId").sort({ createdAt: -1 }).limit(500);
  res.json({ payments });
});

router.get("/admin/contests", async (_req, res) => {
  const contests = await Contest.find().sort({ createdAt: -1 });
  res.json({ contests });
});

router.get("/admin/candidates", async (req, res) => {
  const filter = req.query.contestId ? { contestId: req.query.contestId } : {};
  const candidates = await Candidate.find(filter).sort({ candidateNumber: 1 });
  res.json({ candidates });
});

router.get("/admin/duels", async (_req, res) => {
  const duels = await Duel.find().populate("candidateAId candidateBId contestId").sort({ createdAt: -1 });
  res.json({ duels });
});

const adminCreateSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2).optional()
});

router.get("/admin/admins", async (_req, res) => {
  const admins = await Admin.find().select("-passwordHash").sort({ createdAt: -1 });
  res.json({ admins });
});

router.post("/admin/admins", async (req: AuthRequest, res) => {
  const input = parseBody(adminCreateSchema, req.body);
  const existing = await Admin.findOne({ email: input.email.toLowerCase() });
  if (existing) {
    res.status(409).json({ error: "Un admin avec cet email existe déjà" });
    return;
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  const admin = await Admin.create({
    email: input.email.toLowerCase(),
    passwordHash,
    name: input.name ?? "Administrateur"
  });
  await AuditLog.create({ actorId: req.adminId, action: "create", entity: "admin", entityId: admin.id });
  res.status(201).json({ admin: { _id: admin._id, email: admin.email, name: admin.name } });
});

router.delete("/admin/admins/:id", async (req: AuthRequest, res) => {
  if (req.params.id === req.adminId) {
    res.status(400).json({ error: "Impossible de supprimer votre propre compte" });
    return;
  }
  const admin = await Admin.findByIdAndDelete(req.params.id);
  if (!admin) {
    res.status(404).json({ error: "Admin not found" });
    return;
  }
  await AuditLog.create({ actorId: req.adminId, action: "delete", entity: "admin", entityId: req.params.id });
  res.status(204).end();
});
