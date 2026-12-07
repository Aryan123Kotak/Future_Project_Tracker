/* ============================================================
   app.js — projects, persistence calls, downloads, bootstrap
   Extracted verbatim EXCEPT: downloadWord() and testDbStatus()
   were rewritten to drop the Claude-artifact-only API.
   ============================================================ */
'use strict';
// ── Project management ───────────────────────────────────────
async function loadProjectList(){
  await initDb();
  if(!_db) return;
  try{
    const snap = await _db.doc('projects/_index').get();
    if(snap && snap.exists){
      _projects = snap.data().projects || {};
    }
    // Ensure default project always exists
    if(!_projects['default']){
      _projects['default'] = {name:'Default Project', ts: Date.now()};
    }
  } catch(e){
    _projects = {default:{name:'Default Project', ts:Date.now()}};
  }
  renderProjectSelect();
}

function renderProjectSelect(){
  const sel = document.getElementById('projSelect');
  if(!sel) return;
  sel.innerHTML = '';
  const ids = Object.keys(_projects);
  ids.forEach(id=>{
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = _projects[id].name || id;
    if(id === _currentProjectId) opt.selected = true;
    sel.appendChild(opt);
  });
  renderProjectsGrid();
}

async function saveProjectIndex(){
  if(!_db) return;
  try{
    await _db.doc('projects/_index').set({projects: _projects, ts: Date.now()});
  } catch(e){ console.warn('[proj] index save failed:',e); }
}

async function switchProject(id){
  if(!id || id === _currentProjectId) return;
  // Auto-save current before switching
  setSaveIndicator('⏳ Saving current…','#888');
  await saveState(true);
  _currentProjectId = id;
  setSaveIndicator('⏳ Loading project…','#888');
  const restored = await loadState();
  const N2=parseInt(document.getElementById('projYrs').value)||30;
  buildLoanInputTable();
  buildStaffRow(N2);
  buildRevTable(N2);
  buildRentTable(N2);
  syncHeader();
  compute();
  renderProjectSelect();
  showToast('📂 Switched to: ' + (_projects[id]?.name || id));
}

function createNewProjectFromInput(){
  const inp = document.getElementById('newProjName');
  const name = inp ? inp.value.trim() : '';
  if(!name){ inp && (inp.style.borderColor='var(--red)'); inp && inp.focus(); showToast('⚠ Please enter a project name'); return; }
  inp.value = '';
  newProject(name);
}

async function newProject(name){
  if(!name){
    // fallback if called from header button — use a custom inline prompt
    const inp = document.getElementById('newProjName');
    if(inp){ 
      // Switch to projects tab and focus the input
      document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));
      document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
      document.getElementById('tab-projects').classList.add('on');
      document.querySelectorAll('.tab').forEach(t=>{ if(t.textContent.includes('Projects')) t.classList.add('on'); });
      inp.focus();
      showToast('Enter a name and click + Create New Project');
      return;
    }
    return;
  }
  if(!name.trim()) return;
  await initDb();
  // Auto-save current project first
  await saveState(true);
  // Generate a short unique id
  const id = 'proj_' + Date.now().toString(36);
  _projects[id] = {name: name.trim(), ts: Date.now()};
  await saveProjectIndex();
  // Switch to new project
  _currentProjectId = id;
  // Reset all state to defaults for the new project
  resetToDefaults();
  renderProjectSelect();
  renderProjectsGrid();
  // Switch to overview tab so user can fill in details
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));
  document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
  document.getElementById('tab-overview').classList.add('on');
  document.querySelectorAll('.tab').forEach(t=>{ if(t.textContent.includes('Overview')) t.classList.add('on'); });
  const N2=parseInt(document.getElementById('projYrs').value)||30;
  buildLoanInputTable(); buildStaffRow(N2); buildRevTable(N2); buildRentTable(N2); syncHeader(); compute();
  showToast('✨ New project created: '+name.trim());
  setSaveIndicator('🆕 New project — enter data and click 💾 Save','#888');
}

