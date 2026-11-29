/* HiFi EQ Pro: native Android DSP control; curves are targets, not measurements. */
(function(){
'use strict';
var $=function(id){return document.getElementById(id);};
var centers={
  10:[31.5,63,125,250,500,1000,2000,4000,8000,16000],
  20:[31.5,44.5,63,89,125,177,250,354,500,707,1000,1414,2000,2828,4000,5657,8000,11314,16000,20000],
  31:[20,25,31.5,40,50,63,80,100,125,160,200,250,315,400,500,630,800,1000,1250,1600,2000,2500,3150,4000,5000,6300,8000,10000,12500,16000,20000]
};
var builtin=[
 {name:'Flat · netral',pre:0,filters:[]},
 {name:'Dawn MS · Reference',pre:-4,filters:[['LSC',105,-1.4,.7],['PK',174,-1.6,1.3],['PK',683,1.4,2.49],['PK',1426,-1.1,2.36],['PK',4556,-2,.87],['PK',6258,2.5,1.73]]},
 {name:'Dawn MS · Vocal Forward',pre:-4,filters:[['LSC',105,-2,.7],['PK',174,-2,1.3],['PK',683,1.4,2.49],['PK',2607,1.5,1.25],['PK',4556,-1.5,.87],['PK',6258,1.5,1.73]]},
 {name:'Dawn MS · Sub Bass',pre:-5,filters:[['LSC',70,2.5,.7],['PK',174,-1,1.3],['PK',683,.8,2.49],['PK',4556,-1.8,.87],['PK',6258,2,1.73]]},
 {name:'Dawn MS · Clarity',pre:-4,filters:[['LSC',105,-1.8,.7],['PK',174,-1.6,1.3],['PK',683,1.4,2.49],['PK',4556,-1.8,.87],['PK',6258,3,1.73],['HSC',10000,1,.7]]},
 {name:'Dawn MS · Relaxed',pre:-3,filters:[['LSC',105,-.5,.7],['PK',174,-.8,1.3],['PK',683,1,2.49],['PK',2607,-.8,1.2],['PK',4556,-2.5,.87],['HSC',9000,-1,.7]]},
 {name:'Warm',pre:-4,filters:[['LSC',150,2,.7],['PK',350,1.2,1],['HSC',7000,-1.5,.7]]},
 {name:'Deep Bass · sub-bass',pre:-6,filters:[['LSC',65,5,.7],['PK',180,-1.5,1.1]]},
 {name:'Punch · bass ketat',pre:-5,filters:[['PK',95,3,.9],['PK',260,-2,1.1],['PK',2600,1,.9]]},
 {name:'Vocal · podcast',pre:-4,filters:[['LSC',120,-3,.7],['PK',1800,2.5,.8],['HSC',9000,-1,.7]]},
 {name:'Acoustic · instrumental',pre:-4,filters:[['PK',250,-1.5,.8],['PK',2800,1.5,.8],['HSC',10000,1.5,.7]]},
 {name:'Rock',pre:-5,filters:[['PK',100,2.5,.8],['PK',350,-1.5,1],['PK',3200,2,1],['HSC',10000,1,.7]]},
 {name:'Pop',pre:-4,filters:[['LSC',100,2,.7],['PK',1800,1.8,1],['HSC',8500,1,.7]]},
 {name:'EDM / Hip-hop',pre:-6,filters:[['LSC',85,4.5,.7],['PK',310,-1.5,1],['HSC',10000,2,.7]]},
 {name:'Jazz · warm mids',pre:-3,filters:[['PK',170,1.5,.8],['PK',850,1,.9],['HSC',9000,-.8,.7]]},
 {name:'Gaming · detail',pre:-4,filters:[['LSC',115,-2,.7],['PK',2500,2.5,.8],['PK',6500,1,1]]},
 {name:'Anti-fatigue · treble lembut',pre:-3,filters:[['PK',3500,-2,1],['HSC',6500,-3,.7]]},
 {name:'Air · bright',pre:-4,filters:[['LSC',130,-1,.7],['HSC',8500,3,.7]]}
];
var state={enabled:false,count:10,pre:0,limiter:true,balance:0,threshold:-1,attack:1,release:80,ratio:20,mbc:false,mbcThreshold:[-18,-18,-18],mbcRatio:[2,2,2],left:Array(10).fill(0),right:Array(10).fill(0),gains:centers[10].map(function(){return 0;}),dirty:false,loaded:false,pending:false};
var execRoot=null,currentConfig='',customs=[],filters=[],lastStatus='off',comparison=null;
var quickIds=['eqSub','eqBass','eqMid','eqTreble','eqAir'];
var dynamics={eqThreshold:['threshold',-18,-.5],eqRatio:['ratio',1,20],eqAttack:['attack',1,100],eqRelease:['release',20,1000]};
var storageKey='hifi-eq-custom-v1';
function txt(id,t){$(id).textContent=t;}
function finite(n,min,max){return typeof n==='number'&&isFinite(n)&&n>=min&&n<=max;}
function round(n){return Math.round(n*100)/100;}
function db(n){return (n>0?'+':'')+String(round(n))+' dB';}
function clamp(n,lo,hi){return Math.max(lo,Math.min(hi,n));}
function cents(){return centers[state.count];}
function validCount(c){return c===10||c===20||c===31;}
function headroom(){var max=0;state.gains.forEach(function(g,i){max=Math.max(max,clamp(g+state.left[i],-8,8),clamp(g+state.right[i],-8,8));});return Math.min(state.pre,max>0?-max-1:0);}
function msg(t,err){txt('eqMessage',t);$('eqMessage').dataset.tone=err?'warn':'normal';}
function dirty(){state.dirty=true;msg('Perubahan belum diterapkan. Tekan Terapkan EQ.',false);}
function labelHz(n){return n>=1000?round(n/1000)+'k':n+' Hz';}
function balanceText(){return state.balance===0?'Tengah':(state.balance<0?'Kiri · kanan ':'Kanan · kiri ')+db(-Math.abs(state.balance));}
function graph(){
  var cs=cents(),lo=cs[0],hi=cs[cs.length-1];
  var d=state.gains.map(function(g,i){var x=16+288*Math.log(cs[i]/lo)/Math.log(hi/lo);return (i?'L':'M')+x.toFixed(2)+' '+(56-g*5).toFixed(2);}).join(' ');
  $('eqCurve').setAttribute('d',d);txt('eqMinHz',labelHz(lo));txt('eqMaxHz',labelHz(hi));txt('eqEffective',db(headroom()));
}
function clearFilterSource(){if(filters.length){filters=[];renderFilters();}}
function renderControls(){
  $('eqEnabled').checked=state.enabled;$('eqCount').value=String(state.count);
  $('eqPreamp').value=String(state.pre);txt('eqPreampValue',db(state.pre));$('eqLimiter').checked=state.limiter;
  $('eqBalance').value=String(state.balance);txt('eqBalanceValue',balanceText());
  Object.keys(dynamics).forEach(function(id){$(id).value=String(state[dynamics[id][0]]);});
  var host=$('eqBands');host.textContent='';
  state.gains.forEach(function(g,i){
    var row=document.createElement('div');row.className='eq-band';
    var name=document.createElement('span');name.textContent=labelHz(cents()[i]);row.appendChild(name);
    var slider=document.createElement('input');slider.type='range';slider.min='-8';slider.max='8';slider.step='.1';slider.value=String(g);slider.setAttribute('aria-label','Gain '+name.textContent);row.appendChild(slider);
    var number=document.createElement('input');number.type='number';number.min='-8';number.max='8';number.step='.01';number.value=String(g);number.setAttribute('aria-label','Gain presisi dB '+name.textContent);row.appendChild(number);
    function set(value){if(!finite(value,-8,8)){number.value=String(state.gains[i]);msg('Gain harus −8 hingga +8 dB.',true);return;}state.gains[i]=round(value);slider.value=number.value=String(state.gains[i]);clearFilterSource();graph();dirty();}
    slider.addEventListener('input',function(){set(Number(slider.value));});
    number.addEventListener('change',function(){set(number.value.trim()===''?NaN:Number(number.value));});
    host.appendChild(row);
  });
  renderAdvanced();
  graph();
}
function renderAdvanced(){
  $('eqMbc').checked=state.mbc;
  for(var i=0;i<3;i++){
    $('eqMbcThreshold'+i).value=String(state.mbcThreshold[i]);$('eqMbcRatio'+i).value=String(state.mbcRatio[i]);
  }
  var host=$('eqStereoBands');host.textContent='';
  cents().forEach(function(h,i){
    var row=document.createElement('div');row.className='eq-stereo-row';
    var name=document.createElement('span');name.textContent=labelHz(h);row.appendChild(name);
    ['left','right'].forEach(function(ch){
      var input=document.createElement('input');input.type='number';input.min='-6';input.max='6';input.step='.1';input.value=String(state[ch][i]);input.setAttribute('aria-label',(ch==='left'?'Kiri ':'Kanan ')+labelHz(h));
      input.addEventListener('change',function(){var v=input.value.trim()===''?NaN:Number(input.value);if(!finite(v,-6,6)){input.value=String(state[ch][i]);msg('Trim L/R harus −6 sampai +6 dB.',true);return;}state[ch][i]=round(v);graph();dirty();});
      row.appendChild(input);
    });host.appendChild(row);
  });
}
function coefficients(type,fc,gain,q){
  var A=Math.pow(10,gain/40),w=2*Math.PI*fc/48000,cos=Math.cos(w),sin=Math.sin(w),alpha=sin/(2*q),k=2*Math.sqrt(A)*alpha;
  if(type==='LSC')return [A*((A+1)-(A-1)*cos+k),2*A*((A-1)-(A+1)*cos),A*((A+1)-(A-1)*cos-k),(A+1)+(A-1)*cos+k,-2*((A-1)+(A+1)*cos),(A+1)+(A-1)*cos-k];
  if(type==='HSC')return [A*((A+1)+(A-1)*cos+k),-2*A*((A-1)+(A+1)*cos),A*((A+1)+(A-1)*cos-k),(A+1)-(A-1)*cos+k,2*((A-1)-(A+1)*cos),(A+1)-(A-1)*cos-k];
  if(type==='NO')return [1,-2*cos,1,1+alpha,-2*cos,1-alpha];
  return [1+alpha*A,-2*cos,1-alpha*A,1+alpha/A,-2*cos,1-alpha/A];
}
function filterGain(f,hz){
  if(f[4]===false)return 0;
  var b=coefficients(f[0],f[1],f[2],f[3]),w=2*Math.PI*hz/48000;
  var nr=b[0]+b[1]*Math.cos(w)+b[2]*Math.cos(2*w),ni=-b[1]*Math.sin(w)-b[2]*Math.sin(2*w);
  var dr=b[3]+b[4]*Math.cos(w)+b[5]*Math.cos(2*w),di=-b[4]*Math.sin(w)-b[5]*Math.sin(2*w);
  return 10*Math.log(Math.max(1e-12,(nr*nr+ni*ni)/(dr*dr+di*di)))/Math.LN10;
}
function validFilter(f){return Array.isArray(f)&&(f.length===4||f.length===5)&&/^(PK|LSC|HSC|NO)$/.test(f[0])&&finite(f[1],20,20000)&&finite(f[2],-24,24)&&finite(f[3],.1,20)&&(f.length===4||typeof f[4]==='boolean');}
function project(fs,count){
  var clipped=false;
  var gains=centers[count].map(function(hz){var d=fs.reduce(function(a,f){return a+filterGain(f,hz);},0);if(d<-8||d>8)clipped=true;return round(clamp(d,-8,8));});
  return {gains:gains,clipped:clipped};
}
function interp(points,hz){if(hz<=points[0][0])return points[0][1];for(var i=1;i<points.length;i++){if(hz<=points[i][0]){var a=points[i-1],b=points[i],t=Math.log(hz/a[0])/Math.log(b[0]/a[0]);return a[1]+t*(b[1]-a[1]);}}return points[points.length-1][1];}
function vector(v,n,lo,hi){return Array.isArray(v)&&v.length===n&&v.every(function(x){return finite(x,lo,hi);});}
function validProfile(p){
  if(!p||['hifi-eq-v1','hifi-eq-v2','hifi-eq-v3'].indexOf(p.schema)<0||!validCount(p.count)||!finite(p.preamp,-18,0)||typeof p.limiter!=='boolean'||!vector(p.gains,p.count,-8,8))return false;
  if(p.schema==='hifi-eq-v1')return true;
  if(!finite(p.balance,-12,12)||!finite(p.threshold,-18,-.5)||!finite(p.attack,1,100)||!finite(p.release,20,1000)||!finite(p.ratio,1,20)||!Array.isArray(p.filters)||p.filters.length>20||!p.filters.every(validFilter))return false;
  return p.schema==='hifi-eq-v2'||(typeof p.mbc==='boolean'&&vector(p.mbcThreshold,3,-36,-3)&&vector(p.mbcRatio,3,1,8)&&vector(p.left,p.count,-6,6)&&vector(p.right,p.count,-6,6));
}
function profile(){return {schema:'hifi-eq-v3',count:state.count,preamp:round(state.pre),limiter:state.limiter,gains:state.gains.map(round),balance:round(state.balance),threshold:round(state.threshold),attack:round(state.attack),release:round(state.release),ratio:round(state.ratio),filters:filters.map(function(f){return f.slice();}),mbc:state.mbc,mbcThreshold:state.mbcThreshold.map(round),mbcRatio:state.mbcRatio.map(round),left:state.left.map(round),right:state.right.map(round)};}
function assignProfile(p){
  if(!validProfile(p))throw Error('Format preset tidak valid');
  state.count=p.count;state.pre=round(p.preamp);state.limiter=p.limiter;state.gains=p.gains.map(round);
  var v2=p.schema!=='hifi-eq-v1',v3=p.schema==='hifi-eq-v3';state.balance=v2?round(p.balance):0;state.threshold=v2?round(p.threshold):-1;state.attack=v2?round(p.attack):1;state.release=v2?round(p.release):80;state.ratio=v2?round(p.ratio):20;
  state.mbc=v3?p.mbc:false;state.mbcThreshold=v3?p.mbcThreshold.map(round):[-18,-18,-18];state.mbcRatio=v3?p.mbcRatio.map(round):[2,2,2];state.left=v3?p.left.map(round):Array(p.count).fill(0);state.right=v3?p.right.map(round):Array(p.count).fill(0);
  filters=(v2?p.filters:[]).map(function(f){return f.slice();});renderControls();renderFilters();
}
function loadProfile(p){assignProfile(p);dirty();}
function loadCustom(){try{var c=JSON.parse(localStorage.getItem(storageKey)||'[]');customs=Array.isArray(c)?c.filter(function(v){return v&&typeof v.name==='string'&&v.name.length<=64&&validProfile(v.profile);}).slice(0,40):[];}catch(e){customs=[];}}
function saveCustom(next){localStorage.setItem(storageKey,JSON.stringify(next));customs=next;presetOptions();}
function presetOptions(){
  var host=$('eqPreset');host.textContent='';var blank=document.createElement('option');blank.value='';blank.textContent='Pilih preset…';host.appendChild(blank);
  builtin.forEach(function(p,i){var o=document.createElement('option');o.value='b'+i;o.textContent=p.name;host.appendChild(o);});
  customs.forEach(function(p,i){var o=document.createElement('option');o.value='c'+i;o.textContent='Custom · '+p.name;host.appendChild(o);});
}
function renderFilters(){
  var host=$('eqFilters');host.textContent='';
  filters.forEach(function(f,i){
    var row=document.createElement('div');row.className='eq-filter-row';
    var enableLabel=document.createElement('label');enableLabel.className='eq-filter-enable';var enable=document.createElement('input');enable.type='checkbox';enable.checked=f[4]!==false;enable.addEventListener('change',function(){f[4]=enable.checked;filterEdited();});enableLabel.appendChild(enable);var note=document.createElement('span');note.textContent='Filter '+(i+1)+' aktif';enableLabel.appendChild(note);row.appendChild(enableLabel);
    var type=document.createElement('select');[['PK','Bell / Peak'],['LSC','Low shelf'],['HSC','High shelf'],['NO','Notch (target)']].forEach(function(p){var o=document.createElement('option');o.value=p[0];o.textContent=p[1];type.appendChild(o);});type.value=f[0];type.setAttribute('aria-label','Tipe filter '+(i+1));type.addEventListener('change',function(){f[0]=type.value;renderFilters();filterEdited();});row.appendChild(type);
    [[1,'Frekuensi Hz',20,20000,1],[2,'Gain dB',-24,24,.1],[3,'Q',.1,20,.01]].forEach(function(a){
      var label=document.createElement('label');label.textContent=a[1];var input=document.createElement('input');input.type='number';input.min=a[2];input.max=a[3];input.step=a[4];input.value=f[a[0]];input.disabled=f[0]==='NO'&&a[0]===2;input.addEventListener('change',function(){var v=input.value.trim()===''?NaN:Number(input.value);if(!finite(v,a[2],a[3])){input.value=f[a[0]];msg('Nilai filter di luar rentang.',true);return;}f[a[0]]=v;filterEdited();});label.appendChild(input);row.appendChild(label);
    });
    var del=document.createElement('button');del.type='button';del.className='btn small ghost';del.textContent='Hapus';del.addEventListener('click',function(){filters.splice(i,1);renderFilters();filterEdited();});row.appendChild(del);host.appendChild(row);
  });
}
function filterEdited(){doProject();}
function doProject(){if(!filters.every(validFilter))throw Error('Filter tidak valid');var r=project(filters,state.count);state.gains=r.gains;renderControls();dirty();msg(r.clipped?'Sebagian gain target dibatasi ±8 dB. Periksa kurva lalu terapkan.':'Kurva target dikonversi ke '+state.count+' band. Tekan Terapkan EQ.',r.clipped);}
function sameGains(a,b){return a.length===b.length&&a.every(function(g,i){return g===b[i];});}
function toArgs(p,en){return ['set',en?'1':'0',String(p.count),String(p.preamp),p.limiter?'1':'0',p.gains.join(','),String(p.balance),String(p.threshold),String(p.attack),String(p.release),String(p.ratio),p.mbc?'1':'0',p.mbcThreshold.join(','),p.mbcRatio.join(','),p.left.join(','),p.right.join(',')];}
function hydrate(p){
  var c=p.split('|');if([5,10,15].indexOf(c.length)<0||!/^[01]$/.test(c[0])||!/^[01]$/.test(c[3]))return;
  var n=Number(c[1]);if(!validCount(n))return;
  var obj={schema:'hifi-eq-v3',count:n,preamp:Number(c[2]),limiter:c[3]==='1',gains:c[4].split(',').map(Number),balance:c.length>=10?Number(c[5]):0,threshold:c.length>=10?Number(c[6]):-1,attack:c.length>=10?Number(c[7]):1,release:c.length>=10?Number(c[8]):80,ratio:c.length>=10?Number(c[9]):20,filters:[],mbc:c.length===15&&c[10]==='1',mbcThreshold:c.length===15?c[11].split(',').map(Number):[-18,-18,-18],mbcRatio:c.length===15?c[12].split(',').map(Number):[2,2,2],left:c.length===15?c[13].split(',').map(Number):Array(n).fill(0),right:c.length===15?c[14].split(',').map(Number):Array(n).fill(0)};
  if(!validProfile(obj))return;
  if(!state.dirty&&(!state.loaded||p!==currentConfig)){
    if(state.count===obj.count&&sameGains(state.gains,obj.gains)&&state.loaded)obj.filters=filters;
    else try{var saved=JSON.parse(localStorage.getItem('hifi-eq-current-v2')||'null');if(saved&&saved.config===p&&validProfile(saved.profile)&&Array.isArray(saved.profile.filters))obj.filters=saved.profile.filters;}catch(e){}
    state.enabled=c[0]==='1';assignProfile(obj);state.loaded=true;
  }
  currentConfig=p;
}
function status(code,a,t,g,message){
  lastStatus=code;
  var name={off:'Nonaktif',stopping:'Melepas DSP',stopped:'Helper berhenti',starting:'Memulai / menerapkan',waiting:'Menunggu sesi USB',attached:'DSP terpasang',partial:'Sebagian sesi terpasang',unsupported:'DSP belum didukung / gagal',error:'Gagal',stalled:'Helper tidak merespons'}[code]||'Status belum diketahui';
  $('eqStatus').dataset.tone=code==='attached'?'active':(code==='off'||code==='waiting'||code==='starting'?'waiting':'warn');txt('eqStatus',name);
  txt('eqEngineStatus',code==='attached'?a+' dari '+t+' sesi · parameter native terbaca. Tes A/B untuk mengonfirmasi audio.':code==='waiting'?(message==='Audio policy unavailable'?'Rute Android belum bisa dibaca. EQ belum terpasang.':'Putar media melalui mixer USB; direct/exclusive tidak diproses.'):code==='off'?'EQ tidak memproses audio.':message||'');
  txt('eqHardwareGain',code==='attached'||code==='partial'?'Preamp profil dasar: '+db(Number(g)):'');
}
function readReport(raw,force){if(state.pending&&!force)return;String(raw||'').split(/\r?\n/).forEach(function(l){if(l.indexOf('EQ_CONFIG|')===0)hydrate(l.substring(10));if(l.indexOf('EQ_STATE|')===0){var p=l.split('|');status(p[1],p[2],p[3],p[4],p.slice(5).join('|'));txt('eqChecked','Dibaca '+new Date().toLocaleTimeString());}});}
function setLocked(locked){
  var card=$('eqCard');if(card.querySelectorAll)Array.prototype.forEach.call(card.querySelectorAll('button,input,select,textarea'),function(el){if(locked){el.dataset.wasDisabled=el.disabled?'1':'0';el.disabled=true;}else if(el.dataset.wasDisabled!==undefined){el.disabled=el.dataset.wasDisabled==='1';delete el.dataset.wasDisabled;}});
}
function execute(args,p,done){
  if(state.pending)return;
  state.pending=true;setLocked(true);
  if(p){status('starting',0,0,0,'Menunggu konfirmasi engine');msg('Mengirim pengaturan ke engine Android…',false);}
  execRoot(args).then(function(r){
    if(!r||r.errno!==0||String(r.stdout||'').indexOf('EQ_ERROR|')>=0)throw Error(String(r&&r.stdout||'Root command gagal').trim().slice(0,180));
    var lines=String(r.stdout||'').split(/\r?\n/),configLine=lines.filter(function(l){return l.indexOf('EQ_CONFIG|')===0;})[0],stateLine=lines.filter(function(l){return l.indexOf('EQ_STATE|')===0;})[0];
    if(!configLine||!stateLine)throw Error('Balasan engine tidak lengkap; tekan Cek DSP');
    if(p&&configLine.substring(10)!==args.slice(1).join('|'))throw Error('Konfigurasi belum dikonfirmasi; tekan Cek DSP');
    if(p){
      state.dirty=false;state.loaded=true;currentConfig=configLine.substring(10);
      try{localStorage.setItem('hifi-eq-current-v2',JSON.stringify({config:currentConfig,profile:p}));}catch(e){}
    }
    readReport(r.stdout,true);if(window.HifiStudio)window.HifiStudio.readReport(r.stdout);
    msg(p?'Pengaturan dikirim. Tunggu status DSP terpasang.':'Status DSP diperbarui.',false);if(done)done(true);
  }).catch(function(e){status('error',0,0,0,e.message||'Root command gagal');msg('Root command gagal: '+e.message,true);if(done)done(false);})
  .then(function(){state.pending=false;setLocked(false);});
}
function apply(done){var p=profile();if(!validProfile(p)){msg('Pengaturan tidak valid.',true);return;}execute(toArgs(p,state.enabled),p,done);}
function clearComparison(){comparison=null;txt('eqAB','Bandingkan flat (A/B)');txt('eqTest','Tes preamp −15 dB');}
function compare(kind){
  if(state.pending)return;
  if(window.HifiStudio&&window.HifiStudio.autoEnabled()){msg('Matikan Smart Profile sebelum A/B atau tes preamp.',true);return;}
  if(comparison&&comparison.kind===kind){var old=comparison;assignProfile(old.profile);state.enabled=old.enabled;renderControls();dirty();apply(function(ok){if(ok)clearComparison();});return;}
  if(comparison){msg('Pulihkan profil sebelum memulai tes lain.',true);return;}
  if(kind==='ab'&&(!state.enabled||state.dirty||(lastStatus!=='attached'&&lastStatus!=='partial'))){msg('Terapkan profil dan tunggu status DSP terpasang sebelum A/B.',true);return;}
  comparison={kind:kind,profile:profile(),enabled:state.enabled};
  if(kind==='ab'){state.pre=headroom();state.gains=cents().map(function(){return 0;});state.left=Array(state.count).fill(0);state.right=Array(state.count).fill(0);filters=[];txt('eqAB','Pulihkan EQ (A)');}
  else{state.pre=Math.min(state.pre,-15);state.enabled=true;txt('eqTest','Pulihkan profil sebelum tes');}
  renderControls();renderFilters();dirty();apply();
}
function parseText(raw){
  if(raw.length>20000)throw Error('Teks terlalu panjang');
  if(raw.trim().charAt(0)==='{'){var parsed=JSON.parse(raw);if(!validProfile(parsed))throw Error('JSON preset tidak valid');return {profile:parsed,clipped:false};}
  var lines=raw.split(/\r?\n/),pre=0,fs=[],points=null,seen=0;
  var num='(-?[0-9]+(?:\\.[0-9]+)?)';
  var preRe=new RegExp('^Preamp:\\s*'+num+'\\s*dB$','i');
  var fRe=new RegExp('^Filter\\s*\\d*:\\s*(ON|OFF)\\s+(PK|LSC|HSC|LS|HS|NO|NOTCH)\\s+Fc\\s+'+num+'\\s*Hz(?:\\s+Gain\\s+'+num+'\\s*dB)?\\s+Q\\s+'+num+'$','i');
  lines.forEach(function(line){
    line=line.trim();if(!line||line.charAt(0)==='#')return;seen++;
    var m=preRe.exec(line);if(m){pre=Number(m[1]);if(!finite(pre,-18,0))throw Error('Preamp di luar rentang −18 hingga 0 dB');return;}
    if(/^GraphicEQ:/i.test(line)){
      if(points||fs.length)throw Error('Jangan campur GraphicEQ dan filter');
      points=line.replace(/^GraphicEQ:\s*/i,'').replace(/;\s*$/,'').split(';').map(function(pair){var a=pair.trim().split(/\s+/).map(Number);if(a.length!==2||!finite(a[0],10,40000)||!finite(a[1],-40,40))throw Error('Titik GraphicEQ tidak valid');return a;});
      if(points.length<2||points.length>500||points.some(function(a,i){return i>0&&a[0]<=points[i-1][0];}))throw Error('Frekuensi GraphicEQ harus urut dan unik');return;
    }
    m=fRe.exec(line);if(!m||points)throw Error('Format tidak didukung: '+line.slice(0,90));
    var type=m[2].toUpperCase();type={LS:'LSC',HS:'HSC',NOTCH:'NO'}[type]||type;
    if(m[4]===undefined&&type!=='NO')throw Error('Gain filter wajib diisi');
    var f=[type,Number(m[3]),m[4]===undefined?0:Number(m[4]),Number(m[5]),m[1].toUpperCase()==='ON'];
    if(fs.length>=20||!validFilter(f))throw Error('Filter tidak valid atau lebih dari 20');fs.push(f);
  });
  if(!seen||(!fs.length&&!points))throw Error('Tidak ada kurva EQ pada teks');
  var p=profile(),r;
  p.preamp=pre;p.filters=fs;
  if(points){var clipped=false;p.gains=centers[p.count].map(function(h){var g=interp(points,h);if(g<-8||g>8)clipped=true;return round(clamp(g,-8,8));});r={clipped:clipped};}
  else{r=project(fs,p.count);p.gains=r.gains;}
  return {profile:p,clipped:r.clipped};
}
function init(run){
  execRoot=run;loadCustom();presetOptions();renderControls();renderFilters();
  $('eqPreset').addEventListener('change',function(){var v=this.value;if(!v)return;try{if(v[0]==='b'){var b=builtin[Number(v.slice(1))],p=profile();p.preamp=b.pre;p.filters=b.filters.map(function(f){return f.slice();});p.gains=project(p.filters,p.count).gains;p.balance=0;p.threshold=-1;p.attack=1;p.release=80;p.ratio=20;p.limiter=true;p.mbc=false;p.mbcThreshold=[-18,-18,-18];p.mbcRatio=[2,2,2];p.left=Array(p.count).fill(0);p.right=Array(p.count).fill(0);loadProfile(p);}else{var custom=customs[Number(v.slice(1))];$('eqName').value=custom.name;loadProfile(custom.profile);}}catch(e){msg(e.message,true);}});
  $('eqEnabled').addEventListener('change',function(){state.enabled=this.checked;dirty();});
  $('eqLimiter').addEventListener('change',function(){state.limiter=this.checked;dirty();});
  $('eqPreamp').addEventListener('input',function(){state.pre=round(Number(this.value));txt('eqPreampValue',db(state.pre));graph();dirty();});
  $('eqBalance').addEventListener('input',function(){state.balance=round(Number(this.value));txt('eqBalanceValue',balanceText());dirty();});
  Object.keys(dynamics).forEach(function(id){$(id).addEventListener('change',function(){var d=dynamics[id],v=this.value.trim()===''?NaN:Number(this.value);if(!finite(v,d[1],d[2])){this.value=String(state[d[0]]);msg('Nilai dynamics tidak valid.',true);return;}state[d[0]]=round(v);dirty();});});
  $('eqMbc').addEventListener('change',function(){state.mbc=this.checked;dirty();});
  for(var i=0;i<3;i++)(function(i){
    [['eqMbcThreshold','mbcThreshold',-36,-3],['eqMbcRatio','mbcRatio',1,8]].forEach(function(d){
      $(d[0]+i).addEventListener('change',function(){var v=this.value.trim()===''?NaN:Number(this.value);if(!finite(v,d[2],d[3])){this.value=String(state[d[1]][i]);msg('Nilai MBC tidak valid.',true);return;}state[d[1]][i]=round(v);dirty();});
    });
  })(i);
  $('eqStereoReset').addEventListener('click',function(){state.left=Array(state.count).fill(0);state.right=Array(state.count).fill(0);renderAdvanced();graph();dirty();});
  $('eqDynamicsReset').addEventListener('click',function(){state.balance=0;state.threshold=-1;state.attack=1;state.release=80;state.ratio=20;state.limiter=true;state.mbc=false;state.mbcThreshold=[-18,-18,-18];state.mbcRatio=[2,2,2];renderControls();dirty();});
  $('eqCount').addEventListener('change',function(){var old=cents(),g=state.gains.slice(),l=state.left.slice(),r=state.right.slice(),count=Number(this.value);if(!validCount(count))return;state.count=count;function resize(a){var points=old.map(function(v,i){return [v,a[i]];});return centers[count].map(function(h){return round(interp(points,h));});}state.left=resize(l);state.right=resize(r);if(filters.length){doProject();}else{var points=old.map(function(v,i){return [v,g[i]];});state.gains=centers[count].map(function(h){return round(interp(points,h));});renderControls();dirty();}});
  $('eqApply').addEventListener('click',function(){clearComparison();apply();});$('eqCheck').addEventListener('click',function(){execute(['status'],null);});
  $('eqOff').addEventListener('click',function(){clearComparison();state.enabled=false;renderControls();apply();});
  $('eqAB').addEventListener('click',function(){compare('ab');});
  $('eqTest').addEventListener('click',function(){compare('test');});
  $('eqFlat').addEventListener('click',function(){var p=profile();p.gains=cents().map(function(){return 0;});p.preamp=0;p.filters=[];p.balance=0;p.threshold=-1;p.attack=1;p.release=80;p.ratio=20;p.limiter=true;p.mbc=false;p.mbcThreshold=[-18,-18,-18];p.mbcRatio=[2,2,2];p.left=Array(p.count).fill(0);p.right=Array(p.count).fill(0);loadProfile(p);quickIds.forEach(function(id){$(id).value='0';txt(id+'Value','0 dB');});});
  quickIds.forEach(function(id){$(id).addEventListener('input',function(){txt(id+'Value',db(Number(this.value)));});});
  $('eqQuickApply').addEventListener('click',function(){var v=quickIds.map(function(id){return Number($(id).value);});filters=[['LSC',65,v[0],.7],['PK',150,v[1],.85],['PK',1800,v[2],.75],['PK',5600,v[3],.8],['HSC',10000,v[4],.7]];renderFilters();doProject();});
  $('eqAddFilter').addEventListener('click',function(){if(filters.length>=20){msg('Maksimal 20 filter target.',true);return;}filters.push(['PK',1000,0,1,true]);renderFilters();filterEdited();});
  $('eqClearFilters').addEventListener('click',function(){filters=[];renderFilters();filterEdited();});
  $('eqProject').addEventListener('click',function(){try{doProject();}catch(e){msg(e.message,true);}});
  $('eqSave').addEventListener('click',function(){var name=$('eqName').value.trim().slice(0,64);if(!name){msg('Masukkan nama preset.',true);return;}var p=profile();if(!validProfile(p)){msg('Preset tidak valid.',true);return;}var next=customs.slice(),i=next.map(function(v){return v.name;}).indexOf(name),record={name:name,profile:p};if(i>=0)next[i]=record;else{if(next.length>=40){msg('Maksimal 40 preset lokal.',true);return;}next.push(record);i=next.length-1;}try{saveCustom(next);$('eqPreset').value='c'+i;msg('Preset tersimpan.',false);}catch(e){msg('Penyimpanan WebUI tidak tersedia. Gunakan ekspor JSON.',true);}});
  $('eqDelete').addEventListener('click',function(){var v=$('eqPreset').value;if(v.charAt(0)!=='c'){msg('Pilih preset custom yang ingin dihapus.',true);return;}var i=Number(v.slice(1)),next=customs.slice();if(i<0||i>=next.length)return;next.splice(i,1);try{saveCustom(next);$('eqPreset').value='';msg('Preset custom dihapus.',false);}catch(e){msg('Gagal menghapus preset.',true);}});
  $('eqExport').addEventListener('click',function(){$('eqJson').value=JSON.stringify(profile(),null,2);msg('JSON siap disalin.',false);});
  $('eqExportAPO').addEventListener('click',function(){$('eqJson').value='Preamp: '+headroom()+' dB\nGraphicEQ: '+cents().map(function(h,i){return h+' '+state.gains[i];}).join('; ');msg('Kurva GraphicEQ siap disalin. Balance dan limiter hanya di JSON.',false);});
  $('eqImport').addEventListener('click',function(){try{var r=parseText($('eqJson').value);loadProfile(r.profile);msg(r.clipped?'Impor berhasil; sebagian gain dibatasi ±8 dB. Tekan Terapkan EQ.':'Preset diimpor. Tekan Terapkan EQ.',r.clipped);}catch(e){msg(e.message||'Impor gagal',true);}});
}
function selectMode(mode){
  if(state.pending)return false;
  var index={studio:0,audiophile:1,cinematic:7,gaming:15,night:16,custom:0}[mode];
  if(index===undefined)return false;
  var b=builtin[index],p=profile();p.count=20;p.preamp=Math.min(b.pre,-3);p.filters=b.filters.map(function(f){return f.slice();});p.gains=project(p.filters,20).gains;p.left=Array(20).fill(0);p.right=Array(20).fill(0);p.balance=0;p.mbc=mode==='night';p.mbcThreshold=[-24,-24,-24];p.mbcRatio=[3,3,3];p.limiter=true;p.ratio=20;p.threshold=-1;p.attack=1;p.release=80;
  state.enabled=true;loadProfile(p);clearComparison();return true;
}
window.HifiEQ={init:init,readReport:readReport,selectMode:selectMode,forceRead:function(raw){if(!state.pending){clearComparison();state.dirty=false;state.loaded=false;readReport(raw,true);}},isDirty:function(){return state.dirty;},stale:function(){if(!state.pending){lastStatus='unknown';$('eqStatus').dataset.tone='waiting';txt('eqStatus','Cek DSP');txt('eqEngineStatus','Status terakhir mungkin sudah berubah. Tekan Cek DSP atau lanjutkan pemantauan.');txt('eqHardwareGain','');}}};
})();
