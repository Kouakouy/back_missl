import type { Request, Response, NextFunction } from "express";

const ipRequests = new Map<string, { count: number; resetTime: number }>();

export function rateLimiter(limit: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Si on est en mode test/simulation, on peut désactiver ou assouplir le rate limiter
    if (process.env.NODE_ENV === "test") {
      next();
      return;
    }

    const ip = (req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "unknown";
    const now = Date.now();
    const record = ipRequests.get(ip);

    if (!record || now > record.resetTime) {
      ipRequests.set(ip, { count: 1, resetTime: now + windowMs });
      next();
      return;
    }

    if (record.count >= limit) {
      res.status(429).json({
        error: "Trop de requêtes. Veuillez réessayer plus tard."
      });
      return;
    }

    record.count++;
    next();
  };
}
