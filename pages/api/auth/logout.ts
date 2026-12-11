import { randomBytes } from "node:crypto";
import { localLogoutCookie } from "@/lib/localLogout";
import { TRANSACTION_COOKIE, TRANSACTION_PATH, RENEWAL_TRANSACTION_COOKIE } from "@/lib/oidcPolicy";
import type { NextApiRequest, NextApiResponse } from "next";
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).end();
  try {
    const origin = new URL(req.headers.origin || "");
    const expected = new URL(process.env.OIDC_REDIRECT_URI || "").origin;
    if (origin.origin !== expected) return res.status(403).end();
  } catch {
    return res.status(403).end();
  }
  res.setHeader(
    "Set-Cookie",
    [
      `ragent_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      `${TRANSACTION_COOKIE}=; Path=${TRANSACTION_PATH}; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      `${RENEWAL_TRANSACTION_COOKIE}=; Path=${TRANSACTION_PATH}; HttpOnly; SameSite=Lax; Max-Age=0${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
      localLogoutCookie(false, randomBytes(16).toString("hex")),
    ]
  );
  return res.status(204).end();
}
