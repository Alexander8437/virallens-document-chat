import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { readDb } from "./db";

const secret = () => {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET must be set to at least 32 characters");
  return value;
};
export function tokenFor(userId: string) { return jwt.sign({ sub: userId }, secret(), { expiresIn: "7d" }); }
declare global { namespace Express { interface Request { userId?: string } } }
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    const payload = jwt.verify(token, secret()) as jwt.JwtPayload;
    if (!payload.sub) return res.status(401).json({ error: "Unauthorized" });
    const db = await readDb();
    if (!db.users.some(u => u.id === payload.sub)) return res.status(401).json({ error: "Unauthorized" });
    req.userId = payload.sub;
    next();
  } catch { res.status(401).json({ error: "Invalid or expired session" }); }
}
export const id = () => randomUUID();
