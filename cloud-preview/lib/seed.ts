// Fictional demo data ("بيانات تجريبية | Demo Data"). No real people, sites, plates or addresses.
// The history is produced by replaying actions through the engine, so seeded plans,
// snapshots, emails and audit entries obey the same rules as live demo actions.
import { apply, type Action } from "./engine";
import { zonedToUtc } from "./time";
import { bi, type RequestInput, type State } from "./types";

export const SEED_VERSION = 1;
const at = (date: string, time: string) => zonedToUtc(date, time, "Africa/Cairo");

function base(): State {
  return {
    v: SEED_VERSION,
    clock: { live: false, now: at("2026-11-25", "09:00") },
    currentAccountId: "ACC-MGR",
    selectedDate: "2026-11-26",
    accounts: [
      { id: "ACC-PM1", name: bi("ليلى حداد", "Laila Haddad"), role: "pm", personId: null, active: true },
      { id: "ACC-PM2", name: bi("عمر زكي", "Omar Zaki"), role: "pm", personId: null, active: true },
      { id: "ACC-MGR", name: bi("هشام الوكيل", "Hesham El-Wakil"), role: "manager", personId: null, active: true },
      { id: "ACC-ENG", name: bi("سليم النجار", "Salim Al-Najjar"), role: "engineer", personId: "P01", active: true },
      { id: "ACC-TEC", name: bi("كريم داود", "Karim Dawood"), role: "engineer", personId: "P03", active: true },
      { id: "ACC-WH", name: bi("سارة عطية", "Sara Attia"), role: "warehouse", personId: null, active: true },
      { id: "ACC-ADM", name: bi("نبيل فوزي", "Nabil Fawzy"), role: "admin", personId: null, active: true },
    ],
    skills: [
      { id: "fiber", name: bi("ألياف ضوئية", "Fiber optics") },
      { id: "network", name: bi("شبكات", "Networking") },
      { id: "power", name: bi("كهرباء وطاقة", "Power systems") },
      { id: "cabling", name: bi("تمديدات وكابلات", "Structured cabling") },
      { id: "cctv", name: bi("كاميرات مراقبة", "CCTV") },
    ],
    people: [
      { id: "P01", name: bi("م. سليم النجار", "Eng. Salim Al-Najjar"), title: bi("مهندس شبكات", "Network engineer"), kind: "engineer", skills: ["network", "fiber"], active: true, leave: [] },
      { id: "P02", name: bi("م. ريم الصافي", "Eng. Reem Al-Safi"), title: bi("مهندسة طاقة", "Power engineer"), kind: "engineer", skills: ["power", "network"], active: true, leave: [] },
      { id: "P03", name: bi("كريم داود", "Karim Dawood"), title: bi("فني ألياف", "Fiber technician"), kind: "technician", skills: ["fiber"], active: true, leave: [] },
      { id: "P04", name: bi("هالة منصور", "Hala Mansour"), title: bi("فنية تمديدات", "Cabling technician"), kind: "technician", skills: ["cabling", "fiber", "network"], active: true, leave: [] },
      { id: "P05", name: bi("يوسف البدري", "Youssef Al-Badri"), title: bi("فني كهرباء", "Power technician"), kind: "technician", skills: ["power"], active: true, leave: [] },
      { id: "P06", name: bi("نادر شكري", "Nader Shokry"), title: bi("فني تمديدات", "Cabling technician"), kind: "technician", skills: ["cabling"], active: true, leave: [] },
      { id: "P07", name: bi("م. دينا فاروق", "Eng. Dina Farouk"), title: bi("مهندسة أنظمة مراقبة", "CCTV systems engineer"), kind: "engineer", skills: ["network", "cctv"], active: true, leave: [{ from: "2026-11-30", to: "2026-12-01" }] },
      { id: "P08", name: bi("طارق عزمي", "Tarek Azmy"), title: bi("فني كاميرات", "CCTV technician"), kind: "technician", skills: ["cctv", "cabling"], active: true, leave: [] },
      { id: "P09", name: bi("منى الجمل", "Mona El-Gamal"), title: bi("فنية ألياف", "Fiber technician"), kind: "technician", skills: ["fiber", "power"], active: false, leave: [] },
      { id: "D01", name: bi("عادل رمزي", "Adel Ramzy"), title: bi("سائق", "Driver"), kind: "driver", skills: [], active: true, leave: [] },
      { id: "D02", name: bi("مجدي حنا", "Magdy Hanna"), title: bi("سائق", "Driver"), kind: "driver", skills: [], active: true, leave: [] },
    ],
    projects: [
      { id: "PRJ-1001", name: bi("ترقية شبكة المبنى الشمالي", "North Building Network Upgrade"), pmId: "ACC-PM1", active: true },
      { id: "PRJ-1002", name: bi("تمديد الألياف للمستودع", "Warehouse Fiber Extension"), pmId: "ACC-PM1", active: true },
      { id: "PRJ-1003", name: bi("تحديث غرفة الطاقة", "Power Room Refresh"), pmId: "ACC-PM2", active: true },
      { id: "PRJ-1004", name: bi("مراقبة البوابات", "Gate CCTV Rollout"), pmId: "ACC-PM2", active: true },
      { id: "PRJ-0990", name: bi("مشروع مؤرشف تجريبي", "Archived Demo Project"), pmId: "ACC-PM2", active: false },
    ],
    sites: [
      { id: "S1", name: bi("الموقع أ – المبنى الشمالي", "Site A – North Building") },
      { id: "S2", name: bi("الموقع ب – المستودع المركزي", "Site B – Central Warehouse") },
      { id: "S3", name: bi("الموقع ج – غرفة الطاقة", "Site C – Power Room") },
      { id: "S4", name: bi("الموقع د – البوابة الرئيسية", "Site D – Main Gate") },
    ],
    items: [
      { id: "I1", name: bi("كابل ألياف 12 شعيرة", "12-core fiber cable"), unit: bi("متر", "m"), onHand: 500 },
      { id: "I2", name: bi("موصلات SC", "SC connectors"), unit: bi("قطعة", "pcs"), onHand: 40 },
      { id: "I3", name: bi("كابل Cat6", "Cat6 cable"), unit: bi("متر", "m"), onHand: 300 },
      { id: "I4", name: bi("قواطع 32 أمبير", "32A breakers"), unit: bi("قطعة", "pcs"), onHand: 4 },
      { id: "I5", name: bi("كاميرا خارجية", "Outdoor camera"), unit: bi("قطعة", "pcs"), onHand: 6 },
    ],
    vehicles: [
      { id: "V1", name: bi("فان الخدمة 1", "Service Van 1"), plate: "DEMO-101", seats: 3, driverId: "D01", active: true },
      { id: "V2", name: bi("بيك أب 2", "Pickup 2"), plate: "DEMO-202", seats: 2, driverId: "D02", active: true },
      { id: "V3", name: bi("فان 3 (صيانة)", "Van 3 (maintenance)"), plate: "DEMO-303", seats: 3, driverId: null, active: false },
    ],
    requests: [],
    assignments: [],
    plans: {},
    emails: [],
    audit: [],
    settings: {
      tz: "Africa/Cairo",
      weekend: [5, 6],
      holidays: [{ date: "2026-12-03", name: "عطلة تجريبية / Demo holiday" }],
      workdayOverrides: [],
      requestDeadline: "12:30",
      reviewDeadline: "14:00",
      lockTime: "15:00",
      emailTime: "15:30",
      travelBufferMin: 45,
      recipients: [
        { id: "RCP-1", name: "Operations list (demo)", email: "ops-daily@example.com", list: "official", active: true },
        { id: "RCP-2", name: "Site leads (demo)", email: "site-leads@example.com", list: "official", active: true },
        { id: "RCP-3", name: "Department head (demo)", email: "dept-head@example.com", list: "escalation", active: true },
      ],
      simulateEmailFailure: false,
    },
    seq: 0,
  };
}

