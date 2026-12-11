import { isLocallySignedOut } from "@/lib/localLogout";
import type { NextApiRequest, NextApiResponse } from "next";
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") return res.status(405).end();
  return res.json({ signedOut: isLocallySignedOut(req.cookies) });
}
