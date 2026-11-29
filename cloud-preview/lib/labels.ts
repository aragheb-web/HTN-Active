import { bi, type Bi, type Plan, type Role, type State } from "./types";

export const DEMO = bi("بيانات تجريبية", "Demo Data");
export const PREVIEW_ONLY = bi("معاينة فقط", "Preview Only");
export const ROLE_L: Record<Role, Bi> = {
  pm: bi("مدير مشروع", "Project manager"),
  manager: bi("مدير البنية التحتية", "Infrastructure manager"),
  engineer: bi("مهندس / فني", "Engineer / Technician"),
  warehouse: bi("المخازن واللوجستيات", "Warehouse / Logistics"),
  admin: bi("مسؤول النظام", "Administrator"),
};
export const PRIORITY_L: Record<string, Bi> = {
  low: bi("منخفضة", "Low"),
  normal: bi("عادية", "Normal"),
  high: bi("عالية", "High"),
  critical: bi("حرجة", "Critical"),
};
export const REQ_STATUS_L: Record<string, Bi> = {
  draft: bi("مسودة", "Draft"),
  submitted: bi("مُرسل", "Submitted"),
  cancelled: bi("ملغى", "Cancelled"),
};
export const READY_L: Record<string, Bi> = {
  ready: bi("جاهز", "Ready"),
  pending: bi("بانتظار التأكيد", "Pending"),
  short: bi("نقص", "Shortage"),
  rejected: bi("مرفوض", "Rejected"),
  na: bi("لا ينطبق", "N/A"),
};
export const PERMIT_L: Record<string, Bi> = {
  not_required: bi("غير مطلوب", "Not required"),
  pending: bi("بانتظار التأكيد", "Pending"),
  confirmed: bi("مؤكد", "Confirmed"),
  rejected: bi("مرفوض", "Rejected"),
};
export const EMAIL_TYPE_L: Record<string, Bi> = {
  official: bi("البريد الرسمي للخطة المعتمدة", "Official approved-plan email"),
  escalation: bi("تصعيد: خطة غير معتمدة", "Escalation: plan not approved"),
  revision: bi("إشعار مراجعة معتمدة", "Approved revision notice"),
};
export const EMAIL_STATUS_L: Record<string, Bi> = {
  simulated: bi("محاكاة ناجحة — لم يُرسل بريد فعلي", "Simulated — no real email sent"),
  failed: bi("فشل (محاكاة) — بانتظار إعادة المحاولة", "Failed (simulated) — awaiting retry"),
};
export const KIND_L: Record<string, Bi> = {
  engineer: bi("مهندس", "Engineer"),
  technician: bi("فني", "Technician"),
  driver: bi("سائق", "Driver"),
};
export const WEEKDAY_L: Bi[] = [
  bi("الأحد", "Sunday"),
  bi("الاثنين", "Monday"),
  bi("الثلاثاء", "Tuesday"),
  bi("الأربعاء", "Wednesday"),
  bi("الخميس", "Thursday"),
  bi("الجمعة", "Friday"),
  bi("السبت", "Saturday"),
];
export const ACTIVE_L = (on: boolean) => (on ? bi("نشط", "Active") : bi("غير نشط", "Inactive"));
export const YES_NO = (on: boolean) => (on ? bi("نعم", "Yes") : bi("لا", "No"));

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral";
export const READY_TONE: Record<string, Tone> = { ready: "ok", pending: "warn", short: "bad", rejected: "bad", na: "neutral" };

export function planStatus(p: Plan | undefined): { l: Bi; tone: Tone } {
  if (!p) return { l: bi("لا توجد خطة بعد", "No plan yet"), tone: "neutral" };
  if (p.status === "overdue_locked") return { l: bi("متأخرة ومقفلة — غير معتمدة", "Overdue and locked — not approved"), tone: "bad" };
  if (p.status === "approved")
    return p.locked
      ? { l: bi(`معتمدة ومقفلة — الإصدار ${p.version}`, `Approved and locked — version ${p.version}`), tone: "ok" }
      : { l: bi(`معتمدة وغير مقفلة بعد — الإصدار ${p.version}`, `Approved, not locked yet — version ${p.version}`), tone: "ok" };
  return { l: bi("مسودة — غير معتمدة", "Draft — not approved"), tone: "warn" };
}

const dash = bi("—", "—");
export const nm = {
  person: (s: State, id: string | null) => s.people.find((x) => x.id === id)?.name ?? dash,
  account: (s: State, id: string) =>
    id === "system" ? bi("النظام", "System") : (s.accounts.find((x) => x.id === id)?.name ?? bi(id, id)),
  project: (s: State, id: string) => s.projects.find((x) => x.id === id)?.name ?? dash,
  site: (s: State, id: string) => s.sites.find((x) => x.id === id)?.name ?? dash,
  skill: (s: State, id: string) => s.skills.find((x) => x.id === id)?.name ?? dash,
  item: (s: State, id: string) => s.items.find((x) => x.id === id)?.name ?? dash,
  vehicle: (s: State, id: string | null) => s.vehicles.find((x) => x.id === id)?.name ?? bi("بدون مركبة", "No vehicle"),
};
export const pageHead = (l: Bi) => {
  const title = `${l.ar} | ${l.en} — HTN NEXUS`;
  const description = `${l.en} — HTN NEXUS internal operations pilot (demo data only).`;
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  };
};