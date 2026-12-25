#!/usr/bin/env node
// Shanti Design Studio CLI v0.2. Команды: render <проект> [--motion] | check <проект> | sheet <проект> [--bg]
// Рендер: Playwright (PNG; анимация = кадры по шагу часов -> ffmpeg). Анимацию на Mac Studio рендерить только под замком outbox/LOCK.
const fs=require('fs'),path=require('path'),cp=require('child_process');
const ROOT=path.resolve(__dirname,'..');
const {chromium}=require(process.env.PW_PATH||'playwright');
const tokens=JSON.parse(fs.readFileSync(ROOT+'/tokens/brand.json'));
const [cmd,proj,...flags]=process.argv.slice(2);
if(!cmd||!proj){console.log('usage: ds.cjs render|check|sheet <project> [--motion]');process.exit(1)}
const PD=path.join(ROOT,'projects',proj),brief=JSON.parse(fs.readFileSync(PD+'/brief.json'));
const out=PD+'/out';fs.mkdirSync(out,{recursive:true});fs.mkdirSync(PD+'/work',{recursive:true});
const only=flags.find(x=>!x.startsWith('--'));
const fig=brief.figures||{};
function build(fmt,o){
 let h=fs.readFileSync(ROOT+'/templates/'+(o.layout==='collage'?'collage':'ad')+'.html','utf8');
 const f=tokens.formats[o.base||fmt],c=tokens.colors,split=o.layout==='split',W=f.w,H=f.h;
 const u=o.u||(split?H/628:W/1080),r=n=>Math.round(n*u),mf=f.minf,sz=o.sizes||{};
 const S=(k,d,min)=>sz[k]!=null?sz[k]:Math.max(min||0,r(d));
 const plate=c[o.plate||brief.plate],on=o.light?c.dark:c[brief.on_plate];
 const ph=o.plate_h?Math.round(H*o.plate_h/100):0,pw=o.plate_w?Math.round(W*o.plate_w/100):0;
 const pad=sz.pad!=null?sz.pad:(split?r(56):f.safe.l);
 const vars=[`--W:${W}`,`--H:${H}`,`--w:${W}px`,`--h:${H}px`,`--sl:${f.safe.l}`,`--sr:${f.safe.r}`,`--sb:${f.safe.b}`,`--st:${f.safe.t}`,
  `--ph:${ph}px`,`--pw:${pw}px`,`--padl:${pad}px`,`--padr:${pad}px`,`--padt:${sz.padt!=null?sz.padt:(split?r(40):r(46))}px`,
  `--hs:${S('hs',92)}px`,`--bs:${S('bs',38,mf)}px`,`--ns:${S('ns',34,mf)}px`,`--gs:${S('gs',34,mf)}px`,
  `--bh:${Math.max(sz.bh!=null?sz.bh:r(98),f.mintap||0)}px`,`--gap:${sz.gap!=null?sz.gap:r(24)}px`,`--ms:${sz.ms!=null?sz.ms:r(84)}px`,
  `--plate:${plate}`,`--on-plate:${on}`].join(';');
 const rootvars=Object.entries(c).map(([k,x])=>`--${k}:${x}`).join(';');
 const cls=[o.layout==='overlay'?'overlay':split?'split':'stack',o.flip?'flip':'',o.light?'light':'',o.compact?'compact':'',o.compactcol?'compactcol':'',...(o.hide||[]).map(x=>'hide-'+x)].join(' ');
 const ph_=o.photo||brief.photo;
 const map={ROOT:'file://'+ROOT,VARS:rootvars,CSSVARS:vars,CLASSES:cls,PHOTO:'file://'+PD+'/assets/'+ph_,FOCUS:o.focus||'50% 50%',
  BADGE:brief.badge,HEADLINE:brief.headline,SUB:o.sub||brief.sub,CTA:brief.cta,NOTE:o.note||brief.note,MARK:o.mark||'mandala.svg',
  ROWCLASS:o.rowcol?'col':'row',PHOTO2:'file://'+PD+'/assets/'+(o.photo2||''),FOCUS2:o.focus2||'50% 50%',PHOTO3:'file://'+PD+'/assets/'+(o.photo3||''),FOCUS3:o.focus3||'50% 50%',EXTRACSS:o.css||'',PLATEMOTION:o.layout==='overlay'?'fade':split?'plate-slide-x':'plate-slide'};
 for(const [k,x] of Object.entries(map))h=h.split('{{'+k+'}}').join(x);
 const p=PD+'/work/'+fmt+'.html';fs.writeFileSync(p,h);return p;
}
(async()=>{
 const b=await chromium.launch({args:['--force-color-profile=srgb']});
 const results={};
 const list=Object.keys(brief.formats).filter(k=>!only||k===only);
 for(const fmt of list){
  const o=brief.formats[fmt],f=tokens.formats[o.base||fmt],page=await b.newPage({viewport:{width:f.w,height:f.h},deviceScaleFactor:1});
  await page.goto('file://'+build(fmt,o));await page.evaluate(()=>document.fonts.ready);await page.waitForTimeout(300);
  await page.evaluate(()=>window.__seek(99));
  if(cmd==='render'||cmd==='sheet'){
   await page.screenshot({path:`${out}/${fmt}.png`});
   if(flags.includes('--motion')&&o.motion){
    const fps=24,dur=brief.motion_seconds||6,dir=`${PD}/work/frames-${fmt}`;fs.rmSync(dir,{recursive:true,force:true});fs.mkdirSync(dir);
    for(let i=0;i<fps*dur;i++){await page.evaluate(t=>window.__seek(t),i/fps);await page.screenshot({path:`${dir}/${String(i).padStart(4,'0')}.jpg`,type:'jpeg',quality:92})}
    cp.execSync(`ffmpeg -y -loglevel error -framerate ${fps} -i ${dir}/%04d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 -movflags +faststart ${out}/${fmt}.mp4`);
    for(const t of [0.8,1.6,2.6]){await page.evaluate(t=>window.__seek(t),t);await page.screenshot({path:`${out}/anim-${fmt}-t${t}.png`})}
   }
  }
  if(cmd==='check'){
   const fg=fig[o.photo||brief.photo]||null;
   results[fmt]=await page.evaluate(async([f,fg,minf])=>{
    const iss=[],W=f.w,H=f.h,s=f.safe,R=e=>e.getBoundingClientRect();
    const sl=s.l,sr=W-s.r,st=s.t,sb=H-s.b;
    const txt=[...document.querySelectorAll('[data-safe]')].filter(e=>getComputedStyle(e).display!=='none');
    txt.forEach(e=>{const r=R(e),n=e.textContent.trim().slice(0,22),cs=getComputedStyle(e);
     if(r.left<sl-1||r.right>sr+1||r.top<st-1||r.bottom>sb+1)iss.push(`вне безопасной зоны: «${n}» (${Math.round(r.left)},${Math.round(r.top)}–${Math.round(r.right)},${Math.round(r.bottom)})`);
     const fs=parseFloat(cs.fontSize);if(fs<minf-0.5)iss.push(`мелкий шрифт ${fs.toFixed(0)}px < ${minf}: «${n}»`);
     if(e.scrollWidth>e.clientWidth+2&&cs.whiteSpace==='nowrap')iss.push(`текст не помещается: «${n}»`);
     if(f.mintap&&e.classList.contains('el-button')&&r.height<f.mintap-0.5)iss.push(`кнопка ниже ${f.mintap}px`)});
    document.querySelectorAll('.el-headline').forEach(e=>{if(e.textContent.trim().split(/\s+/).length>5)iss.push('заголовок длиннее 5 слов')});
    // перекрытие текстов друг с другом
    for(let i=0;i<txt.length;i++)for(let j=i+1;j<txt.length;j++){const a=R(txt[i]),b=R(txt[j]);if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)iss.push(`тексты пересекаются: «${txt[i].textContent.trim().slice(0,14)}» и «${txt[j].textContent.trim().slice(0,14)}»`)}
    document.querySelectorAll('.photo-wrap').forEach(w=>{const rw=R(w),row=document.querySelector('.row');if(!row)return;const rr=R(row);if(getComputedStyle(row).position==='absolute'&&rw.left<rr.right&&rr.left<rw.right&&rw.top<rr.bottom-1&&rr.top<rw.bottom-1&&!document.querySelector('.overlay'))iss.push('фото заходит под карточку с кнопкой')});
    for(const ph of document.querySelectorAll('.photo')){const url=(getComputedStyle(ph).backgroundImage.match(/url\("?([^")]+)"?\)/)||[])[1];if(!url)continue;
     const im=new Image();im.src=url;try{await im.decode()}catch(e){continue}
     const wr=ph.parentElement.getBoundingClientRect(),sc=Math.max(wr.width/im.naturalWidth,wr.height/im.naturalHeight);
     if(sc>1.1)iss.push(`фото увеличено в ${sc.toFixed(2)}x (>1,1x): ${url.split('/').pop()}`)}
    // фигура: голова/руки видны и не закрыты, воздух до текста
    if(fg){
     const wrap=R(document.querySelector('[data-photo]')),ph=document.querySelector('.photo');
     const [iw,ih]=fg.size,sc=Math.max(wrap.width/iw,wrap.height/ih);
     const bp=getComputedStyle(ph).backgroundPosition.split(' ').map(x=>parseFloat(x)/100);
     const ox=wrap.left+(wrap.width-iw*sc)*bp[0],oy=wrap.top+(wrap.height-ih*sc)*bp[1];
     const box=b=>({l:ox+b[0]*sc,t:oy+b[1]*sc,r:ox+b[2]*sc,b:oy+b[3]*sc});
     const keep=box(fg.keep),head=box(fg.head);
     const inside=(q)=>q.l>=wrap.left-1&&q.r<=wrap.right+1&&q.t>=wrap.top-1&&q.b<=wrap.bottom+1;
     if(!inside(head))iss.push('голова не помещается в кадр фото или закрыта плашкой');
     if(!inside(keep)&&!(fg.keep_soft))iss.push('руки/тело обрезаны краем фото или плашкой');
     const gap=Math.round(Math.max(W,H)*0.03);
     document.querySelectorAll('[data-safe],[data-solid]').forEach(e=>{if(getComputedStyle(e).display==='none')return;const r=R(e);
      const k={l:keep.l-gap,r:keep.r+gap,t:keep.t-gap,b:keep.b+gap};
      if(r.left<k.r&&k.l<r.right&&r.top<k.b&&k.t<r.bottom){
       const solid=e.hasAttribute('data-solid');if(solid&&getComputedStyle(e).backgroundColor==='rgba(0, 0, 0, 0)')return;
       if(solid){const hh=R(e);if(head.b>hh.top&&head.r>hh.left&&head.l<hh.right&&head.t<hh.bottom)iss.push('плашка закрывает голову')}
       else iss.push(`текст ближе ${gap}px к фигуре: «${e.textContent.trim().slice(0,14)}»`)}})
    }
    return iss},[{w:f.w,h:f.h,safe:f.safe,mintap:f.mintap,minf:f.minf},fg,f.minf]).catch(e=>['ошибка проверки: '+e.message]);
  }
  await page.close();
 }
 if(cmd==='check'){const bad=Object.values(results).flat().length;fs.writeFileSync(out+'/check.json',JSON.stringify(results,null,1));console.log(JSON.stringify(results,null,1));console.log(bad?`ЗАМЕЧАНИЙ: ${bad}`:'ЧИСТО (автопроверка; глазами осмотр обязателен)')}
 if(cmd==='sheet'){
  const files=list.map(k=>k+'.png').filter(x=>fs.existsSync(out+'/'+x));
  const cells=files.map(x=>{const kk=x.replace('.png','');const f=tokens.formats[brief.formats[kk].base||kk];const hh=Math.min(520,Math.max(120,f.h*0.5)),ww=f.w/f.h*hh;const s=Math.min(1,520/ww);return `<figure style="margin:0"><img src="file://${out}/${x}" style="height:${hh*s}px;display:block;outline:1px solid #444"><figcaption>${x.replace('.png','')} ${f.w}x${f.h}</figcaption></figure>`}).join('');
  const p=PD+'/work/sheet.html';fs.writeFileSync(p,`<body style="margin:0;background:#111;color:#ECD9B9;font:14px sans-serif"><div style="display:flex;flex-wrap:wrap;gap:22px;padding:22px;align-items:flex-start;width:2300px">${cells}</div>`);
  const pg=await b.newPage({viewport:{width:2344,height:700}});await pg.goto('file://'+p);await pg.waitForTimeout(500);await pg.screenshot({path:out+'/contact-sheet.png',fullPage:true});
 }
 await b.close();
})();
