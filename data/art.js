// Each row is text. Sample silhouettes once per resize, never per frame.
const themes = ['Alpine', 'Hills', 'Forest', 'Ocean', 'Clouds', 'Sunrise', 'Contours', 'Stars', 'Geometry'];
function paint(target, theme) {
  const h = target.clientHeight, w = target.clientWidth;
  if (!w || !h) return;
  const sample = document.createElement('pre');
  sample.textContent='M'.repeat(100);
  sample.style.width='max-content';
  target.replaceChildren(sample);
  const cols = Math.ceil(w * 100 / Math.max(400,sample.getBoundingClientRect().width));
  const rows = Math.ceil(h / 10);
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
