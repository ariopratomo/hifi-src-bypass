/* Readback from Android-only Studio helper. Never fabricate capture data. */
(function(){
'use strict';
var $=function(id){return document.getElementById(id);},run=null;
var state={analysis:false,auto:false,base:'',rules:[],dacs:[],routes:[],routeTime:0,routeDac:'unknown',pending:false,history:[],frames:[],lastFrame:0,apps:{},live:null,raw:'',lastEq:''};
function txt(id,t){$(id).textContent=t;}
function message(t,warn){txt('studioMessage',t);$('studioMessage').dataset.tone=warn?'warn':'normal';}
function tone(id,name,t){$(id).dataset.tone=t;txt(id,name);}
function numeric(v,min,max){return typeof v==='string'&&/^-?\d+(?:\.\d+)?$/.test(v)&&Number(v)>=min&&Number(v)<=max;}
function vec(s,n,lo,hi){var a=String(s||'').split(',');return a.length===n&&a.every(function(v){return numeric(v,lo,hi);})?a.map(Number):null;}
function targetKey(k,v){return k==='app'?/^[1-9]\d{4,8}$/.test(v):k==='dac'&&/^[0-9a-f]{4}:[0-9a-f]{4}$/.test(v);}
function parseConfig(s){
  if(typeof s!=='string'||s.length>1000)return false;var p=s.split('|'),n=Number(p[1]);
  if([5,10,15].indexOf(p.length)<0||!/^[01]$/.test(p[0])||['10','20','31'].indexOf(p[1])<0||!numeric(p[2],-18,0)||!/^[01]$/.test(p[3])||!vec(p[4],n,-8,8))return false;
  if(p.length>=10&&(!numeric(p[5],-12,12)||!numeric(p[6],-18,-.5)||!numeric(p[7],1,100)||!numeric(p[8],20,1000)||!numeric(p[9],1,20)))return false;
  return p.length!==15||(/^[01]$/.test(p[10])&&!!vec(p[11],3,-36,-3)&&!!vec(p[12],3,1,8)&&!!vec(p[13],n,-6,6)&&!!vec(p[14],n,-6,6));
}
function clearCapture(){
  state.frames=[];state.lastFrame=0;
  $('studioFFT').setAttribute('d','');$('studioWave').setAttribute('d','');
  txt('studioPeak','—');txt('studioRMS','—');txt('studioClip','Peak belum diketahui');
  drawWaterfall();
}
function drawWaterfall(){
  var canvas=$('studioWaterfall');if(!canvas.getContext)return;
  var ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.clearRect(0,0,320,96);
  state.frames.forEach(function(frame,y){frame.forEach(function(v,i){
    if(v<0)return;ctx.fillStyle='hsl('+String(220-v*1.9)+',85%,'+String(10+v*.5)+'%)';ctx.fillRect(i*10,y*2,10,2);
  });});
}
function capture(p){
  if(!p||p[1]!=='capture'||!state.analysis){
    clearCapture();var code=!state.analysis?'off':p?p[1]:'waiting';
    var label={off:'Nonaktif',waiting:'Menunggu sesi',unsupported:'Tidak didukung / gagal',stopped:'Helper berhenti'}[code]||'Belum ada capture';
    tone('studioAnalyzerStatus',label,code==='unsupported'||code==='stopped'?'warn':'waiting');
    txt('studioCaptureInfo',p&&p[2]?p.slice(2).join('|'):'Belum ada capture aktual.');return;
  }
  var fft=vec(p[8],32,-1,100),wave=vec(p[9],64,-128,127);
  if(!fft||!wave||!numeric(p[2],1,2147483647)||!numeric(p[3],10000,999999999)||!numeric(p[4],8000,384000)||!numeric(p[5],128,1024)||!numeric(p[10],1,9999999999999)){
    clearCapture();tone('studioAnalyzerStatus','Data capture invalid','warn');return;
  }
  var ts=Number(p[10]);if(ts!==state.lastFrame){
    var d=state.captureSid!==p[2];if(d)state.frames=[];
    state.captureSid=p[2];state.lastFrame=ts;state.frames.unshift(fft);state.frames=state.frames.slice(0,48);drawWaterfall();
  }
  $('studioFFT').setAttribute('d',fft.map(function(v,i){return v<0?'':'M'+(i*10+5)+' 100V'+(100-v);}).join(' '));
  $('studioWave').setAttribute('d',wave.map(function(v,i){return (i?'L':'M')+(i*320/63).toFixed(2)+' '+(40-v*39/128).toFixed(2);}).join(' '));
  var peak=numeric(p[6],-96,0)?Number(p[6]):null,rms=numeric(p[7],-96,0)?Number(p[7]):null;
  txt('studioPeak',peak===null?'Tidak terbaca':peak.toFixed(1)+' dBFS');
  txt('studioRMS',rms===null?'Tidak terbaca':rms.toFixed(1)+' dBFS');
  txt('studioClip',peak===null?'Peak tidak tersedia; tidak dapat menilai clipping.':peak>=-1?'Peak capture dekat 0 dBFS; periksa headroom. Bukan bukti clipping output DAC.':'Peak capture di bawah −1 dBFS (bukan pengukuran hardware).');
  tone('studioAnalyzerStatus','Capture aktual · session '+p[2],'active');
  txt('studioCaptureInfo','UID '+p[3]+' · '+(Number(p[4])/1000)+' kHz capture · FFT '+p[5]+' · mono 8-bit · visualisasi relatif · '+new Date(ts).toLocaleTimeString());
}
function appLabel(uid){return state.apps[uid]||'UID '+uid;}
function parseLive(lines){
  var pcm=[],clock=[],policy=[],xruns=[],result='';
  lines.forEach(function(l){var p=l.split('|');
    if(p[0]==='PCM'&&numeric(p[4],8000,384000)&&/^(RUNNING|DRAINING)$/.test(p[3]))pcm.push((Number(p[4])/1000)+' kHz '+p[5]+' · ALSA');
    if(p[0]==='CLOCK'&&numeric(p[3],8000,384000))clock.push('≈ '+(Number(p[3])/1000)+' kHz · clock');
    if(p[0]==='POLICY'&&/^(mixer|direct|offload|android)$/.test(p[3])&&numeric(p[4],8000,384000))policy.push(p[3]+' · '+(Number(p[4])/1000)+' kHz');
    if(p[0]==='XRUN'&&/^\d+$/.test(p[1])&&/^[a-zA-Z0-9/]+$/.test(p[2]))xruns.push('card '+p[1]+' '+p[2]);
    if(p[0]==='RESULT')result=p[1];
  });
  if(result)return {usb:pcm.length?pcm.join(' / '):clock.length?clock.join(' / '):result==='no_usb'?'DAC tidak terlihat di kernel':'Hardware rate tidak terbaca',path:policy.length?policy.join(' / '):'Belum diketahui',policy:policy,xruns:xruns};
  return null;
}
function renderRoutes(){
  var routes=state.routes,apps=[];
  routes.forEach(function(r){var a=appLabel(r.uid);if(apps.indexOf(a)<0)apps.push(a);});
  txt('studioApp',apps.length?apps.join(' / '):'Tidak ada sesi USB teridentifikasi');
  txt('studioPath',routes.length?'Mixer USB · '+routes.map(function(r){return Number(r.rate)/1000+' kHz';}).filter(function(v,i,a){return a.indexOf(v)===i;}).join(' / '):state.live?state.live.path:'Belum diketahui');
  var verified=routes.filter(function(r){return r.verify==='verified';}).length;
  txt('studioDSP',routes.length?verified+' / '+routes.length+' sesi parameter terbaca':state.lastEq==='off'?'DSP nonaktif':'Belum terverifikasi');
  txt('studioUSB',state.live?state.live.usb:'Belum dibaca');
  txt('studioXrun',state.live?(state.live.xruns.length?'XRUN kernel teramati: '+state.live.xruns.join(', '):'Tidak ada XRUN pada snapshot ini (bukan jaminan nol drop).'):'XRUN belum diperiksa.');
  txt('studioDAC',state.dacs.length?state.dacs.join(', '):'ID belum terlihat');
  txt('studioRouteFresh',state.routeTime?'Route dibaca '+new Date(state.routeTime*1000).toLocaleTimeString()+' · '+(state.routeDac==='unknown'?'DAC tunggal tidak teridentifikasi':'DAC '+state.routeDac):'Belum ada bukti sesi yang segar.');
  var host=$('studioSessions');host.textContent='';
  routes.forEach(function(r){
    var row=document.createElement('div');row.className='studio-session';
    var name=document.createElement('strong');name.textContent=appLabel(r.uid)+' · sesi '+r.sid;
    var status=document.createElement('span');status.textContent=r.verify==='verified'?'DSP readback · '+r.count+' band · preamp '+r.gain+' dB · MBC '+(r.mbc==='1'?'on':'off'):'DSP belum terpasang';
    var profile=document.createElement('span');profile.textContent='Profil: '+(r.choice==='base'?'Dasar':r.choice);
    row.appendChild(name);row.appendChild(status);row.appendChild(profile);host.appendChild(row);
  });
  var key=[$('studioApp').textContent,$('studioPath').textContent,$('studioDSP').textContent,$('studioUSB').textContent,$('studioDAC').textContent,$('studioXrun').textContent].join(' | ');
  if(key!==state.historyKey){state.historyKey=key;state.history.unshift(new Date().toLocaleTimeString()+' · '+key);state.history=state.history.slice(0,20);}
  var list=$('studioHistory');list.textContent='';state.history.forEach(function(t){var el=document.createElement('div');el.className='studio-row';el.textContent=t;list.appendChild(el);});
}
function renderRules(){
  var sel=$('studioTarget'),old=sel.value;sel.textContent='';
  var blank=document.createElement('option');blank.value='';blank.textContent='Pilih target…';sel.appendChild(blank);
  var keys=[];
  state.dacs.forEach(function(d){if(keys.indexOf('dac|'+d)<0)keys.push('dac|'+d);});
  state.routes.forEach(function(r){if(keys.indexOf('app|'+r.uid)<0)keys.push('app|'+r.uid);});
  keys.forEach(function(key){var p=key.split('|'),o=document.createElement('option');o.value=key;o.textContent=p[0]==='dac'?'DAC · '+p[1]:'Aplikasi · '+appLabel(p[1]);sel.appendChild(o);});
  sel.value=keys.indexOf(old)>=0?old:'';
  var host=$('studioRules');host.textContent='';
  if(!state.rules.length){var empty=document.createElement('span');empty.textContent='Belum ada aturan.';host.appendChild(empty);}
  state.rules.forEach(function(r){var row=document.createElement('div');row.className='studio-row';var span=document.createElement('span');span.textContent=(r[0]==='app'?appLabel(r[1]):'DAC '+r[1])+' · '+r[2].split('|')[1]+' band';row.appendChild(span);var del=document.createElement('button');del.type='button';del.className='btn small ghost';del.textContent='Hapus';del.disabled=state.pending;del.addEventListener('click',function(){execute(['rule-delete',r[0],r[1]],'Aturan dihapus.');});row.appendChild(del);host.appendChild(row);});
}
function readReport(raw){
  var lines=String(raw||'').split(/\r?\n/),flags=null,analysis=null,routes=[],rules=[],dacs=[],time=0,dac='unknown',eq='',base='',conflicts=[],conflictChecked=false;
  lines.forEach(function(l){
    var p=l.split('|');
    if(p[0]==='EQ_CONFIG'&&parseConfig(p.slice(1).join('|')))base=p.slice(1).join('|');
    if(p[0]==='EQ_STATE')eq=p[1];
    if(p[0]==='STUDIO_CONFIG'&&/^[01]$/.test(p[1])&&/^[01]$/.test(p[2]))flags=[p[1]==='1',p[2]==='1'];
    if(p[0]==='STUDIO_ANALYSIS')analysis=p;
    if(p[0]==='STUDIO_CONFLICT'&&/^[A-Za-z0-9._-]+$/.test(p[1])&&/^[A-Za-z0-9._-]+$/.test(p[2]))conflicts.push(p[1]+' · '+p[2]);
    if(p[0]==='STUDIO_CONFLICT_RESULT'){conflictChecked=p[1]==='checked';if(p[1]==='unavailable')txt('studioConflicts','Folder modul tidak dapat diperiksa.');}
    if(p[0]==='STUDIO_DAC'&&targetKey('dac',p[1]))dacs.push(p[1]);
    if(p[0]==='STUDIO_ROUTES'&&numeric(p[1],1,9999999999)){time=Number(p[1]);dac=targetKey('dac',p[2])?p[2]:'unknown';}
    if(p[0]==='STUDIO_ROUTE'&&numeric(p[1],1,2147483647)&&numeric(p[2],10000,999999999)&&numeric(p[3],44100,384000)&&(/^(base|dac:[0-9a-f]{4}:[0-9a-f]{4}|app:[1-9]\d{4,8})$/).test(p[4])&&/^(verified|not-attached)$/.test(p[5]))routes.push({sid:p[1],uid:p[2],rate:p[3],choice:p[4],verify:p[5],gain:p[6],mbc:p[7],count:p[8]});
    if(p[0]==='STUDIO_RULE'&&targetKey(p[1],p[2])&&parseConfig(p.slice(3).join('|')))rules.push([p[1],p[2],p.slice(3).join('|')]);
    if(p[0]==='STUDIO_APP'&&targetKey('app',p[1])&&/^[A-Za-z0-9_.]+$/.test(p[2]))state.apps[p[1]]=state.apps[p[1]]?state.apps[p[1]].split(', ').indexOf(p[2])>=0?state.apps[p[1]]:state.apps[p[1]]+', '+p[2]:p[2];
  });
  var live=parseLive(lines);if(live)state.live=live;
  if(!flags){stale();return;}
  state.analysis=flags[0];state.auto=flags[1];state.routes=time?routes.slice(0,8):[];state.routeTime=time;state.routeDac=dac;state.rules=rules.slice(0,32);state.dacs=dacs;state.base=base||state.base;state.lastEq=eq||state.lastEq;
  if(conflictChecked)txt('studioConflicts',conflicts.length?'Potensi overlap: '+conflicts.join('; '):'Tidak ditemukan overlay audio umum pada modul lain. Bukan jaminan bebas konflik.');
  state.raw=lines.filter(function(l){return l.indexOf('STUDIO_ANALYSIS|capture|')!==0;}).join('\n');
  $('studioAnalyzer').checked=state.analysis;$('studioAuto').checked=state.auto;
  tone('studioStatus',state.auto?'Smart profile aktif':'Studio siap',state.auto?'active':'waiting');
  capture(analysis);renderRoutes();renderRules();
}
function lock(on){state.pending=on;var host=$('studioCard');if(host.querySelectorAll)Array.prototype.forEach.call(host.querySelectorAll('button,input,select,textarea'),function(e){e.disabled=on;});}
function execute(args,success,force){
  if(state.pending)return;
  lock(true);message('Mengirim kontrol Studio…',false);
  run(args).then(function(r){
    var raw=String(r&&r.stdout||'');
    if(!r||r.errno!==0||raw.indexOf('EQ_ERROR|')>=0)throw Error(raw.slice(0,160)||'Root command gagal');
    if(raw.indexOf('STUDIO_CONFIG|')<0)throw Error('Balasan Studio tidak lengkap');
    readReport(raw);if(window.HifiEQ){if(force)window.HifiEQ.forceRead(raw);else window.HifiEQ.readReport(raw,true);}
    message(success||'Status diperbarui.',false);
  }).catch(function(e){message(e.message||'Root command gagal',true);$('studioAnalyzer').checked=state.analysis;$('studioAuto').checked=state.auto;}).then(function(){lock(false);});
}
function backup(){
  if(!state.base){message('Cek Studio untuk membaca konfigurasi root dulu.',true);return;}
  $('studioText').value=JSON.stringify({schema:'hifi-studio-backup-v1',base:state.base,rules:state.rules,flags:[state.analysis,state.auto]},null,2);message('Backup siap disalin. Restore selalu nonaktif.',false);
}
function restore(){
  if(!$('studioConfirm').checked){message('Centang konfirmasi sebelum mengganti aturan.',true);return;}
  try{
    var b=JSON.parse($('studioText').value);if(!b||b.schema!=='hifi-studio-backup-v1'||!parseConfig(b.base)||!Array.isArray(b.rules)||b.rules.length>32)throw Error('Backup tidak valid');
    var args=['restore',b.base],seen={};
    b.rules.forEach(function(r){if(!Array.isArray(r)||r.length!==3||!targetKey(r[0],r[1])||!parseConfig(r[2])||r[2].charAt(0)!=='1'||seen[r[0]+'|'+r[1]])throw Error('Aturan backup invalid/duplikat');seen[r[0]+'|'+r[1]]=true;args=args.concat(r);});
    $('studioConfirm').checked=false;execute(args,'Backup dipulihkan dalam keadaan nonaktif.',true);
  }catch(e){message(e.message,true);}
}
function init(fn){
  run=fn;
  $('studioRefresh').addEventListener('click',function(){execute(['status'],'Status Studio diperbarui.');});
  $('studioAnalyzer').addEventListener('change',function(){execute(['studio',this.checked?'1':'0',state.auto?'1':'0'],'Pengaturan analyzer dikirim.');});
  $('studioAuto').addEventListener('change',function(){execute(['studio',state.analysis?'1':'0',this.checked?'1':'0'],'Smart profile diperbarui.');});
  function bypass(){execute(['emergency'],'DSP/analyzer dinonaktifkan; HiFi core tetap utuh.',true);}
  $('studioPure').addEventListener('click',bypass);$('studioEmergency').addEventListener('click',bypass);
  $('studioLoadMode').addEventListener('click',function(){
    var mode=$('studioMode').value;
    if(mode!=='custom'&&(!window.HifiEQ||!window.HifiEQ.selectMode(mode))){message('Editor EQ sedang sibuk.',true);return;}
    message('Mode dimuat. '+(state.auto?'Matikan Smart Profile bila ingin profil dasar dipakai. ':'')+'Terapkan dari Equalizer USB.',false);
    $('eqCard').scrollIntoView({behavior:'smooth',block:'start'});
  });
  $('studioSaveRule').addEventListener('click',function(){
    var p=$('studioTarget').value.split('|');
    if(!targetKey(p[0],p[1])){message('Pilih DAC/UID yang terdeteksi.',true);return;}
    if(window.HifiEQ&&window.HifiEQ.isDirty()){message('Terapkan pengaturan EQ dulu sebelum menyimpan aturan.',true);return;}
    execute(['rule-save',p[0],p[1]],'Profil dasar disimpan ke target.');
  });
  $('studioLookup').addEventListener('click',function(){var p=$('studioTarget').value.split('|');if(p[0]!=='app'||!targetKey(p[0],p[1])){message('Pilih target UID aplikasi.',true);return;}execute(['lookup',p[1]],'Cek daftar target untuk nama aplikasi; UID bersama dapat berisi beberapa paket.');});
  $('studioBackup').addEventListener('click',backup);$('studioRestore').addEventListener('click',restore);
  $('studioConflictCheck').addEventListener('click',function(){execute(['conflicts'],'Pemeriksaan overlap modul selesai.');});
  $('studioDoctor').addEventListener('click',function(){$('verificationHeading').scrollIntoView({behavior:'smooth',block:'start'});});
  $('studioDiag').addEventListener('click',function(){if(!state.raw){message('Cek Studio dahulu.',true);return;}$('studioText').value='HiFi Studio 2.0 RC\n'+new Date().toISOString()+'\n'+state.raw;message('Laporan siap disalin; tidak menyertakan FFT/waveform.',false);});
}
function readCapture(raw){
  var lines=String(raw||'').split(/\r?\n/),a=null,flags=null;
  lines.forEach(function(l){var p=l.split('|');if(p[0]==='STUDIO_CONFIG'&&/^[01]$/.test(p[1])&&/^[01]$/.test(p[2]))flags=p;if(p[0]==='STUDIO_ANALYSIS')a=p;});
  if(!flags||!a){staleCapture();return;}
  state.analysis=flags[1]==='1';state.auto=flags[2]==='1';$('studioAnalyzer').checked=state.analysis;$('studioAuto').checked=state.auto;capture(a);
}
function staleCapture(){clearCapture();tone('studioAnalyzerStatus','Data tidak segar','waiting');}
function stale(){state.routes=[];state.routeTime=0;state.live=null;state.dacs=[];clearCapture();tone('studioAnalyzerStatus','Data tidak segar','waiting');tone('studioStatus','Pantauan dijeda','waiting');renderRoutes();renderRules();}
window.HifiStudio={init:init,readReport:readReport,stale:stale,autoEnabled:function(){return state.auto;},analyzerEnabled:function(){return state.analysis;},readCapture:readCapture,staleCapture:staleCapture};
})();