function resetToDefaults(){
  // Reset form inputs to their default values
  const defaults = {
    projYrs:'30', schoolName:'New School', city:'', baseYr:'FY2026', board:'CBSE',
    totalCap:'2080', avgSal:'60000', salEsc:'5', epfRate:'12',
    feeHike:'15', feeFreq:'2', feeHikeRev:'15', feeFreqRev:'2',
    admCharge:'50000', transFee:'25000',
    rentArea:'150000', rentBase:'80', rentGST:'18', rentEscPct:'15', rentEscFreq:'3', rentGSTm:'18',
    interiorCost:'12', deposit:'14.4', equity:'0'
  };
  Object.entries(defaults).forEach(([id,val])=>{ const el=document.getElementById(id); if(el) el.value=val; });
  // Reset grade fees
  const defFees=[180000,180000,180000,200000,200000,200000,200000,200000,230000,230000,230000,230000,230000,200000,200000];
  defFees.forEach((f,gi)=>{ const el=document.getElementById('fy1_'+gi); if(el) el.value=f; });
  // Reset students
  gStudents = makeDefaultStudents();
  gradeCapacity = [160,160,160,160,160,160,160,160,160,160,160,160,160,160,160];
  // Reset loans
  loanRows = [{name:'Loan 1 — Fit-out & Deposit', takenYr:1, amt:26.4, rate:8.1, tenure:10, repayStartYr:1}];
  // Reset rent
  rentMode = 'formula';
  rentArr = Array(MAX_YRS).fill(0).map((_,i)=>{ let r=80; for(let y=1;y<=i;y++) if(y%3===0) r*=1.15; return +r.toFixed(2); });
  rentManualArr = Array(MAX_YRS).fill(0);
  // Reset ledger overrides (keep structure, reset values)
  expLedgers.forEach(l=>{ if(!l.auto){ l.manualVals=[]; l.mode='formula'; } l.manualOverride=false; });
}

async function renameProject(id){
  const pid = id || _currentProjectId;
  const current = _projects[pid]?.name || pid;
  // Use an inline rename — show a small modal overlay
  showRenameModal(pid, current);
}

function showRenameModal(pid, current){
  let modal = document.getElementById('_renameModal');
  if(!modal){
    modal = document.createElement('div');
    modal.id = '_renameModal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99999;display:flex;align-items:center;justify-content:center;';
    document.body.appendChild(modal);
  }
  modal.innerHTML = `
    <div style="background:var(--surf);border-radius:var(--rc);padding:24px 28px;min-width:300px;max-width:420px;box-shadow:0 8px 40px rgba(0,0,0,.3);">
      <div style="font-family:var(--ffc);font-size:20px;color:var(--red);margin-bottom:14px;">RENAME PROJECT</div>
      <input id="_renameInp" type="text" value="${current}"
        style="width:100%;padding:9px 12px;border:1.5px solid var(--red);border-radius:var(--rp);font-family:var(--ff);font-size:13px;background:var(--surf);color:var(--ink-b);outline:none;margin-bottom:14px;"
        onkeydown="if(event.key==='Enter') confirmRename('${pid}'); if(event.key==='Escape') closeRenameModal();">
      <div style="display:flex;gap:10px;justify-content:flex-end;">
        <button class="btn-add" onclick="closeRenameModal()" style="font-size:12px;">Cancel</button>
        <button class="calc-btn" onclick="confirmRename('${pid}')" style="font-size:12px;">✓ Rename</button>
      </div>
    </div>`;
  modal.style.display = 'flex';
  setTimeout(()=>{ const i=document.getElementById('_renameInp'); if(i){i.focus();i.select();} },50);
}

function closeRenameModal(){
  const m = document.getElementById('_renameModal');
  if(m) m.style.display='none';
}

async function confirmRename(pid){
  const inp = document.getElementById('_renameInp');
  const name = inp ? inp.value.trim() : '';
  if(!name){ showToast('⚠ Name cannot be empty'); return; }
  _projects[pid].name = name;
  await saveProjectIndex();
  closeRenameModal();
  renderProjectSelect();
  showToast('✏ Renamed to: '+name);
}