const rq = (p: Partial<RequestInput> & Pick<RequestInput, "projectId" | "siteId" | "workPackage" | "skillId" | "date" | "start" | "end">): RequestInput => ({
  headcount: 1,
  priority: "normal",
  priorityJustification: "",
  materials: [],
  tools: "",
  transport: false,
  permitRequired: false,
  dependencies: "",
  ...p,
});

function build(): State {
  let s = base();
  const as = (id: string) => {
    s = { ...s, currentAccountId: id };
  };
  const clock = (date: string, time: string) => run({ type: "setClock", live: false, now: at(date, time) });
  function run(a: Action) {
    const r = apply(s, a);
    if (!r.ok) throw new Error(`Seed action ${a.type} failed: ${r.msg?.en ?? ""}`);
    s = r.state;
  }
  const lastReq = () => s.requests.at(-1)?.id ?? "";
  const request = (pm: string, data: RequestInput, submit = true) => {
    as(pm);
    run({ type: "saveRequest", data });
    const id = lastReq();
    if (submit) run({ type: "submitRequest", id });
    return id;
  };
  const assign = (requestId: string, personId: string, vehicleId: string | null, start: string, end: string) => {
    as("ACC-MGR");
    run({ type: "assign", requestId, personId, vehicleId, start, end, overrideReason: "" });
  };

  // Plan for Thu 26 Nov: missed approval -> overdue locked -> escalation -> late change approved.
  const r1 = request("ACC-PM2", rq({ projectId: "PRJ-1003", siteId: "S3", workPackage: "فحص لوحات التوزيع / Distribution board inspection", skillId: "power", date: "2026-11-26", start: "09:00", end: "13:00", tools: "جهاز قياس عزل / Insulation tester" }));
  clock("2026-11-25", "13:10");
  assign(r1, "P05", null, "09:00", "13:00");
  clock("2026-11-25", "15:31");
  clock("2026-11-25", "16:10");
  as("ACC-MGR");
  run({ type: "openRevision", date: "2026-11-26", reason: "تأخر الاعتماد بسبب اجتماع طارئ / Approval missed due to an urgent meeting" });
  clock("2026-11-25", "16:25");
  run({ type: "approvePlan", date: "2026-11-26" });

  // Plan for Sun 29 Nov (prepared Thu 26): approved on time, official email simulated once.
  clock("2026-11-26", "09:30");
  const r2 = request("ACC-PM1", rq({ projectId: "PRJ-1001", siteId: "S1", workPackage: "تجهيز خزانة الطابق 2 / Floor 2 rack preparation", skillId: "network", headcount: 2, date: "2026-11-29", start: "08:00", end: "12:00", materials: [{ itemId: "I3", qty: 60 }], tools: "عدة تثبيت / Mounting kit", transport: true, permitRequired: true }));
  const r3 = request("ACC-PM1", rq({ projectId: "PRJ-1002", siteId: "S2", workPackage: "مسح مسار الألياف / Fiber route survey", skillId: "fiber", date: "2026-11-29", start: "12:30", end: "15:30", transport: true }));
  as("ACC-WH");
  run({ type: "setPermit", requestId: r2, status: "confirmed" });
  run({ type: "confirmMaterials", requestId: r2, value: true });
  run({ type: "confirmTools", requestId: r2, value: true });
  clock("2026-11-26", "13:40");
  assign(r2, "P01", "V1", "08:00", "12:00");
  assign(r2, "P04", "V1", "08:00", "12:00");
  assign(r3, "P03", "V2", "12:30", "15:30");
  clock("2026-11-26", "14:20");
  as("ACC-MGR");
  run({ type: "approvePlan", date: "2026-11-29" });
  clock("2026-11-26", "15:31");

  // Sun 29 Nov, planning day for Mon 30 Nov: open requests, a shortage, a pending permit.
  clock("2026-11-29", "07:50");
  as("ACC-ENG");
  run({ type: "ack", id: s.assignments.find((x) => x.date === "2026-11-29" && x.personId === "P01")?.id ?? "" });
  clock("2026-11-29", "08:40");
  const r4 = request("ACC-PM1", rq({ projectId: "PRJ-1001", siteId: "S1", workPackage: "تركيب مبدلات الطابق 3 / Floor 3 switch installation", skillId: "network", headcount: 2, date: "2026-11-30", start: "08:00", end: "12:00", priority: "high", priorityJustification: "موعد تسليم الطابق للمستخدمين / Floor handover date to users", materials: [{ itemId: "I3", qty: 120 }], tools: "مفكات معزولة، جهاز فحص كابلات / Insulated drivers, cable tester", transport: true, permitRequired: true, dependencies: "اكتمال تجهيز الخزانة / Rack preparation complete" }));
  request("ACC-PM1", rq({ projectId: "PRJ-1002", siteId: "S2", workPackage: "لحام ألياف المسار الرئيسي / Main route fiber splicing", skillId: "fiber", headcount: 2, date: "2026-11-30", start: "09:00", end: "14:00", materials: [{ itemId: "I1", qty: 300 }, { itemId: "I2", qty: 60 }], tools: "جهاز لحام ألياف / Fusion splicer", transport: true, permitRequired: true }));
  request("ACC-PM2", rq({ projectId: "PRJ-1003", siteId: "S3", workPackage: "استبدال القواطع / Breaker replacement", skillId: "power", date: "2026-11-30", start: "13:00", end: "16:00", priority: "critical", priorityJustification: "خطر انقطاع الطاقة عن غرفة الخوادم / Risk of power loss to the server room", materials: [{ itemId: "I4", qty: 2 }], tools: "عدة عزل / Lockout kit" }));
  request("ACC-PM2", rq({ projectId: "PRJ-1004", siteId: "S4", workPackage: "تثبيت كاميرات البوابة / Gate camera mounting", skillId: "cctv", headcount: 2, date: "2026-11-30", start: "10:00", end: "13:00", materials: [{ itemId: "I5", qty: 4 }], transport: true, permitRequired: true }), false);
  as("ACC-WH");
  run({ type: "setPermit", requestId: r4, status: "confirmed" });
  clock("2026-11-29", "10:15");
  assign(r4, "P01", "V1", "08:00", "12:00");
  clock("2026-11-29", "11:00");
  return { ...s, currentAccountId: "ACC-MGR", selectedDate: "2026-11-30" };
}

let cached: State | null = null;
/** Deterministic starting state; built lazily (never at module scope). */
export function getSeed(): State {
  cached ??= build();
  return JSON.parse(JSON.stringify(cached)) as State;
}