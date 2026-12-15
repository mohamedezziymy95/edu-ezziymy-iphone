'use strict';
const Viewer=(()=>{
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function panel(title){
  const el=document.createElement('section');
  el.className='viewer';
  el.innerHTML='<header><button class="btn">إغلاق / Fermer</button><span>'+esc(title)+'</span></header><div class="viewer-body"></div>';
  document.body.append(el);
  const previous=document.body.style.overflow;
  document.body.style.overflow='hidden';
  el.querySelector('button').onclick=()=>{el.remove();document.body.style.overflow=previous;el.cleanup?.();};
  return el;
}
async function open(path,blob,remote){
  const el=panel(path.split('/').pop()),body=el.lastElementChild,ext=path.split('.').pop().toLowerCase();
  const u=URL.createObjectURL(blob);
  let observer=null,pdfTask=null;
  el.cleanup=()=>{observer?.disconnect();pdfTask?.destroy();URL.revokeObjectURL(u);};

  if(['html','htm'].includes(ext)){
    const frame=document.createElement('iframe');
    frame.title=path;
    frame.setAttribute('sandbox','allow-scripts allow-same-origin');
    let text=await blob.text();
    const doc=new DOMParser().parseFromString(text,'text/html');
    doc.querySelectorAll('base').forEach(x=>x.remove());
    const base=doc.createElement('base');
    base.href=remote;
    doc.head.prepend(base);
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
    const img=new Image();
    img.src=u;
    img.alt=path;
    body.append(img);
  }
  else if(['mp4','m4v','webm','mp3','wav','ogg'].includes(ext)){
    const media=document.createElement(['mp3','wav','ogg'].includes(ext)?'audio':'video');
    media.controls=true;
    media.playsInline=true;
    media.setAttribute('playsinline','');
    media.setAttribute('webkit-playsinline','');
    media.setAttribute('controlsList','nodownload');
    media.src=(navigator.onLine&&remote)?remote:u;
    media.onerror=()=>{if(media.src!==u)media.src=u;};
    body.append(media);
  }else body.textContent='نوع الملف غير مدعوم.';
}
function report(a,language){
  const ar=language==='ar',L=(x,y)=>ar?x:y,el=panel(L('تقرير التقويم','Rapport d’évaluation')),body=el.lastElementChild;
  const button=document.createElement('button');
  button.className='btn';
  button.textContent=L('طباعة / PDF','Imprimer / PDF');
  button.onclick=()=>{setTimeout(()=>window.print(),150);};
  el.firstElementChild.append(button);
  const groups=[...new Set(a.test.questions.map(q=>q.domain))];
  body.innerHTML=`<div class="report-paper" dir="${ar?'rtl':'ltr'}"><p>EDU EZZIYMY • ${L('تقرير تعلّم فردي','Bilan individuel')}</p><h1>${esc(a.test.title)}</h1><p>${esc(a.student.name)} · ${esc(a.student.className)} · ${esc(a.student.level)}</p><p>${esc(new Date(a.submitted).toLocaleDateString(ar?'ar-MA':'fr-FR'))}</p><h2>${a.score20.toFixed(2)} / 20 — ${a.pending?L('نتيجة مؤقتة؛ مراجعة مطلوبة','Provisoire : correction manuelle requise'):L('اكتمل التصحيح','Correction terminée')}</h2><p>${a.mode==='training'?L('تدريب بمساعدة؛ لا يعادل اختباراً مستقلاً.','Entraînement assisté : distinct d’une évaluation autonome.'):L('وضع التقويم','Mode évaluation')}</p><table><thead><tr><th>${L('المجال','Domaine')}</th><th>${L('النقط','Points')}</th><th>${L('في انتظار المراجعة','À corriger')}</th></tr></thead><tbody>${groups.map(domain=>{const ids=a.test.questions.filter(q=>q.domain===domain).map(q=>q.id),g=a.grades.filter(g=>ids.includes(g.questionId));return `<tr><td>${esc(domain)}</td><td dir="ltr">${g.reduce((s,g)=>s+g.earned,0).toFixed(1)} / ${g.reduce((s,g)=>s+g.maximum,0)}</td><td>${g.filter(g=>g.pending).length}</td></tr>`;}).join('')}</tbody></table>${a.test.questions.map((q,i)=>{const g=a.grades.find(g=>g.questionId===q.id),r=a.responses[q.id]||{};const answer=q.responseType==='choice'?(r.selected||[]).map(i=>q.options[i]).join(' • '):q.responseType==='numeric'?`${r.value||''} ${r.unit||''}`:q.responseType==='slots'?Object.entries(r.slots||{}).map(([k,v])=>k+': '+v).join(' • '):q.responseType==='order'?(r.order||[]).join(' → '):q.responseType==='plot'?(r.plot||[]).map(p=>`(${p.x}, ${p.y})`).join(' • '):r.text;return `<article><h3>${i+1}. <span dir="auto">${esc(q.text)}</span></h3><p>${L('الإجابة','Réponse')} : <bdi>${esc(answer||L('بدون جواب','Sans réponse'))}</bdi></p><p dir="auto">${esc(r.text||'')}</p><p>${g.earned.toFixed(2)} / ${g.maximum} ${g.pending?L('— بانتظار المراجعة','— à corriger'):''}</p><p dir="auto">${esc(q.explanation)}</p><p dir="auto">${esc(g.feedback||(!g.correct?q.recommendation:''))}</p></article>`;}).join('')}<p>${L('التقرير أداة للدعم، ولا يُعد شهادة رسمية. المراجعة المحلية غير موثقة بهوية أستاذ.','Ce bilan est une aide pédagogique, pas un certificat. La correction locale n’authentifie pas un enseignant.')}</p></div>`;
  window.renderMathInElement?.(body,{delimiters:[{left:'$$',right:'$$',display:true},{left:'\(',right:'\)',display:false},{left:'$',right:'$',display:false},{left:'\[',right:'\]',display:true}],throwOnError:false,trust:false});
}
return {open,report};})();
