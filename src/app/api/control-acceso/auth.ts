import "server-only";
import { timingSafeEqual } from "node:crypto";

// The door-access agent on the N3000 server (access-agent/) authenticates
// with its own secret, separate from the attendance agent's.
export function isAuthorizedAccessAgent(request: Request): boolean {
  const secret = process.env.ACCESS_AGENT_SECRET;
  if (!secret) return false;
  const recibido = Buffer.from(request.headers.get("authorization") ?? "");
  const esperado = Buffer.from(`Bearer ${secret}`);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}
