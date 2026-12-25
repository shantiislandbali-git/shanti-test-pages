/* Движения Shanti Design Studio: детерминированные, без внешних библиотек. window.__seek(t) ставит кадр на момент t секунд.
   Элемент получает data-motion="имя" data-delay="сек" data-dur="сек". Каталог: motions/catalog.json */
(function(){
 const ease={out:t=>1-Math.pow(1-t,3),inout:t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,soft:t=>1-Math.pow(1-t,2)};
 const M={
  "fade":(e,p)=>{e.style.opacity=p},
  "rise":(e,p)=>{e.style.opacity=p;e.style.transform=`translateY(${(1-p)*28}px)`},
  "mask-up":(e,p)=>{e.style.clipPath=`inset(0 0 ${(1-p)*100}% 0)`;e.style.transform=`translateY(${(1-p)*18}px)`},
  "plate-slide":(e,p)=>{e.style.transform=`translateY(${(1-p)*100}%)`},
  "plate-slide-x":(e,p)=>{e.style.transform=`translateX(${(1-p)*(e.closest(".flip")?100:-100)}%)`},
  "pop":(e,p)=>{e.style.opacity=Math.min(1,p*2);e.style.transform=`scale(${.92+.08*p})`},
  "settle":(e,p)=>{e.style.transform=`scale(${1.06-.06*p})`},         // фото медленно «садится»
  "breathe":(e,p,t)=>{e.style.transform=`scale(${1+.025*Math.sin(t*2*Math.PI/4)})`}, // знак дышит, цикл 4 с
  "pulse":(e,p,t)=>{const k=Math.max(0,Math.sin(t*2*Math.PI/2.4));e.style.boxShadow=`0 0 0 ${k*14}px rgba(109,226,91,${.28*(1-k)})`}
 };
 const dflt={"fade":"out","rise":"out","mask-up":"inout","plate-slide":"inout","plate-slide-x":"inout","pop":"out","settle":"soft","breathe":"out","pulse":"out"};
 window.__seek=function(t){
  document.querySelectorAll("[data-motion]").forEach(e=>{
   const n=e.dataset.motion,d=+(e.dataset.delay||0),du=+(e.dataset.dur||.8);
   let p=Math.min(1,Math.max(0,(t-d)/du));p=ease[dflt[n]||"out"](p);
   M[n](e,p,t);
  });
 };
 window.__seek(99);
})();
