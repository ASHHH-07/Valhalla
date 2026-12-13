// Each row is text. Sample silhouettes once per resize, never per frame.
const themes = ['Alpine', 'Hills', 'Forest', 'Ocean', 'Clouds', 'Sunrise', 'Contours', 'Stars', 'Geometry'];
function paint(target, theme) {
  const h = target.clientHeight, w = target.clientWidth;
  if (!w || !h) return;
  const sample = document.createElement('pre');
  sample.textContent='M'.repeat(100);
  sample.style.width='max-content';
  target.replaceChildren(sample);
  const cols = Math.ceil(w * 100 / Math.max(350,sample.getBoundingClientRect().width));
  const rows = Math.ceil(h / parseFloat(getComputedStyle(sample).lineHeight));
  if (theme==='Alpine') return fjord(target,cols,rows);
  const layers = ['sky','far','mid','near'].map(cls => {
    const node = document.createElement('pre');
    node.className = cls;
    return node;
  });
  let seed = 178;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sin = Math.sin, abs = Math.abs;
  const ridges = [
    [.66,.59,.49,.53,.43,.52,.39,.21,.34,.39,.54,.46,.59,.38,.32,.46],
    [.48,.55,.64,.63,.54,.61,.66,.56,.44,.58,.61,.69,.55,.51,.64,.56],
    [.58,.63,.68,.72,.76,.79,.74,.69,.65,.73,.69,.64,.66,.58,.47,.42]
  ];
  const grid = Array.from({length:4}, () => Array.from({length:rows},()=>Array(cols).fill(' ')));
  function put(z,x,y,s) {
    if (y<0 || y>=rows) return;
    for(let k=0;k<s.length;k++) if(x+k>=0 && x+k<cols) grid[z][y][x+k]=s[k];
  }
  for(let i=0;i<cols;i++){
    const x=i/cols, u=(x-(cols<110 ? .72 : .37))*cols;
    for(let j=0;j<rows;j++){
      const v=(j/rows-.29)*rows*1.85;
      const r=Math.hypot(u,v);
      if (theme==='Stars') {
        if (rnd()<.011) put(1,i,j,rnd()<.2?'+':'.');
      } else if(theme==='Contours') {
        if (Math.sin(r*.72+2*sin(x*21+j*.18))>.84) put(1,i,j,':');
      } else if (r<Math.min(rows*.34,cols*.15)*(theme==='Sunrise'?1.6:1))
        put(0,i,j,j%3===0?'-':rnd()>.4?'=':'+');
    }
    ridges.forEach((points,k) => {
      const t=x*(points.length-1), a=Math.floor(t), slope=points[a+1]-points[a];
      let y=points[a]+slope*(t-a)+.014*sin(i*.7)+.008*sin(i*2.3);
      if(['Hills','Forest','Sunrise'].includes(theme)) y=.53+k*.1+.105*sin(x*12+k*2);
      if(theme==='Ocean') y=.48+.1*k+.036*sin(i*.18+k*2);
      if(theme==='Clouds') y=.62+k*.09+.05*sin(i*.16)+.02*sin(i*.38);
      if(theme==='Geometry') y=points[a]+slope*(t-a);
      const top=Math.round(rows*y);
      for(let j=top;j<rows;j++){
        const depth=(j-top)/rows, light=sin(i*.23+j*.37)+sin(i*.65-j*.58);
        const tone=rnd()*.5+depth+(light*.17)+(slope>0?.16:0);
        let glyph='  ..::-+*=#@'[Math.max(0,Math.min(11,Math.floor(tone*9)))];
        if(j===top) glyph=slope>0?'\\':'/';
        if(theme==='Ocean') glyph=rnd()<.23?'~':j%2?' ':'.';
        if(theme==='Geometry') glyph=(i+j)%3?' ':slope>0?'\\':'/';
        put(k+1,i,j,glyph);
      }
      if(k===2 && !['Ocean','Geometry','Clouds'].includes(theme) && rnd()<(theme==='Forest'?.35:.16)){
        const height=Math.ceil(rows*(.035+rnd()*.13));
        for(let b=0;b<height;b++) {
          const n=Math.floor(b*.42);
          put(3,i-n,top-height+b,'/'.repeat(n)+'^'+'\\'.repeat(n));
        }
      }
    });
  }
  for(let i=0;i<13;i++) put(1,Math.floor(rnd()*cols),Math.floor(rnd()*.35*rows),i%3?'.. --- ~~~ ...':'  ___..---..___  ');
  layers.forEach((node,k)=> node.textContent=grid[k].map(line=>line.join('')).join('\n'));
  target.replaceChildren(...layers);
}

