// Domain types for the HTN NEXUS demo. Everything here is plain serialisable data.
export interface Bi {
  ar: string;
  en: string;
}
export const bi = (ar: string, en: string): Bi => ({ ar, en });
/** One-line bilingual string for attributes/options, with bidi isolates (RLI…PDI | LRI…PDI). */
export const bx = (l: Bi): string => `\u2067${l.ar}\u2069 | \u2066${l.en}\u2069`;

export type Role = "pm" | "manager" | "engineer" | "warehouse" | "admin";
export const ROLES: Role[] = ["pm", "manager", "engineer", "warehouse", "admin"];

export interface Account {
  id: string;
  name: Bi;
  role: Role;
  personId: string | null;
  active: boolean;
}
export type PersonKind = "engineer" | "technician" | "driver";
export interface Person {
  id: string;
  name: Bi;
  title: Bi;
  kind: PersonKind;
  skills: string[];
  active: boolean;
  leave: { from: string; to: string }[];
}
export interface Skill {
  id: string;
  name: Bi;
}
export interface Project {
  id: string;
  name: Bi;
  pmId: string;
  active: boolean;
}
export interface Site {
  id: string;
  name: Bi;
}
export interface Item {
  id: string;
  name: Bi;
  unit: Bi;
  onHand: number;
}
export interface Vehicle {
  id: string;
  name: Bi;
  plate: string;
  seats: number;
  driverId: string | null;
  active: boolean;
}
export type Priority = "low" | "normal" | "high" | "critical";
export type PermitStatus = "not_required" | "pending" | "confirmed" | "rejected";
export interface MaterialLine {
  itemId: string;
  qty: number;
}
export interface RequestInput {
  projectId: string;
  siteId: string;
  workPackage: string;
  skillId: string;
  headcount: number;
  date: string;
  start: string;
  end: string;
  priority: Priority;
  priorityJustification: string;
  materials: MaterialLine[];
  tools: string;
  transport: boolean;
  permitRequired: boolean;
  dependencies: string;
}
export interface WorkRequest extends RequestInput {
  id: string;
  status: "draft" | "submitted" | "cancelled";
  permitStatus: PermitStatus;
  createdBy: string;
  createdAt: string;
  submittedAt: string | null;
  lateSubmission: boolean;
  materialsConfirmed: boolean;
  toolsConfirmed: boolean;
}
export interface Assignment {
  id: string;
  date: string;
  requestId: string;
  personId: string;
  vehicleId: string | null;
  start: string;
  end: string;
  override: { reason: string; by: string; at: string; codes: string[] } | null;
  createdBy: string;
  createdAt: string;
  ackAt: string | null;
  doneAt: string | null;
  doneNote: string;
  blockers: { id: string; text: string; at: string; resolved: boolean }[];
  evidence: { id: string; url: string; at: string }[];
}
export interface Snapshot {
  version: number;
  approvedAt: string;
  approvedBy: string;
  late: boolean;
  reason: string | null;
  assignments: Assignment[];
  requests: WorkRequest[];
}
export interface Plan {
  date: string;
  status: "draft" | "approved" | "overdue_locked";
  locked: boolean;
  lockedAt: string | null;
  version: number;
  snapshots: Snapshot[];
  revision: { reason: string; by: string; openedAt: string; late: boolean } | null;
}
export type EmailType = "official" | "escalation" | "revision";
export interface EmailEvent {
  key: string;
  planDate: string;
  version: number;
  type: EmailType;
  createdAt: string;
  status: "simulated" | "failed";
  simulated: true;
  recipients: string[];
  attempts: { at: string; ok: boolean }[];
  suppressedDuplicates: number;
}
export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  detail: Bi;
  planDate: string | null;
}
export interface Recipient {
  id: string;
  name: string;
  email: string;
  list: "official" | "escalation";
  active: boolean;
}
export interface Settings {
  tz: string;
  weekend: number[];
  holidays: { date: string; name: string }[];
  workdayOverrides: string[];
  requestDeadline: string;
  reviewDeadline: string;
  lockTime: string;
  emailTime: string;
  travelBufferMin: number;
  recipients: Recipient[];
  simulateEmailFailure: boolean;
}
export interface State {
  v: number;
  clock: { live: boolean; now: string };
  currentAccountId: string;
  selectedDate: string;
  accounts: Account[];
  people: Person[];
  skills: Skill[];
  projects: Project[];
  sites: Site[];
  items: Item[];
  vehicles: Vehicle[];
  requests: WorkRequest[];
  assignments: Assignment[];
  plans: Record<string, Plan>;
  emails: EmailEvent[];
  audit: AuditEntry[];
  settings: Settings;
  seq: number;
}