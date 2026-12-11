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
  // Reset all state to a blank slate for the new project
  resetToBlank();
  if(typeof setRentMode==='function') setRentMode('formula'); // sync rent toggle UI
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

// A brand-new project starts completely blank — no pre-filled numbers on any
// tab. Placeholders still hint at typical values, and the calculations/charts
// stay at zero until the user enters data manually.
function resetToBlank(){
  // 1) Clear every user-entered field (identity, investment, fees, staffing, rent).
  const BLANK_IDS = [
    'schoolName','city','baseYr','totalCap','avgSal','salEsc','epfRate',
    'feeHike','feeFreq','feeHikeRev','feeFreqRev','admCharge','transFee',
    'rentArea','rentBase','rentGST','rentEscPct','rentEscFreq','rentGSTm','rentCapSqFt',
    'interiorCost','deposit','equity'
  ];
  BLANK_IDS.forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  // 2) Keep only the structural choices the model needs to draw its tables.
  const yEl=document.getElementById('projYrs'); if(yEl) yEl.value='30';
  const bEl=document.getElementById('board');   if(bEl) bEl.selectedIndex=0;
  // 3) Year-1 fees blank (gFee1 is the source of truth; also clear any live inputs).
  gFee1 = GRADES.map(()=>null);
  GRADES.forEach((_,gi)=>{ const el=document.getElementById('fy1_'+gi); if(el) el.value=''; });
  // 4) No students / no staff yet. Capacity keeps a sensible default so the
  //    student grid stays editable (cells lock only when capacity is 0).
  gStudents = GRADES.map(()=>Array(MAX_YRS).fill(0));
  gradeCapacity = GRADES.map(()=>160);
  staffArr = Array(MAX_YRS).fill(0);
  gFees = GRADES.map(()=>Array(MAX_YRS).fill(null));
  // 5) One empty loan row.
  loanRows = [{name:'Loan 1', takenYr:1, amt:0, rate:0, tenure:10, repayStartYr:1}];
  // 6) Rent zeroed, formula mode.
  rentMode = 'formula';
  rentArr = Array(MAX_YRS).fill(0);
  rentManualArr = Array(MAX_YRS).fill(0);
  // 7) Expense ledgers: keep the heads/labels, zero every value.
  expLedgers.forEach(l=>{ l.yr1=0; l.esc=0; l.mode='formula'; l.manualVals=[]; l.manualOverride=false; });
}
// Back-compat alias (older call sites).
function resetToDefaults(){ resetToBlank(); }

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
      <div style="font-size:17px;font-weight:650;color:var(--ink);margin-bottom:14px;">Rename project</div>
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
      <div style="font-size:16px;font-weight:650;color:${isActive?'var(--red)':'var(--ink)'};margin-bottom:4px;">${p.name||id}</div>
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
    gFee1: gFee1.map(v=>(v==null||v==='')?null:+v),
    staffArr: [...staffArr],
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
  if(el){ el.textContent=msg; el.style.color=color||'var(--ink-m)'; }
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
    // Year-1 fees: prefer the stored gFee1; fall back to legacy fy1_ inputs; else keep current.
    if(s.gFee1 && Array.isArray(s.gFee1)){
      gFee1 = GRADES.map((_,gi)=>{ const v=s.gFee1[gi]; return (v==null||v==='')?null:+v; });
    } else if(s.inputs){
      const hasLegacy = GRADES.some((_,gi)=>s.inputs['fy1_'+gi]!==undefined);
      if(hasLegacy) gFee1 = GRADES.map((_,gi)=>{ const v=s.inputs['fy1_'+gi]; return (v==null||v==='')?null:+v; });
    }
    if(s.staffArr && Array.isArray(s.staffArr)) staffArr = s.staffArr.map(v=>+v||0);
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
      setSaveIndicator('✅ Saved "'+pname+'" at '+t+' ('+sizeKB+'KB)','var(--ink-m)');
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
          setSaveIndicator('✅ "'+pname+'" loaded (saved '+t+')','var(--ink-m)');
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
          setSaveIndicator('✅ Migrated legacy data (saved '+t+')','var(--ink-m)');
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
  // Charts render at 0px while their tab is hidden. Now that every section is
  // visible, resize them so they actually paint into the printed/PDF output.
  try{ if(typeof charts==='object') Object.values(charts).forEach(c=>{try{c.resize();c.update('none');}catch(e){}}); }catch(e){}
  const style=document.createElement('style');
  style.id='_print_style';
  style.textContent=`
    @media print{
      body{background:#fff!important;}
      .hdr,.tabbar{display:none!important;}
      .sec{display:block!important;page-break-before:always;}
      .sec:first-of-type{page-break-before:avoid;}
      .card{box-shadow:none!important;border:1px solid #ddd!important;page-break-inside:avoid;}
      input,select{border:none!important;background:transparent!important;padding:0!important;}
      .g2{display:grid!important;grid-template-columns:1fr 1fr!important;gap:10px!important;}
      .chart-wrap{height:320px!important;page-break-inside:avoid;}
      .chart-wrap canvas{width:100%!important;height:100%!important;}
      @page{size:A3 landscape;margin:15mm;}
    }`;
  document.head.appendChild(style);
  // Give Chart.js a moment to finish resizing before the print snapshot.
  setTimeout(()=>{
    window.print();
    setTimeout(()=>{
      hidden.forEach(t=>t.classList.remove('on'));
      document.getElementById('_print_style')?.remove();
      // Restore active expense head + chart sizes for on-screen view
      buildExpHeadContent(N,allAutoMap);
      try{ if(typeof charts==='object') Object.values(charts).forEach(c=>{try{c.resize();}catch(e){}}); }catch(e){}
    },800);
  },350);
}

