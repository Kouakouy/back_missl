import dotenv from "dotenv";

dotenv.config();

export const config = {
  port: Number(process.env.PORT ?? 4000),
  mongoUri: process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/miss-vote",
  jwtSecret: process.env.JWT_SECRET ?? "dev-secret",
  frontendUrl: process.env.FRONTEND_URL ?? "http://localhost:3000",
  geniuspay: {
    apiKey: process.env.GENIUSPAY_API_KEY ?? "",
    apiSecret: process.env.GENIUSPAY_API_SECRET ?? "",
    webhookSecret: process.env.GENIUSPAY_WEBHOOK_SECRET ?? "",
    successUrl: process.env.GENIUSPAY_SUCCESS_URL ?? "http://localhost:3001/confirmation",
    errorUrl: process.env.GENIUSPAY_ERROR_URL ?? "http://localhost:3001/confirmation?status=error",
    simulation: process.env.GENIUSPAY_SIMULATION !== "false"
  }
};