async function deleteProject(id){
  const pid = id || _currentProjectId;
  const ids = Object.keys(_projects);
  if(ids.length <= 1){ showToast('⚠ Cannot delete the only project'); return; }
  const name = _projects[pid]?.name || pid;
  if(!confirm('Delete project "'+name+'"? This cannot be undone.')) return;
  // Delete all docs for this project from db
  if(_db){
    try{
      await Promise.all([
        _db.doc('projects/'+pid+'/inputs').delete(),
        _db.doc('projects/'+pid+'/students').delete(),
        _db.doc('projects/'+pid+'/loans').delete(),
        _db.doc('projects/'+pid+'/meta').delete(),
        _db.doc('projects/'+pid+'/ledgers_0').delete(),
        _db.doc('projects/'+pid+'/ledgers_1').delete(),
        _db.doc('projects/'+pid+'/ledgers_2').delete(),
      ].map(p=>p.catch(()=>{}))); // ignore missing docs
    } catch(e){ console.warn('[proj] delete docs error:',e); }
  }
  delete _projects[pid];
  await saveProjectIndex();
  // If we deleted the current project, switch to first remaining
  if(pid === _currentProjectId){
    _currentProjectId = Object.keys(_projects)[0];
    const restored = await loadState();
    const N2=parseInt(document.getElementById('projYrs').value)||30;
    buildLoanInputTable(); buildStaffRow(N2); buildRevTable(N2); buildRentTable(N2); syncHeader(); compute();
  }
  renderProjectSelect();
  renderProjectsGrid();
  showToast('🗑 Deleted "'+name+'"');
}

async function openProject(id){
  if(id === _currentProjectId){
    // Already active — just go to overview
    document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));
    document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
    document.getElementById('tab-overview').classList.add('on');
    document.querySelectorAll('.tab').forEach(t=>{ if(t.textContent.includes('Overview')) t.classList.add('on'); });
    return;
  }
  await switchProject(id);
  // Navigate to overview
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('on'));
  document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
  document.getElementById('tab-overview').classList.add('on');
  document.querySelectorAll('.tab').forEach(t=>{ if(t.textContent.includes('Overview')) t.classList.add('on'); });
}

function renderProjectsGrid(){
  const grid = document.getElementById('projectsGrid');
  if(!grid) return;
  const ids = Object.keys(_projects);
  if(ids.length === 0){ grid.innerHTML='<p style="color:var(--ink-m);">No projects yet.</p>'; return; }
  grid.innerHTML = ids.map(id=>{
    const p = _projects[id];
    const isActive = id === _currentProjectId;
    const ts = p.ts ? new Date(p.ts).toLocaleString('en-IN',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : 'Not saved';
    return `<div style="border:2px solid ${isActive?'var(--red)':'var(--line)'};border-radius:var(--rc);padding:18px 20px;background:${isActive?'var(--red-lt)':'var(--surf)'};position:relative;">
      ${isActive ? '<span style="position:absolute;top:10px;right:12px;font-size:9px;font-weight:700;background:var(--red);color:#fff;padding:2px 8px;border-radius:var(--rf);">ACTIVE</span>' : ''}
      <div style="font-family:var(--ffc);font-size:20px;letter-spacing:.04em;color:${isActive?'var(--red)':'var(--ink)'};margin-bottom:4px;">${p.name||id}</div>
      <div style="font-size:10px;color:var(--ink-m);margin-bottom:12px;">Last saved: ${ts}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="calc-btn" style="font-size:11px;padding:7px 16px;" onclick="openProject('${id}')">${isActive?'✏ Edit Project':'📂 Open Project'}</button>
        ${ids.length>1?`<button class="btn-add" style="font-size:11px;" onclick="deleteProject('${id}')">🗑 Delete</button>`:''}
      </div>
    </div>`;
  }).join('');
}

async function testDbStatus(){
  const lines = [];
  await initDb();
  lines.push('Storage backend: ' + (window._storageMode === 'cloud' ? 'CLOUD (Firebase) ☁️' : 'LOCAL (this device) 💾'));
  lines.push(window._storageDetail || '');
  lines.push('Firebase SDK loaded: ' + (typeof firebase !== 'undefined' ? 'yes ✅' : 'no ❌'));
  lines.push('Firebase config filled: ' + (typeof firebaseConfigReady === 'function' && firebaseConfigReady() ? 'yes ✅' : 'no — using local fallback'));
  if(_db){
    try{
      await _db.doc('_test/ping').set({t: Date.now(), ts: Date.now()});
      lines.push('test write: OK ✅');
      const snap = await _db.doc('_test/ping').get();
      lines.push('test read: ' + (snap && snap.exists ? 'OK ✅' : 'no doc ❌'));
      await _db.doc('_test/ping').delete().catch(()=>{});
    } catch(e){ lines.push('write/read error: ' + e.message + ' ❌'); }
  } else {
    lines.push('_db not ready ❌');
  }
  // Show result on screen (alerts are blocked in iframes)
  let box = document.getElementById('_dbTestBox');
  if(!box){
    box = document.createElement('div');
    box.id = '_dbTestBox';
    box.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);background:#1a1a2e;color:#fff;padding:16px 24px;border-radius:12px;font-size:13px;font-family:monospace;z-index:99999;min-width:340px;border:2px solid #4CAF50;line-height:1.8;box-shadow:0 8px 32px rgba(0,0,0,0.5);';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = '✕ Close';
    closeBtn.style.cssText = 'display:block;margin-top:12px;background:#555;color:#fff;border:none;padding:6px 16px;border-radius:6px;cursor:pointer;font-size:12px;';
    closeBtn.onclick = ()=>box.remove();
    box.appendChild(document.createElement('pre')).id = '_dbTestPre';
    box.appendChild(closeBtn);
    document.body.appendChild(box);
  }
  document.getElementById('_dbTestPre').textContent = 'DB STATUS:\n' + lines.join('\n');
}

