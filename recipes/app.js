(() => {
  'use strict';

  const STORAGE_KEY = 'recipeBox.v1';

  const EXAMPLE = {
    title: 'Wagyu Mazesoba (Abura Soba)',
    description: 'Soupless ramen tossed in a tangy soy-vinegar sauce, topped with seared wagyu and an egg yolk.',
    base_servings: 2,
    ingredients: [
      { id: '0001', name: 'fresh ramen noodles', amount: 250, unit: 'g' },
      { id: '0002', name: 'wagyu steak, thinly sliced', amount: 200, unit: 'g' },
      { id: '0003', name: 'soy sauce', amount: 3, unit: 'tbsp' },
      { id: '0004', name: 'rice vinegar', amount: 2, unit: 'tbsp' },
      { id: '0005', name: 'sesame oil', amount: 1, unit: 'tbsp' },
      { id: '0006', name: 'oyster sauce', amount: 1, unit: 'tsp' },
      { id: '0007', name: 'sugar', amount: 1, unit: 'tsp' },
      { id: '0008', name: 'garlic clove, grated', amount: 1 },
      { id: '0009', name: 'chili oil', amount: 1, unit: 'tbsp' },
      { id: '0010', name: 'spring onions, sliced', amount: 2 },
      { id: '0011', name: 'egg yolks', amount: 2 }
    ],
    steps: [
      { id: 's1', title: 'Make the sauce', content: 'Divide {0003}, {0004}, {0005}, {0006}, {0007} and {0008} between two bowls.' },
      { id: 's2', title: 'Sear the wagyu', content: 'Sear {0002} in a very hot pan about 30 seconds per side.', timer_seconds: 60 },
      { id: 's3', title: 'Cook the noodles', content: 'Boil {0001} for 2–3 minutes. Drain well.', timer_seconds: 150 },
      { id: 's4', title: 'Toss', content: 'Add the hot noodles to the bowls and toss hard to coat.' },
      { id: 's5', title: 'Top and serve', content: 'Top with wagyu, {0010} and {0011}. Add extra vinegar and {0009} to taste.' }
    ],
    notes: 'Add vinegar at the table a teaspoon at a time until it tastes right.'
  };

  const UNIT_LABELS = { g: 'g', kg: 'kg', ml: 'ml', l: 'L', tsp: 'tsp', tbsp: 'tbsp', cup: 'cup', fl_oz: 'fl oz', oz: 'oz', lb: 'lb', pinch: 'pinch' };
  const FRACS = [[0, ''], [1/4, '¼'], [1/3, '⅓'], [1/2, '½'], [2/3, '⅔'], [3/4, '¾'], [1, '']];

  const $ = (s) => document.querySelector(s);
  const app = $('#app');
  const modal = $('#modal');
  const jsonText = $('#jsonText');
  const jsonMsg = $('#jsonMsg');

  let recipes = loadStored();
  let active = 0;
  const servings = {};          // recipe index -> servings
  const checked = new Set();    // "index:ingredientId"
  const timers = {};            // "index:stepId" -> { remaining, handle }

  /* ---------- storage + validation ---------- */

  function loadStored() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const list = normalize(JSON.parse(raw));
        if (list.length) return list;
      }
    } catch (e) { /* ignore and fall back */ }
    return normalize(EXAMPLE);
  }

  function persist() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ recipes })); }
    catch (e) { toast('Could not save to browser storage'); }
  }

  function normalize(data) {
    let list;
    if (Array.isArray(data)) list = data;
    else if (data && Array.isArray(data.recipes)) list = data.recipes;
    else if (data && typeof data === 'object') list = [data];
    else throw new Error('JSON must be a recipe, an array of recipes, or {"recipes": [...]}.');
    if (!list.length) throw new Error('No recipes found.');

    return list.map((r, i) => {
      if (!r || typeof r.title !== 'string' || !r.title.trim())
        throw new Error(`Recipe ${i + 1}: "title" is required.`);
      if (!Array.isArray(r.ingredients)) throw new Error(`${r.title}: "ingredients" must be an array.`);
      if (!Array.isArray(r.steps)) throw new Error(`${r.title}: "steps" must be an array.`);

      const ingredients = r.ingredients.map((ing, j) => {
        if (!ing || typeof ing.name !== 'string') throw new Error(`${r.title}: ingredient ${j + 1} needs a "name".`);
        const amount = Number(ing.amount);
        if (!Number.isFinite(amount)) throw new Error(`${r.title}: "${ing.name}" needs a numeric "amount".`);
        return { id: String(ing.id ?? String(j + 1).padStart(4, '0')), name: ing.name, amount, unit: ing.unit || null };
      });

      const steps = r.steps.map((s, j) => {
        const content = typeof s === 'string' ? s : s && s.content;
        if (typeof content !== 'string') throw new Error(`${r.title}: step ${j + 1} needs "content".`);
        const t = Number(s && s.timer_seconds);
        return {
          id: String((s && s.id) ?? `s${j + 1}`),
          title: (s && s.title) || `Step ${j + 1}`,
          content,
          timer_seconds: Number.isFinite(t) && t > 0 ? Math.round(t) : null
        };
      });

      const base = Number(r.base_servings);
      return {
        title: r.title.trim(),
        description: r.description || '',
        base_servings: Number.isFinite(base) && base > 0 ? base : 4,
        ingredients, steps,
        notes: r.notes || ''
      };
    });
  }

  /* ---------- formatting ---------- */

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const trimNum = (n, d) => String(Number(n.toFixed(d)));

  function fmtFraction(n) {
    if (n <= 0) return '0';
    let whole = Math.floor(n);
    const frac = n - whole;
    let best = FRACS[0], diff = Infinity;
    for (const f of FRACS) {
      const d = Math.abs(frac - f[0]);
      if (d < diff) { diff = d; best = f; }
    }
    if (diff > 0.06) return trimNum(n, 2);
    if (best[0] === 1) { whole += 1; best = FRACS[0]; }
    if (whole === 0) return best[1] || trimNum(n, 2);
    return whole + best[1];
  }

  function fmtAmount(n, unit) {
    if (unit === 'g' || unit === 'ml') return n >= 10 ? String(Math.round(n)) : trimNum(n, 1);
    if (['kg', 'l', 'oz', 'lb', 'fl_oz'].includes(unit)) return trimNum(n, 2);
    return fmtFraction(n);
  }

  function unitLabel(unit, n) {
    if (!unit) return '';
    if (unit === 'pinch' && n > 1) return 'pinches';
    if (unit === 'cup' && n > 1) return 'cups';
    return UNIT_LABELS[unit] || unit;
  }

  function qty(ing, factor) {
    const n = ing.amount * factor;
    const u = unitLabel(ing.unit, n);
    return u ? `${fmtAmount(n, ing.unit)} ${u}` : fmtAmount(n, ing.unit);
  }

  const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  /* ---------- rendering ---------- */

  function renderTabs() {
    const nav = $('#recipeTabs');
    if (recipes.length < 2) { nav.hidden = true; nav.innerHTML = ''; return; }
    nav.hidden = false;
    nav.innerHTML = recipes.map((r, i) =>
      `<button class="tab ${i === active ? 'active' : ''}" data-i="${i}">${esc(r.title)}</button>`).join('');
  }

  function stepHtml(content, byId, factor) {
    return esc(content).replace(/\{([^}]+)\}/g, (m, id) => {
      const ing = byId[id];
      return ing ? `<span class="amt">${esc(qty(ing, factor))} ${esc(ing.name)}</span>` : m;
    });
  }

  function timerLabel(key, secs) {
    const t = timers[key];
    const remaining = t ? t.remaining : secs;
    if (remaining === 0) return 'Done ✓';
    return (t && t.handle ? '⏸ ' : '▶ ') + mmss(remaining);
  }

  function timerClass(key) {
    const t = timers[key];
    if (!t) return 'timer';
    if (t.remaining === 0) return 'timer done';
    return t.handle ? 'timer running' : 'timer';
  }

  function timerHtml(step) {
    const key = `${active}:${step.id}`;
    return `<div class="timer-row">
      <button class="${timerClass(key)}" data-timer="${esc(key)}" data-secs="${step.timer_seconds}">${timerLabel(key, step.timer_seconds)}</button>
      <button class="timer-reset" data-reset="${esc(key)}" ${timers[key] ? '' : 'hidden'}>Reset</button>
    </div>`;
  }

  function render() {
    renderTabs();
    if (!recipes.length) {
      app.innerHTML = `<div class="empty"><p>No recipes yet.</p>
        <button class="btn primary" data-act="open-json">Add JSON</button></div>`;
      return;
    }
    if (active >= recipes.length) active = 0;
    const r = recipes[active];
    const s = servings[active] ?? r.base_servings;
    const factor = s / r.base_servings;
    const byId = Object.fromEntries(r.ingredients.map((i) => [i.id, i]));

    app.innerHTML = `
      <article class="card">
        <header class="card-head">
          <div>
            <h2 class="title">${esc(r.title)}</h2>
            ${r.description ? `<p class="desc">${esc(r.description)}</p>` : ''}
          </div>
          <button class="icon-btn danger" data-act="remove" aria-label="Remove recipe" title="Remove recipe">🗑</button>
        </header>

        <div class="servings">
          <span>Servings</span>
          <div class="stepper">
            <button data-act="dec" aria-label="Fewer servings">−</button>
            <output>${s}</output>
            <button data-act="inc" aria-label="More servings">+</button>
          </div>
          ${s !== r.base_servings ? '<button class="link-btn" data-act="reset">Reset</button>' : ''}
        </div>

        <div class="cols">
          <section>
            <h3>Ingredients</h3>
            <ul class="ingredients">
              ${r.ingredients.map((i) => {
                const key = `${active}:${i.id}`;
                const on = checked.has(key);
                return `<li class="${on ? 'done' : ''}"><label>
                  <input type="checkbox" data-key="${esc(key)}" ${on ? 'checked' : ''}>
                  <span class="qty">${esc(qty(i, factor))}</span>
                  <span class="name">${esc(i.name)}</span></label></li>`;
              }).join('')}
            </ul>
          </section>
          <section>
            <h3>Steps</h3>
            <ol class="steps">
              ${r.steps.map((st, n) => `
                <li>
                  <div class="step-num">${n + 1}</div>
                  <div class="step-body">
                    <div class="step-title">${esc(st.title)}</div>
                    <p>${stepHtml(st.content, byId, factor)}</p>
                    ${st.timer_seconds ? timerHtml(st) : ''}
                  </div>
                </li>`).join('')}
            </ol>
          </section>
        </div>

        ${r.notes ? `<aside class="notes"><h3>Notes</h3><p>${esc(r.notes)}</p></aside>` : ''}
      </article>`;
  }

  /* ---------- timers ---------- */

  function updateTimer(key) {
    const btn = document.querySelector(`[data-timer="${CSS.escape(key)}"]`);
    if (!btn) return;
    btn.textContent = timerLabel(key, Number(btn.dataset.secs));
    btn.className = timerClass(key);
    const reset = document.querySelector(`[data-reset="${CSS.escape(key)}"]`);
    if (reset) reset.hidden = !timers[key];
  }

  function toggleTimer(key, secs) {
    let t = timers[key];
    if (!t || t.remaining === 0) t = timers[key] = { remaining: secs, handle: null };
    if (t.handle) {
      clearInterval(t.handle);
      t.handle = null;
    } else {
      t.handle = setInterval(() => {
        t.remaining -= 1;
        if (t.remaining <= 0) {
          t.remaining = 0;
          clearInterval(t.handle);
          t.handle = null;
          ding();
          toast('⏰ Timer done!');
        }
        updateTimer(key);
      }, 1000);
    }
    updateTimer(key);
  }

  function resetTimer(key) {
    if (timers[key]?.handle) clearInterval(timers[key].handle);
    delete timers[key];
    updateTimer(key);
  }

  function clearAllTimers() {
    Object.keys(timers).forEach((k) => { if (timers[k].handle) clearInterval(timers[k].handle); delete timers[k]; });
  }

  function ding() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.35, 0.7].forEach((delay) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = 880;
        o.connect(g); g.connect(ctx.destination);
        g.gain.setValueAtTime(0.2, ctx.currentTime + delay);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.3);
        o.start(ctx.currentTime + delay);
        o.stop(ctx.currentTime + delay + 0.3);
      });
    } catch (e) { /* no audio */ }
  }

  /* ---------- toast ---------- */

  let toastTimer;
  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2500);
  }

  /* ---------- modal ---------- */

  function showMsg(text, type) {
    jsonMsg.textContent = text;
    jsonMsg.className = `msg ${type}`;
    jsonMsg.hidden = false;
  }

  function openModal() {
    modal.hidden = false;
    jsonMsg.hidden = true;
    setTimeout(() => jsonText.focus(), 50);
  }
  function closeModal() { modal.hidden = true; }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read the file.'));
      reader.readAsText(file);
    });
  }

  function parseText(text) {
    let data;
    try { data = JSON.parse(text); }
    catch (e) { throw new Error(`Invalid JSON: ${e.message}`); }
    return normalize(data);
  }

  async function fillFromFile(file) {
    if (!file) return;
    try {
      const text = await readFile(file);
      jsonText.value = text;
      const list = parseText(text);
      showMsg(`Found ${list.length} recipe${list.length > 1 ? 's' : ''} in "${file.name}". Click "Save to site".`, 'ok');
    } catch (e) {
      showMsg(e.message, 'error');
    }
  }

  function applyJson() {
    const text = jsonText.value.trim();
    if (!text) return showMsg('Paste some JSON or drop a file first.', 'error');
    let list;
    try { list = parseText(text); }
    catch (e) { return showMsg(e.message, 'error'); }

    clearAllTimers();
    checked.clear();
    Object.keys(servings).forEach((k) => delete servings[k]);

    if ($('#replaceAll').checked) {
      recipes = list;
      active = 0;
    } else {
      recipes.push(...list);
      active = recipes.length - list.length;
    }
    persist();
    render();
    closeModal();
    jsonText.value = '';
    toast(`Added ${list.length} recipe${list.length > 1 ? 's' : ''}`);
  }

  /* ---------- save / load ---------- */

  async function saveFile() {
    const json = JSON.stringify({ recipes }, null, 2);
    const suggestedName = 'recipes.json';

    if ('showSaveFilePicker' in window) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName,
          types: [{ description: 'JSON file', accept: { 'application/json': ['.json'] } }]
        });
        const writable = await handle.createWritable();
        await writable.write(json);
        await writable.close();
        toast(`Saved as ${handle.name}`);
      } catch (e) {
        if (e.name !== 'AbortError') toast('Save failed');
      }
      return;
    }

    // Fallback for browsers without the save dialog API
    let name = prompt('Save as:', suggestedName);
    if (!name) return;
    if (!name.toLowerCase().endsWith('.json')) name += '.json';
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Downloaded ${name}`);
  }

  async function loadFile(file) {
    if (!file) return;
    try {
      const list = parseText(await readFile(file));
      clearAllTimers();
      checked.clear();
      Object.keys(servings).forEach((k) => delete servings[k]);
      recipes = list;
      active = 0;
      persist();
      render();
      toast(`Loaded ${list.length} recipe${list.length > 1 ? 's' : ''}`);
    } catch (e) {
      alert(e.message);
    }
  }

  /* ---------- events ---------- */

  $('#jsonBtn').addEventListener('click', openModal);
  $('#closeModal').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  $('#applyJson').addEventListener('click', applyJson);
  $('#exampleBtn').addEventListener('click', () => {
    jsonText.value = JSON.stringify(EXAMPLE, null, 2);
    jsonMsg.hidden = true;
  });
  $('#editCurrentBtn').addEventListener('click', () => {
    jsonText.value = JSON.stringify({ recipes }, null, 2);
    $('#replaceAll').checked = true;
    showMsg('Editing all current recipes. "Replace existing" is on.', 'ok');
  });
  $('#modalFile').addEventListener('change', (e) => { fillFromFile(e.target.files[0]); e.target.value = ''; });

  const dz = $('#dropZone');
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => fillFromFile(e.dataTransfer.files[0]));

  // Stop the browser opening a file dropped outside the drop zone
  ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));

  $('#saveBtn').addEventListener('click', saveFile);
  $('#loadBtn').addEventListener('click', () => $('#loadInput').click());
  $('#loadInput').addEventListener('change', (e) => { loadFile(e.target.files[0]); e.target.value = ''; });

  $('#recipeTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-i]');
    if (!btn) return;
    active = Number(btn.dataset.i);
    render();
  });

  app.addEventListener('click', (e) => {
    const timerBtn = e.target.closest('[data-timer]');
    if (timerBtn) return toggleTimer(timerBtn.dataset.timer, Number(timerBtn.dataset.secs));
    const resetBtn = e.target.closest('[data-reset]');
    if (resetBtn) return resetTimer(resetBtn.dataset.reset);

    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    const r = recipes[active];
    const current = servings[active] ?? r?.base_servings;

    if (act === 'inc') servings[active] = current + 1;
    else if (act === 'dec') servings[active] = Math.max(1, current - 1);
    else if (act === 'reset') delete servings[active];
    else if (act === 'open-json') return openModal();
    else if (act === 'remove') {
      if (!confirm(`Remove "${r.title}"?`)) return;
      clearAllTimers();
      checked.clear();
      Object.keys(servings).forEach((k) => delete servings[k]);
      recipes.splice(active, 1);
      active = Math.max(0, active - 1);
      persist();
    }
    render();
  });

  app.addEventListener('change', (e) => {
    const key = e.target.dataset.key;
    if (!key) return;
    e.target.checked ? checked.add(key) : checked.delete(key);
    e.target.closest('li').classList.toggle('done', e.target.checked);
  });

  render();
})();
