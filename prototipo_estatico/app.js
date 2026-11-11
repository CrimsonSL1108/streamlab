/* PulseTV – prototipo.
   Todo lo "real" usa localStorage + BroadcastChannel + WebRTC entre pestañas del mismo navegador.
   Cuando exista backend, cada bloque marcado con [BACKEND] se sustituye por llamadas a la API. */

// ───────── utilidades ─────────
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = n => n>=1000 ? (n/1000).toFixed(n>=10000?0:1).replace('.0','')+' mil' : String(n);
const hueOf = s => [...s].reduce((a,c)=>(a*31+c.charCodeAt(0))%360, 7);
const grad = h => `linear-gradient(135deg,hsl(${h} 70% 45%),hsl(${(h+50)%360} 70% 25%))`;
const LS = {
  get(k,d){ try{ const v=localStorage.getItem('ptv:'+k); return v==null?d:JSON.parse(v); }catch{ return d; } },
  set(k,v){ try{ localStorage.setItem('ptv:'+k, JSON.stringify(v)); }catch{} },
  del(k){ try{ localStorage.removeItem('ptv:'+k); }catch{} },
};
function toast(msg){
  const t=document.createElement('div'); t.className='toast'; t.textContent=msg;
  $('#toasts').appendChild(t); setTimeout(()=>t.remove(),4500);
}

// ───────── datos de demostración ─────────
const CATS = [
  { id:'just-chatting', name:'Charlando', icon:'💬', hue:280 },
  { id:'shooters', name:'Shooters', icon:'🎯', hue:10 },
  { id:'moba', name:'MOBA', icon:'⚔️', hue:210 },
  { id:'musica', name:'Música', icon:'🎧', hue:320 },
  { id:'arte', name:'Arte', icon:'🎨', hue:160 },
  { id:'retro', name:'Retro', icon:'🕹️', hue:45 },
  { id:'deportes', name:'Deportes', icon:'⚽', hue:120 },
  { id:'programacion', name:'Programación', icon:'💻', hue:190 },
];
const catOf = id => CATS.find(c=>c.id===id) || CATS[0];
const DEMO = [
  ['LunaPlay','Maratón de ranked hasta Diamante','shooters',24310,['Español','Competitivo']],
  ['DonCodigo','Construyendo un clon de Twitch desde cero','programacion',8120,['Español','Código']],
  ['NoraBeats','Sesión de producción en vivo 🎹','musica',5400,['Música','Chill']],
  ['Pixelina','Pintando personajes con tableta','arte',3210,['Arte','Relajado']],
  ['ElTioRetro','Speedrun de clásicos de 16 bits','retro',9870,['Retro','Speedrun']],
  ['GolazoTV','Previa del clásico + reacciones','deportes',31200,['Deportes','En directo']],
  ['Mika','Q&A con la comunidad, preguntad lo que sea','just-chatting',18700,['Charla','Español']],
  ['TorreAlta','Subiendo a Retador en solitario','moba',12650,['MOBA','Competitivo']],
  ['Cafeína','Lofi y estudio juntos ☕','just-chatting',6900,['Estudio','Chill']],
  ['Zorrito','Torneo con suscriptores','shooters',4480,['Torneo','Español']],
  ['Vera','Dibujo digital: encargos abiertos','arte',1840,['Arte','Encargos']],
  ['Bytecho','Rust para principiantes','programacion',2260,['Código','Rust']],
].map(([name,title,cat,viewers,tags])=>({ id:name.toLowerCase(), name, title, cat, viewers, tags, hue:hueOf(name), demo:true, live:true }));

