// The demo "backend": every state change goes through apply(), which enforces the
// role, lock, approval, conflict and idempotency rules and appends to the audit trail.
// Demo only — a real deployment must enforce the same rules on the server (see docs/backend).
import {
  bi,
  ROLES,
  type Account,
  type Assignment,
  type Bi,
  type EmailType,
  type PermitStatus,
  type PersonKind,
  type Plan,
  type RequestInput,
  type Role,
  type State,
  type WorkRequest,
} from "./types";
import { deadlines, isDate, isTime, isWorkingDay, rollToWorkingDay, toMin, zoned } from "./time";
import { checkAssignment, materialStatus, planBlockers } from "./rules";

export type Action =
  | { type: "tick"; now: string }
  | { type: "setClock"; live: boolean; now: string }
  | { type: "switchAccount"; id: string }
  | { type: "selectDate"; date: string }
  | { type: "saveRequest"; id?: string; data: RequestInput }
  | { type: "submitRequest"; id: string }
  | { type: "cancelRequest"; id: string }
  | { type: "deleteRequest"; id: string }
  | {
      type: "assign";
      requestId: string;
      personId: string;
      vehicleId: string | null;
      start: string;
      end: string;
      overrideReason: string;
    }
  | { type: "unassign"; id: string }
  | { type: "approvePlan"; date: string }
  | { type: "openRevision"; date: string; reason: string }
  | { type: "discardRevision"; date: string }
  | { type: "rerunSendJob"; date: string }
  | { type: "retryEmail"; key: string }
  | { type: "ack"; id: string }
  | { type: "complete"; id: string; note: string }
  | { type: "addBlocker"; id: string; text: string }
  | { type: "resolveBlocker"; id: string; blockerId: string }
  | { type: "addEvidence"; id: string; url: string }
  | { type: "setStock"; itemId: string; onHand: number }
  | { type: "confirmMaterials"; requestId: string; value: boolean }
  | { type: "confirmTools"; requestId: string; value: boolean }
  | { type: "setPermit"; requestId: string; status: PermitStatus }
  | { type: "setVehicleDriver"; vehicleId: string; driverId: string | null }
  | { type: "setVehicleActive"; vehicleId: string; active: boolean }
  | { type: "savePerson"; id?: string; data: { name: Bi; title: Bi; kind: PersonKind; skills: string[] } }
  | { type: "setPersonActive"; id: string; active: boolean }
  | { type: "addLeave"; personId: string; from: string; to: string }
  | { type: "removeLeave"; personId: string; index: number }
  | { type: "saveProject"; id?: string; data: { id: string; name: Bi; pmId: string } }
  | { type: "setProjectActive"; id: string; active: boolean }
  | { type: "setAccountRole"; id: string; role: Role; personId: string | null }
  | { type: "setAccountActive"; id: string; active: boolean }
  | { type: "saveRecipient"; id?: string; data: { name: string; email: string; list: "official" | "escalation" } }
  | { type: "removeRecipient"; id: string }
  | {
      type: "saveSettings";
      data: {
        requestDeadline: string;
        reviewDeadline: string;
        lockTime: string;
        emailTime: string;
        travelBufferMin: number;
        weekend: number[];
      };
    }
  | { type: "addHoliday"; date: string; name: string }
  | { type: "removeHoliday"; date: string }
  | { type: "setWorkdayOverride"; date: string; on: boolean }
  | { type: "setSimulateFailure"; value: boolean };

export interface Result {
  ok: boolean;
  state: State;
  msg: Bi | null;
}

class Reject extends Error {
  constructor(public bi: Bi) {
    super(bi.en);
  }
}
const no = (ar: string, en: string): never => {
  throw new Reject(bi(ar, en));
};
const must = (cond: unknown, ar: string, en: string) => {
  if (!cond) no(ar, en);
};
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const nid = (s: State, prefix: string) => `${prefix}-${String(++s.seq).padStart(4, "0")}`;
const log = (s: State, actor: string, action: string, detail: Bi, planDate: string | null = null) => {
  s.audit.push({ id: nid(s, "AUD"), at: s.clock.now, actor, action, detail, planDate });
};
const need = (me: Account, ...roles: Role[]) =>
  must(roles.includes(me.role), "غير مسموح لهذا الدور", "Not allowed for this role");
const after = (s: State, iso: string) => Date.parse(s.clock.now) >= Date.parse(iso);
const today = (s: State) => zoned(s.clock.now, s.settings.tz).date;
const RESERVED_EMAIL = /^[^\s@]+@([a-z0-9-]+\.)*(example\.(com|org|net)|[a-z0-9-]+\.(invalid|test|example))$/i;

function ensurePlan(s: State, date: string): Plan {
  let p = s.plans[date];
  if (!p) {
    p = { date, status: "draft", locked: false, lockedAt: null, version: 0, snapshots: [], revision: null };
    s.plans[date] = p;
    log(s, "system", "plan_created", bi(`إنشاء خطة ${date}`, `Plan ${date} created`), date);
  }
  return p;
}
/** Throws unless the working plan for `date` may be changed right now. */
function assertEditable(s: State, date: string): void {
  const p = s.plans[date];
  if (p?.revision) return;
  if (p?.locked || (!p && after(s, deadlines(date, s.settings).lock)))
    no(
      "الخطة مقفلة. يلزم تغيير متأخر بسبب مسجَّل من المدير المخوَّل",
      "Plan is locked. A late change with a recorded reason from the authorized manager is required",
    );
  if (p?.status === "approved")
    no("الخطة معتمدة. افتح مراجعة جديدة بسبب مسجَّل", "Plan is approved. Open a new revision with a recorded reason");
}