function collectInputState(){
  // IDs that actually exist in the HTML
  const STATIC_IDS = [
    'projYrs','schoolName','city','baseYr','board','totalCap',
    'avgSal','salEsc','epfRate',
    'feeHike','feeFreq','feeHikeRev','feeFreqRev','admCharge','transFee',
    'rentArea','rentBase','rentGST','rentEscPct','rentEscFreq','rentGSTm','rentCapSqFt',
    'interiorCost','deposit','equity'
  ];
  const inputs = {};
  STATIC_IDS.forEach(id=>{ const el=document.getElementById(id); if(el) inputs[id]=el.value; });
  // Also capture fee-year-1 inputs per grade
  GRADES.forEach((_,gi)=>{ const el=document.getElementById('fy1_'+gi); if(el) inputs['fy1_'+gi]=el.value; });
  // Capture rent mode
  inputs._rentMode = rentMode;
  // Capture rent arrays
  inputs._rentArr = [...rentArr];
  inputs._rentManualArr = [...rentManualArr];
  return {
    inputs,
    gStudents: gStudents.map(row=>[...row]),
    gradeCapacity: [...gradeCapacity],
    loanRows: JSON.parse(JSON.stringify(loanRows)),
    expLedgers: expLedgers.map(l=>({
      id:l.id, hid:l.hid, label:l.label, yr1:l.yr1, esc:l.esc,
      mode:l.mode, manualVals:[...l.manualVals],
      auto:l.auto, custom:l.custom||false, note:l.note||'',
      manualOverride:l.manualOverride||false
    })),
    ts: Date.now()
  };
}

function setSaveIndicator(msg, color){
  const el = document.getElementById('_save_indicator');
  if(el){ el.textContent=msg; el.style.color=color||'#276749'; }
}

function applyState(s){
  if(!s) return false;
  try{
    // Restore regular input fields (skip internal _ keys)
    Object.entries(s.inputs||{}).forEach(([id,val])=>{
      if(id.startsWith('_')) return;
      const el=document.getElementById(id);
      if(el) el.value=val;
    });
    // Restore rent mode + arrays
    if(s.inputs && s.inputs._rentMode){
      setRentMode(s.inputs._rentMode);
    }
    if(s.inputs && s.inputs._rentArr && Array.isArray(s.inputs._rentArr)){
      rentArr = s.inputs._rentArr.map(v=>+v||0);
      // Apply rent cap immediately after loading
      const cap=+(document.getElementById('rentCapSqFt')?.value||0);
      if(cap>0) rentArr=rentArr.map(v=>Math.min(v,cap));
    }
    if(s.inputs && s.inputs._rentManualArr && Array.isArray(s.inputs._rentManualArr)){
      rentManualArr = s.inputs._rentManualArr.map(v=>+v||0);
    }
    if(s.gStudents && s.gStudents.length===GRADES.length) gStudents = s.gStudents.map(row=>[...row]);
    if(s.gradeCapacity) gradeCapacity = s.gradeCapacity.map(v=>typeof v==='number'?v:160);
    if(s.loanRows) loanRows = JSON.parse(JSON.stringify(s.loanRows));
    if(s.expLedgers && s.expLedgers.length){
      s.expLedgers.forEach(sv=>{
        const l=expLedgers.find(x=>x.id===sv.id);
        if(l){ l.yr1=sv.yr1; l.esc=sv.esc; l.mode=sv.mode; l.manualVals=sv.manualVals||[]; if(sv.label) l.label=sv.label; l.manualOverride=sv.manualOverride||false; }
        else if(sv.custom){ expLedgers.push({id:sv.id,hid:sv.hid,label:sv.label||'Custom',yr1:sv.yr1||0,esc:sv.esc||5,mode:sv.mode||'formula',manualVals:sv.manualVals||[],auto:false,custom:true,note:sv.note||'',manualOverride:false}); }
      });
    }
    return true;
  } catch(e){ console.warn('applyState error:',e); return false; }
}

