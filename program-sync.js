/* Clinic app -> Program portal. One thing comes back: active/inactive set in the Client App Admin (applyTasks).
   While staff have the clinic app unlocked, sends a short summary (last visit, last payment, medications bought) for
   program patients and recent medication buyers to a staff-only table. Uses the Program portal sign-in on this browser.
   Never writes to the clinic vault itself; active/inactive goes through the clinic app's own save. */
(function(){
  "use strict";
  var URL_="https://fmpgaggrxnuypvsqhfan.supabase.co";
  var KEY="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtcGdhZ2dyeG51eXB2c3FoZmFuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM2Mzk0NDEsImV4cCI6MjA5OTIxNTQ0MX0.7r6PW2BGOUWtNcZW87G6z_yE5VP3OhQuDQDccAcqK1k";
  var AUTH="alphaprogram_auth", WINDOW_DAYS=90, EVERY=60000;
  // filed as Medication (or named like a treatment) but nothing a client takes on a schedule
  var NOT_MED=/gift|consult|shape ?scale|body ?scan|\bscans?\b|monitoring|membership|dues|services|custom amount|discount|\btips?\b|shipping|blood ?work|\blabs?\b|needle|syringe|koeppel/i;
  // still filed as Treatment, but a medication by name
  var DRUG=/\btrt\b|testosterone|tirz|semag|reta(trutide)?\b|bpc|\btb-?\s?500|cjc|\bipa\b|morelin|mots|ss-?\s?31|\bnad|ghk|kpv|\bfoy\b|igf|epitalon|kisspeptin|pt-?\s?141|\baod\b|dsip|semax|selank|thymosin|glutathione|\bhcg\b|enclomiphene|anastrozole/i;
  var TRT=/\btrt\b|testosterone|\btest cyp/i;
  var client=null, busy=false, last={}, primed=false;
  function parse(k,d){ try{ var v=JSON.parse((window.__vaultMem||{})[k]||"null"); return v==null?d:v; }catch(e){ return d; } }
  function pad(n){ return (n<10?"0":"")+n; }
  function iso(d){ return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
  function okDate(s){ return /^\d{4}-\d{2}-\d{2}$/.test(s||""); }

  function buildSummaries(patients, txns, catalog, enrolled, today, cutoff, trtCut){
    trtCut=trtCut||cutoff; var cat={}, by={}, out={};
    catalog.forEach(function(p){ if(p && p.name) cat[p.name.toLowerCase()]=p.cat||""; });
    txns.forEach(function(t){ if(t && t.type==="sale" && t.clientId && okDate(t.date) && t.date<=today) (by[t.clientId]=by[t.clientId]||[]).push(t); });
    function isMed(l){ var n=(l.name||"").trim(); if(!n || l.gcSell || NOT_MED.test(n)) return false; var c=cat[n.toLowerCase()]||l.cat||""; return c==="Medication" || ((c==="Treatment"||!c) && DRUG.test(n)); }
    patients.forEach(function(p){
      if(!p || !p.id || !p.name) return;
      var sales=by[p.id]||[], meds={}, pay={}, trt=null, bought=null, tdays={};
      sales.forEach(function(t){
        (t.items||[]).forEach(function(l){ if(!l || !isMed(l)) return; var n=l.name.trim(), q=+l.qty||1, m=meds[n];
          if(!m || t.date>m.date) meds[n]={name:n,date:t.date,qty:q}; else if(t.date===m.date) m.qty+=q; });
        var paid=t.billAcct?0:(+t.total||0)-(+t.arAmount||0);
        if(paid>0.004) pay[t.date]=(pay[t.date]||0)+paid;
        if((t.items||[]).some(function(l){ return l && TRT.test(l.name||"") && !l.gcSell && !NOT_MED.test(l.name||""); })){ tdays[t.date]=1; if(!bought||t.date>bought) bought=t.date; if(paid>0.004 && (!trt||t.date>trt)) trt=t.date; }
      });
      var list=Object.keys(meds).map(function(k){ return meds[k]; }).sort(function(a,b){ return a.date<b.date?1:a.date>b.date?-1:a.name<b.name?-1:1; });
      if(!enrolled[p.id] && !bought && !(p.active!==false && list.length && list[0].date>=cutoff)) return;   // anyone who ever bought testosterone is kept, to see when patients leave
      var vs=(p.visitLog||[]).filter(function(v){ return v && okDate(v.date) && v.date<=today; }).sort(function(a,b){ return a.date<b.date?1:a.date>b.date?-1:0; });
      // next booked appointment, if the clinic app knows of one
      var next=(p.appts||[]).filter(function(a){ return a && okDate(a.date) && a.date>today && !/cancel|no.?show|resched/i.test(a.status||""); }).concat((p.visitLog||[]).filter(function(v){ return v && okDate(v.date) && v.date>today; })).map(function(a){ return a.date; }).sort()[0]||null;
      var pd=Object.keys(pay).sort().pop()||null;
      out[p.id]={client_id:p.id, name:p.name, phone:p.phone||null, email:p.email||null,
        last_visit_date:vs.length?vs[0].date:null, last_visit_type:vs.length?(vs[0].type||null):null,
        last_payment_date:pd, last_payment_amount:pd?Math.round(pay[pd]*100)/100:null, meds:list,
        trt_paid_date:trt, trt_paid_amount:trt?Math.round(pay[trt]*100)/100:null, next_appt_date:next, pos_active:p.active!==false, pos_inactive_reason:p.active===false?((p.inactiveReason||"")+(p.inactiveReason==="Other"&&p.inactiveDetail?": "+p.inactiveDetail:"")).slice(0,60)||null:null, trt_dates:Object.keys(tdays).sort(),
        last_labs_date:(vs.filter(function(v){ return v.type==="Blood work"; })[0]||{}).date||null};
    });
    return out;
  }
  window.__programBuild=buildSummaries;

  function loadLib(){ return new Promise(function(res,rej){ if(window.supabase && window.supabase.createClient) return res(window.supabase);
    var s=document.createElement("script"); s.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/dist/umd/supabase.min.js";
    s.onload=function(){ res(window.supabase); }; s.onerror=function(){ rej(new Error("Could not load the sync library")); }; document.head.appendChild(s); }); }
  async function all(q){ var out=[], n=0; for(;;){ var r=await q().range(n,n+999); if(r.error) throw r.error; out=out.concat(r.data||[]); if((r.data||[]).length<1000) return out; n+=1000; } }
  function sig(r){ return JSON.stringify([r.name,r.phone||null,r.email||null,r.last_visit_date,r.last_visit_type||null,r.last_payment_date,r.last_payment_amount==null?null:+r.last_payment_amount,(r.meds||[]).map(function(m){ return [m.name,m.date,+m.qty]; }),r.trt_paid_date||null,r.trt_paid_amount==null?null:+r.trt_paid_amount,r.next_appt_date||null,r.last_labs_date||null,r.pos_active==null?null:r.pos_active,r.pos_inactive_reason||null,r.trt_dates||null]); }

  // reasons as the clinic app words them
  var WHY={"Cost":"Too expensive","No longer interested":"Stopped treatment","Moved away":"Moved away","Went to another clinic":"Went to a new provider","Side effects":"Side effects / health reasons","Medical reason":"Side effects / health reasons","Could not reach them":"Lost contact / no response","Unhappy with results":"Unhappy with results","Finished, goals met":"Goals met / completed"};
  async function applyTasks(){
    if(typeof window.__setClientActive!=="function") return;
    var r=await client.from("program_pos_tasks").select("*").is("applied_at",null).order("created_at"); if(r.error) throw r.error;
    for(var i=0;i<(r.data||[]).length;i++){ var k=r.data[i]; if(!(window.__curEmail && window.__curEmail())) return;
      var res=window.__setClientActive(k.client_id, k.active, WHY[k.reason]||"Other", WHY[k.reason]?"":(k.reason&&k.reason!=="Other"?k.reason:"Set in the Client App Admin")); if(res==="busy") return;   // someone has a form open: next minute
      var u=await client.from("program_pos_tasks").update({applied_at:new Date().toISOString(),result:res}).eq("id",k.id); if(u.error) throw u.error; }
  }

  /* contact notes saved in the Client App Admin go into the client's contact history in the POS */
  async function applyContacts(){
    if(typeof window.__addClientContact!=="function") return;
    var r=await client.from("program_contacts").select("id,who,at,contacted_on,how,result,note,follow_up_on,by_email").is("pos_copied_at",null).neq("how","status").order("at").limit(200); if(r.error) throw r.error;
    for(var i=0;i<(r.data||[]).length;i++){ var k=r.data[i]; if(!(window.__curEmail && window.__curEmail())) return;
      var res=/^p:/.test(k.who||"")?"not in the POS":window.__addClientContact(k.who,{date:k.contacted_on||String(k.at).slice(0,10), how:k.how, result:k.result, note:k.note, followUp:k.follow_up_on, by:(k.by_email||"").split("@")[0], ext:k.id});
      if(res==="busy") return;   // someone has a form open: next minute
      var u=await client.from("program_contacts").update({pos_copied_at:new Date().toISOString(), pos_result:res}).eq("id",k.id); if(u.error) throw u.error; }
  }

  async function run(){
    if(busy || !(window.__curEmail && window.__curEmail())) return;
    var signedIn=false; try{ signedIn=!!localStorage.getItem(AUTH); }catch(e){}
    if(!signedIn) return;
    var patients=parse("alphaperf_patients",[]), txns=parse("alphaperf_txns",[]);
    if(!patients.length || !txns.length) return;   // nothing loaded yet: never act on an empty app
    busy=true;
    try{
      if(!client) client=(await loadLib()).createClient(URL_,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false,storageKey:AUTH}});
      var s=(await client.auth.getSession()).data.session; if(!s) return;
      var st=await client.from("program_staff").select("user_id").eq("user_id",s.user.id).maybeSingle(); if(st.error||!st.data) return;
      await applyTasks(); await applyContacts(); patients=parse("alphaperf_patients",[]);
      var enrolled={}; (await all(function(){ return client.from("program_patients").select("client_id").not("client_id","is",null).order("id"); })).forEach(function(r){ enrolled[r.client_id]=1; });
      if(!primed){ (await all(function(){ return client.from("program_clinic").select("*").order("client_id"); })).forEach(function(r){ last[r.client_id]=sig(r); }); primed=true; }
      var now=new Date(), cut=new Date(); cut.setDate(cut.getDate()-WINDOW_DAYS); var tcut=new Date(); tcut.setDate(tcut.getDate()-180);   // testosterone: also catch people who stopped paying
      // clients already sent are kept up to date too, so an edited or deleted sale corrects the portal
      var keep=Object.assign({},enrolled); Object.keys(last).forEach(function(k){ keep[k]=1; });
      var rows=buildSummaries(patients,txns,parse("alphaperf_regprod_mjs",[]).concat(parse("alphaperf_regprod_alpha",[])),keep,iso(now),iso(cut),iso(tcut));
      var ch=Object.keys(rows).filter(function(k){ return last[k]!==sig(rows[k]); });
      if(!(window.__curEmail && window.__curEmail())) return;   // locked while we were working
      for(var i=0;i<ch.length;i+=200){
        var part=ch.slice(i,i+200).map(function(k){ return Object.assign({synced_at:new Date().toISOString()},rows[k]); });
        var r=await client.from("program_clinic").upsert(part,{onConflict:"client_id"}); if(r.error) throw r.error;
        part.forEach(function(x){ last[x.client_id]=sig(x); });
      }
      window.__programSyncInfo={at:new Date().toISOString(),sent:ch.length,error:""};
    }catch(e){ primed=false; window.__programSyncInfo={at:new Date().toISOString(),sent:0,error:String(e&&e.message||e)}; console.warn("[program-sync]",e&&e.message||e); }
    finally{ busy=false; }
  }
  /* link to the Client App Admin; goes back to its window if this one opened it (or was opened by it) */
  if(!window.name) window.name="alphapos";
  var lk=document.getElementById("clientAppLink");
  if(lk) lk.onclick=function(){ var w=window.open("","alphaprogram"), blank=true; if(!w) return; try{ blank=w.location.href==="about:blank"; }catch(e){ blank=false; } if(blank) w.location.href=new URL("program.html",location.href).href; w.focus(); };
  window.__programSync=run;
  setTimeout(run,8000); setInterval(run,EVERY);
})();
