import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { createEmptySeed as createSeed } from "@/lib/mock-data";
import { copyFileData, removeFileData, setFileData } from "@/lib/file-cache";
import { removeVaultFile } from "@/lib/file-vault";
import {
  buildRequirementDocs,
  categoryForType,
  DEFAULT_PORTAL_PERMISSIONS,
  generatePortalToken,
} from "@/lib/documents";
import type {
  Application,
  ApplicationProcessType,
  ApplicationStatus,
  AppNotification,
  AuditAction,
  AuditEvent,
  AuditSeverity,
  DeferralEvent,
  DocumentActivity,
  DocumentVersion,
  IntakeRecord,
  B2BConsultancyRecord,
  Lead,
  OrgSettings,
  PaymentRecord,
  PaymentStatus,
  PaymentTransaction,
  PortalAccessLog,
  PortalAccessMethod,
  PortalPermissions,
  Student,
  StudentDocument,
  StudentDocumentPortal,
  StudentIntakeStatus,
  ThemeMode,
  University,
  UniversityShortlist,
  UniversityType,
  User,
  WorkItem,
} from "@/lib/types";
import { intakeIdPrefix } from "@/lib/types";
import { settlePayment } from "@/lib/payment";
import {
  createBackendPortalToken,
  revokeBackendPortalToken,
  syncBulkDeleteStudents,
  syncCreateStudent,
  syncDeferStudent,
  syncDeleteStudent,
  syncUpdateStudent,
} from "@/lib/backend-sync";
import { STUDENTS_QUERY_KEY, queryClient } from "@/lib/query-client";

const seed = createSeed();

function uid(prefix: string) {
  return `${prefix}-${Math.floor(100000 + Math.random() * 900000)}`;
}

