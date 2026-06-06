import mongoose, { Schema } from "mongoose";

export type PaymentStatus = "pending" | "validated" | "failed";
export type DuelStatus = "scheduled" | "active" | "closed";

const contestSchema = new Schema(
  {
    name: { type: String, required: true },
    description: { type: String, default: "" },
    rules: { type: String, default: "" },
    bannerUrl: { type: String, default: "" },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

const candidateSchema = new Schema(
  {
    contestId: { type: Schema.Types.ObjectId, ref: "Contest", required: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    candidateNumber: { type: Number, required: true },
    age: { type: Number, required: true },
    region: { type: String, required: true },
    biography: { type: String, default: "" },
    photoUrl: { type: String, required: true },
    galleryUrls: [{ type: String }],
    isActive: { type: Boolean, default: true },
    voteCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

candidateSchema.index({ contestId: 1, candidateNumber: 1 }, { unique: true });

const duelSchema = new Schema(
  {
    contestId: { type: Schema.Types.ObjectId, ref: "Contest", required: true },
    candidateAId: { type: Schema.Types.ObjectId, ref: "Candidate", required: true },
    candidateBId: { type: Schema.Types.ObjectId, ref: "Candidate", required: true },
    status: { type: String, enum: ["scheduled", "active", "closed"], default: "scheduled" },
    scheduledAt: { type: Date },
    closedAt: { type: Date }
  },
  { timestamps: true }
);

const paymentSchema = new Schema(
  {
    reference: { type: String, required: true, unique: true },
    candidateId: { type: Schema.Types.ObjectId, ref: "Candidate", required: true },
    duelId: { type: Schema.Types.ObjectId, ref: "Duel" },
    voteQuantity: { type: Number, required: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: "XOF" },
    method: { type: String, default: "CinetPay" },
    provider: { type: String, default: "cinetpay" },
    providerTransactionId: { type: String },
    status: { type: String, enum: ["pending", "validated", "failed"], default: "pending" },
    paidAt: { type: Date }
  },
  { timestamps: true }
);

const voteSchema = new Schema(
  {
    candidateId: { type: Schema.Types.ObjectId, ref: "Candidate", required: true },
    duelId: { type: Schema.Types.ObjectId, ref: "Duel" },
    paymentId: { type: Schema.Types.ObjectId, ref: "Payment", required: true, unique: true },
    quantity: { type: Number, required: true },
    amount: { type: Number, required: true }
  },
  { timestamps: true }
);

const adminSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true },
    name: { type: String, default: "Administrateur" }
  },
  { timestamps: true }
);

const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "Admin" },
    action: { type: String, required: true },
    entity: { type: String, required: true },
    entityId: { type: String },
    metadata: { type: Schema.Types.Mixed }
  },
  { timestamps: true }
);

export const Contest = mongoose.model("Contest", contestSchema);
export const Candidate = mongoose.model("Candidate", candidateSchema);
export const Duel = mongoose.model("Duel", duelSchema);
export const Payment = mongoose.model("Payment", paymentSchema);
export const Vote = mongoose.model("Vote", voteSchema);
export const Admin = mongoose.model("Admin", adminSchema);
export const AuditLog = mongoose.model("AuditLog", auditLogSchema);
