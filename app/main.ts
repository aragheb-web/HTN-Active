const BASE="https://inrelczdjfvfrwnxvmsd.supabase.co";
const PUBLIC_KEY="sb_publishable_t8HnfHakRPkcoJ7U1Y8azQ_9Elvkxap";

const root=document.getElementById("root")!, note=document.getElementById("notice")!;
let session:{access_token:string,expires_at?:number,expires_in?:number}|null=null;
let expiry=0, state:any=null, tab="overview", busy=false, generation=0;
const e=(v:unknown)=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const bi=(a:string,b:string)=>'<bdi dir="rtl">'+e(a)+'</bdi> | <bdi dir="ltr">'+e(b)+'</bdi>';
const nm=(v:any)=>v?bi(v.name_ar||"",v.name_en||""):"—";
const roles:Record<string,string>={owner:"مالك النظام | System owner",manager:"مدير الفريق | Team manager",pm:"مدير المشروع | Project manager",engineer:"مهندس | Engineer",technician:"فني | Technician",logistics:"اللوجستيات | Logistics",admin:"مسؤول النظام | Administrator",driver:"سائق | Driver"};
const statuses:Record<string,string>={draft:"مسودة | Draft",approved:"معتمدة | Approved",overdue_locked:"مغلقة دون اعتماد | Overdue / locked",revision:"مراجعة | Revision",awaiting_sender:"بانتظار إعداد المرسل | Awaiting sender",queued:"في قائمة الانتظار | Queued",sent:"تم الإرسال | Sent",failed:"فشل | Failed",delivery_unknown:"غير مؤكد | Unknown",official:"رسمي | Official",escalation:"تنبيه | Escalation",normal:"عادي | Normal",high:"عاجل | High",critical:"حرج | Critical"};
const status=(x:string)=>'<span class="status '+(x==="approved"?"ok":x==="overdue_locked"||x==="failed"?"bad":"warn")+'">'+e(statuses[x]||x)+'</span>';
function notify(msg:string,error=false){note.textContent=msg;note.className=error?"error":"";note.hidden=false;}
function clearNote(){note.hidden=true;note.textContent="";}
async function api(path:string,body?:unknown,token?:string,method="POST"){
 const headers:Record<string,string>={"apikey":PUBLIC_KEY,"Content-Type":"application/json"};
 if(token)headers.Authorization="Bearer "+token;
 const response=await fetch(BASE+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(20000)});
 let data:any=null;try{data=await response.json()}catch{}
 if(!response.ok)throw Object.assign(new Error(String(data?.message||data?.msg||data?.error_description||"Request failed")), {status:response.status});
 return data;
}
function logout(message?:string){generation++;const token=session?.access_token;session=null;expiry=0;state=null;busy=false;tab="overview";login();if(message)notify(message);if(token)void api("/auth/v1/logout",undefined,token).catch(()=>{});}
function login(){root.innerHTML='<section class="login"><div class="eyebrow">HTN NEXUS / AUTHENTICATION</div><h1>'+bi("تسجيل الدخول","Sign in")+'</h1><p class="muted">'+bi("استخدم بريد العمل وكلمة مرور حساب البرنامج المستقلة","Use your work email and separate application password")+'</p><form id="signin" autocomplete="on"><div><label for="email">'+bi("البريد الإلكتروني","Email address")+'</label><input type="email" id="email" name="email" autocomplete="username" required maxlength="254" placeholder="name@company.com" autocapitalize="none" spellcheck="false"></div><div><label for="password">'+bi("كلمة مرور البرنامج","Application password")+'</label><input type="password" id="password" name="password" autocomplete="current-password" required></div><button class="full" type="submit">'+bi("دخول آمن","Secure sign in")+'</button></form><div class="note muted">'+bi("الحسابات المصرح بها فقط. تواصل مع مسؤول النظام لتفعيل حسابك أو إعادة تعيين كلمة المرور.","Authorized accounts only. Contact your administrator for activation or password reset.")+'<p>'+bi("لا تستخدم كلمة مرور بريد الشركة هنا.","Do not use your company email password here.")+'</p><a href="../">'+bi("فتح المعاينة التجريبية","Open demo preview")+'</a></div></section>'}
async function load(day?:string){if(!session||Date.now()>=expiry){logout("انتهت الجلسة | Session expired");return;}const g=generation;
 const data=await api("/rest/v1/rpc/htn_state",{p_day:day||null},session.access_token);
 if(g!==generation)return;
 if(!data?.me?.id||!data?.day)throw Error("Invalid response");
 state=data;render();
}
async function signin(form:HTMLFormElement){if(busy)return;busy=true;clearNote();const button=form.querySelector("button")!;button.disabled=true;const d=new FormData(form);const g=++generation;
 try{const data=await api("/auth/v1/token?grant_type=password",{email:String(d.get("email")||"").trim().toLowerCase(),password:String(d.get("password")||"")});if(g!==generation)return;if(!data?.access_token)throw Error("Missing session");
 session={access_token:data.access_token};expiry=data.expires_at?data.expires_at*1000:Date.now()+Number(data.expires_in||3600)*1000;
 // An Auth session alone never grants NEXUS access. The database verifies the allowlist.
 await load();if(g===generation&&state)notify("تم تسجيل الدخول والتحقق من الصلاحية | Sign-in and authorization verified");
 }catch(err:any){if(g!==generation)return;const hadAuth=!!session;logout();notify(hadAuth?"الحساب ليس مصرحًا له أو تعذر التحقق من الصلاحية | Account not authorized or authorization check failed":"تعذر تسجيل الدخول. تحقق من تفعيل حساب البرنامج وكلمة المرور | Sign-in failed. Check account activation and password.",true);}
 finally{if(g===generation)busy=false;if(button.isConnected)button.disabled=false;}
}
// Accept Supabase invitation or recovery sessions without persisting tokens.
let setupEmail="";
function setupForm(kind:string,email:string){
 setupEmail=email;
 root.innerHTML='<section class="login"><div class="eyebrow">HTN NEXUS / ACCOUNT ACTIVATION</div><h1>'+bi(kind==="recovery"?"إعادة تعيين كلمة المرور":"تفعيل حسابك",kind==="recovery"?"Reset password":"Activate your account")+'</h1><p>'+bi("تأكد أن هذا هو بريدك الإلكتروني قبل المتابعة.","Make sure this is your own email before proceeding.")+'</p><p><strong>'+e(email)+'</strong></p><form id="setup-password"><div><label for="new-password">'+bi("كلمة مرور جديدة للبرنامج","New application password")+'</label><input type="password" id="new-password" name="password" autocomplete="new-password" required minlength="12" maxlength="128"></div><div><label for="confirm-password">'+bi("تأكيد كلمة المرور","Confirm password")+'</label><input type="password" id="confirm-password" name="confirm" autocomplete="new-password" required minlength="12" maxlength="128"></div><label class="check"><input type="checkbox" name="own" required>'+bi("هذا بريدي الإلكتروني","This is my own email address")+'</label><button type="submit" class="full">'+bi("حفظ كلمة المرور","Save password")+'</button><button type="button" class="secondary" data-action="signout">'+bi("إلغاء","Cancel")+'</button></form><p class="muted">'+bi("استخدم كلمة مرور مستقلة لا تقل عن 12 حرفًا. لا تستخدم كلمة مرور بريد العمل.","Use a separate password of at least 12 characters, not your work email password.")+'</p></section>';
}
async function start(){
 const url=new URL(location.href),h=new URLSearchParams(url.hash.slice(1)),kind=h.get("type")||url.searchParams.get("type"),token=h.get("access_token"),hash=url.searchParams.get("token_hash");
 if(!(token||hash||h.has("error")||h.has("error_code")||url.searchParams.has("error")||url.searchParams.has("error_code")||kind==="invite"||kind==="recovery")){login();return;}
 history.replaceState(null,"",url.pathname);
 if(!["invite","recovery"].includes(kind||"")||h.has("error")||url.searchParams.has("error")||(!token&&!hash)){
  login();notify("الرابط غير صالح أو منتهي. اطلب دعوة أو رابط استعادة جديدًا من مسؤول النظام | Invalid or expired link. Ask your administrator for a fresh link.",true);return;
 }
 busy=true;const g=++generation;
 try{
  let access=token;
  if(!access&&hash){const res=await api("/auth/v1/verify",{type:kind,token_hash:hash});access=res?.access_token;}
  if(!access||g!==generation)throw Error("No verified session");
  const u=await api("/auth/v1/user",undefined,access,"GET");
  if(!u?.id||!u?.email||!u?.email_confirmed_at||g!==generation)throw Error("Invalid identity");
  const st=await api("/rest/v1/rpc/htn_state",{p_day:null},access);
  if(!st?.me?.id||g!==generation)throw Error("Not authorized");
  session={access_token:access};expiry=Date.now()+Math.min(900,Number(h.get("expires_in"))||900)*1000;setupForm(kind!,u.email);
 }catch{if(g===generation){logout();notify("تعذر قبول الدعوة أو أن الحساب غير مصرح به. اطلب رابطًا جديدًا وتأكد من إضافة بريدك في موارد النظام | Invitation expired or account unauthorized. Ask for a fresh link and verify your resource registration.",true);}}
 finally{if(g===generation)busy=false;}
}
async function setupPassword(form:HTMLFormElement){
 if(busy||!session)return;
 const d=new FormData(form),p=String(d.get("password")||""),c=String(d.get("confirm")||"");
 if(p!==c||p.length<12||!d.has("own")){notify("تأكد من البريد وتطابق كلمتي المرور | Verify your email and matching passwords",true);return;}
 if(Date.now()>=expiry){logout("انتهت صلاحية الرابط | Link expired");return;}
 const g=generation;busy=true;clearNote();const b=form.querySelector("button")!;b.disabled=true;
 try{
  await api("/auth/v1/user",{password:p},session.access_token,"PUT");
  if(g!==generation)return;const email=setupEmail;setupEmail="";
  logout("تم حفظ كلمة المرور. سجل الدخول الآن | Password saved. Sign in now.");
  const el=document.getElementById("email") as HTMLInputElement|null;if(el)el.value=email;
 }catch{if(g===generation)notify("تعذر حفظ كلمة المرور. اختر كلمة قوية أو اطلب رابطًا جديدًا | Password update failed. Choose a strong password or request a new link.",true);}
 finally{if(g===generation)busy=false;if(b.isConnected)b.disabled=false;}
}
const btn=(ar:string,en:string,action:string,id="",cl="secondary")=>'<button type="button" class="'+cl+'" data-action="'+e(action)+'" data-id="'+e(id)+'">'+bi(ar,en)+'</button>';
const opt=(v:string,l:string)=>'<option value="'+e(v)+'">'+e(l)+'</option>';
const field=(ar:string,en:string,html:string,wide=false)=>'<div class="'+(wide?"wide":"")+'"><label>'+bi(ar,en)+'</label>'+html+'</div>';
const inp=(n:string,type="text",req=true)=>'<input name="'+e(n)+'" type="'+type+'" '+(req?"required":"")+' maxlength="250">';
const person=(id:string)=>state.people.find((v:any)=>v.id===id);
const project=(id:string)=>state.projects.find((v:any)=>v.id===id);
const vehicle=(id:string)=>state.vehicles.find((v:any)=>v.id===id);
const label=(v:any)=>v?(v.name_ar+" | "+v.name_en):"—";
const myRole=()=>String(state.me.role);
const isMgr=()=>["owner","manager"].includes(myRole());
const isAdmin=()=>["owner","admin"].includes(myRole());
const empty=()=>'<div class="empty">'+bi("لا توجد بيانات","No records yet")+'</div>';
const row=(content:string)=>'<div class="row">'+content+'</div>';
const check=(name:string,ar:string,en:string)=>'<label class="check"><input type="checkbox" name="'+name+'">'+bi(ar,en)+'</label>';
function panel(ar:string,en:string,html:string){return '<section class="panel"><h2>'+bi(ar,en)+'</h2>'+html+'</section>'}
function form(action:string,content:string,id=""){return '<form class="form" data-form="'+action+'" data-id="'+e(id)+'">'+content+'<div class="wide"><button type="submit">'+bi("حفظ | تنفيذ","Save / Apply")+'</button></div></form>'}
function cards(){return state.requests.map((r:any)=>{
 const aa=state.assignments.filter((a:any)=>a.request_id===r.id), prep=state.preparation.find((p:any)=>p.request_id===r.id);
 const canEdit=["draft","revision"].includes(state.plan.status);
 let html='<h3>'+nm(project(r.project_id))+'</h3><p>'+e(r.task)+'<br>'+e(r.site)+' · '+e(r.starts.slice(0,5))+'–'+e(r.ends.slice(0,5))+'</p><div class="chips">'+status(r.priority)+'<span class="status">'+bi("الفريق","Team")+' '+aa.length+'/'+r.headcount+'</span><span class="status">'+bi("التخصص","Skill")+' · '+e(r.skill)+'</span></div>';
 html+='<div class="muted">'+bi("الخامات","Materials")+': '+e(r.materials||"—")+' · '+bi("الأدوات","Tools")+': '+e(r.tools||"—")+'</div><div class="chips">'+(r.materials?'<span class="status '+(prep?.materials_ready?"ok":"warn")+'">'+bi("الخامات","Materials")+' · '+(prep?.materials_ready?bi("جاهزة","Ready"):bi("مطلوبة","Pending"))+'</span>':"")+(r.tools?'<span class="status '+(prep?.tools_ready?"ok":"warn")+'">'+bi("الأدوات","Tools")+' · '+(prep?.tools_ready?bi("جاهزة","Ready"):bi("مطلوبة","Pending"))+'</span>':"")+(r.permit?'<span class="status '+(prep?.permit_ready?"ok":"warn")+'">'+bi("التصريح","Permit")+' · '+(prep?.permit_ready?bi("جاهز","Ready"):bi("مطلوب","Pending"))+'</span>':"")+'</div>';
 html+=aa.map((a:any)=>row(nm(person(a.member_id))+' · '+e(vehicle(a.vehicle_id)?.plate||"—")+' '+(a.completed_at?bi("مكتمل","Completed"):a.ack_at?bi("مؤكد","Acknowledged"):bi("بانتظار التأكيد","Pending acknowledgement"))+
 (isMgr()&&canEdit?'<div class="actions">'+btn("إزالة","Remove","unassign",a.id)+'</div>':"")+
 (["engineer","technician"].includes(myRole())&&state.plan.status==="approved"?'<div class="actions">'+btn("تأكيد","Acknowledge","ack",a.id)+btn("إنهاء","Complete","complete",a.id)+btn("معوق","Blocker","blocker",a.id)+'</div>':""))).join("");
 if(isMgr()&&canEdit&&aa.length<r.headcount){const available=state.people.filter((m:any)=>m.active&&["engineer","technician"].includes(m.role)).sort((a:any,b:any)=>Number(b.skills.includes(r.skill))-Number(a.skills.includes(r.skill)));
 html+=form("allocate",field("الفرد","Person",'<select name="member_id" required><option value="">—</option>'+available.map((m:any)=>opt(m.id,label(m)+(m.skills.includes(r.skill)?" ★":""))).join("")+'</select>')+field("السيارة","Vehicle",'<select name="vehicle_id">'+opt("","بدون | None")+state.vehicles.filter((v:any)=>v.active).map((v:any)=>opt(v.id,v.plate+" · "+v.name)).join("")+'</select>')+field("سبب استثناء التخصص","Skill override reason",inp("reason","text",false),true),r.id);}
 if(isMgr()||myRole()==="logistics"){html+='<div class="actions">'+(r.materials?btn("الخامات جاهزة","Materials ready","materials_ready",r.id):"")+(r.tools?btn("الأدوات جاهزة","Tools ready","tools_ready",r.id):"")+(r.permit?btn("التصريح جاهز","Permit ready","permit_ready",r.id):"")+'</div>';}
 if(canEdit&&(isMgr()||myRole()==="pm")&&aa.length===0)html+='<div class="actions">'+btn("إلغاء الطلب","Cancel request","cancel_request",r.id,"danger")+'</div>';
 return '<section class="panel">'+html+'</section>'
 }).join("")||empty()}
