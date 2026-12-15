'use strict';
const Backend=(()=>{
const ROOT='https://raw.githubusercontent.com/mohamedezziymy95/techer-files/main/';
const DB=new Promise((resolve,reject)=>{const r=indexedDB.open('edu-ezziymy-iphone',1);r.onupgradeneeded=()=>r.result.createObjectStore('data');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
async function get(k){const db=await DB;return new Promise((resolve,reject)=>{const r=db.transaction('data').objectStore('data').get(k);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
async function put(k,v){const db=await DB;return new Promise((resolve,reject)=>{const t=db.transaction('data','readwrite');t.objectStore('data').put(v,k);t.oncomplete=()=>resolve(v);t.onerror=()=>reject(t.error);});}
const norm=l=>l==='2BAC'?'2BACPC':l;
const url=p=>new URL(p.split('/').map(encodeURIComponent).join('/'),ROOT).href;
function classifyCategory(p){
  if(/exerc|تمارين|auto-?[eé]val/i.test(p))return 'تمارين';
  if(/devoir|فروض/i.test(p))return 'فروض';
  if(/exam|امتحان/i.test(p))return 'امتحانات';
  return 'دروس';
}
async function fetchWithTimeout(u,ms=18000){
  const ctrl=new AbortController();
  const id=setTimeout(()=>ctrl.abort(),ms);
  try{
    const r=await fetch(u,{cache:'no-store',signal:ctrl.signal});
    if(!r.ok)throw Error('HTTP '+r.status);
    return r;
  }finally{
    clearTimeout(id);
  }
}
async function fetchJSON(u,normalize=true){
  const r=await fetchWithTimeout(u);
  const data=await r.json();
  return normalize?Core.normalize(data):data;
}
async function json(p,refresh=false){if(!refresh){const cached=await get('json:'+p);if(cached)return cached;}try{const v=await fetchJSON(url(p));await put('json:'+p,v);return v;}catch(e){const old=await get('json:'+p);if(old)return old;const r=await fetch(p);if(!r.ok)throw e;return Core.normalize(await r.json());}}
async function catalog(){const tests=await json('tests/index.json'),c=await json('content/index.json');let resources=[];for(const l of c.levels||[])for(const s of l.subjects||[])for(const lesson of s.lessons||[])for(const r of lesson.resources||[])resources.push({...r,subject:s.title,level:norm(l.code),testPath:lesson.test_path||''});const extra=await get('tree')||await fetch('resources-extra.json').then(r=>r.json()).catch(()=>[]);const paths=new Set(resources.map(r=>r.path));resources.push(...extra.filter(r=>!paths.has(r.path)));return {tests:(tests.tests||[]).map(t=>({...t,level:norm(t.level)})),resources};}
async function state(){const profile=await get('profile')||{name:'',institution:'',className:'',level:'2BACPC',language:'ar',dark:false};const c=await catalog(),history=await get('history')||[],draft=await get('draft'),cached=await get('cached')||[];return {profile,levels:['1AC','2AC','3AC','TCS','1BAC','2BACPC'].map((code,i)=>({code,label:['الأولى إعدادي','الثانية إعدادي','الثالثة إعدادي','الجذع المشترك','الأولى بكالوريا','الثانية بكالوريا علوم فيزيائية'][i]})),resources:c.resources.filter(r=>r.level===profile.level).map(r=>({...r,cached:cached.includes(r.path)})),tests:c.tests.filter(t=>t.level===profile.level),history:history.map(a=>({id:a.id,title:a.test.title,level:a.student.level,mode:a.mode,score20:a.score20,pending:a.pending,submitted:a.submitted,student:a.student.name})),draft:draft?{id:draft.id,title:draft.test.title,position:draft.position,total:draft.test.questions.length,mode:draft.mode}:null,lastSync:await get('sync'),news:await get('news')||[]};}
async function sync(){
  const coreErrors=[];
  for(const p of ['tests/index.json','content/index.json']){
    try{await put('json:'+p,await fetchJSON(url(p)));}catch(e){coreErrors.push(p);}
  }
  try{
    const tree=await fetchJSON('https://api.github.com/repos/mohamedezziymy95/techer-files/git/trees/main?recursive=1',false);
    if(tree&&!tree.truncated&&Array.isArray(tree.tree)){
      await put('tree',tree.tree.filter(f=>f.type==='blob'&&/^(1AC|2AC|3AC|TCS|1BAC|2BACPC)\//.test(f.path)&&/\.(pdf|html?|png|jpe?g|webp|gif|mp4|webm|m4v|mp3|wav)$/i.test(f.path)).map(f=>({path:f.path,title:decodeURIComponent(f.path.split('/').pop().replace(/\.[^.]+$/,'')),level:f.path.split('/')[0],subject:'الفيزياء والكيمياء',category:classifyCategory(f.path)})));
    }
  }catch(e){console.warn('Tree sync skipped:',e);}
  try{
    const a=await fetchJSON(url('ads.json'));
    await put('news',Array.isArray(a)?a:a.ads||[]);
  }catch(e){}
  if(coreErrors.length===2)throw Error('تعذر الاتصال بالخادم لتحديث المحتوى؛ احتُفظ بالنسخة المحفوظة.');
  await put('sync',new Date().toISOString());
  return state();
}
async function submit(a){a.grades=a.test.questions.map(q=>Core.grade(q,a));a.submitted=new Date().toISOString();Core.totals(a);const h=await get('history')||[];await put('history',[a,...h.filter(x=>x.id!==a.id)]);await put('draft',null);return a;}
const expired=a=>a.mode==='exam'&&Date.now()-Date.parse(a.started)>=a.test.duration*60000;
async function blob(p,saveOffline=true){
  const cached=await get('file:'+p);
  if(cached)return cached;
  let r;
  try{r=await fetchWithTimeout(url(p),30000);if(!r.ok)throw Error('HTTP '+r.status);}catch(e){r=await fetch(p);if(!r.ok)throw e;}
  const b=await r.blob();
  if(saveOffline){
    if(b.size>25*1024*1024)throw Error('حجم الملف كبير جداً للتخزين الداخلي على iOS (الحد الأقصى 25 MB)');
    try{
      await put('file:'+p,b);
      await put('cached',[...new Set([...(await get('cached')||[]),p])]);
    }catch(e){
      console.warn('Storage quota exceeded on iOS Safari:',e);
    }
  }
  return b;
}
async function call(op,d={}){if(op==='init')return state();if(op==='sync')return sync();if(op==='profile'){if(!d.name.trim()||!d.className.trim())throw Error('أدخل الاسم والقسم');await put('profile',{...d,level:norm(d.level)});return state();}
if(op==='resource'||op==='cache'){const s=await state();if(!s.resources.some(r=>r.path===d.path))throw Error('مورد غير موجود');const b=await blob(d.path,op==='cache'||!/\.(mp4|webm|m4v)$/i.test(d.path));if(op==='resource')await Viewer.open(d.path,b,url(d.path));return state();}
if(op==='start'){const s=await state(),t=s.tests.find(t=>t.id===d.testId);if(!t)throw Error('اختبار غير موجود');const path='tests/'+t.path.replace(/^tests\//,'');let raw;try{raw=await json(path,true);}catch(e){throw Error('تعذر قراءة ملف الاختبار '+path+'؛ راجع JSON والشرطة العكسية في الصيغ الرياضية.');}const test=Core.test({...t,...raw});const a={id:crypto.randomUUID(),test,student:s.profile,mode:d.mode,started:new Date().toISOString(),submitted:null,position:0,responses:{},grades:[]};await put('draft',a);return a;}
if(['resume','save','finish','check','hint','transfer'].includes(op)){let a=await get('draft');if(!a)throw Error('لا توجد محاولة محفوظة');if(d.responses)a.responses=d.responses;if(d.position!==undefined)a.position=d.position;if(op==='finish')return submit(a);if(expired(a))return {expired:true,attempt:await submit(a)};if(op==='resume')return a;if(op==='save'){await put('draft',a);return {saved:true};}if(a.mode!=='training')throw Error('المساعدة متاحة في التدريب فقط');const q=a.test.questions.find(q=>q.id===d.questionId);if(!q)throw Error('سؤال غير موجود');const r=a.responses[q.id]??=Core.response();if(op==='hint'){r.hints=Math.min(r.hints+1,q.learning?.hints?.length||0);await put('draft',a);return {response:r,hints:q.learning?.hints?.slice(0,r.hints)||[]};}if(op==='transfer'){const extra=d.practice!==undefined?q.practice[d.practice]:q.learning?.transfer;if(!extra)throw Error('لا يوجد تمرين إضافي');const nq=Core.test({questions:[extra]}).questions[0],g=Core.grade(nq,{test:{questions:[nq]},responses:{[nq.id]:d.response}});r.transferSolved=g.correct;await put('draft',a);return g;}const g=Core.grade(q,a);if(r.firstEarned===null){r.firstEarned=g.earned;r.firstHelped=r.hints>0;}r.checks++;await put('draft',a);return {grade:g,response:r,explanation:q.explanation,recommendation:q.recommendation};}
if(['result','review','report'].includes(op)){const history=await get('history')||[],a=history.find(a=>a.id===d.id);if(!a)throw Error('النتيجة غير موجودة');if(op==='review'){const q=a.test.questions.find(q=>q.id===d.questionId),g=a.grades.find(g=>g.questionId===d.questionId);if(!q?.rubric.length||q.rubric.some(c=>!Number.isFinite(d.scores[c.id])||d.scores[c.id]<0||d.scores[c.id]>c.points))throw Error('تنقيط غير صحيح');const total=Object.values(d.scores).reduce((s,x)=>s+x,0);if(total>q.points)throw Error('تجاوز سلم التنقيط');Object.assign(g,{criteria:d.scores,earned:total,pending:false,reviewed:true,correct:Math.abs(total-q.points)<1e-8,feedback:d.feedback});Core.totals(a);await put('history',history);}if(op==='report'){Viewer.report(a,d.language);return true;}return a;}
if(op==='attach')return new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept='image/png,image/jpeg,image/webp';input.oncancel=()=>resolve(null);input.onchange=()=>{const f=input.files[0];if(!f||f.size>8*1024*1024){alert('اختر صورة أقل من 8 MB');resolve(null);return;}const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(f);};input.click();});
if(op==='newsLink'){const news=await get('news')||[];if(!news.some(n=>n.link===d.link)||!d.link.startsWith('https://'))throw Error('رابط غير صالح');window.open(d.link,'_blank','noopener');return true;}throw Error('عملية غير مدعومة: '+op);}
return {call,ROOT};})();
