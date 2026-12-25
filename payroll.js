"use strict";
// Payroll Center. Uses the existing HR session, UI helpers, and Supabase client.
let payRuns = [], payEntries = [], payAudit = [], paySelected = "", payGeneration = 0;
const payMoney = n => Number(n || 0).toLocaleString("en-US",{style:"currency",currency:"USD"});
const payDate = d => d ? new Date(d+"T12:00:00").toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}) : "—";
const payHours = n => Number(n || 0).toLocaleString("en-US",{maximumFractionDigits:2});
// Match PostgreSQL numeric rounding by working in integer hundredths.
function payAmounts(p){
 const hundred=k=>{const n=Number(p[k]||0); return BigInt(Number.isFinite(n)?Math.round(Math.max(0,Math.min(n,9999999999.99))*100):0);};
 const gross=(hundred("regular_hours")*hundred("hourly_rate")+hundred("overtime_hours")*hundred("overtime_rate")+50n)/100n+hundred("salary_amount")+hundred("bonus");
 const deductions=hundred("withholding")+hundred("deductions");
 return {gross:Number(gross)/100,deductions:Number(deductions)/100,net:Number(gross-deductions)/100};
}
const payCurrent = () => payRuns.find(r=>r.id===paySelected);
const payHires = () => apps.filter(a=>a.stage==="Hired").sort((a,b)=>String(a.profile.name).localeCompare(b.profile.name));
const payTotals = () => payEntries.reduce((s,e)=>({
 gross:s.gross+Math.round(Number(e.gross)*100),
 net:s.net+Math.round(Number(e.net)*100),
 deductions:s.deductions+Math.round(Number(e.withholding)*100)+Math.round(Number(e.deductions)*100),
 hours:s.hours+Number(e.regular_hours)+Number(e.overtime_hours)
}),{gross:0,net:0,deductions:0,hours:0});
const payStatus = s => tag(s,s==="Recorded paid"?1:s==="Approved"?2:3);
const payEnabledBtn = (name,action,id="",cls="",enabled=true)=> enabled?btn(name,action,id,cls):btn(name,action,id,cls).replace("<button","<button disabled");
const payMetric = (title,value,sub,ico) => `<div class="metric paymetric"><div class="split"><span>${esc(title)}</span>${icon(ico)}</div><strong>${esc(value)}</strong><small>${esc(sub)}</small></div>`;

