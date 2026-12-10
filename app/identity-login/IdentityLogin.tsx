"use client";
import { LoginPage } from "@/components/login-page";
import type { SiteConfig } from "@/app/layout";
export default function IdentityLogin({
  uid,
  restartUrl,
  siteConfig,
}: {
  uid: string;
  restartUrl?: string;
  siteConfig: SiteConfig;
}) {
  return (
    <LoginPage
      interactionUid={uid}
      restartUrl={restartUrl}
      siteConfig={siteConfig}
      onLogin={() => {
        throw Error("Central identity must finish issuer interaction");
      }}
    />
  );
}