function validateRequest(s: State, me: Account, d: RequestInput): void {
  const project = s.projects.find((p) => p.id === d.projectId);
  must(project?.active, "اختر مشروعاً نشطاً", "Select an active project");
  must(project?.pmId === me.id, "يمكنك الطلب لمشاريعك فقط", "You can only request for your own projects");
  must(s.sites.some((x) => x.id === d.siteId), "اختر الموقع", "Select a site");
  must(d.workPackage.trim().length >= 3, "حزمة العمل مطلوبة (3 أحرف على الأقل)", "Work package is required (min 3 characters)");
  must(s.skills.some((x) => x.id === d.skillId), "اختر المهارة المطلوبة", "Select the required skill");
  must(Number.isInteger(d.headcount) && d.headcount >= 1 && d.headcount <= 20, "العدد المطلوب بين 1 و20", "Headcount must be between 1 and 20");
  must(isDate(d.date), "تاريخ غير صالح", "Invalid date");
  must(isWorkingDay(d.date, s.settings), "التاريخ ليس يوم عمل", "Date is not a working day");
  must(d.date > today(s), "التاريخ يجب أن يكون بعد اليوم", "Date must be after today");
  must(isTime(d.start) && isTime(d.end) && toMin(d.start) < toMin(d.end), "وقت البداية يجب أن يسبق النهاية", "Start time must be before end time");
  if (d.priority === "high" || d.priority === "critical")
    must(d.priorityJustification.trim().length >= 10, "مبرر الأولوية مطلوب (10 أحرف على الأقل)", "Priority justification is required (min 10 characters)");
  const seen = new Set<string>();
  for (const m of d.materials) {
    must(s.items.some((i) => i.id === m.itemId), "مادة غير معروفة", "Unknown material");
    must(Number.isInteger(m.qty) && m.qty > 0, "كمية المادة يجب أن تكون عدداً موجباً", "Material quantity must be a positive whole number");
    must(!seen.has(m.itemId), "المادة مكررة", "Duplicate material line");
    seen.add(m.itemId);
  }
}

function enqueue(s: State, date: string, version: number, type: EmailType): void {
  const key = `plan:${date}:v${version}:${type}`;
  const existing = s.emails.find((e) => e.key === key);
  if (existing) {
    existing.suppressedDuplicates += 1;
    log(s, "system", "email_duplicate_suppressed", bi(`تم منع تكرار ${key}`, `Duplicate suppressed for ${key}`), date);
    return;
  }
  const list = type === "escalation" ? "escalation" : "official";
  const ok = !s.settings.simulateEmailFailure;
  s.emails.push({
    key,
    planDate: date,
    version,
    type,
    createdAt: s.clock.now,
    status: ok ? "simulated" : "failed",
    simulated: true,
    recipients: s.settings.recipients.filter((r) => r.active && r.list === list).map((r) => r.email),
    attempts: [{ at: s.clock.now, ok }],
    suppressedDuplicates: 0,
  });
  log(
    s,
    "system",
    ok ? "email_simulated" : "email_failed",
    ok
      ? bi(`محاكاة بريد ${type} — لم يُرسل بريد فعلي (${key})`, `Simulated ${type} email — no real email sent (${key})`)
      : bi(`فشل محاكاة التسليم (${key})`, `Simulated delivery failure (${key})`),
    date,
  );
}
/** What the 15:30 job sends: the latest APPROVED snapshot, or an escalation — never a draft. */
function sendDecision(s: State, p: Plan): void {
  if (p.snapshots.length) enqueue(s, p.date, p.version, "official");
  else enqueue(s, p.date, p.version, "escalation");
}
function planDue(s: State, p: Plan, now: string): boolean {
  const d = deadlines(p.date, s.settings);
  const n = Date.parse(now);
  return (
    (!p.locked && n >= Date.parse(d.lock)) ||
    (n >= Date.parse(d.email) && !s.emails.some((e) => e.planDate === p.date && e.type !== "revision"))
  );
}
function runScheduler(s: State): void {
  for (const p of Object.values(s.plans)) {
    if (!planDue(s, p, s.clock.now)) continue;
    const d = deadlines(p.date, s.settings);
    if (!p.locked && after(s, d.lock)) {
      p.locked = true;
      p.lockedAt = d.lock;
      if (p.status === "draft") {
        p.status = "overdue_locked";
        log(s, "system", "plan_overdue_locked", bi(`الخطة ${p.date} غير معتمدة عند القفل: متأخرة ومقفلة`, `Plan ${p.date} unapproved at lock: overdue and locked`), p.date);
      } else log(s, "system", "plan_locked", bi(`قفل الخطة المعتمدة ${p.date}`, `Approved plan ${p.date} locked`), p.date);
    }
    if (after(s, d.email) && !s.emails.some((e) => e.planDate === p.date && e.type !== "revision"))
      sendDecision(s, p);
  }
}

