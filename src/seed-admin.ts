import bcrypt from "bcryptjs";
import { connectDb } from "./db.js";
import { Admin } from "./models.js";

const email = process.env.ADMIN_EMAIL;
const password = process.env.ADMIN_PASSWORD;

if (!email || !password) {
  throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required");
}

await connectDb();
await Admin.updateOne(
  { email: email.toLowerCase() },
  { email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 12), name: "Administrateur" },
  { upsert: true }
);
console.log(`Admin ready: ${email}`);
process.exit(0);
