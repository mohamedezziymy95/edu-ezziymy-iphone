const CACHE='edu-shell-v3-protected';
const CORE_FILES=[
  "./",
  "index.html",
  "manifest.webmanifest",
  "app.js",
  "backend.js",
  "core.js",
  "viewer.js",
  "styles.css",
  "mobile.css",
  "app.png",
  "resources-extra.json",
  "content/index.json",
  "tests/index.json",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "fonts/Tajawal-Regular.ttf",
  "fonts/Tajawal-Bold.ttf",
  "katex/katex.min.css",
  "katex/katex.min.js",
  "katex/auto-render.min.js",
  "pdfjs/pdf.mjs",
  "pdfjs/pdf.worker.mjs"
];

self.addEventListener('install',e=>{
  e.waitUntil(
    caches.open(CACHE).then(async cache=>{
      await Promise.allSettled(CORE_FILES.map(url=>cache.add(url)));
    }).then(()=>self.skipWaiting())
  );
});

self.addEventListener('activate',e=>{
  e.waitUntil(
    Promise.all([
      caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('edu-shell-')&&k!==CACHE).map(k=>caches.delete(k)))),
      self.clients.claim()
    ])
  );
});

self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  if(u.origin!==location.origin)return;
  e.respondWith(
    fetch(e.request).then(r=>{
      if(r&&r.ok){
        const copy=r.clone();
        caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{});
      }
      return r;
    }).catch(()=>caches.match(e.request).then(r=>r||(e.request.mode==='navigate'?caches.match('./'):Response.error())))
  );
});
