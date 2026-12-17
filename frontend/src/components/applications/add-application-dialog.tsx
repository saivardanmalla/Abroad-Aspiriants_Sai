import { useState } from "react";
import { Plus, GraduationCap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppStore, nextApplicationId } from "@/lib/store";
import {
  APPLICATION_PROCESS_TYPES,
  APPLICATION_STATUSES,
  COUNTRIES,
  PROCESS_TYPE_CONFIG,
  UNIVERSITY_TYPES,
  type Application,
  type ApplicationProcessType,
  type ApplicationStatus,
  type Country,
  type UniversityType,
} from "@/lib/types";
import { WorkflowScopePills } from "@/components/applications/process-type-badge";
import { toast } from "sonner";

interface AddApplicationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  preselectedStudentId?: string;
}

export function AddApplicationDialog({
  open,
  onOpenChange,
  preselectedStudentId,
}: AddApplicationDialogProps) {
  const students = useAppStore((s) => s.students);
  const universities = useAppStore((s) => s.universities);
  const applications = useAppStore((s) => s.applications);
  const upsertApplication = useAppStore((s) => s.upsertApplication);
  const currentUser = useAppStore((s) => s.currentUser);

  const [studentId, setStudentId] = useState(preselectedStudentId || (students[0]?.id ?? ""));
  const [universityId, setUniversityId] = useState(universities[0]?.id ?? "");
  const [course, setCourse] = useState("M.Sc. Computer Science");
  const [country, setCountry] = useState<Country>("Germany");
  const [universityType, setUniversityType] = useState<UniversityType>("Public University");
  const [status, setStatus] = useState<ApplicationStatus>("Added newly");
  const [processType, setProcessType] = useState<ApplicationProcessType>("Complete Process");
  const [deadline, setDeadline] = useState(
    new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
  );
  const [error, setError] = useState("");

  const selectedStudent = students.find((s) => s.id === studentId);
  const config = PROCESS_TYPE_CONFIG[processType] || PROCESS_TYPE_CONFIG["Complete Process"];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      setError("Please select a student");
      return;
    }
    if (!universityId) {
      setError("Please select a university");
      return;
    }
    if (!course.trim()) {
      setError("Course name is required");
      return;
    }
    if (!processType) {
      setError("Application Process Type is required");
      return;
    }

    const newApp: Application = {
      id: nextApplicationId(applications),
      studentId,
      universityId,
      course: course.trim(),
      country,
      status,
      processType,
      universityType,
      offerReceived: false,
      deadline,
      employeeId: selectedStudent?.employeeId || currentUser?.id || "EMP-001",
      createdAt: new Date().toISOString(),
    };

    upsertApplication(newApp);
    toast.success(`Application created with ${processType}`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GraduationCap className="size-5 text-primary" /> Add New Application
          </DialogTitle>
          <DialogDescription>
            Register a university application and assign the required service process type.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 py-2">
          {error && (
            <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-2.5 text-xs text-destructive font-medium">
              {error}
            </div>
          )}

          {/* Student selection (readonly if preselected) */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Student *</label>
            {preselectedStudentId ? (
              <Input
                value={`${selectedStudent?.name || preselectedStudentId} (${preselectedStudentId})`}
                disabled
                className="bg-muted text-muted-foreground text-xs font-medium"
              />
            ) : (
              <Select
                value={studentId}
                onValueChange={(v) => {
                  setStudentId(v);
                  setError("");
                }}
              >
                <SelectTrigger data-testid="new-app-student-select">
                  <SelectValue placeholder="Select student" />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {students.map((st) => (
                    <SelectItem key={st.id} value={st.id}>
                      {st.name} ({st.id} · {st.intake})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* University & Type */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">University *</label>
              <Select
                value={universityId}
                onValueChange={(v) => {
                  setUniversityId(v);
                  setError("");
                }}
              >
                <SelectTrigger data-testid="new-app-university-select">
                  <SelectValue placeholder="Select university" />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {universities.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">University Type</label>
              <Select
                value={universityType}
                onValueChange={(v) => setUniversityType(v as UniversityType)}
              >
                <SelectTrigger data-testid="new-app-university-type-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {UNIVERSITY_TYPES.map((ut) => (
                    <SelectItem key={ut} value={ut}>
                      {ut}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Course & Country */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Course *</label>
              <Input
                value={course}
                onChange={(e) => {
                  setCourse(e.target.value);
                  setError("");
                }}
                placeholder="e.g. M.Sc. Data Science"
                data-testid="new-app-course-input"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Destination Country</label>
              <Select value={country} onValueChange={(v) => setCountry(v as Country)}>
                <SelectTrigger data-testid="new-app-country-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COUNTRIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* MANDATORY APPLICATION PROCESS TYPE SECTION */}
          <div
            className="space-y-2 rounded-xl border border-primary/20 bg-primary/5 p-3.5"
            data-testid="new-app-process-type-card"
          >
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground flex items-center justify-between">
                <span>Application Process Type *</span>
                <span className="text-[11px] font-normal text-muted-foreground">Mandatory</span>
              </label>
              <Select
                value={processType}
                onValueChange={(v) => {
                  setProcessType(v as ApplicationProcessType);
                  setError("");
                }}
              >
                <SelectTrigger data-testid="new-app-process-type-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPLICATION_PROCESS_TYPES.map((pt) => (
                    <SelectItem key={pt} value={pt}>
                      {pt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Explanatory Copy & Scope Display */}
            <div className="rounded-lg bg-background/80 border p-2.5 space-y-2 text-xs">
              <p
                className="text-muted-foreground leading-relaxed"
                data-testid="new-app-process-type-desc"
              >
                {config.description}
              </p>
              <div className="pt-1 flex items-center justify-between border-t border-border/60">
                <span className="text-[11px] font-medium text-foreground">Workflow Scope:</span>
                <WorkflowScopePills processType={processType} />
              </div>
            </div>
          </div>

          {/* Status & Deadline */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Initial Status</label>
              <Select value={status} onValueChange={(v) => setStatus(v as ApplicationStatus)}>
                <SelectTrigger data-testid="new-app-status-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPLICATION_STATUSES.map((st) => (
                    <SelectItem key={st} value={st}>
                      {st}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Deadline</label>
              <Input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                data-testid="new-app-deadline-input"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" data-testid="new-app-submit-btn">
              Create Application
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