// ── DB save: writes state into artifact db — survives code updates ──
async function saveState(silent){
  setSaveIndicator('⏳ Saving…','#888');
  const state = collectInputState();
  const stateJson = JSON.stringify(state);
  const sizeKB = (stateJson.length/1024).toFixed(1);
  await initDb();
  if(_db){
    try{
      const pid = _currentProjectId;
      const base = 'projects/'+pid;
      // Split into smaller docs to avoid size limits
      await _db.doc(base+'/inputs').set({inputs: state.inputs, ts: state.ts});
      await _db.doc(base+'/students').set({gStudents: state.gStudents, gradeCapacity: state.gradeCapacity, ts: state.ts});
      await _db.doc(base+'/loans').set({loanRows: state.loanRows, ts: state.ts});
      // Save ledgers in chunks of 8
      const chunk = 8;
      for(let i=0;i<state.expLedgers.length;i+=chunk){
        await _db.doc(base+'/ledgers_'+Math.floor(i/chunk)).set({ledgers: state.expLedgers.slice(i,i+chunk), ts: state.ts});
      }
      await _db.doc(base+'/meta').set({ledgerCount: state.expLedgers.length, ts: state.ts, sizeKB,
        projectName: _projects[pid]?.name || pid});
      // Also update projects index timestamp
      if(_projects[pid]) _projects[pid].ts = state.ts;
      await saveProjectIndex();
      const t = new Date(state.ts).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});
      const pname = _projects[pid]?.name || pid;
      setSaveIndicator('✅ Saved "'+pname+'" at '+t+' ('+sizeKB+'KB)','#276749');
      if(!silent) showToast('✅ Data saved permanently');
      return;
    } catch(e){
      setSaveIndicator('❌ Save failed: '+e.message,'#c00');
      showToast('❌ Save error: '+e.message);
      console.warn('[save] db save error:',e);
    }
  } else {
    setSaveIndicator('❌ DB not ready','#c00');
  }
}

function autoSave(){
  clearTimeout(_autoSaveDeb);
  setSaveIndicator('⏳ Saving…','#888');
  _autoSaveDeb = setTimeout(()=>saveState(true), 1500);
}

