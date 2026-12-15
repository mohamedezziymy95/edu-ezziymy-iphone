'use strict';
const Viewer=(()=>{
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function applyProtection(el){
  el.addEventListener('contextmenu',e=>e.preventDefault(),true);
  el.addEventListener('copy',e=>e.preventDefault(),true);
  el.addEventListener('cut',e=>e.preventDefault(),true);
  el.addEventListener('dragstart',e=>e.preventDefault(),true);
  el.addEventListener('selectstart',e=>e.preventDefault(),true);
}

function buildWatermark(profile){
  const label=`Edu Ezziymy • ${profile?.name||''} ${profile?.className?'('+profile.className+')':''}`.trim();
  const wm=document.createElement('div');
  wm.className='viewer-watermark';
  wm.setAttribute('aria-hidden','true');
  const grid=document.createElement('div');
  grid.className='wm-grid';
  for(let i=0;i<18;i++){
    const span=document.createElement('span');
    span.textContent=label;
    grid.append(span);
  }
  wm.append(grid);
  return wm;
}

function panel(title,profile){
  const el=document.createElement('section');
  el.className='viewer protected-surface';
  el.innerHTML='<header><button class="btn">إغلاق / Fermer</button><span>'+esc(title)+'</span><span class="lock-badge">عرض محمي داخل التطبيق</span></header><div class="viewer-body"></div>';
  el.append(buildWatermark(profile));
  applyProtection(el);
  document.body.append(el);
  const previous=document.body.style.overflow;
  document.body.style.overflow='hidden';
  el.querySelector('button').onclick=()=>{el.remove();document.body.style.overflow=previous;el.cleanup?.();};
  return el;
}

const GUARD_SCRIPT=`<script>
(function(){
  const block=e=>{e.preventDefault();e.stopPropagation();return false;};
  ['contextmenu','copy','cut','dragstart','selectstart','beforeprint'].forEach(ev=>document.addEventListener(ev,block,true));
  document.addEventListener('keydown',function(e){
    const k=String(e.key||'').toLowerCase();
    if((e.ctrlKey||e.metaKey)&&['s','p','u','c','a','x'].includes(k))block(e);
    if(k==='f12'||(e.ctrlKey&&e.shiftKey&&['i','j','c'].includes(k)))block(e);
  },true);
  window.print=function(){};
  window.open=function(){return null;};
  try{
    const origCreate=URL.createObjectURL;
    URL.createObjectURL=function(obj){
      if(obj instanceof Blob)return 'about:blank';
      return origCreate.apply(this,arguments);
    };
  }catch(_){}
  document.addEventListener('click',function(e){
    const a=e.target&&e.target.closest?e.target.closest('a'):null;
    if(!a)return;
    if(a.hasAttribute('download')||(a.href&&!a.href.startsWith('#')&&!a.href.startsWith('javascript:'))){
      block(e);
    }
  },true);
})();
<\/script>
<style>
  html,body{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;}
  img,video,audio,canvas,svg{-webkit-user-drag:none!important;user-drag:none!important;}
  @media print{body{display:none!important;}}
</style>`;

async function open(path,blob,remote,profile){
  const el=panel(path.split('/').pop(),profile),body=el.querySelector('.viewer-body'),ext=path.split('.').pop().toLowerCase();
  const activeUrls=new Set();
  const trackUrl=b=>{const u=URL.createObjectURL(b);activeUrls.add(u);return u;};
  let observer=null,pdfTask=null;
  el.cleanup=()=>{
    observer?.disconnect();
    pdfTask?.destroy();
    for(const u of activeUrls)URL.revokeObjectURL(u);
    activeUrls.clear();
  };

  if(['html','htm'].includes(ext)){
    const frame=document.createElement('iframe');
    frame.title=path;
    frame.setAttribute('sandbox','allow-scripts');
    let text=await blob.text();
    const doc=new DOMParser().parseFromString(text,'text/html');
    doc.querySelectorAll('base').forEach(x=>x.remove());
    doc.querySelectorAll('a[download]').forEach(a=>a.removeAttribute('download'));
    const base=doc.createElement('base');
    base.href=remote;
    doc.head.prepend(base);
    doc.head.insertAdjacentHTML('beforeend',GUARD_SCRIPT);
    frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;
    body.style.padding='0';
    body.append(frame);
  }
  else if(ext==='pdf'){
    body.textContent='جارٍ فتح المستند…';
    try{
      const pdfjs=await import('./pdfjs/pdf.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs/pdf.worker.mjs',location.href).href;
      pdfTask=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer())});
      const pdf=await pdfTask.promise;
      body.textContent='';
      const dpr=Math.min(window.devicePixelRatio||1,2);
      const containerW=Math.max(300,Math.min(body.clientWidth-16,900));

      const renderPage=async(num,slot)=>{
        if(slot.dataset.rendered==='1'||!el.isConnected)return;
        slot.dataset.rendered='1';
        try{
          const page=await pdf.getPage(num);
          const baseVp=page.getViewport({scale:1});
          const fitScale=Math.min(1.6,Math.max(1.0,(containerW/baseVp.width)*dpr));
          const view=page.getViewport({scale:fitScale});
          const canvas=document.createElement('canvas');
          canvas.width=view.width;
          canvas.height=view.height;
          canvas.style.width='100%';
          canvas.style.maxWidth=Math.round(view.width/dpr)+'px';
          canvas.style.pointerEvents='none';
          slot.replaceChildren(canvas);
          await page.render({canvasContext:canvas.getContext('2d'),viewport:view}).promise;
        }catch(err){
          slot.dataset.rendered='0';
        }
      };

      observer=new IntersectionObserver(entries=>{
        for(const entry of entries){
          if(entry.isIntersecting){
            const num=Number(entry.target.dataset.page);
            renderPage(num,entry.target);
          }
        }
      },{root:body,rootMargin:'600px 0px'});

      for(let i=1;i<=pdf.numPages;i++){
        const slot=document.createElement('div');
        slot.dataset.page=String(i);
        slot.style.minHeight='420px';
        slot.style.display='grid';
        slot.style.placeItems='center';
        slot.style.color='#7d8096';
        slot.textContent=`${i} / ${pdf.numPages}`;
        body.append(slot);
        if(i<=2)renderPage(i,slot);
        else observer.observe(slot);
      }
    }catch(e){
      body.textContent='تعذر عرض PDF: '+e.message;
    }
  }
  else if(['png','jpg','jpeg','webp','gif'].includes(ext)){
    const u=trackUrl(blob);
    const img=new Image();
    img.src=u;
    img.alt=path;
    img.draggable=false;
    img.style.pointerEvents='none';
    img.onload=()=>{
      setTimeout(()=>{URL.revokeObjectURL(u);activeUrls.delete(u);},200);
    };
    body.append(img);
  }
  else if(['mp4','m4v','webm','mp3','wav','ogg'].includes(ext)){
    const isAudio=['mp3','wav','ogg'].includes(ext);
    const media=document.createElement(isAudio?'audio':'video');
    media.controls=true;
    media.playsInline=true;
    media.setAttribute('playsinline','');
    media.setAttribute('webkit-playsinline','');
    media.setAttribute('controlsList','nodownload noplaybackrate');
    media.setAttribute('disablePictureInPicture','');
    media.disablePictureInPicture=true;
    media.oncontextmenu=e=>e.preventDefault();
    const u=trackUrl(blob);
    media.src=u;
    body.append(media);
  }else body.textContent='نوع الملف غير مدعوم.';
}

