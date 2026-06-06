#!/usr/bin/env node

/**
 * Script pour initialiser ou mettre à jour le concours principal Miss Logoualé.
 *
 * Usage :
 *   node seed-contest.js
 */

import { config } from "dotenv";
import mongoose, { Schema } from "mongoose";
import { createInterface } from "readline";

config(); // charge le .env

/* ------------------------------------------------------------------ */
/*  Modèles                                                            */
/* ------------------------------------------------------------------ */

const contestSchema = new Schema({
  name: { type: String, required: true },
  description: { type: String, default: "" },
  rules: { type: String, default: "" },
  bannerUrl: { type: String, default: "" },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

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

function formatDate(date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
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
  console.log("║     🏆  Miss Logoualé — Concours         ║");
  console.log("╚══════════════════════════════════════════╝\n");

  // Valeurs par défaut
  const defaultName = "Miss Logoualé";
  const defaultDesc = "Concours de beauté Miss Logoualé — Votez pour votre candidate préférée et soutenez-la dans cette compétition !";
  const defaultRules = "Chaque vote coûte 100 FCFA. Vous pouvez voter autant de fois que vous le souhaitez pour la candidate de votre choix.";
  const defaultBanner = "";
  
  const now = new Date();
  const defaultStartDateStr = formatDate(now);
  
  const future = new Date(now);
  future.setMonth(future.getMonth() + 3);
  const defaultEndDateStr = formatDate(future);

  // Saisie utilisateur
  const name = (await ask(`🏆 Nom du concours [${defaultName}] : `)) || defaultName;
  const description = (await ask(`📋 Description [${defaultDesc}] : `)) || defaultDesc;
  const rules = (await ask(`⚖️ Règlements [${defaultRules}] : `)) || defaultRules;
  const bannerUrl = (await ask(`🖼️ URL de la bannière [${defaultBanner}] : `)) || defaultBanner;
  const startDateStr = (await ask(`📅 Date de début (AAAA-MM-JJ) [${defaultStartDateStr}] : `)) || defaultStartDateStr;
  const endDateStr = (await ask(`📅 Date de fin (AAAA-MM-JJ) [${defaultEndDateStr}] : `)) || defaultEndDateStr;
  const activeInput = (await ask(`🟢 Concours actif ? (o/n) [o] : `)) || "o";

  const isActive = activeInput.toLowerCase() === "o" || activeInput.toLowerCase() === "oui" || activeInput.toLowerCase() === "y" || activeInput.toLowerCase() === "yes";

  const startDate = new Date(startDateStr);
  const endDate = new Date(endDateStr);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    console.error("❌ Format de date invalide. Veuillez utiliser le format AAAA-MM-JJ.");
    process.exit(1);
  }

  console.log("\n⏳ Connexion à MongoDB...");
  await mongoose.connect(mongoUri);
  console.log("✅ Connecté à MongoDB\n");

  console.log("⏳ Configuration du concours...");
  
  const contestResult = await Contest.findOneAndUpdate(
    { name: name.trim() },
    {
      name: name.trim(),
      description,
      rules,
      bannerUrl,
      startDate,
      endDate,
      isActive,
    },
    { upsert: true, new: true }
  );

  console.log(`\n🏆 Concours « ${contestResult.name} » configuré avec succès !`);
  console.log(`   📋 ID          : ${contestResult._id}`);
  console.log(`   📅 Début       : ${contestResult.startDate.toLocaleDateString("fr-FR")}`);
  console.log(`   📅 Fin         : ${contestResult.endDate.toLocaleDateString("fr-FR")}`);
  console.log(`   🟢 Actif       : ${contestResult.isActive ? "Oui" : "Non"}`);
  console.log(`   🖼️ Bannière    : ${contestResult.bannerUrl || "Aucune"}`);

  console.log("\n══════════════════════════════════════════");
  console.log("✅ Concours prêt !");
  console.log("══════════════════════════════════════════\n");

  await mongoose.disconnect();
  process.exit(0);
}

main().catch((err) => {
  console.error("❌ Erreur :", err.message);
  process.exit(1);
});
