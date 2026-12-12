"use client";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSystemSettings } from "@/hooks/useSystemSettings";
import { expiredInteraction, interactionPath, sendInteractionEmailCode, submitIdentityInteraction } from "@/lib/identityInteraction";
import { renderTemplate } from "@/lib/htmlSanitizer";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CheckCircle,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Lock,
  Shield,
  Smartphone,
  User,
  UserPlus,
} from "lucide-react";
import type { AuthMethods } from "@/lib/authMethods";
import { useEffect, useRef, useState } from "react";
import { loadCloudbaseAuth, type VerificationInfo } from "@/lib/cloudbaseClient";
import Link from "next/link";
import { useTranslations } from "next-intl";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import type { SiteConfig } from "@/app/layout";

interface LoginPageProps {
  siteConfig: SiteConfig;
  interactionUid: string;
  restartUrl?: string;
}

function methodTabClass(selected: boolean) {
  return `border-b-2 py-1 text-sm focus-visible:outline-primary ${selected
    ? "border-primary font-semibold text-primary"
    : "border-transparent text-muted-foreground hover:text-foreground"}`;
}

export function LoginPage({ siteConfig, interactionUid, restartUrl }: LoginPageProps) {
  const [loginMethod, setLoginMethod] = useState<"password" | "register">("password");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [step, setStep] = useState(1); // 1: 选择登录方式, 2: 二次验证
  const [formData, setFormData] = useState({
    username: "",
    password: "",
    confirmPassword: "",
    email: "",
    emailCode: "",
    countryCode: "+86",
    phone: "",
    smsCode: "",
    agreeTerms: true,
    rememberPassword: false,
  });
  const [loginError, setLoginError] = useState("");
  const [registerError, setRegisterError] = useState("");
  const t = useTranslations("login");
  const [credentialMethod, setCredentialMethod] = useState<"password" | "sms">("password");
  const [methods, setMethods] = useState<AuthMethods | null>(null);
  const [registrationMethod, setRegistrationMethod] = useState<"phone" | "email">("phone");
  const [emailCooldown, setEmailCooldown] = useState(0);
  const emailRegistration = !!methods?.emailRegistration && (!methods.phoneRegistration || registrationMethod === "email");
  const hasRegistration = !!(methods?.phoneRegistration || methods?.emailRegistration);
  const [cloudbaseEnv, setCloudbaseEnv] = useState<string>();
  const [verificationInfo, setVerificationInfo] = useState<VerificationInfo>();
  const [registrationToken, setRegistrationToken] = useState("");
  const [smsCooldown, setSmsCooldown] = useState(0);
  const [interactionCsrf, setInteractionCsrf] = useState("");

  const [expired, setExpired] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    let active = true;
    setInteractionCsrf("");
    setExpired(false);
    fetch(interactionPath(interactionUid) + "/context", {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    }).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!active) return;
      if (!response.ok && expiredInteraction(response.status, data.errorCode)) {
        setExpired(true);
        return;
      }
      if (!response.ok || !data.csrf) throw Error("Identity context unavailable");
      setMethods(data.methods ?? { phoneLogin: true, phoneRegistration: true, emailLogin: false, emailRegistration: false });
      setCloudbaseEnv(data.cloudbaseEnvId || undefined);
      setInteractionCsrf(data.csrf);
    }).catch(() => { if (active) setLoginError(t("identityUnavailable")); });
    return () => { active = false; };
  }, [interactionUid]);

  useEffect(() => {
    if (!expired || !restartUrl || window.self !== window.top) return;
    const key = "ragent:identity-restart-at";
    try {
      if (Date.now() - Number(sessionStorage.getItem(key)) < 60000) return;
      // Verify storage is writable before scheduling an automatic retry.
      sessionStorage.setItem(key, sessionStorage.getItem(key) || "0");
    } catch { return; }
    setRedirecting(true);
    const timer = setTimeout(() => {
      try { sessionStorage.setItem(key, String(Date.now())); } catch { setRedirecting(false); return; }
      window.location.replace(restartUrl);
    }, 1200);
    return () => clearTimeout(timer);
  }, [expired, restartUrl]);

  useEffect(() => {
    if (!smsCooldown) return;
    const timer = setTimeout(() => setSmsCooldown(smsCooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [smsCooldown]);

  useEffect(() => {
    if (!emailCooldown) return;
    const timer = setTimeout(() => setEmailCooldown(value => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [emailCooldown]);

  const resetPhoneVerification = () => {
    setVerificationInfo(undefined);
    setRegistrationToken("");
    setLoginError("");
    setRegisterError("");
    setFormData((previous) => ({ ...previous, smsCode: "", emailCode: "" }));
  };

  // 系统设置
  const {
    platformLogo,
    platformName,
    platformSubtitle,
    loginLeftPanelHtml,
    loading: systemSettingsLoading,
    error: systemSettingsError,
  } = useSystemSettings();

  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  // The browser can accept typing or autofill before React attaches its handlers.
  useEffect(() => {
    const username = usernameInput.current?.value;
    const password = passwordInput.current?.value;
    if (username || password) {
      setFormData(previous => ({
        ...previous,
        username: username || previous.username,
        password: password || previous.password,
      }));
    }
  }, []);

  // 判断是否应该显示自定义 HTML（只有在加载完成且有非空值时才显示）
  const shouldShowCustomHtml = !systemSettingsLoading && !!loginLeftPanelHtml?.trim();

  const phoneErrorMessage = (
    error: unknown,
    fallback:
      | "emailSendFailed"
      | "emailRegistrationFailed"
      | "loginFailed"
      | "phoneSendFailed"
      | "phoneVerificationFailed"
      | "phoneLoginFailed"
      | "phoneRegistrationFailed"
  ) => {
    const code = (error as { response?: { data?: { errorCode?: string } } } | null)?.response?.data
      ?.errorCode;
    const messages: Record<string, string> = {
      AUTH_METHOD_DISABLED: "methodDisabled",
      REGISTRATION_CONFLICT: "emailConflict",
      IDENTITY_UNAVAILABLE: fallback === "emailSendFailed" ? "emailSendFailed" : "phoneServiceUnavailable",
      USE_EMAIL_LOGIN: "useEmailLogin",
      INVALID_EMAIL_CODE: "emailCodeInvalid",
      EMAIL_ALREADY_REGISTERED: "emailAlreadyRegistered",
      EMAIL_DELIVERY_FAILED: "emailSendFailed",
      INVALID_REGISTRATION: "emailRegistrationFailed",
      RATE_LIMITED: "rateLimited",
      PHONE_NOT_REGISTERED: "phoneNotRegistered",
      PHONE_ALREADY_REGISTERED: "phoneAlreadyRegistered",
      PHONE_ACCOUNT_AMBIGUOUS: "phoneAccountAmbiguous",
      PHONE_IDENTITY_CONFLICT: "phoneIdentityConflict",
      ACCOUNT_DISABLED: "phoneAccountDisabled",
      AUTH_SCHEMA_NOT_READY: "phoneSchemaNotReady",
      AUTH_UNAVAILABLE: "phoneServiceUnavailable",
      INVALID_CREDENTIALS: fallback === "loginFailed" ? "loginFailed" : "phoneCredentialExpired",
      PHONE_IDENTITY_REQUIRED: "phoneIdentityRequired",
      INVALID_USERNAME: "phoneInvalidUsername",
      PASSWORD_LENGTH: "phonePasswordLength",
      PASSWORD_TOO_LONG: "phonePasswordTooLong",
    };
    return t(((code && messages[code]) || fallback) as Parameters<typeof t>[0]);
  };

  const sendEmailCode = async () => {
    if (!emailRegistration || emailCooldown || !formData.email.trim()) return;
    setIsLoading(true);
    setRegisterError("");
    try {
      await sendInteractionEmailCode(interactionUid, interactionCsrf, formData.email.trim());

      setEmailCooldown(60);
    } catch (error) {
      if (error instanceof Error && error.message === "IDENTITY_INTERACTION_EXPIRED") { setInteractionCsrf(""); setExpired(true); return; }
      setRegisterError(phoneErrorMessage(error, "emailSendFailed"));
    } finally { setIsLoading(false); }
  };

  const handleRegister = async () => {
    setRegisterError("");
    if (
      (emailRegistration ? !formData.email.trim() || !/^\d{6}$/.test(formData.emailCode) : !registrationToken) ||
      !formData.username ||
      !formData.password ||
      !formData.confirmPassword
    ) {
      setRegisterError(t("enterAllFields"));
      return;
    }
    if (!/^[A-Za-z0-9_]{3,32}$/.test(formData.username)) {
      setRegisterError(t("phoneInvalidUsername"));
      return;
    }
    if (formData.password.length < 6) {
      setRegisterError(t("phonePasswordLength"));
      return;
    }
    if (new TextEncoder().encode(formData.password).length > 72) {
      setRegisterError(t("phonePasswordTooLong"));
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setRegisterError(t("passwordMismatch"));
      return;
    }
    if (!formData.agreeTerms) {
      setRegisterError(t("agreeTermsRequired"));
      return;
    }
    setIsLoading(true);
    try {
      if (emailRegistration) {
        const credentials = { email: formData.email.trim(), code: formData.emailCode, username: formData.username, password: formData.password };
        window.location.assign(await submitIdentityInteraction(interactionUid, interactionCsrf, credentials, true));
        return;
      }
      const redirectTo = await submitIdentityInteraction(
        interactionUid,
        interactionCsrf,
        {
          username: formData.username,
          password: formData.password,
          access_token: registrationToken,
        },
        true
      );
      const client = await loadCloudbaseAuth(cloudbaseEnv);
      await client.signOut().catch(() => {});
      window.location.assign(redirectTo);
    } catch (error) {
      if (error instanceof Error && error.message === "IDENTITY_INTERACTION_EXPIRED") { setInteractionCsrf(""); setExpired(true); return; }
      if (emailRegistration && (error as { response?: { data?: { errorCode?: string } } })?.response?.data?.errorCode === "REGISTRATION_CONFLICT") {
        setFormData(previous => ({ ...previous, emailCode: "" }));
      }
      setRegisterError(phoneErrorMessage(error, emailRegistration ? "emailRegistrationFailed" : "phoneRegistrationFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordLogin = async () => {
    setLoginError("");
    const identifier = formData.username.trim();
    const emailLogin = methods?.emailLogin && identifier.includes("@");
    if (!identifier || !formData.password) {
      setLoginError(t("enterUsernameAndPassword"));
      return;
    }
    setIsLoading(true);
    try {
      const credentials: Record<string, string> = emailLogin
        ? { email: identifier, password: formData.password }
        : { username: identifier, password: formData.password };
      const redirectTo = await submitIdentityInteraction(interactionUid, interactionCsrf, credentials);
      window.location.assign(redirectTo);
    } catch (e: unknown) {
      if (e instanceof Error && e.message === "IDENTITY_INTERACTION_EXPIRED") { setInteractionCsrf(""); setExpired(true); return; }
      const error = e as { response?: { data?: { error?: string } } };
      setLoginError(error.response?.data?.error || phoneErrorMessage(e, "loginFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSMSVerification = async () => {
    const setError = loginMethod === "register" ? setRegisterError : setLoginError;
    setError("");
    if (!verificationInfo || !/^\d{6}$/.test(formData.smsCode)) {
      setError(t("phoneSendFirst"));
      return;
    }
    if (!formData.agreeTerms) {
      setError(t("agreeTermsRequired"));
      return;
    }
    setIsLoading(true);
    try {
      const client = await loadCloudbaseAuth(cloudbaseEnv);
      await client.signInWithSms({
        phoneNum: smsPhone,
        verificationCode: formData.smsCode,
        verificationInfo,
      });
      const { accessToken } = await client.getAccessToken();
      if (loginMethod === "register") {
        setRegistrationToken(accessToken);
        setFormData((previous) => ({ ...previous, password: "", confirmPassword: "" }));
      } else {
        const redirectTo = await submitIdentityInteraction(interactionUid, interactionCsrf, {
          access_token: accessToken,
        });
        await client.signOut().catch(() => {});
        window.location.assign(redirectTo);
      }
    } catch (error) {
      if (error instanceof Error && error.message === "IDENTITY_INTERACTION_EXPIRED") { setInteractionCsrf(""); setExpired(true); return; }
      setError(
        phoneErrorMessage(
          error,
          loginMethod === "register" ? "phoneVerificationFailed" : "phoneLoginFailed"
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const sendSMSCode = async () => {
    const setError = loginMethod === "register" ? setRegisterError : setLoginError;
    setError("");
    if (!validPhone) {
      setError(t("phoneInvalidNumber"));
      return;
    }
    setIsLoading(true);
    try {
      const client = await loadCloudbaseAuth(cloudbaseEnv);
      const info = await client.getVerification({ phone_number: smsPhone });
      setVerificationInfo(info);
      setSmsCooldown(60);
    } catch (error) {
      setError(phoneErrorMessage(error, "phoneSendFailed"));
    } finally {
      setIsLoading(false);
    }
  };

  const smsPhone = formData.countryCode + " " + formData.phone;
  const validPhone = /^\+[1-9]\d{0,2}$/.test(formData.countryCode) &&
    /^\d+$/.test(formData.phone) &&
    (formData.countryCode === "+86" ? /^1\d{10}$/.test(formData.phone) :
      /^\+[1-9]\d{6,14}$/.test(formData.countryCode + formData.phone));

  const renderPhoneFields = (prefix: string, hidePhoneLabel = false) => (
    <>
      <div className="space-y-2">
        {!hidePhoneLabel && <Label htmlFor={`${prefix}Phone`}>{t("phoneNumber")}</Label>}
        <div className="flex gap-2">
          <Input type="tel" aria-label={t("countryCode")} autoComplete="tel-country-code"
            className="w-20 shrink-0" value={formData.countryCode} maxLength={4} disabled={isLoading}
            onChange={(event) => {
              resetPhoneVerification();
              setFormData({ ...formData, countryCode: event.target.value, smsCode: "" });
            }}
          />
        <Input
          id={`${prefix}Phone`}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={t("phoneNumberPlaceholder")}
          value={formData.phone}
          disabled={isLoading}
          maxLength={15}
          onChange={(event) => {
            resetPhoneVerification();
            setFormData((previous) => ({ ...previous, phone: event.target.value.replace(/\D/g, ""), smsCode: "" }));
          }}
        />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${prefix}SmsCode`}>{t("verificationCode")}</Label>
        <div className="flex gap-2">
          <Input
            id={`${prefix}SmsCode`}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder={t("verificationCodePlaceholder")}
            value={formData.smsCode}
            disabled={isLoading}
            maxLength={6}
            onChange={(event) =>
              setFormData({ ...formData, smsCode: event.target.value.replace(/\D/g, "") })
            }
          />
          <Button
            type="button"
            variant="outline"
            onClick={sendSMSCode}
            disabled={
              isLoading || !cloudbaseEnv || smsCooldown > 0 || !validPhone
            }
          >
            {smsCooldown ? t("phoneResendCountdown", { seconds: smsCooldown }) : t("phoneSend")}
          </Button>
        </div>
      </div>
      {!cloudbaseEnv && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("phoneUnavailable")}
        </p>
      )}
    </>
  );

  const preparingLogin = !expired && !loginError && (
    !interactionCsrf || (systemSettingsLoading && !systemSettingsError)
  );
  const loginDisabled =
    preparingLogin ||
    isLoading ||
    (!interactionCsrf) ||
    (credentialMethod !== "sms"
      ? !formData.username.trim() || !formData.password
      : !verificationInfo || !/^\d{6}$/.test(formData.smsCode)) ||
    !formData.agreeTerms;

  if (step === 2) {
    return (
      <div className="h-screen w-screen flex bg-gradient-to-br from-primary-50 via-background to-primary-50 overflow-hidden">
        {/* Left Panel - Brand Information */}
        {systemSettingsLoading ? (
          // 加载中：隐藏左侧面板，与右侧背景一致
          <div className="hidden lg:block lg:w-1/2" />
        ) : shouldShowCustomHtml && loginLeftPanelHtml ? (
          // 加载完成且有自定义 HTML：显示自定义 HTML
          // biome-ignore lint/security/noDangerouslySetInnerHtml: 需要渲染用户自定义的 HTML，已通过 sanitizeHtml 清理
          <div
            className="hidden lg:flex lg:w-1/2"
            dangerouslySetInnerHTML={{
              __html: renderTemplate(loginLeftPanelHtml, {
                platformName: platformName || "",
                platformLogo: platformLogo || "",
                platformSubtitle: platformSubtitle || "",
              }),
            }}
          />
        ) : (
          // 加载完成但没有自定义 HTML：显示默认内容
          <div className="hidden lg:flex lg:w-1/2 p-12 items-center justify-center relative overflow-hidden bg-primary">
            {/* Decorative diagonal element */}
            <div className="absolute inset-0 opacity-10">
              <div className="absolute -right-48 top-0 bottom-0 w-96 rotate-12 bg-card"></div>
              <div className="absolute -right-24 top-0 bottom-0 w-96 rotate-12 bg-card"></div>
            </div>

            <div className="relative z-10 max-w-lg text-white">
              {platformLogo && (
                <div className="mb-6">
                  <img
                    src={platformLogo}
                    alt="Platform Logo"
                    className="h-16 w-auto max-w-[120px] object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                </div>
              )}
              <h1 className="text-4xl font-bold mb-4 text-balance">
                {platformName || t("platformName")}
              </h1>
              <p className="text-xl mb-12 opacity-90 text-balance">
                {platformSubtitle || t("platformSubtitle")}
              </p>
            </div>
          </div>
        )}

        {/* Right Panel - Verification Form */}
        <div className="w-full lg:w-1/2 flex items-center justify-center p-8">
          <div className="w-full max-w-md">
            <div className="bg-card rounded-2xl shadow-xl p-8 border border-border">
              <div className="text-center mb-8">
                <div className="flex justify-center mb-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
                    <Smartphone className="h-6 w-6 text-success" />
                  </div>
                </div>
                <h2 className="text-3xl font-bold mb-2 text-primary">{t("smsVerification")}</h2>
                <p className="text-muted-foreground">
                  {t("smsSentTo", {
                    phone: formData.phone.replace(/(\d{3})\d{4}(\d{4})/, "$1****$2"),
                  })}
                </p>
              </div>

              <div className="space-y-5">
                <div>
                  <Label htmlFor="smsCode" className="text-sm font-medium text-primary">
                    {t("verificationCode")}
                  </Label>
                  <div className="flex gap-2 mt-1.5">
                    <Input
                      id="smsCode"
                      placeholder={t("verificationCodePlaceholder")}
                      value={formData.smsCode}
                      onChange={(e) => setFormData({ ...formData, smsCode: e.target.value })}
                      maxLength={6}
                      className="flex-1 h-11 border-input focus:border-primary focus:ring-primary"
                    />
                    <Button
                      variant="outline"
                      onClick={sendSMSCode}
                      className="h-11 border-primary text-primary"
                    >
                      {t("resend")}
                    </Button>
                  </div>
                </div>

                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>{t("verificationTip")}</AlertDescription>
                </Alert>

                <Button
                  className="w-full h-12 text-base font-medium shadow-lg shadow-primary/20 hover:shadow-xl hover:shadow-primary/30 transition-all bg-primary"
                  onClick={handleSMSVerification}
                  disabled={isLoading || !formData.smsCode}
                >
                  {isLoading ? t("verifying") : t("verifyButton")}
                </Button>

                <div className="text-center">
                  <Button
                    variant="ghost"
                    onClick={() => setStep(1)}
                    className="text-sm text-primary"
                  >
                    {t("backToLogin")}
                  </Button>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-8 text-center text-sm text-muted-foreground">
              <p>{t("copyright")}</p>
              {siteConfig.icpNumber ? (
                <p>
                  <a href={siteConfig.icpBeianUrl} target="_blank" rel="noopener noreferrer">
                    {siteConfig.icpNumber}
                  </a>
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen flex overflow-hidden">
      {/* 左侧系统介绍 */}
      {shouldShowCustomHtml && loginLeftPanelHtml ? (
        // 加载完成且有自定义 HTML：显示自定义 HTML
        // biome-ignore lint/security/noDangerouslySetInnerHtml: 需要渲染用户自定义的 HTML，已通过 sanitizeHtml 清理
        <div
          className="hidden md:flex md:w-1/2 h-full"
          dangerouslySetInnerHTML={{
            __html: renderTemplate(loginLeftPanelHtml, {
              platformName: platformName || "",
              platformLogo: platformLogo || "",
              platformSubtitle: platformSubtitle || "",
            }),
          }}
        />
      ) : (
        // 加载完成但没有自定义 HTML 或加载中：显示默认内容
        <div className="hidden md:flex md:w-1/2 h-full items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100">
          <div className="w-[340px] space-y-6">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                {systemSettingsLoading ? (
                  <>
                    {platformLogo && (
                      <div className="h-12 w-12 rounded-full bg-gray-200 animate-pulse" />
                    )}
                    <div className="flex-1">
                      <div className="h-7 w-32 bg-gray-200 rounded animate-pulse mb-2" />
                      <div className="h-4 w-48 bg-gray-200 rounded animate-pulse" />
                    </div>
                  </>
                ) : (
                  <>
                    {platformLogo && (
                      <img
                        src={platformLogo}
                        alt="Platform Logo"
                        className="h-12 w-auto max-w-[80px] object-contain"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    <div>
                      <h1 className="text-2xl font-bold text-gray-900">
                        {platformName || t("platformName")}
                      </h1>
                      <p className="text-gray-600">{platformSubtitle || t("platformSubtitle")}</p>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
                  <CheckCircle className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p className="font-medium">{t("feature1Title")}</p>
                  <p className="text-sm text-gray-600">{t("feature1Desc")}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100">
                  <Shield className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p className="font-medium">{t("feature2Title")}</p>
                  <p className="text-sm text-gray-600">{t("feature2Desc")}</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-purple-100">
                  <Lock className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <p className="font-medium">{t("feature3Title")}</p>
                  <p className="text-sm text-gray-600">{t("feature3Desc")}</p>
                </div>
              </div>
            </div>

            <Alert>
              <Shield className="h-4 w-4" />
              <AlertDescription>{t("deploymentTip")}</AlertDescription>
            </Alert>
          </div>
        </div>
      )}

      {/* 右侧登录表单 */}
      <div className="w-full md:w-1/2 h-full flex flex-col items-center justify-center p-8 min-w-0">
        <div className="w-full max-w-md flex flex-col">
          <div className="text-center mb-6 md:hidden">
            {!systemSettingsLoading && platformLogo && (
              <div className="flex justify-center mb-4">
                <img
                  src={platformLogo}
                  alt="Platform Logo"
                  className="h-16 w-auto max-w-[120px] object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              </div>
            )}
            {systemSettingsLoading && (
              <div className="flex justify-center mb-4">
                <div className="h-16 w-16 rounded-full bg-gray-200 animate-pulse" />
              </div>
            )}
            {systemSettingsLoading ? (
              <>
                <div className="h-7 w-32 bg-gray-200 rounded animate-pulse mx-auto mb-2" />
                <div className="h-4 w-48 bg-gray-200 rounded animate-pulse mx-auto" />
              </>
            ) : (
              <>
                <h1 className="text-2xl font-bold text-gray-900">
                  {platformName || t("platformName")}
                </h1>
                {platformSubtitle && (
                  <p className="text-sm text-gray-600 mt-1">{platformSubtitle}</p>
                )}
              </>
            )}
          </div>

          <Card className="shadow-lg w-full">
            <CardHeader className="relative">
              <div className="absolute right-4 top-4">
                <LocaleSwitcher />
              </div>
              <CardTitle className="text-center">{t("title")}</CardTitle>
              <CardDescription className="text-center">{t("subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs
                value={loginMethod}
                onValueChange={(value) => {
                  if (isLoading) return;
                  resetPhoneVerification();
                  setLoginMethod(value as "password" | "register");
                }}
                className="space-y-4"
              >
                <TabsList className={hasRegistration ? "grid w-full grid-cols-2" : "grid w-full grid-cols-1"}>
                  <TabsTrigger value="password" className="flex items-center gap-2">
                    <User className="h-4 w-4" />
                    {t("phoneSignIn")}
                  </TabsTrigger>
                  {hasRegistration && <TabsTrigger value="register" className="flex items-center gap-2">
                    <UserPlus className="h-4 w-4" />
                    {t("register")}
                  </TabsTrigger>}
                </TabsList>

                <TabsContent value="password" className="space-y-4">
                  <form className="space-y-4" onSubmit={async (event) => {
                    event.preventDefault();
                    if (loginDisabled) return;
                    await (credentialMethod === "sms" ? handleSMSVerification() : handlePasswordLogin());
                  }}>
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor={credentialMethod === "password" ? "username" : "loginPhone"}>
                        {credentialMethod === "password" ? t(methods?.emailLogin ? "usernameOrEmail" : "username") : t("phoneNumber")}
                      </Label>
                      {methods?.phoneLogin && <div role="group" aria-label={t("phoneSignIn")} className="flex items-center gap-4">
                        {(["password", "sms"] as const).map(method =>
                          <button key={method} type="button" className={methodTabClass(credentialMethod === method)}
                            disabled={isLoading} aria-pressed={credentialMethod === method}
                            onClick={() => {
                              if (credentialMethod === method) return;
                              resetPhoneVerification();
                              setCredentialMethod(method);
                            }}>
                            {t(method === "password" ? "passwordLogin" : "phoneSmsTab")}
                          </button>)}
                      </div>}
                    </div>
                    {credentialMethod === "sms" ? (
                      renderPhoneFields("login", true)
                    ) : (
                      <>
                        <div className="space-y-2">
                          <Input
                            id="username" autoComplete="username"
                            placeholder={t(methods?.emailLogin ? "usernameOrEmailPlaceholder" : "usernamePlaceholder")}
                            ref={usernameInput}
                            defaultValue={formData.username}
                            onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                          />
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="password">{t("password")}</Label>
                          <div className="relative">
                            <Input
                              id="password"
                              type={showPassword ? "text" : "password"}
                              placeholder={t("passwordPlaceholder")}
                              ref={passwordInput}
                              autoComplete="current-password"
                              defaultValue={formData.password}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  password: e.target.value,
                                })
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                              onClick={() => setShowPassword(!showPassword)}
                            >
                              {showPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-2">
                            <Checkbox
                              id="rememberPassword"
                              checked={formData.rememberPassword}
                              onCheckedChange={(checked) =>
                                setFormData({
                                  ...formData,
                                  rememberPassword: checked as boolean,
                                })
                              }
                            />
                            <Label htmlFor="rememberPassword" className="text-sm">
                              {t("rememberPassword")}
                            </Label>
                          </div>
                          <Link href="/forgot-password">
                            <Button type="button" variant="link" className="text-sm p-0 h-auto">
                              {t("forgotPassword")}
                            </Button>
                          </Link>
                        </div>
                      </>
                    )}

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="agreeTermsPassword"
                        checked={formData.agreeTerms}
                        onCheckedChange={(checked) =>
                          setFormData({
                            ...formData,
                            agreeTerms: checked as boolean,
                          })
                        }
                      />
                      <Label htmlFor="agreeTermsPassword" className="text-sm">
                        {t("agreeTerms")}
                      </Label>
                    </div>

                    <Button
                      className="w-full"
                      type="submit"
                      aria-busy={preparingLogin || isLoading}
                      disabled={loginDisabled}
                    >
                      {preparingLogin ? (
                        <><Loader2 aria-hidden="true" className="size-4 animate-spin" />{t("preparingLogin")}</>
                      ) : isLoading ? t("loggingIn") : t("loginButton")}
                    </Button>
                    {!expired && loginError && <div className="text-red-600 text-sm mt-2">{loginError}</div>}
                  </form>
                </TabsContent>

                {hasRegistration && <TabsContent value="register" className="space-y-4">
                  {(emailRegistration || !registrationToken || (methods?.phoneRegistration && methods.emailRegistration)) && (
                  <div className="flex items-center justify-between gap-2">
                    {emailRegistration ? (
                      <Label htmlFor="registerEmail">{t("email")}</Label>
                    ) : !registrationToken && (
                      <Label htmlFor="registerPhone">{t("phoneNumber")}</Label>
                    )}
                    {methods?.phoneRegistration && methods.emailRegistration &&
                    <div className="ml-auto flex items-center gap-4" role="group" aria-label={t("register")}>
                      {(["phone", "email"] as const).map(method => (
                        <button key={method} type="button"
                          className={methodTabClass(registrationMethod === method)}
                          disabled={isLoading} aria-pressed={registrationMethod === method}
                          onClick={() => {
                            if (registrationMethod === method) return;
                            resetPhoneVerification();
                            setRegistrationMethod(method);
                          }}>
                          {t(method === "phone" ? "phoneRegisterTab" : "emailRegisterTab")}
                        </button>
                      ))}
                    </div>}
                  </div>
                  )}
                  <div className="space-y-4">
                    {emailRegistration && <>
                      <Input id="registerEmail" type="email" autoComplete="email" value={formData.email}
                        onChange={e => setFormData({ ...formData, email: e.target.value, emailCode: "" })} />
                      <Label htmlFor="registerEmailCode">{t("emailCode")}</Label>
                      <div className="flex gap-2">
                        <Input id="registerEmailCode" inputMode="numeric" maxLength={6} autoComplete="one-time-code" value={formData.emailCode}
                          onChange={e => setFormData({ ...formData, emailCode: e.target.value.replace(/\D/g, "") })} />
                        <Button type="button" variant="outline" onClick={sendEmailCode}
                          disabled={isLoading || emailCooldown > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim()) || (!interactionCsrf)}>
                          {emailCooldown ? t("phoneResendCountdown", { seconds: emailCooldown }) : t("phoneSend")}
                        </Button>
                      </div>
                    </>}
                    {!emailRegistration && !registrationToken ? (
                      renderPhoneFields("register", true)
                    ) : (
                      <>
                        {!emailRegistration && <Alert>
                          <CheckCircle className="h-4 w-4" />
                          <AlertDescription>{t("phoneSetCredentials")}</AlertDescription>
                        </Alert>}
                        <div className="space-y-2">
                          <Label htmlFor="registerUsername">{t("username")}</Label>
                          <Input
                            id="registerUsername"
                            placeholder={t("usernamePlaceholder")}
                            value={formData.username}
                            onChange={(e) => setFormData({ ...formData, username: e.target.value })}
                          />
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="registerPassword">{t("password")}</Label>
                          <div className="relative">
                            <Input
                              id="registerPassword"
                              type={showPassword ? "text" : "password"}
                              placeholder={t("passwordPlaceholder")}
                              value={formData.password}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  password: e.target.value,
                                })
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                              onClick={() => setShowPassword(!showPassword)}
                            >
                              {showPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="confirmPassword">{t("confirmPassword")}</Label>
                          <div className="relative">
                            <Input
                              id="confirmPassword"
                              type={showConfirmPassword ? "text" : "password"}
                              placeholder={t("confirmPasswordPlaceholder")}
                              value={formData.confirmPassword}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  confirmPassword: e.target.value,
                                })
                              }
                            />
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="absolute right-0 top-0 h-full px-3 py-2 hover:bg-transparent"
                              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            >
                              {showConfirmPassword ? (
                                <EyeOff className="h-4 w-4" />
                              ) : (
                                <Eye className="h-4 w-4" />
                              )}
                            </Button>
                          </div>
                        </div>
                      </>
                    )}

                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="agreeTermsRegister"
                        checked={formData.agreeTerms}
                        onCheckedChange={(checked) =>
                          setFormData({
                            ...formData,
                            agreeTerms: checked as boolean,
                          })
                        }
                      />
                      <Label htmlFor="agreeTermsRegister" className="text-sm">
                        {t("agreeTerms")}
                      </Label>
                    </div>

                    {!expired && registerError && (
                      <div className="text-destructive text-sm">{registerError}</div>
                    )}

                    <Button
                      className="w-full"
                      onClick={emailRegistration || registrationToken ? handleRegister : handleSMSVerification}
                      disabled={
                        isLoading ||
                        (!interactionCsrf) ||
                        (emailRegistration && !/^\d{6}$/.test(formData.emailCode)) ||
                        (emailRegistration || registrationToken
                          ? !formData.username || !formData.password || !formData.confirmPassword
                          : !verificationInfo || !/^\d{6}$/.test(formData.smsCode)) ||
                        !formData.agreeTerms
                      }
                    >
                      {isLoading
                        ? t("verifying")
                        : emailRegistration || registrationToken
                          ? t("registerButton")
                          : t("phoneVerify")}
                    </Button>
                  </div>
                </TabsContent>}
              </Tabs>
              {expired && <div role="alert" className="space-y-2 text-sm">
                <p>{t(redirecting ? "expiredRedirecting" : "expiredLogin")}</p>
                {restartUrl && <a className="text-primary underline" href={restartUrl}>{t("restartLogin")}</a>}
              </div>}
            </CardContent>
          </Card>

          {/* 安全提示 */}
          <div className="mt-6 space-y-3">
            <p className="text-center text-xs text-gray-500">{t("copyright")}</p>
            {siteConfig.icpNumber ? (
              <p className="text-center text-xs text-gray-500">
                <a href={siteConfig.icpBeianUrl} target="_blank" rel="noopener noreferrer">
                  {siteConfig.icpNumber}
                </a>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
