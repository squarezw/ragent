import { Database } from "lucide-react";
import { useTranslations } from "next-intl";
import VisibilityIcon from "@/components/VisibilityIcon";

export default function BoundDatasetIcon({ visibility }: { visibility?: string | null }) {
  const t = useTranslations("common");
  const className = "rounded-md bg-muted p-2 text-muted-foreground shrink-0";
  if (
    visibility !== "private" &&
    visibility !== "dept" &&
    visibility !== "tenant" &&
    visibility !== "public"
  ) {
    return (
      <div className={className}>
        <Database className="h-4 w-4" aria-hidden="true" />
      </div>
    );
  }
  const label = t(
    visibility === "dept" ? "deptShare" : visibility === "tenant" ? "tenantShare" : visibility
  );
  return (
    <div className={className} role="img" aria-label={label} title={label}>
      <VisibilityIcon visibility={visibility} />
    </div>
  );
}