async function loadState(){
  await initDb();
  if(_db){
    try{
      const pid = _currentProjectId;
      const base = 'projects/'+pid;
      const metaSnap = await _db.doc(base+'/meta').get();
      if(metaSnap && metaSnap.exists){
        const meta = metaSnap.data();
        // Load all parts
        const [inpSnap, stuSnap, loanSnap] = await Promise.all([
          _db.doc(base+'/inputs').get(),
          _db.doc(base+'/students').get(),
          _db.doc(base+'/loans').get()
        ]);
        // Load ledger chunks
        const numChunks = Math.ceil((meta.ledgerCount||24)/8);
        const ledgerSnaps = await Promise.all(
          Array.from({length:numChunks},(_,i)=>_db.doc(base+'/ledgers_'+i).get())
        );
        const allLedgers = ledgerSnaps.flatMap(s=>(s&&s.exists?s.data().ledgers:[]));
        const s = {
          inputs: inpSnap&&inpSnap.exists ? inpSnap.data().inputs : {},
          gStudents: stuSnap&&stuSnap.exists ? stuSnap.data().gStudents : null,
          gradeCapacity: stuSnap&&stuSnap.exists ? stuSnap.data().gradeCapacity : null,
          loanRows: loanSnap&&loanSnap.exists ? loanSnap.data().loanRows : null,
          expLedgers: allLedgers,
          ts: meta.ts
        };
        const ok = applyState(s);
        if(ok){
          const t = new Date(meta.ts).toLocaleString('en-IN');
          const pname = meta.projectName || _projects[pid]?.name || pid;
          setSaveIndicator('✅ "'+pname+'" loaded (saved '+t+')','#276749');
          return true;
        }
      }
      // Fall back: try legacy 'state/' path (migration for first-time users)
      const legacyMeta = await _db.doc('state/meta').get().catch(()=>null);
      if(legacyMeta && legacyMeta.exists && pid==='default'){
        const meta = legacyMeta.data();
        const [inpSnap, stuSnap, loanSnap] = await Promise.all([
          _db.doc('state/inputs').get(),
          _db.doc('state/students').get(),
          _db.doc('state/loans').get()
        ]);
        const numChunks = Math.ceil((meta.ledgerCount||24)/8);
        const ledgerSnaps = await Promise.all(
          Array.from({length:numChunks},(_,i)=>_db.doc('state/ledgers_'+i).get())
        );
        const allLedgers = ledgerSnaps.flatMap(s=>(s&&s.exists?s.data().ledgers:[]));
        const s = {
          inputs: inpSnap&&inpSnap.exists ? inpSnap.data().inputs : {},
          gStudents: stuSnap&&stuSnap.exists ? stuSnap.data().gStudents : null,
          gradeCapacity: stuSnap&&stuSnap.exists ? stuSnap.data().gradeCapacity : null,
          loanRows: loanSnap&&loanSnap.exists ? loanSnap.data().loanRows : null,
          expLedgers: allLedgers,
          ts: meta.ts
        };
        const ok = applyState(s);
        if(ok){
          const t = new Date(meta.ts).toLocaleString('en-IN');
          setSaveIndicator('✅ Migrated legacy data (saved '+t+')','#276749');
          // Migrate by saving under new path
          await saveState(true);
          return true;
        }
      }
    } catch(e){
      console.warn('[load] db load error:',e);
      setSaveIndicator('⚠️ Load error: '+e.message,'#c47a00');
    }
  }
  setSaveIndicator('🆕 No saved data — enter data and click 💾 Save','#888');
  return false;
}

function showToast(msg){
  let t=document.getElementById('_toast');
  if(!t){t=document.createElement('div');t.id='_toast';
    t.style.cssText='position:fixed;bottom:28px;left:50%;transform:translateX(-50%);background:#222;color:#fff;padding:10px 22px;border-radius:40px;font-size:13px;font-weight:600;z-index:9999;opacity:0;transition:opacity .25s;pointer-events:none;';
    document.body.appendChild(t);}
  t.textContent=msg;t.style.opacity='1';
  clearTimeout(t._tid);t._tid=setTimeout(()=>{t.style.opacity='0';},2200);
}

/* ── Download menu toggle ───────────────────────────────────── */
function toggleDlMenu(){
  const m=document.getElementById('dlMenu');
  m.style.display=m.style.display==='none'?'block':'none';
}
document.addEventListener('click',e=>{
  if(!e.target.closest('#dlMenu')&&!e.target.textContent.includes('Download')){
    const m=document.getElementById('dlMenu');
    if(m) m.style.display='none';
  }
});

/* ── PDF download (print dialog → Save as PDF) ──────────────── */
function downloadPDF(){
  document.getElementById('dlMenu').style.display='none';
  // Show all section panels (dashboard uses .sec / .on, not .tab-pane / .active)
  const secs=document.querySelectorAll('.sec');
  const hidden=[];
  secs.forEach(t=>{if(!t.classList.contains('on')){hidden.push(t);t.classList.add('on');}});
  // Also expand all expense heads so they print
  const origHead=activeExpHead;
  const allAutoMap=window._lastAutoMap||{};
  const N=+(document.getElementById('projYrs').value)||30;
  for(const h of EXP_HEADS){ activeExpHead=h.id; buildExpHeadContent(N,allAutoMap); }
  activeExpHead=origHead;
  const style=document.createElement('style');
  style.id='_print_style';
  style.textContent=`
    @media print{
      body{background:#fff!important;}
      .hdr,.tabbar{display:none!important;}
      .sec{display:block!important;page-break-before:always;}
      .sec:first-of-type{page-break-before:avoid;}
      .card{box-shadow:none!important;border:1px solid #ddd!important;}
      input,select{border:none!important;background:transparent!important;padding:0!important;}
      @page{size:A3 landscape;margin:15mm;}
    }`;
  document.head.appendChild(style);
  window.print();
  setTimeout(()=>{
    hidden.forEach(t=>t.classList.remove('on'));
    document.getElementById('_print_style')?.remove();
    // Restore active expense head
    buildExpHeadContent(N,allAutoMap);
  },1500);
}

