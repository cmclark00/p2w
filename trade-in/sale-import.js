'use strict';
const start=document.getElementById('start'), report=document.getElementById('report');
start.onclick=async()=>{
  start.disabled=true;
  report.textContent='Checking saved decisions…';
  try {
    for (;;) {
      const res=await fetch('api.php?route=floor%2Fsale-import',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if (res.status===401 || res.status===403) {
        report.textContent='Sign in to the calculator, then resume here.';
        break;
      }
      if (!res.ok) throw new Error();
      const s=await res.json();
      if (typeof s.done!=='boolean') throw new Error();
      report.textContent=(s.done?'Complete':'Working')+' · '+s.scanned+' decisions checked · '+s.candidates+' eligible receipts · '+s.added+' listings added · '+s.verified+' with original verification · '+(s.added-s.verified)+' reference only · '+s.details+' with photos or seller text · '+s.cacheErrors+' cache errors';
      if (s.done) { start.textContent='Import complete'; return; }
    }
  } catch { report.textContent='Import paused. Resume to continue from the last batch.'; }
  start.disabled=false;
};