/* ── Word (.doc) download ───────────────────────────────────── */
/* Produces a clean, readable Word document:
   • Overview rendered as field/value tables (no orphan headings)
   • Every data table, with inputs flattened to plain text
   • All board charts embedded as images (via a single-file MHTML package,
     which Word renders reliably — base64 <img> alone is not dependable)
   • Landscape, zebra-striped tables and section banners for readability
   Empty sections are skipped entirely, so there are no "title then blank space". */
async function downloadWord(){
  document.getElementById('dlMenu').style.display='none';
  showToast('⏳ Building document…');

  // Make sure every section is populated (expense sub-heads) and visible so the
  // charts have a real size to snapshot from.
  const secs=document.querySelectorAll('.sec');
  const wasHidden=[];
  secs.forEach(t=>{if(!t.classList.contains('on')){wasHidden.push(t);t.classList.add('on');}});
  const origHead=activeExpHead;
  const allAutoMap=window._lastAutoMap||{};
  const N=+(document.getElementById('projYrs').value)||30;
  for(const h of EXP_HEADS){ activeExpHead=h.id; buildExpHeadContent(N,allAutoMap); }
  activeExpHead=origHead; buildExpHeadContent(N,allAutoMap);

  // Snapshot the charts to PNG (resize first — they are 0px while hidden).
  try{ if(typeof charts==='object') Object.values(charts).forEach(c=>{try{c.resize();c.update('none');}catch(e){}}); }catch(e){}
  await new Promise(r=>setTimeout(r,350));
  const CHART_DEFS=[
    ['cRevExp','Revenue vs Total Expenses (₹ Cr)'],
    ['cPL','Net P&L & Cumulative (₹ Cr)'],
    ['cStudents','Student Strength vs Capacity'],
    ['cCF','Cumulative Cashflow (₹ Cr)'],
    ['cDSCR','DSCR by Year (Debt Coverage)'],
    ['cRentPct','Rent % of Revenue'],
  ];
  const chartImgs=[]; // {title, dataUrl}
  CHART_DEFS.forEach(([id,title])=>{
    const c=(typeof charts==='object')?charts[id]:null;
    if(!c) return;
    try{
      const dataUrl=c.toBase64Image('image/png',1);
      if(dataUrl && dataUrl.indexOf('base64,')>-1 && dataUrl.length>2000){
        chartImgs.push({title, dataUrl});
      }
    }catch(e){ /* skip a chart that won't snapshot */ }
  });

  // ── helpers ────────────────────────────────────────────────
  const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const val=id=>{const el=document.getElementById(id);if(!el)return '';if(el.tagName==='SELECT')return el.options[el.selectedIndex]?.text||'';return el.value||'';};
  // Flatten a live table into clean Word HTML (inputs/selects → text, drop buttons/styles,
  // keep .tr-tot so totals stay bold).
  const cleanTable=tbl=>{
    const clone=tbl.cloneNode(true);
    clone.removeAttribute('id'); clone.removeAttribute('style');
    clone.querySelectorAll('input').forEach(inp=>{const s=document.createElement('span');s.textContent=inp.value;inp.replaceWith(s);});
    clone.querySelectorAll('select').forEach(sel=>{const s=document.createElement('span');s.textContent=sel.options[sel.selectedIndex]?.text||'';sel.replaceWith(s);});
    clone.querySelectorAll('button').forEach(b=>b.remove());
    clone.querySelectorAll('*').forEach(el=>{
      const keep=el.classList&&el.classList.contains('tr-tot');
      el.removeAttribute('style'); el.removeAttribute('id'); el.removeAttribute('title');
      el.removeAttribute('class'); if(keep) el.setAttribute('class','tr-tot');
    });
    return clone.outerHTML;
  };
  const kv=rows=>{const r=rows.filter(x=>String(x[1]).trim()!=='');return r.length?`<table class="kv">${r.map(x=>`<tr><td class="k">${esc(x[0])}</td><td class="v">${esc(x[1])}</td></tr>`).join('')}</table>`:'';};

  const blocks=[];
  const addSection=(title,bodyHtml)=>{ if(bodyHtml&&bodyHtml.trim()) blocks.push(`<div class="sblk"><h2>${esc(title)}</h2>${bodyHtml}</div>`); };

  // ── OVERVIEW (field/value, not an empty heading) ────────────
  const projYrsVal=(document.getElementById('projYrs')||{}).value||''; // numeric, e.g. "30"
  const sub=(title,rows)=>{const t=kv(rows);return t?`<h3>${esc(title)}</h3>${t}`:'';};
  const ovBody =
    sub('School Identity',[
      ['School Name',val('schoolName')],['Board',val('board')],['City / Location',val('city')],
      ['Base Year',val('baseYr')],['Projection Period',projYrsVal?projYrsVal+' Years':''],
      ['Total Student Capacity',val('totalCap')],
    ])+
    sub('Investment',[
      ['Interior / Fit-out Cost (₹ Cr)',val('interiorCost')],['Security Deposit (₹ Cr)',val('deposit')],
      ['Total Loan Amount',val('totalLoanDisp')],['Equity / Own Contribution (₹ Cr)',val('equity')],
    ])+
    sub('Fees & Staffing',[
      ['Default Fee Hike (%)',val('feeHike')],['Fee Hike Every (Years)',val('feeFreq')],
      ['Transport Fee / Student (₹/yr)',val('transFee')],['One-time Admission Fee (₹)',val('admCharge')],
      ['Avg Monthly Salary — Y1 (₹)',val('avgSal')],['Salary Escalation (%/yr)',val('salEsc')],
      ['EPF Employer Rate (%)',val('epfRate')],
    ]);
  addSection('Project Overview', ovBody);

  // ── DATA SECTIONS — each card's heading + its tables ─────────
  const DATA_SECS=[
    ['tab-expenses','Expenses'],
    ['tab-revenue','Revenue'],
    ['tab-rental','Rental'],
    ['tab-loan','Loan'],
    ['tab-summary','Summary'],
    ['tab-cashflow','Cashflow & IRR'],
  ];
  DATA_SECS.forEach(([pid,title])=>{
    const pane=document.getElementById(pid);
    if(!pane) return;
    let body='';
    pane.querySelectorAll('.card').forEach(card=>{
      const tables=[...card.querySelectorAll('table')].filter(t=>t.querySelector('td'));
      if(!tables.length) return; // skip cards that carry no data → no orphan headings
      const hd=card.querySelector('.card-hd');
      const hdTxt=hd?(hd.textContent||'').trim():'';
      if(hdTxt) body+=`<h3>${esc(hdTxt)}</h3>`;
      tables.forEach(tbl=>{ body+=`<div class="twrap">${cleanTable(tbl)}</div>`; });
    });
    addSection(title, body);
  });

  // ── CHARTS (embedded as data-URI images; Word/Writer render these inline) ──
  if(chartImgs.length){
    const body=chartImgs.map(c=>`<div class="chart"><h3>${esc(c.title)}</h3><img src="${c.dataUrl}" width="620"></div>`).join('');
    addSection('Charts', body);
  }

  // restore on-screen view
  wasHidden.forEach(t=>t.classList.remove('on'));
  activeExpHead=origHead; buildExpHeadContent(N,allAutoMap);
  try{ if(typeof charts==='object') Object.values(charts).forEach(c=>{try{c.resize();}catch(e){}}); }catch(e){}

  const schoolDisp=val('schoolName')||'School Projection';
  const css=`
    @page{size:A4 landscape;margin:14mm;mso-page-orientation:landscape;}
    body{font-family:'Segoe UI',Arial,sans-serif;font-size:10.5pt;color:#1c1c1c;}
    h1{font-size:20pt;color:#12503b;margin:0 0 2pt;}
    .meta{color:#6b6b6b;font-size:9pt;margin:0 0 12pt;}
    h2{font-size:15pt;color:#ffffff;background:#12503b;padding:6pt 10pt;margin:0 0 10pt;}
    h3{font-size:11.5pt;color:#12503b;margin:14pt 0 5pt;border-bottom:1px solid #cdddd4;padding-bottom:2pt;}
    .sblk{page-break-before:always;}
    .sblk:first-of-type{page-break-before:avoid;}
    table{border-collapse:collapse;width:100%;margin:0 0 12pt;}
    td,th{border:1px solid #c9c9c9;padding:4pt 6pt;font-size:8.5pt;text-align:right;vertical-align:top;}
    th{background:#eaf2ee;color:#12503b;font-weight:bold;text-align:center;}
    td:first-child,th:first-child{text-align:left;}
    tr.tr-tot td{font-weight:bold;background:#e4efe9;}
    table.kv{width:auto;min-width:55%;}
    table.kv td{font-size:10pt;text-align:left;}
    table.kv td.k{font-weight:bold;color:#333;background:#f3f6f4;width:280px;}
    .chart{margin:0 0 16pt;page-break-inside:avoid;}
    .chart img{border:1px solid #d9d9d9;}
  `;
  const bodyHtml=`<h1>${esc(schoolDisp)} — Financial Projection</h1>`+
    `<p class="meta">Malpani Group ${projYrsVal?projYrsVal+'-Year ':''}Financial Model &nbsp;&middot;&nbsp; Generated: ${esc(new Date().toLocaleString('en-IN'))}</p>`+
    blocks.join('');
  const html=`<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'><head><meta charset='utf-8'><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>90</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]--><style>${css}</style></head><body>${bodyHtml}</body></html>`;

  try{
    const fn=(val('schoolName')||'School').replace(/[^\w\-]+/g,'_');
    const fname=fn+'_Projection_Dashboard.doc';
    // BOM + HTML; Word & Writer open HTML-based .doc files and render the
    // embedded data-URI chart images inline.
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
    if(win){ win.document.write(html); win.document.close(); showToast('✅ Opened in new tab — use File → Save As (.doc)'); }
    else showToast('⚠ Download blocked — allow downloads/pop-ups and try again');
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