function nextStudentId(students: Student[], intake: string) {
  const prefix = intakeIdPrefix(intake);
  const nums = students
    .filter((s) => s.id.startsWith(prefix + "_"))
    .map((s) => Number(s.id.split("_")[1]))
    .filter((n) => !Number.isNaN(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${prefix}_${String(next).padStart(3, "0")}`;
}

export function nextApplicationId(_applications?: Application[]) {
  return uid("APP");
}

export { nextStudentId };

export interface UploadDocumentInput {
  studentId: string;
  type: string;
  name: string;
  fileName: string;
  fileType: string;
  fileSize: string;
  dataUrl?: string;
  replaceExistingId?: string;
  asNewVersionOf?: string;
  actorName?: string;
  actorRole?: "admin" | "employee" | "student";
  studentInstruction?: string;
  internalNote?: string;
  dueDate?: string;
  universityId?: string;
  universityName?: string;
  course?: string;
  required?: boolean;
  fromStudent?: boolean;
  forceNew?: boolean;
}

export interface AppStore {
  hydrated: boolean;
  currentUser: User | null;
  theme: ThemeMode;
  sidebarCollapsed: boolean;
  students: Student[];
  employees: User[];
  universities: University[];
  applications: Application[];
  payments: PaymentRecord[];
  paymentTransactions: PaymentTransaction[];
  leads: Lead[];
  documents: StudentDocument[];
  documentVersions: DocumentVersion[];
  documentActivities: DocumentActivity[];
  portals: StudentDocumentPortal[];
  portalAccessLogs: PortalAccessLog[];
  workItems: WorkItem[];
  shortlists: UniversityShortlist[];
  auditEvents: AuditEvent[];
  notifications: AppNotification[];
  settings: OrgSettings;
  setHydrated: (v: boolean) => void;
  setTheme: (theme: ThemeMode) => void;
  setSidebarCollapsed: (v: boolean) => void;
  login: (
    email: string,
    _password: string,
  ) => { ok: true; user: User } | { ok: false; error: string };
  logout: () => void;
  appendAudit: (
    partial: Omit<
      AuditEvent,
      "id" | "timestamp" | "user" | "userId" | "role" | "ip" | "userAgent"
    > & {
      severity?: AuditSeverity;
      user?: string;
      userId?: string;
      role?: AuditEvent["role"];
    },
  ) => void;
  createStudent: (
    data: Omit<Student, "id" | "createdAt" | "updatedAt" | "avatarHue" | "paymentStatus"> & {
      id?: string;
    },
  ) => Student;
  updateStudent: (id: string, patch: Partial<Student>) => void;
  deleteStudent: (id: string) => Promise<{ ok: boolean; error?: string }>;
  bulkDeleteStudents: (ids: string[]) => Promise<{ ok: boolean; count?: number; error?: string }>;
  reconcileBackendStudents: (backendStudents: Student[]) => void;
  deferStudent: (
    studentId: string,
    input: {
      deferredFromIntake: string;
      nextPreferredIntake: string;
      deferralDate: string;
      deferralReason?: string;
    },
  ) => void;
  reactivateStudent: (studentId: string, confirmedIntake: string) => void;
  changeStudentStatus: (id: string, status: ApplicationStatus) => void;
  assignEmployee: (studentId: string, employeeId: string) => void;
  updatePayment: (
    studentId: string,
    patch: Partial<PaymentRecord> & { paidAmount?: number },
  ) => void;
  recordStudentPayment: (input: {
    studentId: string;
    amount: number;
    paymentDate: string;
    method: string;
    customMethod?: string;
    reference?: string;
    notes?: string;
    receiptUrl?: string;
    receiptFileName?: string;
    recordedBy?: string;
    recordedById?: string;
  }) => {
    ok: boolean;
    transaction: PaymentTransaction;
    remaining: number;
    totalPaid: number;
    status: PaymentStatus;
  };
  upsertUniversity: (data: University) => void;
  archiveUniversity: (id: string) => void;
  duplicateUniversity: (id: string) => University | null;
  deleteUniversity: (id: string) => void;
  toggleShortlist: (studentId: string, universityId: string) => void;
  setShortlist: (studentId: string, universityIds: string[]) => void;
  setShortlistMessage: (studentId: string, studentMessage: string) => void;
  clearShortlist: (studentId: string) => void;
  createApplicationsFromShortlist: (
    studentId: string,
    universityIds: string[],
  ) => { created: number; skipped: number };
  upsertLead: (data: Lead) => void;
  deleteLead: (id: string) => void;
  upsertApplication: (data: Application) => void;
  updateApplication: (id: string, patch: Partial<Application>) => void;
  updateEmployee: (id: string, patch: Partial<User>) => void;
  createEmployee: (input: {
    name: string;
    email: string;
    phone: string;
    title: string;
    department: string;
    password: string;
  }) => { ok: true; employee: User } | { ok: false; error: string };
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  addDocument: (doc: Omit<StudentDocument, "id">) => StudentDocument;
  uploadDocumentFile: (
    input: UploadDocumentInput,
  ) =>
    | { ok: true; document: StudentDocument }
    | { ok: false; error: string; existing?: StudentDocument };
  verifyDocument: (id: string) => void;
  rejectDocument: (id: string, reason: string, note?: string) => void;
  requestReplacement: (id: string, reason: string, message: string, dueDate?: string) => void;
  requestDocument: (input: {
    studentId: string;
    type: string;
    required: boolean;
    priority?: StudentDocument["priority"];
    dueDate?: string;
    studentInstruction?: string;
    universityId?: string;
    universityName?: string;
    course?: string;
  }) => StudentDocument;
  updateDocumentMeta: (id: string, patch: Partial<StudentDocument>) => void;
  deleteDocuments: (ids: string[]) => void;
  recordDocumentView: (id: string) => void;
  recordDocumentDownload: (id: string) => void;
  seedStudentDocuments: (studentId: string) => void;
  createPortal: (input: {
    studentId: string;
    accessMethod: PortalAccessMethod;
    email?: string;
    expiresAt?: string;
    permissions?: PortalPermissions;
    token?: string;
    backendTokenId?: string;
  }) => StudentDocumentPortal;
  updatePortal: (id: string, patch: Partial<StudentDocumentPortal>) => void;
  revokePortal: (id: string) => void;
  regeneratePortal: (id: string) => StudentDocumentPortal | null;
  logPortalAccess: (portalId: string, action: string, actor?: string) => void;
  touchPortalAccess: (token: string) => void;
  intakes: IntakeRecord[];
  b2bConsultancies: B2BConsultancyRecord[];
  addIntake: (intake: Omit<IntakeRecord, "id" | "createdAt" | "updatedAt">) => {
    ok: boolean;
    error?: string;
    intake?: IntakeRecord;
  };
  updateIntake: (
    id: string,
    patch: Partial<Omit<IntakeRecord, "id" | "createdAt">>,
  ) => { ok: boolean; error?: string; intake?: IntakeRecord };
  deleteIntake: (id: string) => { ok: boolean; error?: string };
  archiveIntake: (id: string) => void;
  addB2BConsultancy: (
    consultancy: Omit<B2BConsultancyRecord, "id" | "createdAt" | "updatedAt">,
  ) => { ok: boolean; error?: string; consultancy?: B2BConsultancyRecord };
  updateB2BConsultancy: (
    id: string,
    patch: Partial<Omit<B2BConsultancyRecord, "id" | "createdAt">>,
  ) => { ok: boolean; error?: string; consultancy?: B2BConsultancyRecord };
  deleteB2BConsultancy: (id: string) => { ok: boolean; error?: string };
  archiveB2BConsultancy: (id: string) => void;
  updateWorkItem: (id: string, patch: Partial<WorkItem>) => void;
  updateSettings: (patch: Partial<OrgSettings>) => void;
  resetDemo: () => void;
}

function actorSnapshot(state: { currentUser: User | null }) {
  const user = state.currentUser;
  return {
    user: user?.name ?? "System",
    userId: user?.id ?? "system",
    role: (user?.role ?? "admin") as AuditEvent["role"],
    ip: "192.168.14.22",
    userAgent:
      typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 48) : "Abroad Aspirants Web",
  };
}

function makeAudit(
  state: { currentUser: User | null },
  partial: Omit<
    AuditEvent,
    "id" | "timestamp" | "user" | "userId" | "role" | "ip" | "userAgent"
  > & {
    severity?: AuditSeverity;
    user?: string;
    userId?: string;
    role?: AuditEvent["role"];
  },
): AuditEvent {
  const { severity, user, userId, role, ...rest } = partial;
  const snap = actorSnapshot(state);
  return {
    id: uid("AUD"),
    timestamp: new Date().toISOString(),
    ...snap,
    ...rest,
    user: user ?? snap.user,
    userId: userId ?? snap.userId,
    role: role ?? snap.role,
    severity: severity ?? "INFO",
  };
}

function notice(
  title: string,
  body: string,
  href: string,
  kind: AppNotification["kind"] = "document",
): AppNotification {
  return {
    id: uid("NT"),
    title,
    body,
    timestamp: new Date().toISOString(),
    read: false,
    href,
    kind,
  };
}

function workspaceHref(state: { currentUser: User | null }, studentId: string) {
  return `/${state.currentUser?.role === "employee" ? "employee" : "admin"}/students/${studentId}`;
}

function activity(
  documentId: string,
  studentId: string,
  actor: string,
  actorRole: DocumentActivity["actorRole"],
  action: string,
  detail?: string,
): DocumentActivity {
  return {
    id: uid("DA"),
    documentId,
    studentId,
    actor,
    actorRole,
    action,
    detail,
    timestamp: new Date().toISOString(),
  };
}

function touchShortlist(
  list: UniversityShortlist[],
  studentId: string,
  mutator: (entry: UniversityShortlist) => UniversityShortlist,
): UniversityShortlist[] {
  const now = new Date().toISOString();
  const existing = list.find((s) => s.studentId === studentId);
  if (!existing) {
    return [
      mutator({
        studentId,
        universityIds: [],
        studentMessage: "",
        createdAt: now,
        updatedAt: now,
      }),
      ...list,
    ];
  }
  return list.map((s) => (s.studentId === studentId ? { ...mutator(s), updatedAt: now } : s));
}

function extrasForStudent(
  s: { applications: Application[]; universities: University[] },
  studentId: string,
) {
  return s.applications
    .filter((a) => a.studentId === studentId)
    .slice(0, 1)
    .map((a) => {
      const uni = s.universities.find((u) => u.id === a.universityId);
      return uni
        ? {
            type: "SOP",
            required: true,
            universityId: uni.id,
            universityName: uni.name,
            course: uni.course,
          }
        : undefined;
    })
    .filter(Boolean) as Array<{
    type: string;
    required: boolean;
    universityId: string;
    universityName: string;
    course: string;
  }>;
}

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      hydrated: false,
      currentUser: null,
      theme: "light",
      sidebarCollapsed: false,
      students: seed.students,
      employees: seed.employees,
      universities: seed.universities,
      applications: seed.applications,
      payments: seed.payments,
      paymentTransactions: seed.paymentTransactions ?? [],
      leads: seed.leads,
      documents: seed.documents,
      documentVersions: seed.documentVersions,
      documentActivities: seed.documentActivities,
      portals: seed.portals,
      portalAccessLogs: seed.portalAccessLogs,
      workItems: seed.workItems,
      shortlists: [],
      auditEvents: seed.auditEvents,
      notifications: seed.notifications,
      settings: seed.settings,
      intakes: seed.intakes ?? [],
      b2bConsultancies: seed.b2bConsultancies ?? [],
      setHydrated: (v) => set({ hydrated: v }),
      setTheme: (theme) => set({ theme }),
      setSidebarCollapsed: (v) => set({ sidebarCollapsed: v }),
      login: (email, password) => {
        const normalized = email.trim().toLowerCase();
        const user = get().employees.find((e) => e.email.toLowerCase() === normalized);
        if (!user) return { ok: false, error: "We couldn't find a workspace for that email." };
        if (user.status === "Inactive") return { ok: false, error: "This account is inactive." };
        if (user.password && user.password !== password) {
          return { ok: false, error: "That password doesn't match." };
        }
        set((s) => ({
          currentUser: user,
          auditEvents: [
            makeAudit(s, {
              action: "LOGIN",
              module: "Auth",
              recordId: user.id,
              details: `${user.name} signed in`,
              severity: "INFO",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true, user };
      },
      logout: () => {
        const user = get().currentUser;
        set((s) => ({
          currentUser: null,
          auditEvents: user
            ? [
                makeAudit(
                  { currentUser: user },
                  {
                    action: "LOGOUT",
                    module: "Auth",
                    recordId: user.id,
                    details: `${user.name} signed out`,
                    severity: "INFO",
                  },
                ),
                ...s.auditEvents,
              ]
            : s.auditEvents,
        }));
      },
      appendAudit: (partial) =>
        set((s) => ({ auditEvents: [makeAudit(s, partial), ...s.auditEvents] })),
      createStudent: (data) => {
        const students = get().students;
        let id = data.id?.trim() || nextStudentId(students, data.intake);
        if (students.some((s) => s.id === id)) id = nextStudentId(students, data.intake);
        const now = new Date().toISOString();
        const settled = settlePayment(data.totalFee, data.discount ?? 0, data.paidAmount ?? 0);
        const paymentStatus: PaymentStatus = settled.status;
        const recovery1 = data.recoveryNumber1 || data.recoveryNumber || "";
        const bCgpa =
          data.bachelorsCgpa !== undefined && data.bachelorsCgpa !== null
            ? Number(data.bachelorsCgpa)
            : data.cgpa;
        const bBranch = data.bachelorsBranch?.trim() || data.branch || "CSE";
        const bCollege = data.bachelorsCollege?.trim() || data.college || "";
        const mBranch = data.mastersBranch?.trim() || undefined;
        const mCollege = data.mastersCollege?.trim() || data.mastersDetails?.trim() || undefined;

        const intakeStatus: StudentIntakeStatus = data.intakeStatus || "Current Intake Student";
        const originalIntake = data.originalIntake || data.intake;
        let deferralHistory = data.deferralHistory ? [...data.deferralHistory] : [];
        let deferredFromIntake = data.deferredFromIntake;
        let nextPreferredIntake = data.nextPreferredIntake;
        let deferralDate = data.deferralDate;
        const deferralReason = data.deferralReason?.trim() || undefined;

        if (intakeStatus === "Deferred Student") {
          deferredFromIntake = deferredFromIntake || data.intake;
          nextPreferredIntake = nextPreferredIntake || data.intake;
          deferralDate = deferralDate || now.slice(0, 10);
          if (deferralHistory.length === 0) {
            deferralHistory = [
              {
                id: uid("DEF"),
                deferredFromIntake,
                nextPreferredIntake,
                deferralDate,
                deferralReason,
                recordedAt: now,
                recordedBy: get().currentUser?.name || "Staff",
                recordedById: get().currentUser?.id,
              },
            ];
          }
        }

        const student: Student = {
          ...data,
          id,
          intakeStatus,
          originalIntake,
          deferredFromIntake: intakeStatus === "Deferred Student" ? deferredFromIntake : undefined,
          nextPreferredIntake:
            intakeStatus === "Deferred Student" ? nextPreferredIntake : undefined,
          deferralDate: intakeStatus === "Deferred Student" ? deferralDate : undefined,
          deferralReason: intakeStatus === "Deferred Student" ? deferralReason : undefined,
          deferralHistory,
          branch: bBranch,
          college: bCollege,
          bachelorsBranch: bBranch,
          bachelorsCollege: bCollege,
          mastersBranch: mBranch,
          mastersCollege: mCollege,
          cgpa: bCgpa,
          bachelorsCgpa: bCgpa,
          mastersCgpa:
            data.mastersCgpa != null &&
            !Number.isNaN(Number(data.mastersCgpa)) &&
            Number(data.mastersCgpa) > 0
              ? Number(data.mastersCgpa)
              : undefined,
          gmailId: data.gmailId?.trim() || "",
          gmailId2: data.gmailId2?.trim() || undefined,
          gmailId3: data.gmailId3?.trim() || undefined,
          dmatStatus: data.dmatStatus?.trim() || undefined,
          dmatScore:
            data.dmatStatus === "Had Score" ? data.dmatScore?.trim() || undefined : undefined,
          recoveryNumber: recovery1,
          recoveryNumber1: recovery1,
          recoveryGmail1: data.recoveryGmail1 || undefined,
          recoveryGmail2: data.recoveryGmail2 || undefined,
          recoveryGmail3: data.recoveryGmail3 || undefined,
          referredBy: data.referredBy?.trim() || undefined,
          mastersDetails: data.mastersDetails?.trim() || undefined,
          totalFee: settled.totalFee,
          discount: settled.discount,
          paidAmount: settled.paidAmount,
          createdAt: now,
          updatedAt: now,
          avatarHue: Math.floor(Math.random() * 360),
          paymentStatus,
          phone2: data.phone2 ?? "",
          notes: data.notes ?? "",
        };
        const extras = extrasForStudent(get(), id);
        const seeded = buildRequirementDocs(student, extras, now).map((d) => ({
          ...d,
          id: uid("DOC"),
        }));
        set((s) => ({
          students: [student, ...s.students],
          documents: [...seeded, ...s.documents],
          payments: [
            {
              id: uid("PAY"),
              studentId: id,
              totalFee: settled.totalFee,
              initialPayment: settled.paidAmount,
              remaining: settled.remaining,
              discount: settled.discount,
              status: paymentStatus,
              lastPayment: student.paidAmount > 0 ? now : undefined,
              method: student.paidAmount > 0 ? "UPI" : undefined,
            },
            ...s.payments,
          ],
          paymentTransactions:
            settled.paidAmount > 0
              ? [
                  {
                    id: `TXN-INIT-${id}`,
                    studentId: id,
                    amount: settled.paidAmount,
                    paymentDate: now.slice(0, 10),
                    method: "Bank Transfer",
                    reference: `INIT-${id}`,
                    notes: "Initial registration payment",
                    recordedBy: s.currentUser?.name || "Counselor",
                    recordedById: s.currentUser?.id,
                    createdAt: now,
                    updatedAt: now,
                    status: "Completed",
                  },
                  ...s.paymentTransactions,
                ]
              : s.paymentTransactions,
          notifications: [
            notice(
              "New student registered",
              `${student.name} (${student.id}) was added.`,
              `/${s.currentUser?.role === "employee" ? "employee" : "admin"}/students/${student.id}`,
              "student",
            ),
            ...s.notifications,
          ],
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Students",
              recordId: id,
              details: `Created student ${student.name}`,
              after: student.status,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        syncCreateStudent(student, (backendId) => {
          set((s) => ({
            students: s.students.map((st) => (st.id === student.id ? { ...st, backendId } : st)),
          }));
          const pendingPortals = get().portals.filter(
            (p) =>
              p.studentId === student.id &&
              p.status === "active" &&
              !(p as StudentDocumentPortal & { backendTokenId?: string }).backendTokenId,
          );
          for (const p of pendingPortals) {
            void createBackendPortalToken({ studentBackendId: backendId }).then((issued) => {
              if (!issued) return;
              set((s) => ({
                portals: s.portals.map((cur) =>
                  cur.id === p.id
                    ? {
                        ...cur,
                        token: issued.portal_token,
                        expiresAt: issued.expires_at,
                        backendTokenId: issued.token_id,
                      }
                    : cur,
                ),
              }));
            });
          }
        });
        return student;
      },
      updateStudent: (id, patch) => {
        set((s) => {
          const prev = s.students.find((st) => st.id === id);
          if (!prev) return {};
          const now = new Date().toISOString();
          const moneyTouched =
            patch.totalFee !== undefined ||
            patch.paidAmount !== undefined ||
            patch.discount !== undefined;
          const rec1 =
            patch.recoveryNumber1 !== undefined
              ? patch.recoveryNumber1
              : patch.recoveryNumber !== undefined
                ? patch.recoveryNumber
                : undefined;
          const bCgpa = patch.bachelorsCgpa !== undefined ? patch.bachelorsCgpa : patch.cgpa;
          const bBranch =
            patch.bachelorsBranch !== undefined ? patch.bachelorsBranch : patch.branch;
          const bCollege =
            patch.bachelorsCollege !== undefined ? patch.bachelorsCollege : patch.college;
          const mCollege =
            patch.mastersCollege !== undefined ? patch.mastersCollege : patch.mastersDetails;

          const isTransitionToDeferred =
            patch.intakeStatus === "Deferred Student" && prev.intakeStatus !== "Deferred Student";
          const isTransitionToCurrent =
            patch.intakeStatus === "Current Intake Student" &&
            prev.intakeStatus === "Deferred Student";

          let auditEvent: AuditEvent;

          let next: Student = {
            ...prev,
            ...patch,
            originalIntake: prev.originalIntake || prev.intake,
            deferralHistory: patch.deferralHistory
              ? [...patch.deferralHistory]
              : prev.deferralHistory
                ? [...prev.deferralHistory]
                : [],
            ...(bBranch !== undefined ? { branch: bBranch, bachelorsBranch: bBranch } : {}),
            ...(bCollege !== undefined ? { college: bCollege, bachelorsCollege: bCollege } : {}),
            ...(mCollege !== undefined
              ? { mastersCollege: mCollege, mastersDetails: mCollege }
              : {}),
            ...(bCgpa !== undefined ? { cgpa: bCgpa, bachelorsCgpa: bCgpa } : {}),
            ...(rec1 !== undefined ? { recoveryNumber: rec1, recoveryNumber1: rec1 } : {}),
            updatedAt: now,
          };

          if (isTransitionToDeferred) {
            const defFrom = patch.deferredFromIntake || prev.intake;
            const defNext = patch.nextPreferredIntake || patch.intake || prev.intake;
            const defDate = patch.deferralDate || now.slice(0, 10);
            const defReason = patch.deferralReason?.trim() || undefined;
            const deferralEvent: DeferralEvent = {
              id: uid("DEF"),
              deferredFromIntake: defFrom,
              nextPreferredIntake: defNext,
              deferralDate: defDate,
              deferralReason: defReason,
              recordedAt: now,
              recordedBy: s.currentUser?.name || "Staff",
              recordedById: s.currentUser?.id,
            };
            const updatedHistory = [...(prev.deferralHistory || []), deferralEvent];
            next = {
              ...next,
              intakeStatus: "Deferred Student",
              intake: defNext,
              deferredFromIntake: defFrom,
              nextPreferredIntake: defNext,
              deferralDate: defDate,
              deferralReason: defReason,
              deferralHistory: updatedHistory,
            };
            auditEvent = makeAudit(s, {
              action: "STATUS_CHANGE",
              module: "Students",
              recordId: id,
              before: prev.intakeStatus || "Current Intake Student",
              after: "Deferred Student",
              details: `Deferred student ${prev.name} from ${defFrom} to ${defNext}${defReason ? ` (${defReason})` : ""}`,
              severity: "WARNING",
            });
          } else if (isTransitionToCurrent) {
            const confirmedIntake = patch.intake || prev.nextPreferredIntake || prev.intake;
            next = {
              ...next,
              intakeStatus: "Current Intake Student",
              intake: confirmedIntake,
              deferredFromIntake: undefined,
              nextPreferredIntake: undefined,
              deferralDate: undefined,
              deferralReason: undefined,
              deferralHistory: prev.deferralHistory ? [...prev.deferralHistory] : [],
            };
            auditEvent = makeAudit(s, {
              action: "STATUS_CHANGE",
              module: "Students",
              recordId: id,
              before: "Deferred Student",
              after: "Current Intake Student",
              details: `Reactivated deferred student ${prev.name} to active intake ${confirmedIntake}`,
              severity: "SUCCESS",
            });
          } else {
            auditEvent = makeAudit(s, {
              action: "UPDATE",
              module: "Students",
              recordId: id,
              details: `Updated student ${id}`,
              severity: "INFO",
            });
          }
          if (patch.uniAssistFiles) {
            const keep = new Set(patch.uniAssistFiles.map((f) => f.id));
            for (const file of prev.uniAssistFiles ?? []) {
              if (!keep.has(file.id)) void removeVaultFile(file.id);
            }
          }
          let payments = s.payments;
          if (moneyTouched) {
            const settled = settlePayment(next.totalFee, next.discount, next.paidAmount);
            next = {
              ...next,
              totalFee: settled.totalFee,
              discount: settled.discount,
              paidAmount: settled.paidAmount,
              paymentStatus: settled.status,
            };
            const existing = payments.find((p) => p.studentId === id);
            const row: PaymentRecord = {
              id: existing?.id ?? uid("PAY"),
              studentId: id,
              totalFee: settled.totalFee,
              initialPayment: settled.paidAmount,
              remaining: settled.remaining,
              discount: settled.discount,
              status: settled.status,
              lastPayment: settled.paidAmount > 0 ? now : existing?.lastPayment,
              method: existing?.method ?? (settled.paidAmount > 0 ? "UPI" : undefined),
            };
            payments = existing
              ? payments.map((p) => (p.studentId === id ? row : p))
              : [row, ...payments];
          }
          return {
            students: s.students.map((st) => (st.id === id ? next : st)),
            payments,
            auditEvents: [auditEvent, ...s.auditEvents],
          };
        });
        syncUpdateStudent(get().students.find((st) => st.id === id));
      },
      deleteStudent: async (id) => {
        if (get().currentUser?.role !== "admin") {
          return { ok: false, error: "Only administrators can delete students." };
        }
        const target = get().students.find((st) => st.id === id);
        if (target?.backendId) {
          try {
            await syncDeleteStudent(target.backendId);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to delete student from database";
            return { ok: false, error: msg };
          }
        }
        set((s) => {
          if (s.currentUser?.role !== "admin") return {};
          const removed = s.students.find((st) => st.id === id);
          for (const file of removed?.uniAssistFiles ?? []) void removeVaultFile(file.id);
          return {
            students: s.students.filter((st) => st.id !== id),
            applications: s.applications.filter((a) => a.studentId !== id),
            payments: s.payments.filter((p) => p.studentId !== id),
            paymentTransactions: (s.paymentTransactions ?? []).filter((pt) => pt.studentId !== id),
            documents: s.documents.filter((d) => d.studentId !== id),
            documentVersions: s.documentVersions.filter((d) => d.studentId !== id),
            documentActivities: s.documentActivities.filter((d) => d.studentId !== id),
            portals: s.portals.filter((p) => p.studentId !== id),
            portalAccessLogs: s.portalAccessLogs.filter((p) => p.studentId !== id),
            workItems: s.workItems.filter((w) => w.studentId !== id),
            auditEvents: [
              makeAudit(s, {
                action: "DELETE",
                module: "Students",
                recordId: id,
                details: `Permanently deleted student ${id}`,
                severity: "CRITICAL",
              }),
              ...s.auditEvents,
            ],
          };
        });
        void queryClient.invalidateQueries({ queryKey: STUDENTS_QUERY_KEY });
        return { ok: true };
      },
      bulkDeleteStudents: async (ids) => {
        if (get().currentUser?.role !== "admin") {
          return { ok: false, error: "Only administrators can bulk delete students." };
        }
        const idSet = new Set(ids);
        const targets = get().students.filter((st) => idSet.has(st.id));
        const backendIds = targets.map((st) => st.backendId).filter((v): v is string => Boolean(v));
        if (backendIds.length > 0) {
          try {
            await syncBulkDeleteStudents(backendIds);
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to bulk delete students";
            return { ok: false, error: msg };
          }
        }
        set((s) => {
          if (s.currentUser?.role !== "admin") return {};
          for (const st of targets) {
            for (const file of st.uniAssistFiles ?? []) void removeVaultFile(file.id);
          }
          return {
            students: s.students.filter((st) => !idSet.has(st.id)),
            applications: s.applications.filter((a) => !idSet.has(a.studentId)),
            payments: s.payments.filter((p) => !idSet.has(p.studentId)),
            paymentTransactions: (s.paymentTransactions ?? []).filter(
              (pt) => !idSet.has(pt.studentId),
            ),
            documents: s.documents.filter((d) => !idSet.has(d.studentId)),
            documentVersions: s.documentVersions.filter((d) => !idSet.has(d.studentId)),
            documentActivities: s.documentActivities.filter((d) => !idSet.has(d.studentId)),
            portals: s.portals.filter((p) => !idSet.has(p.studentId)),
            portalAccessLogs: s.portalAccessLogs.filter((p) => !idSet.has(p.studentId)),
            workItems: s.workItems.filter((w) => !idSet.has(w.studentId)),
            auditEvents: [
              makeAudit(s, {
                action: "DELETE",
                module: "Students",
                recordId: ids[0] ?? "BULK",
                details: `Bulk deleted ${targets.length} student(s)`,
                severity: "CRITICAL",
              }),
              ...s.auditEvents,
            ],
          };
        });
        void queryClient.invalidateQueries({ queryKey: STUDENTS_QUERY_KEY });
        return { ok: true, count: targets.length };
      },
      reconcileBackendStudents: (backendStudents) => {
        set((s) => {
          const activeIds = new Set(backendStudents.map((st) => st.id));
          return {
            students: backendStudents,
            applications: s.applications.filter((a) => activeIds.has(a.studentId)),
            payments: s.payments.filter((p) => activeIds.has(p.studentId)),
            paymentTransactions: (s.paymentTransactions ?? []).filter((pt) =>
              activeIds.has(pt.studentId),
            ),
            documents: s.documents.filter((d) => activeIds.has(d.studentId)),
            documentVersions: s.documentVersions.filter((d) => activeIds.has(d.studentId)),
            documentActivities: s.documentActivities.filter((d) => activeIds.has(d.studentId)),
            portals: s.portals.filter((p) => activeIds.has(p.studentId)),
            portalAccessLogs: s.portalAccessLogs.filter((p) => activeIds.has(p.studentId)),
            workItems: s.workItems.filter((w) => activeIds.has(w.studentId)),
          };
        });
      },
      deferStudent: (studentId, input) => {
        get().updateStudent(studentId, {
          intakeStatus: "Deferred Student",
          deferredFromIntake: input.deferredFromIntake,
          nextPreferredIntake: input.nextPreferredIntake,
          deferralDate: input.deferralDate,
          deferralReason: input.deferralReason,
          intake: input.nextPreferredIntake,
        });
        syncDeferStudent(
          get().students.find((st) => st.id === studentId),
          input,
        );
      },
      reactivateStudent: (studentId, confirmedIntake) => {
        get().updateStudent(studentId, {
          intakeStatus: "Current Intake Student",
          intake: confirmedIntake,
        });
      },
      changeStudentStatus: (id, status) => {
        set((s) => {
          const prev = s.students.find((st) => st.id === id)?.status;
          return {
            students: s.students.map((st) =>
              st.id === id ? { ...st, status, updatedAt: new Date().toISOString() } : st,
            ),
            auditEvents: [
              makeAudit(s, {
                action: "STATUS_CHANGE",
                module: "Students",
                recordId: id,
                before: prev,
                after: status,
                details: `Status ${prev} → ${status}`,
                severity: "WARNING",
              }),
              ...s.auditEvents,
            ],
            notifications: [
              notice(
                "Employee changed student status",
                `${s.currentUser?.name ?? "Someone"} moved ${id} to ${status}.`,
                workspaceHref(s, id),
                "student",
              ),
              ...s.notifications,
            ],
          };
        });
        syncUpdateStudent(get().students.find((st) => st.id === id));
      },
      assignEmployee: (studentId, employeeId) =>
        set((s) => {
          const prev = s.students.find((st) => st.id === studentId)?.employeeId;
          return {
            students: s.students.map((st) =>
              st.id === studentId ? { ...st, employeeId, updatedAt: new Date().toISOString() } : st,
            ),
            auditEvents: [
              makeAudit(s, {
                action: "EMPLOYEE_ASSIGN",
                module: "Students",
                recordId: studentId,
                before: prev,
                after: employeeId,
                details: `Assigned counselor ${employeeId}`,
                severity: "INFO",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      updatePayment: (studentId, patch) =>
        set((s) => {
          const student = s.students.find((st) => st.id === studentId);
          const paidAmount = patch.paidAmount ?? student?.paidAmount ?? 0;
          const totalFee = patch.totalFee ?? student?.totalFee ?? 0;
          const discount = patch.discount ?? student?.discount ?? 0;
          const settled = settlePayment(totalFee, discount, paidAmount);
          const now = new Date().toISOString();
          return {
            students: s.students.map((st) =>
              st.id === studentId
                ? {
                    ...st,
                    paidAmount: settled.paidAmount,
                    totalFee: settled.totalFee,
                    discount: settled.discount,
                    paymentStatus: settled.status,
                    updatedAt: now,
                  }
                : st,
            ),
            payments: s.payments.map((p) =>
              p.studentId === studentId
                ? {
                    ...p,
                    totalFee: settled.totalFee,
                    discount: settled.discount,
                    remaining: settled.remaining,
                    status: settled.status,
                    lastPayment: now,
                    initialPayment: p.initialPayment || settled.paidAmount,
                  }
                : p,
            ),
            auditEvents: [
              makeAudit(s, {
                action: "PAYMENT_UPDATE",
                module: "Payments",
                recordId: studentId,
                before: student?.paymentStatus,
                after: settled.status,
                details: `Payment updated for ${studentId}`,
                severity: "WARNING",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      recordStudentPayment: (input) => {
        const state = get();
        const student = state.students.find((st) => st.id === input.studentId);
        if (!student) {
          return {
            ok: false,
            transaction: {} as PaymentTransaction,
            remaining: 0,
            totalPaid: 0,
            status: "Pending",
          };
        }

        const nowIso = new Date().toISOString();
        const currentTxns = (state.paymentTransactions || []).filter(
          (t) => t.studentId === input.studentId && t.status !== "Voided",
        );

        const currentTxnsTotal = currentTxns.reduce((sum, t) => sum + t.amount, 0);
        const baselinePaid = Math.max(currentTxnsTotal, Number(student.paidAmount) || 0);

        const backfillTxns: PaymentTransaction[] = [];
        if (baselinePaid > currentTxnsTotal) {
          const unbackedAmount = baselinePaid - currentTxnsTotal;
          backfillTxns.push({
            id: `TXN-INIT-${student.id}`,
            studentId: student.id,
            amount: unbackedAmount,
            paymentDate: student.createdAt ? student.createdAt.slice(0, 10) : nowIso.slice(0, 10),
            method: "Bank Transfer",
            reference: `INIT-${student.id}`,
            notes: "Initial registration payment",
            recordedBy: student.employeeId
              ? (state.employees.find((e) => e.id === student.employeeId)?.name ?? "Counselor")
              : "Admissions Team",
            recordedById: student.employeeId,
            createdAt: student.createdAt || nowIso,
            updatedAt: student.createdAt || nowIso,
            status: "Completed",
          });
        }

        const newTxn: PaymentTransaction = {
          id: `TXN-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
          studentId: input.studentId,
          amount: Math.max(0, Math.round(Number(input.amount) || 0)),
          paymentDate: input.paymentDate || nowIso.slice(0, 10),
          method: input.method,
          customMethod: input.customMethod?.trim() || undefined,
          reference: input.reference?.trim() || undefined,
          notes: input.notes?.trim() || undefined,
          receiptUrl: input.receiptUrl,
          receiptFileName: input.receiptFileName,
          recordedBy: input.recordedBy || state.currentUser?.name || "Counselor",
          recordedById: input.recordedById || state.currentUser?.id,
          createdAt: nowIso,
          updatedAt: nowIso,
          status: "Completed",
        };

        const newTotalPaid = baselinePaid + newTxn.amount;
        const settled = settlePayment(student.totalFee, student.discount || 0, newTotalPaid);

        set((s) => ({
          paymentTransactions: [newTxn, ...backfillTxns, ...s.paymentTransactions],
          students: s.students.map((st) =>
            st.id === input.studentId
              ? {
                  ...st,
                  paidAmount: settled.paidAmount,
                  paymentStatus: settled.status,
                  updatedAt: nowIso,
                }
              : st,
          ),
          payments: s.payments.map((p) =>
            p.studentId === input.studentId
              ? {
                  ...p,
                  totalFee: settled.totalFee,
                  discount: settled.discount,
                  remaining: settled.remaining,
                  status: settled.status,
                  lastPayment: nowIso,
                  initialPayment: p.initialPayment || settled.paidAmount,
                  method: newTxn.method,
                }
              : p,
          ),
          auditEvents: [
            makeAudit(s, {
              action: "PAYMENT_UPDATE",
              module: "Payments",
              recordId: input.studentId,
              before: student.paymentStatus,
              after: settled.status,
              details: `Recorded ₹${newTxn.amount.toLocaleString("en-IN")} payment via ${newTxn.customMethod || newTxn.method} (${newTxn.paymentDate}). Balance: ₹${settled.remaining.toLocaleString("en-IN")}`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
          notifications: [
            notice(
              "Payment recorded",
              `₹${newTxn.amount.toLocaleString("en-IN")} received for ${student.name}. Remaining due: ₹${settled.remaining.toLocaleString("en-IN")}.`,
              workspaceHref(s, input.studentId),
              "payment",
            ),
            ...s.notifications,
          ],
        }));

        return {
          ok: true,
          transaction: newTxn,
          remaining: settled.remaining,
          totalPaid: settled.paidAmount,
          status: settled.status,
        };
      },
      upsertUniversity: (data) =>
        set((s) => {
          const exists = s.universities.some((u) => u.id === data.id);
          return {
            universities: exists
              ? s.universities.map((u) => (u.id === data.id ? data : u))
              : [data, ...s.universities],
            auditEvents: [
              makeAudit(s, {
                action: exists ? "UNIVERSITY_UPDATE" : "CREATE",
                module: "Universities",
                recordId: data.id,
                details: exists ? `Updated ${data.name}` : `Added ${data.name}`,
                severity: exists ? "INFO" : "SUCCESS",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      archiveUniversity: (id) =>
        set((s) => ({
          universities: s.universities.map((u) => (u.id === id ? { ...u, archived: true } : u)),
          auditEvents: [
            makeAudit(s, {
              action: "UNIVERSITY_UPDATE",
              module: "Universities",
              recordId: id,
              details: `Archived university ${id}`,
              severity: "WARNING",
            }),
            ...s.auditEvents,
          ],
        })),
      duplicateUniversity: (id) => {
        const src = get().universities.find((u) => u.id === id);
        if (!src) return null;
        const copy: University = {
          ...src,
          id: uid("UNI"),
          name: `${src.name} (Copy)`,
          archived: false,
        };
        set((s) => ({
          universities: [copy, ...s.universities],
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Universities",
              recordId: copy.id,
              details: `Duplicated ${src.name}`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return copy;
      },
      deleteUniversity: (id) =>
        set((s) => ({
          universities: s.universities.filter((u) => u.id !== id),
          auditEvents: [
            makeAudit(s, {
              action: "DELETE",
              module: "Universities",
              recordId: id,
              details: `Deleted university ${id}`,
              severity: "CRITICAL",
            }),
            ...s.auditEvents,
          ],
        })),
      toggleShortlist: (studentId, universityId) =>
        set((s) => {
          const current = s.shortlists.find((x) => x.studentId === studentId)?.universityIds ?? [];
          const has = current.includes(universityId);
          const universityIds = has
            ? current.filter((id) => id !== universityId)
            : [...current, universityId];
          const uni = s.universities.find((u) => u.id === universityId);
          const student = s.students.find((st) => st.id === studentId);
          return {
            shortlists: touchShortlist(s.shortlists, studentId, (entry) => ({
              ...entry,
              universityIds,
            })),
            auditEvents: [
              makeAudit(s, {
                action: "SHORTLIST",
                module: "Universities",
                recordId: studentId,
                details: has
                  ? `Removed ${uni?.name ?? universityId} from ${student?.name ?? studentId} shortlist`
                  : `Shortlisted ${uni?.name ?? universityId} for ${student?.name ?? studentId}`,
                after: universityIds.join(", "),
                severity: "INFO",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      setShortlist: (studentId, universityIds) =>
        set((s) => {
          const student = s.students.find((st) => st.id === studentId);
          return {
            shortlists: touchShortlist(s.shortlists, studentId, (entry) => ({
              ...entry,
              universityIds,
            })),
            auditEvents: [
              makeAudit(s, {
                action: "SHORTLIST",
                module: "Universities",
                recordId: studentId,
                details: `Set shortlist of ${universityIds.length} universities for ${student?.name ?? studentId}`,
                after: universityIds.join(", "),
                severity: "SUCCESS",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      setShortlistMessage: (studentId, studentMessage) =>
        set((s) => ({
          shortlists: touchShortlist(s.shortlists, studentId, (entry) => ({
            ...entry,
            studentMessage,
          })),
        })),
      clearShortlist: (studentId) =>
        set((s) => ({
          shortlists: s.shortlists.filter((x) => x.studentId !== studentId),
          auditEvents: [
            makeAudit(s, {
              action: "SHORTLIST",
              module: "Universities",
              recordId: studentId,
              details: `Cleared university shortlist for ${studentId}`,
              severity: "WARNING",
            }),
            ...s.auditEvents,
          ],
        })),
      createApplicationsFromShortlist: (studentId, universityIds) => {
        const state = get();
        const student = state.students.find((st) => st.id === studentId);
        if (!student) return { created: 0, skipped: 0 };
        const existing = new Set(
          state.applications.filter((a) => a.studentId === studentId).map((a) => a.universityId),
        );
        const now = new Date().toISOString();
        const created: Application[] = [];
        for (const universityId of universityIds) {
          if (existing.has(universityId)) continue;
          const uni = state.universities.find((u) => u.id === universityId);
          if (!uni) continue;
          created.push({
            id: uid("APP"),
            studentId,
            universityId,
            course: uni.course,
            country: uni.country,
            status: "Shortlisting Sent",
            processType: "Complete Process",
            offerReceived: false,
            deadline: uni.deadline,
            employeeId: student.employeeId,
            createdAt: now,
          });
        }
        const locked = new Set<ApplicationStatus>([
          "Applications Started",
          "Applications on Hold",
          "Offered",
          "Waiting",
          "Got Visa",
          "Private Registered",
          "Private Shifted",
        ]);
        const nextStatus: ApplicationStatus = locked.has(student.status)
          ? student.status
          : "Shortlisting Sent";
        set((s) => ({
          applications: [...created, ...s.applications],
          students: s.students.map((st) =>
            st.id === studentId ? { ...st, status: nextStatus, updatedAt: now } : st,
          ),
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Applications",
              recordId: studentId,
              details: `Created ${created.length} applications from shortlist for ${student.name}`,
              after: nextStatus,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return { created: created.length, skipped: universityIds.length - created.length };
      },
      upsertLead: (data) =>
        set((s) => {
          const exists = s.leads.some((l) => l.id === data.id);
          return {
            leads: exists ? s.leads.map((l) => (l.id === data.id ? data : l)) : [data, ...s.leads],
            auditEvents: [
              makeAudit(s, {
                action: exists ? "UPDATE" : "CREATE",
                module: "Leads",
                recordId: data.id,
                details: exists ? `Updated lead ${data.name}` : `Created lead ${data.name}`,
                severity: exists ? "INFO" : "SUCCESS",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      deleteLead: (id) =>
        set((s) => ({
          leads: s.leads.filter((l) => l.id !== id),
          auditEvents: [
            makeAudit(s, {
              action: "DELETE",
              module: "Leads",
              recordId: id,
              details: `Deleted lead ${id}`,
              severity: "CRITICAL",
            }),
            ...s.auditEvents,
          ],
        })),
      upsertApplication: (data) =>
        set((s) => {
          const exists = s.applications.find((a) => a.id === data.id);
          const application: Application = {
            ...data,
            processType: data.processType ?? exists?.processType ?? "Complete Process",
          };
          return {
            applications: exists
              ? s.applications.map((a) => (a.id === data.id ? application : a))
              : [application, ...s.applications],
            auditEvents: [
              makeAudit(s, {
                action: exists ? "UPDATE" : "CREATE",
                module: "Applications",
                recordId: data.id,
                details: exists
                  ? `Updated application ${data.id}`
                  : `Created application ${data.id}`,
                severity: exists ? "INFO" : "SUCCESS",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      updateApplication: (id, patch) =>
        set((s) => {
          const prev = s.applications.find((a) => a.id === id);
          if (!prev) return {};
          const isProcessTypeChange =
            patch.processType !== undefined && patch.processType !== prev.processType;
          return {
            applications: s.applications.map((a) => (a.id === id ? { ...a, ...patch } : a)),
            auditEvents: [
              makeAudit(s, {
                action: isProcessTypeChange ? "STATUS_CHANGE" : "UPDATE",
                module: "Applications",
                recordId: id,
                before: isProcessTypeChange
                  ? prev.processType || "Legacy / Unspecified"
                  : undefined,
                after: isProcessTypeChange ? patch.processType : undefined,
                details: isProcessTypeChange
                  ? `Updated application ${id} process type from ${prev.processType || "Legacy / Unspecified"} to ${patch.processType}`
                  : `Updated application ${id}`,
                severity: isProcessTypeChange ? "WARNING" : "INFO",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      updateEmployee: (id, patch) =>
        set((s) => {
          const isAdmin = s.currentUser?.role === "admin";
          const safePatch = { ...patch };
          if (!isAdmin) {
            delete safePatch.canViewPayments;
            delete safePatch.role;
          }
          const target = s.employees.find((employee) => employee.id === id);
          const paymentsChanged =
            isAdmin &&
            !!target &&
            typeof patch.canViewPayments === "boolean" &&
            patch.canViewPayments !== (target.canViewPayments === true);
          return {
            employees: s.employees.map((e) => (e.id === id ? { ...e, ...safePatch } : e)),
            currentUser:
              s.currentUser?.id === id ? { ...s.currentUser, ...safePatch } : s.currentUser,
            auditEvents: [
              makeAudit(s, {
                action: "UPDATE",
                module: "Employees",
                recordId: id,
                details: paymentsChanged
                  ? patch.canViewPayments
                    ? `Granted Payments access to ${target?.name ?? id}`
                    : `Removed Payments access from ${target?.name ?? id}`
                  : `Updated employee ${id}`,
                severity: paymentsChanged ? "WARNING" : "INFO",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      createEmployee: (input) => {
        const state = get();
        if (state.currentUser?.role !== "admin") {
          return { ok: false, error: "Only an administrator can add employees." };
        }
        const email = input.email.trim().toLowerCase();
        const name = input.name.trim();
        const password = input.password;
        if (!name) return { ok: false, error: "Name is required." };
        if (!email.includes("@")) return { ok: false, error: "Enter a valid email." };
        if (password && password.trim().length < 4)
          return { ok: false, error: "Password must be at least 4 characters." };
        if (state.employees.some((e) => e.email.toLowerCase() === email)) {
          return { ok: false, error: "An employee with this email already exists." };
        }
        const next =
          Math.max(0, ...state.employees.map((e) => Number(e.id.replace(/\D/g, "")) || 0)) + 1;
        const employee: User = {
          id: `EMP-${String(next).padStart(3, "0")}`,
          name,
          email,
          phone: input.phone.trim(),
          role: "employee",
          title: input.title.trim() || "Counselor",
          department: input.department.trim() || "Operations",
          status: "Active",
          lastActive: new Date().toISOString(),
          joinedAt: new Date().toISOString(),
          avatarHue: Math.round(Math.random() * 360),
          password,
          canViewPayments: false,
        };
        set((s) => ({
          employees: [...s.employees, employee],
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Employees",
              recordId: employee.id,
              details: `Added employee ${employee.name}`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
          notifications: [
            notice(
              "Employee added",
              `${employee.name} can sign in with ${employee.email}.`,
              "/admin/employees",
              "system",
            ),
            ...s.notifications,
          ],
        }));
        return { ok: true, employee };
      },
      markNotificationRead: (id) =>
        set((s) => ({
          notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
        })),
      markAllNotificationsRead: () =>
        set((s) => ({ notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
      addDocument: (doc) => {
        const created: StudentDocument = { ...doc, id: uid("DOC") };
        set((s) => ({
          documents: [created, ...s.documents],
          auditEvents: [
            makeAudit(s, {
              action: "DOCUMENT_UPLOADED",
              module: "Documents",
              recordId: doc.studentId,
              details: `Added ${doc.type}`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return created;
      },
      uploadDocumentFile: (input) => {
        const state = get();
        const student = state.students.find((st) => st.id === input.studentId);
        if (!student) return { ok: false, error: "Student not found." };
        const actorName = input.actorName ?? state.currentUser?.name ?? "Staff";
        const actorRole = input.actorRole ?? state.currentUser?.role ?? "employee";
        const fromStudent = Boolean(input.fromStudent) || actorRole === "student";
        const targetId = input.replaceExistingId ?? input.asNewVersionOf;
        const duplicate =
          !targetId &&
          !input.forceNew &&
          state.documents.find(
            (d) =>
              d.studentId === input.studentId && d.type === input.type && d.status !== "pending",
          );
        if (duplicate) {
          return {
            ok: false,
            error: `A ${input.type} document already exists.`,
            existing: duplicate,
          };
        }
        const now = new Date().toISOString();
        const nextStatus = fromStudent ? "under_review" : "uploaded";
        const existing = targetId
          ? state.documents.find((d) => d.id === targetId)
          : state.documents.find(
              (d) =>
                d.studentId === input.studentId && d.type === input.type && d.status === "pending",
            );
        const id = existing?.id ?? uid("DOC");
        const version = (existing?.version ?? 0) + 1;
        const next: StudentDocument = {
          id,
          studentId: input.studentId,
          name: input.name,
          type: input.type,
          category:
            existing?.category ??
            (input.universityName ? "University" : categoryForType(input.type)),
          fileName: input.fileName,
          fileType: input.fileType,
          fileSize: input.fileSize,
          status: nextStatus,
          uploadedBy: actorName,
          uploadedByRole: actorRole,
          uploadedAt: now,
          updatedAt: now,
          required: input.required ?? existing?.required ?? true,
          priority: existing?.priority ?? "normal",
          version,
          internalNote: input.internalNote ?? existing?.internalNote,
          studentInstruction: input.studentInstruction ?? existing?.studentInstruction,
          dueDate: input.dueDate ?? existing?.dueDate,
          universityId: input.universityId ?? existing?.universityId,
          universityName: input.universityName ?? existing?.universityName,
          course: input.course ?? existing?.course,
          rejectReason: undefined,
          rejectNote: undefined,
          replacementRequested: false,
          replacementMessage: undefined,
        };
        const ver: DocumentVersion = {
          id: uid("VER"),
          documentId: id,
          studentId: input.studentId,
          version,
          fileName: input.fileName,
          fileType: input.fileType,
          fileSize: input.fileSize,
          uploadedBy: actorName,
          uploadedByRole: actorRole,
          uploadedAt: now,
        };
        if (input.dataUrl) {
          if (existing) copyFileData(existing.id, `${existing.id}:v${existing.version}`);
          setFileData(id, input.dataUrl);
          setFileData(ver.id, input.dataUrl);
        }
        const action: AuditAction = fromStudent
          ? existing && existing.version > 0
            ? "STUDENT_REPLACED_DOCUMENT"
            : "STUDENT_UPLOADED_DOCUMENT"
          : existing && existing.version > 0
            ? "DOCUMENT_REPLACED"
            : "DOCUMENT_UPLOADED";
        set((s) => ({
          documents: existing
            ? s.documents.map((d) => (d.id === id ? next : d))
            : [next, ...s.documents],
          documentVersions: [ver, ...s.documentVersions],
          documentActivities: [
            activity(
              id,
              input.studentId,
              actorName,
              actorRole,
              existing && existing.version > 0 ? "replaced document" : "uploaded document",
              input.fileName,
            ),
            ...s.documentActivities,
          ],
          auditEvents: [
            makeAudit(s, {
              action,
              module: "Documents",
              recordId: input.studentId,
              details: `${fromStudent ? "Student uploaded" : "Uploaded"} ${input.fileName}`,
              before: existing?.status,
              after: nextStatus,
              severity: "SUCCESS",
              user: actorName,
              userId: fromStudent ? student.id : s.currentUser?.id,
              role: fromStudent ? "student" : s.currentUser?.role,
            }),
            ...s.auditEvents,
          ],
          notifications: fromStudent
            ? [
                notice(
                  `${student.name} uploaded ${input.fileName}`,
                  "A student upload is waiting for review.",
                  workspaceHref(s, student.id),
                ),
                ...s.notifications,
              ]
            : s.notifications,
        }));
        return { ok: true, document: next };
      },
      verifyDocument: (id) =>
        set((s) => {
          const doc = s.documents.find((d) => d.id === id);
          if (!doc) return s;
          const actor = s.currentUser?.name ?? "Staff";
          return {
            documents: s.documents.map((d) =>
              d.id === id
                ? {
                    ...d,
                    status: "verified",
                    rejectReason: undefined,
                    rejectNote: undefined,
                    replacementRequested: false,
                    updatedAt: new Date().toISOString(),
                  }
                : d,
            ),
            documentActivities: [
              activity(
                id,
                doc.studentId,
                actor,
                s.currentUser?.role ?? "employee",
                "verified document",
              ),
              ...s.documentActivities,
            ],
            auditEvents: [
              makeAudit(s, {
                action: "DOCUMENT_VERIFIED",
                module: "Documents",
                recordId: doc.studentId,
                details: `Verified ${doc.type}`,
                before: doc.status,
                after: "verified",
                severity: "SUCCESS",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      rejectDocument: (id, reason, note) =>
        set((s) => {
          const doc = s.documents.find((d) => d.id === id);
          if (!doc) return s;
          const actor = s.currentUser?.name ?? "Staff";
          const student = s.students.find((st) => st.id === doc.studentId);
          return {
            documents: s.documents.map((d) =>
              d.id === id
                ? {
                    ...d,
                    status: "rejected",
                    rejectReason: reason,
                    rejectNote: note,
                    replacementRequested: true,
                    updatedAt: new Date().toISOString(),
                  }
                : d,
            ),
            documentActivities: [
              activity(
                id,
                doc.studentId,
                actor,
                s.currentUser?.role ?? "employee",
                "rejected document",
                reason,
              ),
              ...s.documentActivities,
            ],
            auditEvents: [
              makeAudit(s, {
                action: "DOCUMENT_REJECTED",
                module: "Documents",
                recordId: doc.studentId,
                details: `Rejected ${doc.type}: ${reason}`,
                before: doc.status,
                after: "rejected",
                severity: "WARNING",
              }),
              ...s.auditEvents,
            ],
            notifications: [
              notice(
                `Document rejected by ${actor}`,
                `${doc.type} for ${student?.name ?? doc.studentId} was rejected.`,
                workspaceHref(s, doc.studentId),
              ),
              ...s.notifications,
            ],
          };
        }),
      requestReplacement: (id, reason, message, dueDate) =>
        set((s) => {
          const doc = s.documents.find((d) => d.id === id);
          if (!doc) return s;
          const actor = s.currentUser?.name ?? "Staff";
          return {
            documents: s.documents.map((d) =>
              d.id === id
                ? {
                    ...d,
                    replacementRequested: true,
                    replacementMessage: message,
                    studentInstruction: message,
                    rejectReason: d.rejectReason ?? reason,
                    dueDate: dueDate ?? d.dueDate,
                    updatedAt: new Date().toISOString(),
                  }
                : d,
            ),
            documentActivities: [
              activity(
                id,
                doc.studentId,
                actor,
                s.currentUser?.role ?? "employee",
                "requested replacement",
                reason,
              ),
              ...s.documentActivities,
            ],
            auditEvents: [
              makeAudit(s, {
                action: "DOCUMENT_REQUESTED",
                module: "Documents",
                recordId: doc.studentId,
                details: `Requested replacement for ${doc.type}`,
                severity: "WARNING",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      requestDocument: (input) => {
        const state = get();
        const student = state.students.find((st) => st.id === input.studentId);
        const now = new Date().toISOString();
        const created: StudentDocument = {
          id: uid("DOC"),
          studentId: input.studentId,
          name: `${input.type} — ${student?.name ?? input.studentId}`,
          type: input.type,
          category: input.universityName ? "University" : categoryForType(input.type),
          status: "pending",
          required: input.required,
          priority: input.priority ?? (input.required ? "high" : "optional"),
          version: 0,
          updatedAt: now,
          dueDate: input.dueDate,
          studentInstruction: input.studentInstruction,
          universityId: input.universityId,
          universityName: input.universityName,
          course: input.course,
        };
        set((s) => ({
          documents: [created, ...s.documents],
          documentActivities: [
            activity(
              created.id,
              input.studentId,
              s.currentUser?.name ?? "Staff",
              s.currentUser?.role ?? "employee",
              "requested document",
              input.type,
            ),
            ...s.documentActivities,
          ],
          auditEvents: [
            makeAudit(s, {
              action: "DOCUMENT_REQUESTED",
              module: "Documents",
              recordId: input.studentId,
              details: `Requested ${input.type}`,
              after: "pending",
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return created;
      },
      updateDocumentMeta: (id, patch) =>
        set((s) => ({
          documents: s.documents.map((d) =>
            d.id === id ? { ...d, ...patch, updatedAt: new Date().toISOString() } : d,
          ),
        })),
      deleteDocuments: (ids) =>
        set((s) => {
          const setIds = new Set(ids);
          ids.forEach(removeFileData);
          const first = s.documents.find((d) => setIds.has(d.id));
          return {
            documents: s.documents.filter((d) => !setIds.has(d.id)),
            documentVersions: s.documentVersions.filter((v) => !setIds.has(v.documentId)),
            documentActivities: s.documentActivities.filter((a) => !setIds.has(a.documentId)),
            auditEvents: first
              ? [
                  makeAudit(s, {
                    action: "DOCUMENT_DELETED",
                    module: "Documents",
                    recordId: first.studentId,
                    details: `Deleted ${ids.length} document${ids.length === 1 ? "" : "s"}`,
                    severity: "CRITICAL",
                  }),
                  ...s.auditEvents,
                ]
              : s.auditEvents,
          };
        }),
      recordDocumentView: (id) => {
        const doc = get().documents.find((d) => d.id === id);
        if (!doc) return;
        set((s) => ({
          auditEvents: [
            makeAudit(s, {
              action: "DOCUMENT_VIEWED",
              module: "Documents",
              recordId: doc.studentId,
              details: `Viewed ${doc.fileName ?? doc.type}`,
              severity: "INFO",
            }),
            ...s.auditEvents,
          ],
        }));
      },
      recordDocumentDownload: (id) => {
        const doc = get().documents.find((d) => d.id === id);
        if (!doc) return;
        set((s) => ({
          auditEvents: [
            makeAudit(s, {
              action: "DOCUMENT_DOWNLOADED",
              module: "Documents",
              recordId: doc.studentId,
              details: `Downloaded ${doc.fileName ?? doc.type}`,
              severity: "INFO",
            }),
            ...s.auditEvents,
          ],
        }));
      },
      seedStudentDocuments: (studentId) => {
        const s = get();
        const student = s.students.find((st) => st.id === studentId);
        if (!student) return;
        if (s.documents.some((d) => d.studentId === studentId)) return;
        const extras = extrasForStudent(s, studentId);
        const seeded = buildRequirementDocs(student, extras).map((d) => ({ ...d, id: uid("DOC") }));
        set({ documents: [...seeded, ...s.documents] });
      },
      createPortal: (input) => {
        const now = new Date().toISOString();
        const portal: StudentDocumentPortal & { backendTokenId?: string } = {
          id: uid("PRT"),
          studentId: input.studentId,
          accessMethod: "link_only",
          email: undefined,
          token: input.token ?? generatePortalToken(),
          backendTokenId: input.backendTokenId,
          status: "active",
          expiresAt: input.expiresAt,
          permissions: input.permissions ?? { ...DEFAULT_PORTAL_PERMISSIONS },
          createdAt: now,
        };
        set((s) => ({
          portals: [
            portal,
            ...s.portals.map((p) =>
              p.studentId === input.studentId && p.status === "active"
                ? { ...p, status: "revoked" as const }
                : p,
            ),
          ],
          auditEvents: [
            makeAudit(s, {
              action: "PORTAL_CREATED",
              module: "Documents",
              recordId: input.studentId,
              details: `Created student upload portal`,
              after: input.accessMethod,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        const targetStudent = get().students.find((st) => st.id === input.studentId);
        if (!input.backendTokenId && targetStudent?.backendId) {
          void createBackendPortalToken({ studentBackendId: targetStudent.backendId }).then(
            (issued) => {
              if (!issued) return;
              set((s) => ({
                portals: s.portals.map((p) =>
                  p.id === portal.id
                    ? {
                        ...p,
                        token: issued.portal_token,
                        expiresAt: issued.expires_at,
                        backendTokenId: issued.token_id,
                      }
                    : p,
                ),
              }));
            },
          );
        }
        return portal;
      },
      updatePortal: (id, patch) =>
        set((s) => ({
          portals: s.portals.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        })),
      revokePortal: (id) => {
        const current = get().portals.find((p) => p.id === id) as
          | (StudentDocumentPortal & { backendTokenId?: string })
          | undefined;
        if (current?.backendTokenId) {
          revokeBackendPortalToken(current.backendTokenId);
        }
        set((s) => {
          const portal = s.portals.find((p) => p.id === id);
          return {
            portals: s.portals.map((p) => (p.id === id ? { ...p, status: "revoked" } : p)),
            auditEvents: portal
              ? [
                  makeAudit(s, {
                    action: "PORTAL_REVOKED",
                    module: "Documents",
                    recordId: portal.studentId,
                    details: "Revoked student upload portal",
                    before: "active",
                    after: "revoked",
                    severity: "WARNING",
                  }),
                  ...s.auditEvents,
                ]
              : s.auditEvents,
          };
        });
      },
      regeneratePortal: (id) => {
        const current = get().portals.find((p) => p.id === id) as
          | (StudentDocumentPortal & { backendTokenId?: string })
          | undefined;
        if (!current) return null;
        if (current.backendTokenId) {
          revokeBackendPortalToken(current.backendTokenId);
        }
        const next: StudentDocumentPortal = {
          ...current,
          id: uid("PRT"),
          token: generatePortalToken(),
          status: "active",
          createdAt: new Date().toISOString(),
          lastAccessedAt: undefined,
        };
        set((s) => ({
          portals: [
            next,
            ...s.portals.map((p) => (p.id === id ? { ...p, status: "revoked" as const } : p)),
          ],
          auditEvents: [
            makeAudit(s, {
              action: "PORTAL_REGENERATED",
              module: "Documents",
              recordId: current.studentId,
              details: "Regenerated student upload portal",
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return next;
      },
      logPortalAccess: (portalId, action, actor) =>
        set((s) => {
          const portal = s.portals.find((p) => p.id === portalId);
          if (!portal) return s;
          const student = s.students.find((st) => st.id === portal.studentId);
          const log: PortalAccessLog = {
            id: uid("PAL"),
            portalId,
            studentId: portal.studentId,
            actor: actor ?? student?.name ?? "Student",
            action,
            timestamp: new Date().toISOString(),
          };
          return {
            portalAccessLogs: [log, ...s.portalAccessLogs],
            portals: s.portals.map((p) =>
              p.id === portalId ? { ...p, lastAccessedAt: log.timestamp } : p,
            ),
          };
        }),
      touchPortalAccess: (token) =>
        set((s) => {
          const portal = s.portals.find((p) => p.token === token);
          if (!portal) return s;
          const student = s.students.find((st) => st.id === portal.studentId);
          return {
            portals: s.portals.map((p) =>
              p.token === token ? { ...p, lastAccessedAt: new Date().toISOString() } : p,
            ),
            portalAccessLogs: [
              {
                id: uid("PAL"),
                portalId: portal.id,
                studentId: portal.studentId,
                actor: student?.name ?? "Student",
                action: "accessed portal",
                timestamp: new Date().toISOString(),
              },
              ...s.portalAccessLogs,
            ],
            auditEvents: [
              makeAudit(s, {
                action: "PORTAL_ACCESSED",
                module: "Documents",
                recordId: portal.studentId,
                details: `${student?.name ?? "Student"} accessed portal`,
                user: student?.name,
                userId: student?.id,
                role: "student",
                severity: "INFO",
              }),
              ...s.auditEvents,
            ],
          };
        }),
      addIntake: (input) => {
        const normalized = input.name.trim();
        if (!normalized) return { ok: false, error: "Intake name is required" };
        const existing = get().intakes.find(
          (i) => i.name.trim().toLowerCase() === normalized.toLowerCase(),
        );
        if (existing)
          return { ok: false, error: `An intake named "${normalized}" already exists.` };
        const now = new Date().toISOString();
        const newIntake: IntakeRecord = {
          id: uid("INT"),
          name: normalized,
          type: input.type,
          year: input.year,
          status: input.status,
          createdAt: now,
          updatedAt: now,
        };
        set((s) => ({
          intakes: [newIntake, ...s.intakes],
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Settings",
              recordId: newIntake.id,
              details: `Added new intake: ${newIntake.name} (${newIntake.year})`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true, intake: newIntake };
      },
      updateIntake: (id, patch) => {
        const current = get().intakes.find((i) => i.id === id);
        if (!current) return { ok: false, error: "Intake not found" };
        if (patch.name) {
          const normalized = patch.name.trim();
          if (!normalized) return { ok: false, error: "Intake name is required" };
          const clash = get().intakes.find(
            (i) => i.id !== id && i.name.trim().toLowerCase() === normalized.toLowerCase(),
          );
          if (clash) return { ok: false, error: `An intake named "${normalized}" already exists.` };
        }
        const now = new Date().toISOString();
        let updatedIntake: IntakeRecord | undefined;
        set((s) => ({
          intakes: s.intakes.map((i) => {
            if (i.id !== id) return i;
            updatedIntake = { ...i, ...patch, updatedAt: now };
            return updatedIntake;
          }),
          auditEvents: [
            makeAudit(s, {
              action: "UPDATE",
              module: "Settings",
              recordId: id,
              details: `Updated intake ${current.name}`,
              severity: "INFO",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true, intake: updatedIntake };
      },
      deleteIntake: (id) => {
        const current = get().intakes.find((i) => i.id === id);
        if (!current) return { ok: false, error: "Intake not found" };
        const inUse = get().students.some((s) => s.intake === current.name);
        if (inUse) {
          return {
            ok: false,
            error: `Cannot delete intake "${current.name}" because it is currently assigned to existing students. Archive it instead.`,
          };
        }
        set((s) => ({
          intakes: s.intakes.filter((i) => i.id !== id),
          auditEvents: [
            makeAudit(s, {
              action: "DELETE",
              module: "Settings",
              recordId: id,
              details: `Deleted intake ${current.name}`,
              severity: "WARNING",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true };
      },
      archiveIntake: (id) => {
        get().updateIntake(id, { status: "Archived" });
      },
      addB2BConsultancy: (input) => {
        const normalized = input.name.trim();
        if (!normalized) return { ok: false, error: "Consultancy name is required" };
        const existing = get().b2bConsultancies.find(
          (c) => c.name.trim().toLowerCase() === normalized.toLowerCase(),
        );
        if (existing)
          return { ok: false, error: `A consultancy named "${normalized}" already exists.` };
        const now = new Date().toISOString();
        const newConsultancy: B2BConsultancyRecord = {
          id: uid("B2B"),
          name: normalized,
          contactPerson: input.contactPerson?.trim() || undefined,
          email: input.email?.trim() || undefined,
          phone: input.phone?.trim() || undefined,
          status: input.status,
          notes: input.notes?.trim() || undefined,
          createdAt: now,
          updatedAt: now,
        };
        set((s) => ({
          b2bConsultancies: [newConsultancy, ...s.b2bConsultancies],
          auditEvents: [
            makeAudit(s, {
              action: "CREATE",
              module: "Settings",
              recordId: newConsultancy.id,
              details: `Added B2B consultancy: ${newConsultancy.name}`,
              severity: "SUCCESS",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true, consultancy: newConsultancy };
      },
      updateB2BConsultancy: (id, patch) => {
        const current = get().b2bConsultancies.find((c) => c.id === id);
        if (!current) return { ok: false, error: "Consultancy not found" };
        if (patch.name) {
          const normalized = patch.name.trim();
          if (!normalized) return { ok: false, error: "Consultancy name is required" };
          const clash = get().b2bConsultancies.find(
            (c) => c.id !== id && c.name.trim().toLowerCase() === normalized.toLowerCase(),
          );
          if (clash)
            return { ok: false, error: `A consultancy named "${normalized}" already exists.` };
        }
        const now = new Date().toISOString();
        let updatedConsultancy: B2BConsultancyRecord | undefined;
        set((s) => ({
          b2bConsultancies: s.b2bConsultancies.map((c) => {
            if (c.id !== id) return c;
            updatedConsultancy = { ...c, ...patch, updatedAt: now };
            return updatedConsultancy;
          }),
          auditEvents: [
            makeAudit(s, {
              action: "UPDATE",
              module: "Settings",
              recordId: id,
              details: `Updated B2B consultancy ${current.name}`,
              severity: "INFO",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true, consultancy: updatedConsultancy };
      },
      deleteB2BConsultancy: (id) => {
        const current = get().b2bConsultancies.find((c) => c.id === id);
        if (!current) return { ok: false, error: "Consultancy not found" };
        const inUse = get().students.some((s) => s.leadType === "B2B" && s.b2bOrg === current.name);
        if (inUse) {
          return {
            ok: false,
            error: `Cannot delete consultancy "${current.name}" because it is linked to existing students. Archive it instead.`,
          };
        }
        set((s) => ({
          b2bConsultancies: s.b2bConsultancies.filter((c) => c.id !== id),
          auditEvents: [
            makeAudit(s, {
              action: "DELETE",
              module: "Settings",
              recordId: id,
              details: `Deleted B2B consultancy ${current.name}`,
              severity: "WARNING",
            }),
            ...s.auditEvents,
          ],
        }));
        return { ok: true };
      },
      archiveB2BConsultancy: (id) => {
        get().updateB2BConsultancy(id, { status: "Archived" });
      },
      updateWorkItem: (id, patch) =>
        set((s) => ({
          workItems: s.workItems.map((w) => (w.id === id ? { ...w, ...patch } : w)),
        })),
      updateSettings: (patch) =>
        set((s) => ({
          settings: { ...s.settings, ...patch },
          auditEvents: [
            makeAudit(s, {
              action: "UPDATE",
              module: "Settings",
              recordId: "ORG",
              details: "Updated organization settings",
              severity: "WARNING",
            }),
            ...s.auditEvents,
          ],
        })),
      resetDemo: () => {
        const fresh = createSeed();
        const user = get().currentUser;
        set({
          ...fresh,
          shortlists: [],
          currentUser: user ? (fresh.employees.find((e) => e.email === user.email) ?? user) : null,
          theme: get().theme,
        });
      },
    }),
    {
      name: "abroad-aspirants-ui-v1",
      storage: createJSONStorage(() =>
        typeof window !== "undefined"
          ? window.localStorage
          : {
              getItem: () => null,
              setItem: () => undefined,
              removeItem: () => undefined,
            },
      ),
      skipHydration: true,
      // Security: never persist passwords, session tokens, or sensitive CRM PII in localStorage.
      partialize: (s) => ({
        theme: s.theme,
        sidebarCollapsed: s.sidebarCollapsed,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          if (!state.intakes || state.intakes.length === 0) {
            state.intakes = seed.intakes;
          }
          if (!state.b2bConsultancies || state.b2bConsultancies.length === 0) {
            state.b2bConsultancies = seed.b2bConsultancies;
          }
          if (!state.paymentTransactions || state.paymentTransactions.length === 0) {
            state.paymentTransactions = seed.paymentTransactions ?? [];
          }
          if (state.applications && state.applications.length > 0) {
            state.applications = state.applications.map((app) => ({
              ...app,
              universityType: app.universityType ?? "Public University",
            }));
          }
          if (state.students && state.students.length > 0) {
            state.students = state.students.map((st) => {
              const recovery1 = st.recoveryNumber1 || st.recoveryNumber || st.phone1;
              const bCgpa = st.bachelorsCgpa ?? st.cgpa;
              return {
                ...st,
                cgpa: bCgpa,
                bachelorsCgpa: bCgpa,
                recoveryNumber: recovery1,
                recoveryNumber1: recovery1,
                state: st.state ?? "Andhra Pradesh",
                district: st.district ?? "Guntur",
                villageCity: st.villageCity ?? "Repalle",
                universityType: st.universityType ?? "Public University",
                apsAppliedBy: st.apsAppliedBy ?? (st.country === "Germany" ? "Student" : undefined),
              };
            });
          }
          state.setHydrated(true);
        } else {
          useAppStore.setState({ hydrated: true });
        }
      },
    },
  ),
);

export function useHydrateStore() {
  const hydrated = useAppStore((s) => s.hydrated);
  if (typeof window !== "undefined" && !hydrated) {
    void useAppStore.persist.rehydrate();
  }
  return hydrated;
}