function run(s: State, a: Exclude<Action, { type: "tick" }>, me: Account): Bi | null {
  const reqOf = (id: string): WorkRequest =>
    s.requests.find((r) => r.id === id) ?? no("الطلب غير موجود", "Request not found");
  const asgOf = (id: string): Assignment =>
    s.assignments.find((x) => x.id === id) ?? no("التكليف غير موجود", "Assignment not found");
  const ownExec = (id: string): Assignment => {
    const x = asgOf(id);
    need(me, "engineer");
    must(me.personId === x.personId, "يمكنك تعديل تكليفاتك فقط", "You can only update your own assignments");
    const p = s.plans[x.date];
    must(p?.snapshots.at(-1)?.assignments.some((y) => y.id === id), "التكليف غير معتمد بعد", "Assignment is not approved yet");
    return x;
  };
  switch (a.type) {
    case "setClock": {
      must(!Number.isNaN(Date.parse(a.now)), "وقت غير صالح", "Invalid time");
      s.clock = { live: a.live, now: new Date(a.now).toISOString() };
      log(s, me.id, "demo_clock", bi("تغيير الساعة التجريبية", "Demo clock changed"));
      return bi("تم ضبط الساعة التجريبية", "Demo clock set");
    }
    case "switchAccount": {
      const t = s.accounts.find((x) => x.id === a.id);
      must(t?.active, "الحساب غير نشط", "Account is inactive");
      s.currentAccountId = a.id;
      return null;
    }
    case "selectDate": {
      must(isDate(a.date), "تاريخ غير صالح", "Invalid date");
      const rolled = rollToWorkingDay(a.date, s.settings);
      s.selectedDate = rolled;
      return rolled === a.date
        ? null
        : bi(`${a.date} ليس يوم عمل؛ تم الترحيل إلى ${rolled}`, `${a.date} is not a working day; rolled to ${rolled}`);
    }
    case "saveRequest": {
      need(me, "pm");
      validateRequest(s, me, a.data);
      assertEditable(s, a.data.date);
      const data = { ...a.data, workPackage: a.data.workPackage.trim() };
      if (a.id) {
        const r = reqOf(a.id);
        must(r.createdBy === me.id, "يمكنك تعديل طلباتك فقط", "You can only edit your own requests");
        must(r.status !== "cancelled", "الطلب ملغى", "Request is cancelled");
        must(!s.assignments.some((x) => x.requestId === r.id), "للطلب تكليفات قائمة؛ راجع المدير", "Request has assignments; contact the manager");
        Object.assign(r, data, {
          permitStatus: data.permitRequired ? (r.permitRequired ? r.permitStatus : "pending") : "not_required",
          materialsConfirmed: false,
          toolsConfirmed: false,
        });
        log(s, me.id, "request_updated", bi(`تعديل الطلب ${r.id}`, `Request ${r.id} updated`), r.date);
        return bi("تم حفظ الطلب", "Request saved");
      }
      const r: WorkRequest = {
        ...data,
        id: nid(s, "REQ"),
        status: "draft",
        permitStatus: data.permitRequired ? "pending" : "not_required",
        createdBy: me.id,
        createdAt: s.clock.now,
        submittedAt: null,
        lateSubmission: false,
        materialsConfirmed: false,
        toolsConfirmed: false,
      };
      s.requests.push(r);
      log(s, me.id, "request_created", bi(`إنشاء مسودة الطلب ${r.id}`, `Request draft ${r.id} created`), r.date);
      return bi(`تم حفظ المسودة ${r.id}`, `Draft ${r.id} saved`);
    }
    case "submitRequest": {
      need(me, "pm");
      const r = reqOf(a.id);
      must(r.createdBy === me.id, "يمكنك إرسال طلباتك فقط", "You can only submit your own requests");
      must(r.status === "draft", "الطلب ليس مسودة", "Request is not a draft");
      validateRequest(s, me, r);
      assertEditable(s, r.date);
      ensurePlan(s, r.date);
      r.status = "submitted";
      r.submittedAt = s.clock.now;
      r.lateSubmission = after(s, deadlines(r.date, s.settings).request);
      log(s, me.id, "request_submitted", bi(`إرسال الطلب ${r.id}${r.lateSubmission ? " (بعد الموعد)" : ""}`, `Request ${r.id} submitted${r.lateSubmission ? " (after deadline)" : ""}`), r.date);
      return r.lateSubmission
        ? bi("تم الإرسال بعد موعد الطلبات — مسجَّل كمتأخر", "Submitted after the request deadline — recorded as late")
        : bi("تم إرسال الطلب", "Request submitted");
    }
    case "cancelRequest": {
      need(me, "pm", "manager");
      const r = reqOf(a.id);
      must(me.role === "manager" || r.createdBy === me.id, "يمكنك إلغاء طلباتك فقط", "You can only cancel your own requests");
      must(r.status === "submitted", "الطلب غير مُرسل", "Request is not submitted");
      assertEditable(s, r.date);
      r.status = "cancelled";
      s.assignments = s.assignments.filter((x) => x.requestId !== r.id);
      log(s, me.id, "request_cancelled", bi(`إلغاء الطلب ${r.id}`, `Request ${r.id} cancelled`), r.date);
      return bi("تم إلغاء الطلب", "Request cancelled");
    }
    case "deleteRequest": {
      need(me, "pm");
      const r = reqOf(a.id);
      must(r.createdBy === me.id && r.status === "draft", "يمكن حذف مسوداتك فقط", "Only your own drafts can be deleted");
      s.requests = s.requests.filter((x) => x.id !== r.id);
      log(s, me.id, "request_deleted", bi(`حذف المسودة ${r.id}`, `Draft ${r.id} deleted`), r.date);
      return bi("تم حذف المسودة", "Draft deleted");
    }
    case "assign": {
      need(me, "manager");
      const r = reqOf(a.requestId);
      must(r.status === "submitted", "الطلب غير مُرسل", "Request is not submitted");
      assertEditable(s, r.date);
      must(s.people.some((p) => p.id === a.personId && p.kind !== "driver"), "اختر فرداً من الفريق", "Select a team member");
      must(isTime(a.start) && isTime(a.end) && toMin(a.start) < toMin(a.end), "وقت البداية يجب أن يسبق النهاية", "Start time must be before end time");
      must(!a.vehicleId || s.vehicles.some((v) => v.id === a.vehicleId), "مركبة غير معروفة", "Unknown vehicle");
      const issues = checkAssignment(s, { date: r.date, requestId: r.id, personId: a.personId, vehicleId: a.vehicleId, start: a.start, end: a.end });
      const block = issues.find((i) => i.severity === "block");
      if (block) throw new Reject(bi(`مرفوض — ${block.msg.ar}`, `Rejected — ${block.msg.en}`));
      const soft = issues.filter((i) => i.severity === "override");
      const reason = a.overrideReason.trim();
      if (soft.length)
        must(reason.length >= 10, "تجاوز يدوي: المبرر مطلوب (10 أحرف على الأقل)", "Manual override: justification is required (min 10 characters)");
      const x: Assignment = {
        id: nid(s, "ASG"),
        date: r.date,
        requestId: r.id,
        personId: a.personId,
        vehicleId: a.vehicleId,
        start: a.start,
        end: a.end,
        override: soft.length ? { reason, by: me.id, at: s.clock.now, codes: soft.map((i) => i.code) } : null,
        createdBy: me.id,
        createdAt: s.clock.now,
        ackAt: null,
        doneAt: null,
        doneNote: "",
        blockers: [],
        evidence: [],
      };
      s.assignments.push(x);
      log(s, me.id, "assigned", bi(`تكليف ${a.personId} على ${r.id} ${a.start}–${a.end}`, `Assigned ${a.personId} to ${r.id} ${a.start}–${a.end}`), r.date);
      if (x.override)
        log(s, me.id, "manual_override", bi(`تجاوز يدوي (${x.override.codes.join(", ")}): ${reason}`, `Manual override (${x.override.codes.join(", ")}): ${reason}`), r.date);
      return x.override ? bi("تم التكليف مع تجاوز مسجَّل", "Assigned with recorded override") : bi("تم التكليف", "Assigned");
    }
    case "unassign": {
      need(me, "manager");
      const x = asgOf(a.id);
      assertEditable(s, x.date);
      s.assignments = s.assignments.filter((y) => y.id !== x.id);
      log(s, me.id, "unassigned", bi(`إزالة تكليف ${x.personId} من ${x.requestId}`, `Removed ${x.personId} from ${x.requestId}`), x.date);
      return bi("تمت إزالة التكليف", "Assignment removed");
    }
    case "approvePlan": {
      need(me, "manager");
      const p = s.plans[a.date] ?? no("لا توجد خطة لهذا التاريخ", "No plan for this date");
      assertEditable(s, a.date);
      const mine = s.assignments.filter((x) => x.date === a.date);
      must(mine.length > 0, "لا يمكن اعتماد خطة بلا تكليفات", "Cannot approve a plan with no assignments");
      const blockers = planBlockers(s, a.date);
      const first = blockers[0];
      if (first)
        throw new Reject(bi(`لا يمكن الاعتماد: ${blockers.length} تعارض — ${first.issue.msg.ar}`, `Cannot approve: ${blockers.length} conflict(s) — ${first.issue.msg.en}`));
      const d = deadlines(a.date, s.settings);
      const late = after(s, d.lock);
      p.version += 1;
      p.snapshots.push({
        version: p.version,
        approvedAt: s.clock.now,
        approvedBy: me.id,
        late,
        reason: p.revision?.reason ?? null,
        assignments: clone(mine),
        requests: clone(s.requests.filter((r) => r.date === a.date && r.status === "submitted")),
      });
      p.status = "approved";
      p.revision = null;
      log(s, me.id, late ? "plan_approved_late" : "plan_approved", bi(`اعتماد الخطة ${a.date} الإصدار ${p.version}${late ? " (متأخر)" : ""}`, `Plan ${a.date} approved, version ${p.version}${late ? " (late)" : ""}`), a.date);
      if (after(s, d.email)) enqueue(s, a.date, p.version, "revision");
      return bi(`تم اعتماد الإصدار ${p.version}`, `Version ${p.version} approved`);
    }
    case "openRevision": {
      need(me, "manager");
      const p = s.plans[a.date] ?? no("لا توجد خطة لهذا التاريخ", "No plan for this date");
      must(!p.revision, "توجد مراجعة مفتوحة بالفعل", "A revision is already open");
      must(p.locked || p.status === "approved", "الخطة ما زالت مفتوحة للتعديل", "Plan is still open for editing");
      must(a.reason.trim().length >= 10, "سبب التغيير مطلوب (10 أحرف على الأقل)", "Change reason is required (min 10 characters)");
      p.revision = { reason: a.reason.trim(), by: me.id, openedAt: s.clock.now, late: p.locked };
      log(s, me.id, p.locked ? "late_change_opened" : "revision_opened", bi(`${p.locked ? "تغيير متأخر" : "مراجعة"} على ${a.date}: ${a.reason.trim()}`, `${p.locked ? "Late change" : "Revision"} on ${a.date}: ${a.reason.trim()}`), a.date);
      return bi("فُتحت مراجعة جديدة — النسخة المعتمدة السابقة محفوظة", "New revision opened — previous approved snapshot preserved");
    }
    case "discardRevision": {
      need(me, "manager");
      const p = s.plans[a.date];
      must(p?.revision, "لا توجد مراجعة مفتوحة", "No open revision");
      const last = p?.snapshots.at(-1);
      if (last) {
        const live = s.assignments.filter((x) => x.date === a.date);
        s.assignments = s.assignments
          .filter((x) => x.date !== a.date)
          .concat(last.assignments.map((sa) => live.find((l) => l.id === sa.id) ?? clone(sa)));
        for (const sr of last.requests) {
          const r = s.requests.find((x) => x.id === sr.id);
          if (r?.status === "cancelled") r.status = "submitted";
        }
      }
      if (p) p.revision = null;
      log(s, me.id, "revision_discarded", bi(`تجاهل المراجعة على ${a.date}`, `Revision on ${a.date} discarded`), a.date);
      return bi("تم تجاهل المراجعة والرجوع لآخر نسخة معتمدة", "Revision discarded; restored last approved snapshot");
    }
    case "rerunSendJob": {
      need(me, "manager", "admin");
      const p = s.plans[a.date] ?? no("لا توجد خطة لهذا التاريخ", "No plan for this date");
      must(after(s, deadlines(a.date, s.settings).email), "لم يحن وقت الإرسال بعد", "Send time has not been reached yet");
      const first = s.emails.find((e) => e.planDate === a.date && e.type !== "revision");
      if (first) enqueue(s, a.date, first.version, first.type);
      else sendDecision(s, p);
      return bi("أُعيد تشغيل المهمة — مفتاح عدم التكرار منع أي إرسال مكرر", "Job re-run — the idempotency key prevented any duplicate send");
    }
    case "retryEmail": {
      need(me, "manager", "admin");
      const e = s.emails.find((x) => x.key === a.key) ?? no("الحدث غير موجود", "Event not found");
      must(e.status === "failed", "لا حاجة لإعادة المحاولة", "No retry needed");
      const ok = !s.settings.simulateEmailFailure;
      e.attempts.push({ at: s.clock.now, ok });
      if (ok) e.status = "simulated";
      log(s, me.id, "email_retry", bi(`إعادة محاولة ${e.key}: ${ok ? "نجحت المحاكاة" : "فشلت"}`, `Retry ${e.key}: ${ok ? "simulated OK" : "failed"}`), e.planDate);
      return ok ? bi("نجحت إعادة المحاولة (محاكاة)", "Retry succeeded (simulated)") : bi("فشلت إعادة المحاولة (محاكاة)", "Retry failed (simulated)");
    }
    case "ack": {
      const x = ownExec(a.id);
      must(!x.ackAt, "تم الإقرار مسبقاً", "Already acknowledged");
      x.ackAt = s.clock.now;
      log(s, me.id, "acknowledged", bi(`إقرار بالتكليف ${x.id}`, `Assignment ${x.id} acknowledged`), x.date);
      return bi("تم الإقرار بالاستلام", "Acknowledged");
    }
    case "complete": {
      const x = ownExec(a.id);
      must(x.ackAt, "أقرّ بالتكليف أولاً", "Acknowledge the assignment first");
      must(!x.doneAt, "التكليف مكتمل مسبقاً", "Already completed");
      must(!x.blockers.some((b) => !b.resolved), "أغلق العوائق المفتوحة أولاً", "Resolve open blockers first");
      must(a.note.trim().length >= 3, "ملاحظة الإنجاز مطلوبة", "Completion note is required");
      x.doneAt = s.clock.now;
      x.doneNote = a.note.trim();
      log(s, me.id, "completed", bi(`إنجاز التكليف ${x.id}`, `Assignment ${x.id} completed`), x.date);
      return bi("تم تسجيل الإنجاز", "Completion recorded");
    }
    case "addBlocker": {
      const x = ownExec(a.id);
      must(!x.doneAt, "التكليف مكتمل", "Assignment is completed");
      must(a.text.trim().length >= 5, "وصف العائق مطلوب (5 أحرف على الأقل)", "Blocker description is required (min 5 characters)");
      x.blockers.push({ id: nid(s, "BLK"), text: a.text.trim(), at: s.clock.now, resolved: false });
      log(s, me.id, "blocker_reported", bi(`عائق على ${x.id}: ${a.text.trim()}`, `Blocker on ${x.id}: ${a.text.trim()}`), x.date);
      return bi("تم تسجيل العائق", "Blocker reported");
    }
    case "resolveBlocker": {
      const x = ownExec(a.id);
      const b = x.blockers.find((y) => y.id === a.blockerId) ?? no("العائق غير موجود", "Blocker not found");
      b.resolved = true;
      log(s, me.id, "blocker_resolved", bi(`إغلاق عائق على ${x.id}`, `Blocker resolved on ${x.id}`), x.date);
      return bi("تم إغلاق العائق", "Blocker resolved");
    }
    case "addEvidence": {
      const x = ownExec(a.id);
      let ok = false;
      try {
        ok = new URL(a.url.trim()).protocol === "https:";
      } catch {
        ok = false;
      }
      must(ok, "أدخل رابط https صالحاً", "Enter a valid https link");
      x.evidence.push({ id: nid(s, "EVD"), url: a.url.trim(), at: s.clock.now });
      log(s, me.id, "evidence_added", bi(`رابط إثبات على ${x.id}`, `Evidence link on ${x.id}`), x.date);
      return bi("تمت إضافة رابط الإثبات", "Evidence link added");
    }
    case "setStock": {
      need(me, "warehouse");
      const it = s.items.find((i) => i.id === a.itemId) ?? no("المادة غير موجودة", "Item not found");
      must(Number.isInteger(a.onHand) && a.onHand >= 0, "الرصيد عدد صحيح غير سالب", "Stock must be a non-negative whole number");
      it.onHand = a.onHand;
      log(s, me.id, "stock_set", bi(`رصيد ${it.name.ar} = ${a.onHand}`, `Stock ${it.name.en} = ${a.onHand}`));
      return bi("تم تحديث الرصيد", "Stock updated");
    }
    case "confirmMaterials": {
      need(me, "warehouse");
      const r = reqOf(a.requestId);
      if (a.value)
        must(!(materialStatus(s, r.date)[r.id] ?? []).some((m) => m.short > 0), "لا يمكن التأكيد مع وجود نقص", "Cannot confirm while there is a shortage");
      r.materialsConfirmed = a.value;
      log(s, me.id, "materials_confirmed", bi(`مواد ${r.id}: ${a.value ? "مؤكدة" : "غير مؤكدة"}`, `Materials ${r.id}: ${a.value ? "confirmed" : "unconfirmed"}`), r.date);
      return bi("تم تحديث حالة المواد", "Material status updated");
    }
    case "confirmTools": {
      need(me, "warehouse");
      const r = reqOf(a.requestId);
      r.toolsConfirmed = a.value;
      log(s, me.id, "tools_confirmed", bi(`أدوات ${r.id}: ${a.value ? "مؤكدة" : "غير مؤكدة"}`, `Tools ${r.id}: ${a.value ? "confirmed" : "unconfirmed"}`), r.date);
      return bi("تم تحديث حالة الأدوات", "Tool status updated");
    }
    case "setPermit": {
      need(me, "warehouse");
      const r = reqOf(a.requestId);
      must(r.permitRequired, "لا يتطلب الطلب تصريحاً", "Request needs no permit");
      must(["pending", "confirmed", "rejected"].includes(a.status), "حالة غير صالحة", "Invalid status");
      r.permitStatus = a.status;
      log(s, me.id, "permit_set", bi(`تصريح ${r.id}: ${a.status}`, `Permit ${r.id}: ${a.status}`), r.date);
      return bi("تم تحديث التصريح", "Permit updated");
    }
    case "setVehicleDriver": {
      need(me, "warehouse");
      const v = s.vehicles.find((x) => x.id === a.vehicleId) ?? no("المركبة غير موجودة", "Vehicle not found");
      if (a.driverId) {
        must(s.people.some((p) => p.id === a.driverId && p.kind === "driver" && p.active), "اختر سائقاً نشطاً", "Select an active driver");
        must(!s.vehicles.some((x) => x.id !== v.id && x.driverId === a.driverId), "السائق مخصَّص لمركبة أخرى", "Driver is assigned to another vehicle");
      }
      v.driverId = a.driverId;
      log(s, me.id, "driver_set", bi(`سائق ${v.name.ar}: ${a.driverId ?? "—"}`, `Driver of ${v.name.en}: ${a.driverId ?? "—"}`));
      return bi("تم تحديث السائق", "Driver updated");
    }
    case "setVehicleActive": {
      need(me, "warehouse");
      const v = s.vehicles.find((x) => x.id === a.vehicleId) ?? no("المركبة غير موجودة", "Vehicle not found");
      v.active = a.active;
      log(s, me.id, "vehicle_active", bi(`${v.name.ar}: ${a.active ? "في الخدمة" : "خارج الخدمة"}`, `${v.name.en}: ${a.active ? "in service" : "out of service"}`));
      return bi("تم تحديث حالة المركبة", "Vehicle status updated");
    }
    case "savePerson": {
      need(me, "manager", "admin");
      const d = a.data;
      must(d.name.ar.trim() && d.name.en.trim(), "الاسم بالعربية والإنجليزية مطلوب", "Name is required in Arabic and English");
      must(d.title.ar.trim() && d.title.en.trim(), "المسمى بالعربية والإنجليزية مطلوب", "Title is required in Arabic and English");
      must(d.kind === "driver" || d.skills.length > 0, "اختر مهارة واحدة على الأقل", "Select at least one skill");
      must(d.skills.every((k) => s.skills.some((x) => x.id === k)), "مهارة غير معروفة", "Unknown skill");
      if (a.id) {
        const p = s.people.find((x) => x.id === a.id) ?? no("الفرد غير موجود", "Person not found");
        Object.assign(p, clone(d));
        log(s, me.id, "person_updated", bi(`تعديل ${p.id}`, `Person ${p.id} updated`));
      } else {
        const p = { ...clone(d), id: nid(s, "P"), active: true, leave: [] };
        s.people.push(p);
        log(s, me.id, "person_created", bi(`إضافة ${p.id}`, `Person ${p.id} added`));
      }
      return bi("تم حفظ بيانات الفرد", "Person saved");
    }
    case "setPersonActive": {
      need(me, "manager", "admin");
      const p = s.people.find((x) => x.id === a.id) ?? no("الفرد غير موجود", "Person not found");
      p.active = a.active;
      log(s, me.id, "person_active", bi(`${p.id}: ${a.active ? "نشط" : "غير نشط"}`, `${p.id}: ${a.active ? "active" : "inactive"}`));
      return bi("تم تحديث الحالة", "Status updated");
    }
    case "addLeave": {
      need(me, "manager", "admin");
      const p = s.people.find((x) => x.id === a.personId) ?? no("الفرد غير موجود", "Person not found");
      must(isDate(a.from) && isDate(a.to) && a.from <= a.to, "فترة الإجازة غير صالحة", "Invalid leave period");
      p.leave.push({ from: a.from, to: a.to });
      log(s, me.id, "leave_added", bi(`إجازة ${p.id} ${a.from} → ${a.to}`, `Leave ${p.id} ${a.from} → ${a.to}`));
      return bi("تمت إضافة الإجازة", "Leave added");
    }
    case "removeLeave": {
      need(me, "manager", "admin");
      const p = s.people.find((x) => x.id === a.personId) ?? no("الفرد غير موجود", "Person not found");
      p.leave.splice(a.index, 1);
      log(s, me.id, "leave_removed", bi(`حذف إجازة ${p.id}`, `Leave removed for ${p.id}`));
      return bi("تم حذف الإجازة", "Leave removed");
    }
    case "saveProject": {
      need(me, "manager", "admin");
      const d = a.data;
      must(d.name.ar.trim() && d.name.en.trim(), "اسم المشروع بالعربية والإنجليزية مطلوب", "Project name is required in Arabic and English");
      must(s.accounts.some((x) => x.id === d.pmId && x.role === "pm"), "اختر مدير مشروع", "Select a project manager");
      if (a.id) {
        const p = s.projects.find((x) => x.id === a.id) ?? no("المشروع غير موجود", "Project not found");
        p.name = clone(d.name);
        p.pmId = d.pmId;
        log(s, me.id, "project_updated", bi(`تعديل ${p.id}`, `Project ${p.id} updated`));
      } else {
        must(/^PRJ-\d{4}$/.test(d.id), "رقم المشروع بصيغة PRJ-0000", "Project ID must look like PRJ-0000");
        must(!s.projects.some((x) => x.id === d.id), "رقم المشروع مستخدم", "Project ID already exists");
        s.projects.push({ id: d.id, name: clone(d.name), pmId: d.pmId, active: true });
        log(s, me.id, "project_created", bi(`إضافة ${d.id}`, `Project ${d.id} added`));
      }
      return bi("تم حفظ المشروع", "Project saved");
    }
    case "setProjectActive": {
      need(me, "manager", "admin");
      const p = s.projects.find((x) => x.id === a.id) ?? no("المشروع غير موجود", "Project not found");
      p.active = a.active;
      log(s, me.id, "project_active", bi(`${p.id}: ${a.active ? "نشط" : "غير نشط"}`, `${p.id}: ${a.active ? "active" : "inactive"}`));
      return bi("تم تحديث الحالة", "Status updated");
    }
    case "setAccountRole": {
      need(me, "admin");
      must(a.id !== me.id, "لا يمكنك تغيير دورك بنفسك", "You cannot change your own role");
      const t = s.accounts.find((x) => x.id === a.id) ?? no("الحساب غير موجود", "Account not found");
      must(ROLES.includes(a.role), "دور غير صالح", "Invalid role");
      if (a.role === "engineer")
        must(s.people.some((p) => p.id === a.personId && p.kind !== "driver"), "دور المهندس/الفني يتطلب ربطه بسجل فرد", "Engineer/technician role needs a linked personnel record");
      if (t.role === "pm" && a.role !== "pm")
        must(!s.projects.some((p) => p.pmId === t.id && p.active), "انقل مشاريعه النشطة أولاً", "Reassign their active projects first");
      const from = t.role;
      t.role = a.role;
      t.personId = a.role === "engineer" ? a.personId : null;
      log(s, me.id, "role_changed", bi(`دور ${t.id}: ${from} ← ${a.role}`, `Role of ${t.id}: ${from} → ${a.role}`));
      return bi("تم تحديث الدور", "Role updated");
    }
    case "setAccountActive": {
      need(me, "admin");
      must(a.id !== me.id, "لا يمكنك تعطيل حسابك", "You cannot deactivate your own account");
      const t = s.accounts.find((x) => x.id === a.id) ?? no("الحساب غير موجود", "Account not found");
      t.active = a.active;
      log(s, me.id, "account_active", bi(`${t.id}: ${a.active ? "نشط" : "معطّل"}`, `${t.id}: ${a.active ? "active" : "disabled"}`));
      return bi("تم تحديث الحساب", "Account updated");
    }
    case "saveRecipient": {
      need(me, "admin");
      const d = a.data;
      must(d.name.trim().length >= 2, "اسم المستلم مطلوب", "Recipient name is required");
      must(RESERVED_EMAIL.test(d.email.trim()), "في العرض التجريبي تُقبل نطاقات الاختبار فقط (مثل example.com أو ‎.invalid)", "The demo accepts reserved test domains only (e.g. example.com or .invalid)");
      const row = { name: d.name.trim(), email: d.email.trim().toLowerCase(), list: d.list };
      if (a.id) {
        const r = s.settings.recipients.find((x) => x.id === a.id) ?? no("المستلم غير موجود", "Recipient not found");
        Object.assign(r, row);
      } else s.settings.recipients.push({ ...row, id: nid(s, "RCP"), active: true });
      log(s, me.id, "recipient_saved", bi(`حفظ مستلم ${row.email}`, `Recipient ${row.email} saved`));
      return bi("تم حفظ المستلم", "Recipient saved");
    }
    case "removeRecipient": {
      need(me, "admin");
      must(s.settings.recipients.some((x) => x.id === a.id), "المستلم غير موجود", "Recipient not found");
      s.settings.recipients = s.settings.recipients.filter((x) => x.id !== a.id);
      log(s, me.id, "recipient_removed", bi(`حذف مستلم ${a.id}`, `Recipient ${a.id} removed`));
      return bi("تم حذف المستلم", "Recipient removed");
    }
    case "saveSettings": {
      need(me, "admin");
      const d = a.data;
      const ts = [d.requestDeadline, d.reviewDeadline, d.lockTime, d.emailTime];
      must(ts.every(isTime), "أدخل الأوقات بصيغة HH:mm", "Enter times as HH:mm");
      must(ts.every((t, i) => i === 0 || toMin(ts[i - 1] ?? "") < toMin(t)), "يجب أن تتتابع المواعيد: الطلبات ثم المراجعة ثم القفل ثم البريد", "Deadlines must be in order: requests, review, lock, email");
      must(Number.isInteger(d.travelBufferMin) && d.travelBufferMin >= 0 && d.travelBufferMin <= 240, "فاصل التنقل بين 0 و240 دقيقة", "Travel buffer must be 0–240 minutes");
      const wk = [...new Set(d.weekend)].filter((n) => n >= 0 && n <= 6);
      must(wk.length <= 6, "يجب أن يبقى يوم عمل واحد على الأقل", "At least one working day must remain");
      Object.assign(s.settings, { ...d, weekend: wk });
      log(s, me.id, "settings_saved", bi("تحديث إعدادات التخطيط", "Planning settings updated"));
      return bi("تم حفظ الإعدادات", "Settings saved");
    }
    case "addHoliday": {
      need(me, "admin");
      must(isDate(a.date), "تاريخ غير صالح", "Invalid date");
      must(a.name.trim().length >= 2, "اسم العطلة مطلوب", "Holiday name is required");
      must(!s.settings.holidays.some((h) => h.date === a.date), "العطلة مسجَّلة مسبقاً", "Holiday already exists");
      s.settings.holidays.push({ date: a.date, name: a.name.trim() });
      s.settings.workdayOverrides = s.settings.workdayOverrides.filter((x) => x !== a.date);
      s.selectedDate = rollToWorkingDay(s.selectedDate, s.settings);
      log(s, me.id, "holiday_added", bi(`عطلة ${a.date}: ${a.name.trim()}`, `Holiday ${a.date}: ${a.name.trim()}`));
      return bi("تمت إضافة العطلة", "Holiday added");
    }
    case "removeHoliday": {
      need(me, "admin");
      s.settings.holidays = s.settings.holidays.filter((h) => h.date !== a.date);
      s.selectedDate = rollToWorkingDay(s.selectedDate, s.settings);
      log(s, me.id, "holiday_removed", bi(`حذف عطلة ${a.date}`, `Holiday ${a.date} removed`));
      return bi("تم حذف العطلة", "Holiday removed");
    }
    case "setWorkdayOverride": {
      need(me, "admin");
      must(isDate(a.date), "تاريخ غير صالح", "Invalid date");
      s.settings.workdayOverrides = s.settings.workdayOverrides.filter((x) => x !== a.date);
      if (a.on) {
        s.settings.workdayOverrides.push(a.date);
        s.settings.holidays = s.settings.holidays.filter((h) => h.date !== a.date);
      }
      s.selectedDate = rollToWorkingDay(s.selectedDate, s.settings);
      log(s, me.id, "workday_override", bi(`يوم عمل استثنائي ${a.date}: ${a.on ? "مضاف" : "محذوف"}`, `Working-day override ${a.date}: ${a.on ? "added" : "removed"}`));
      return bi("تم تحديث التقويم", "Calendar updated");
    }
    case "setSimulateFailure": {
      need(me, "admin", "manager");
      s.settings.simulateEmailFailure = a.value;
      log(s, me.id, "sim_failure", bi(`محاكاة فشل التسليم: ${a.value ? "مفعّلة" : "متوقفة"}`, `Simulated delivery failure: ${a.value ? "on" : "off"}`));
      return bi("تم تحديث وضع المحاكاة", "Simulation mode updated");
    }
  }
}

export function apply(state: State, a: Action): Result {
  if (a.type === "tick") {
    if (!Object.values(state.plans).some((p) => planDue(state, p, a.now)))
      return { ok: true, state: { ...state, clock: { ...state.clock, now: a.now } }, msg: null };
    const s = clone(state);
    s.clock.now = a.now;
    runScheduler(s);
    return { ok: true, state: s, msg: null };
  }
  const s = clone(state);
  const me = s.accounts.find((x) => x.id === s.currentAccountId);
  if (!me) return { ok: false, state, msg: bi("لا يوجد حساب تجريبي محدد", "No demo account selected") };
  try {
    const msg = run(s, a, me);
    runScheduler(s);
    return { ok: true, state: s, msg };
  } catch (e) {
    if (e instanceof Reject) return { ok: false, state, msg: e.bi };
    throw e;
  }
}