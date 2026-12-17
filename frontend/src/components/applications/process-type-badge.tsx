import { Check, Minus, HelpCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  getApplicationProcessType,
  getProcessTypeScope,
  type ApplicationProcessType,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface ProcessTypeBadgeProps {
  processType?: ApplicationProcessType | string | null;
  className?: string;
  showScope?: boolean;
  compact?: boolean;
}

export function ProcessTypeBadge({
  processType,
  className,
  showScope = false,
  compact = false,
}: ProcessTypeBadgeProps) {
  const resolved = getApplicationProcessType({
    processType: processType as ApplicationProcessType,
  });
  const scope = getProcessTypeScope(resolved);

  const getBadgeStyle = () => {
    switch (resolved) {
      case "Complete Process":
        return "bg-blue-500/10 text-blue-700 border-blue-500/30 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800";
      case "Admission Process Only":
        return "bg-purple-500/10 text-purple-700 border-purple-500/30 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800";
      case "Visa Process Only":
        return "bg-teal-500/10 text-teal-700 border-teal-500/30 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800";
      case "Legacy / Unspecified":
      default:
        return "bg-muted/80 text-muted-foreground border-border dark:bg-muted/40";
    }
  };

  const displayText = compact
    ? resolved === "Complete Process"
      ? "Complete"
      : resolved === "Admission Process Only"
        ? "Admission Only"
        : resolved === "Visa Process Only"
          ? "Visa Only"
          : "Unspecified"
    : resolved;

  return (
    <div className={cn("inline-flex flex-col gap-1", className)}>
      <span
        className={cn(
          "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium tracking-tight transition-colors",
          getBadgeStyle(),
        )}
        data-testid={`process-type-badge-${resolved.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
      >
        {displayText}
      </span>

      {showScope && (
        <div className="flex flex-wrap items-center gap-1 text-[10px]">
          {/* Admission Scope */}
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 border text-[10px] font-medium",
              scope.admission === "Applicable"
                ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-400"
                : scope.admission === "Not Included"
                  ? "bg-secondary text-muted-foreground border-border/80"
                  : "bg-muted text-muted-foreground border-border/60",
            )}
            title={`Admission Workflow: ${scope.admission}`}
          >
            {scope.admission === "Applicable" ? (
              <Check className="size-2.5 text-emerald-600" />
            ) : scope.admission === "Not Included" ? (
              <Minus className="size-2.5 text-muted-foreground" />
            ) : (
              <HelpCircle className="size-2.5 text-muted-foreground" />
            )}
            Adm:{" "}
            {scope.admission === "Applicable"
              ? "Applicable"
              : scope.admission === "Not Included"
                ? "Not Included"
                : "—"}
          </span>

          {/* Visa Scope */}
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded px-1.5 py-0.2 border text-[10px] font-medium",
              scope.visa === "Applicable"
                ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-400"
                : scope.visa === "Not Included"
                  ? "bg-secondary text-muted-foreground border-border/80"
                  : "bg-muted text-muted-foreground border-border/60",
            )}
            title={`Visa Workflow: ${scope.visa}`}
          >
            {scope.visa === "Applicable" ? (
              <Check className="size-2.5 text-emerald-600" />
            ) : scope.visa === "Not Included" ? (
              <Minus className="size-2.5 text-muted-foreground" />
            ) : (
              <HelpCircle className="size-2.5 text-muted-foreground" />
            )}
            Visa:{" "}
            {scope.visa === "Applicable"
              ? "Applicable"
              : scope.visa === "Not Included"
                ? "Not Included"
                : "—"}
          </span>
        </div>
      )}
    </div>
  );
}

export function WorkflowScopePills({
  processType,
}: {
  processType?: ApplicationProcessType | string | null;
}) {
  const resolved = getApplicationProcessType({
    processType: processType as ApplicationProcessType,
  });
  const scope = getProcessTypeScope(resolved);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge
        variant="outline"
        className={cn(
          "text-[11px] font-medium gap-1 py-0.5",
          scope.admission === "Applicable"
            ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-400"
            : "bg-secondary/80 text-muted-foreground border-border",
        )}
      >
        {scope.admission === "Applicable" ? (
          <Check className="size-3 text-emerald-600" />
        ) : (
          <Minus className="size-3 text-muted-foreground" />
        )}
        Admission: {scope.admission}
      </Badge>

      <Badge
        variant="outline"
        className={cn(
          "text-[11px] font-medium gap-1 py-0.5",
          scope.visa === "Applicable"
            ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-400"
            : "bg-secondary/80 text-muted-foreground border-border",
        )}
      >
        {scope.visa === "Applicable" ? (
          <Check className="size-3 text-emerald-600" />
        ) : (
          <Minus className="size-3 text-muted-foreground" />
        )}
        Visa: {scope.visa}
      </Badge>
    </div>
  );
}
