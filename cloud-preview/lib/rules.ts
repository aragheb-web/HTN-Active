// Pure scheduling and readiness rules shared by the engine, the UI and the tests.
import { bi, type Assignment, type Bi, type State, type WorkRequest } from "./types";
import { toMin } from "./time";

export interface Issue {
  code:
    | "inactive"
    | "leave"
    | "overlap"
    | "vehicle_inactive"
    | "vehicle_overlap"
    | "vehicle_capacity"
    | "skill"
    | "travel"
    | "headcount"
    | "window";
  /** block = can never be saved or approved; override = needs a recorded justification. */
  severity: "block" | "override";
  msg: Bi;
}
export interface Candidate {
  date: string;
  requestId: string;
  personId: string;
  vehicleId: string | null;
  start: string;
  end: string;
}
const overlap = (aS: string, aE: string, bS: string, bE: string) =>
  toMin(aS) < toMin(bE) && toMin(bS) < toMin(aE);
export const onLeave = (s: State, personId: string, date: string) =>
  !!s.people.find((p) => p.id === personId)?.leave.some((l) => l.from <= date && date <= l.to);

export function checkAssignment(s: State, c: Candidate, ignoreId?: string): Issue[] {
  const out: Issue[] = [];
  const person = s.people.find((p) => p.id === c.personId);
  const req = s.requests.find((r) => r.id === c.requestId);
  const others = s.assignments.filter((a) => a.date === c.date && a.id !== ignoreId);
  if (!person || !req) return out;
  const nm = person.name;
  if (!person.active)
    out.push({ code: "inactive", severity: "block", msg: bi(`${nm.ar} غير نشط`, `${nm.en} is inactive`) });
  if (onLeave(s, person.id, c.date))
    out.push({
      code: "leave",
      severity: "block",
      msg: bi(`${nm.ar} في إجازة بهذا التاريخ`, `${nm.en} is on leave on this date`),
    });
  for (const o of others.filter((a) => a.personId === c.personId)) {
    const oReq = s.requests.find((r) => r.id === o.requestId);
    if (overlap(c.start, c.end, o.start, o.end)) {
      out.push({
        code: "overlap",
        severity: "block",
        msg: bi(
          `تعارض زمني: ${nm.ar} مكلّف ${o.start}–${o.end} على ${o.requestId}`,
          `Time overlap: ${nm.en} is assigned ${o.start}–${o.end} on ${o.requestId}`,
        ),
      });
    } else if (oReq && oReq.siteId !== req.siteId) {
      const gap =
        toMin(c.start) >= toMin(o.end) ? toMin(c.start) - toMin(o.end) : toMin(o.start) - toMin(c.end);
      if (gap < s.settings.travelBufferMin)
        out.push({
          code: "travel",
          severity: "override",
          msg: bi(
            `فاصل التنقل ${gap} دقيقة أقل من ${s.settings.travelBufferMin} دقيقة بين موقعين`,
            `Travel buffer ${gap} min is below ${s.settings.travelBufferMin} min between two sites`,
          ),
        });
    }
  }
  if (!person.skills.includes(req.skillId)) {
    const sk = s.skills.find((k) => k.id === req.skillId)?.name ?? bi(req.skillId, req.skillId);
    out.push({
      code: "skill",
      severity: "override",
      msg: bi(`المهارة المطلوبة غير متوفرة: ${sk.ar}`, `Required skill missing: ${sk.en}`),
    });
  }
  if (toMin(c.start) < toMin(req.start) || toMin(c.end) > toMin(req.end))
    out.push({
      code: "window",
      severity: "override",
      msg: bi(
        `الوقت خارج نافذة الطلب ${req.start}–${req.end}`,
        `Time is outside the requested window ${req.start}–${req.end}`,
      ),
    });
  const team = new Set(others.filter((a) => a.requestId === c.requestId).map((a) => a.personId));
  if (!team.has(c.personId) && team.size >= req.headcount)
    out.push({
      code: "headcount",
      severity: "override",
      msg: bi(`يتجاوز العدد المطلوب (${req.headcount})`, `Exceeds requested headcount (${req.headcount})`),
    });
  if (c.vehicleId) {
    const v = s.vehicles.find((x) => x.id === c.vehicleId);
    if (v) {
      if (!v.active)
        out.push({
          code: "vehicle_inactive",
          severity: "block",
          msg: bi(`المركبة ${v.name.ar} خارج الخدمة`, `Vehicle ${v.name.en} is out of service`),
        });
      const sameVeh = others.filter(
        (a) => a.vehicleId === v.id && overlap(c.start, c.end, a.start, a.end),
      );
      if (sameVeh.some((a) => a.requestId !== c.requestId))
        out.push({
          code: "vehicle_overlap",
          severity: "block",
          msg: bi(
            `المركبة ${v.name.ar} محجوزة لطلب آخر في نفس الوقت`,
            `Vehicle ${v.name.en} is booked for another request at the same time`,
          ),
        });
      const riders = new Set(sameVeh.filter((a) => a.requestId === c.requestId).map((a) => a.personId));
      riders.add(c.personId);
      if (riders.size > v.seats)
        out.push({
          code: "vehicle_capacity",
          severity: "block",
          msg: bi(
            `سعة المركبة ${v.name.ar} (${v.seats} مقاعد) ممتلئة`,
            `Vehicle ${v.name.en} capacity (${v.seats} seats) is full`,
          ),
        });
    }
  }
  return out;
}

