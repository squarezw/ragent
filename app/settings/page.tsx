"use client";
import { toast } from "sonner";
import { McpConnections } from "./McpConnections";
import SettingsLayout, { type SettingsSection } from "@/app/components/SettingsLayout";
import pkg from "../../package.json";
import { useEffect, useState } from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Building2, Users, UserRound, KeyRound, Plug, Smartphone, QrCode } from "lucide-react";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import axios from "@/lib/axios";
import { validatePassword } from "@/lib/utils";
import { PhoneChangeForm } from "@/components/PhoneChangeForm";
import { useTranslations } from "next-intl";

interface UserInfo {
  id: number;
  username: string;
  nickname: string;
  email: string;
  phone?: string | null;
  tenant_id?: number;
  dept_id?: number;
  status: string;
  tenant_name?: string;
  dept_name?: string;
  wechat_id?: string;
  roles?: Array<{
    id: number;
    name: string;
    isSystem: boolean;
  }>;
}

export default function SettingsPage() {
  const { user, loading, refetch, applySavedProfile } = useCurrentUser();
  const [userInfo, setUserInfo] = useState<UserInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [passwordFeedback, setPasswordFeedback] = useState(false);
  const [success, setSuccess] = useState("");
  const [showWechatQR, setShowWechatQR] = useState(false);
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [qrLoading, setQrLoading] = useState(false);
  const profileLabels = useTranslations("settings");
  const te = useTranslations("errors");
  const ts = useTranslations("success");
  const tc = useTranslations("common");

  const mcpUrl = process.env.NEXT_PUBLIC_RAGENT_MCP_URL?.trim();
  const [manualInstruction, setManualInstruction] = useState(false);
  async function copyMcpInstruction() {
    if (!mcpUrl) return;
    try {
      await navigator.clipboard.writeText(profileLabels("mcpInstruction", { url: mcpUrl }));
      setManualInstruction(false);
      toast.success(profileLabels("mcpCopied"));
    } catch {
      setManualInstruction(true);
    }
  }

  const [form, setForm] = useState({
    nickname: "",
    email: "",
    phone: "",
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  useEffect(() => {
    if (user) {
      setUserInfo(user);
      setForm({
        nickname: user.nickname || "",
        email: user.email || "",
        phone: user.phone || "",
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    }
  }, [user]);

  const handleSaveProfile = async () => {
    setPasswordFeedback(false);
    setError("");
    setSuccess("");

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!form.nickname) {
      setError(te("requiredFields"));
      return;
    }
    if (form.email.trim() && !emailRegex.test(form.email.trim())) {
      setError(te("invalidEmail"));
      return;
    }

    setSaving(true);
    try {
      const response = await axios.put("/api/user/update", {
        id: user?.id,
        nickname: form.nickname,
        email: form.email.trim() || null,
      });

      applySavedProfile(response.data.user);
      setSuccess(ts("personalInfoUpdated"));
    } catch (error: any) {
      if (
        error.response?.status === 409 &&
        error.response?.data?.code === "PHONE_ALREADY_REGISTERED"
      ) {
        setError(te("phoneAlreadyRegistered"));
      } else if (
        error.response?.status === 409 &&
        (error.response?.data?.code === "EMAIL_ALREADY_REGISTERED" ||
          error.response?.data?.error === "邮箱已被使用")
      ) {
        setError(te("emailInUse"));
      } else {
        setError(te("updateFailed"));
        console.error("更新个人信息失败:", error);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    setPasswordFeedback(true);
    setError("");
    setSuccess("");

    if (!form.currentPassword || !form.newPassword || !form.confirmPassword) {
      setError(te("passwordChangeRequired"));
      return;
    }

    if (form.newPassword !== form.confirmPassword) {
      setError(te("passwordMismatch"));
      return;
    }

    const passwordError = validatePassword(form.newPassword);
    if (passwordError) {
      setError(passwordError);
      return;
    }

    setSaving(true);
    try {
      await axios.put("/api/user/update", {
        id: user?.id,
        currentPassword: form.currentPassword,
        password: form.newPassword,
      });

      setSuccess(ts("passwordChanged"));
      setForm({
        ...form,
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    } catch (error: any) {
      if (error.response?.status === 400) {
        setError(te("wrongPassword"));
      } else {
        setError(te("passwordChangeFailed"));
      }
      console.error("修改密码失败:", error);
    } finally {
      setSaving(false);
    }
  };

  const handleWechatBind = async () => {
    setPasswordFeedback(false);
    setError("");
    setSuccess("");

    // 先打开弹窗并显示loading
    setShowWechatQR(true);
    setQrLoading(true);

    try {
      // 调用内部API转发企业微信OAuth授权接口
      const response = await axios.get("/api/wechat/oauth/authorize");

      if (response.data.success && response.data.data.oauth_url) {
        // 使用OAuth URL生成二维码
        const oauthUrl = response.data.data.oauth_url;
        const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(oauthUrl)}`;
        setQrCodeUrl(qrCodeUrl);
      } else {
        setError(te("wechatAuthFailed"));
        setShowWechatQR(false);
      }
    } catch (error: any) {
      setError(te("qrGenerationFailed"));
      console.error("生成企业微信二维码失败:", error);
      setShowWechatQR(false);
    } finally {
      setQrLoading(false);
    }
  };

  const handleWechatUnbind = async () => {
    setPasswordFeedback(false);
    setError("");
    setSuccess("");

    if (!confirm(profileLabels("confirmUnbind"))) {
      return;
    }

    setSaving(true);
    try {
      await axios.put("/api/user/update", {
        id: user?.id,
        wechat_id: null,
      });

      // 更新本地用户信息
      if (userInfo) {
        setUserInfo({
          ...userInfo,
          wechat_id: undefined,
        });
      }

      setSuccess(ts("wechatUnbound"));
    } catch (error: any) {
      setError(te("unbindFailed"));
      console.error("解绑企业微信失败:", error);
    } finally {
      setSaving(false);
    }
  };

  // 显示加载状态 - 包括数据加载和 userInfo 同步
  if (loading || !userInfo) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
        <span className="ml-2">{loading ? tc("loading") : profileLabels("syncingUserData")}</span>
      </div>
    );
  }

  // 如果没有用户信息，显示错误
  if (!user) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <p className="text-muted-foreground">{profileLabels("cannotLoadUser")}</p>
          <Button variant="outline" className="mt-2" onClick={() => window.location.reload()}>
            {profileLabels("reload")}
          </Button>
        </div>
      </div>
    );
  }

  const sections: SettingsSection[] = [
    {
      id: "account",
      title: profileLabels("accountInfo"),
      icon: UserRound,
      content: (
        <>
          <Card className="p-5 sm:p-6">
            <div className="flex items-center gap-4">
              <div
                aria-hidden="true"
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xl font-semibold text-primary"
              >
                {Array.from((userInfo.nickname || userInfo.username).trim())[0]?.toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-all text-lg font-semibold">
                    {userInfo.nickname || userInfo.username}
                  </h2>
                  <Badge variant="secondary">
                    {userInfo.roles?.[0]?.name || profileLabels("normalUser")}
                  </Badge>
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span
                      className={
                        userInfo.status === "active"
                          ? "h-2 w-2 rounded-full bg-emerald-500"
                          : "h-2 w-2 rounded-full bg-muted-foreground"
                      }
                    />
                    {userInfo.status === "active" ? tc("active") : tc("inactive")}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                  <span className="break-all">
                    {profileLabels("username")} · {userInfo.username}
                  </span>
                  <span className="tabular-nums">
                    {profileLabels("userId")} · {userInfo.id}
                  </span>
                </div>
              </div>
            </div>
            {(userInfo.tenant_name || userInfo.dept_name) && (
              <div
                className="mt-5 flex flex-wrap border-t pt-4 text-sm text-muted-foreground"
                style={{ gap: "10px 32px" }}
              >
                {userInfo.tenant_name && (
                  <span className="flex items-center gap-2 break-all">
                    <Building2 size={16} className="shrink-0" />
                    {userInfo.tenant_name}
                  </span>
                )}
                {userInfo.dept_name && (
                  <span className="flex items-center gap-2 break-all">
                    <Users size={16} className="shrink-0" />
                    {userInfo.dept_name}
                  </span>
                )}
              </div>
            )}
          </Card>
          <Card className="p-5 sm:p-6">
            <h2 className="text-base font-semibold">{profileLabels("personalInfo")}</h2>
            <div className="mt-5 grid gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="profile-nickname" className="text-sm font-medium">
                  {profileLabels("nickname")} <span className="text-destructive">*</span>
                </label>
                <Input
                  id="profile-nickname"
                  required
                  autoComplete="nickname"
                  value={form.nickname}
                  onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                  placeholder={profileLabels("nicknamePlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="profile-email" className="text-sm font-medium">
                  {profileLabels("email")}
                </label>
                <Input
                  id="profile-email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder={profileLabels("emailPlaceholder")}
                />
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button onClick={handleSaveProfile} disabled={saving}>
                {saving ? profileLabels("saving") : profileLabels("savePersonalInfo")}
              </Button>
              {!passwordFeedback && error && (
                <span role="alert" className="text-sm text-destructive">
                  {error}
                </span>
              )}
              {!passwordFeedback && success && (
                <span role="status" className="text-sm text-green-600">
                  {success}
                </span>
              )}
            </div>
          </Card>
          <Card className="divide-y px-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3 py-5">
              <div className="flex items-center gap-3">
                <Smartphone className="text-muted-foreground" size={18} />
                <div>
                  <h3 className="text-sm font-medium">{profileLabels("phone")}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {form.phone || profileLabels("notLinked")}
                  </p>
                </div>
              </div>
              <PhoneChangeForm
                onChanged={async () => {
                  await refetch();
                  setPasswordFeedback(false);
                  setError("");
                  setSuccess(profileLabels("phoneChangeSuccess"));
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-5">
              <div className="flex items-center gap-3">
                <QrCode className="text-muted-foreground" size={18} />
                <div>
                  <h3 className="text-sm font-medium">{profileLabels("workWechat")}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {profileLabels(userInfo.wechat_id ? "linked" : "notLinked")}
                  </p>
                </div>
              </div>
              <Button
                variant="outline"
                onClick={userInfo.wechat_id ? handleWechatUnbind : handleWechatBind}
                disabled={saving}
              >
                {profileLabels(userInfo.wechat_id ? "wechatUnbind" : "wechatBind")}
              </Button>
            </div>
          </Card>
        </>
      ),
    },
    {
      id: "password",
      title: profileLabels("changePassword"),
      icon: KeyRound,
      content: (
        <Card>
          <CardHeader>
            <CardTitle>{profileLabels("changePassword")}</CardTitle>
            {passwordFeedback && error && <div className="text-destructive text-sm">{error}</div>}
            {passwordFeedback && success && <div className="text-green-600 text-sm">{success}</div>}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="divide-y divide-border/50 [&>div]:py-4 sm:[&>div]:grid sm:[&>div]:grid-cols-[minmax(0,1fr)_minmax(0,58%)] sm:[&>div]:items-center sm:[&>div]:gap-x-5 sm:[&>div>*:not(label)]:col-start-2 sm:[&>div>*:not(label)]:justify-self-end">
              <div>
                <label className="block text-sm font-medium mb-1">
                  {profileLabels("currentPassword")} *
                </label>
                <Input
                  type="password"
                  value={form.currentPassword}
                  onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
                  placeholder={profileLabels("currentPasswordPlaceholder")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  {profileLabels("newPassword")} *
                </label>
                <Input
                  type="password"
                  value={form.newPassword}
                  onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
                  placeholder={profileLabels("newPasswordPlaceholder")}
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">
                  {profileLabels("confirmPassword")} *
                </label>
                <Input
                  type="password"
                  value={form.confirmPassword}
                  onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
                  placeholder={profileLabels("confirmPasswordPlaceholder")}
                />
              </div>
            </div>

            <Button onClick={handleChangePassword} disabled={saving}>
              {saving ? profileLabels("changingPassword") : profileLabels("changePassword")}
            </Button>
          </CardContent>
        </Card>
      ),
    },
  ];
  if (mcpUrl)
    sections.push({
      id: "mcp",
      title: profileLabels("mcpTitle"),
      icon: Plug,
      content: (
        <Card>
          <CardHeader>
            <CardTitle>{profileLabels("mcpTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">{profileLabels("mcpDescription")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all text-sm">{mcpUrl}</code>
              <Button type="button" variant="outline" onClick={copyMcpInstruction}>
                {profileLabels("mcpCopy")}
              </Button>
            </div>
            {manualInstruction && (
              <Input
                aria-label={profileLabels("mcpCopy")}
                readOnly
                value={profileLabels("mcpInstruction", { url: mcpUrl })}
                onFocus={(event) => event.currentTarget.select()}
                autoFocus
              />
            )}
            <McpConnections key={user.id} />
          </CardContent>
        </Card>
      ),
    });
  return (
    <>
      <SettingsLayout
        sections={sections}
        dirty={
          form.nickname !== (userInfo.nickname || "") ||
          form.email !== (userInfo.email || "") ||
          !!form.currentPassword ||
          !!form.newPassword ||
          !!form.confirmPassword
        }
        footer={
          <footer
            style={{ paddingLeft: "calc(1.5rem + 17px)" }}
            className="py-2 text-left text-xs text-muted-foreground"
          >
            <a href="/about" className="hover:underline focus-visible:underline">
              v{pkg.version}
            </a>
          </footer>
        }
      />
      {/* 企业微信二维码弹窗 */}
      {showWechatQR && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-background rounded-lg p-6 max-w-sm w-full mx-4 border">
            <div className="text-center">
              <h3 className="text-lg font-semibold mb-4">{profileLabels("wechatBindTitle")}</h3>
              <div className="mb-4 min-h-[200px] flex items-center justify-center">
                {qrLoading ? (
                  <div className="flex flex-col items-center justify-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mb-4"></div>
                    <p className="text-sm text-muted-foreground">{profileLabels("generatingQR")}</p>
                  </div>
                ) : (
                  <div>
                    <img src={qrCodeUrl} alt="WeChat QR Code" className="mx-auto border rounded" />
                    <p className="text-sm text-muted-foreground mt-4">
                      {profileLabels("wechatScanTip")}
                    </p>
                  </div>
                )}
              </div>
              <Button
                onClick={() => {
                  setShowWechatQR(false);
                  setQrLoading(false);
                  setQrCodeUrl("");
                }}
                variant="outline"
                className="w-full"
              >
                {tc("close")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