/* ── Word (.doc) download via downloads capability ──────────── */
async function downloadWord(){
  document.getElementById('dlMenu').style.display='none';
  showToast('⏳ Building document…');

  // Temporarily show all sec panels
  const secs=document.querySelectorAll('.sec');
  const wasHidden=[];
  secs.forEach(t=>{if(!t.classList.contains('on')){wasHidden.push(t);t.classList.add('on');}});
  const origHead=activeExpHead;
  const allAutoMap=window._lastAutoMap||{};
  const N=+(document.getElementById('projYrs').value)||30;
  for(const h of EXP_HEADS){ activeExpHead=h.id; buildExpHeadContent(N,allAutoMap); }
  activeExpHead=origHead;

  const sections=[];
  document.querySelectorAll('.sec').forEach(pane=>{
    const label=pane.id.replace('tab-','').replace(/-/g,' ').toUpperCase();
    sections.push(`<h2 style="color:#e71d22;font-family:Arial;page-break-before:always">${label}</h2>`);
    pane.querySelectorAll('table').forEach(tbl=>{
      // Clone and strip inputs — replace with their values as plain text
      const clone=tbl.cloneNode(true);
      clone.querySelectorAll('input').forEach(inp=>{
        const span=document.createElement('span');
        span.textContent=inp.value;
        inp.replaceWith(span);
      });
      clone.querySelectorAll('button').forEach(b=>b.remove());
      sections.push(clone.outerHTML);
      sections.push('<br>');
    });
  });

  wasHidden.forEach(t=>t.classList.remove('on'));
  activeExpHead=origHead; buildExpHeadContent(N,allAutoMap);

  const html=`<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><style>body{font-family:Arial,sans-serif;font-size:9pt;}table{border-collapse:collapse;width:100%;margin-bottom:10pt;}td,th{border:1px solid #bbb;padding:3pt 4pt;font-size:7.5pt;}th{background:#c0392b;color:#fff;font-weight:bold;}h2{font-size:13pt;color:#c0392b;margin:14pt 0 5pt;}.tr-tot td{font-weight:bold;background:#f0f0f0;}</style></head><body><h1 style='font-size:16pt;color:#c0392b;font-family:Arial;'>SCHOOL PROJECTION DASHBOARD</h1><p style='color:#888;font-size:8pt;'>Generated: ${new Date().toLocaleString('en-IN')}</p><hr>${sections.join('')}</body></html>`;

  // Trigger a real .doc download via a Blob (works on any static host).
  try{
    const schoolName=(document.getElementById('schoolName')?.value||'School').replace(/[^\w\-]+/g,'_');
    const fname=schoolName+'_Projection_Dashboard.doc';
    // BOM + HTML; Word opens HTML-based .doc files natively.
    const blob=new Blob(['﻿'+html],{type:'application/msword'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url; a.download=fname;
    document.body.appendChild(a);
    a.click();
    setTimeout(()=>{ document.body.removeChild(a); URL.revokeObjectURL(url); },1500);
    showToast('✅ Word file downloaded — check your Downloads folder');
  } catch(e){
    console.warn('[word] download failed, opening in new tab:',e);
    const win=window.open('','_blank');
    if(win){
      win.document.write(html);
      win.document.close();
      showToast('✅ Opened in new tab — use File → Save As (.doc)');
    } else {
      showToast('⚠ Download blocked — allow downloads/pop-ups and try again');
    }
  }
}

window.addEventListener('load', async ()=>{
  // Build tables with defaults first so page looks right immediately
  const N=parseInt(document.getElementById('projYrs').value)||30;
  buildLoanInputTable();
  buildStaffRow(N);
  buildRevTable(N);
  buildRentTable(N);
  syncHeader();
  compute();
  // Load project list first, then load state for active project
  setSaveIndicator('⏳ Loading saved data…','#888');
  await loadProjectList();
  renderProjectsGrid();
  const restored = await loadState();
  if(restored){
    // Re-render with restored data
    const N2=parseInt(document.getElementById('projYrs').value)||30;
    buildLoanInputTable();
    buildStaffRow(N2);
    buildRevTable(N2);
    buildRentTable(N2);
    syncHeader();
    compute();
    showToast('✅ Data restored');
  }
});

/* ── PWA: register the service worker (offline app shell) ───── */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(err => {
      console.warn('[pwa] service worker registration failed:', err);
    });
  });
}