/** Blocking issues across the whole working plan; approval is refused while any exist. */
export function planBlockers(s: State, date: string): { assignment: Assignment; issue: Issue }[] {
  const out: { assignment: Assignment; issue: Issue }[] = [];
  for (const a of s.assignments.filter((x) => x.date === date))
    for (const issue of checkAssignment(s, a, a.id))
      if (issue.severity === "block") out.push({ assignment: a, issue });
  return out;
}

export interface Suggestion {
  personId: string;
  skillMatch: boolean;
  available: boolean;
  loadMin: number;
  issues: Issue[];
}
/** Ranked roster for a request: skill match and free first, then lightest workload. */
export function suggest(s: State, requestId: string): Suggestion[] {
  const req = s.requests.find((r) => r.id === requestId);
  if (!req) return [];
  return s.people
    .filter((p) => p.kind !== "driver")
    .map((p) => {
      const issues = checkAssignment(s, {
        date: req.date,
        requestId,
        personId: p.id,
        vehicleId: null,
        start: req.start,
        end: req.end,
      });
      const loadMin = s.assignments
        .filter((a) => a.date === req.date && a.personId === p.id)
        .reduce((n, a) => n + toMin(a.end) - toMin(a.start), 0);
      return {
        personId: p.id,
        skillMatch: p.skills.includes(req.skillId),
        available: !issues.some((i) => i.severity === "block"),
        loadMin,
        issues,
      };
    })
    .sort(
      (a, b) =>
        Number(b.available) - Number(a.available) ||
        Number(b.skillMatch) - Number(a.skillMatch) ||
        a.loadMin - b.loadMin,
    );
}

const RANK: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 };
export interface MaterialRow {
  itemId: string;
  qty: number;
  allocated: number;
  short: number;
}
/** Allocates stock on hand to the day's submitted requests by priority, then submission time. */
export function materialStatus(s: State, date: string): Record<string, MaterialRow[]> {
  const left = new Map(s.items.map((i) => [i.id, i.onHand]));
  const out: Record<string, MaterialRow[]> = {};
  const reqs = s.requests
    .filter((r) => r.date === date && r.status === "submitted")
    .sort(
      (a, b) =>
        (RANK[a.priority] ?? 9) - (RANK[b.priority] ?? 9) ||
        (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""),
    );
  for (const r of reqs)
    out[r.id] = r.materials.map((m) => {
      const have = left.get(m.itemId) ?? 0;
      const allocated = Math.min(have, m.qty);
      left.set(m.itemId, have - allocated);
      return { itemId: m.itemId, qty: m.qty, allocated, short: m.qty - allocated };
    });
  return out;
}

