'use strict';
const Backend = (() => {
  const OWNER = 'mohamedezziymy95';
  const REPO = 'techer-files';
  const BRANCH = 'main';
  const ROOT = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${BRANCH}/`;
  const TREE_API = `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${BRANCH}?recursive=1`;

  const DB = new Promise((resolve, reject) => {
    const r = indexedDB.open('edu-ezziymy-iphone', 2);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('data')) {
        r.result.createObjectStore('data');
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

  async function get(k) {
    const db = await DB;
    return new Promise((resolve, reject) => {
      const r = db.transaction('data').objectStore('data').get(k);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  async function put(k, v) {
    const db = await DB;
    return new Promise((resolve, reject) => {
      const t = db.transaction('data', 'readwrite');
      t.objectStore('data').put(v, k);
      t.oncomplete = () => resolve(v);
      t.onerror = () => reject(t.error);
    });
  }

  const norm = l => (l === '2BAC' ? '2BACPC' : l);
  const url = p => new URL(p.split('/').map(encodeURIComponent).join('/'), ROOT).href;

  function classifyCategory(p) {
    if (/exerc|تمارين|auto-?[eé]val/i.test(p)) return 'تمارين';
    if (/devoir|فروض/i.test(p)) return 'فروض';
    if (/exam|امتحان/i.test(p)) return 'امتحانات';
    return 'دروس';
  }

  function detectLevel(p) {
    const first = p.split('/')[0] || '';
    const map = {
      '1AC': '1AC',
      '2AC': '2AC',
      '3AC': '3AC',
      'TCS': 'TCS',
      'TCSF': 'TCS',
      '1BAC': '1BAC',
      '2BAC': '2BACPC',
      '2BACPC': '2BACPC'
    };
    return map[first.toUpperCase()] || '';
  }

  function formatTitle(filePath) {
    const rawName = filePath.split('/').pop() || filePath;
    const withoutExt = rawName.replace(/\.[^.]+$/, '');
    try {
      return decodeURIComponent(withoutExt).replace(/[_]+/g, ' ').trim();
    } catch {
      return withoutExt.replace(/[_]+/g, ' ').trim();
    }
  }

  async function fetchWithTimeout(u, ms = 20000) {
    const ctrl = new AbortController();
    const id = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(u, { cache: 'no-store', signal: ctrl.signal });
      if (!r.ok) throw Error('HTTP ' + r.status);
      return r;
    } finally {
      clearTimeout(id);
    }
  }

  async function fetchJSON(u, normalize = false) {
    const r = await fetchWithTimeout(u);
    const data = await r.json();
    return normalize && window.Core ? Core.normalize(data) : data;
  }

  async function fetchRepoTree() {
    const treeData = await fetchJSON(TREE_API, false);
    const entries = Array.isArray(treeData?.tree) ? treeData.tree : [];
    const allowedExt = /\.(pdf|html?|png|jpe?g|webp|gif|mp4|webm|m4v|mp3|wav|ogg)$/i;

    return entries
      .filter(f => f.type === 'blob' && allowedExt.test(f.path))
      .map(f => {
        const level = detectLevel(f.path);
        return {
          path: f.path,
          title: formatTitle(f.path),
          level,
          subject: 'الفيزياء والكيمياء',
          category: classifyCategory(f.path),
          size: f.size || 0
        };
      });
  }

  async function catalog(forceRefresh = false) {
    let repoFiles = !forceRefresh ? await get('repo_tree') : null;
    if (!Array.isArray(repoFiles)) {
      try {
        repoFiles = await fetchRepoTree();
        await put('repo_tree', repoFiles);
      } catch {
        repoFiles = (await get('repo_tree')) || [];
      }
    }

    let tests = [];
    try {
      const tData = await fetchJSON(url('tests/index.json'), true);
      tests = Array.isArray(tData?.tests) ? tData.tests : [];
      await put('json:tests/index.json', tests);
    } catch {
      tests = (await get('json:tests/index.json')) || [];
    }

    return {
      tests: tests.map(t => ({ ...t, level: norm(t.level) })),
      resources: repoFiles
    };
  }

  async function state() {
    const profile = (await get('profile')) || {
      name: '',
      institution: '',
      className: '',
      level: '2BACPC',
      language: 'ar',
      dark: false
    };
    const c = await catalog(false);
    const history = (await get('history')) || [];
    const draft = await get('draft');
    const cached = (await get('cached')) || [];
    const currentLevel = norm(profile.level);

    const matchedResources = c.resources.filter(r => !r.level || r.level === currentLevel);
    const visibleResources = (matchedResources.length ? matchedResources : c.resources).map(r => ({
      ...r,
      cached: cached.includes(r.path)
    }));

    return {
      profile: { ...profile, level: currentLevel },
      levels: ['1AC', '2AC', '3AC', 'TCS', '1BAC', '2BACPC'].map((code, i) => ({
        code,
        label: [
          'الأولى إعدادي',
          'الثانية إعدادي',
          'الثالثة إعدادي',
          'الجذع المشترك',
          'الأولى بكالوريا',
          'الثانية بكالوريا علوم فيزيائية'
        ][i]
      })),
      resources: visibleResources,
      tests: c.tests.filter(t => t.level === currentLevel),
      history: history.map(a => ({
        id: a.id,
        title: a.test.title,
        level: a.student.level,
        mode: a.mode,
        score20: a.score20,
        pending: a.pending,
        submitted: a.submitted,
        student: a.student.name
      })),
      draft: draft
        ? {
            id: draft.id,
            title: draft.test.title,
            position: draft.position,
            total: draft.test.questions.length,
            mode: draft.mode
          }
        : null,
      lastSync: await get('sync'),
      news: (await get('news')) || []
    };
  }

  async function sync() {
    const repoFiles = await fetchRepoTree();
    await put('repo_tree', repoFiles);

    try {
      const tData = await fetchJSON(url('tests/index.json'), true);
      await put('json:tests/index.json', Array.isArray(tData?.tests) ? tData.tests : []);
    } catch {}

    try {
      const a = await fetchJSON(url('ads.json'), false);
      await put('news', Array.isArray(a) ? a : a.ads || []);
    } catch {
      await put('news', []);
    }

    await put('sync', new Date().toISOString());
    return state();
  }

  async function submit(a) {
    a.grades = a.test.questions.map(q => Core.grade(q, a));
    a.submitted = new Date().toISOString();
    Core.totals(a);
    const h = (await get('history')) || [];
    await put('history', [a, ...h.filter(x => x.id !== a.id)]);
    await put('draft', null);
    return a;
  }

  const expired = a =>
    a.mode === 'exam' && Date.now() - Date.parse(a.started) >= a.test.duration * 60000;

  async function fetchPdfArrayBuffer(p) {
    const directUrl = url(p);
    let resp;
    try {
      resp = await fetchWithTimeout(directUrl, 30000);
    } catch (_) {
      resp = await fetch(p, { cache: 'no-store' });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
    }
    const buf = await resp.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const sig = new TextDecoder().decode(bytes.slice(0, 5));
    if (sig !== '%PDF-') {
      // بعض الملفات على GitHub LFS أو روابط تحويل قد ترجع نصاً أو صفحة
      const textSample = new TextDecoder().decode(bytes.slice(0, 300));
      if (textSample.includes('git-lfs.github.com')) {
        throw new Error('هذا الملف مخزّن عبر Git LFS ولا يدعم التحميل المباشر من raw.githubusercontent.com');
      }
    }
    return new Blob([buf], { type: 'application/pdf' });
  }

  async function blob(p, saveOffline = true) {
    const isPdf = /\.pdf$/i.test(p);
    const cachedBlob = await get('file:' + p);
    if (cachedBlob) {
      if (isPdf && cachedBlob.type !== 'application/pdf') {
        return new Blob([await cachedBlob.arrayBuffer()], { type: 'application/pdf' });
      }
      return cachedBlob;
    }

    const b = isPdf ? await fetchPdfArrayBuffer(p) : await (async () => {
      let r;
      try {
        r = await fetchWithTimeout(url(p), 30000);
      } catch (_) {
        r = await fetch(p);
        if (!r.ok) throw new Error('HTTP ' + r.status);
      }
      return r.blob();
    })();

    if (saveOffline) {
      if (b.size > 25 * 1024 * 1024) {
        throw Error('حجم الملف كبير جداً للتخزين الداخلي في المتصفح (الحد الأقصى 25 MB)');
      }
      try {
        await put('file:' + p, b);
        const list = (await get('cached')) || [];
        await put('cached', [...new Set([...list, p])]);
      } catch (e) {
        console.warn('Storage quota exceeded:', e);
      }
    }
    return b;
  }

  async function call(op, d = {}) {
    if (op === 'init') return state();
    if (op === 'sync') return sync();
    if (op === 'profile') {
      if (!d.name.trim() || !d.className.trim()) throw Error('أدخل الاسم والقسم');
      await put('profile', { ...d, level: norm(d.level) });
      return state();
    }
    if (op === 'resource' || op === 'cache') {
      const s = await state();
      if (!s.resources.some(r => r.path === d.path)) throw Error('مورد غير موجود في المستودع');
      const shouldCache = op === 'cache' || !/\.(mp4|webm|m4v)$/i.test(d.path);
      const b = await blob(d.path, shouldCache);
      if (op === 'resource') await Viewer.open(d.path, b, url(d.path), s.profile);
      return state();
    }
    if (op === 'start') {
      const s = await state();
      const t = s.tests.find(t => t.id === d.testId);
      if (!t) throw Error('اختبار غير موجود');
      const path = 'tests/' + t.path.replace(/^tests\//, '');
      const raw = await fetchJSON(url(path), true);
      const test = Core.test({ ...t, ...raw });
      const a = {
        id: crypto.randomUUID(),
        test,
        student: s.profile,
        mode: d.mode,
        started: new Date().toISOString(),
        submitted: null,
        position: 0,
        responses: {},
        grades: []
      };
      await put('draft', a);
      return a;
    }
    if (['resume', 'save', 'finish', 'check', 'hint', 'transfer'].includes(op)) {
      let a = await get('draft');
      if (!a) throw Error('لا توجد محاولة محفوظة');
      if (d.responses) a.responses = d.responses;
      if (d.position !== undefined) a.position = d.position;
      if (op === 'finish') return submit(a);
      if (expired(a)) return { expired: true, attempt: await submit(a) };
      if (op === 'resume') return a;
      if (op === 'save') {
        await put('draft', a);
        return { saved: true };
      }
      if (a.mode !== 'training') throw Error('المساعدة متاحة في التدريب فقط');
      const q = a.test.questions.find(q => q.id === d.questionId);
      if (!q) throw Error('سؤال غير موجود');
      const r = (a.responses[q.id] ??= Core.response());
      if (op === 'hint') {
        r.hints = Math.min(r.hints + 1, q.learning?.hints?.length || 0);
        await put('draft', a);
        return { response: r, hints: q.learning?.hints?.slice(0, r.hints) || [] };
      }
      if (op === 'transfer') {
        const extra = d.practice !== undefined ? q.practice[d.practice] : q.learning?.transfer;
        if (!extra) throw Error('لا يوجد تمرين إضافي');
        const nq = Core.test({ questions: [extra] }).questions[0];
        const g = Core.grade(nq, { test: { questions: [nq] }, responses: { [nq.id]: d.response } });
        r.transferSolved = g.correct;
        await put('draft', a);
        return g;
      }
      const g = Core.grade(q, a);
      if (r.firstEarned === null) {
        r.firstEarned = g.earned;
        r.firstHelped = r.hints > 0;
      }
      r.checks++;
      await put('draft', a);
      return { grade: g, response: r, explanation: q.explanation, recommendation: q.recommendation };
    }
    if (['result', 'review', 'report'].includes(op)) {
      const history = (await get('history')) || [];
      const a = history.find(a => a.id === d.id);
      if (!a) throw Error('النتيجة غير موجودة');
      if (op === 'review') {
        const q = a.test.questions.find(q => q.id === d.questionId);
        const g = a.grades.find(g => g.questionId === q.id);
        if (
          !q?.rubric.length ||
          q.rubric.some(
            c => !Number.isFinite(d.scores[c.id]) || d.scores[c.id] < 0 || d.scores[c.id] > c.points
          )
        ) {
          throw Error('تنقيط غير صحيح');
        }
        const total = Object.values(d.scores).reduce((s, x) => s + x, 0);
        if (total > q.points) throw Error('تجاوز سلم التنقيط');
        Object.assign(g, {
          criteria: d.scores,
          earned: total,
          pending: false,
          reviewed: true,
          correct: Math.abs(total - q.points) < 1e-8,
          feedback: d.feedback
        });
        Core.totals(a);
        await put('history', history);
      }
      if (op === 'report') {
        Viewer.report(a, d.language);
        return true;
      }
      return a;
    }
    if (op === 'attach') {
      return new Promise(resolve => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png,image/jpeg,image/webp';
        input.oncancel = () => resolve(null);
        input.onchange = () => {
          const f = input.files[0];
          if (!f || f.size > 8 * 1024 * 1024) {
            alert('اختر صورة أقل من 8 MB');
            resolve(null);
            return;
          }
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.readAsDataURL(f);
        };
        input.click();
      });
    }
    if (op === 'newsLink') {
      const news = (await get('news')) || [];
      if (!news.some(n => n.link === d.link) || !d.link.startsWith('https://')) {
        throw Error('رابط غير صالح');
      }
      window.open(d.link, '_blank', 'noopener');
      return true;
    }
    throw Error('عملية غير مدعومة: ' + op);
  }

  return { call };
})();