// ───────── cuentas [BACKEND: /auth] ─────────
const users = () => LS.get('users',{});
const me = () => { const s=LS.get('session',null); return s && users()[s] ? s : null; };
const meName = () => me() ? users()[me()].name : null;
async function sha(s){
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function register(name, pass){
  if(!/^[A-Za-z0-9_]{3,16}$/.test(name)) return 'Usuario: 3-16 letras, números o _';
  if(pass.length<6) return 'La contraseña necesita al menos 6 caracteres';
  const u=users(), id=name.toLowerCase();
  if(u[id] || DEMO.some(d=>d.id===id)) return 'Ese usuario ya existe';
  u[id]={ name, hash: await sha(id+':'+pass), created: Date.now() };
  LS.set('users',u); LS.set('session',id); return '';
}
async function login(name, pass){
  const id=name.toLowerCase(), u=users()[id];
  if(!u || u.hash !== await sha(id+':'+pass)) return 'Usuario o contraseña incorrectos';
  LS.set('session',id); return '';
}
function logout(){ if(bc.live) stopLive(); LS.del('session'); renderChrome(); route(); }
const needLogin = () => { if(me()) return true; openAuth('login'); toast('Inicia sesión para hacer eso'); return false; };

// ───────── seguidos / suscripciones / perfil ─────────
const follows = () => LS.get('follows',{});          // { usuario: [canalId] }
const subs = () => LS.get('subs',{});                // { usuario: [canalId] }
const isIn = (store,ch) => !!me() && (store()[me()]||[]).includes(ch);
function toggleIn(key, store, ch){
  if(!needLogin()) return;
  const all=store(), l=new Set(all[me()]||[]);
  l.has(ch)?l.delete(ch):l.add(ch); all[me()]=[...l]; LS.set(key,all);
}
const countIn = (store,ch) => Object.values(store()).filter(l=>l.includes(ch)).length;
const profiles = () => LS.get('prof',{});
const profileOf = id => ({ title:`Directo de ${users()[id]?.name||id}`, cat:'just-chatting', tags:[], ...(profiles()[id]||{}) });

// ───────── canales ─────────
const liveRecs = () => LS.get('live',{});
const isLive = id => { const r=liveRecs()[id]; return !!r && Date.now()-r.beat<9000; };
function realChannel(id){
  const u=users()[id]; if(!u) return null;
  const live=isLive(id), p=live?liveRecs()[id]:profileOf(id);
  return { id, name:u.name, title:p.title, cat:p.cat, tags:p.tags||[], viewers:live?liveRecs()[id].viewers||0:0, live, real:true, hue:hueOf(u.name) };
}
const getChannel = id => DEMO.find(c=>c.id===id) || realChannel(id);
const liveChannels = () => [
  ...Object.keys(liveRecs()).filter(isLive).map(realChannel).filter(Boolean),
  ...DEMO,
];
const followedChannels = () => (follows()[me()]||[]).map(getChannel).filter(Boolean);

// ───────── piezas visuales ─────────
const avatar = (c,s=36) => `<div class="avatar" style="width:${s}px;height:${s}px;background:${grad(c.hue)};font-size:${s*.42}px">${esc(c.name[0].toUpperCase())}</div>`;
const tagsHtml = t => (t||[]).map(x=>`<span class="tag">${esc(x)}</span>`).join('');
const card = c => `<a class="card" href="#/canal/${c.id}">
  <div class="thumb" style="background:${grad(c.hue)}">
    <span class="badge live">EN VIVO</span><span class="badge view">${fmt(c.viewers)} espectadores</span>
    ${c.real?'<span class="badge" style="top:8px;right:8px;background:var(--brand)">REAL</span>':''}
  </div>
  <div class="row">${avatar(c)}<div style="min-width:0">
    <div class="title">${esc(c.title)}</div><div class="sub">${esc(c.name)} · ${catOf(c.cat).name}</div>
    <div class="tags">${tagsHtml(c.tags)}</div></div></div></a>`;
const catCard = c => `<a class="cat" href="#/explorar/${c.id}">
  <div class="art" style="background:${grad(c.hue)}">${c.icon}</div>
  <div class="n">${c.name}</div><div class="sub muted small">${liveChannels().filter(x=>x.cat===c.id).length} canales en vivo</div></a>`;

function renderChrome(){
  const u = me();
  $('#topActions').innerHTML = u
    ? `<a class="btn primary" href="#/panel">📡 Panel de creador</a>
       <span class="user-chip">${avatar({name:meName(),hue:hueOf(meName())},30)}${esc(meName())}</span>
       <button class="btn ghost" id="logoutBtn">Salir</button>`
    : `<button class="btn ghost" id="loginBtn">Iniciar sesión</button><button class="btn primary" id="signupBtn">Registrarse</button>`;
  if(u) $('#logoutBtn').onclick = logout;
  else { $('#loginBtn').onclick=()=>openAuth('login'); $('#signupBtn').onclick=()=>openAuth('register'); }
  renderSide();
}
function renderSide(){
  const fol = me()? followedChannels() : [], seen = new Set(fol.map(c=>c.id));
  const rec = liveChannels().filter(c=>!seen.has(c.id)).sort((a,b)=>b.viewers-a.viewers).slice(0,8);
  const item = c => `<li><a class="side-item" href="#/canal/${c.id}">${avatar(c,30)}
    <div class="meta"><div class="name">${esc(c.name)}</div><div class="game">${c.live?catOf(c.cat).name:'Desconectado'}</div></div>
    ${c.live?`<div class="viewers"><span class="dot"></span>${fmt(c.viewers)}</div>`:'<div class="viewers muted">offline</div>'}</a></li>`;
  $('#sidebar').innerHTML =
    (me()?`<h4>Siguiendo</h4><ul>${fol.length?fol.map(item).join(''):'<li class="side-item muted small">Aún no sigues a nadie</li>'}</ul>`:'')
    + `<h4>Recomendados</h4><ul>${rec.map(item).join('')}</ul>`;
}

// ───────── auth dialog ─────────
let authMode='login';
function openAuth(mode){
  authMode=mode; $('#authErr').textContent='';
  $('#authTitle').textContent = mode==='login'?'Iniciar sesión':'Crear cuenta';
  $('#authSubmit').textContent = mode==='login'?'Entrar':'Registrarme';
  $('#authSwitch').textContent = mode==='login'?'Crear cuenta':'Ya tengo cuenta';
  $('#authPass').autocomplete = mode==='login'?'current-password':'new-password';
  $('#authDialog').showModal(); $('#authUser').focus();
}
$('#authSwitch').onclick = () => openAuth(authMode==='login'?'register':'login');
$('#authCancel').onclick = () => $('#authDialog').close();
$('#authForm').onsubmit = async e => {
  e.preventDefault();
  const n=$('#authUser').value.trim(), p=$('#authPass').value;
  const err = authMode==='login' ? await login(n,p) : await register(n,p);
  if(err){ $('#authErr').textContent=err; return; }
  $('#authDialog').close(); $('#authForm').reset(); renderChrome(); route();
  toast(`¡Hola, ${meName()}!`);
};

// ───────── chat [BACKEND: WebSocket] ─────────
const chatBC = new BroadcastChannel('ptv-chat');
const EMOTES = { ':fuego:':'🔥', ':gg:':'🏆', ':risa:':'😂', ':corazon:':'❤️', ':pog:':'😮', ':triste:':'😢' };
const modOf = ch => ({ slow:0, banned:[], ...LS.get('mod:'+ch,{}) });
const history = ch => LS.get('chat:'+ch,[]);
function saveMsg(ch,m){ const h=history(ch); h.push(m); LS.set('chat:'+ch,h.slice(-80)); }
let lastSent=0, activeChat=null;

function paintMsg(m){
  const box=$('#msgs'); if(!box) return;
  const d=document.createElement('div'); d.className='msg'+(m.sys?' sys':'');
  if(m.sys) d.textContent=m.t;
  else {
    const col=`hsl(${hueOf(m.u)} 80% 68%)`;
    d.innerHTML=`${m.badges?.includes('owner')?'<span class="mod" style="background:#e91916">👑</span>':''}${m.badges?.includes('sub')?'<span class="sub-b">SUB</span>':''}<b style="color:${col}"></b>${m.act?' <i class="tx"></i>':': <span class="tx"></span>'}`;
    d.querySelector('b').textContent=m.u;
    d.querySelector('.tx').textContent=m.t;
  }
  box.appendChild(d); while(box.children.length>150) box.firstChild.remove();
  box.scrollTop=box.scrollHeight;
}
function emit(ch,m,persist=true){
  if(persist) saveMsg(ch,m);
  paintMsg(m); chatBC.postMessage({ch,m});
}
chatBC.onmessage = ({data}) => {
  if(!activeChat || data.ch!==activeChat) return;
  if(data.clear){ const b=$('#msgs'); if(b) b.innerHTML=''; return; }
  paintMsg(data.m);
};
const sys = (ch,t) => { const m={sys:true,t}; paintMsg(m); return m; };

function sendChat(ch, raw){
  if(!needLogin()) return;
  const text=raw.trim().slice(0,300); if(!text) return;
  const u=me(), mod=modOf(ch), owner=u===ch;
  if(mod.banned.includes(u)){ sys(ch,'Estás vetado en este canal.'); return; }
  if(text.startsWith('/')){
    const [cmd,...rest]=text.slice(1).split(' '), arg=rest.join(' ').trim();
    if(cmd==='help') return sys(ch,'Comandos: /me acción · /help'+(owner?' · /ban usuario · /unban usuario · /slow segundos · /clear':''));
    if(cmd==='me'){ emit(ch,{u:meName(),t:arg,act:true}); return; }
    if(owner && cmd==='clear'){ LS.del('chat:'+ch); $('#msgs').innerHTML=''; chatBC.postMessage({ch,clear:true}); return sys(ch,'Chat limpiado.'); }
    if(owner && cmd==='slow'){ mod.slow=Math.max(0,Math.min(120,+arg||0)); LS.set('mod:'+ch,mod); return emit(ch,{sys:true,t:mod.slow?`Modo lento: ${mod.slow}s`:'Modo lento desactivado'}); }
    if(owner && (cmd==='ban'||cmd==='unban') && arg){
      const t=arg.toLowerCase().replace('@','');
      mod.banned = cmd==='ban' ? [...new Set([...mod.banned,t])] : mod.banned.filter(x=>x!==t);
      LS.set('mod:'+ch,mod); return emit(ch,{sys:true,t:`${t} ${cmd==='ban'?'ha sido vetado':'ya puede chatear'}.`});
    }
    return sys(ch,'Comando no válido. Escribe /help');
  }
  if(mod.slow && !owner && Date.now()-lastSent < mod.slow*1000){
    return sys(ch,`Modo lento: espera ${Math.ceil((mod.slow*1000-(Date.now()-lastSent))/1000)}s`);
  }
  lastSent=Date.now();
  const badges=[]; if(owner) badges.push('owner'); if(isIn(subs,ch)) badges.push('sub');
  emit(ch,{u:meName(), t:text.replace(/:\w+:/g,e=>EMOTES[e]||e), badges});
}

// ───────── vídeo en directo: WebRTC entre pestañas [BACKEND: SFU / RTMP→HLS] ─────────
const rtc = new BroadcastChannel('ptv-rtc');
const myId = Math.random().toString(36).slice(2);
const bc = { stream:null, peers:{}, live:false, beatTimer:null };   // lado emisor
let viewer = { pc:null, ch:null, pending:[] };                     // lado espectador
const RTC_CFG = { iceServers:[] };                                 // en la nube: añadir STUN/TURN

const connectedPeers = () => Object.values(bc.peers).filter(p=>p.connectionState==='connected').length;
function closePeers(){ Object.values(bc.peers).forEach(p=>p.close()); bc.peers={}; }

async function acceptViewer(from){
  if(!bc.live || !bc.stream) return;
  bc.peers[from]?.close();
  const pc=new RTCPeerConnection(RTC_CFG); bc.peers[from]=pc;
  bc.stream.getTracks().forEach(t=>pc.addTrack(t,bc.stream));
  pc.onicecandidate = e => e.candidate && rtc.postMessage({type:'ice',to:from,from:myId,c:e.candidate});
  pc.onconnectionstatechange = () => { if(['failed','closed','disconnected'].includes(pc.connectionState)) delete bc.peers[from]; };
  await pc.setLocalDescription(await pc.createOffer());
  rtc.postMessage({type:'offer',to:from,from:myId,ch:me(),sdp:pc.localDescription});
}
function watch(ch){
  stopWatching(); viewer.ch=ch;
  rtc.postMessage({type:'watch',ch,from:myId});
}
function stopWatching(){
  if(viewer.pc){ viewer.pc.close(); rtc.postMessage({type:'bye',from:myId}); }
  viewer={pc:null,ch:null,pending:[]};
}
rtc.onmessage = async ({data:m}) => {
  try{
    if(m.type==='watch' && m.ch===me()) return acceptViewer(m.from);
    if(m.type==='reset' && m.ch===viewer.ch) return watch(viewer.ch);
    if(m.to!==myId) { if(m.type==='bye'&&bc.peers[m.from]){ bc.peers[m.from].close(); delete bc.peers[m.from]; } return; }
    if(m.type==='offer'){
      const pc=viewer.pc=new RTCPeerConnection(RTC_CFG);
      pc.ontrack = e => { const v=$('#vid'); if(v){ v.srcObject=e.streams[0]; $('#ph')?.remove(); v.play().catch(()=>{}); } };
      pc.onicecandidate = e => e.candidate && rtc.postMessage({type:'ice',to:m.from,from:myId,c:e.candidate});
      await pc.setRemoteDescription(m.sdp);
      for(const c of viewer.pending) await pc.addIceCandidate(c); viewer.pending=[];
      await pc.setLocalDescription(await pc.createAnswer());
      rtc.postMessage({type:'answer',to:m.from,from:myId,sdp:pc.localDescription});
    } else if(m.type==='answer'){ await bc.peers[m.from]?.setRemoteDescription(m.sdp); }
    else if(m.type==='ice'){
      const pc = bc.peers[m.from] || viewer.pc;
      if(pc && pc.remoteDescription) await pc.addIceCandidate(m.c); else viewer.pending.push(m.c);
    }
  }catch(err){ console.warn('rtc',err); }
};

async function pickSource(kind, withMic){
  try{
    const s = kind==='screen'
      ? await navigator.mediaDevices.getDisplayMedia({video:true,audio:true})
      : await navigator.mediaDevices.getUserMedia({video:{width:1280,height:720},audio:withMic});
    if(withMic && kind==='screen'){
      try{ const mic=await navigator.mediaDevices.getUserMedia({audio:true}); mic.getAudioTracks().forEach(t=>s.addTrack(t)); }catch{}
    }
    bc.stream?.getTracks().forEach(t=>t.stop()); bc.stream=s;
    s.getVideoTracks()[0].onended = () => { toast('Se dejó de compartir'); if(bc.live) stopLive(); else { bc.stream=null; route(); } };
    if(bc.live){ closePeers(); rtc.postMessage({type:'reset',ch:me()}); }
    route();
  }catch(e){ toast('No se pudo acceder: '+(e.message||e.name)); }
}
function beat(){
  const id=me(); if(!id||!bc.live) return;
  const r=liveRecs(); if(!r[id]) return;
  r[id].beat=Date.now(); r[id].viewers=connectedPeers(); LS.set('live',r);
}
function startLive(){
  if(!bc.stream) return toast('Primero elige cámara o pantalla');
  const id=me(), p=profileOf(id), r=liveRecs();
  r[id]={ ...p, since:Date.now(), beat:Date.now(), viewers:0 }; LS.set('live',r);
  bc.live=true; clearInterval(bc.beatTimer); bc.beatTimer=setInterval(beat,3000);
  rtc.postMessage({type:'reset',ch:id}); toast('¡Estás en directo!'); route();
}
function stopLive(){
  const id=me(); const r=liveRecs(); if(id){ delete r[id]; LS.set('live',r); }
  bc.live=false; clearInterval(bc.beatTimer); closePeers();
  bc.stream?.getTracks().forEach(t=>t.stop()); bc.stream=null;
  rtc.postMessage({type:'reset',ch:id}); toast('Directo terminado'); route();
}
addEventListener('beforeunload',()=>{ if(bc.live){ const r=liveRecs(); delete r[me()]; LS.set('live',r); } });

// avisos cuando alguien que sigues entra en directo
let lastLive = new Set(Object.keys(liveRecs()).filter(isLive));
setInterval(()=>{
  const now=new Set(Object.keys(liveRecs()).filter(isLive));
  if(me()) now.forEach(id=>{ if(!lastLive.has(id) && id!==me() && (follows()[me()]||[]).includes(id)) toast(`🔴 ${getChannel(id).name} está en directo`); });
  const changed = now.size!==lastLive.size || [...now].some(x=>!lastLive.has(x));
  lastLive=now; if(changed) renderSide();
},3000);

// ───────── vistas ─────────
function home(){
  const live=liveChannels(), top=live.find(c=>c.real) || live.reduce((a,b)=>a.viewers>b.viewers?a:b);
  const fol = me()? followedChannels().filter(c=>c.live) : [];
  return `
  <section class="hero">
    <div class="screen" style="background:${grad(top.hue)}"><span class="badge live" style="top:12px;left:12px">EN VIVO</span></div>
    <div class="info">
      <div style="display:flex;gap:10px;align-items:center">${avatar(top,44)}<div><b>${esc(top.name)}</b><div class="sub muted">${catOf(top.cat).name}</div></div></div>
      <h2>${esc(top.title)}</h2><div class="muted">${fmt(top.viewers)} espectadores</div>
      <a class="btn primary" href="#/canal/${top.id}">Ver directo</a>
    </div>
  </section>
  ${fol.length?`<h3 class="section"><span>Canales que sigues</span> en directo</h3><div class="grid">${fol.map(card).join('')}</div>`:''}
  ${!me()?`<div class="box"><b>¿Quieres hacer streaming?</b> <span class="muted">Crea una cuenta y abre el Panel de creador para emitir con tu cámara o pantalla.</span> <button class="btn primary" id="ctaSignup" style="margin-left:8px">Crear cuenta</button></div>`:''}
  <h3 class="section"><span>Canales en directo</span> que te pueden gustar</h3>
  <div class="grid">${live.map(card).join('')}</div>
  <h3 class="section"><span>Categorías</span> populares</h3>
  <div class="cats">${CATS.map(catCard).join('')}</div>`;
}

function explore(catId){
  const q=(explore.q||'').toLowerCase();
  const res=liveChannels().filter(c=>(!catId||c.cat===catId) && (!q||(c.name+c.title+catOf(c.cat).name+c.tags.join(' ')).toLowerCase().includes(q)));
  return `<h3 class="section">Explorar${catId?` · <span>${catOf(catId).name}</span>`:''}${q?` · “${esc(explore.q)}”`:''}</h3>
  <div class="chips"><a class="chip ${!catId?'on':''}" href="#/explorar">Todas</a>
    ${CATS.map(c=>`<a class="chip ${c.id===catId?'on':''}" href="#/explorar/${c.id}">${c.icon} ${c.name}</a>`).join('')}</div>
  ${res.length?`<div class="grid">${res.map(card).join('')}</div>`:'<p class="muted">No hay canales en directo con ese criterio.</p>'}`;
}

let timers=[];
const every=(fn,ms)=>timers.push(setInterval(fn,ms));

function channel(id){
  const c=getChannel(id);
  if(!c) return `<h3 class="section">Canal no encontrado</h3><p class="muted">El canal «${esc(id)}» no existe. <a href="#/explorar" style="color:var(--brand)">Explorar canales</a></p>`;
  const own = me()===c.id, mod=modOf(c.id);
  const ph = c.demo ? `<b>Canal de demostración</b>Sin vídeo real. Emite tú desde el Panel de creador.`
    : c.live ? `<b>Conectando…</b>Esperando la señal del emisor` : `<b>${esc(c.name)} está desconectado</b>Vuelve cuando esté en directo`;
  return `<div class="channel">
    <div class="stage">
      <div class="player" style="background:${grad(c.hue)}" id="player">
        <video id="vid" autoplay playsinline muted></video>
        <div class="ph" id="ph"><div>${ph}</div></div>
        ${c.live?'<span class="badge live" style="top:12px;left:12px;z-index:2">EN VIVO</span>':''}
        <div class="ctrl"><button id="pPlay">⏸</button><button id="pMute">🔇</button><span class="sp"></span><button id="pFull">⛶</button></div>
      </div>
      <div class="ch-head">
        ${avatar(c,64)}
        <div class="t"><h2>${esc(c.name)}</h2><div id="chTitle">${esc(c.title)}</div>
          <div class="muted"><a href="#/explorar/${c.cat}" style="color:var(--brand)">${catOf(c.cat).name}</a> · <span id="chViewers">${c.live?fmt(c.viewers)+' espectadores':'Sin conexión'}</span> · ${fmt(countIn(follows,c.id)+(c.demo?Math.round(c.viewers/8):0))} seguidores</div>
          <div style="display:flex;gap:6px;margin-top:6px">${tagsHtml(c.tags)}</div></div>
        <div class="acts">
          ${own?'<a class="btn primary" href="#/panel">⚙ Gestionar</a>':`<button class="btn ghost" id="followBtn"></button><button class="btn ghost" id="subBtn"></button>`}
          <button class="btn ghost" id="shareBtn" title="Copiar enlace">🔗</button>
        </div>
      </div>
      <div class="about"><h4>Acerca de ${esc(c.name)}</h4>
        <p class="muted">${c.demo?'Canal de demostración con chat simulado.':'Canal real de este prototipo. El chat funciona entre pestañas del mismo navegador.'}</p></div>
    </div>
    <aside class="chat">
      <header>CHAT DEL STREAM${mod.slow?` · LENTO ${mod.slow}s`:''}</header>
      <div class="msgs" id="msgs"></div>
      <div class="emotes" id="emotes">${Object.values(EMOTES).map(e=>`<button type="button">${e}</button>`).join('')}</div>
      <form class="chatbox" id="chatForm"><input id="chatInput" placeholder="${me()?'Envía un mensaje (/help)':'Inicia sesión para chatear'}" autocomplete="off" maxlength="300"><button class="btn primary">Chat</button></form>
    </aside>
  </div>`;
}
function mountChannel(id){
  const c=getChannel(id); if(!c) return;
  activeChat=c.id; const own=me()===c.id, v=$('#vid');
  // vídeo
  if(own && bc.stream){ v.srcObject=bc.stream; $('#ph').remove(); }
  else if(c.real && c.live) watch(c.id);
  if(c.demo) $('#vid').style.display='none';
  $('#pPlay').onclick=()=>{ v.paused?v.play():v.pause(); $('#pPlay').textContent=v.paused?'▶':'⏸'; };
  $('#pMute').onclick=()=>{ v.muted=!v.muted; $('#pMute').textContent=v.muted?'🔇':'🔊'; };
  $('#pFull').onclick=()=>$('#player').requestFullscreen?.();
  if(own){ v.muted=true; $('#pMute').style.display='none'; }
  // botones
  const paintBtns=()=>{
    const f=$('#followBtn'), s=$('#subBtn'); if(!f) return;
    f.textContent=isIn(follows,c.id)?'♥ Siguiendo':'♡ Seguir'; f.classList.toggle('on',isIn(follows,c.id));
    s.textContent=isIn(subs,c.id)?'★ Suscrito':'★ Suscribirse'; s.classList.toggle('on',isIn(subs,c.id));
  };
  paintBtns();
  $('#followBtn') && ($('#followBtn').onclick=()=>{ toggleIn('follows',follows,c.id); paintBtns(); renderSide(); });
  $('#subBtn') && ($('#subBtn').onclick=()=>{ toggleIn('subs',subs,c.id); paintBtns(); if(isIn(subs,c.id)) toast('Suscripción simulada: aún no hay pagos'); });
  $('#shareBtn').onclick=()=>{ navigator.clipboard?.writeText(location.href.split('#')[0]+'#/canal/'+c.id); toast('Enlace copiado'); };
  // chat
  history(c.id).forEach(paintMsg);
  paintMsg({sys:true,t:'Bienvenido al chat. Escribe /help para ver comandos.'});
  $('#chatForm').onsubmit=e=>{ e.preventDefault(); const i=$('#chatInput'); sendChat(c.id,i.value); i.value=''; };
  $('#chatInput').onfocus=()=>{ if(!me()) { $('#chatInput').blur(); openAuth('login'); } };
  $('#emotes').onclick=e=>{ if(e.target.tagName==='BUTTON'){ if(!me()) return openAuth('login'); $('#chatInput').value+=e.target.textContent; $('#chatInput').focus(); } };
  if(c.demo) botChat(c.id);
  // refresco de estado
  every(()=>{
    const n=getChannel(c.id); if(!n) return;
    if(n.live!==c.live) return route();
    $('#chViewers').textContent = n.live?fmt(n.viewers)+' espectadores':'Sin conexión';
  },3000);
}
function botChat(ch){
  const bots=['Kira','Tomás','neo_77','Sofi','Ratón','Gus','Lau','Ari'];
  const lines=['¡Buenas! 👋','jajaja qué crack','GG','🔥🔥🔥','primera vez por aquí','sube el volumen porfa','F por el intento','vamos que sí se puede','saludos desde México','clip de eso ya!'];
  every(()=>paintMsg({u:bots[Math.random()*bots.length|0], t:lines[Math.random()*lines.length|0], badges:Math.random()<.3?['sub']:[]}),1400);
}

function panel(){
  if(!me()){ return `<div class="box"><h3>Panel de creador</h3><p class="muted">Necesitas una cuenta para emitir.</p><button class="btn primary" id="ctaSignup">Crear cuenta / entrar</button></div>`; }
  const id=me(), p=profileOf(id), mod=modOf(id), rec=liveRecs()[id];
  return `<h3 class="section"><span>Panel de creador</span> · ${esc(meName())} ${bc.live?'<span class="badge live" style="position:static;display:inline-block">EN VIVO</span>':''}</h3>
  <div class="stats">
    <div class="stat"><b id="stViewers">${bc.live?connectedPeers():0}</b><span class="muted small">Espectadores</span></div>
    <div class="stat"><b id="stTime">${bc.live?'0:00':'—'}</b><span class="muted small">Tiempo en directo</span></div>
    <div class="stat"><b>${countIn(follows,id)}</b><span class="muted small">Seguidores</span></div>
    <div class="stat"><b>${countIn(subs,id)}</b><span class="muted small">Suscriptores</span></div>
  </div>
  <div class="panel">
    <div>
      <div class="box"><h3>Emisión</h3>
        <div class="preview"><video id="vid" autoplay playsinline muted></video></div>
        <div class="row" style="margin-bottom:10px">
          <button class="btn ghost" id="srcCam">📷 Cámara</button>
          <button class="btn ghost" id="srcScr">🖥 Pantalla</button>
          <label style="flex-direction:row;align-items:center;gap:6px;margin:0;font-weight:400"><input type="checkbox" id="useMic" checked style="padding:0"> Micrófono</label>
        </div>
        <div class="row">
          ${bc.live?'<button class="btn danger" id="goStop">⏹ Terminar directo</button>':`<button class="btn primary" id="goLive" ${bc.stream?'':'disabled'}>🔴 Iniciar directo</button>`}
          <a class="btn ghost" href="#/canal/${id}" target="_blank">Abrir mi canal en otra pestaña</a>
        </div>
        <p class="muted small" style="margin-top:10px">Para ver tu directo, abre tu canal en otra pestaña del mismo navegador (WebRTC local). Para audiencias reales hará falta servidor de vídeo.</p>
      </div>
    </div>
    <div>
      <div class="box"><h3>Información del canal</h3>
        <label>Título<input id="pfTitle" maxlength="90" value="${esc(p.title)}"></label>
        <label>Categoría<select id="pfCat">${CATS.map(c=>`<option value="${c.id}" ${c.id===p.cat?'selected':''}>${c.icon} ${c.name}</option>`).join('')}</select></label>
        <label>Etiquetas (separadas por comas)<input id="pfTags" value="${esc((p.tags||[]).join(', '))}"></label>
        <button class="btn primary" id="pfSave">Guardar</button>
      </div>
      <div class="box"><h3>Moderación</h3>
        <label>Modo lento<select id="modSlow">${[0,3,5,10,30,60].map(s=>`<option value="${s}" ${s===mod.slow?'selected':''}>${s?s+' s':'Desactivado'}</option>`).join('')}</select></label>
        <b class="small">Usuarios vetados</b>
        <div class="banned" id="banned">${mod.banned.length?mod.banned.map(b=>`<span class="tag">${esc(b)}<button data-u="${esc(b)}">✕</button></span>`).join(''):'<span class="muted small">Nadie. Usa /ban usuario en el chat.</span>'}</div>
      </div>
      <div class="box"><h3>Clave de stream (OBS) <span class="pill no">Pendiente</span></h3>
        <p class="muted small">Requiere un servidor RTMP en la nube. De momento se emite desde el navegador.</p></div>
    </div>
  </div>`;
}
function mountPanel(){
  if(!me()){ $('#ctaSignup').onclick=()=>openAuth('login'); return; }
  const id=me(), v=$('#vid'); if(bc.stream) v.srcObject=bc.stream;
  $('#srcCam').onclick=()=>pickSource('camera',$('#useMic').checked);
  $('#srcScr').onclick=()=>pickSource('screen',$('#useMic').checked);
  $('#goLive')&&($('#goLive').onclick=startLive); $('#goStop')&&($('#goStop').onclick=stopLive);
  $('#pfSave').onclick=()=>{
    const all=profiles();
    all[id]={ title:$('#pfTitle').value.trim()||profileOf(id).title, cat:$('#pfCat').value, tags:$('#pfTags').value.split(',').map(s=>s.trim()).filter(Boolean).slice(0,5) };
    LS.set('prof',all);
    if(bc.live){ const r=liveRecs(); Object.assign(r[id],all[id]); LS.set('live',r); }
    toast('Cambios guardados');
  };
  $('#modSlow').onchange=e=>{ const m=modOf(id); m.slow=+e.target.value; LS.set('mod:'+id,m); toast('Modo lento actualizado'); };
  $('#banned').onclick=e=>{ const u=e.target.dataset.u; if(u){ const m=modOf(id); m.banned=m.banned.filter(x=>x!==u); LS.set('mod:'+id,m); route(); } };
  every(()=>{
    $('#stViewers').textContent=connectedPeers();
    const r=liveRecs()[id]; if(r){ const s=((Date.now()-r.since)/1000)|0; $('#stTime').textContent=`${(s/60)|0}:${String(s%60).padStart(2,'0')}`; }
  },1000);
}

function estado(){
  const rows = [
    ['ok','Cuentas locales','Registro e inicio de sesión (contraseña con hash SHA-256) guardados en este navegador.'],
    ['ok','Seguir canales','Se guarda por usuario y aparece en la barra lateral y en «Canales que sigues».'],
    ['ok','Panel de creador','Editar título, categoría y etiquetas; estadísticas de espectadores y tiempo.'],
    ['ok','Directo con cámara o pantalla','Emisión real con WebRTC; la ven las demás pestañas del mismo navegador.'],
    ['ok','Chat persistente','Historial, emotes, y sincronizado entre pestañas.'],
    ['ok','Comandos y moderación','/me /help /ban /unban /slow /clear, modo lento y lista de vetados.'],
    ['ok','Avisos de directo','Notificación cuando un canal que sigues empieza a emitir.'],
    ['ok','Búsqueda y categorías','Filtra canales en vivo, incluidos los reales.'],
    ['sim','Suscripciones','El botón funciona y da insignia SUB, pero sin pagos.'],
    ['sim','Canales de demostración','Espectadores, vídeo y chat son simulados.'],
    ['no','Cuentas en servidor','Base de datos, verificación de correo, recuperar contraseña, 2FA.'],
    ['no','Vídeo para audiencias reales','Servidor RTMP/WebRTC (SFU) o HLS; hoy solo funciona entre pestañas locales.'],
    ['no','Chat multiusuario en red','WebSocket en la nube; hoy solo entre pestañas del mismo navegador.'],
    ['no','Clips y grabaciones (VOD)','Grabar el directo y guardarlo en almacenamiento en la nube.'],
    ['no','Pagos, bits y donaciones','Pasarela de pago y reparto de ingresos.'],
    ['no','Moderación avanzada','Roles de moderador, filtros automáticos, denuncias y panel de administración.'],
    ['no','Perfiles','Subida de avatar y banner, mensajes privados, notificaciones por correo o push.'],
    ['no','Recomendaciones y descubrimiento global','Algoritmo de sugerencias, tendencias reales.'],
  ];
  const pill={ok:['ok','Funciona'],sim:['sim','Simulado'],no:['no','Falta']};
  return `<h3 class="section"><span>Estado de funciones</span></h3>
  <p class="muted" style="margin-bottom:16px">Lo que ya funciona en el prototipo, lo que es simulado y lo que necesita servidor al subirlo a la nube.</p>
  <table class="table">${rows.map(([k,t,d])=>`<tr><td><span class="pill ${pill[k][0]}">${pill[k][1]}</span></td><td><b>${t}</b><div class="muted small">${d}</div></td></tr>`).join('')}</table>`;
}

// ───────── router ─────────
function route(){
  timers.forEach(clearInterval); timers=[]; activeChat=null; stopWatching();
  const [, page, arg] = location.hash.split('/');
  const view=$('#view');
  document.querySelectorAll('[data-nav]').forEach(a=>a.classList.toggle('active', a.dataset.nav===({explorar:'explore',estado:'estado'}[page]||(page?'':'home'))));
  renderSide();
  if(page==='canal'){ view.innerHTML=channel(arg); mountChannel(arg); }
  else if(page==='panel'){ view.innerHTML=panel(); mountPanel(); }
  else if(page==='estado') view.innerHTML=estado();
  else if(page==='explorar') view.innerHTML=explore(arg);
  else { view.innerHTML=home(); $('#ctaSignup')&&($('#ctaSignup').onclick=()=>openAuth('register')); }
  window.scrollTo(0,0);
}
addEventListener('hashchange',route);
$('#searchForm').onsubmit=e=>{ e.preventDefault(); explore.q=$('#searchInput').value; location.hash='#/explorar'; route(); explore.q=''; };

renderChrome(); route();