function report(a,language){
  const ar=language==='ar',L=(x,y)=>ar?x:y,el=panel(L('تقرير التقويم','Rapport d’évaluation'),a.student),body=el.querySelector('.viewer-body');
  const groups=[...new Set(a.test.questions.map(q=>q.domain))];
  body.innerHTML=`<div class="report-paper" dir="${ar?'rtl':'ltr'}"><p>EDU EZZIYMY • ${L('تقرير تعلّم فردي — للعرض داخل التطبيق فقط','Bilan individuel — Consultation locale uniquement')}</p><h1>${esc(a.test.title)}</h1><p>${esc(a.student.name)} · ${esc(a.student.className)} · ${esc(a.student.level)}</p><p>${esc(new Date(a.submitted).toLocaleDateString(ar?'ar-MA':'fr-FR'))}</p><h2>${a.score20.toFixed(2)} / 20 — ${a.pending?L('نتيجة مؤقتة؛ مراجعة مطلوبة','Provisoire : correction manuelle requise'):L('اكتمل التصحيح','Correction terminée')}</h2><p>${a.mode==='training'?L('تدريب بمساعدة؛ لا يعادل اختباراً مستقلاً.','Entraînement assisté : distinct d’une évaluation autonome.'):L('وضع التقويم','Mode évaluation')}</p><table><thead><tr><th>${L('المجال','Domaine')}</th><th>${L('النقط','Points')}</th><th>${L('في انتظار المراجعة','À corriger')}</th></tr></thead><tbody>${groups.map(domain=>{const ids=a.test.questions.filter(q=>q.domain===domain).map(q=>q.id),g=a.grades.filter(g=>ids.includes(g.questionId));return `<tr><td>${esc(domain)}</td><td dir="ltr">${g.reduce((s,g)=>s+g.earned,0).toFixed(1)} / ${g.reduce((s,g)=>s+g.maximum,0)}</td><td>${g.filter(g=>g.pending).length}</td></tr>`;}).join('')}</tbody></table>${a.test.questions.map((q,i)=>{const g=a.grades.find(g=>g.questionId===q.id),r=a.responses[q.id]||{};const answer=q.responseType==='choice'?(r.selected||[]).map(i=>q.options[i]).join(' • '):q.responseType==='numeric'?`${r.value||''} ${r.unit||''}`:q.responseType==='slots'?Object.entries(r.slots||{}).map(([k,v])=>k+': '+v).join(' • '):q.responseType==='order'?(r.order||[]).join(' → '):q.responseType==='plot'?(r.plot||[]).map(p=>`(${p.x}, ${p.y})`).join(' • '):r.text;return `<article><h3>${i+1}. <span dir="auto">${esc(q.text)}</span></h3><p>${L('الإجابة','Réponse')} : <bdi>${esc(answer||L('بدون جواب','Sans réponse'))}</bdi></p><p dir="auto">${esc(r.text||'')}</p><p>${g.earned.toFixed(2)} / ${g.maximum} ${g.pending?L('— بانتظار المراجعة','— à corriger'):''}</p><p dir="auto">${esc(q.explanation)}</p><p dir="auto">${esc(g.feedback||(!g.correct?q.recommendation:''))}</p></article>`;}).join('')}<p>${L('التقرير أداة للدعم، ولا يُعد شهادة رسمية. المراجعة المحلية غير موثقة بهوية أستاذ.','Ce bilan est une aide pédagogique, pas un certificat. La correction locale n’authentifie pas un enseignant.')}</p></div>`;
  window.renderMathInElement?.(body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'\\(',right:'\\)',display:false},{left:'$',right:'$',display:false},{left:'\\[',right:'\\]',display:true}],throwOnError:false,trust:false});
}
return {open,report};})();
