"use client";

import { usePathname } from "next/navigation";
import TenantBoundary from "./TenantBoundary";
import { useState } from "react";
import { SettingsMenuTarget } from "./SettingsLayout";
import AppSidebar from "./AppSidebar";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import HeaderActions from "./HeaderActions";
import { WorkspaceProvider } from "./WorkspaceProvider";
import WorkspaceBoundary from "./WorkspaceBoundary";
import styles from "./ChatHeader.module.css";
import DynamicTitle from "./DynamicTitle";
import { UserProvider } from "@/hooks/useCurrentUser";

// 不需要侧边栏和导航的公开路径
const PUBLIC_PATHS = [
  /^\/feedback\/[A-Za-z0-9_-]+$/, // 反馈页面(加密): /feedback/{token}
];

// 默认收起侧边栏的路径
const COLLAPSED_SIDEBAR_PATHS = [
  "/demo",
  "/demo/business-trip-form",
  "/demo/sales-order",
  "/process-management",
];

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuTarget, setMenuTarget] = useState<HTMLDivElement | null>(null);
  const settings = pathname === "/settings" || pathname === "/system-settings";
  const isChat = pathname === "/chat";

  // 检查是否是公开路径
  const isPublicPath = pathname ? PUBLIC_PATHS.some((pattern) => pattern.test(pathname)) : false;
  // 特定页面默认收起侧边栏
  const shouldCollapseSidebar = pathname ? COLLAPSED_SIDEBAR_PATHS.includes(pathname) : false;

  // 如果是公开路径，直接返回内容，不包含侧边栏和导航
  if (isPublicPath) {
    return <>{children}</>;
  }

  // 正常的后台管理界面布局
  return (
    <UserProvider>
      <WorkspaceProvider>
        <SidebarProvider defaultOpen={!shouldCollapseSidebar}>
          <div
            className="flex w-full overflow-hidden h-screen"
            style={isChat ? { height: "100dvh" } : undefined}
          >
            <AppSidebar settingsMenuRef={settings ? setMenuTarget : undefined} />
            <SidebarInset className={`flex-1 min-w-0 ${isChat ? "h-full min-h-0" : "h-screen"}`}>
              <header
                className={`flex h-16 shrink-0 items-center justify-between border-b px-2 sm:px-6 ${isChat ? styles.chatHeader : ""}`}
              >
                <div className="flex items-center gap-4">
                  <SidebarTrigger />
                  <DynamicTitle />
                </div>
                <HeaderActions />
              </header>
              <main
                className={
                  settings
                    ? "min-w-0 flex-1 overflow-y-auto bg-muted/50"
                    : isChat
                      ? "flex flex-1 min-h-0 min-w-0 overflow-hidden px-2 sm:px-6 pt-1"
                      : "flex-1 overflow-y-auto p-2 sm:p-6 min-w-0"
                }
              >
                <SettingsMenuTarget.Provider value={menuTarget}>
                  <WorkspaceBoundary>
                    <TenantBoundary>{children}</TenantBoundary>
                  </WorkspaceBoundary>
                </SettingsMenuTarget.Provider>
              </main>
            </SidebarInset>
          </div>
        </SidebarProvider>
      </WorkspaceProvider>
    </UserProvider>
  );
}
