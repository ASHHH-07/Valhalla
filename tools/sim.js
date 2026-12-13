// Only tools/preview.py adds this script. Never package it in data/.
const notice=document.createElement('button');
notice.id='sim';
notice.textContent='SIMULATION · No auth or encryption · Disconnect';
document.body.append(notice);
const sample={
  t:'state', me:1, seq:0, admin:true, up:120,
  users:[
    {id:1,user:'visitor',name:'Visitor',status:'',color:0,online:true},
    {id:2,user:'sora',name:'Sora',status:'By the lake',color:1,online:true},
    {id:3,user:'kit',name:'Kit',status:'On the trail',color:3,online:true}
  ],
  rooms:[
    {id:1,name:'General',desc:'Everyone on Valhalla',limit:6,count:3,ttl:0,owner:0},
    {id:2,name:'Field notes',desc:'Out on the ridge',limit:4,count:2,ttl:0,owner:1}
  ]
};
let historyDemo=[
  {id:1,from:2,name:'Sora',color:1,room:1,at:50,text:'The whole valley is full of mist this morning.'},
  {id:2,from:3,name:'Kit',color:3,room:1,at:95,text:'Meet at the trailhead in ten? ☀️'},
  {id:3,from:1,name:'Visitor',color:0,room:2,at:110,text:'First light over the pass.'}
];
let serial=4, next=3;
const now=()=>120+Math.floor(performance.now()/1000);
window.Simulation=class {
  constructor(){
    setTimeout(()=>{this.readyState=1;this.onopen();},120);
    notice.onclick=()=>this.close();
  }
  close(){this.readyState=3;this.onclose();}
  send(json){
    const d=JSON.parse(json), me=sample.users[0];
    const emit=m=>setTimeout(()=>{if(this.readyState===1)this.onmessage({data:JSON.stringify(m)});},35);
    const state=()=>emit({...sample,up:now()});
    const ok=()=>{emit({t:'ok',message:'Simulation updated'});state();};
    const room=sample.rooms.find(r=>r.id===d.room);
    const invite=room=>emit({t:'invite',room,code:'preview'});
    switch(d.t){
      case 'ping': emit({t:'pong',up:now()});break;
      case 'login':
        me.name=me.user=d.user;
        historyDemo.filter(m=>m.from===1).forEach(m=>m.name=me.name);
        // fall through
      case 'resume':
        emit({t:'welcome',token:'demo'});state();
        historyDemo=historyDemo.filter(m=>!m.ttl || m.at+m.ttl>now());
        historyDemo.forEach(m=>emit({t:'msg',...m,past:true}));break;
      case 'msg': {
        const m={...d,id:serial++,from:1,name:me.name,color:me.color,at:now(),ttl:room?.ttl||0};
        sample.seq=d.seq;historyDemo.push(m);historyDemo=historyDemo.slice(-32);emit(m);break;
      }
      case 'profile':Object.assign(me,{name:d.name||me.user,status:d.status,color:d.color});ok();break;
      case 'rotate':invite(d.room);break;
      case 'create':
      case 'join':
        if (d.t==='join' && d.code!=='preview') return emit({t:'error',message:'Use preview for the sample room.'});
        sample.rooms.push({...d,name:d.name||'Hills',id:next,owner:d.t==='create'?1:2,limit:d.limit||4,count:1,ttl:d.ttl||0});
        state();
        if(d.t==='create')invite(next++);
        else emit({t:'joined',room:next++});
        break;
      case 'timer': room.ttl=d.ttl;ok();break;
      case 'leave':
      case 'delete': sample.rooms=sample.rooms.filter(r=>r!==room);ok();break;
      case 'kick':sample.users=sample.users.filter(u=>u.id!==d.id);ok();break;
      case 'stats':emit({t:'stats',version:'demo',rooms:sample.rooms,up:now(),heap:93000,minimum:82000,used:65536,total:1048576,stations:3});break;
      case 'clear':historyDemo=[];emit({t:'clear'});ok();break;
      case 'restart':
      case 'password':location.reload();break;
    }
  }
};
document.querySelector('#join .sub').textContent='Preview only · Enter any dummy code.';
document.querySelector('#privacy').textContent='Simulator · No authentication or encryption. Never enter real secrets.';