async function payRead(table,period) {
 let rows=[];
 for(let i=0;;i+=500){
  let query=db.from("hr_"+table).select("*").order("created",{ascending:false}).order("id");
  if(period) query=query.eq("period_id",period);
  const batch=await get(query.range(i,i+499));
  rows.push(...batch);
  if(batch.length<500) return rows;
 }
}
async function payrollView(){
 const el=$("#view");
 if(!staff()||page!=="Payroll Center") return;
 const generation=++payGeneration;
 payRuns=[]; payEntries=[]; payAudit=[];
 el.innerHTML='<section><p role="status">Loading payroll register…</p></section>';
 try{
  const runs=await payRead("payroll_periods");
  if(generation!==payGeneration||!staff()||page!=="Payroll Center"||el!==$("#view")) return;
  payRuns=runs.sort((a,b)=>b.start_date.localeCompare(a.start_date));
  if(!payCurrent()) paySelected=payRuns[0]?.id||"";
  const period=paySelected;
  const [entries,audit]=period?await Promise.all([payRead("payroll_entries",period),payRead("payroll_audit",period)]):[[],[]];
  if(generation!==payGeneration||!staff()||page!=="Payroll Center"||el!==$("#view")) return;
  payEntries=entries.sort((a,b)=>a.employee_name.localeCompare(b.employee_name)); payAudit=audit;
  payrollRender(el);
 }catch(e){
  if(generation!==payGeneration||!staff()||page!=="Payroll Center"||el!==$("#view")) return;
  payRuns=[]; payEntries=[]; payAudit=[];
  el.innerHTML=`<section><h2>Payroll Center unavailable</h2><p>${esc(e.message)}</p><p>Run INSTALL-PAYROLL.sql in your Supabase project and verify your HR access.</p>${btn("Retry","PayRefresh")}</section>`;
 }
}
function payrollRender(el=$("#view")){
 const r=payCurrent(), t=payTotals(), missing=payHires().filter(a=>!payEntries.some(e=>e.employee_app===a.id));
 if(!r){
  el.innerHTML=`<div class="pay-intro"><div><p>Prepare, review and record employee payroll in one place.</p><small>Private to HR Managers and administrators.</small></div>${btn(icon("plus")+" New pay period","PayNew","","primary")}</div>
  <div class="stats">${payMetric("Gross earnings","$0.00","No selected period","line-chart")}${payMetric("Net payroll","$0.00","After deductions","wallet")}${payMetric("Employees","0","Included in register","group")}${payMetric("Budget","—","Set an earnings budget","clipboard")}</div>
  <section class="pay-empty"><span class="pay-empty-icon">${icon("wallet")}</span><h2>Create your first pay period</h2><p>Choose the period start, end, pay date, and optional gross earnings budget. Add earnings for employees already hired through HR.</p>${btn(icon("plus")+" Create pay period","PayNew","","primary")}</section>
  <p class="pay-note">Payroll Center records payroll only. It does not calculate tax obligations or send payments.</p>`;
  return;
 }
 const budget=Number(r.budget), gross=t.gross/100, remaining=budget-gross, pct=budget?Math.round(gross/budget*100):0, draft=r.status==="Draft";
 const actions=draft?payEnabledBtn("Review & approve","PayApprove","","primary",payEntries.length>0):r.status==="Approved"?btn("Record external payment","PayPaid","","primary"):"";
 const rows=payEntries.map(e=>`<tr><td><div class="pay-person"><span class="avatar">${esc(e.employee_name.split(/\s+/).map(s=>s[0]).join("").slice(0,2).toUpperCase())}</span><div><b>${esc(e.employee_name)}</b><small>${esc(e.department)}</small></div></div></td><td>${esc(e.compensation)}</td><td class="pay-num">${e.compensation==="Salary"?"—":payHours(e.regular_hours)}</td><td class="pay-num">${payHours(e.overtime_hours)}</td><td class="pay-num">${payMoney(e.gross)}</td><td class="pay-num">${payMoney(Number(e.withholding)+Number(e.deductions))}</td><td class="pay-num pay-net">${payMoney(e.net)}</td><td>${btn(draft?"Edit":"View","PayEntry",e.id)}</td></tr>`).join("");
 el.innerHTML=`<div class="pay-intro"><div><p>Prepare, review and record employee payroll.</p><small>Private to HR Managers and administrators · USD</small></div><div class="row">${btn("Export CSV","PayExport")}${btn(icon("plus")+" New pay period","PayNew","","primary")}</div></div>
 <section class="pay-period"><div class="pay-period-top"><div><small class="pay-label">Active pay period</small><label class="pay-period-select"><select id="payPeriod" aria-label="Select pay period">${payRuns.map(x=>`<option value="${esc(x.id)}" ${x.id===r.id?"selected":""}>${payDate(x.start_date)} – ${payDate(x.end_date)} · ${esc(x.status)}</option>`).join("")}</select></label><div class="row pay-period-meta">${payStatus(r.status)}<small>Pay date: <b>${payDate(r.pay_date)}</b></small></div></div><div class="row">${draft?btn("Edit period","PayEdit"):r.status==="Approved"?btn("Reopen draft","PayReopen"):""}${actions}</div></div>
 <div class="pay-steps" aria-label="Payroll workflow">${["Prepare","Approve","Record payment"].map((s,i)=>{const index=["Draft","Approved","Recorded paid"].indexOf(r.status);return `<div class="pay-step ${i<index||(index===2&&i===2)?"complete":i===index?"current":""}"><span>${i<index||(index===2&&i===2)?"✓":i+1}</span>${s}</div>`;}).join("")}</div>
 ${r.payment_reference?`<p class="pay-reference">External reference: <b>${esc(r.payment_reference)}</b></p>`:""}</section>
 <div class="stats">${payMetric("Gross earnings",payMoney(gross),payHours(t.hours)+" entered hours","line-chart")}${payMetric("Net payroll",payMoney(t.net/100),payMoney(t.deductions/100)+" total deductions","wallet")}${payMetric("Employees",String(payEntries.length),"Included in this pay period","group")}${payMetric("Gross budget",budget?payMoney(budget):"Not set",budget?payMoney(Math.abs(remaining))+(remaining<0?" over budget":" remaining"):"Optional spending target","clipboard")}</div>
 <div class="pay-columns"><section class="pay-budget"><div class="split"><h2>Payroll budget</h2>${tag(budget?(remaining<0?"Over budget":"Within budget"):"Not set",!budget?0:remaining<0?3:1)}</div><div class="split"><b>${payMoney(gross)}</b><small>${budget?payMoney(budget):"No target"}</small></div><div class="bar"><i class="${remaining<0&&budget?"pay-over":""}" style="width:${Math.max(0,Math.min(100,pct))}%"></i></div><p>${budget?pct+"% of gross earnings budget used":"Edit the draft period to set a budget."}</p></section>
 <section><div class="split"><h2>Employee coverage</h2>${tag(missing.length?missing.length+" not included":"All included",missing.length?3:1)}</div><p>${missing.length?esc(missing.slice(0,3).map(a=>a.profile.name).join(", "))+(missing.length>3?" and "+(missing.length-3)+" more":"")+" not in this period. Only add staff who should be paid for this period.":"Every currently hired employee is included in this period."}</p><small>Confirm time records and deductions before approval.</small></section></div>
 <section class="pay-register"><div class="split"><div><h2>Employee earnings register</h2><small>${payEntries.length} employee${payEntries.length===1?"":"s"} · ${r.status==="Draft"?"Editable draft":"Locked register"}</small></div>${draft?payEnabledBtn(icon("plus")+" Add earnings","PayEntry","","primary",missing.length>0):""}</div>
 ${rows?`<div class="pay-table-scroll"><table class="pay-table"><thead><tr><th>Employee</th><th>Pay type</th><th>Reg. hrs</th><th>OT hrs</th><th>Gross pay</th><th>Deductions</th><th>Net pay</th><th><span class="pay-sr">Action</span></th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th colspan="4">Period total</th><td class="pay-num">${payMoney(gross)}</td><td class="pay-num">${payMoney(t.deductions/100)}</td><td class="pay-num pay-net">${payMoney(t.net/100)}</td><td></td></tr></tfoot></table></div>`:`<p class="empty">${payHires().length?"No earnings have been entered yet. Select Add earnings to begin.":"No hired employees found. Hire employees through the HR portal first."}</p>`}</section>
 <section><div class="split"><h2>Payroll activity</h2><small>Most recent first</small></div>${payAudit.length?payAudit.slice(0,12).map(a=>`<div class="line split"><div><b>${esc(a.action)}</b><small>HR user ${esc(short(a.actor))}${a.employee_app?" · Employee "+esc(short(a.employee_app)):""}</small></div><small>${when(a.created)}</small></div>`).join(""):empty("No activity yet.")}${payAudit.length>12?`<details><summary>Show earlier activity (${payAudit.length-12})</summary>${payAudit.slice(12).map(a=>`<div class="line split"><div><b>${esc(a.action)}</b><small>HR user ${esc(short(a.actor))}${a.employee_app?" · Employee "+esc(short(a.employee_app)):""}</small></div><small>${when(a.created)}</small></div>`).join("")}</details>`:""}</section>
 <p class="pay-note">Internal payroll register only. Enter verified pay, overtime and deductions from your approved time records or payroll provider. Approval locks this register; recording payment does not move money.</p>`;
 $("#payPeriod").onchange=e=>{paySelected=e.target.value;payrollView();};
}