export type Ready = "ready" | "pending" | "short" | "rejected" | "na";
export interface Readiness {
  materials: Ready;
  tools: Ready;
  permit: Ready;
  vehicle: Ready;
  staffing: Ready;
  assigned: number;
  ready: boolean;
  blockers: { text: Bi; owner: Bi }[];
}
const OWN = {
  wh: bi("المخازن واللوجستيات", "Warehouse / Logistics"),
  pm: bi("مدير المشروع", "Project manager"),
  mgr: bi("مدير البنية التحتية", "Infrastructure manager"),
};
export function readiness(
  s: State,
  req: WorkRequest,
  assignments: Assignment[] = s.assignments,
  mat: Record<string, MaterialRow[]> = materialStatus(s, req.date),
): Readiness {
  const mine = assignments.filter((a) => a.requestId === req.id);
  const assigned = new Set(mine.map((a) => a.personId)).size;
  const rows = mat[req.id] ?? [];
  const blockers: Readiness["blockers"] = [];
  const short = rows.filter((r) => r.short > 0);
  const materials: Ready =
    req.materials.length === 0 ? "na" : short.length ? "short" : req.materialsConfirmed ? "ready" : "pending";
  for (const r of short) {
    const it = s.items.find((i) => i.id === r.itemId);
    blockers.push({
      text: bi(
        `نقص مواد: ${it?.name.ar ?? r.itemId} ينقص ${r.short} ${it?.unit.ar ?? ""}`,
        `Material shortage: ${it?.name.en ?? r.itemId} short by ${r.short} ${it?.unit.en ?? ""}`,
      ),
      owner: OWN.wh,
    });
  }
  if (materials === "pending")
    blockers.push({ text: bi("المواد بانتظار تأكيد المخزن", "Materials awaiting warehouse confirmation"), owner: OWN.wh });
  const tools: Ready = req.tools.trim() ? (req.toolsConfirmed ? "ready" : "pending") : "na";
  if (tools === "pending")
    blockers.push({ text: bi("العدد والأدوات بانتظار التأكيد", "Tools awaiting confirmation"), owner: OWN.wh });
  const permit: Ready = !req.permitRequired
    ? "na"
    : req.permitStatus === "confirmed"
      ? "ready"
      : req.permitStatus === "rejected"
        ? "rejected"
        : "pending";
  if (permit === "pending")
    blockers.push({ text: bi("تصريح الدخول بانتظار التأكيد", "Access permit awaiting confirmation"), owner: OWN.pm });
  if (permit === "rejected")
    blockers.push({ text: bi("تصريح الدخول مرفوض", "Access permit rejected"), owner: OWN.pm });
  let vehicle: Ready = "na";
  if (req.transport) {
    const vs = [...new Set(mine.map((a) => a.vehicleId).filter((v): v is string => !!v))];
    const noVeh = mine.some((a) => !a.vehicleId) || mine.length === 0;
    const noDriver = vs.some((id) => !s.vehicles.find((v) => v.id === id)?.driverId);
    vehicle = noVeh || noDriver ? "pending" : "ready";
    if (noVeh) blockers.push({ text: bi("لم تُخصَّص مركبة لكامل الفريق", "No vehicle allocated for the whole team"), owner: OWN.mgr });
    else if (noDriver) blockers.push({ text: bi("مركبة بلا سائق", "Vehicle has no driver"), owner: OWN.wh });
  }
  const staffing: Ready = assigned >= req.headcount ? "ready" : "short";
  if (staffing === "short")
    blockers.push({
      text: bi(
        `نقص في الفريق: ${assigned} من ${req.headcount}`,
        `Team shortage: ${assigned} of ${req.headcount}`,
      ),
      owner: OWN.mgr,
    });
  const ok = (r: Ready) => r === "ready" || r === "na";
  return {
    materials,
    tools,
    permit,
    vehicle,
    staffing,
    assigned,
    ready: [materials, tools, permit, vehicle, staffing].every(ok),
    blockers,
  };
}