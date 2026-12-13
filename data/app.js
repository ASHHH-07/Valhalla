'use strict';
const $ = id => document.getElementById(id);
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, action, cls) {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = action;
  return b;
}
const secure = location.protocol === 'https:';
const simulation = typeof window.Simulation === 'function';
const storage = (key, value) => {
  try {
    if (value === undefined) return sessionStorage.getItem(key);
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* Storage may be blocked by a captive browser. */ }
};
const prefs = {theme:'Alpine', art:true, reduced:false, compact:false, size:'16', sound:false};
try { Object.assign(prefs, JSON.parse(localStorage.getItem('appearance'))); } catch {}
let socket, token = secure && storage('session'), online = false, ready = false;
let model, current='r1', reply, seq=0, messages=[], unread={}, pending;
let clock=0, syncTime=0, lastSeen=0, backoff=1000, lastTyping=0, audio;
let typingTimeout, toastTimeout, nextPaint;
const room = () => model.rooms.find(r => 'r'+r.id===current);
const user = id => model.users.find(u => u.id===id);
const peer = () => user(+current.slice(1));
const channel = m => m.room ? 'r'+m.room : 'u'+(m.from===model.me ? m.to : m.from);
const destination = () => current[0]==='r' ? {room:+current.slice(1)} : {to:+current.slice(1)};
const uptime = () => clock + Math.floor((performance.now()-syncTime)/1000);
const stamp = seconds => [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60]
  .map(x=>String(x).padStart(2,'0')).join(':');