function render(){if(!state)return;const mgr=isMgr(),adm=isAdmin();const tabs=[["overview","الرئيسية","Overview"],["plan","الخطة والتكليفات","Plan & assignments"]];if(myRole()==="pm")tabs.push(["request","طلب مشروع","Project request"]);if(mgr||adm)tabs.push(["directory","الموارد","Resources"]);if(mgr||adm)tabs.push(["audit","السجل والبريد","Audit & email"]);if(!tabs.some(t=>t[0]===tab))tab="overview";
 let out='<div class="shell"><div class="top"><div><div class="eyebrow">HTN NEXUS / LIVE DATABASE</div><h1>'+nm(state.me)+'</h1><span class="muted">'+e(roles[myRole()]||myRole())+'</span></div><div class="controls"><label for="day">'+bi("يوم العمل","Work date")+'</label><input id="day" type="date" value="'+e(state.day)+'">'+btn("تحديث","Refresh","refresh")+btn("خروج","Sign out","signout")+'</div></div><nav>'+tabs.map(([id,ar,en])=>'<button data-tab="'+id+'" class="'+(id===tab?"active":"")+'">'+bi(ar,en)+'</button>').join("")+'</nav><div class="notice-inline">'+bi("نسخة تشغيل أولي ببيانات حقيقية. إرسال البريد التلقائي غير مفعّل حتى اختبار المرسل والجدولة.","Live-data pilot. Automatic email delivery is disabled pending sender and scheduler verification.")+'</div>';
 if(tab==="overview"){const stat=(ar:string,en:string,v:any)=>'<div class="stat"><span>'+bi(ar,en)+'</span><strong>'+e(v)+'</strong></div>';
 out+='<div class="stats">'+stat("الطلبات","Requests",state.requests.length)+stat("التكليفات","Assignments",state.assignments.length)+stat("الموارد الظاهرة","Visible people",state.people.length)+stat("إصدار الخطة","Plan version",state.plan.version||0)+'</div>';
 out+=panel("الخطة اليومية","Daily plan",status(state.plan.status)+'<div class="chips"><span class="status">'+bi("الإغلاق","Lock")+' 15:00 Cairo</span><span class="status">'+bi("البريد","Email")+' 15:30 Cairo</span></div><p class="muted">'+bi("الوقت من قاعدة البيانات","Server time")+': '+e(new Date(state.server_now).toLocaleString("en-GB",{timeZone:"Africa/Cairo"}))+'</p>');}
 if(tab==="plan"||tab==="overview"){if(mgr)out+=panel("الاعتماد","Approval",status(state.plan.status)+'<div class="actions">'+btn("اعتماد","Approve plan","approve",state.day,"")+btn("فتح مراجعة","Open revision","open_revision",state.day)+'</div>');out+=cards();}
 if(tab==="request"&&myRole()==="pm"){out+=panel("طلب جديد","New request",form("request",field("المشروع","Project",'<select name="project_id" required><option value="">—</option>'+state.projects.filter((p:any)=>p.active&&p.pm_id===state.me.id).map((p:any)=>opt(p.id,label(p))).join("")+'</select>')+field("الموقع","Site",inp("site"))+field("المهمة","Task",'<textarea name="task" maxlength="1000" required></textarea>',true)+field("التخصص","Skill",inp("skill"))+field("عدد الفريق","Headcount",'<input type="number" name="headcount" min="1" max="50" value="1" required>')+field("البداية","Start",'<input type="time" name="starts" value="08:00" required>')+field("النهاية","End",'<input type="time" name="ends" value="13:00" required>')+field("الأولوية","Priority",'<select name="priority">'+["normal","high","critical"].map(k=>opt(k,statuses[k])).join("")+'</select>')+field("سبب الأولوية","Priority reason",inp("priority_reason","text",false))+field("الخامات والكميات","Materials & quantities",'<textarea name="materials"></textarea>',true)+field("الأدوات","Tools",inp("tools","text",false),true)+check("transport","مركبة مطلوبة","Vehicle required")+check("permit","تصريح دخول","Permit required")));}
 if(tab==="directory"&&(mgr||adm)){
 if(adm)out+=panel("إضافة عضو مصرح له","Authorize team member",form("add_member",field("البريد الإلكتروني","Email",inp("email","email"))+field("الاسم العربي","Arabic name",inp("name_ar"))+field("الاسم الإنجليزي","English name",inp("name_en"))+field("الصلاحية","Role",'<select name="role">'+Object.keys(roles).filter(k=>k!=="owner").map(k=>opt(k,roles[k])).join("")+'</select>')+field("التخصصات بفاصلة","Comma-separated skills",inp("skills","text",false),true))+'<p class="muted">'+bi("إضافة العضو هنا تمنحه إذن التطبيق فقط؛ يجب إنشاء حساب Auth مستقل لدى مسؤول النظام.","This authorizes the member in the application; the administrator must separately provision an Auth account.")+'</p>');
 out+=panel("الفريق","Team",state.people.map((m:any)=>row(nm(m)+' · '+e(roles[m.role]||m.role)+' · '+e((m.skills||[]).join(", "))+' · '+(m.active?bi("نشط","Active"):bi("غير نشط","Inactive"))+(adm&&m.role!=="owner"&&m.id!==state.me.id?'<div class="actions">'+btn(m.active?"إيقاف":"تفعيل",m.active?"Deactivate":"Activate","toggle_member",m.id)+'</div>':""))).join("")||empty());
 out+=panel("إضافة مشروع","Add project",form("add_project",field("الكود","Code",inp("code"))+field("الاسم العربي","Arabic name",inp("name_ar"))+field("الاسم الإنجليزي","English name",inp("name_en"))+field("مدير المشروع","Project manager",'<select name="pm_id" required><option value="">—</option>'+state.people.filter((m:any)=>m.active&&m.role==="pm").map((m:any)=>opt(m.id,label(m))).join("")+'</select>'))+state.projects.map((p:any)=>row(e(p.code)+' · '+nm(p))).join(""));
 out+=panel("إضافة سيارة","Add vehicle",form("add_vehicle",field("رقم السيارة","Plate",inp("plate"))+field("الاسم","Name",inp("name"))+field("السعة","Capacity",'<input type="number" name="seats" min="1" max="40" required>')+field("السائق","Driver",'<select name="driver_id">'+opt("","بدون | None")+state.people.filter((m:any)=>m.active&&m.role==="driver").map((m:any)=>opt(m.id,label(m))).join("")+'</select>'))+state.vehicles.map((v:any)=>row(e(v.plate)+' · '+e(v.name)+' · '+e(v.seats))).join(""));
 out+=panel("تسجيل غياب","Record absence",form("add_absence",field("العضو","Member",'<select name="member_id" required><option value="">—</option>'+state.people.filter((m:any)=>m.active).map((m:any)=>opt(m.id,label(m))).join("")+'</select>')+field("من","From",inp("first_day","date"))+field("إلى","To",inp("last_day","date")))+state.absences.map((a:any)=>row(nm(person(a.member_id))+' · '+e(a.first_day)+' – '+e(a.last_day))).join(""));
 }
 if(tab==="audit"&&(mgr||adm)){out+=panel("سجل العمليات","Audit trail",state.audit.map((a:any)=>row(e(new Date(a.happened_at).toLocaleString("en-GB",{timeZone:"Africa/Cairo"}))+' · '+e(a.action)+' · '+nm(person(a.actor)))).join("")||empty());out+=panel("البريد الرسمي","Official mail",'<p class="muted">'+bi("هذه قائمة تجهيز فقط. لا يوجد إرسال خارجي مفعل.","Outbox only. External delivery is not enabled.")+'</p>'+ (state.mail.map((m:any)=>row(status(m.kind)+' · '+status(m.status)+' · v'+e(m.version))).join("")||empty()));}
 root.innerHTML=out+'</div>';
}
async function act(action:string,data:any){if(busy||!session)return;busy=true;clearNote();const g=generation;
 root.querySelectorAll("button,input,select,textarea").forEach((el:any)=>el.disabled=true);
 try{if(Date.now()>=expiry){logout("انتهت الجلسة | Session expired");return;}await api("/rest/v1/rpc/htn_action",{p_action:action,p_data:data},session.access_token);if(g!==generation)return;await load(state?.day);if(g===generation)notify("تم الحفظ في قاعدة البيانات | Saved to shared database");}
 catch(err:any){if(g!==generation)return;if(err.status===401){logout("انتهت الجلسة | Session expired");return;}notify("تعذر تنفيذ الإجراء | Action rejected: "+String(err.message||"Request failed").slice(0,250),true);}
 finally{if(g===generation){busy=false;root.querySelectorAll("button,input,select,textarea").forEach((el:any)=>el.disabled=false);}}
}
document.addEventListener("submit",async ev=>{ev.preventDefault();const f=ev.target as HTMLFormElement;if(f.id==="setup-password"){await setupPassword(f);return;}if(f.id==="signin"){await signin(f);return;}if(!f.dataset.form||!state)return;const d=new FormData(f),a=f.dataset.form,p:any=Object.fromEntries(d.entries());if(a==="request"){p.day=state.day;p.headcount=Number(p.headcount);p.transport=d.has("transport");p.permit=d.has("permit");}if(a==="add_member")p.skills=String(p.skills||"").split(",").map((v:string)=>v.trim()).filter(Boolean);if(a==="add_vehicle")p.seats=Number(p.seats);if(a==="allocate")p.request_id=f.dataset.id;await act(a,p);});
document.addEventListener("click",async ev=>{const b=(ev.target as HTMLElement).closest("button");if(!b)return;if(b.dataset.tab&&state&&!busy){tab=b.dataset.tab;render();return;}const a=b.dataset.action,id=b.dataset.id||"";if(a==="signout"){logout("تم تسجيل الخروج | Signed out");return;}if(!a||!state||busy)return;if(a==="refresh"){clearNote();try{await load(state.day)}catch{notify("تعذر التحديث | Refresh failed",true)}return;}
 if(a==="approve"){if(confirm("اعتماد الخطة رسميًا؟ | Approve this plan?"))await act(a,{day:id});}
 else if(a==="open_revision"){const reason=prompt("سبب المراجعة | Revision reason")?.trim();if(reason)await act(a,{day:id,reason});}
 else if(a==="complete"||a==="blocker"){const n=prompt("أدخل الملاحظة | Enter note")?.trim();if(n)await act(a,{id,note:n});}
 else if(a==="unassign"||a==="ack")await act(a,{id});
 else if(a==="cancel_request"){if(confirm("إلغاء الطلب؟ | Cancel request?"))await act(a,{request_id:id});}
 else if(["materials_ready","tools_ready","permit_ready"].includes(a))await act("prepare",{request_id:id,[a]:true});
 else if(a==="toggle_member"){const m=person(id);if(m&&confirm("تغيير حالة العضو؟ | Change member status?"))await act("set_member_active",{id,active:!m.active});}
});
document.addEventListener("change",async ev=>{const el=ev.target as HTMLInputElement;if(el.id==="day"&&el.value&&!busy&&state){try{await load(el.value)}catch{notify("تعذر تحميل اليوم | Unable to load date",true)}}});
window.setInterval(()=>{if(session&&Date.now()>=expiry)logout("انتهت الجلسة | Session expired");},30000);
void start();
