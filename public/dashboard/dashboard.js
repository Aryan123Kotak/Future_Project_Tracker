/* ============================================================
   dashboard.js — projection engine (extracted verbatim)
   Constants, state, table builders, compute(), charts.
   NOTHING in here changed from the original artifact.
   ============================================================ */

'use strict';

/* ── Constants & state ─────────────────────────────────────── */
const MAX_YRS = 30;
// All 15 grades matching Excel Revenue sheet
const GRADES = ['PreK','LKG','UKG','Grade 1','Grade 2','Grade 3','Grade 4','Grade 5',
                'Grade 6','Grade 7','Grade 8','Grade 9','Grade 10','Grade 11','Grade 12'];
// Grade groupings for fee formula defaults: 0=PreK-UKG (gr0-2), 1=Gr1-5 (gr3-7), 2=Gr6-10 (gr8-12), 3=Gr11-12 (gr13-14)
const GRADE_GROUP = [0,0,0, 1,1,1,1,1, 2,2,2,2,2, 3,3];

// Default student ramp per grade from Excel (15 years shown, rest held at max)
const DEFAULT_STUDENTS = [
  // PreK
  [25,80,120,160,160,160,160,160,160,160,160,160,160,160,160],
  // LKG
  [40,80,160,160,160,160,160,160,160,160,160,160,160,160,160],
  // UKG
  [40,80,120,160,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 1
  [30,80,120,160,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 2
  [25,60,120,160,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 3
  [20,40,80,160,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 4
  [10,40,60,120,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 5
  [10,20,60,80,160,160,160,160,160,160,160,160,160,160,160],
  // Grade 6
  [5,10,30,80,90,160,160,160,160,160,160,160,160,160,160],
  // Grade 7
  [0,5,20,40,90,100,160,160,160,160,160,160,160,160,160],
  // Grade 8
  [0,0,5,20,40,90,100,160,160,160,160,160,160,160,160],
  // Grade 9
  [0,0,0,5,20,40,90,100,160,160,160,160,160,160,160],
  // Grade 10
  [0,0,0,0,5,20,40,90,100,160,160,160,160,160,160],
  // Grade 11
  [0,0,0,0,0,5,20,40,90,100,160,160,160,160,160],
  // Grade 12
  [0,0,0,0,0,0,5,20,40,90,100,160,160,160,160],
];
// Extend each grade's ramp to MAX_YRS (hold last value)
function makeDefaultStudents(){
  return DEFAULT_STUDENTS.map(arr=>{
    const last=arr[arr.length-1];
    return Array.from({length:MAX_YRS},(_,y)=> y<arr.length ? arr[y] : last);
  });
}

// Max capacity per grade (editable in Revenue tab Table 2)
let gradeCapacity = [
  160,160,160,  // PreK,LKG,UKG
  160,160,160,160,160,  // Gr1-5
  160,160,160,160,160,  // Gr6-10
  160,160  // Gr11-12
];

// Default fees per grade from Excel
const DEFAULT_FEES_YR1 = [
  180000,180000,180000,  // PreK,LKG,UKG
  200000,200000,200000,200000,200000,  // Gr1-5
  230000,230000,230000,230000,230000,  // Gr6-10
  200000,200000  // Gr11-12
];

// ── Revenue sheet display constants (presentation only — these feed the
//    Deposit / Transport / Other Income sections of the Revenue tab, which
//    mirror the source sheet. They do NOT change any P&L calculation; the
//    app's own transport revenue (transFee → revTrans) is untouched). ──
const DEPOSIT_PER_STUDENT   = 120000;   // ₹ one-time refundable deposit (sheet)
const TRANSPORT_FEE_YR1     = 25000;    // ₹ avg transport fee, Year 1 (sheet)
const TRANSPORT_FEE_ESC     = 0.075;    // +7.5% / year (sheet)
const TRANSPORT_USER_RATIO  = 0.90;     // 90% of students use transport (sheet)
const TRANSPORT_EXP_RATIO   = 0.80;     // expense = 80% of income (sheet)

// ── Expense structure: 7 heads, each with ledgers ────────────
// Ledger: {id, label, yr1(₹L), esc(%), mode:'formula'|'manual', manualVals:[], auto:bool}
// auto=true → computed from elsewhere (salaries, EPF, transport), not user-editable
const EXP_HEADS = [
  {id:'h1', label:'Staff Costs',                color:'#1565c0'},
  {id:'h2', label:'Academic & Co-curricular',   color:'#6a1b9a'},
  {id:'h3', label:'Administration & IT',        color:'#00695c'},
  {id:'h4', label:'Establishment & Utilities',  color:'#e65100'},
  {id:'h5', label:'Marketing & Admissions',     color:'#558b2f'},
  {id:'h6', label:'Transport',                  color:'#4527a0'},
  {id:'h7', label:'Finance & Compliance',       color:'#c62828'},
];

let expLedgers = [
  // Head 1 — Staff Costs
  {id:'l_sal',   hid:'h1', label:'Salaries',              yr1:0,    esc:0,  mode:'formula', manualVals:[], auto:true,  note:'Auto: staff count × avg salary × 12'},
  {id:'l_epf',   hid:'h1', label:'EPF / ESIC',            yr1:0,    esc:0,  mode:'formula', manualVals:[], auto:true,  note:'Auto: 12% of salaries'},
  {id:'l_swel',  hid:'h1', label:'Staff Welfare',         yr1:10,   esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_recr',  hid:'h1', label:'Recruitment & Training',yr1:30,   esc:-5, mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_evnt',  hid:'h1', label:'Events & Celebrations', yr1:10,   esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_grat',  hid:'h1', label:'Gratuity / Leave Enc.', yr1:5,    esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  // Head 2 — Academic
  {id:'l_acad',  hid:'h2', label:'Academic / Ed. Supplies',yr1:75,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_cocr',  hid:'h2', label:'Co-curricular / Sports', yr1:20,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_lib',   hid:'h2', label:'Library & Subscriptions',yr1:8,   esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  // Head 3 — Admin & IT
  {id:'l_admin', hid:'h3', label:'Admin & Electricity',   yr1:100,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_it',    hid:'h3', label:'IT Expenses',           yr1:30,   esc:7,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_tele',  hid:'h3', label:'Telephone & Comm.',     yr1:1.2,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_supp',  hid:'h3', label:'Office Supplies',       yr1:1.5,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  // Head 4 — Establishment
  {id:'l_rm',    hid:'h4', label:'Repairs & Maintenance', yr1:50,   esc:7,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_sec',   hid:'h4', label:'Security',              yr1:30,   esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_house', hid:'h4', label:'Housekeeping',          yr1:20,   esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_mun',   hid:'h4', label:'Municipal Taxes',       yr1:1,    esc:3,  mode:'formula', manualVals:[], auto:false, note:''},
  // Head 5 — Marketing
  {id:'l_mkt',   hid:'h5', label:'Marketing & Branding',  yr1:35,  esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_admf',  hid:'h5', label:'Admissions & Outreach', yr1:15,  esc:3,  mode:'formula', manualVals:[], auto:false, note:''},
  // Head 6 — Transport
  {id:'l_trnx',  hid:'h6', label:'Transport Expense',     yr1:0,    esc:0,  mode:'formula', manualVals:[], auto:true,  note:'Auto: students × ₹18,000/yr'},
  // Head 7 — Finance
  {id:'l_bank',  hid:'h7', label:'Bank Charges',          yr1:0.5,  esc:3,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_audit', hid:'h7', label:'Audit & Legal',         yr1:3,    esc:3,  mode:'formula', manualVals:[], auto:false, note:''},
  {id:'l_ins',   hid:'h7', label:'Insurance',             yr1:5,    esc:5,  mode:'formula', manualVals:[], auto:false, note:''},
];

// Currently selected ledger id for Table 3 working view
let selectedLedgerId = null;

// Student counts per grade per year — fully editable
let gStudents = makeDefaultStudents();

// Fees per grade per year — null = use formula (DEFAULT_FEES_YR1 × hike^floor(y/freq)), number = override
let gFees = GRADES.map(()=>Array(MAX_YRS).fill(null));

// Year-1 fee per grade — single source of truth for the "Year 1 Fee" inputs.
// null/'' = blank (treated as 0 by compute); a number = the entered fee.
// The default project starts from the Excel defaults; a brand-new project is blank.
let gFee1 = DEFAULT_FEES_YR1.slice();

// Staff ramp based on total students (sum across all grades per year)
const _totalRamp = Array.from({length:MAX_YRS},(_,y)=>
  DEFAULT_STUDENTS.reduce((a,gr)=>a+(y<gr.length?gr[y]:gr[gr.length-1]),0)
);
let staffArr = Array.from({length:MAX_YRS},(_,y)=>Math.round(10+_totalRamp[y]/13));

// Multiple loans — each: {name, takenYr, amt, rate, tenure, repayStartYr}
// ── Multi-project state ─────────────────────────────────────
let _currentProjectId = 'default';
let _projects = {}; // {id: {name, ts}}

let loanRows = [
  {name:'Loan 1 — Fit-out & Deposit', takenYr:1, amt:26.4, rate:8.1, tenure:10, repayStartYr:1}
];

// rent mode: 'formula' | 'manual'
let rentMode = 'formula';
// formula mode: rent/sqft/month per year
let rentArr = Array(MAX_YRS).fill(0).map((_,i)=>{
  let r=80; for(let y=1;y<=i;y++) if(y%3===0) r*=1.15; return +r.toFixed(2);
});
// manual mode: total annual rent in ₹Cr (base, before GST)
let rentManualArr = Array(MAX_YRS).fill(0);

const charts = {};

/* ── Tab navigation ────────────────────────────────────────── */
function showTab(name) {
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));
  document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
  document.getElementById('tab-'+name).classList.add('on');
  event.currentTarget.classList.add('on');
}

/* ── Theme ──────────────────────────────────────────────────── */
function toggleTheme(){
  const r=document.documentElement;
  const dark=r.getAttribute('data-theme')==='dark'||
    (!r.hasAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
  r.setAttribute('data-theme',dark?'light':'dark');
  setTimeout(compute,50);
}

/* ── Sync header ───────────────────────────────────────────── */
function syncHeader(){
  const name=document.getElementById('schoolName').value||'School';
  const yrs=document.getElementById('projYrs').value||30;
  document.getElementById('hdrTitle').textContent=name+' — Projection';
  document.getElementById('hdrSub').textContent=`Malpani Group — ${yrs}-Year Financial Model`;
  const ic=+(document.getElementById('interiorCost').value||0);
  const dep=+(document.getElementById('deposit').value||0);
  document.getElementById('totalLoanDisp').value=(ic+dep).toFixed(2)+' Cr';
  // loanInterior / loanDeposit removed (now handled in multi-loan tab)
}

/* ── Expense helpers ────────────────────────────────────────── */
function getLedgerVals(led, N, autoVals){
  // autoVals: pre-computed array for auto ledgers (passed from compute())
  // If auto ledger with manual override, use manualVals
  if(led.auto && led.manualOverride){
    return Array.from({length:N},(_,y)=>(led.manualVals[y]||0)/100);
  }
  if(led.auto) return (autoVals||[]).slice(0,N);
  if(led.mode==='manual'){
    return Array.from({length:N},(_,y)=>(led.manualVals[y]||0)/100);
  }
  // formula mode: yr1 ₹L → ₹Cr, escalate
  const base=(led.yr1||0)/100;
  const esc=(led.esc||0)/100;
  return Array.from({length:N},(_,y)=>base*Math.pow(1+esc,y));
}

function toggleAutoManualOverride(lid){
  const led = expLedgers.find(l=>l.id===lid);
  if(!led) return;
  led.manualOverride = !led.manualOverride;
  // When switching to manual, seed manualVals from last computed auto values
  if(led.manualOverride && window._lastAutoMap && window._lastAutoMap[lid]){
    const autoVals = window._lastAutoMap[lid];
    led.manualVals = autoVals.map(v=>+(v*100).toFixed(2));
  }
  autoCompute();
}

/* ── Build Expense Annexure table (Table 2) ─────────────────── */
/* ── Expense sub-tab state ──────────────────────────────────── */
let activeExpHead = 'h1';

function buildExpSubTabs(N, autoMap){
  // Build sub-tab bar
  const bar = document.getElementById('expSubTabBar');
  if(!bar) return;
  bar.innerHTML = EXP_HEADS.map(h=>`
    <button class="exp-stab${activeExpHead===h.id?' on':''}"
      style="${activeExpHead===h.id?'border-bottom-color:'+h.color+';color:'+h.color+';':''}"
      onclick="switchExpHead('${h.id}')">
      ${h.label}
    </button>`).join('');

  buildExpHeadContent(N, autoMap);
}

function switchExpHead(hid){
  activeExpHead = hid;
  const N=+(document.getElementById('projYrs').value)||30;
  buildExpSubTabs(N, window._lastAutoMap||{});
}

function buildExpHeadContent(N, autoMap){
  const content = document.getElementById('expSubTabContent');
  const staffWrap = document.getElementById('staffCountWrap');
  if(!content) return;

  const head = EXP_HEADS.find(h=>h.id===activeExpHead);
  if(!head) return;

  // Show staff count row only for Staff Costs head
  if(staffWrap){
    staffWrap.style.display = activeExpHead==='h1' ? 'block' : 'none';
  }

  const leds = expLedgers.filter(l=>l.hid===activeExpHead);
  let html = '';

  leds.forEach(led=>{
    // If auto ledger with manualOverride, use manual values; otherwise use autoMap or formula
    const vals = (led.auto && led.manualOverride) ? getLedgerVals(led, N, null) : ((autoMap&&autoMap[led.id]) || getLedgerVals(led, N, null));
    const totalL = vals.reduce((a,b)=>a+(b*100),0);
    const totalCr = vals.reduce((a,b)=>a+b,0);

    // Header bar for this ledger
    html += `<div class="exp-led-block">
      <div class="exp-led-hd" style="background:${head.color}12;border-bottom:1px solid ${head.color}30;">
        <span class="led-name" style="color:${head.color};">
          ${led.auto
            ? led.label
            : (led.custom
                ? `<input class="cell-in" value="${led.label}" style="width:160px;font-weight:700;font-size:12px;" oninput="expLedgers.find(l=>l.id==='${led.id}').label=this.value;">`
                : led.label)}
        </span>
        ${led.auto && !led.manualOverride ? `<span class="auto-pill">AUTO-COMPUTED</span>` : ''}
        ${led.note && !led.manualOverride ? `<span style="font-size:10px;color:var(--ink-m);">ℹ ${led.note}</span>` : ''}
        <span style="margin-left:auto;display:flex;gap:8px;align-items:center;">
          ${led.auto ? `
            <button class="btn-sm" style="font-size:9px;padding:3px 9px;background:${led.manualOverride?'var(--saffron)':'#555'};"
              onclick="toggleAutoManualOverride('${led.id}')">
              ${led.manualOverride?'📝 Manual (override)':'⚙️ Auto → Manual'}
            </button>` : `
            <span style="font-size:10px;color:var(--ink-m);">Yr 1 (₹L):</span>
            <input class="cell-in" type="number" value="${led.yr1}" step="0.5" style="width:70px;font-size:11px;"
              oninput="expLedgers.find(l=>l.id==='${led.id}').yr1=+this.value;autoCompute();">
            <span style="font-size:10px;color:var(--ink-m);">Esc %:</span>
            <input class="cell-in" type="number" value="${led.esc}" step="0.5" style="width:55px;font-size:11px;"
              oninput="expLedgers.find(l=>l.id==='${led.id}').esc=+this.value;autoCompute();">
            <button class="btn-sm" style="font-size:9px;padding:3px 9px;background:${led.mode==='manual'?'var(--saffron)':'var(--red)'};"
              onclick="toggleLedgerMode('${led.id}')">
              ${led.mode==='manual'?'📝 Manual':'📐 Formula'}
            </button>
            ${led.custom ? `<button class="btn-del" onclick="delExpLedger('${led.id}')" title="Remove ledger">✕</button>` : ''}
          `}
        </span>
      </div>
      <div class="exp-led-body">
        <table style="width:100%;min-width:${N*72+180}px;">
          <thead><tr>
            <th style="text-align:left;min-width:160px;position:sticky;left:0;background:var(--surf-s);z-index:1;">Row</th>
            ${Array.from({length:N},(_,y)=>`<th style="min-width:68px;">Y${y+1}</th>`).join('')}
            <th style="min-width:80px;">Total</th>
          </tr></thead>
          <tbody>`;

    if(led.auto && led.manualOverride){
      // Auto ledger with manual override — editable ₹L cells
      html += `<tr>
        <td style="font-weight:600;position:sticky;left:0;background:var(--surf);">Value (₹L) <span style="font-size:9px;color:var(--saffron);">● Manual</span></td>
        ${Array.from({length:N},(_,y)=>`
          <td><input class="cell-in" type="number" value="${(led.manualVals[y]||0).toFixed(2)}"
            step="0.5" style="width:62px;"
            oninput="expLedgers.find(l=>l.id==='${led.id}').manualVals[${y}]=+this.value;autoCompute();">
          </td>`).join('')}
        <td style="font-weight:600;">${totalL.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="color:var(--ink-m);position:sticky;left:0;background:var(--surf);">Value (₹Cr)</td>
        ${vals.map(v=>`<td style="color:var(--ink-m);">${v.toFixed(2)}</td>`).join('')}
        <td style="color:var(--ink-m);font-weight:600;">${totalCr.toFixed(2)}</td>
      </tr>`;
    } else if(led.auto){
      // Auto ledger — read-only values in ₹Cr
      html += `<tr>
        <td style="font-weight:600;position:sticky;left:0;background:var(--surf);">Value (₹Cr)</td>
        ${vals.map(v=>`<td style="font-weight:600;">${v.toFixed(2)}</td>`).join('')}
        <td style="font-weight:700;">${totalCr.toFixed(2)}</td>
      </tr>`;
    } else if(led.mode==='manual'){
      // Manual mode — editable ₹L cells + read-only ₹Cr row
      html += `<tr>
        <td style="font-weight:600;position:sticky;left:0;background:var(--surf);">Value (₹L) <span style="font-size:9px;color:var(--saffron);">● Manual</span></td>
        ${Array.from({length:N},(_,y)=>`
          <td><input class="cell-in" type="number" value="${(led.manualVals[y]||0).toFixed(2)}"
            step="0.5" style="width:62px;"
            oninput="expLedgers.find(l=>l.id==='${led.id}').manualVals[${y}]=+this.value;autoCompute();">
          </td>`).join('')}
        <td style="font-weight:600;">${totalL.toFixed(2)}</td>
      </tr>
      <tr>
        <td style="color:var(--ink-m);position:sticky;left:0;background:var(--surf);">Value (₹Cr)</td>
        ${vals.map(v=>`<td style="color:var(--ink-m);">${v.toFixed(2)}</td>`).join('')}
        <td style="color:var(--ink-m);font-weight:600;">${totalCr.toFixed(2)}</td>
      </tr>`;
    } else {
      // Formula mode — show Yr1 base, escalation factor, then ₹L and ₹Cr
      html += `<tr>
        <td style="color:var(--ink-m);font-size:10px;position:sticky;left:0;background:var(--surf);">Yr 1 Base (₹L)</td>
        ${Array.from({length:N},(_,y)=>`<td style="color:var(--ink-m);font-size:10px;">${(led.yr1||0).toFixed(1)}</td>`).join('')}
        <td style="color:var(--ink-m);">—</td>
      </tr>
      <tr>
        <td style="color:var(--ink-m);font-size:10px;position:sticky;left:0;background:var(--surf);">Esc Factor</td>
        ${Array.from({length:N},(_,y)=>`<td style="color:var(--ink-m);font-size:10px;">${Math.pow(1+(led.esc||0)/100,y).toFixed(3)}</td>`).join('')}
        <td style="color:var(--ink-m);">—</td>
      </tr>
      <tr>
        <td style="font-weight:600;position:sticky;left:0;background:var(--surf);">Value (₹L) <span style="font-size:9px;color:var(--red);">⟳ Formula</span></td>
        ${vals.map(v=>`<td style="font-weight:600;">${(v*100).toFixed(2)}</td>`).join('')}
        <td style="font-weight:700;">${totalL.toFixed(2)}</td>
      </tr>
      <tr class="tr-tot">
        <td style="position:sticky;left:0;background:var(--surf-s);">Value (₹Cr)</td>
        ${vals.map(v=>`<td>${v.toFixed(2)}</td>`).join('')}
        <td style="font-weight:700;">${totalCr.toFixed(2)}</td>
      </tr>`;
    }

    html += `</tbody></table></div></div>`;
  });

  // Head total block
  const headVals = Array.from({length:N},(_,y)=>
    leds.reduce((a,led)=>{
      const v=(led.auto&&led.manualOverride)?getLedgerVals(led,N,null)[y]:((autoMap&&autoMap[led.id])?autoMap[led.id][y]:getLedgerVals(led,N,null)[y]);
      return a+(v||0);
    },0)
  );
  html += `<div style="background:${head.color}18;border:1px solid ${head.color}40;border-radius:var(--rp);overflow:hidden;margin-bottom:16px;">
    <div style="padding:8px 14px;font-weight:700;color:${head.color};font-size:11px;">TOTAL — ${head.label.toUpperCase()} (₹Cr)</div>
    <div style="overflow-x:auto;">
    <table style="min-width:${N*72+180}px;width:100%;">
      <thead><tr>
        <th style="text-align:left;min-width:160px;position:sticky;left:0;background:${head.color}20;">Total</th>
        ${Array.from({length:N},(_,y)=>`<th style="min-width:68px;">Y${y+1}</th>`).join('')}
        <th>Total</th>
      </tr></thead>
      <tbody><tr class="tr-tot">
        <td style="color:${head.color};font-weight:700;position:sticky;left:0;background:var(--surf-s);">${head.label}</td>
        ${headVals.map(v=>`<td style="color:${head.color};">${v.toFixed(2)}</td>`).join('')}
        <td style="color:${head.color};font-weight:700;">${headVals.reduce((a,b)=>a+b,0).toFixed(2)}</td>
      </tr></tbody>
    </table></div>
  </div>`;

  // Add ledger button
  html += `<div style="padding:4px 0 8px;">
    <button class="btn-add" onclick="addExpLedger('${activeExpHead}')">＋ Add Ledger to ${head.label}</button>
    <span style="font-size:10px;color:var(--ink-m);margin-left:10px;">✦ Salaries, EPF & Transport are auto-computed.</span>
  </div>`;

  content.innerHTML = html;
}

function buildExpAnnex(N, autoMap){
  // Store autoMap for sub-tab rebuilds triggered by switchExpHead
  window._lastAutoMap = autoMap;
  buildExpSubTabs(N, autoMap);
}

function buildExpLedgerWorking(autoMap){
  if(autoMap) window._lastAutoMap = autoMap;
  // No separate working panel needed — tables are always visible in sub-tabs
}

function toggleLedgerMode(id){
  const led=expLedgers.find(l=>l.id===id);
  if(!led||led.auto) return;
  led.mode=led.mode==='manual'?'formula':'manual';
  if(led.mode==='manual'&&!led.manualVals.some(v=>v>0)){
    const N=+(document.getElementById('projYrs').value)||30;
    led.manualVals=Array.from({length:N},(_,y)=>+((led.yr1||0)*Math.pow(1+(led.esc||0)/100,y)).toFixed(2));
  }
  autoCompute();
}

function addExpLedger(hid){
  const targetHid = hid || activeExpHead || EXP_HEADS[0].id;
  const id='l_cust_'+Date.now();
  expLedgers.push({id,hid:targetHid,label:'New Ledger',yr1:0,esc:5,mode:'formula',manualVals:[],auto:false,custom:true});
  activeExpHead = targetHid;
  autoCompute();
}

function delExpLedger(id){
  if(!confirm('Remove this ledger?')) return;
  const i=expLedgers.findIndex(l=>l.id===id);
  if(i>=0) expLedgers.splice(i,1);
  autoCompute();
}

function selectLedger(id){ /* legacy no-op — kept for safety */ }

/* ── Build Loan input rows (Tab 5) ─────────────────────────── */
function buildLoanInputTable(){
  const N=parseInt(document.getElementById('projYrs').value)||30;
  const tb=document.getElementById('loanRowsBody');
  if(!tb) return;
  tb.innerHTML='';
  loanRows.forEach((lr,i)=>{
    const ir=(lr.rate||0)/100;
    const ten=lr.tenure||10;
    const emi=lr.amt>0&&ir>0
      ? lr.amt*ir*Math.pow(1+ir,ten)/(Math.pow(1+ir,ten)-1)
      : (lr.amt||0)/ten;
    const totalInt=Math.max(0,emi*ten-(lr.amt||0));
    const bg=i%2===0?'':'background:var(--surf-s);';
    tb.innerHTML+=`<tr id="lrow_${i}" style="${bg}">
      <td style="text-align:left;">
        <input class="cell-in" type="text" value="${lr.name}" style="width:145px;font-weight:600;"
          oninput="loanRows[${i}].name=this.value;">
      </td>
      <td>
        <input class="cell-in" type="number" value="${lr.takenYr||1}" min="1" max="${N}" style="width:56px;"
          oninput="loanRows[${i}].takenYr=+this.value;autoCompute();">
      </td>
      <td>
        <input class="cell-in" type="number" value="${lr.amt||0}" step="0.5" min="0" style="width:68px;"
          oninput="loanRows[${i}].amt=+this.value;autoCompute();">
      </td>
      <td>
        <input class="cell-in" type="number" value="${lr.rate||8.5}" step="0.25" min="0" max="30" style="width:56px;"
          oninput="loanRows[${i}].rate=+this.value;autoCompute();">
      </td>
      <td>
        <input class="cell-in" type="number" value="${ten}" min="1" max="30" style="width:56px;"
          oninput="loanRows[${i}].tenure=+this.value;autoCompute();">
      </td>
      <td>
        <input class="cell-in" type="number" value="${lr.repayStartYr||lr.takenYr||1}" min="${lr.takenYr||1}" max="${N}" style="width:56px;"
          oninput="loanRows[${i}].repayStartYr=+this.value;autoCompute();">
      </td>
      <td style="font-weight:700;color:var(--red);">${ir>0?emi.toFixed(3):'—'}</td>
      <td style="font-weight:600;color:var(--saffron);">${ir>0?totalInt.toFixed(2):'—'}</td>
      <td>
        <button class="btn-del" onclick="delLoanRow(${i})" title="Remove">✕</button>
      </td>
    </tr>`;
  });
}

function addLoanRow(){
  const n=loanRows.length+1;
  // Default repayment starts same year as disbursement
  loanRows.push({name:`Loan ${n}`, takenYr:1, amt:0, rate:8.5, tenure:10, repayStartYr:1});
  buildLoanInputTable();
  autoCompute();
}

function delLoanRow(i){
  if(loanRows.length<=1){alert('Keep at least one loan row.');return;}
  loanRows.splice(i,1);
  buildLoanInputTable();
  autoCompute();
}

/* ── Compute amortization for all loans → combined arrays ─── */
function computeAllLoans(N){
  const combInt  = Array(N).fill(0);
  const combPrin = Array(N).fill(0);
  const loanDetails=[];

  loanRows.forEach(lr=>{
    if(!lr.amt) return;
    const tenure = lr.tenure || 10;
    const ir  = (lr.rate||0)/100;
    const emi = ir>0
      ? lr.amt*ir*Math.pow(1+ir,tenure)/(Math.pow(1+ir,tenure)-1)
      : lr.amt/tenure;
    const startY = Math.max(0, (lr.takenYr||1)-1);        // 0-indexed disburse year
    const repayY = Math.max(startY, (lr.repayStartYr||lr.takenYr||1)-1); // 0-indexed first repay year

    let bal = lr.amt;
    let repayCount = 0;
    const schedule=[];

    for(let y=0; y<N; y++){
      const inDisbursePre = y<startY;
      const inMoratorium  = y>=startY && y<repayY;
      const inRepay       = y>=repayY && repayCount<tenure;

      let int=0, prin=0;
      const openBal=bal;

      if(inMoratorium){
        int = bal*ir;
        combInt[y] += +int.toFixed(4); // interest-only during moratorium
      } else if(inRepay){
        int  = bal*ir;
        prin = emi - int;
        if(prin<0) prin=0;
        if(prin>bal) prin=bal;
        bal  = Math.max(0, bal-prin);
        repayCount++;
        combInt[y]  += +int.toFixed(4);
        combPrin[y] += +prin.toFixed(4);
      }
      schedule.push({y, openBal, int, prin, closeBal:bal, inMoratorium, inRepay, inDisbursePre});
    }
    loanDetails.push({lr, emi, tenure, schedule});
  });

  return {
    combInt:  combInt.map(v=>+v.toFixed(2)),
    combPrin: combPrin.map(v=>+v.toFixed(2)),
    loanDetails
  };
}

/* ── Build staff count row (Tab 2) ─────────────────────────── */
function buildStaffRow(N){
  const wrap=document.getElementById('staffCountWrap');
  let html=`<div class="tw"><table><thead><tr><th style="text-align:left;">Row</th>${Array.from({length:N},(_,i)=>`<th>Y${i+1}</th>`).join('')}</tr></thead><tbody><tr><td>Staff Count</td>`;
  for(let i=0;i<N;i++){
    html+=`<td><input class="cell-in" id="staff_${i}" type="number" value="${staffArr[i]}" onchange="staffArr[${i}]=+this.value;autoCompute();"></td>`;
  }
  html+=`</tr></tbody></table></div>`;
  wrap.innerHTML=html;
}

/* ── Revenue grade-group sub-tabs ─────────────────────────── */
const REV_GROUPS = [
  { id:'rg0', label:'PreKG – SRKG',  grades:[0,1,2],       color:'#1565c0' },
  { id:'rg1', label:'Grade 1 – 6',   grades:[3,4,5,6,7,8], color:'#1b6b47' },
  { id:'rg2', label:'Grade 7 – 10',  grades:[9,10,11,12],  color:'#6a1b9a' },
  { id:'rg3', label:'Grade 11 – 12', grades:[13,14],        color:'#c62828' },
];
let activeRevGroup = 'rg0';

function buildRevSubTabs(N){
  const bar = document.getElementById('revSubTabBar');
  if(!bar) return;
  bar.innerHTML = REV_GROUPS.map(g=>`
    <button class="exp-stab${activeRevGroup===g.id?' on':''}"
      style="${activeRevGroup===g.id?'border-bottom-color:'+g.color+';color:'+g.color+';':''}"
      onclick="switchRevGroup('${g.id}')">
      ${g.label}
    </button>`).join('');
  buildRevGroupContent(N);
}

function switchRevGroup(gid){
  activeRevGroup = gid;
  const N=+(document.getElementById('projYrs').value)||30;
  buildRevSubTabs(N);
}

function buildRevGroupContent(N){
  const content = document.getElementById('revSubTabContent');
  if(!content) return;
  const grp = REV_GROUPS.find(g=>g.id===activeRevGroup);
  if(!grp) return;
  const feeHike = +(document.getElementById('feeHikeRev')?.value||15)/100;
  const feeFreq = +(document.getElementById('feeFreqRev')?.value||2);
  let html = '';
  // Fee input cards
  html += `<div style="margin-bottom:18px;">
    <div style="font-size:11px;font-weight:700;color:${grp.color};letter-spacing:.05em;text-transform:uppercase;margin-bottom:8px;">
      Year 1 Fee per Student — ${grp.label}
      <span style="font-size:10px;font-weight:400;color:var(--ink-m);text-transform:none;"> (auto-escalates ${(feeHike*100).toFixed(0)}% every ${feeFreq} yrs)</span>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:12px;">`;
  grp.grades.forEach(gi=>{
    const raw = gFee1[gi];
    const blank = (raw==null||raw==='');
    const feeVal = blank ? 0 : +raw;
    const y2fee = Math.round(feeVal*(1+feeHike)**(Math.floor(1/feeFreq)));
    html += `<div data-feecardgi="${gi}" style="background:var(--surf-s);border:1.5px solid ${grp.color}30;border-radius:var(--rp);padding:10px 14px;min-width:160px;">
      <div style="font-size:10px;font-weight:700;color:${grp.color};margin-bottom:4px;">${GRADES[gi]}</div>
      <div style="display:flex;align-items:center;gap:5px;">
        <span style="font-size:12px;font-weight:600;">₹</span>
        <input class="cell-in" id="fy1_${gi}" type="number" min="0" placeholder="e.g. ${DEFAULT_FEES_YR1[gi]}" value="${blank?'':raw}"
          style="width:100px;font-size:14px;font-weight:700;text-align:right;border-color:${grp.color}60;"
          oninput="gFee1[${gi}]=this.value===''?null:+this.value;autoCompute();updateY2Preview(${gi});">
      </div>
      <div id="y2prev_${gi}" style="font-size:9px;color:var(--ink-m);margin-top:3px;">Y2: ₹${fmtI(y2fee)}</div>
    </div>`;
  });
  html += `</div></div>`;
  // Student table
  html += `<div style="font-size:11px;font-weight:700;color:${grp.color};letter-spacing:.05em;text-transform:uppercase;margin-bottom:8px;">No. of Students — ${grp.label}</div>`;
  html += `<div class="tw"><table>`;
  html += `<thead><tr>
    <th style="text-align:left;min-width:110px;position:sticky;left:0;z-index:3;">Grade</th>
    <th style="min-width:70px;background:rgba(0,0,0,.08);">Max Cap</th>
    ${Array.from({length:N},(_,i)=>`<th style="min-width:52px;">Y${i+1}</th>`).join('')}
    <th>Total</th>
  </tr></thead><tbody>`;
  grp.grades.forEach(gi=>{
    const cap = gradeCapacity[gi];
    html += `<tr><td style="font-weight:600;position:sticky;left:0;background:var(--surf);">${GRADES[gi]}</td>`;
    html += `<td style="background:rgba(0,0,0,.04);"><input class="cell-in" style="width:52px;font-weight:700;" id="gcap_${gi}" type="number" min="0" value="${cap}"
      onchange="gradeCapacity[${gi}]=Math.max(0,+this.value);enforceCapacity(${gi});autoCompute();"></td>`;
    for(let y=0;y<N;y++){
      const locked = cap===0;
      const ov = !locked && gStudents[gi][y]>cap;
      let cs='width:46px;';
      if(locked) cs+='background:rgba(0,0,0,.07);color:var(--ink-m);cursor:not-allowed;';
      else if(ov) cs+='background:rgba(168,50,42,.15);border:1px solid var(--neg);';
      html += `<td><input class="cell-in" id="gs_${gi}_${y}" type="number" min="0" max="${cap>0?cap:0}"
        value="${locked?0:gStudents[gi][y]}" ${locked?'disabled':''} style="${cs}"
        onchange="const _c=gradeCapacity[${gi}];if(_c===0){this.value=0;return;}
          gStudents[${gi}][${y}]=Math.min(_c,Math.max(0,+this.value));this.value=gStudents[${gi}][${y}];
          this.style.background=gStudents[${gi}][${y}]>=_c?'rgba(224,162,82,.22)':'';autoCompute();"></td>`;
    }
    const rowTot = gStudents[gi].slice(0,N).reduce((a,b)=>a+b,0);
    html += `<td style="font-weight:600;">${fmtI(rowTot)}</td></tr>`;
  });
  html += `<tr class="tr-tot"><td style="position:sticky;left:0;background:var(--surf-s);">Group Total</td><td></td>`;
  for(let y=0;y<N;y++){
    const tot=grp.grades.reduce((a,gi)=>a+(gStudents[gi][y]||0),0);
    html+=`<td>${fmtI(tot)}</td>`;
  }
  html+=`<td style="font-weight:700;">${fmtI(grp.grades.reduce((a,gi)=>a+gStudents[gi].slice(0,N).reduce((s,v)=>s+v,0),0))}</td></tr>`;
  html += `</tbody></table></div>`;
  content.innerHTML = html;
}

function updateY2Preview(gi){
  const feeHike=+(document.getElementById('feeHikeRev')?.value||15)/100;
  const feeFreq=+(document.getElementById('feeFreqRev')?.value||2);
  const v=(gFee1[gi]==null||gFee1[gi]==='')?0:+gFee1[gi];
  const el=document.getElementById('y2prev_'+gi);
  if(el) el.textContent='Y2: ₹'+fmtI(Math.round(v*(1+feeHike)**(Math.floor(1/feeFreq))));
}

/* ── Sync fee hike between Overview and Revenue tab ─────────── */
function syncFeeHike(){  // Rev tab → Overview
  const h=document.getElementById('feeHikeRev').value;
  const f=document.getElementById('feeFreqRev').value;
  const oh=document.getElementById('feeHike');
  const of_=document.getElementById('feeFreq');
  if(oh&&oh.value!==h) oh.value=h;
  if(of_&&of_.value!==f) of_.value=f;
}
function syncFeeHikeOv(){  // Overview → Rev tab
  const h=document.getElementById('feeHike').value;
  const f=document.getElementById('feeFreq').value;
  const rh=document.getElementById('feeHikeRev');
  const rf=document.getElementById('feeFreqRev');
  if(rh&&rh.value!==h) rh.value=h;
  if(rf&&rf.value!==f) rf.value=f;
}

/* ── Build Revenue tables (Tab 3) — 3 separate tables ───────── */
function buildRevTable(N){
  const yHdr = Array.from({length:N},(_,i)=>`<th>Y${i+1}</th>`).join('');

  // ── TABLE 1: Fee per grade — Year 1 input only, rest shown read-only ──
  const feeT = document.getElementById('feeInputTable');
  if(feeT){
    let h=`<thead><tr><th style="text-align:left;min-width:100px;">Grade</th>
      <th style="background:rgba(234,121,3,.12);min-width:90px;">Year 1 Fee (₹)<br><span style="font-weight:400;font-size:9px;">← enter here</span></th>
      ${Array.from({length:N-1},(_,i)=>`<th>Y${i+2}</th>`).join('')}
      </tr></thead><tbody>`;
    GRADES.forEach((g,gi)=>{
      h+=`<tr><td style="font-weight:600;">${g}</td>`;
      // Year 1 — editable input (blank = 0; placeholder shows the typical value)
      h+=`<td style="background:rgba(234,121,3,.10);"><input class="cell-in" style="width:76px;text-align:right;" id="fy1_${gi}" type="number" min="0" placeholder="e.g. ${DEFAULT_FEES_YR1[gi]}" value="${gFee1[gi]==null||gFee1[gi]===''?'':gFee1[gi]}" oninput="gFee1[${gi}]=this.value===''?null:+this.value;autoCompute();"></td>`;
      // Years 2–N — computed display
      for(let y=1;y<N;y++) h+=`<td id="fd_${gi}_${y}" style="color:var(--ink-m);font-size:11px;text-align:right;">—</td>`;
      h+=`</tr>`;
    });
    // Average Fees row — mirrors the sheet (avg of all grade fees per year); filled in compute()
    h+=`<tr class="rv-avg"><td>Average Fees (₹)</td>`;
    for(let y=0;y<N;y++) h+=`<td id="avgfee_${y}">—</td>`;
    h+=`</tr>`;
    h+=`</tbody>`;
    feeT.innerHTML=h;
  }

  // ── DEPOSIT table — ₹1,20,000 per student (display) + deposit income (₹Cr) ──
  const depT=document.getElementById('depTable');
  if(depT){
    let h=`<thead><tr><th style="text-align:left;min-width:100px;">Grade</th>${yHdr}</tr></thead><tbody>`;
    GRADES.forEach((g)=>{
      h+=`<tr><td style="font-weight:600;">${g}</td>`;
      for(let y=0;y<N;y++) h+=`<td>${fmtI(DEPOSIT_PER_STUDENT)}</td>`;
      h+=`</tr>`;
    });
    h+=`<tr class="tr-tot"><td>Deposit Income (₹Cr)</td>`;
    for(let y=0;y<N;y++) h+=`<td id="depinc_${y}">—</td>`;
    h+=`</tr></tbody>`;
    depT.innerHTML=h;
  }

  // ── TRANSPORT table — sheet breakdown (display only; does not feed P&L) ──
  const trT=document.getElementById('transportTable');
  if(trT){
    const row=(label,prefix)=>{
      let r=`<tr><td style="font-weight:600;">${label}</td>`;
      for(let y=0;y<N;y++) r+=`<td id="${prefix}_${y}">—</td>`;
      return r+`</tr>`;
    };
    let h=`<thead><tr><th style="text-align:left;min-width:180px;">Row</th>${yHdr}</tr></thead><tbody>`;
    h+=row('Avg transport fees (₹)','tf');
    h+=row('Income (₹)','ti');
    h+=row('Expense (₹)','te');
    h+=`<tr class="tr-tot"><td>Net Income from transport (₹)</td>`;
    for(let y=0;y<N;y++) h+=`<td id="tn_${y}">—</td>`;
    h+=`</tr>`;
    h+=row('Income per student (₹)','tps');
    h+=row('Transport Income (₹Cr)','tcr');
    h+=`</tbody>`;
    trT.innerHTML=h;
  }

  // ── OTHER INCOME table (display only) ──
  const oiT=document.getElementById('otherIncTable');
  if(oiT){
    let h=`<thead><tr><th style="text-align:left;min-width:180px;">Row</th>${yHdr}</tr></thead><tbody>`;
    h+=`<tr><td style="font-weight:600;">Other Income (₹Cr)</td>`;
    for(let y=0;y<N;y++) h+=`<td id="oinc_${y}">—</td>`;
    h+=`</tr>`;
    h+=`<tr class="tr-tot"><td>Transport + Other (₹Cr)</td>`;
    for(let y=0;y<N;y++) h+=`<td id="trother_${y}">—</td>`;
    h+=`</tr></tbody>`;
    oiT.innerHTML=h;
  }

  // ── TABLE 2: Students — fully editable, with Max Capacity ───
  const wrap=document.getElementById('revStudentWrap');
  if(wrap){
    let h=`<div class="tw"><table><thead><tr>
      <th style="text-align:left;min-width:100px;">Grade</th>
      <th style="background:rgba(0,0,0,.06);min-width:70px;">Max<br>Capacity</th>
      ${yHdr}
      <th>Total</th></tr></thead><tbody>`;
    GRADES.forEach((g,gi)=>{
      h+=`<tr><td style="font-weight:600;">${g}</td>`;
      // Max capacity — editable
      h+=`<td style="background:rgba(0,0,0,.04);"><input class="cell-in" style="width:52px;font-weight:700;" id="gcap_${gi}" type="number" min="0" value="${gradeCapacity[gi]}" onchange="gradeCapacity[${gi}]=Math.max(0,+this.value);enforceCapacity(${gi});autoCompute();" title="Max students for ${g}"></td>`;
      for(let y=0;y<N;y++){
        const cap=gradeCapacity[gi];
        const locked=cap===0;
        const overCap = !locked && gStudents[gi][y] > cap;
        let cellStyle='width:46px;';
        if(locked){ cellStyle+='background:rgba(0,0,0,.07);color:var(--ink-m);cursor:not-allowed;'; }
        else if(overCap){ cellStyle+='background:rgba(168,50,42,.15);border:1px solid var(--neg);'; }
        const dispVal = locked ? 0 : gStudents[gi][y];
      h+=`<td><input class="cell-in" style="${cellStyle}" id="gs_${gi}_${y}" type="number" min="0" max="${cap>0?cap:0}" value="${dispVal}" ${locked?'disabled title="Max capacity is 0 — increase capacity to enter students"':''} onchange="const _cap=gradeCapacity[${gi}];if(_cap===0){this.value=0;return;}gStudents[${gi}][${y}]=Math.min(_cap,Math.max(0,+this.value));this.value=gStudents[${gi}][${y}];this.style.background=gStudents[${gi}][${y}]>=_cap?'rgba(224,162,82,.22)':'';autoCompute();" title="${locked?'Max capacity is 0':'Max: '+cap}"></td>`;
      }
      const rowTot=gStudents[gi].slice(0,N).reduce((a,b)=>a+b,0);
      h+=`<td id="gstot_${gi}" style="font-weight:600;">${fmtI(rowTot)}</td></tr>`;
    });
    // Total students row
    h+=`<tr class="tr-tot"><td>Total Students</td><td id="totalCapDisp" style="font-weight:700;background:rgba(0,0,0,.04);">—</td>`;
    for(let y=0;y<N;y++) h+=`<td id="ts_${y}">—</td>`;
    h+=`<td id="ts_tot">—</td></tr>`;
    // % Utilisation row
    h+=`<tr><td style="font-size:10px;color:var(--ink-m);">% Utilisation</td><td></td>`;
    for(let y=0;y<N;y++) h+=`<td id="util_${y}" style="font-size:10px;color:var(--ink-m);">—</td>`;
    h+=`<td></td></tr>`;
    h+=`</tbody></table></div>`;
    wrap.innerHTML=h;
  }
}

function resetFees(){
  gFee1 = DEFAULT_FEES_YR1.slice();
  GRADES.forEach((_,gi)=>{
    const el=document.getElementById(`fy1_${gi}`);
    if(el) el.value=DEFAULT_FEES_YR1[gi];
  });
  autoCompute();
}

/* ── Enforce capacity cap on a grade row after cap changes ─── */
function enforceCapacity(gi){
  const cap=gradeCapacity[gi];
  const N=parseInt(document.getElementById('projYrs').value)||30;
  for(let y=0;y<N;y++){
    const el=document.getElementById(`gs_${gi}_${y}`);
    if(!el) continue;
    if(cap===0){
      // Lock the cell — zero it out, disable it
      gStudents[gi][y]=0;
      el.value=0;
      el.disabled=true;
      el.style.background='rgba(0,0,0,.07)';
      el.style.color='var(--ink-m)';
      el.style.cursor='not-allowed';
      el.max=0;
      el.title='Max capacity is 0 — increase capacity to enter students';
    } else {
      // Unlock — clamp if over cap
      el.disabled=false;
      el.style.cursor='';
      el.style.color='';
      el.max=cap;
      el.title='Max: '+cap;
      if(gStudents[gi][y]>cap){
        gStudents[gi][y]=cap;
        el.value=cap;
      }
      el.style.background=gStudents[gi][y]>=cap?'rgba(224,162,82,.22)':'';
    }
  }
}

/* ── Rent mode toggle ──────────────────────────────────────── */
function setRentMode(mode){
  rentMode=mode;
  document.getElementById('rentModeFormula').classList.toggle('on', mode==='formula');
  document.getElementById('rentModeManual').classList.toggle('on', mode==='manual');
  document.getElementById('rentFormulaCard').style.display=mode==='formula'?'':'none';
  document.getElementById('rentManualCard').style.display=mode==='manual'?'':'none';
  document.getElementById('rentInputHd').textContent=
    mode==='formula'
      ? 'Year-by-Year Rent — Rent/Sq Ft/Month (₹) — editable'
      : 'Year-by-Year Rent — Total Base Rent (₹ Crores) — editable';
  const N=parseInt(document.getElementById('projYrs').value)||30;
  buildRentTable(N);
  autoCompute();
}

/* ── Build Rent input table (Tab 4) ────────────────────────── */
function buildRentTable(N){
  const wrap=document.getElementById('rentTableWrap');
  const yHdr=Array.from({length:N},(_,i)=>`<th>Y${i+1}</th>`).join('');
  let html=`<div class="tw"><table><thead><tr><th style="text-align:left;">${rentMode==='formula'?'Rent/SqFt/Mo (₹)':'Base Rent (₹ Cr)'}</th>${yHdr}</tr></thead><tbody><tr><td>${rentMode==='formula'?'Per sq ft / month':'Annual base (₹ Cr)'}</td>`;
  for(let i=0;i<N;i++){
    if(rentMode==='formula'){
      html+=`<td><input class="cell-in" id="rent_${i}" type="number" value="${rentArr[i]}" step="1" onchange="rentArr[${i}]=+this.value;autoCompute();"></td>`;
    } else {
      html+=`<td><input class="cell-in rent-manual" id="rentm_${i}" type="number" value="${rentManualArr[i]}" step="0.01" onchange="rentManualArr[${i}]=+this.value;autoCompute();"></td>`;
    }
  }
  html+=`</tr></tbody></table></div>`;
  wrap.innerHTML=html;
}

/* ── Fill rent from formula ────────────────────────────────── */
function fillDefaultRent(){
  const base=+(document.getElementById('rentBase').value)||80;
  const esc =+(document.getElementById('rentEscPct').value)||15;
  const freq=+(document.getElementById('rentEscFreq').value)||3;
  const cap =+(document.getElementById('rentCapSqFt')?.value||0);
  const N=parseInt(document.getElementById('projYrs').value)||30;
  let r=base;
  for(let i=0;i<N;i++){
    if(i>0 && i%freq===0) r=+(r*(1+esc/100)).toFixed(2);
    const rCapped = (cap>0) ? Math.min(r, cap) : r;
    rentArr[i]=rCapped;
    const el=document.getElementById('rent_'+i);
    if(el) el.value=rCapped;
  }
  autoCompute();
}

/* ── Helpers ────────────────────────────────────────────────── */
const cr2=v=>v===null||v===undefined?'—':(v<0?`<span style="color:#dc0713">(${Math.abs(v).toFixed(2)})</span>`:v.toFixed(2));
const pct1=v=>v===null?'—':(v*100).toFixed(1)+'%';
const fmtI=v=>Math.round(v).toLocaleString('en-IN');

function irrCalc(cf, guess=0.1){
  let r=guess;
  for(let i=0;i<2000;i++){
    let npv=0,dn=0;
    for(let t=0;t<cf.length;t++){
      const d=Math.pow(1+r,t);
      npv+=cf[t]/d; dn-=t*cf[t]/(d*(1+r));
    }
    if(Math.abs(npv)<1e-10) return r;
    if(Math.abs(dn)<1e-15) break;
    r-=npv/dn; if(!isFinite(r)) break;
  }
  return null;
}

/* ── Main compute ────────────────────────────────────────────── */
function compute(){
  syncHeader();
  const N=parseInt(document.getElementById('projYrs').value)||30;

  // — Overview inputs —
  // A blank field means "not entered yet" → treat as 0, so a brand-new project
  // computes to zeros (tables & charts stay empty until the user fills data in).
  // A filled field keeps its value, including an explicit 0.
  const vnum=(id)=>{const el=document.getElementById(id);if(!el)return NaN;const s=(el.value==null?'':el.value).trim();if(s==='')return NaN;const n=+s;return isFinite(n)?n:NaN;};
  const vor =(id,d)=>{const n=vnum(id);return isNaN(n)?d:n;};
  const cap      = vor('totalCap',0);
  const interior = vor('interiorCost',0);
  const dep      = vor('deposit',0);
  const feeHike  = !isNaN(vnum('feeHikeRev')) ? vnum('feeHikeRev') : (!isNaN(vnum('feeHike')) ? vnum('feeHike') : 0);
  // feeFreq is a divisor — never let it fall to 0.
  const feeFreq  = Math.max(1, (!isNaN(vnum('feeFreqRev')) ? vnum('feeFreqRev') : (!isNaN(vnum('feeFreq')) ? vnum('feeFreq') : 1)));
  const transFee = vor('transFee',0);
  const avgSal   = vor('avgSal',0);
  const salEsc   = vor('salEsc',0);
  const epfRate  = vor('epfRate',0);

  const rentArea = vor('rentArea',0);
  const rentGST  = vor('rentGST',0);

  const yrs = Array.from({length:N},(_,i)=>`Y${i+1}`);

  // ── FEES per grade per year (15 grades) ────────────────────
  // Year-1 fee comes from gFee1 (the single source of truth). A blank entry is 0
  // so a new project shows no revenue until fees are typed in.
  const feesYr1 = GRADES.map((_,gi)=>{
    const raw=gFee1[gi];
    return (raw==null||raw==='') ? 0 : +raw;
  });
  const feesAll = GRADES.map((_,gi)=>
    Array.from({length:N},(_,y)=>
      Math.round(feesYr1[gi] * Math.pow(1+feeHike/100, Math.floor(y/feeFreq)))
    )
  );
  // Fill fee display cells (Year 2 onwards — read-only computed)
  GRADES.forEach((_,gi)=>{
    for(let y=1;y<N;y++){
      const el=document.getElementById(`fd_${gi}_${y}`);
      if(el) el.textContent=fmtI(feesAll[gi][y]);
    }
  });

  // ── ADMISSION CHARGE ────────────────────────────────────────
  const admCharge = vor('admCharge',0);
  const admDisp=document.getElementById('admChargeDisp');
  if(admDisp) admDisp.textContent=fmtI(admCharge);

  // New admissions per grade per year:
  // PreK (gi===0): ALL students every year are new (entry grade — no feeder below)
  // Other grades: net increase vs prior year (max 0) — only genuinely new intake
  // Year 0 always: all students are new regardless of grade
  const newAdm = GRADES.map((_,gi)=>
    Array.from({length:N},(_,y)=>{
      if(y===0) return gStudents[gi][0];          // Year 1: everyone is new
      if(gi===0) return gStudents[gi][y];          // PreK: always all-new (entry grade)
      return Math.max(0, gStudents[gi][y]-gStudents[gi][y-1]); // others: net increase only
    })
  );
  const admRevGrade = GRADES.map((_,gi)=>
    Array.from({length:N},(_,y)=> newAdm[gi][y]*admCharge/1e7)
  );
  const totalNewAdm   = Array.from({length:N},(_,y)=> GRADES.reduce((a,_,gi)=>a+newAdm[gi][y],0));
  const totalAdmRev   = Array.from({length:N},(_,y)=> GRADES.reduce((a,_,gi)=>a+admRevGrade[gi][y],0));

  // ── REVENUE (15 grades) ────────────────────────────────────
  const revGrade = GRADES.map((_,gi)=> Array.from({length:N},(_,y)=>
    gStudents[gi][y] * feesAll[gi][y] / 1e7
  ));
  const totalStudents = Array.from({length:N},(_,y)=> GRADES.reduce((a,_,gi)=>a+gStudents[gi][y],0));
  const revTrans  = Array.from({length:N},(_,y)=> totalStudents[y]*transFee/1e7);
  const totalFeeRev = Array.from({length:N},(_,y)=> GRADES.reduce((a,_,gi)=>a+revGrade[gi][y],0)+revTrans[y]);
  // Total Revenue = Tuition fees + Transport + One-time Admission (kept separate in P&L)
  const totalRev  = Array.from({length:N},(_,y)=> totalFeeRev[y]+totalAdmRev[y]);

  // ── EXPENSES ────────────────────────────────────────────────
  // Auto-computed ledger values
  const salaries = Array.from({length:N},(_,y)=>{
    const sal=avgSal*Math.pow(1+salEsc/100,y);
    return staffArr[y]*sal*12/1e7;
  });
  const epf = salaries.map(s=>s*epfRate/100);
  const tranxExp = Array.from({length:N},(_,y)=> totalStudents[y]*18000/1e7);

  // Build autoMap for auto ledgers
  const autoMap = {
    l_sal: salaries.slice(0,N),
    l_epf: epf.slice(0,N),
    l_trnx: tranxExp.slice(0,N),
  };

  // Compute values for each ledger
  const ledgerVals = {};
  expLedgers.forEach(led=>{
    ledgerVals[led.id] = getLedgerVals(led, N, autoMap[led.id]);
  });

  // Sum by head
  const headTotals = {};
  EXP_HEADS.forEach(head=>{
    const leds=expLedgers.filter(l=>l.hid===head.id);
    headTotals[head.id]=Array.from({length:N},(_,y)=>leds.reduce((a,led)=>a+(ledgerVals[led.id]?.[y]||0),0));
  });

  const totalExp = Array.from({length:N},(_,y)=>EXP_HEADS.reduce((a,h)=>a+headTotals[h.id][y],0));
  const ebid     = Array.from({length:N},(_,y)=> +(totalRev[y]-totalExp[y]).toFixed(2));

  // ── Render Expense Tables ─────────────────────────────────────
  // Table 1: Summary
  const expSumEl=document.getElementById('expSummaryTable');
  if(expSumEl){
    const yrs2=Array.from({length:N},(_,i)=>`Y${i+1}`);
    let sHtml=`<thead><tr><th style="text-align:left;min-width:180px;">Head</th>${yrs2.map(y=>`<th>${y}</th>`).join('')}<th>Total</th></tr></thead><tbody>`;
    EXP_HEADS.forEach(head=>{
      const vals=headTotals[head.id];
      const tot=vals.slice(0,N).reduce((a,b)=>a+b,0);
      sHtml+=`<tr><td style="font-weight:600;color:${head.color};">${head.label}</td>${vals.slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}<td style="font-weight:600;">${tot.toFixed(2)}</td></tr>`;
    });
    const grandTot=totalExp.slice(0,N).reduce((a,b)=>a+b,0);
    sHtml+=`<tr class="tr-tot"><td>TOTAL EXPENSES (₹Cr)</td>${totalExp.slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}<td style="color:var(--red)">${grandTot.toFixed(2)}</td></tr>`;
    expSumEl.innerHTML=sHtml+'</tbody>';
  }
  // Table 2: Annexure
  buildExpAnnex(N, {...autoMap, ...Object.fromEntries(expLedgers.map(l=>[l.id,ledgerVals[l.id]]))});
  // Table 3: Ledger working (if one is selected)
  buildExpLedgerWorking({...autoMap, ...Object.fromEntries(expLedgers.map(l=>[l.id,ledgerVals[l.id]]))});

  // ── RENT ────────────────────────────────────────────────────
  const rentGSTm = +(document.getElementById('rentGSTm')||{value:rentGST}).value||rentGST;
  const rentCapSqFt = +(document.getElementById('rentCapSqFt')?.value||0);
  // Re-apply cap to rentArr so table inputs also show capped values
  if(rentMode==='formula' && rentCapSqFt>0){
    for(let y=0;y<N;y++){
      if(rentArr[y]>rentCapSqFt){
        rentArr[y]=rentCapSqFt;
        const el=document.getElementById('rent_'+y);
        if(el) el.value=rentCapSqFt;
      }
    }
  }
  const totalRent = Array.from({length:N},(_,y)=>{
    if(rentMode==='formula'){
      const rpsf = (rentCapSqFt>0) ? Math.min(rentArr[y], rentCapSqFt) : rentArr[y];
      return +(rentArea * rpsf * 12 / 1e7 * (1+rentGST/100)).toFixed(2);
    } else {
      // manual: user enters base ₹Cr; add GST on top
      return +((rentManualArr[y]||0) * (1+rentGSTm/100)).toFixed(2);
    }
  });

  // ── LOANS (multi-loan) ──────────────────────────────────────
  const {combInt:lInt, combPrin:lPrin, loanDetails} = computeAllLoans(N);
  const totalLoanAmt = loanRows.reduce((s,lr)=>s+(lr.amt||0),0);

  // ── NET P&L ─────────────────────────────────────────────────
  const netPL = Array.from({length:N},(_,y)=> +(ebid[y]-totalRent[y]-lInt[y]).toFixed(2));
  const cumPL = netPL.reduce((a,v,i)=>{a.push(+(((a[i-1]||0)+v).toFixed(2)));return a;},[]);

  // ── CASHFLOW ────────────────────────────────────────────────
  const cfOp  = Array.from({length:N},(_,y)=> +(ebid[y]-totalRent[y]).toFixed(2));
  const cfWoLoan = [-(interior+dep), ...cfOp.slice(0,N)];
  const cfWLoan  = [0, ...cfOp.map((c,y)=>+(c-lInt[y]-lPrin[y]).toFixed(2))];
  const cumCfWo  = cfWoLoan.slice(1).reduce((a,v,i)=>{a.push(+((a[i-1]??-(interior+dep))+v).toFixed(2));return a;},[]);
  const cumCfW   = cfWLoan.slice(1).reduce((a,v,i)=>{a.push(+((a[i-1]??0)+v).toFixed(2));return a;},[]);
  const irrWo    = irrCalc(cfWoLoan);
  const irrW     = irrCalc(cfWLoan);

  // Payback
  const pbIdx = cumCfWo.findIndex(v=>v>=0);

  // — Total capacity across all grades —
  const totalCap = gradeCapacity.reduce((a,b)=>a+b,0);
  const utilPct = Array.from({length:N},(_,y)=>
    totalCap>0 ? (totalStudents[y]/totalCap*100) : 0
  );

  // — Update live totals in student & revenue tables —
  for(let y=0;y<N;y++){
    const ts=document.getElementById('ts_'+y);
    if(ts) ts.textContent=fmtI(totalStudents[y]);
    const ut=document.getElementById('util_'+y);
    if(ut){
      const pct=utilPct[y];
      ut.textContent=pct.toFixed(1)+'%';
      ut.style.color = pct>=95 ? 'var(--neg)' : pct>=75 ? 'var(--saffron)' : 'var(--ink-m)';
      ut.style.fontWeight = pct>=95 ? '700' : '';
    }
  }
  const tsTot=document.getElementById('ts_tot');
  if(tsTot) tsTot.textContent=fmtI(totalStudents.reduce((a,b)=>a+b,0));
  const tcDisp=document.getElementById('totalCapDisp');
  if(tcDisp) tcDisp.textContent=fmtI(totalCap);
  // Per-grade student row totals
  GRADES.forEach((_,gi)=>{
    const el=document.getElementById(`gstot_${gi}`);
    if(el) el.textContent=fmtI(gStudents[gi].slice(0,N).reduce((a,b)=>a+b,0));
  });

  // Revenue by grade computed table (Table 3)
  let rcHtml=`<thead><tr><th style="text-align:left;min-width:100px;">Grade</th>${yrs.map(y=>`<th>${y}</th>`).join('')}<th>Total</th></tr></thead><tbody>`;
  GRADES.forEach((g,gi)=>{
    const rowTot=revGrade[gi].slice(0,N).reduce((a,b)=>a+b,0);
    rcHtml+=`<tr><td style="font-weight:600;">${g}</td>${revGrade[gi].slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}<td style="font-weight:600;">${rowTot.toFixed(2)}</td></tr>`;
  });
  rcHtml+=`<tr><td>Transport</td>${revTrans.slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}<td>${revTrans.slice(0,N).reduce((a,b)=>a+b,0).toFixed(2)}</td></tr>`;
  rcHtml+=`<tr class="tr-tot"><td>TOTAL FEE REVENUE (₹Cr)</td>${totalFeeRev.slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}<td style="color:var(--red)">${totalFeeRev.slice(0,N).reduce((a,b)=>a+b,0).toFixed(2)}</td></tr>`;
  document.getElementById('revCalcTable').innerHTML=rcHtml+'</tbody>';

  // ── Average Fees row (sheet) — avg of all 15 grade fees, per year ──
  for(let y=0;y<N;y++){
    const el=document.getElementById('avgfee_'+y);
    if(el){
      const avg=Math.round(GRADES.reduce((a,_,gi)=>a+feesAll[gi][y],0)/GRADES.length);
      el.textContent=fmtI(avg);
    }
  }

  // ── Deposit Income (₹Cr) — new students that year × ₹1,20,000 (display) ──
  for(let y=0;y<N;y++){
    const el=document.getElementById('depinc_'+y);
    if(el){
      const depCr=GRADES.reduce((a,_,gi)=>a+newAdm[gi][y]*DEPOSIT_PER_STUDENT,0)/1e7;
      el.textContent=depCr.toFixed(2);
    }
  }

  // ── Transport section (sheet breakdown; display only — does NOT feed P&L) ──
  for(let y=0;y<N;y++){
    const fee  = Math.round(TRANSPORT_FEE_YR1*Math.pow(1+TRANSPORT_FEE_ESC,y));
    const users= totalStudents[y]*TRANSPORT_USER_RATIO;
    const inc  = users*fee;
    const exp  = inc*TRANSPORT_EXP_RATIO;
    const net  = inc-exp;
    const ps   = users>0 ? net/users : 0;
    const set=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
    set('tf_'+y,  fmtI(fee));
    set('ti_'+y,  fmtI(Math.round(inc)));
    set('te_'+y,  fmtI(Math.round(exp)));
    set('tn_'+y,  fmtI(Math.round(net)));
    set('tps_'+y, fmtI(Math.round(ps)));
    set('tcr_'+y, (net/1e7).toFixed(2));
    // ── Other Income (sheet has none → 0) + Transport+Other total ──
    const otherCr=0;
    set('oinc_'+y, otherCr.toFixed(2));
    set('trother_'+y, (net/1e7+otherCr).toFixed(2));
  }

  // ── Table 4 — New Admissions & One-time Revenue ───────────────
  const admEl = document.getElementById('admTable');
  if(admEl){
    let aHtml=`<thead><tr>
      <th style="text-align:left;min-width:100px;">Grade</th>
      ${yrs.map(y=>`<th>${y}</th>`).join('')}
      <th>Total</th>
    </tr></thead><tbody>`;
    GRADES.forEach((g,gi)=>{
      const rowTotAdm = newAdm[gi].slice(0,N).reduce((a,b)=>a+b,0);
      const rowTotRev = admRevGrade[gi].slice(0,N).reduce((a,b)=>a+b,0);
      aHtml+=`<tr>
        <td style="font-weight:600;">${g}</td>
        ${newAdm[gi].slice(0,N).map((v,y)=>`<td title="₹${(admRevGrade[gi][y]*1e7/1e5).toFixed(1)}L">${v}</td>`).join('')}
        <td style="font-weight:600;">${rowTotAdm}<br><span style="font-size:9px;color:var(--ink-m);">₹${rowTotRev.toFixed(2)}Cr</span></td>
      </tr>`;
    });
    aHtml+=`<tr class="tr-tot">
      <td>Total New Admissions</td>
      ${totalNewAdm.slice(0,N).map(v=>`<td>${v}</td>`).join('')}
      <td>${totalNewAdm.slice(0,N).reduce((a,b)=>a+b,0)}</td>
    </tr>`;
    aHtml+=`<tr style="background:#e8f5e9;">
      <td style="font-weight:600;color:#1b6b47;">Admission Revenue (₹Cr)</td>
      ${totalAdmRev.slice(0,N).map(v=>`<td style="color:#1b6b47;">${v.toFixed(2)}</td>`).join('')}
      <td style="font-weight:600;color:#1b6b47;">${totalAdmRev.reduce((a,b)=>a+b,0).toFixed(2)}</td>
    </tr>`;
    admEl.innerHTML=aHtml+'</tbody>';
  }

  // ── Render: Rent calc table (Tab 4) ─────────────────────────
  const gstRate = rentMode==='formula' ? rentGST : rentGSTm;
  let rentHtml=`<thead><tr><th>Particulars</th>${yrs.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>`;
  if(rentMode==='formula'){
    rentHtml+=`<tr><td>Rent/SqFt/Month (₹)</td>${rentArr.slice(0,N).map(v=>`<td>${v.toFixed(2)}</td>`).join('')}</tr>`;
    rentHtml+=`<tr><td>Base Annual Rent (₹Cr)</td>${rentArr.slice(0,N).map((_,y)=>`<td>${(rentArea*rentArr[y]*12/1e7).toFixed(2)}</td>`).join('')}</tr>`;
  } else {
    rentHtml+=`<tr><td>Base Annual Rent (₹Cr) — entered</td>${rentManualArr.slice(0,N).map(v=>`<td>${(v||0).toFixed(2)}</td>`).join('')}</tr>`;
  }
  rentHtml+=`<tr><td>GST @ ${gstRate}% (₹Cr)</td>${totalRent.map(v=>`<td>${(v*gstRate/100/(1+gstRate/100)).toFixed(2)}</td>`).join('')}</tr>`;
  rentHtml+=`<tr class="tr-tot"><td>Total Rent Payable incl. GST (₹Cr)</td>${totalRent.map(v=>`<td>${v.toFixed(2)}</td>`).join('')}</tr>`;
  document.getElementById('rentCalcTable').innerHTML=rentHtml+'</tbody>';

  // ── Render: Loan tab (Tab 5) ─────────────────────────────────
  buildLoanInputTable();
  const totInt  = lInt.reduce((a,b)=>a+b,0);
  const totPrin = lPrin.reduce((a,b)=>a+b,0);
  document.getElementById('totalLoansPill').textContent=
    `${loanRows.length} loan${loanRows.length>1?'s':''} · ₹${totalLoanAmt.toFixed(2)} Cr total · 10-yr fixed tenure`;
  document.getElementById('loanSummaryLine').innerHTML=
    `<span class="pill">Total Interest: ₹${totInt.toFixed(2)} Cr</span>
     <span class="pill">Total Principal: ₹${totPrin.toFixed(2)} Cr</span>
     <span class="pill" style="background:var(--red);color:#fff;">Total Debt Outflow: ₹${(totInt+totPrin).toFixed(2)} Cr</span>`;

  // Table 2: Combined year-by-year — one column per loan (Int+Prin) + combined totals
  const LOAN_COLORS=['#1565c0','#6a1b9a','#00695c','#e65100','#558b2f','#4527a0','#c62828','#1b6b47'];
  let lHtml=`<thead><tr>
    <th rowspan="2" style="text-align:left;">Year</th>
    ${loanDetails.map((ld,i)=>`<th colspan="2" style="background:${LOAN_COLORS[i%LOAN_COLORS.length]};color:#fff;font-size:10px;">${ld.lr.name.length>16?ld.lr.name.slice(0,14)+'…':ld.lr.name}<br><span style="font-weight:400;font-size:9px;">Disb Y${ld.lr.takenYr} · Repay Y${ld.lr.repayStartYr||ld.lr.takenYr}</span></th>`).join('')}
    <th colspan="3" style="background:var(--red-dk);color:#fff;">Combined</th>
  </tr>
  <tr>
    ${loanDetails.map(()=>'<th style="font-size:10px;">Int</th><th style="font-size:10px;">Prin</th>').join('')}
    <th style="font-size:10px;">Int (₹Cr)</th><th style="font-size:10px;">Prin (₹Cr)</th><th style="font-size:10px;">Total EMI</th>
  </tr></thead><tbody>`;

  // Only render years where at least one loan is active (moratorium or repaying)
  const loanActiveYears=new Set();
  loanDetails.forEach(ld=>ld.schedule.forEach(s=>{if(s.inRepay||s.inMoratorium)loanActiveYears.add(s.y);}));
  for(let y=0;y<N;y++){
    if(!loanActiveYears.has(y)) continue;
    const anyActive=true;
    lHtml+=`<tr>`;
    lHtml+=`<td style="font-weight:600;">Y${y+1}</td>`;
    loanDetails.forEach((ld,li)=>{
      const s=ld.schedule[y];
      const c=LOAN_COLORS[li%LOAN_COLORS.length];
      if(!s||s.inDisbursePre){lHtml+=`<td style="color:var(--ink-m)">—</td><td style="color:var(--ink-m)">—</td>`;return;}
      if(s.inMoratorium){
        lHtml+=`<td style="color:${c};font-style:italic;" title="Moratorium">${s.int.toFixed(2)}<span style="font-size:8px;">M</span></td><td style="color:var(--ink-m);">0.00</td>`;
        return;
      }
      if(s.inRepay){lHtml+=`<td style="color:${c};">${s.int.toFixed(2)}</td><td>${s.prin.toFixed(2)}</td>`;return;}
      lHtml+=`<td style="color:var(--ink-m);">0.00</td><td style="color:var(--ink-m);">0.00</td>`;
    });
    lHtml+=`<td style="font-weight:700;">${lInt[y].toFixed(2)}</td>
            <td style="font-weight:700;">${lPrin[y].toFixed(2)}</td>
            <td style="font-weight:700;color:var(--red);">${(lInt[y]+lPrin[y]).toFixed(2)}</td></tr>`;
  }
  lHtml+=`<tr class="tr-tot">
    <td>TOTAL</td>
    ${loanDetails.map(ld=>{
      const totI=ld.schedule.reduce((a,s)=>a+(s.int||0),0);
      const totP=ld.schedule.reduce((a,s)=>a+(s.prin||0),0);
      return `<td style="font-weight:700;">${totI.toFixed(2)}</td><td style="font-weight:700;">${totP.toFixed(2)}</td>`;
    }).join('')}
    <td>${totInt.toFixed(2)}</td><td>${totPrin.toFixed(2)}</td><td style="color:var(--red)">${(totInt+totPrin).toFixed(2)}</td>
  </tr>`;
  document.getElementById('loanTable').innerHTML=lHtml+'</tbody>';

  // Table 3: Per-loan amortization schedule cards
  const wrap=document.getElementById('loanDetailWrap');
  wrap.innerHTML='';
  loanDetails.forEach(({lr,emi,tenure,schedule},li)=>{
    const c=LOAN_COLORS[li%LOAN_COLORS.length];
    const moratYrs=(lr.repayStartYr||lr.takenYr||1)-(lr.takenYr||1);
    const totI=schedule.reduce((a,s)=>a+(s.int||0),0);
    let dHtml=`<div style="border-left:4px solid ${c};border-radius:var(--rc);border:1px solid var(--line);border-left:4px solid ${c};padding:0;margin-bottom:12px;overflow:hidden;">
      <div style="padding:10px 14px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:${c}10;">
        <span style="font-weight:700;color:${c};">${lr.name}</span>
        <span class="pill">₹${lr.amt||0}Cr</span>
        <span class="pill">${lr.rate||0}% p.a.</span>
        <span class="pill">${lr.tenure||10}-yr tenure</span>
        <span class="pill">Disbursed Y${lr.takenYr||1}</span>
        <span class="pill">Repay starts Y${lr.repayStartYr||lr.takenYr||1}${moratYrs>0?' ('+moratYrs+'-yr moratorium)':''}</span>
        <span class="pill">EMI ₹${emi.toFixed(3)}Cr/yr</span>
        <span class="pill" style="background:${c};color:#fff;">Total Interest ₹${totI.toFixed(2)}Cr</span>
      </div>
      <div style="overflow-x:auto;padding:0 2px;">
      <table style="width:100%;"><thead>
        <tr>
          <th>Year</th><th>Status</th>
          <th>Opening Balance<br>(₹Cr)</th>
          <th>Interest<br>(₹Cr)</th>
          <th>Principal<br>(₹Cr)</th>
          <th>EMI Paid<br>(₹Cr)</th>
          <th>Closing Balance<br>(₹Cr)</th>
        </tr>
      </thead><tbody>`;
    // Only show rows from disbursement year to end of repayment (skip pre-loan & post-close)
    const activeStart = Math.max(0, (lr.takenYr||1)-1);
    const repayEnd = Math.min(N, (lr.repayStartYr||lr.takenYr||1)-1 + (lr.tenure||10));
    schedule.forEach(s=>{
      if(s.y<activeStart || s.y>=repayEnd || s.y>=N) return;
      let status,rowStyle='';
      if(s.inMoratorium){status=`<span style="color:var(--saffron);font-weight:600;">Moratorium</span>`;rowStyle='background:rgba(224,162,82,.12);';}
      else if(s.inRepay){status='<span style="color:#1b6b47;font-weight:600;">Repaying</span>';}
      else{return;} // skip closed rows
      const emiPaid=s.inMoratorium?s.int:(s.inRepay?s.int+s.prin:0);
      dHtml+=`<tr style="${rowStyle}">
        <td style="font-weight:600;">Y${s.y+1}</td>
        <td>${status}</td>
        <td>${s.openBal>0.001?s.openBal.toFixed(3):'0.000'}</td>
        <td>${s.int>0.001?s.int.toFixed(3):'—'}</td>
        <td>${s.prin>0.001?s.prin.toFixed(3):'—'}</td>
        <td>${emiPaid>0.001?emiPaid.toFixed(3):'—'}</td>
        <td>${s.closeBal>0.001?s.closeBal.toFixed(3):'0.000'}</td>
      </tr>`;
    });
    dHtml+=`</tbody></table></div></div>`;
    wrap.innerHTML+=dHtml;
  });

  // ── KPI tiles ─────────────────────────────────────────────────
  const totRevN  = totalRev.reduce((a,b)=>a+b,0);
  const totRentN = totalRent.reduce((a,b)=>a+b,0);
  const totIntN  = lInt.reduce((a,b)=>a+b,0);
  document.getElementById('kpiGrid').innerHTML=`
    <div class="kpi"><div class="kpi-l">Total Revenue (${N}Yr)</div><div class="kpi-v">₹${totRevN.toFixed(0)}Cr</div><div class="kpi-s">Cumulative</div></div>
    <div class="kpi"><div class="kpi-l">Peak Revenue (Y${N})</div><div class="kpi-v">₹${totalRev[N-1].toFixed(1)}Cr</div><div class="kpi-s">Year ${N}</div></div>
    <div class="kpi soft"><div class="kpi-l">Total Rent Paid</div><div class="kpi-v">₹${totRentN.toFixed(1)}Cr</div><div class="kpi-s">${totRevN>0?(totRentN/totRevN*100).toFixed(0):'0'}% of Revenue</div></div>
    <div class="kpi soft"><div class="kpi-l">Total Interest</div><div class="kpi-v">₹${totIntN.toFixed(1)}Cr</div><div class="kpi-s">On ₹${totalLoanAmt.toFixed(1)}Cr Loans</div></div>
  `;

  // ── P&L Table ─────────────────────────────────────────────────
  const plDefs=[
    ['Tuition Fee Revenue (₹Cr)', Array.from({length:N},(_,y)=>GRADES.reduce((a,_,gi)=>a+revGrade[gi][y],0)),''],
    ['Transport Revenue (₹Cr)', revTrans,''],
    ['One-time Admission Revenue (₹Cr)', totalAdmRev,''],
    ['TOTAL REVENUE (₹Cr)', totalRev,'tr-tot'],
    ['','','tr-h'],
    ...EXP_HEADS.map(h=>[`${h.label} (₹Cr)`, headTotals[h.id],'']),
    ['TOTAL EXPENSES (₹Cr)', totalExp,'tr-tot'],
    ['','','tr-h'],
    ['EBID (₹Cr)', ebid,'tr-ebid'],
    ['Rent (incl. GST) (₹Cr)', totalRent,''],
    ['Interest on Loan (₹Cr)', lInt,''],
    ['NET PROFIT / (LOSS) (₹Cr)', netPL,'tr-tot'],
    ['Cumulative P&L (₹Cr)', cumPL,''],
  ];
  let plHtml=`<thead><tr><th>Particulars</th>${yrs.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>`;
  plDefs.forEach(([l,d,cls])=>{
    if(cls==='tr-h'){plHtml+=`<tr class="tr-h"><td colspan="${N+1}"></td></tr>`;return;}
    const neg=cls==='tr-tot'&&Array.isArray(d)&&d.some(v=>v<0)?' tr-neg':'';
    plHtml+=`<tr class="${cls}${neg}"><td>${l}</td>${Array.isArray(d)?d.map(v=>`<td>${cr2(v)}</td>`).join(''):''}</tr>`;
  });
  document.getElementById('plTable').innerHTML=plHtml+'</tbody>';

  // ── Ratios Table ──────────────────────────────────────────────
  const dscr=Array.from({length:N},(_,y)=>{const dn=lInt[y]+lPrin[y];return dn>0?+(ebid[y]/dn).toFixed(2):null;});
  const icr =Array.from({length:N},(_,y)=>lInt[y]>0?+(ebid[y]/lInt[y]).toFixed(1):null);
  const rentCov=Array.from({length:N},(_,y)=>totalRent[y]>0?+(ebid[y]/totalRent[y]).toFixed(2):null);
  const ebidMgn=Array.from({length:N},(_,y)=>totalRev[y]>0?ebid[y]/totalRev[y]:null);
  const netMgn =Array.from({length:N},(_,y)=>totalRev[y]>0?netPL[y]/totalRev[y]:null);
  const rentPct=Array.from({length:N},(_,y)=>totalRev[y]>0?totalRent[y]/totalRev[y]:null);
  const occ    =Array.from({length:N},(_,y)=> cap>0 ? totalStudents[y]/cap : 0);

  const rDefs=[
    ['Student Count', totalStudents.map(fmtI)],
    ['Occupancy Rate', occ.map(pct1)],
    ['EBID Margin', ebidMgn.map(v=>v!==null?pct1(v):'—')],
    ['Net Profit Margin', netMgn.map(v=>v!==null?pct1(v):'—')],
    ['Rent as % of Revenue', rentPct.map(v=>v!==null?pct1(v):'—')],
    ['DSCR', dscr.map(v=>v!==null?v.toFixed(2)+'x':'—')],
    ['ICR (Interest Coverage)', icr.map(v=>v!==null?v.toFixed(1)+'x':'—')],
    ['Rent Coverage', rentCov.map(v=>v!==null?v.toFixed(2)+'x':'—')],
    ['Net P&L (₹Cr)', netPL.map(cr2)],
    ['Cumulative P&L (₹Cr)', cumPL.map(cr2)],
  ];
  let rHtml=`<thead><tr><th>Ratio</th>${yrs.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>`;
  rDefs.forEach(([l,d])=>{ rHtml+=`<tr><td>${l}</td>${d.map(v=>`<td>${v}</td>`).join('')}</tr>`; });
  document.getElementById('ratioTable').innerHTML=rHtml+'</tbody>';

  // ── IRR badges ────────────────────────────────────────────────
  document.getElementById('irrBadges').innerHTML=`
    <div class="irr-b red"><div class="v">${irrWo?(irrWo*100).toFixed(1)+'%':'N/A'}</div><div class="l">IRR — Without Loan<br>Equity = ₹${(interior+dep).toFixed(1)}Cr</div></div>
    <div class="irr-b soft"><div class="v">${irrW?(irrW*100).toFixed(1)+'%':'N/A'}</div><div class="l">IRR — With Loan<br>Equity = ₹0 (fully funded)</div></div>
    <div class="irr-b soft"><div class="v">₹${cumPL[N-1].toFixed(1)}Cr</div><div class="l">Cum. P&amp;L Year ${N}</div></div>
    <div class="irr-b soft"><div class="v">${pbIdx>=0?'Y'+(pbIdx+1):'>'+(N)}</div><div class="l">Payback Period<br>(Without Loan)</div></div>
  `;

  // ── CF Table ──────────────────────────────────────────────────
  const cfDefs=[
    ['EBID (₹Cr)', ebid],
    ['Less: Rent (₹Cr)', totalRent],
    ['Operating CF (EBID-Rent) (₹Cr)', cfOp],
    ['Less: Interest (₹Cr)', lInt],
    ['Less: Principal Repayment (₹Cr)', lPrin],
    ['Net CF With Loan (₹Cr)', cfWLoan.slice(1)],
    ['Cumulative CF (W/o Loan) (₹Cr)', cumCfWo],
    ['Cumulative CF (With Loan) (₹Cr)', cumCfW],
  ];
  let cfHtml=`<thead><tr><th>Particulars</th>${yrs.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>`;
  cfDefs.forEach(([l,d])=>{ cfHtml+=`<tr><td>${l}</td>${d.map(v=>`<td>${cr2(v)}</td>`).join('')}</tr>`; });
  document.getElementById('cfTable').innerHTML=cfHtml+'</tbody>';

  // ── IRR series table ──────────────────────────────────────────
  let iHtml=`<thead><tr><th>Scenario</th><th>Y0 (₹Cr)</th>${yrs.map(y=>`<th>${y}</th>`).join('')}</tr></thead><tbody>`;
  iHtml+=`<tr class="tr-ebid"><td>Without Loan</td><td>${(-(interior+dep)).toFixed(2)}</td>${cfWoLoan.slice(1).map(v=>`<td>${cr2(v)}</td>`).join('')}</tr>`;
  iHtml+=`<tr><td>With Loan (Y0=0)</td><td>0.00</td>${cfWLoan.slice(1).map(v=>`<td>${cr2(v)}</td>`).join('')}</tr>`;
  document.getElementById('irrTable').innerHTML=iHtml+'</tbody>';

  // ── Charts ────────────────────────────────────────────────────
  const dk=document.documentElement.getAttribute('data-theme')==='dark'||
    (!document.documentElement.hasAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
  const gc=dk?'rgba(255,255,255,.07)':'rgba(0,0,0,.06)';
  const tc=dk?'#a1a1aa':'#52525b';
  const co={
    responsive:true,maintainAspectRatio:true,aspectRatio:1.6,
    plugins:{legend:{labels:{color:tc,font:{family:"system-ui,-apple-system,'Segoe UI',sans-serif",size:11}}}},
    scales:{
      x:{ticks:{color:tc,font:{size:9},maxTicksLimit:10},grid:{color:gc}},
      y:{ticks:{color:tc,font:{size:9}},grid:{color:gc}}
    }
  };
  const mk=(id,cfg)=>{if(charts[id])charts[id].destroy();const c=document.getElementById(id);if(c)charts[id]=new Chart(c,cfg);};

  mk('cRevExp',{type:'bar',data:{labels:yrs,datasets:[
    {label:'Revenue',data:totalRev.map(v=>+v.toFixed(2)),backgroundColor:'#1b6b47'},
    {label:'Expenses',data:totalExp.map(v=>+v.toFixed(2)),backgroundColor:'rgba(27,107,71,.3)'},
    {label:'Rent',data:totalRent,backgroundColor:'#71717a'},
  ]},options:co});

  mk('cPL',{type:'line',data:{labels:yrs,datasets:[
    {label:'Net P&L',data:netPL,borderColor:'#1b6b47',backgroundColor:'rgba(27,107,71,.1)',fill:true,tension:.3},
    {label:'Cumulative P&L',data:cumPL,borderColor:'#ea7903',backgroundColor:'transparent',borderDash:[5,3],tension:.3},
  ]},options:co});

  mk('cStudents',{type:'bar',data:{labels:yrs,datasets:[
    {label:'Students',data:totalStudents,backgroundColor:'#1b6b47'},
    {label:'Capacity',data:Array(N).fill(cap),type:'line',borderColor:'#71717a',backgroundColor:'transparent',borderDash:[4,3]},
  ]},options:co});

  mk('cCF',{type:'bar',data:{labels:yrs,datasets:[
    {label:'Cum CF (W/o Loan)',data:cumCfWo,backgroundColor:cumCfWo.map(v=>v<0?'#e2867d':'#1b6b47')},
  ]},options:co});

  mk('cDSCR',{type:'line',data:{labels:yrs,datasets:[
    {label:'DSCR',data:dscr,borderColor:'#1b6b47',backgroundColor:'rgba(27,107,71,.1)',fill:true,tension:.3,spanGaps:true},
    {label:'1.0x Min',data:Array(N).fill(1),borderColor:'#737372',borderDash:[4,3],backgroundColor:'transparent'},
  ]},options:co});

  mk('cRentPct',{type:'line',data:{labels:yrs,datasets:[
    {label:'Rent % Revenue',data:rentPct.map(v=>v!==null?+(v*100).toFixed(1):null),borderColor:'#1b6b47',backgroundColor:'rgba(27,107,71,.1)',fill:true,tension:.3,spanGaps:true},
  ]},options:{...co,scales:{...co.scales,y:{...co.scales.y,ticks:{...co.scales.y.ticks,callback:v=>v+'%'}}}}});
}

/* ── Auto-compute with debounce ──────────────────────────── */
let _deb;
function autoCompute(){clearTimeout(_deb);_deb=setTimeout(compute,400);}
document.addEventListener('input',e=>{
  if(e.target.matches('input,select')&&!e.target.classList.contains('cell-in')){
    autoCompute();
    autoSave(); // save on user input changes
  }
});
document.addEventListener('change',e=>{
  if(e.target.matches('input.cell-in,select')){
    autoSave(); // save when cell-in changes commit
  }
});

/* ── Init ───────────────────────────────────────────────────── */
function init(){
  buildLoanInputTable();
  const N=parseInt(document.getElementById('projYrs').value)||30;
  buildStaffRow(N);
  buildRevTable(N);
  buildRentTable(N);
  syncHeader();
  compute();
}

/* ── autoSave is triggered by user input changes, not every compute ── */

// Rebuild row tables when years selection changes
document.getElementById('projYrs').addEventListener('change',()=>{
  const N=parseInt(document.getElementById('projYrs').value)||30;
  buildStaffRow(N);
  buildRevTable(N);
  buildRentTable(N);
  buildLoanInputTable();
  compute();
});

// Sync rentGSTm default from rentGST when switching modes
document.getElementById('rentGSTm').addEventListener('input', autoCompute);