function redraw(){
  document.querySelectorAll('.art').forEach(a=>paint(a,prefs.theme));
}
function appearance(){
  document.body.classList.toggle('quiet',prefs.reduced);
  document.body.classList.toggle('noArt',!prefs.art);
  document.body.style.setProperty('--size',prefs.size+'px');
  document.body.style.setProperty('--gap',prefs.compact?'6px':'18px');
  redraw();
}
window.addEventListener('resize',()=>{
  clearTimeout(nextPaint);
  nextPaint=setTimeout(redraw,150);
});
appearance();
function toast(text){
  $('toast').textContent=text;
  $('toast').hidden=false;
  clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>$('toast').hidden=true,3500);
}
function problem(text){
  if ($('modal').open) $('problem').textContent=text;
  else if (!model) $('loginError').textContent=text;
  else toast(text);
}
function status(){
  const up=online && (!token || ready);
  document.body.classList.toggle('online',up);
  document.querySelectorAll('.link').forEach(n=>n.textContent=up ?
    (simulation?'Simulation':'Connected') : 'Connecting…');
  $('enter').disabled=!online || !!token;
  $('compose').querySelector('button').disabled=!ready;
}
function send(t,fields={}){
  if (!online || socket.readyState!==1 || socket.bufferedAmount>8192) {
    problem('Connection unavailable. Try again shortly.');
    return false;
  }
  socket.send(JSON.stringify({t,...fields}));
  return true;
}
function reset(message){
  token=null;
  storage('session',null);
  ready=false;
  model=null;
  messages=[];
  unread={};
  pending=null;
  current='r1';
  seq=0;
  $('modal').close();
  nav(false);
  $('history').replaceChildren();
  $('people').replaceChildren();
  $('rooms').replaceChildren();
  $('profile').replaceChildren();
  $('text').value='';
  setReply();
  $('chat').hidden=true;
  $('welcome').hidden=false;
  $('loginError').textContent=message || '';
  status();
  redraw();
}
function connect(){
  const ws=simulation ? new window.Simulation() :
    new WebSocket((secure?'wss://':'ws://')+location.host+'/ws');
  socket=ws;
  ws.onopen=()=>{
    online=true;
    lastSeen=Date.now();
    status();
    if (token) send('resume',{token});
    else {
      $('loginError').textContent='';
      send('ping');
    }
  };
  ws.onmessage=e=>{
    lastSeen=Date.now();
    backoff=1000;
    receive(JSON.parse(e.data));
  };
  ws.onclose=()=>{
    ready=online=false;
    status();
    if (pending) {pending=null;problem('Delivery unconfirmed. Check history after reconnecting.');}
    if (!model) problem('Reconnecting… Open 192.168.4.1 in a regular browser on Valhalla Wi-Fi.');
    setTimeout(connect,backoff);
    backoff=Math.min(12000,backoff*2);
  };
}
function receive(m){
  if (m.up!=null) {clock=m.up;syncTime=performance.now();}
  if (m.t==='pong') return;
  if (m.t==='error') {
    pending=null;
    status();
    return problem(m.message);
  }
  if (m.t==='ended') return reset(m.message);
  if (m.t==='welcome'){
    token=m.token;
    if (secure) storage('session',token);
    messages=[];
    setReply();
    return;
  }
  if (m.t==='state'){
    const fresh=!ready;
    ready=true;
    model=m;
    seq=Math.max(seq,m.seq);
    const keys=new Set([...m.rooms.map(r=>'r'+r.id),...m.users.map(u=>'u'+u.id)]);
    messages=messages.filter(x=>keys.has(channel(x)));
    for (const key in unread) if(!keys.has(key)) delete unread[key];
    $('chat').hidden=false;
    $('welcome').hidden=true;
    if(fresh) paint(document.querySelector('.vignette'),prefs.theme);
    $('admin').hidden=!m.admin;
    status();
    if(fresh || !keys.has(current)) select(keys.has(current)?current:'r1');
    else sidebar();
    return;
  }
  if (!model) return;
  if (m.t==='presence' && m.user!==user(model.me).user) toast('@'+m.user+(m.joined?' connected':' left'));
  if (m.t==='ok') { $('modal').close(); toast(m.message); }
  if (m.t==='clear') { messages=[];unread={};setReply();render();sidebar(); }
  if (m.t==='joined') { $('modal').close(); select('r'+m.room); }
  if (m.t==='stats') administration(m);
  if (m.t==='invite') {
    if (model.rooms.some(r=>r.id===m.room)) select('r'+m.room);
    dialog('Room invitation');
    controls.append(el('p','Share this code with invited members. Rotating it invalidates the old code.'),el('code',m.code),
      button('Copy invitation',()=>copy(m.code),'primary'));
  }
  if (m.t==='typing' && channel(m)===current && user(m.from)) {
    $('typing').textContent=user(m.from).name+' is typing…';
    clearTimeout(typingTimeout);
    typingTimeout=setTimeout(()=>$('typing').textContent='',2600);
  }
  if (m.t!=='msg') return;
  if (!m.past && m.from===model.me && m.seq===pending?.seq) {
    if ($('text').value===pending.draft) $('text').value='';
    pending=null;
    setReply();
    resizeText();
  }
  if (messages.some(x=>x.id===m.id)) return;
  messages.push(m);
  const removed=messages.length>32 && messages.shift();
  if (removed && reply?.id===removed.id) setReply();
  if(channel(m)===current){
    const box=$('history');
    const stick=box.scrollHeight-box.scrollTop-box.clientHeight<75 || m.from===model.me;
    if (box.querySelector('.empty')) box.replaceChildren();
    box.append(bubble(m));
    if (stick) box.scrollTop=box.scrollHeight;
    $('typing').textContent='';
  } else if(!m.past){
    const key=channel(m);
    unread[key]=(unread[key]||0)+1;
    sidebar();
  }
  if (removed) render(false);
  if (!m.past && m.from!==model.me && prefs.sound && audio) {
    const osc=audio.createOscillator(),gain=audio.createGain();
    osc.frequency.value=680;
    gain.gain.setValueAtTime(.045,audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.15);
    osc.connect(gain).connect(audio.destination);
    osc.start(); osc.stop(audio.currentTime+.16);
  }
}
setInterval(()=>{
  if (online) {
    if(Date.now()-lastSeen>40000) socket.close();
    else send('ping');
  }
},15000);
setInterval(()=>{
  if (!model) return;
  const before=messages.length;
  messages=messages.filter(m=>!m.ttl || m.at+m.ttl>uptime());
  if (before!==messages.length) {
    if (!messages.includes(reply)) setReply();
    render(false);
  }
},1000);
if (secure) $('privacy').textContent='HTTPS · The device can read messages. No end-to-end encryption.';
$('reveal').onclick=()=>{
  const hide=$('secret').type==='text';
  $('secret').type=hide?'password':'text';
  $('reveal').setAttribute('aria-label',hide?'Show code':'Hide code');
};
function enableAudio(){
  if (window.AudioContext && prefs.sound) {
    audio ||= new AudioContext();
    audio.resume();
  }
}
$('join').onsubmit=e=>{
  e.preventDefault();
  enableAudio();
  $('loginError').textContent='';
  if(send('login',{user:$('username').value,code:$('secret').value})){
    $('enter').disabled=true;
    $('secret').value='';
    $('secret').type='password';
    $('reveal').setAttribute('aria-label','Show code');
  }
};
function nav(open){
  $('sidebar').classList.toggle('open',open);
  $('scrim').hidden=!open;
  $('openNav').setAttribute('aria-expanded',open);
  if (open) $('profile').focus();
}
$('openNav').onclick=()=>nav(true);
$('scrim').onclick=()=>nav(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal').open) nav(false);});
function avatar(p){return el('span',Array.from(p.name)[0].toUpperCase(),'avatar c'+p.color);}
function identity(b,p){
  const info=el('span',p.name,'user');
  info.append(el('small','@'+p.user+(p.online?'':' · away')));
  b.replaceChildren(avatar(p),info);
}
function sidebar(){
  identity($('profile'),user(model.me));
  const list=(id,items,key,make)=>{
    $(id).replaceChildren(...items.map(item=>{
      const k=key+item.id;
      const b=button('',()=>select(k),current===k?'selected':'');
      make(b,item);
      if(unread[k]) b.append(el('span',unread[k],'badge'));
      return b;
    }));
  };
  list('rooms',model.rooms,'r',(b,r)=>b.append(el('span','#','hash'),r.name));
  list('people',model.users.filter(u=>u.id!==model.me),'u',identity);
  const total=Object.values(unread).reduce((a,b)=>a+b,0);
  $('openNav').classList.toggle('badge',!!total);
  $('openNav').setAttribute('aria-label','Open navigation · '+total+' unread');
  $('title').textContent=(room()?'# '+room().name:peer().name+(peer().online?'':' · away'))+'  ⌄';
}
function select(key){
  if (key!==current) {
    $('text').value='';
    resizeText();
  }
  current=key;
  unread[key]=0;
  setReply();
  $('typing').textContent='';
  nav(false);
  sidebar();
  render();
}
function render(bottom=true){
  const box=$('history'), top=box.scrollTop;
  const shown=messages.filter(m=>channel(m)===current);
  box.replaceChildren(...shown.map(bubble));
  if (!shown.length) {
    const empty=el('div',null,'empty'), art=el('div',null,'art');
    art.setAttribute('aria-hidden','true');
    empty.append(el('h2','A quiet place.'),el('p','Send the first message to '+(room()?.name||peer().name)+'.'));
    box.append(empty,art);
    paint(art,prefs.theme);
  }
  box.scrollTop=bottom?box.scrollHeight:top;
}
function setReply(m){
  reply=m;
  $('reply').hidden=!m;
  $('reply').replaceChildren();
  if (m) {
    $('reply').append(el('span',m.name+' · '+m.text.slice(0,42)),button('Cancel',()=>setReply()));
    $('text').focus();
  }
}
async function copy(text){
  try { await navigator.clipboard.writeText(text); toast('Copied'); }
  catch {
    const field=el('textarea');
    field.value=text;
    ($('modal').open?controls:document.body).append(field);
    field.select();
    const copied=document.execCommand('copy');
    field.remove();
    if(!copied){dialog('Copy text');controls.append(field);field.select();}
    else toast('Copied');
  }
}
function bubble(m){
  const mine=m.from===model.me, row=el('article',null,mine?'mine':'');
  const body=el('div',null,'bubble');
  const author=user(m.from);
  const meta=el('div',m.name+(author?' @'+author.user:'')+' · +'+stamp(m.at)+(mine?' ✓':'')+(m.ttl?' · '+m.ttl+'s':''),'meta');
  meta.title='Device uptime in hours, minutes and seconds. A check means accepted by the board.';
  body.append(meta);
  if(m.reply) body.append(el('blockquote',messages.find(x=>x.id===m.reply)?.text||'Message unavailable'));
  body.append(el('p',m.text));
  const actions=el('div',null,'actions');
  actions.append(button('Reply',()=>setReply(m)),button('Copy',()=>copy(m.text)));
  row.append(avatar(m),body,actions);
  return row;
}
function resizeText(){
  $('text').style.height='auto';
  $('text').style.height=Math.min(144,$('text').scrollHeight+2)+'px';
}
$('text').oninput=()=>{
  resizeText();
  if (ready && Date.now()-lastTyping>1600) {
    send('typing',destination());
    lastTyping=Date.now();
  }
};
$('text').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing && matchMedia('(pointer:fine)').matches){
    e.preventDefault();$('compose').requestSubmit();
  }
};
$('compose').onsubmit=e=>{
  e.preventDefault();
  const draft=$('text').value, text=draft.trim();
  if(!text || pending || !ready) return;
  if(new TextEncoder().encode(text).length>384) return problem('Messages may use up to 384 UTF-8 bytes.');
  if(send('msg',{...destination(),text,reply:reply?.id||0,seq:++seq})) pending={seq,draft};
};
const controls=$('controls');
$('closeModal').onclick=()=>$('modal').close();
$('modal').onclose=()=>{if(!$('modal').open) controls.replaceChildren();};
function dialog(title){
  nav(false);
  $('heading').textContent=title;
  $('problem').textContent='';
  controls.replaceChildren();
  if (!$('modal').open) $('modal').showModal();
}
function field(label,value='',type='text',max=63){
  const name=el('label',label);
  const f=el(Array.isArray(type)?'select':'input');
  if(Array.isArray(type)) type.forEach(v=>f.add(new Option(v,v)));
  else { f.type=type; f.maxLength=max; f.autocomplete='off'; }
  if (type==='checkbox') f.checked=value;
  else f.value=value;
  name.append(f);controls.append(name);
  return f;
}
const durations=['Off','30 seconds','1 minute','5 minutes','30 minutes','1 hour'];
const times=[0,30,60,300,1800,3600];
function timer(value){
  const input=field('Disappear after',durations[times.indexOf(value)],durations);
  return ()=>times[input.selectedIndex];
}
const colors=['Sage','Sky','Lilac','Peach'];
$('profile').onclick=()=>{
  const me=user(model.me);
  dialog('@'+me.user);
  const name=field('Display name',me.name,'text',24);
  const status=field('Status',me.status,'text',48);
  const color=field('Avatar colour',colors[me.color],colors);
  controls.append(button('Save profile',()=>send('profile',{name:name.value.trim(),status:status.value,color:color.selectedIndex}),'primary'));
};
$('settings').onclick=()=>{
  dialog('Settings');
  const theme=field('Landscape',prefs.theme,themes);
  const size=field('Message size',prefs.size,['14','16','18','20']);
  const toggles=Object.entries({art:'Show landscapes',compact:'Compact spacing',sound:'Notification sound',reduced:'Reduce motion'})
    .map(([key,name])=>[key,field(name+' ',prefs[key],'checkbox')]);
  controls.append(button('Save settings',()=>{
    prefs.theme=theme.value;prefs.size=size.value;
    toggles.forEach(([k,f])=>prefs[k]=f.checked);
    try{localStorage.setItem('appearance',JSON.stringify(prefs));}catch{}
    enableAudio();appearance();$('modal').close();
  },'primary'));
};
$('addRoom').onclick=()=>{
  dialog('Private rooms');
  const code=field('Room invitation','','text',32);
  controls.append(button('Join room',()=>send('join',{code:code.value.trim()}),'primary'));
  const name=field('New room name','','text',24);
  const desc=field('Description','','text',80);
  const options=Array.from({length:model.rooms[0].limit-1},(_,i)=>String(i+2));
  const limit=field('Member limit',options.at(-1),options);
  const ttl=timer(0);
  controls.append(button('Create room',()=>send('create',{name:name.value.trim(),desc:desc.value,limit:+limit.value,ttl:ttl()}),'primary'),
    el('p','Private rooms close when their owner signs out or expires.','sub'));
};
function roomOptions(r){
  dialog('# '+r.name);
  if(r.desc) controls.append(el('p',r.desc));
  if(r.count!=null) controls.append(el('p',r.count+' of '+r.limit+' members · Timer '+durations[times.indexOf(r.ttl)]));
  if(model.admin || model.me===r.owner){
    const ttl=timer(r.ttl);
    controls.append(button('Set timer',()=>send('timer',{room:r.id,ttl:ttl()}),'primary'),
      el('p','Applies to new messages. Recipients can keep copies.','sub'));
    if(r.id!==1) controls.append(button('Rotate invitation',()=>send('rotate',{room:r.id})),
      button('Delete room',()=>confirm('Delete room and history?') && send('delete',{room:r.id})));
  }
  if(r.id!==1 && r.owner!==model.me && model.rooms.some(x=>x.id===r.id))
    controls.append(button('Leave room',()=>send('leave',{room:r.id})));
}
$('title').onclick=()=>{
  if(room()) return roomOptions(room());
  dialog(peer().name);
  controls.append(el('p','@'+peer().user),el('p',peer().status||'No status set'),el('p','Only the two participants receive this conversation. The board can read it.'));
};
$('admin').onclick=()=>send('stats');
function administration(m){
  dialog('Administration');
  controls.append(el('p','Valhalla · v'+m.version+' · '+m.stations+' Wi-Fi clients\n'+
    model.users.filter(u=>u.online).length+' online · '+model.users.length+' sessions · '+m.rooms.length+' rooms\n'+
    'Up '+stamp(m.up)+' · '+m.heap+' B free heap\nMinimum '+m.minimum+' B · Flash '+m.used+' / '+m.total+' B','meta'),
    button('Refresh',()=>send('stats')));
  model.users.filter(u=>u.id!==model.me).forEach(u=>controls.append(button('Revoke @'+u.user,()=>confirm('Sign this user out?') && send('kick',{id:u.id}))));
  m.rooms.forEach(r=>controls.append(button('Manage # '+r.name,()=>roomOptions(r))));
  const kind=field('Change code','invite',['invite','admin']);
  const password=field('New code','','password');
  const hint=el('small');
  kind.onchange=()=>{
    password.value='';
    password.minLength=kind.value==='admin'?16:6;
    hint.textContent=password.minLength+'–63 characters, no spaces';
  };
  kind.onchange();
  controls.append(hint);
  controls.append(button('Save and restart',()=>confirm('Restart and clear all sessions and messages?') &&
    send('password',{kind:kind.value,code:password.value})),
    button('Clear history',()=>confirm('Clear all message history?') && send('clear')),
    button('Restart device',()=>confirm('Restart and clear all sessions and messages?') && send('restart',{confirm:true})));
}
$('logout').onclick=()=>{
  if (ready) send('logout');
  reset('');
};
if ('WebSocket' in window || simulation) connect();
else problem('Open 192.168.4.1 in a full browser with WebSocket support.');
