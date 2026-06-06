import path from "path";
import fs from "fs";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { ZodError } from "zod";
import { config } from "./config.js";
import { router } from "./routes.js";

export function createApp() {
  const app = express();
  app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" }
  }));
  app.use(cors({ origin: config.frontendUrl, credentials: true }));
  app.use(express.json({
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  }));
  app.use(morgan("dev"));

  // Création et distribution statique du dossier d'upload local
  const uploadsDir = path.join(process.cwd(), "public/uploads");
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  app.use("/uploads", express.static(uploadsDir));

  app.use(router);


  app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: "Validation failed", details: error.flatten() });
      return;
    }
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(message.includes("not found") ? 404 : 500).json({ error: message });
  });

  return app;
}
