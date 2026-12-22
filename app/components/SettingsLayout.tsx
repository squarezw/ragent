"use client";

import { hasSystemSuperAdminRole } from "@/lib/clientPermissions";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { createPortal } from "react-dom";
import { useSidebar } from "@/components/ui/sidebar";
import { createContext, useContext, Suspense, type ReactNode } from "react";
import {
  Bot,
  Tags,
  Github,
  TriangleAlert,
  Coins,
  Mail,
  Building2,
  Palette,
  type LucideIcon,
} from "lucide-react";

const SECTION_PARAM = "section";

export const SettingsMenuTarget = createContext<HTMLDivElement | null>(null);

export type SettingsSection = {
  id: string;
  title: string;
  icon: LucideIcon;
  content: ReactNode;
};

type Props = {
  sections: SettingsSection[];
  system?: boolean;
  footer?: ReactNode;
  dirty?: boolean;
};

export default function SettingsLayout(props: Props) {
  return (
    <Suspense fallback={null}>
      <SettingsContent {...props} />
    </Suspense>
  );
}

function SettingsContent({ sections, system, footer, dirty }: Props) {
  const params = useSearchParams();
  const systemLabels = useTranslations("systemSettings");
  const active =
    sections.find((item) => item.id === params?.get(SECTION_PARAM)) ??
    (system ? undefined : sections[0]);
  const target = useContext(SettingsMenuTarget);
  const { setOpenMobile } = useSidebar();
  return (
    <div data-workspace-dirty={dirty || undefined} className="w-full min-w-0 p-3 sm:p-5">
      {target &&
        createPortal(
          <SettingsMenu
            sections={sections}
            system={system}
            activeId={active?.id}
            footer={footer}
            replace
          />,
          target
        )}
      {active ? (
        <section
          key={active.id}
          aria-label={active.title}
          className="min-w-0 space-y-4 [&>.bg-card]:rounded-2xl [&>.bg-card]:border-0 [&>.bg-card]:shadow-none [&_.text-2xl]:text-base"
        >
          {active.content}
        </section>
      ) : (
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
          <p className="hidden md:block">{systemLabels("selectSection")}</p>
          <button
            type="button"
            className="rounded-lg border bg-card px-4 py-2 md:hidden"
            onClick={() => setOpenMobile(true)}
          >
            {systemLabels("openMenu")}
          </button>
        </div>
      )}
    </div>
  );
}

export function useSystemMenu() {
  const systemLabels = useTranslations("systemSettings");
  const personal = useTranslations("settings");
  return {
    platform: { id: "platform", title: systemLabels("platformSettings"), icon: Building2 },
    theme: { id: "theme", title: systemLabels("themeSettings"), icon: Palette },
    smtp: { id: "smtp", title: systemLabels("smtpSettings"), icon: Mail },
    models: { id: "models", title: personal("tenantModelsTitle"), icon: Bot },
    github: { id: "github", title: systemLabels("githubOAuthTitle"), icon: Github },
    skillCategories: {
      id: "skill-categories",
      title: systemLabels("skillCategoriesTitle"),
      icon: Tags,
    },
    billing: { id: "billing", title: systemLabels("billingRatesTitle"), icon: Coins },
    danger: { id: "danger", title: systemLabels("dangerousOperations"), icon: TriangleAlert },
  };
}

export function SystemMenuPreview({ admin }: { admin: boolean }) {
  const menu = useSystemMenu();
  const { user } = useCurrentUser();
  const sections = admin
    ? Object.values(menu).filter(
        (item) => item !== menu.skillCategories || hasSystemSuperAdminRole(user)
      )
    : [menu.models, menu.github];
  return <SettingsMenu system sections={sections} />;
}

function SettingsMenu({
  sections,
  system,
  activeId,
  footer,
  replace = false,
}: {
  sections: Omit<SettingsSection, "content">[];
  system?: boolean;
  activeId?: string;
  footer?: ReactNode;
  replace?: boolean;
}) {
  const nav = useTranslations("navigation");
  const { setOpenMobile } = useSidebar();
  const base = system ? "/system-settings" : "/settings";
  const row =
    "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-foreground/5";
  return (
    <nav aria-label={nav(system ? "systemSettings" : "settings")} className="space-y-4">
      <p className="px-3 text-xs text-muted-foreground">
        {nav(system ? "systemSettings" : "settings")}
      </p>
      <div className="flex flex-col gap-1">
        {sections.map(({ id, title, icon: Icon }) => (
          <Link
            key={id}
            href={`${base}?${SECTION_PARAM}=${id}`}
            onClick={() => setOpenMobile(false)}
            replace={replace}
            aria-current={activeId === id ? "page" : undefined}
            className={
              row +
              (activeId === id
                ? " bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                : "")
            }
          >
            <Icon size={17} className="shrink-0" />
            {title}
          </Link>
        ))}
      </div>
      {footer}
    </nav>
  );
}
