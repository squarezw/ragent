"use client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuAction,
  useSidebar,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useSystemSettings } from "@/hooks/useSystemSettings";
import { canAccessKnowledgeGraph, checkSuperAdmin, checkTenantAdmin, isPendingTenant } from "@/lib/clientPermissions";
import {
  ArrowLeft,
  Building2,
  GitGraph,
  Home,
  LibraryBig,
  Network,
  Lock,
  MessageCircle,
  MessageSquare,
  MessageSquareMore,
  Monitor,
  MoreHorizontal,
  Package,
  Plus,
  Search,
  Settings,
  Smartphone,
  Sparkles,
  User,
  Wallet,
  Workflow,
  Wrench,
} from "lucide-react";
import { SystemMenuPreview } from "./SettingsLayout";
import { useState, useMemo, useRef, useEffect, type Ref } from "react";
import { SWRConfig } from "swr";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import ChatSessionSidebar, { ChatHistoryProvider } from "./ChatSessionSidebar";
import { useWorkspace } from "./WorkspaceProvider";
import { useFeatures } from "./FeaturesProvider";

const NEW_CONVERSATION_EVENT = "ragent:new-conversation";
const NEW_CONVERSATION_KEY = "chat.newConversation";

export default function AppSidebar({ settingsMenuRef }: { settingsMenuRef?: Ref<HTMLDivElement> }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading, logout } = useCurrentUser();
  const pendingTenant = isPendingTenant(user);
  const t = useTranslations("navigation");
  const tc = useTranslations("common");
  const tChat = useTranslations();
  const newConversationLabel = tChat(NEW_CONVERSATION_KEY);
  const { setOpenMobile, setOpen } = useSidebar();
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const preview = !!previewPath && previewPath === pathname && !settingsMenuRef;
  const showingSettings = !!settingsMenuRef || preview;
  useEffect(() => { setPreviewPath(null); }, [pathname]);
  const lastMainPage = useRef<string | null>(null);
  useEffect(() => {
    if (!settingsMenuRef) {
      lastMainPage.current = window.location.pathname + window.location.search + window.location.hash;
    } else {
      setOpen(true);
    }
  }, [pathname, settingsMenuRef]);
  const workspace = useWorkspace();
  const operationTenantId = workspace.enabled ? workspace.tenant?.id : user?.tenant_id;
  // Keep expanded pages across mobile drawer closes. A fresh visit to Chat
  // or a different workspace starts with the most recent five conversations.
  const historyCache = useMemo(() => new Map(), [pathname, user?.id, operationTenantId]);
  const features = useFeatures();
  const {
    platformLogo,
    platformName,
    platformSubtitle,
    loading: systemSettingsLoading,
  } = useSystemSettings();

  // 使用新的权限系统
  const isSuperAdmin = checkSuperAdmin(user);
  const isTenantAdmin = checkTenantAdmin(user);
  const isDeptAdmin = user?.isDeptAdmin || false;
  const canManageOperation = isSuperAdmin || isTenantAdmin || isDeptAdmin;
  const canManageOrg = user?.canManageOrg || false;
  const canManageStaff = user?.canManageStaff || false;

  // 待审数徽标（60s 轮询；仅超管/租户管理员可见审核队列）

  type MenuItem = {
    title: string;
    icon: React.ComponentType<{ className?: string }>;
    path: string;
    visible?: boolean;
    /** 右侧数字徽标（0 不显示） */
    badge?: number;
    /**
     * 已弃用：置灰 + 不可点 + hover 说明去哪。
     *
     * 只变淡不禁用是最坏的做法——看着像禁用、点进去还能改，用户于是在一个不再生效的
     * 地方编辑内容。所以这里同时切断点击。
     */
    deprecated?: string;
  };
  type MenuGroup = { label: string; visible: boolean; items: MenuItem[] };

  const menuGroups: MenuGroup[] = [
    {
      label: t("coreFeatures"),
      visible: true,
      items: [
        { title: t("home"), icon: Home, path: "/" },
        { title: t("datasets"), icon: LibraryBig, path: "/datasets" },
        { title: t("apps"), icon: Smartphone, path: "/apps" },
        { title: t("chat"), icon: MessageCircle, path: "/chat" },
      ],
    },
    {
      label: t("operations"),
      visible: true,
      items: [
        { title: t("automation"), icon: Workflow, path: "/automation" },
        {
          // P5 开放自建：普通用户也能创建自己的 Skill（草稿走提交审核），
          // 所以这一项**不设 visible 门**，与同组其余项不同
          title: t("skillsManagement"),
          icon: Sparkles,
          path: "/skills",
        },
        // 所有用户可浏览工具；写权限仍由工具页和后端管理员校验控制。
        { title: t("toolsManagement"), icon: Wrench, path: "/tools" },
        {
          title: t("skuManagement"),
          icon: Package,
          path: "/products",
          visible: canManageOperation,
        },
        { title: t("knowledgeGraph"), icon: GitGraph, path: "/graph", visible: canAccessKnowledgeGraph(user) },
      ],
    },
    {
      label: t("organization"),
      // 制度流程搬进本组后，组可见性必须把它的门也算上 —— 否则
      // 「有 processManagement 但不管组织/人员」的用户会连整组一起丢掉，
      // 而他原先在运维组（visible: true）下是看得到的。
      visible: canManageOrg || canManageStaff || features.processManagement,
      items: [
        {
          title: t("orgManagement"),
          icon: Building2,
          path: "/organization",
          visible: canManageOrg,
        },
        { title: t("userManagement"), icon: User, path: "/user", visible: canManageStaff },
        {
          title: t("processManagement"),
          icon: Network,
          path: "/process-management",
          visible: features.processManagement,
        },
      ],
    },
    {
      label: isSuperAdmin || isTenantAdmin ? t("admin") : t("myArea"),
      visible: true,
      items: [
        { title: t("chatSessions"), icon: MessageSquareMore, path: "/chat-sessions" },
        {
          // Everyone can view their own effective credit balance. Usage scope is enforced by the backend.
          title: t("billingUsage"),
          icon: Wallet,
          path: "/billing",
          visible: true,
        },
        {
          title: t("systemMonitoring"),
          icon: Monitor,
          path: "/monitoring",
          visible: isSuperAdmin,
        },
        {
          title: t("systemSettings"),
          icon: Settings,
          path: "/system-settings",
          visible: true,
        },
      ],
    },
  ];

  if (pendingTenant) {
    for (const group of menuGroups) {
      for (const item of group.items) {
        if (!["/", "/datasets", "/chat-sessions", "/system-settings"].includes(item.path))
          item.visible = false;
        if (["/", "/datasets"].includes(item.path)) item.deprecated = t("pendingTenantTitle");
      }
      group.visible = group.items.some((item) => item.visible !== false);
    }
  }

  function openNewChat() {
    if (pathname === "/chat") {
      if (!window.dispatchEvent(new Event("ragent:before-chat-navigation", { cancelable: true }))) return;
      window.dispatchEvent(new Event(NEW_CONVERSATION_EVENT));
    } else {
      router.push("/chat?new=1");
    }
    setOpenMobile(false);
  }

  const sidebar = (
    <Sidebar className="border-r">
      <SidebarHeader className="border-b p-4">
        {systemSettingsLoading ? (
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded bg-muted animate-pulse" />
            <div className="flex-1">
              <div className="h-5 w-24 bg-muted rounded animate-pulse mb-1" />
              <div className="h-3 w-16 bg-muted rounded animate-pulse" />
            </div>
          </div>
        ) : platformLogo || platformName ? (
          <div className="flex items-center gap-2">
            {platformLogo && (
              <img
                src={platformLogo}
                alt="Platform Logo"
                className="h-8 w-auto max-w-[80px] object-contain"
                onError={(e) => {
                  // 如果图片加载失败，隐藏图片
                  e.currentTarget.style.display = "none";
                }}
              />
            )}
            {platformName ? (
              <div>
                <h2 className="text-lg font-semibold">{platformName}</h2>
                {platformSubtitle && (
                  <p className="text-xs text-muted-foreground">{platformSubtitle}</p>
                )}
              </div>
            ) : platformLogo ? (
              <div>
                <h2 className="text-lg font-semibold">{tc("platformName")}</h2>
                {platformSubtitle && (
                  <p className="text-xs text-muted-foreground">{platformSubtitle}</p>
                )}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded bg-primary text-primary-foreground font-bold">
              {tc("platformLogoText")}
            </div>
            <div>
              <h2 className="text-lg font-semibold">{tc("platformName")}</h2>
              {platformSubtitle ? (
                <p className="text-xs text-muted-foreground">{platformSubtitle}</p>
              ) : null}
            </div>
          </div>
        )}
      </SidebarHeader>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <SidebarContent
          inert={!showingSettings}
          className="absolute inset-0 p-3 transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: showingSettings ? "translateX(0)" : "translateX(100%)" }}
        >
          <SidebarMenuButton onClick={() => {
            setOpenMobile(false);
            if (preview) return setPreviewPath(null);
            router.replace(lastMainPage.current ?? "/");
          }}>
            <ArrowLeft />
            {tc("back")}
          </SidebarMenuButton>
          {preview ? <SystemMenuPreview admin={isSuperAdmin} /> : <div ref={settingsMenuRef} />}
        </SidebarContent>
        <SidebarContent
          inert={showingSettings}
          className="absolute inset-0 transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: showingSettings ? "translateX(-100%)" : "translateX(0)" }}
        >
          {menuGroups
            .filter((group) => group.visible)
            .map((group) => (
              <SidebarGroup key={group.label}>
                <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items
                      .filter((item) => item.visible !== false)
                      .map((item) => (
                        <SidebarMenuItem key={item.path}>
                          <SidebarMenuButton
                            onClick={item.deprecated ? undefined : () => {
                              if (item.path === "/system-settings") {
                                setPreviewPath(pathname);
                                return;
                              }
                              if (item.path === "/chat") return openNewChat();
                              setOpenMobile(false);
                              router.push(item.path);
                            }}
                            // disabled 来自 React.ComponentProps<"button">，真会切断点击；
                            // tooltip 是 SidebarMenuButton 自带的（侧边栏收起时也能显示，
                            // 原生 title 在 disabled 按钮上各浏览器行为还不一致）
                            disabled={!!item.deprecated}
                            tooltip={item.deprecated}
                            className={
                              item.deprecated
                                ? "opacity-50 cursor-not-allowed pointer-events-auto"
                                : undefined
                            }
                            isActive={
                              !item.deprecated &&
                              (pathname === item.path ||
                                (item.path !== "/" && pathname?.startsWith(item.path + "/")))
                            }
                          >
                            <item.icon className="h-4 w-4" />
                            <span>{item.title}</span>
                            {item.badge != null && item.badge > 0 && (
                              <span className="ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-medium text-destructive-foreground">
                                {item.badge > 99 ? "99+" : item.badge}
                              </span>
                            )}
                          </SidebarMenuButton>
                          {item.path === "/chat" && !pendingTenant && (
                            <SidebarMenuAction
                              type="button"
                              showOnHover
                              className="[@media(hover:none)]:opacity-100"
                              aria-label={newConversationLabel}
                              title={newConversationLabel}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                openNewChat();
                              }}
                            >
                              <Plus aria-hidden="true" />
                            </SidebarMenuAction>
                          )}
                          {item.path === "/chat" && <ChatSessionSidebar />}
                        </SidebarMenuItem>
                      ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
        </SidebarContent>
      </div>
      <SidebarFooter className="border-t p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted">
            <User className="h-4 w-4" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">
              {user?.nickname || user?.username || "-"}
            </p>
            <p className="text-xs text-muted-foreground truncate">{user?.email || "-"}</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => { setOpenMobile(false); router.push("/settings"); }}>
                <Settings className="mr-2 h-4 w-4" />
                {t("settings")}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  logout();
                }}
              >
                <Lock className="mr-2 h-4 w-4" />
                {t("logout")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SidebarFooter>
    </Sidebar>
  );

  if (pathname !== "/chat" || !workspace.ready || !user?.id || !operationTenantId) return sidebar;
  return (
    <SWRConfig key={`${user.id}:${operationTenantId}`} value={{ provider: () => historyCache }}>
      <ChatHistoryProvider actorId={user.id} tenantId={operationTenantId}>{sidebar}</ChatHistoryProvider>
    </SWRConfig>
  );
}
