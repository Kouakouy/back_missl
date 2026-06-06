import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "./config.js";
import { Admin } from "./models.js";

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8)
});

export type AuthRequest = Request & { adminId?: string };

export function signAdminToken(adminId: string) {
  return jwt.sign({ sub: adminId, role: "admin" }, config.jwtSecret, { expiresIn: "8h" });
}

export async function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.header("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;

  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret) as { sub: string };
    const exists = await Admin.exists({ _id: payload.sub });
    if (!exists) {
      res.status(401).json({ error: "Invalid token" });
      return;
    }
    req.adminId = payload.sub;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}
