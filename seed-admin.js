#!/usr/bin/env node

/**
 * Script pour initialiser la plateforme Miss Logoualé.
 * Crée le compte administrateur ET le concours principal.
 *
 * Usage :
 *   node seed-admin.js
 *
 * Exemples :
 *   node seed-admin.js
 *   ADMIN_EMAIL=admin@miss.com ADMIN_PASSWORD=secret123 node seed-admin.js
 */

import { config } from "dotenv";
import mongoose, { Schema } from "mongoose";
import bcrypt from "bcryptjs";
import { createInterface } from "readline";

config(); // charge le .env

/* ------------------------------------------------------------------ */
/*  Modèles                                                            */
/* ------------------------------------------------------------------ */

const adminSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true },
  passwordHash: { type: String, required: true },
  name: { type: String, default: "Administrateur" },
}, { timestamps: true });

const contestSchema = new Schema({
  name: { type: String, required: true },
  description: { type: String, default: "" },
  rules: { type: String, default: "" },
  bannerUrl: { type: String, default: "" },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

const Admin = mongoose.model("Admin", adminSchema);
const Contest = mongoose.model("Contest", contestSchema);

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

async function main() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error("❌ MONGODB_URI non défini. Vérifiez votre fichier .env");
    process.exit(1);
  }

  console.log("╔══════════════════════════════════════════╗");
  console.log("║     🏆  Miss Logoualé — Initialisation   ║");
  console.log("╚══════════════════════════════════════════╝\n");

  let email = process.env.ADMIN_EMAIL || "";
  let password = process.env.ADMIN_PASSWORD || "";
  let name = process.env.ADMIN_NAME || "";

  if (!email) {
    email = await ask("📧 Email de l'admin : ");
  }
  if (!password) {
    password = await ask("🔒 Mot de passe (min 8 caractères) : ");
  }
  if (!name) {
    name = (await ask("👤 Nom (laisser vide pour « Administrateur ») : ")) || "Administrateur";
  }

  if (!email || !password) {
    console.error("❌ Email et mot de passe sont requis.");
    process.exit(1);
  }

  if (password.length < 8) {
    console.error("❌ Le mot de passe doit contenir au moins 8 caractères.");
    process.exit(1);
  }

  console.log("\n⏳ Connexion à MongoDB...");
  await mongoose.connect(mongoUri);
  console.log("✅ Connecté à MongoDB\n");

  /* -- Admin --------------------------------------------------------- */
  const passwordHash = await bcrypt.hash(password, 12);
  const adminResult = await Admin.updateOne(
    { email: email.toLowerCase() },
    { email: email.toLowerCase(), passwordHash, name },
    { upsert: true }
  );

  if (adminResult.upsertedCount > 0) {
    console.log("🎉 Admin créé !");
  } else {
    console.log("🔄 Admin mis à jour.");
  }
  console.log(`   📧 Email : ${email.toLowerCase()}`);
  console.log(`   👤 Nom   : ${name}`);

  /* -- Concours Miss Logoualé ---------------------------------------- */
  const existingContest = await Contest.findOne({ name: "Miss Logoualé" });

  if (existingContest) {
    console.log(`\n🔄 Concours « Miss Logoualé » existe déjà (ID: ${existingContest._id})`);
  } else {
    const now = new Date();
    const endDate = new Date(now);
    endDate.setMonth(endDate.getMonth() + 3); // 3 mois par défaut

    const contest = await Contest.create({
      name: "Miss Logoualé",
      description: "Concours de beauté Miss Logoualé — Votez pour votre candidate préférée et soutenez-la dans cette compétition !",
      rules: "Chaque vote coûte 100 FCFA. Vous pouvez voter autant de fois que vous le souhaitez pour la candidate de votre choix.",
      bannerUrl: "",
      startDate: now,
      endDate,
      isActive: true,
    });
    console.log(`\n🏆 Concours « Miss Logoualé » créé !`);
    console.log(`   📋 ID     : ${contest._id}`);
    console.log(`   📅 Début  : ${now.toLocaleDateString("fr-FR")}`);
    console.log(`   📅 Fin    : ${endDate.toLocaleDateString("fr-FR")}`);
  }

  console.log("\n══════════════════════════════════════════");
  console.log("✅ Tout est prêt ! Connectez-vous sur /admin");
  console.log("══════════════════════════════════════════\n");

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Erreur :", err.message);
  process.exit(1);
});