const payNumField=(key,label,val=0,limit=99999999.99)=>`<label data-pay-field="${key}">${esc(label)}<input type="number" name="${key}" min="0" max="${limit}" step="0.01" value="${esc(val??0)}" required></label>`;
function payPeriodForm(edit){
 const r=edit?payCurrent():null;
 pop(edit?"Edit pay period":"Create pay period",form(edit?"PayPeriodEdit":"PayPeriodCreate",r?.id||"",
  '<p class="wide">Enter the pay period dates and optional gross earnings budget.</p>'+
  field("start_date","Period start","date",true,r?.start_date||"")+field("end_date","Period end","date",true,r?.end_date||"")+
  field("pay_date","Pay date","date",true,r?.pay_date||"")+payNumField("budget","Gross payroll budget (0 = no target)",r?.budget||0,9999999999.99),
  edit?"Save period":"Create pay period"));
}
function payEntryForm(id){
 const r=payCurrent(), e=payEntries.find(x=>x.id===id);
 if(!r||(!e&&r.status!=="Draft")) return;
 if(r.status!=="Draft"){
  const fields=[["Pay type",e.compensation],["Regular hours",payHours(e.regular_hours)],["Hourly rate",payMoney(e.hourly_rate)],["Overtime hours",payHours(e.overtime_hours)],["Overtime rate",payMoney(e.overtime_rate)],["Salary for period",payMoney(e.salary_amount)],["Bonus / other earnings",payMoney(e.bonus)],["Withholding",payMoney(e.withholding)],["Other deductions",payMoney(e.deductions)],["Gross pay",payMoney(e.gross)],["Net pay",payMoney(e.net)]];
  pop(e.employee_name,`<p>${esc(e.department)} · ${esc(r.status)}</p><div class="pay-detail">${fields.map(([k,v])=>`<div><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div><p class="pre">${esc(e.notes)}</p>`);
  return;
 }
 const available=payHires().filter(a=>!payEntries.some(x=>x.employee_app===a.id));
 if(!e&&!available.length) return toast("No additional hired employees available.");
 const employeeSelect=e?`<p class="wide"><b>${esc(e.employee_name)}</b><br>${esc(e.department)}</p><input type="hidden" name="employee_app" value="${esc(e.employee_app)}">`:
  `<label class="wide">Employee<select name="employee_app" required><option value="">Choose employee</option>${available.map(a=>`<option value="${esc(a.id)}">${esc(a.profile.name)} · ${esc(job(a.job)?.department||"Unknown")} · ${short(a.id)}</option>`).join("")}</select></label>`;
 pop(e?"Edit earnings":"Add employee earnings",form("PayEntrySave",e?.id||"",
 employeeSelect+field("compensation","Pay type",["Hourly","Salary"],true,e?.compensation||"Hourly")+
 '<div></div>'+
 payNumField("regular_hours","Regular hours",e?.regular_hours,99999.99)+payNumField("hourly_rate","Hourly rate ($)",e?.hourly_rate)+
 payNumField("salary_amount","Salary for this pay period ($)",e?.salary_amount,9999999999.99)+
 payNumField("overtime_hours","Approved overtime hours",e?.overtime_hours,99999.99)+payNumField("overtime_rate","Approved overtime rate ($/hr)",e?.overtime_rate)+
 payNumField("bonus","Bonus / other earnings ($)",e?.bonus,9999999999.99)+payNumField("withholding","Verified tax withholding ($)",e?.withholding,9999999999.99)+payNumField("deductions","Other verified deductions ($)",e?.deductions,9999999999.99)+
 `<label class="wide">Internal notes (optional)<textarea name="notes" maxlength="500" placeholder="Do not enter banking or government ID information.">${esc(e?.notes||"")}</textarea></label><div class="wide pay-calc" id="payCalculation" aria-live="polite"></div>`,"Save earnings")+
 (e?btn("Remove earnings","PayRemove",e.id,"danger"):""));
 payCalcUpdate();
}
function payCalcUpdate(){
 const formEl=modal.querySelector('[data-cmd="PayEntrySave"]');
 if(!formEl)return;
 const salaried=formEl.elements.compensation.value==="Salary";
 for(const key of ["regular_hours","hourly_rate","salary_amount"]){
  const hidden=key==="salary_amount"?!salaried:salaried;
  const control=formEl.elements[key];
  control.closest("label").hidden=hidden;
  control.disabled=hidden;
 }
 const {gross,deductions:deduct,net}=payAmounts(Object.fromEntries(new FormData(formEl)));
 $("#payCalculation").innerHTML=`<div><small>Gross pay</small><b>${payMoney(gross)}</b></div><div><small>Total deductions</small><b>${payMoney(deduct)}</b></div><div><small>Net pay</small><b class="${net<0?"error":"pay-net"}">${payMoney(net)}</b></div>`;
}
document.addEventListener("input",e=>{if(e.target.closest('[data-cmd="PayEntrySave"]'))payCalcUpdate();});
document.addEventListener("change",e=>{if(e.target.closest('[data-cmd="PayEntrySave"]'))payCalcUpdate();});

function payCsvText(v){
 // Prevent spreadsheet formulas in untrusted text.
 const s=String(v??"");
 return '"'+(/^[\s]*[=+\-@]|^[\t\r\n]/.test(s)?"'":"")+s.replace(/"/g,'""')+'"';
}
function payExport(){
 const r=payCurrent();
 if(!r||!staff())return;
 const columns=["Period start","Period end","Pay date","Status","Employee ID","Employee","Department","Pay type","Regular hours","Hourly rate","OT hours","OT rate","Period salary","Bonus","Gross","Withholding","Other deductions","Net"];
 const rows=payEntries.map(e=>[r.start_date,r.end_date,r.pay_date,r.status,e.employee_app,e.employee_name,e.department,e.compensation,e.regular_hours,e.hourly_rate,e.overtime_hours,e.overtime_rate,e.salary_amount,e.bonus,e.gross,e.withholding,e.deductions,e.net]);
 const csv=[columns,...rows].map(x=>x.map(payCsvText).join(",")).join("\r\n");
 const url=URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
 const a=document.createElement("a");a.href=url;a.download=`MetLabs-Payroll-${r.start_date}-${r.end_date}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function payrollAction(c,id){
 if(!staff()||page!=="Payroll Center"||busy)return;
 const r=payCurrent();
 if(c==="PayNew")return payPeriodForm(false);
 if(c==="PayRefresh")return payrollView();
 if(!r)return;
 if(c==="PayEdit"&&r.status==="Draft")return payPeriodForm(true);
 if(c==="PayEntry")return payEntryForm(id);
 if(c==="PayExport")return payExport();
 if(c==="PayRemove"&&r.status==="Draft"){
  if(confirm("Remove this earnings record from the draft period?"))return submit("PayEntryRemove",id);
 }else if(c==="PayApprove"&&r.status==="Draft"){
  const t=payTotals();
  pop("Review and approve payroll",form("PayApproveSubmit",r.id,`<p class="wide">${payEntries.length} employee(s) · Gross <b>${payMoney(t.gross/100)}</b> · Net <b>${payMoney(t.net/100)}</b></p><label class="wide"><span><input type="checkbox" required> I have reviewed hours, earnings, deductions, employee coverage and the payroll budget.</span></label><p class="wide">Approval locks this payroll period. No funds will be sent.</p>`,"Approve period"));
 }else if(c==="PayReopen"&&r.status==="Approved"){
  if(confirm("Reopen the approved period as a draft? This will be logged."))return submit("PayReopenSubmit",r.id);
 }else if(c==="PayPaid"&&r.status==="Approved"){
  pop("Record external payment",form("PayPaidSubmit",r.id,`<p class="wide">Only record payment after the payroll has been paid through your external provider. This action permanently locks the period in this portal.</p><label class="wide">Payment / batch reference<input name="reference" maxlength="160" required placeholder="External batch identifier (not account details)"></label><label class="wide"><span><input type="checkbox" required> I confirm the payment has already been made externally.</span></label>`,"Record payment"));
 }
}
async function payrollSubmit(c,id,p){
 if(!staff()||page!=="Payroll Center") throw Error("Payroll access required.");
 const r=payCurrent(), actions={PayPeriodCreate:"create",PayPeriodEdit:"edit",PayEntrySave:"save_entry",PayEntryRemove:"remove_entry",PayApproveSubmit:"approve",PayReopenSubmit:"reopen",PayPaidSubmit:"record_paid"};
 const cmd=actions[c];
 if(!cmd)throw Error("Unknown payroll operation.");
 if(cmd!=="create"&&!r)throw Error("Select a payroll period.");
 if(cmd==="create"||cmd==="edit"){
  if(p.start_date>p.end_date||p.pay_date<p.end_date)throw Error("Period end must be on or after start, and pay date on or after period end.");
  if(payRuns.some(x=>x.start_date===p.start_date&&x.end_date===p.end_date&&x.id!==id))throw Error("A payroll period with those dates already exists.");
 }
 if(cmd==="save_entry"){
  if(p.compensation==="Salary"){p.regular_hours="0";p.hourly_rate="0";}else p.salary_amount="0";
  const n=k=>Number(p[k]);
  if(n("regular_hours")>0&&n("hourly_rate")<=0)throw Error("Enter a verified hourly rate.");
  if(n("overtime_hours")>0&&n("overtime_rate")<=0)throw Error("Enter a verified overtime rate.");
  if(payAmounts(p).net<0)throw Error("Deductions cannot exceed gross earnings.");
 }
 if(cmd==="record_paid"&&!p.reference?.trim())throw Error("Enter the external batch reference.");
 const result=await get(db.rpc("hr_payroll_change",{p_action:cmd,p_period:cmd==="create"?null:r.id,p_entry:cmd==="save_entry"||cmd==="remove_entry"?id||null:null,p_data:p}));
 paySelected=result;
 modal.close(); modal.replaceChildren();
 await payrollView(); toast(cmd==="record_paid"?"External payment recorded":"Payroll register updated");
}