// Alpine is a small type landscape. Draw opaque cells from sky to shore, then
// group runs of one ink into spans so no letters from hidden slopes bleed through.
function fjord(target,w,h){
  const narrow=w<145 || (target.id==='landscape' && innerWidth<=780), round=Math.round, sin=Math.sin;
  let seed=113;
  const dice=()=> (seed=seed*48271%2147483647)/2147483647;
  const board=Array.from({length:h},()=>Array(w).fill(' '));
  const ink=Array.from({length:h},()=>Array(w).fill(''));
  function write(x,y,word,color){
    x=round(x); y=round(y);
    if(y<0 || y>=h) return;
    for(let i=0;i<word.length;i++,x++) if(x>=0 && x<w){
      board[y][x]=word[i]; ink[y][x]=color;
    }
  }
  const sunX=round(w*(narrow ? .65 : .328)), sunY=round(h*.255);
  const radius=Math.min(round(w*.108),round(h*.455));
  const horizon=round(h*.67);
  for(let y=0;y<horizon;y++){
    const v=(y-sunY)*2;
    const edge=Math.floor(Math.sqrt(radius*radius-v*v));
    if(edge>0){
      const chars=['+','*','%','=','-'];
      const band=Math.min(4,Math.floor(5*(v+radius)/(radius*2)));
      write(sunX-edge,y,chars[band].repeat(2*edge+1),band<2?'amber':'ember');
    }
  }
  function cloud(x,y){
    write(x,y,'    .--.   _','haze');
    write(x,y+1," .-(    '-' )__",'haze');
    write(x,y+2,"'----..________)  . .",'haze');
  }
  cloud(w*.012,h*.085);
  if(!narrow) cloud(w*.495,h*.22);
  write(w*(narrow?.42:.208),h*.06,'-._.-','indigo');
  write(w*(narrow?.35:.18),h*.14,'-v-','indigo');
  write(w*(narrow?.81:.388),h*.1,'-v-','indigo');
  const peaks=narrow?
    [[0,.5],[.14,.33],[.22,.4],[.31,.22],[.49,.55],[.61,.46],[.72,.56],[.89,.27],[1,.48]]:
    [[0,.39],[.06,.23],[.105,.37],[.138,.3],[.25,.56],[.28,.49],[.33,.57],
     [.415,.16],[.457,.34],[.48,.28],[.564,.59],[.62,.47],[.76,.61],[.92,.31],[1,.52]];
  let next=1;
  for(let x=0;x<w;x++){
    const f=x/w;
    if(f>peaks[next][0])next++;
    const [a,ay]=peaks[next-1], [b,by]=peaks[next];
    const crest=round((ay+(by-ay)*(f-a)/(b-a))*h+sin(x*.63)*.46);
    const shade=by>ay;
    for(let y=crest;y<horizon;y++){
      const depth=y-crest, snow=y<h*(.395+.04*sin(x*.48)) && depth<3+dice()*2;
      const pattern=snow?(shade?'\\\\::':' / .'):shade?'#%+*=:':' /:.:-';
      const glyph=!depth?(shade?'\\':'/'):pattern[Math.floor(dice()*pattern.length)];
      write(x,y,glyph,snow?(shade?'blue':'haze'):shade?'indigo':'violet');
    }
    const hill=round(h*(.56+.09*sin(f*19+2)+.034*sin(f*47)));
    for(let y=hill;y<horizon;y++) write(x,y,'^:+*#'[round(dice()*4)],y===hill?'sea':'fir');
    write(x,horizon,'_-~'[round(dice()*2)],'blue');
    for(let y=horizon+1;y<h;y++){
      const reflected=Math.abs(x-sunX)<radius*dice();
      if(reflected || dice()<.21)
        write(x,y,reflected?'=':dice()<.5?'~':'- ',reflected?'amber':'blue');
    }
  }
  function pine(x,y,size){
    write(x,y-size,'^','fir');
    for(let i=1;i<size;i++){
      const n=Math.max(1,round(i*.46)-(i%3===0?1:0));
      write(x-n,y-size+i,'/'.repeat(n)+'| '+'\\'.repeat(n),'fir');
    }
    write(x,y,'|','bark');
  }
  for(let i=0;i<(narrow?6:23);i++){
    const x=i%2?w*dice()*.15:w*(1-dice()*(narrow?.18:.46));
    pine(x,horizon,round(h*(.09+dice()*.21)));
  }
  const edge=narrow?.36:.235, land=round(h*.8);
  for(let x=0;x<w;x++){
    const f=x/w;
    const bank=f<edge?land-1+round(2*f/edge):f>(narrow?.79:.483)?round(h*(.64+.24*(1-f))):h+1;
    for(let y=bank;y<h;y++) {
      const flower=dice();
      if(flower<.12) write(x,y,'*',flower<.06?'ember':'amber');
      else write(x,y,';"/:,+*'[round(dice()*6)],y>bank+1?'fir':'grass');
    }
  }
  const hut=round(w*(narrow?.125:.115));
  const roof=['      _||__','     /\\    \\','    /__\\____\\','    |[]| [] |','    |__|_||_|'];
  roof.forEach((row,i)=>write(hut-4,land-5+i,row,i<3?'ember':'bark'));
  write(hut+5,land-2,'[]','amber');
  if(!narrow) {
    write(hut+4,land-7,'~','haze');
    write(hut+3,land-8,'.','haze');
  }
  pine(hut-round(h*.19)-1,land,round(h*.38));
  pine(round(w*(narrow?.93:.536)),land,round(h*.41));
  pine(round(w*(narrow?.85:.512)),land+1,round(h*.25));
  const art=el('pre');
  board.forEach((line,y)=>{
    let start=0;
    for(let x=1;x<=w;x++) if(x===w || ink[y][x]!==ink[y][start]){
      const str=line.slice(start,x).join('');
      art.append(ink[y][start]?el('span',str,ink[y][start]):str);
      start=x;
    }
    art.append('\n');
  });
  target.replaceChildren(art);
}
