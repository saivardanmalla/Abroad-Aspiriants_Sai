import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { apiRequest } from "@/lib/api-client";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";
import { FormField } from "@/components/form-field";
import { PasswordField } from "@/components/password-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DocumentWorkspace } from "@/components/documents/document-workspace";
import { PortalShareDrawer } from "@/components/documents/portal-share-drawer";
import { useAppStore, nextStudentId } from "@/lib/store";
import { BranchField } from "@/components/branch-field";
import { useWorkspace } from "@/lib/workspace";
import { rulesForCountry, categoryForType } from "@/lib/documents";
import { openSecret, seal } from "@/lib/credential-crypto";
import { formatINR } from "@/lib/format";
import { moneyFieldValue, moneyFromInput, settlePayment, type SettledPayment } from "@/lib/payment";
import { StudentLocationFields } from "@/components/location/student-location-fields";
import {
  APPLICATION_STATUSES,
  APS_APPLIED_BY_OPTIONS,
  B2B_CONSULTANCIES,
  BLOCKED_ACCOUNT_OPTIONS,
  COUNTRIES,
  ENGLISH_TESTS,
  DMAT_STATUS_OPTIONS,
  ENROLLMENT_STATUS_OPTIONS,
  GERMAN_LEVELS,
  INTAKES,
  STUDENT_DORM_STATUS_OPTIONS,
  STUDENT_INTAKE_STATUSES,
  UNIVERSITY_TYPES,
  englishFromStudent,
  getStudentRecoveryGmails,
  getStudentRecoveryNumbers,
  isValidEmail,
  isValidGmail,
  scoresForEnglish,
  toTenDigits,
  type ApplicationStatus,
  type ApsAppliedBy,
  type Country,
  type DmatStatus,
  type EnglishTest,
  type Intake,
  type LeadType,
  type Student,
  type StudentIntakeStatus,
  type UniAssistFile,
  type UniversityType,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";

const STEP_DEFS = [
  { key: "personal", label: "Personal" },
  { key: "academic", label: "Academic" },
  { key: "account", label: "Account" },
  { key: "application", label: "Application" },
  { key: "germany", label: "German-Specific Details" },
  { key: "payment", label: "Payment" },
  { key: "documents", label: "Documents" },
  { key: "review", label: "Review" },
] as const;

type StepKey = (typeof STEP_DEFS)[number]["key"];
const DRAFT_KEY = "abroad-aspirants-student-editor-draft-v1";

type Draft = Omit<Student, "createdAt" | "updatedAt" | "avatarHue" | "paymentStatus">;

function emptyDraft(employeeId: string, intake: Intake): Draft {
  return {
    id: "",
    name: "",
    email: "",
    phone1: "",
    phone2: "",
    country: "USA",
    intake,
    intakeStatus: "Current Intake Student",
    originalIntake: intake,
    deferredFromIntake: undefined,
    nextPreferredIntake: undefined,
    deferralDate: undefined,
    deferralReason: undefined,
    deferralHistory: [],
    state: "Andhra Pradesh",
    district: "Guntur",
    villageCity: "Repalle",
    isManualLocation: false,
    branch: "CSE",
    college: "",
    bachelorsBranch: "CSE",
    bachelorsCollege: "",
    mastersBranch: "",
    mastersCollege: "",
    mastersDetails: "",
    referredBy: "",
    employeeId,
    status: "Added newly",
    cgpa: 0,
    bachelorsCgpa: undefined,
    mastersCgpa: undefined,
    dmatStatus: undefined,
    dmatScore: undefined,
    englishTest: undefined,
    englishScore: undefined,
    ielts: undefined,
    toefl: undefined,
    duolingo: undefined,
    pte: undefined,
    otherEnglishTestName: "",
    otherEnglishTestScore: undefined,
    germanLanguage: "None",
    gmailId: "",
    gmailId2: "",
    gmailId3: "",
    gmailPassword: "Abroad@2026",
    recoveryNumber: "",
    recoveryNumber1: "",
    recoveryNumber2: "",
    recoveryNumber3: "",
    recoveryGmail1: "",
    recoveryGmail2: "",
    recoveryGmail3: "",
    device: "",
    twoStep: false,
    uniAssistFiles: [],
    blockedAccount: "Not Applied",
    enrollment: "Not Applied",
    studentDorm: "Not Applied",
    totalFee: 100000,
    paidAmount: 0,
    discount: 0,
    leadType: "Direct",
    universityType: "Public University",
    apsAppliedBy: undefined,
    b2bOrg: undefined,
    otherB2bOrg: undefined,
    notes: "",
  };
}

export function StudentFormPage({ studentId }: { studentId?: string }) {
  const existing = useAppStore((s) => s.students.find((st) => st.id === studentId));
  const students = useAppStore((s) => s.students);
  const employees = useAppStore((s) => s.employees);
  const currentUser = useAppStore((s) => s.currentUser);
  const settings = useAppStore((s) => s.settings);
  const intakes = useAppStore((s) => s.intakes);
  const b2bConsultancies = useAppStore((s) => s.b2bConsultancies);
  const createStudent = useAppStore((s) => s.createStudent);
  const updateStudent = useAppStore((s) => s.updateStudent);
  const { base, role } = useWorkspace();
  const navigate = useNavigate();
  const defaultEmp =
    role === "employee"
      ? (currentUser?.id ?? "")
      : (employees.find((e) => e.role === "employee")?.id ?? "");
  const [step, setStep] = useState(0);

  const activeIntakes = useMemo(() => {
    const activeList = intakes.filter((i) => i.status === "Active").map((i) => i.name);
    if (existing?.intake && !activeList.includes(existing.intake)) {
      return [existing.intake, ...activeList];
    }
    return activeList.length > 0 ? activeList : [...INTAKES];
  }, [intakes, existing?.intake]);

  const activeConsultancies = useMemo(() => {
    const activeList = b2bConsultancies.filter((c) => c.status === "Active").map((c) => c.name);
    if (existing?.b2bOrg && existing.b2bOrg !== "Other" && !activeList.includes(existing.b2bOrg)) {
      return [existing.b2bOrg, ...activeList];
    }
    return activeList.length > 0 ? activeList : [...B2B_CONSULTANCIES];
  }, [b2bConsultancies, existing?.b2bOrg]);

  const [showGmail2, setShowGmail2] = useState<boolean>(() => Boolean(existing?.gmailId2));
  const [showGmail3, setShowGmail3] = useState<boolean>(() => Boolean(existing?.gmailId3));

  const [draft, setDraft] = useState<Draft>(() => {
    if (existing) {
      const rec = getStudentRecoveryNumbers(existing);
      const recGmails = getStudentRecoveryGmails(existing);
      const bCgpa = existing.bachelorsCgpa ?? (existing.cgpa > 0 ? existing.cgpa : undefined);
      const bBranch = existing.bachelorsBranch || existing.branch || "CSE";
      const bCollege = existing.bachelorsCollege || existing.college || "";
      const mBranch = existing.mastersBranch || "";
      const mCollege = existing.mastersCollege || existing.mastersDetails || "";
      return {
        ...existing,
        branch: bBranch,
        college: bCollege,
        bachelorsBranch: bBranch,
        bachelorsCollege: bCollege,
        mastersBranch: mBranch,
        mastersCollege: mCollege,
        mastersDetails: existing.mastersDetails ?? mCollege ?? "",
        bachelorsCgpa: bCgpa,
        mastersCgpa: existing.mastersCgpa,
        cgpa: bCgpa ?? existing.cgpa,
        intakeStatus: existing.intakeStatus ?? "Current Intake Student",
        originalIntake: existing.originalIntake ?? existing.intake,
        deferredFromIntake: existing.deferredFromIntake,
        nextPreferredIntake: existing.nextPreferredIntake,
        deferralDate: existing.deferralDate,
        deferralReason: existing.deferralReason ?? "",
        deferralHistory: existing.deferralHistory ?? [],
        referredBy: existing.referredBy ?? "",
        gmailId: existing.gmailId ?? "",
        gmailId2: existing.gmailId2 ?? "",
        gmailId3: existing.gmailId3 ?? "",
        dmatStatus: existing.dmatStatus ?? "",
        dmatScore: existing.dmatScore ?? "",
        recoveryNumber: rec.recovery1,
        recoveryNumber1: rec.recovery1,
        recoveryNumber2: rec.recovery2,
        recoveryNumber3: rec.recovery3,
        recoveryGmail1: recGmails.recoveryGmail1,
        recoveryGmail2: recGmails.recoveryGmail2,
        recoveryGmail3: recGmails.recoveryGmail3,
        state: existing.state ?? "Andhra Pradesh",
        district: existing.district ?? "Guntur",
        villageCity: existing.villageCity ?? "Repalle",
        isManualLocation: existing.isManualLocation ?? false,
        blockedAccount: existing.blockedAccount || "Not Applied",
        enrollment: existing.enrollment || "Not Applied",
        studentDorm: existing.studentDorm || "Not Applied",
        apsAppliedBy: existing.apsAppliedBy,
        universityType: existing.universityType || "Public University",
        phone1: toTenDigits(existing.phone1),
        phone2: toTenDigits(existing.phone2),
        otherEnglishTestName: existing.otherEnglishTestName ?? "",
        otherEnglishTestScore: existing.otherEnglishTestScore,
        ...englishFromStudent(existing),
      };
    }
    return emptyDraft(defaultEmp, settings.defaultIntake);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "unsaved">("idle");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [portalStudent, setPortalStudent] = useState<Student | null>(null);
  const [savedId, setSavedId] = useState<string | undefined>(studentId);
  const applicationId = useMemo(() => {
    if (existing) return existing.id;
    if (savedId) return savedId;
    return nextStudentId(students, draft.intake);
  }, [existing, savedId, students, draft.intake]);
  const lastSaved = useRef(JSON.stringify(draft));
  const createPortal = useAppStore((s) => s.createPortal);
  const seedDocs = useAppStore((s) => s.seedStudentDocuments);
  const liveStudent = useAppStore((s) =>
    s.students.find((st) => st.id === (existing?.id ?? savedId)),
  );
  const blocker = useBlocker({
    shouldBlockFn: () => JSON.stringify(draft) !== lastSaved.current,
    withResolver: true,
    enableBeforeUnload: true,
  });

  const patch = (p: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setSaveState("unsaved");
  };

  const recordOwner = existing?.employeeId ?? draft.employeeId;
  const canEditSecrets = role === "admin" || (!!currentUser && recordOwner === currentUser.id);

  useEffect(() => {
    if (existing) return;
    let cancelled = false;
    void (async () => {
      try {
        const raw = localStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as Draft;
        if (parsed?.name === undefined) return;
        parsed.gmailPassword = await openSecret(parsed.gmailPassword);
        parsed.apsPassword = await openSecret(parsed.apsPassword);
        parsed.uniAssistPassword = await openSecret(parsed.uniAssistPassword);
        if (cancelled) return;
        const rest = { ...parsed, id: "" };
        const next = {
          ...emptyDraft(defaultEmp, settings.defaultIntake),
          ...rest,
          phone1: toTenDigits(rest.phone1 ?? ""),
          phone2: toTenDigits(rest.phone2 ?? ""),
          ...englishFromStudent(rest),
        };
        setDraft((d) => ({ ...d, ...next, id: "" }));
        lastSaved.current = JSON.stringify(next);
        setSaveState("saved");
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveDraft();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    if (blocker.status === "blocked") setLeaveOpen(true);
  }, [blocker.status]);

  const germany = draft.country === "Germany";
  const steps = STEP_DEFS;
  const stepKey: StepKey = steps[Math.min(step, steps.length - 1)]?.key ?? "personal";

  useEffect(() => {
    if (step > steps.length - 1) setStep(steps.length - 1);
  }, [step, steps.length]);

  function issuesFor(key: StepKey) {
    const e: Record<string, string> = {};
    if (key === "personal") {
      if (!draft.name.trim()) e.name = "Name is required";
      if (!draft.phone1.trim()) e.phone1 = "Phone number is required";
      else if (!/^\d{10}$/.test(draft.phone1)) e.phone1 = "Phone number must be exactly 10 digits";
      if (draft.phone2.trim() && !/^\d{10}$/.test(draft.phone2))
        e.phone2 = "Phone 2 must be exactly 10 digits";
      if (!draft.college.trim() && !draft.bachelorsCollege?.trim())
        e.college = "Bachelor's College is required";
      if (!draft.branch.trim() && !draft.bachelorsBranch?.trim())
        e.branch = "Enter the Bachelor's branch name";
      if (!draft.state?.trim()) e.state = "State is required";
      if (!draft.district?.trim()) e.district = "District is required";
      if (!draft.villageCity?.trim()) e.villageCity = "Village / City is required";

      if (draft.intakeStatus === "Deferred Student") {
        if (!draft.deferredFromIntake?.trim()) {
          e.deferredFromIntake = "Deferred From Intake is required";
        }
        if (!draft.nextPreferredIntake?.trim()) {
          e.nextPreferredIntake = "Next Preferred Intake is required";
        } else if (draft.nextPreferredIntake === draft.deferredFromIntake) {
          e.nextPreferredIntake =
            "Next Preferred Intake cannot be the same as Deferred From Intake";
        }
        if (!draft.deferralDate?.trim()) {
          e.deferralDate = "Deferral Date is required";
        }
      }
    }
    if (key === "academic") {
      const bCgpa = draft.bachelorsCgpa ?? draft.cgpa;
      if (bCgpa == null || Number.isNaN(Number(bCgpa)) || Number(bCgpa) <= 0) {
        e.bachelorsCgpa = "Bachelor's CGPA is required";
      } else if (Number(bCgpa) > 10) {
        e.bachelorsCgpa = "Bachelor's CGPA must be between 0 and 10";
      }

      if (draft.mastersCgpa != null && draft.mastersCgpa !== ("" as unknown as number)) {
        const m = Number(draft.mastersCgpa);
        if (Number.isNaN(m) || m <= 0 || m > 10) {
          e.mastersCgpa = "Master's CGPA must be between 0 and 10";
        }
      }

      if (draft.dmatStatus === "Had Score") {
        if (!draft.dmatScore?.trim()) {
          e.dmatScore = "DMAT Score is required when Had Score is selected";
        }
      }

      if (!draft.englishTest) {
        e.englishTest = "Select an English test";
      } else if (draft.englishTest === "IELTS") {
        if (
          draft.ielts == null ||
          Number.isNaN(Number(draft.ielts)) ||
          Number(draft.ielts) <= 0 ||
          Number(draft.ielts) > 9
        ) {
          e.ielts = "Enter an IELTS score between 0 and 9.0";
        }
      } else if (draft.englishTest === "TOEFL") {
        if (
          draft.toefl == null ||
          Number.isNaN(Number(draft.toefl)) ||
          Number(draft.toefl) <= 0 ||
          Number(draft.toefl) > 120
        ) {
          e.toefl = "Enter a TOEFL score between 0 and 120";
        }
      } else if (draft.englishTest === "IELTS & TOEFL") {
        if (
          draft.ielts == null ||
          Number.isNaN(Number(draft.ielts)) ||
          Number(draft.ielts) <= 0 ||
          Number(draft.ielts) > 9
        ) {
          e.ielts = "Enter an IELTS score between 0 and 9.0";
        }
        if (
          draft.toefl == null ||
          Number.isNaN(Number(draft.toefl)) ||
          Number(draft.toefl) <= 0 ||
          Number(draft.toefl) > 120
        ) {
          e.toefl = "Enter a TOEFL score between 0 and 120";
        }
      } else if (draft.englishTest === "Duolingo") {
        if (
          draft.duolingo == null ||
          Number.isNaN(Number(draft.duolingo)) ||
          Number(draft.duolingo) <= 0 ||
          Number(draft.duolingo) > 160
        ) {
          e.duolingo = "Enter a Duolingo score between 0 and 160";
        }
      } else if (draft.englishTest === "PTE") {
        if (
          draft.pte == null ||
          Number.isNaN(Number(draft.pte)) ||
          Number(draft.pte) < 10 ||
          Number(draft.pte) > 90
        ) {
          e.pte = "Enter a PTE score between 10 and 90";
        }
      } else if (draft.englishTest === "Other") {
        if (!draft.otherEnglishTestName?.trim()) {
          e.otherEnglishTestName = "Other test name is required";
        }
        if (
          (draft.otherEnglishTestScore == null && draft.englishScore == null) ||
          Number.isNaN(Number(draft.otherEnglishTestScore ?? draft.englishScore)) ||
          Number(draft.otherEnglishTestScore ?? draft.englishScore) <= 0
        ) {
          e.otherEnglishTestScore = "Enter the test score";
        }
      }
    }
    if (key === "account") {
      const primaryGm = draft.gmailId?.trim() || "";
      if (!primaryGm) {
        e.gmailId = "Primary Gmail ID is required";
      } else if (!isValidGmail(primaryGm)) {
        e.gmailId = "Enter a valid @gmail.com address";
      }

      const gm2 = draft.gmailId2?.trim() || "";
      if (gm2) {
        if (!isValidGmail(gm2)) {
          e.gmailId2 = "Enter a valid @gmail.com address";
        } else if (primaryGm && gm2.toLowerCase() === primaryGm.toLowerCase()) {
          e.gmailId2 = "Additional Gmail ID 2 must be different from Primary Gmail";
        }
      }

      const gm3 = draft.gmailId3?.trim() || "";
      if (gm3) {
        if (!isValidGmail(gm3)) {
          e.gmailId3 = "Enter a valid @gmail.com address";
        } else if (primaryGm && gm3.toLowerCase() === primaryGm.toLowerCase()) {
          e.gmailId3 = "Additional Gmail ID 3 must be different from Primary Gmail";
        } else if (gm2 && gm3.toLowerCase() === gm2.toLowerCase()) {
          e.gmailId3 = "Additional Gmail ID 3 must be different from Gmail ID 2";
        }
      }

      if (!existing && !draft.gmailPassword?.trim()) {
        e.gmailPassword = "Gmail password is required";
      }

      const rec1 = draft.recoveryNumber1?.trim() || "";
      if (!rec1) {
        e.recoveryNumber1 = "Recovery Number 1 is required";
      } else if (!/^\d{10}$/.test(toTenDigits(rec1))) {
        e.recoveryNumber1 = "Recovery Number 1 must be exactly 10 digits";
      }
      const rec2 = draft.recoveryNumber2?.trim() || "";
      if (rec2 && !/^\d{10}$/.test(toTenDigits(rec2))) {
        e.recoveryNumber2 = "Recovery Number 2 must be exactly 10 digits";
      }
      const rec3 = draft.recoveryNumber3?.trim() || "";
      if (rec3 && !/^\d{10}$/.test(toTenDigits(rec3))) {
        e.recoveryNumber3 = "Recovery Number 3 must be exactly 10 digits";
      }

      const recGm1 = draft.recoveryGmail1?.trim() || "";
      if (recGm1 && !isValidGmail(recGm1)) {
        e.recoveryGmail1 = "Enter a valid @gmail.com address";
      }
      const recGm2 = draft.recoveryGmail2?.trim() || "";
      if (recGm2 && !isValidGmail(recGm2)) {
        e.recoveryGmail2 = "Enter a valid @gmail.com address";
      }
      const recGm3 = draft.recoveryGmail3?.trim() || "";
      if (recGm3 && !isValidGmail(recGm3)) {
        e.recoveryGmail3 = "Enter a valid @gmail.com address";
      }
    }
    if (key === "application") {
      if (draft.leadType === "B2B") {
        if (!draft.b2bOrg?.trim()) {
          e.b2bOrg = "Select a consultancy";
        } else if (draft.b2bOrg === "Other" && !draft.otherB2bOrg?.trim()) {
          e.otherB2bOrg = "Other consultancy name is required";
        }
      }
    }
    if (key === "payment") {
      if (draft.totalFee <= 0) e.totalFee = "Enter a fee";
      if (draft.discount > draft.totalFee)
        e.discount = "Discount cannot be more than the total fee";
      const due = Math.max(0, draft.totalFee - draft.discount);
      if (draft.paidAmount > due)
        e.paidAmount = "Initial payment cannot be more than the amount due";
    }
    return e;
  }

  function validate(key = stepKey) {
    const e = issuesFor(key);
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function guardRequired() {
    for (const key of ["personal", "academic", "account", "application", "payment"] as const) {
      const e = issuesFor(key);
      if (Object.keys(e).length) {
        setErrors(e);
        const at = steps.findIndex((item) => item.key === key);
        if (at >= 0) setStep(at);
        return false;
      }
    }
    return true;
  }

  function payload(): Draft {
    const settled = settlePayment(draft.totalFee, draft.discount, draft.paidAmount);
    const rec1 = toTenDigits(draft.recoveryNumber1 || draft.recoveryNumber || "");
    const rec2 = draft.recoveryNumber2 ? toTenDigits(draft.recoveryNumber2) : undefined;
    const rec3 = draft.recoveryNumber3 ? toTenDigits(draft.recoveryNumber3) : undefined;
    const bCgpa =
      draft.bachelorsCgpa !== undefined && draft.bachelorsCgpa !== null
        ? Number(draft.bachelorsCgpa)
        : draft.cgpa;
    const bBranch = draft.bachelorsBranch?.trim() || draft.branch?.trim() || "";
    const bCollege = draft.bachelorsCollege?.trim() || draft.college?.trim() || "";
    const mCollege = draft.mastersCollege?.trim() || draft.mastersDetails?.trim() || undefined;
    const body: Draft = {
      ...draft,
      id: applicationId,
      branch: bBranch,
      college: bCollege,
      bachelorsBranch: bBranch,
      bachelorsCollege: bCollege,
      mastersBranch: draft.mastersBranch?.trim() || undefined,
      mastersCollege: mCollege,
      mastersDetails: draft.mastersDetails?.trim() || mCollege || undefined,
      cgpa: bCgpa,
      bachelorsCgpa: bCgpa,
      mastersCgpa:
        draft.mastersCgpa != null &&
        !Number.isNaN(Number(draft.mastersCgpa)) &&
        Number(draft.mastersCgpa) > 0
          ? Number(draft.mastersCgpa)
          : undefined,
      referredBy: draft.referredBy?.trim() || undefined,
      gmailId: draft.gmailId?.trim() || "",
      gmailId2: draft.gmailId2?.trim() || undefined,
      gmailId3: draft.gmailId3?.trim() || undefined,
      dmatStatus: draft.dmatStatus?.trim() || undefined,
      dmatScore:
        draft.dmatStatus === "Had Score" ? draft.dmatScore?.trim() || undefined : undefined,
      recoveryGmail1: draft.recoveryGmail1?.trim() || undefined,
      recoveryGmail2: draft.recoveryGmail2?.trim() || undefined,
      recoveryGmail3: draft.recoveryGmail3?.trim() || undefined,
      totalFee: settled.totalFee,
      discount: settled.discount,
      paidAmount: settled.paidAmount,
      phone1: toTenDigits(draft.phone1),
      phone2: toTenDigits(draft.phone2),
      recoveryNumber: rec1,
      recoveryNumber1: rec1,
      recoveryNumber2: rec2,
      recoveryNumber3: rec3,
      state: draft.state?.trim(),
      district: draft.district?.trim(),
      villageCity: draft.villageCity?.trim(),
      isManualLocation: draft.isManualLocation ?? false,
      intakeStatus: draft.intakeStatus ?? "Current Intake Student",
      originalIntake: existing?.originalIntake || draft.originalIntake || draft.intake,
      deferredFromIntake:
        draft.intakeStatus === "Deferred Student" ? draft.deferredFromIntake?.trim() : undefined,
      nextPreferredIntake:
        draft.intakeStatus === "Deferred Student" ? draft.nextPreferredIntake?.trim() : undefined,
      deferralDate:
        draft.intakeStatus === "Deferred Student" ? draft.deferralDate?.trim() : undefined,
      deferralReason:
        draft.intakeStatus === "Deferred Student"
          ? draft.deferralReason?.trim() || undefined
          : undefined,
      b2bOrg: draft.leadType === "B2B" ? draft.b2bOrg : undefined,
      otherB2bOrg:
        draft.leadType === "B2B" && draft.b2bOrg === "Other"
          ? draft.otherB2bOrg?.trim()
          : undefined,
      ...scoresForEnglish(draft.englishTest as EnglishTest | undefined, draft.englishScore, {
        ielts: draft.ielts,
        toefl: draft.toefl,
        duolingo: draft.duolingo,
        pte: draft.pte,
        otherName: draft.otherEnglishTestName,
        otherScore: draft.otherEnglishTestScore,
      }),
    };
    if (existing) {
      if (!canEditSecrets || !draft.gmailPassword?.trim()) {
        body.gmailPassword = existing.gmailPassword;
      }
      if (!canEditSecrets || !draft.apsPassword?.trim()) {
        body.apsPassword = existing.apsPassword;
      }
      if (!canEditSecrets || !draft.uniAssistPassword?.trim()) {
        body.uniAssistPassword = existing.uniAssistPassword;
      }
      if (!canEditSecrets) {
        body.uniAssistFiles = existing.uniAssistFiles;
      }
    }
    return body;
  }

  function next() {
    if (!validate()) return;
    if (stepKey === "payment" || stepKey === "documents") {
      if (!guardRequired()) return;
      persistStudent();
    }
    setStep((s) => Math.min(steps.length - 1, s + 1));
  }

  function persistLocal() {
    if (existing) return;
    const copy: Draft = { ...draft };
    void (async () => {
      copy.gmailPassword = await seal(draft.gmailPassword);
      copy.apsPassword = draft.apsPassword ? await seal(draft.apsPassword) : draft.apsPassword;
      copy.uniAssistPassword = draft.uniAssistPassword
        ? await seal(draft.uniAssistPassword)
        : draft.uniAssistPassword;
      localStorage.setItem(DRAFT_KEY, JSON.stringify(copy));
    })();
  }

  function saveDraft() {
    setSaveState("saving");
    persistLocal();
    if (existing) {
      updateStudent(existing.id, payload());
    }
    lastSaved.current = JSON.stringify(draft);
    window.setTimeout(() => setSaveState("saved"), 280);
    toast.success("Draft saved");
  }

  function persistStudent() {
    const body = payload();
    if (existing || savedId) {
      const id = existing?.id ?? savedId!;
      updateStudent(id, body);
      seedDocs(id);
      lastSaved.current = JSON.stringify(draft);
      setSaveState("saved");
      return useAppStore.getState().students.find((s) => s.id === id)!;
    }
    const created = createStudent(body);
    setSavedId(created.id);
    setDraft((d) => ({ ...d, id: created.id }));
    lastSaved.current = JSON.stringify({ ...draft, id: created.id });
    setSaveState("saved");
    localStorage.removeItem(DRAFT_KEY);
    return created;
  }

  function save() {
    if (!guardRequired()) return;
    const created = persistStudent();
    lastSaved.current = JSON.stringify(draft);
    toast.success(existing ? "Student updated" : "Student created successfully");
    void navigate({ to: `${base}/students/${created.id}` });
  }

  function saveAndPortal() {
    if (!guardRequired()) return;
    const created = persistStudent();
    setPortalStudent(created);
  }

  useEffect(() => {
    let cancelled = false;
    void apiRequest<
      Array<{
        id: string;
        email?: string;
        full_name?: string;
        name?: string;
        phone?: string | null;
        department?: string | null;
        designation?: string | null;
        role?: string;
        roles?: string[];
        is_active?: boolean;
        permissions?: string[];
        created_at?: string;
        updated_at?: string;
      }>
    >("/employees")
      .then((rows) => {
        if (cancelled || !Array.isArray(rows) || rows.length === 0) return;
        useAppStore.setState((prev) => {
          const byEmail = new Map(prev.employees.map((e) => [e.email.toLowerCase(), e]));
          for (const row of rows) {
            const email = (row.email || "").toLowerCase();
            if (!email) continue;
            const isAdmin =
              row.role === "admin" ||
              row.role === "super_admin" ||
              (Array.isArray(row.roles) &&
                (row.roles.includes("admin") || row.roles.includes("super_admin")));
            const perms = Array.isArray(row.permissions) ? row.permissions : [];
            const mapped = {
              id: row.id,
              name: row.full_name || row.name || email,
              email,
              phone: row.phone || "",
              role: (isAdmin ? "admin" : "employee") as "admin" | "employee",
              title: row.designation || (isAdmin ? "Administrator" : "Counselor"),
              department: row.department || "Operations",
              status: (row.is_active === false ? "Inactive" : "Active") as "Active" | "Inactive",
              lastActive: row.updated_at || new Date().toISOString(),
              joinedAt: row.created_at || new Date().toISOString(),
              avatarHue: 210,
              canViewPayments:
                isAdmin || perms.includes("payments.read") || perms.includes("payments:read"),
            };
            const existing = byEmail.get(email);
            byEmail.set(email, existing ? { ...existing, ...mapped } : mapped);
          }
          return { employees: [...byEmail.values()] };
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const counselors = useMemo(
    () => employees.filter((e) => e.role === "employee" && e.status === "Active"),
    [employees],
  );
  const payment = settlePayment(draft.totalFee, draft.discount, draft.paidAmount);

  return (
    <div className={cn("mx-auto space-y-6", stepKey === "review" ? "max-w-5xl" : "max-w-3xl")}>
      <PageHeader
        title={existing ? `Edit ${existing.name}` : "Add student"}
        description="Capture personal, academic, application, and optional German-specific details."
      />
      <p className="text-micro text-muted-foreground" aria-live="polite">
        {saveState === "saving" && "Saving…"}
        {saveState === "saved" && "Saved just now"}
        {saveState === "unsaved" && "Unsaved changes"}
      </p>

      <ol className="flex flex-wrap gap-2">
        {steps.map((item, i) => (
          <li key={item.key}>
            <button
              type="button"
              onClick={() => {
                if (i > step) {
                  for (const key of [
                    "personal",
                    "academic",
                    "account",
                    "application",
                    "payment",
                  ] as const) {
                    const at = steps.findIndex((candidate) => candidate.key === key);
                    if (at < 0 || at >= i) continue;
                    const e = issuesFor(key);
                    if (Object.keys(e).length) {
                      setErrors(e);
                      setStep(at);
                      return;
                    }
                  }
                }
                const target = steps[i];
                if (
                  target &&
                  (target.key === "documents" || target.key === "review") &&
                  !existing &&
                  !savedId
                ) {
                  if (!guardRequired()) return;
                  persistStudent();
                }
                setStep(i);
              }}
              className={cn(
                "whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium",
                item.key === stepKey
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground",
              )}
            >
              {String(i + 1).padStart(2, "0")} {item.label}
            </button>
          </li>
        ))}
      </ol>

      <Card className="p-5">
        {stepKey === "personal" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Application ID"
              hint="Assigned automatically. Continues from the last student in this intake."
            >
              <Input
                value={applicationId}
                readOnly
                tabIndex={-1}
                className="bg-secondary font-mono"
              />
            </FormField>
            <FormField label="Intake" required>
              <Select value={draft.intake} onValueChange={(v) => patch({ intake: v as Intake })}>
                <SelectTrigger data-testid="intake-select-trigger">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {activeIntakes.map((i) => (
                    <SelectItem key={i} value={i}>
                      {i}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField label="Student Intake Status" required>
              <Select
                value={draft.intakeStatus ?? "Current Intake Student"}
                onValueChange={(v) => {
                  const isDef = v === "Deferred Student";
                  patch({
                    intakeStatus: v as StudentIntakeStatus,
                    deferredFromIntake: isDef
                      ? draft.deferredFromIntake || draft.intake
                      : undefined,
                    deferralDate: isDef
                      ? draft.deferralDate || new Date().toISOString().slice(0, 10)
                      : undefined,
                  });
                }}
              >
                <SelectTrigger data-testid="student-intake-status-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STUDENT_INTAKE_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            {draft.intakeStatus === "Deferred Student" && (
              <div
                className="sm:col-span-2 space-y-3 rounded-xl border border-amber-300/80 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-700/60 p-4"
                data-testid="deferral-details-group"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                      Deferred Student Deferral Details
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Record the intake from which the student is postponing and select the next
                    target intake.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    label="Deferred From Intake"
                    required
                    error={errors.deferredFromIntake}
                    hint="Intake being postponed"
                  >
                    <Select
                      value={draft.deferredFromIntake || draft.intake}
                      onValueChange={(v) => patch({ deferredFromIntake: v })}
                    >
                      <SelectTrigger data-testid="deferred-from-intake-select">
                        <SelectValue placeholder="Select intake deferred from" />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        {activeIntakes.map((i) => (
                          <SelectItem key={i} value={i}>
                            {i}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField
                    label="Next Preferred Intake"
                    required
                    error={errors.nextPreferredIntake}
                    hint="New target intake (must differ from Deferred From)"
                  >
                    <Select
                      value={draft.nextPreferredIntake || ""}
                      onValueChange={(v) => patch({ nextPreferredIntake: v })}
                    >
                      <SelectTrigger data-testid="next-preferred-intake-select">
                        <SelectValue placeholder="Select next preferred intake" />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        {activeIntakes.map((i) => (
                          <SelectItem key={i} value={i}>
                            {i}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                  <FormField
                    label="Deferral Date"
                    required
                    error={errors.deferralDate}
                    hint="Date student was marked as deferred"
                  >
                    <Input
                      type="date"
                      value={draft.deferralDate || new Date().toISOString().slice(0, 10)}
                      onChange={(e) => patch({ deferralDate: e.target.value })}
                      data-testid="deferral-date-input"
                    />
                  </FormField>
                  <FormField label="Deferral Reason" hint="Optional explanation note">
                    <Input
                      value={draft.deferralReason ?? ""}
                      placeholder="Enter reason for intake deferral (optional)"
                      onChange={(e) => patch({ deferralReason: e.target.value })}
                      data-testid="deferral-reason-input"
                    />
                  </FormField>
                </div>
              </div>
            )}
            <FormField label="Country" required>
              <Select value={draft.country} onValueChange={(v) => patch({ country: v as Country })}>
                <SelectTrigger>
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
            </FormField>
            <FormField label="Name" required error={errors.name}>
              <Input
                value={draft.name}
                onChange={(e) => patch({ name: e.target.value })}
                data-testid="student-name-input"
              />
            </FormField>
            <FormField
              label="Phone 1"
              required
              error={errors.phone1}
              hint="10 digits, no country code"
            >
              <Input
                inputMode="numeric"
                maxLength={10}
                value={draft.phone1}
                placeholder="9876543210"
                onChange={(e) => patch({ phone1: toTenDigits(e.target.value) })}
                data-testid="student-phone1-input"
              />
            </FormField>
            <FormField label="Phone 2" error={errors.phone2} hint="Optional, 10 digits">
              <Input
                inputMode="numeric"
                maxLength={10}
                value={draft.phone2}
                placeholder="9876543210"
                onChange={(e) => patch({ phone2: toTenDigits(e.target.value) })}
              />
            </FormField>
            {/* A. BACHELOR'S DETAILS */}
            <div
              className="sm:col-span-2 space-y-3 rounded-xl border bg-secondary/15 p-4"
              data-testid="bachelors-details-group"
            >
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-foreground">Bachelor's Details</h3>
                <p className="text-xs text-muted-foreground">
                  Undergraduate academic qualification details.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BranchField
                  label="Bachelor's Branch"
                  value={draft.bachelorsBranch || draft.branch}
                  onChange={(v) => patch({ bachelorsBranch: v, branch: v })}
                  error={errors.branch}
                />
                <FormField label="Bachelor's College / University" required error={errors.college}>
                  <Input
                    value={draft.bachelorsCollege || draft.college}
                    placeholder="Enter Bachelor's college or university"
                    onChange={(e) =>
                      patch({ bachelorsCollege: e.target.value, college: e.target.value })
                    }
                    data-testid="student-college-input"
                  />
                </FormField>
              </div>
            </div>

            {/* B. MASTER'S DETAILS */}
            <div
              className="sm:col-span-2 space-y-3 rounded-xl border bg-secondary/15 p-4"
              data-testid="masters-details-group"
            >
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-foreground">Master's Details</h3>
                <p className="text-xs text-muted-foreground">
                  Postgraduate academic qualification details (Optional).
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <BranchField
                  label="Master's Branch"
                  value={draft.mastersBranch ?? ""}
                  onChange={(v) => patch({ mastersBranch: v })}
                />
                <FormField label="Master's College / University" hint="Optional">
                  <Input
                    value={draft.mastersCollege || draft.mastersDetails || ""}
                    placeholder="Enter Master's details (optional)"
                    onChange={(e) => {
                      const val = e.target.value;
                      patch({ mastersCollege: val, mastersDetails: val });
                    }}
                    data-testid="student-masters-details-input"
                  />
                </FormField>
              </div>
            </div>
            <FormField label="Lead by Employee" required>
              {role === "admin" ? (
                <Select value={draft.employeeId} onValueChange={(v) => patch({ employeeId: v })}>
                  <SelectTrigger data-testid="student-employee-select">
                    <SelectValue placeholder="Select counselor" />
                  </SelectTrigger>
                  <SelectContent>
                    {counselors.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={
                    counselors.find((e) => e.id === draft.employeeId)?.name ??
                    currentUser?.name ??
                    "Assigned Counselor"
                  }
                  disabled
                  className="bg-muted text-muted-foreground"
                  data-testid="student-employee-readonly"
                />
              )}
            </FormField>
            <FormField label="Referred By" hint="Optional">
              <Input
                value={draft.referredBy ?? ""}
                placeholder="Enter referrer's name"
                onChange={(e) => patch({ referredBy: e.target.value })}
                data-testid="student-referred-by-input"
              />
            </FormField>

            {/* Student Location Section with Cascading Dropdowns */}
            <StudentLocationFields
              country="India"
              state={draft.state}
              district={draft.district}
              villageCity={draft.villageCity}
              isManualLocation={draft.isManualLocation}
              errors={{
                state: errors.state,
                district: errors.district,
                villageCity: errors.villageCity,
              }}
              onChange={(locationPatch) => patch(locationPatch)}
            />
          </div>
        )}

        {stepKey === "academic" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="Bachelor's CGPA"
              required
              error={errors.bachelorsCgpa}
              hint="0.00 – 10.00 scale"
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                max="10"
                placeholder="e.g. 8.25"
                value={draft.bachelorsCgpa ?? (draft.cgpa ? draft.cgpa : "")}
                onChange={(e) => {
                  const val = e.target.value === "" ? undefined : Number(e.target.value);
                  patch({ bachelorsCgpa: val, cgpa: val ?? 0 });
                }}
                data-testid="student-bachelors-cgpa-input"
              />
            </FormField>

            <FormField
              label="Master's CGPA"
              error={errors.mastersCgpa}
              hint="Optional, 0.00 – 10.00 scale"
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                max="10"
                placeholder="Enter Master's CGPA (optional)"
                value={draft.mastersCgpa ?? ""}
                onChange={(e) => {
                  const val = e.target.value === "" ? undefined : Number(e.target.value);
                  patch({ mastersCgpa: val });
                }}
                data-testid="student-masters-cgpa-input"
              />
            </FormField>

            <FormField
              label="English test"
              required
              error={errors.englishTest}
              className="sm:col-span-2"
            >
              <Select
                value={draft.englishTest}
                onValueChange={(v) => {
                  const test = v as EnglishTest;
                  patch(
                    scoresForEnglish(test, undefined, {
                      ielts: test === "IELTS & TOEFL" || test === "IELTS" ? draft.ielts : undefined,
                      toefl: test === "IELTS & TOEFL" || test === "TOEFL" ? draft.toefl : undefined,
                      duolingo: test === "Duolingo" ? draft.duolingo : undefined,
                      pte: test === "PTE" ? draft.pte : undefined,
                      otherName: test === "Other" ? draft.otherEnglishTestName : undefined,
                      otherScore: test === "Other" ? draft.otherEnglishTestScore : undefined,
                    }),
                  );
                }}
              >
                <SelectTrigger data-testid="student-english-test-select">
                  <SelectValue placeholder="Select test" />
                </SelectTrigger>
                <SelectContent>
                  {ENGLISH_TESTS.map((test) => (
                    <SelectItem key={test} value={test}>
                      {test}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            {draft.englishTest === "IELTS" && (
              <FormField
                label="IELTS Score"
                required
                error={errors.ielts}
                hint="0.0 – 9.0 in 0.5 steps"
                className="sm:col-span-2"
              >
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  max="9"
                  placeholder="e.g. 7.5"
                  value={draft.ielts ?? draft.englishScore ?? ""}
                  data-testid="student-ielts-score-input"
                  onChange={(e) => {
                    const score = e.target.value === "" ? undefined : Number(e.target.value);
                    patch({ ielts: score, englishScore: score });
                  }}
                />
              </FormField>
            )}

            {draft.englishTest === "TOEFL" && (
              <FormField
                label="TOEFL Score"
                required
                error={errors.toefl}
                hint="0 – 120"
                className="sm:col-span-2"
              >
                <Input
                  type="number"
                  step="1"
                  min="0"
                  max="120"
                  placeholder="e.g. 95"
                  value={draft.toefl ?? draft.englishScore ?? ""}
                  data-testid="student-toefl-score-input"
                  onChange={(e) => {
                    const score = e.target.value === "" ? undefined : Number(e.target.value);
                    patch({ toefl: score, englishScore: score });
                  }}
                />
              </FormField>
            )}

            {draft.englishTest === "IELTS & TOEFL" && (
              <div className="grid gap-4 sm:grid-cols-2 sm:col-span-2">
                <FormField
                  label="IELTS Score"
                  required
                  error={errors.ielts}
                  hint="0.0 – 9.0 in 0.5 steps"
                >
                  <Input
                    type="number"
                    step="0.5"
                    min="0"
                    max="9"
                    placeholder="e.g. 7.5"
                    value={draft.ielts ?? ""}
                    data-testid="student-dual-ielts-score-input"
                    onChange={(e) => {
                      const score = e.target.value === "" ? undefined : Number(e.target.value);
                      patch({ ielts: score });
                    }}
                  />
                </FormField>
                <FormField label="TOEFL Score" required error={errors.toefl} hint="0 – 120">
                  <Input
                    type="number"
                    step="1"
                    min="0"
                    max="120"
                    placeholder="e.g. 95"
                    value={draft.toefl ?? ""}
                    data-testid="student-dual-toefl-score-input"
                    onChange={(e) => {
                      const score = e.target.value === "" ? undefined : Number(e.target.value);
                      patch({ toefl: score });
                    }}
                  />
                </FormField>
              </div>
            )}

            {draft.englishTest === "Duolingo" && (
              <FormField
                label="Duolingo Score"
                required
                error={errors.duolingo}
                hint="0 – 160"
                className="sm:col-span-2"
              >
                <Input
                  type="number"
                  step="1"
                  min="0"
                  max="160"
                  placeholder="e.g. 115"
                  value={draft.duolingo ?? draft.englishScore ?? ""}
                  data-testid="student-duolingo-score-input"
                  onChange={(e) => {
                    const score = e.target.value === "" ? undefined : Number(e.target.value);
                    patch({ duolingo: score, englishScore: score });
                  }}
                />
              </FormField>
            )}

            {draft.englishTest === "PTE" && (
              <FormField
                label="PTE Score"
                required
                error={errors.pte}
                hint="10 – 90"
                className="sm:col-span-2"
              >
                <Input
                  type="number"
                  step="1"
                  min="10"
                  max="90"
                  placeholder="e.g. 68"
                  value={draft.pte ?? draft.englishScore ?? ""}
                  data-testid="student-pte-score-input"
                  onChange={(e) => {
                    const score = e.target.value === "" ? undefined : Number(e.target.value);
                    patch({ pte: score, englishScore: score });
                  }}
                />
              </FormField>
            )}

            {draft.englishTest === "Other" && (
              <div className="grid gap-4 sm:grid-cols-2 sm:col-span-2">
                <FormField
                  label="Other English Test Name"
                  required
                  error={errors.otherEnglishTestName}
                >
                  <Input
                    placeholder="e.g. OET, Cambridge English"
                    value={draft.otherEnglishTestName ?? ""}
                    data-testid="student-other-test-name-input"
                    onChange={(e) => patch({ otherEnglishTestName: e.target.value })}
                  />
                </FormField>
                <FormField
                  label="Other English Test Score"
                  required
                  error={errors.otherEnglishTestScore}
                >
                  <Input
                    type="number"
                    step="0.1"
                    min="0"
                    placeholder="Score"
                    value={draft.otherEnglishTestScore ?? draft.englishScore ?? ""}
                    data-testid="student-other-test-score-input"
                    onChange={(e) => {
                      const score = e.target.value === "" ? undefined : Number(e.target.value);
                      patch({ otherEnglishTestScore: score, englishScore: score });
                    }}
                  />
                </FormField>
              </div>
            )}

            {germany && (
              <FormField label="German grade">
                <Input
                  type="number"
                  step="0.1"
                  value={draft.germanGrade ?? ""}
                  onChange={(e) =>
                    patch({ germanGrade: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </FormField>
            )}
            {draft.country === "USA" && (
              <FormField label="GRE">
                <Input
                  type="number"
                  value={draft.gre ?? ""}
                  onChange={(e) =>
                    patch({ gre: e.target.value ? Number(e.target.value) : undefined })
                  }
                />
              </FormField>
            )}
            <FormField label="German language">
              <Select
                value={draft.germanLanguage}
                onValueChange={(v) => patch({ germanLanguage: v })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GERMAN_LEVELS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>

            {/* DMAT Section */}
            <div
              className="sm:col-span-2 space-y-3 rounded-xl border bg-secondary/15 p-4"
              data-testid="dmat-details-group"
            >
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold text-foreground">DMAT Details</h3>
                <p className="text-xs text-muted-foreground">
                  Digital Marketing Aptitude Test status and score.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="DMAT Status" hint="Optional">
                  <Select
                    value={draft.dmatStatus || "none"}
                    onValueChange={(v) => {
                      const val = v === "none" ? undefined : (v as DmatStatus);
                      patch({
                        dmatStatus: val,
                        dmatScore: val !== "Had Score" ? undefined : draft.dmatScore,
                      });
                    }}
                  >
                    <SelectTrigger data-testid="student-dmat-status-select">
                      <SelectValue placeholder="Select DMAT status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None / Not Applicable</SelectItem>
                      {DMAT_STATUS_OPTIONS.map((status) => (
                        <SelectItem key={status} value={status}>
                          {status}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                {draft.dmatStatus === "Had Score" ? (
                  <FormField
                    label="DMAT Score"
                    required
                    error={errors.dmatScore}
                    hint="Numeric or text format"
                  >
                    <Input
                      placeholder="e.g. 315 or 85%"
                      value={draft.dmatScore ?? ""}
                      onChange={(e) => patch({ dmatScore: e.target.value })}
                      data-testid="student-dmat-score-input"
                    />
                  </FormField>
                ) : (
                  <div className="flex items-center text-xs text-muted-foreground pt-6">
                    {draft.dmatStatus ? `Selected: ${draft.dmatStatus}` : "No DMAT recorded"}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {stepKey === "account" && (
          <div className="grid gap-4">
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
              Sensitive information. Passwords are masked and encrypted when the student is saved.
              Only an administrator or the assigned counselor can reveal them.
            </p>

            {/* Dynamic Gmail Accounts Section (Up to 3) */}
            <div
              className="space-y-4 rounded-xl border bg-secondary/15 p-4"
              data-testid="student-gmail-section"
            >
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold text-foreground">Gmail Accounts</h3>
                  <p className="text-xs text-muted-foreground">
                    Support up to three Gmail addresses. Primary Gmail is mandatory.
                  </p>
                </div>
                {(!showGmail2 || !showGmail3) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (!showGmail2) {
                        setShowGmail2(true);
                      } else if (!showGmail3) {
                        setShowGmail3(true);
                      }
                    }}
                    className="h-8 gap-1 text-xs"
                    data-testid="add-gmail-button"
                  >
                    <Plus className="size-3.5" />
                    Add Gmail
                  </Button>
                )}
              </div>

              <div className="space-y-3">
                <FormField
                  label="Primary Gmail ID"
                  required
                  error={errors.gmailId}
                  hint="Must be a valid @gmail.com address"
                >
                  <Input
                    type="email"
                    placeholder="student@gmail.com"
                    value={draft.gmailId}
                    onChange={(e) =>
                      patch({ gmailId: e.target.value.trim(), email: e.target.value.trim() })
                    }
                    data-testid="student-gmail-input"
                  />
                </FormField>

                {showGmail2 && (
                  <div className="flex items-start gap-2">
                    <div className="flex-1">
                      <FormField
                        label="Additional Gmail ID 2"
                        error={errors.gmailId2}
                        hint="Optional, must be valid @gmail.com"
                      >
                        <Input
                          type="email"
                          placeholder="additional.gmail2@gmail.com"
                          value={draft.gmailId2 ?? ""}
                          onChange={(e) => patch({ gmailId2: e.target.value.trim() })}
                          data-testid="student-gmail-2-input"
                        />
                      </FormField>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6 size-9 text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        if (showGmail3) {
                          patch({ gmailId2: draft.gmailId3, gmailId3: "" });
                          setShowGmail3(false);
                        } else {
                          patch({ gmailId2: "" });
                          setShowGmail2(false);
                        }
                      }}
                      title="Remove Gmail ID 2"
                      data-testid="remove-gmail-2-button"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                )}

                {showGmail3 && (
                  <div className="flex items-start gap-2">
                    <div className="flex-1">
                      <FormField
                        label="Additional Gmail ID 3"
                        error={errors.gmailId3}
                        hint="Optional, must be valid @gmail.com"
                      >
                        <Input
                          type="email"
                          placeholder="additional.gmail3@gmail.com"
                          value={draft.gmailId3 ?? ""}
                          onChange={(e) => patch({ gmailId3: e.target.value.trim() })}
                          data-testid="student-gmail-3-input"
                        />
                      </FormField>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6 size-9 text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        patch({ gmailId3: "" });
                        setShowGmail3(false);
                      }}
                      title="Remove Gmail ID 3"
                      data-testid="remove-gmail-3-button"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                )}
              </div>
            </div>

            <PasswordField
              label="Gmail password"
              value={canEditSecrets ? draft.gmailPassword : ""}
              onChange={canEditSecrets ? (v) => patch({ gmailPassword: v }) : undefined}
            />

            {/* Three Independent Recovery Gmail Addresses */}
            <div
              className="space-y-3 rounded-xl border bg-muted/10 p-4"
              data-testid="recovery-gmail-section"
            >
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold">Account Recovery Gmail Addresses</h3>
                <p className="text-xs text-muted-foreground">
                  Enter up to three independent recovery Gmail addresses for account restoration.
                  All recovery emails are optional.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField
                  label="Recovery Gmail 1"
                  error={errors.recoveryGmail1}
                  hint="Optional email"
                >
                  <Input
                    type="email"
                    placeholder="e.g. recovery1@gmail.com"
                    value={draft.recoveryGmail1 || ""}
                    onChange={(e) => patch({ recoveryGmail1: e.target.value.trim() })}
                    data-testid="recovery-gmail-1-input"
                  />
                </FormField>
                <FormField
                  label="Recovery Gmail 2"
                  error={errors.recoveryGmail2}
                  hint="Optional email"
                >
                  <Input
                    type="email"
                    placeholder="e.g. recovery2@gmail.com"
                    value={draft.recoveryGmail2 || ""}
                    onChange={(e) => patch({ recoveryGmail2: e.target.value.trim() })}
                    data-testid="recovery-gmail-2-input"
                  />
                </FormField>
                <FormField
                  label="Recovery Gmail 3"
                  error={errors.recoveryGmail3}
                  hint="Optional email"
                >
                  <Input
                    type="email"
                    placeholder="e.g. recovery3@gmail.com"
                    value={draft.recoveryGmail3 || ""}
                    onChange={(e) => patch({ recoveryGmail3: e.target.value.trim() })}
                    data-testid="recovery-gmail-3-input"
                  />
                </FormField>
              </div>
            </div>

            {/* Three Independent Recovery Numbers */}
            <div
              className="space-y-3 rounded-xl border bg-muted/10 p-4"
              data-testid="recovery-numbers-section"
            >
              <div className="space-y-0.5">
                <h3 className="text-sm font-semibold">Account Recovery Numbers</h3>
                <p className="text-xs text-muted-foreground">
                  Enter up to three independent recovery numbers for account restoration. Enter a
                  10-digit mobile number without the country code.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField
                  label="Recovery Number 1"
                  required
                  error={errors.recoveryNumber1}
                  hint="Required, 10 digits"
                >
                  <Input
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9876543210"
                    value={draft.recoveryNumber1 || ""}
                    onChange={(e) => {
                      const digits = toTenDigits(e.target.value);
                      patch({ recoveryNumber1: digits, recoveryNumber: digits });
                    }}
                    data-testid="recovery-number-1-input"
                  />
                </FormField>
                <FormField
                  label="Recovery Number 2"
                  error={errors.recoveryNumber2}
                  hint="Optional, 10 digits"
                >
                  <Input
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Optional 10 digits"
                    value={draft.recoveryNumber2 || ""}
                    onChange={(e) => patch({ recoveryNumber2: toTenDigits(e.target.value) })}
                    data-testid="recovery-number-2-input"
                  />
                </FormField>
                <FormField
                  label="Recovery Number 3"
                  error={errors.recoveryNumber3}
                  hint="Optional, 10 digits"
                >
                  <Input
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="Optional 10 digits"
                    value={draft.recoveryNumber3 || ""}
                    onChange={(e) => patch({ recoveryNumber3: toTenDigits(e.target.value) })}
                    data-testid="recovery-number-3-input"
                  />
                </FormField>
              </div>
            </div>
            <FormField label="Device">
              <Input value={draft.device} onChange={(e) => patch({ device: e.target.value })} />
            </FormField>
            <label className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
              2-step verification
              <Switch checked={draft.twoStep} onCheckedChange={(v) => patch({ twoStep: !!v })} />
            </label>
          </div>
        )}

        {stepKey === "application" && (
          <div className="grid gap-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Application status">
                <Select
                  value={draft.status}
                  onValueChange={(v) => patch({ status: v as ApplicationStatus })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPLICATION_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Lead type">
                <Select
                  value={draft.leadType}
                  onValueChange={(v) =>
                    patch({
                      leadType: v as LeadType,
                      b2bOrg: v === "B2B" ? draft.b2bOrg : undefined,
                      otherB2bOrg: v === "B2B" ? draft.otherB2bOrg : undefined,
                    })
                  }
                >
                  <SelectTrigger data-testid="lead-type-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Direct">Direct</SelectItem>
                    <SelectItem value="B2B">B2B</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="University Type">
                <Select
                  value={draft.universityType || "Public University"}
                  onValueChange={(v) => patch({ universityType: v as UniversityType })}
                >
                  <SelectTrigger data-testid="university-type-select">
                    <SelectValue placeholder="Select university type" />
                  </SelectTrigger>
                  <SelectContent>
                    {UNIVERSITY_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              {draft.leadType === "B2B" && (
                <>
                  <FormField label="B2B consultancy" required error={errors.b2bOrg}>
                    <Select
                      value={draft.b2bOrg || undefined}
                      onValueChange={(v) =>
                        patch({
                          b2bOrg: v,
                          otherB2bOrg: v === "Other" ? draft.otherB2bOrg : undefined,
                        })
                      }
                    >
                      <SelectTrigger data-testid="b2b-consultancy-select">
                        <SelectValue placeholder="Select consultancy" />
                      </SelectTrigger>
                      <SelectContent className="max-h-60">
                        {activeConsultancies.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                        <SelectItem value="Other">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                  {draft.b2bOrg === "Other" && (
                    <FormField label="Other Consultancy Name" required error={errors.otherB2bOrg}>
                      <Input
                        placeholder="Enter consultancy name"
                        value={draft.otherB2bOrg || ""}
                        onChange={(e) => patch({ otherB2bOrg: e.target.value })}
                        data-testid="other-b2b-org-input"
                      />
                    </FormField>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {stepKey === "germany" && (
          <section className="grid gap-5">
            <div>
              <h2 className="text-sm font-semibold">German-Specific Details</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Germany-specific and optional. APS and Uni-Assist logins, blocked account,
                enrollment status, and student dorm status. Leave anything you do not have yet — a
                student can still be added.
              </p>
            </div>
            {draft.country !== "Germany" && (
              <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground">
                Destination is {draft.country}. These fields are only needed for Germany
                applications, and none of them are required.
              </p>
            )}
            {!canEditSecrets ? (
              <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">
                Only an administrator or the assigned counselor can view or change these
                credentials.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="APS Applied By">
                  <Select
                    value={draft.apsAppliedBy || ""}
                    onValueChange={(v) =>
                      patch({ apsAppliedBy: v ? (v as ApsAppliedBy) : undefined })
                    }
                  >
                    <SelectTrigger data-testid="aps-applied-by-select">
                      <SelectValue placeholder="Select option" />
                    </SelectTrigger>
                    <SelectContent>
                      {APS_APPLIED_BY_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="APS Username">
                  <Input
                    value={draft.apsUsername ?? ""}
                    autoComplete="off"
                    onChange={(e) => patch({ apsUsername: e.target.value })}
                  />
                </FormField>
                <PasswordField
                  label="APS Password"
                  value={draft.apsPassword ?? ""}
                  onChange={(v) => patch({ apsPassword: v })}
                />
                <FormField label="Uni-Assist ID">
                  <Input
                    value={draft.uniAssistId ?? ""}
                    autoComplete="off"
                    onChange={(e) => patch({ uniAssistId: e.target.value })}
                  />
                </FormField>
                <PasswordField
                  label="Uni-Assist Password"
                  value={draft.uniAssistPassword ?? ""}
                  onChange={(v) => patch({ uniAssistPassword: v })}
                />
                <FormField label="Blocked Account">
                  <Select
                    value={draft.blockedAccount || "Not Applied"}
                    onValueChange={(v) => patch({ blockedAccount: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {BLOCKED_ACCOUNT_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                      {draft.blockedAccount &&
                        !(BLOCKED_ACCOUNT_OPTIONS as readonly string[]).includes(
                          draft.blockedAccount,
                        ) && (
                          <SelectItem value={draft.blockedAccount}>
                            {draft.blockedAccount}
                          </SelectItem>
                        )}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="Enrollment Status">
                  <Select
                    value={draft.enrollment || "Not Applied"}
                    onValueChange={(v) => patch({ enrollment: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ENROLLMENT_STATUS_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                      {draft.enrollment &&
                        !(ENROLLMENT_STATUS_OPTIONS as readonly string[]).includes(
                          draft.enrollment,
                        ) && <SelectItem value={draft.enrollment}>{draft.enrollment}</SelectItem>}
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField label="Student Dorm Status">
                  <Select
                    value={draft.studentDorm || "Not Applied"}
                    onValueChange={(v) => patch({ studentDorm: v })}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STUDENT_DORM_STATUS_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {opt}
                        </SelectItem>
                      ))}
                      {draft.studentDorm &&
                        !(STUDENT_DORM_STATUS_OPTIONS as readonly string[]).includes(
                          draft.studentDorm,
                        ) && <SelectItem value={draft.studentDorm}>{draft.studentDorm}</SelectItem>}
                    </SelectContent>
                  </Select>
                </FormField>
                <div className="hidden sm:block" />
              </div>
            )}
          </section>
        )}

        {stepKey === "payment" && (
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <FormField label="Total fee (₹)" required error={errors.totalFee}>
                <Input
                  inputMode="numeric"
                  value={moneyFieldValue(draft.totalFee)}
                  onChange={(e) => patch({ totalFee: moneyFromInput(e.target.value) })}
                />
              </FormField>
              <FormField label="Initial payment (₹)" error={errors.paidAmount}>
                <Input
                  inputMode="numeric"
                  placeholder="0"
                  value={moneyFieldValue(draft.paidAmount)}
                  onChange={(e) => patch({ paidAmount: moneyFromInput(e.target.value) })}
                />
              </FormField>
              <FormField label="Discount (₹)" error={errors.discount}>
                <Input
                  inputMode="numeric"
                  placeholder="0"
                  value={moneyFieldValue(draft.discount)}
                  onChange={(e) => patch({ discount: moneyFromInput(e.target.value) })}
                />
              </FormField>
            </div>
            <dl className="grid gap-2 rounded-lg border bg-secondary/50 px-3 py-2.5 text-sm sm:grid-cols-2">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Amount due</dt>
                <dd className="font-semibold tabular-nums">{formatINR(payment.payable)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-muted-foreground">Remaining</dt>
                <dd className="font-semibold tabular-nums">{formatINR(payment.remaining)}</dd>
              </div>
            </dl>
          </div>
        )}

        {stepKey === "documents" && (
          <DocumentsStep
            draft={draft}
            student={existing ?? liveStudent}
            onUploadPortal={() => saveAndPortal()}
          />
        )}

        {stepKey === "review" && (
          <ReviewStep
            draft={draft}
            applicationId={applicationId}
            payment={payment}
            counselorName={counselors.find((e) => e.id === draft.employeeId)?.name ?? "Unassigned"}
            canEditSecrets={canEditSecrets}
            onNotes={(notes) => patch({ notes })}
            onNavigateStep={(s) => setStep(s)}
          />
        )}

        <div className="mt-6 flex flex-wrap justify-between gap-2">
          <Button variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>
            Back
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={saveDraft}>
              Save draft
            </Button>
            {stepKey === "documents" && (
              <Button variant="outline" onClick={saveAndPortal}>
                Save & create upload portal
              </Button>
            )}
            {stepKey !== "review" ? (
              <Button onClick={next}>
                {stepKey === "documents" ? "Save & continue" : "Continue"}
              </Button>
            ) : (
              <Button onClick={save}>{existing ? "Save changes" : "Create student"}</Button>
            )}
          </div>
        </div>
      </Card>
      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={(v) => {
          setLeaveOpen(v);
          if (!v && blocker.status === "blocked") blocker.reset();
        }}
        title="You have unsaved changes."
        description="Leave this student without saving?"
        confirmLabel="Leave without saving"
        cancelLabel="Stay"
        destructive
        onConfirm={() => {
          lastSaved.current = JSON.stringify(draft);
          setLeaveOpen(false);
          if (blocker.status === "blocked") blocker.proceed();
          else void navigate({ to: `${base}/students` });
        }}
      />
      {portalStudent && (
        <PortalShareDrawer
          open={!!portalStudent}
          onOpenChange={(v) => {
            if (!v) {
              const id = portalStudent.id;
              setPortalStudent(null);
              void navigate({ to: `${base}/students/${id}` });
            }
          }}
          student={portalStudent}
          startCreated
        />
      )}
    </div>
  );
}

function dash(value: string | number | undefined | null) {
  if (value == null) return "—";
  const text = String(value).trim();
  return text ? text : "—";
}

function ReviewField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 break-words text-sm font-medium">{value}</p>
    </div>
  );
}

function ReviewSection({
  title,
  hint,
  children,
  wide,
  onEdit,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  wide?: boolean;
  onEdit?: () => void;
}) {
  return (
    <section className={cn("rounded-xl border bg-secondary/20 p-4", wide && "sm:col-span-2")}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{title}</h3>
        {onEdit && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onEdit}
            className="h-7 px-2 text-xs font-medium text-primary hover:text-primary hover:bg-primary/10"
            data-testid={`review-edit-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
          >
            Edit
          </Button>
        )}
      </div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

function ReviewStep({
  draft,
  applicationId,
  payment,
  counselorName,
  canEditSecrets,
  onNotes,
  onNavigateStep,
}: {
  draft: Draft;
  applicationId: string;
  payment: SettledPayment;
  counselorName: string;
  canEditSecrets: boolean;
  onNotes: (notes: string) => void;
  onNavigateStep: (stepIndex: number) => void;
}) {
  const english = englishFromStudent(draft);
  const documents = rulesForCountry(draft.country);

  const formatReviewEnglishScore = () => {
    if (draft.englishTest === "Not Taken") return "Not Taken";
    if (draft.englishTest === "IELTS & TOEFL") {
      return `IELTS: ${draft.ielts ?? "—"} · TOEFL: ${draft.toefl ?? "—"}`;
    }
    if (draft.englishTest === "Other") {
      return `${draft.otherEnglishTestName || "Other"}: ${draft.otherEnglishTestScore ?? draft.englishScore ?? "—"}`;
    }
    if (draft.englishTest === "IELTS") {
      return draft.ielts != null
        ? String(draft.ielts)
        : draft.englishScore != null
          ? String(draft.englishScore)
          : "—";
    }
    if (draft.englishTest === "TOEFL") {
      return draft.toefl != null
        ? String(draft.toefl)
        : draft.englishScore != null
          ? String(draft.englishScore)
          : "—";
    }
    if (draft.englishTest === "Duolingo") {
      return draft.duolingo != null
        ? String(draft.duolingo)
        : draft.englishScore != null
          ? String(draft.englishScore)
          : "—";
    }
    if (draft.englishTest === "PTE") {
      return draft.pte != null
        ? String(draft.pte)
        : draft.englishScore != null
          ? String(draft.englishScore)
          : "—";
    }
    return english.englishScore != null ? String(english.englishScore) : "—";
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <ReviewSection title="01 Personal" onEdit={() => onNavigateStep(0)}>
        <ReviewField label="Application ID" value={applicationId} />
        <ReviewField label="Name" value={dash(draft.name)} />
        <ReviewField label="Phone 1" value={dash(draft.phone1)} />
        <ReviewField label="Phone 2" value={dash(draft.phone2)} />
        <ReviewField label="Email" value={dash(draft.email)} />
        <ReviewField label="Country" value={draft.country} />
        <ReviewField label="Intake" value={draft.intake} />
        <ReviewField
          label="Student Intake Status"
          value={draft.intakeStatus ?? "Current Intake Student"}
        />
        {draft.intakeStatus === "Deferred Student" && (
          <>
            <ReviewField label="Deferred From Intake" value={dash(draft.deferredFromIntake)} />
            <ReviewField label="Next Preferred Intake" value={dash(draft.nextPreferredIntake)} />
            <ReviewField label="Deferral Date" value={dash(draft.deferralDate)} />
            {draft.deferralReason && (
              <ReviewField label="Deferral Reason" value={draft.deferralReason} />
            )}
          </>
        )}
        <ReviewField label="State" value={dash(draft.state)} />
        <ReviewField label="District" value={dash(draft.district)} />
        <ReviewField label="Village / City" value={dash(draft.villageCity)} />
        <ReviewField
          label="Bachelor's Branch"
          value={dash(draft.bachelorsBranch || draft.branch)}
        />
        <ReviewField
          label="Bachelor's College / University"
          value={dash(draft.bachelorsCollege || draft.college)}
        />
        <ReviewField label="Master's Branch" value={dash(draft.mastersBranch)} />
        <ReviewField
          label="Master's College / University"
          value={dash(draft.mastersCollege || draft.mastersDetails)}
        />
        <ReviewField label="Branch" value={dash(draft.bachelorsBranch || draft.branch)} />
        <ReviewField
          label="College / University"
          value={dash(draft.bachelorsCollege || draft.college)}
        />
        <ReviewField label="Master's" value={dash(draft.mastersCollege || draft.mastersDetails)} />
        <ReviewField label="Lead by Employee" value={counselorName} />
        <ReviewField label="Referred By" value={dash(draft.referredBy)} />
      </ReviewSection>

      <ReviewSection title="02 Academic" onEdit={() => onNavigateStep(1)}>
        <ReviewField
          label="Bachelor's CGPA"
          value={
            draft.bachelorsCgpa != null
              ? Number(draft.bachelorsCgpa).toFixed(2)
              : draft.cgpa
                ? draft.cgpa.toFixed(2)
                : "—"
          }
        />
        <ReviewField
          label="Master's CGPA"
          value={draft.mastersCgpa != null ? Number(draft.mastersCgpa).toFixed(2) : "—"}
        />
        <ReviewField label="English test" value={dash(draft.englishTest ?? english.englishTest)} />
        <ReviewField label="English score" value={formatReviewEnglishScore()} />
        <ReviewField
          label="German grade"
          value={draft.germanGrade != null ? draft.germanGrade.toFixed(1) : "—"}
        />
        <ReviewField label="GRE" value={draft.gre != null ? String(draft.gre) : "—"} />
        <ReviewField label="German language" value={dash(draft.germanLanguage)} />
        <ReviewField label="DMAT Status" value={dash(draft.dmatStatus)} />
        {draft.dmatStatus === "Had Score" && (
          <ReviewField label="DMAT Score" value={dash(draft.dmatScore)} />
        )}
      </ReviewSection>

      <ReviewSection
        title="03 Account"
        hint="Sensitive credentials. Reveal only when you need them."
        onEdit={() => onNavigateStep(2)}
      >
        <ReviewField label="Primary Gmail ID" value={dash(draft.gmailId)} />
        <ReviewField label="Gmail ID" value={dash(draft.gmailId)} />
        {draft.gmailId2 && <ReviewField label="Additional Gmail ID 2" value={draft.gmailId2} />}
        {draft.gmailId3 && <ReviewField label="Additional Gmail ID 3" value={draft.gmailId3} />}
        <PasswordField label="Gmail password" value={canEditSecrets ? draft.gmailPassword : ""} />
        <ReviewField label="Recovery Gmail 1" value={dash(draft.recoveryGmail1)} />
        <ReviewField label="Recovery Gmail 2" value={dash(draft.recoveryGmail2)} />
        <ReviewField label="Recovery Gmail 3" value={dash(draft.recoveryGmail3)} />
        <ReviewField
          label="Recovery Number 1"
          value={dash(draft.recoveryNumber1 || draft.recoveryNumber)}
        />
        <ReviewField label="Recovery Number 2" value={dash(draft.recoveryNumber2)} />
        <ReviewField label="Recovery Number 3" value={dash(draft.recoveryNumber3)} />
        <ReviewField label="Device" value={dash(draft.device)} />
        <ReviewField label="2-step verification" value={draft.twoStep ? "Enabled" : "Off"} />
      </ReviewSection>

      <ReviewSection title="04 Application" onEdit={() => onNavigateStep(3)}>
        <ReviewField label="Application status" value={draft.status} />
        <ReviewField label="Lead type" value={draft.leadType} />
        <ReviewField label="University Type" value={draft.universityType || "Public University"} />
        <ReviewField
          label="B2B consultancy"
          value={
            draft.leadType === "B2B"
              ? draft.b2bOrg === "Other"
                ? `${draft.otherB2bOrg || "Other"} (Other)`
                : dash(draft.b2bOrg)
              : "—"
          }
        />
      </ReviewSection>

      <ReviewSection
        title="German-Specific Details"
        hint="Germany-specific. Optional — blank fields do not block registration."
        wide
        onEdit={() => onNavigateStep(4)}
      >
        <ReviewField label="APS Applied By" value={dash(draft.apsAppliedBy)} />
        <ReviewField label="APS Username" value={dash(draft.apsUsername)} />
        <PasswordField
          label="APS Password"
          value={canEditSecrets ? (draft.apsPassword ?? "") : ""}
        />
        <ReviewField label="Uni-Assist ID" value={dash(draft.uniAssistId)} />
        <PasswordField
          label="Uni-Assist Password"
          value={canEditSecrets ? (draft.uniAssistPassword ?? "") : ""}
        />
        <ReviewField label="Blocked Account" value={dash(draft.blockedAccount)} />
        <ReviewField label="Enrollment Status" value={dash(draft.enrollment)} />
        <ReviewField label="Student Dorm Status" value={dash(draft.studentDorm)} />
      </ReviewSection>

      <ReviewSection title="05 Payment" onEdit={() => onNavigateStep(5)}>
        <ReviewField label="Total fee" value={formatINR(payment.totalFee)} />
        <ReviewField label="Discount" value={formatINR(payment.discount)} />
        <ReviewField label="Amount due" value={formatINR(payment.payable)} />
        <ReviewField label="Initial payment" value={formatINR(payment.paidAmount)} />
        <ReviewField label="Remaining" value={formatINR(payment.remaining)} />
        <ReviewField label="Payment status" value={payment.status} />
      </ReviewSection>

      <ReviewSection
        title="06 Documents"
        hint={`Checklist for ${draft.country}. Saved when the student is created.`}
        wide
        onEdit={() => onNavigateStep(6)}
      >
        {documents.map((rule) => (
          <div
            key={rule.type}
            className="flex items-baseline justify-between gap-3 rounded-lg border bg-card px-3 py-2"
          >
            <div>
              <p className="text-sm font-medium">{rule.type}</p>
              <p className="text-micro text-muted-foreground">{categoryForType(rule.type)}</p>
            </div>
            <span className="shrink-0 text-micro text-muted-foreground">
              {rule.required ? "Required" : "Optional"}
            </span>
          </div>
        ))}
      </ReviewSection>

      <section className="rounded-xl border bg-secondary/20 p-4 sm:col-span-2">
        <h3 className="text-sm font-semibold">Notes</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Anything the counselor should remember about this student.
        </p>
        <Textarea
          className="mt-3 min-h-24"
          value={draft.notes}
          placeholder="No notes recorded."
          onChange={(e) => onNotes(e.target.value)}
        />
      </section>
    </div>
  );
}

function DocumentsStep({
  draft,
  student,
  onUploadPortal,
}: {
  draft: Draft;
  student?: Student;
  onUploadPortal: () => void;
}) {
  const rules = rulesForCountry(draft.country);
  if (student) {
    return (
      <div className="-mx-1">
        <DocumentWorkspace
          student={student}
          compactHeader
          showPortalBanner
          onCreatePortal={onUploadPortal}
        />
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Documents</h2>
        <p className="text-sm text-muted-foreground">
          Upload, manage and collect documents for this student.
        </p>
      </div>
      <p className="text-sm text-muted-foreground">
        Requirements below are configured for {draft.country}. They are business rules for this
        destination, not universal requirements. Saving this student creates the checklist. Use Save
        & create upload portal to generate a student link.
      </p>
      <ul className="divide-y rounded-xl border">
        {rules.map((rule) => (
          <li key={rule.type} className="flex items-center justify-between px-3 py-2.5 text-sm">
            <span>
              <span className="font-medium">{rule.type}</span>
              <span className="ml-2 text-micro text-muted-foreground">
                {categoryForType(rule.type)}
              </span>
            </span>
            <span className="text-micro text-muted-foreground">
              {rule.required ? "Required" : "Optional"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
