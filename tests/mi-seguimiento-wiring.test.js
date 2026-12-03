// Test de wiring (lectura de fuente) para el módulo principal de /mi-seguimiento/.
//
// La lógica pura vive en logic.js y se testea en mi-seguimiento.test.js; el
// cableado DOM+Supabase vive en app.js (ES module que importa el SDK de
// Supabase desde CDN) y no es require()-able.
// Igual que tracking-integration.test.js, aquí comprobamos por lectura de
// fichero que los cables críticos siguen conectados.
//
// Existe por la regresión de 2026-07-01 (ef4d483): loadCheckins pasó a exigir
// pacienteId (guard `if (!pacienteId) return []`), pero el re-sync tras marcar
// un check-in seguía llamándolo sin él → devolvía [] y la racha + calendario
// se pintaban a 0 hasta cerrar y reabrir la app.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MS_DIR = path.join(__dirname, '..', 'src', 'mi-seguimiento');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const indexNjk = read(MS_DIR, 'index.njk');
const appJs = read(MS_DIR, 'app.js');

test('re-sync tras check-in llama a loadCheckins con paciente.id', () => {
  assert.match(
    appJs,
    /await loadCheckins\(\s*from\s*,\s*paciente\.id\s*\)/,
    'el re-fetch tras upsertCheckin debe pasar paciente.id — sin él loadCheckins devuelve [] y la racha se repinta a 0'
  );
});

test('ninguna llamada a loadCheckins en app.js va sin pacienteId', () => {
  // Excluimos la definición (fromISO, pacienteId); cualquier otra invocación
  // con un solo argumento reintroduciría el bug de racha a 0.
  const calls = appJs.match(/loadCheckins\((?!fromISO)[^)]*\)/g) || [];
  for (const call of calls) {
    assert.ok(
      /,/.test(call),
      `llamada a loadCheckins sin pacienteId: "${call}"`
    );
  }
});

test('renderStreak devuelve la racha (la usa maybeCelebrarMilestone tras el check-in)', () => {
  const fn = appJs.match(/function renderStreak\([^)]*\)\s*\{[^{}]*\}/);
  assert.ok(fn, 'function renderStreak debe existir en app.js');
  assert.match(
    fn[0],
    /return n;/,
    'renderStreak debe devolver el número de racha — el handler de check-in hace `const racha = renderStreak(...)` y sin return el milestone nunca se celebra en el momento'
  );
});

// ---- Curso «Aprender» (Tarea 7: tarjeta, vista y navegación) ----

test('mi-seguimiento carga aprender-logic.js antes del módulo principal', () => {
  assert.match(indexNjk, /<script src="\/mi-seguimiento\/aprender-logic\.js"><\/script>[\s\S]*<script type="module" src="\/mi-seguimiento\/app\.js"><\/script>/);
});

test('la vista aprender existe y se navega con mostrarAprender', () => {
  assert.match(appJs, /data-view="aprender"|'aprender'/);
  assert.match(appJs, /function mostrarAprender\(\)/);
});

// ---- Curso «Aprender» (Tarea 8: loaders filtrados por paciente) ----

test('los loaders del curso filtran por la paciente logueada', () => {
  assert.match(appJs, /from\('curso_progreso'\)[\s\S]{0,200}?\.eq\('paciente_id', pacienteId\)/);
  assert.match(appJs, /from\('curso_overrides'\)[\s\S]{0,200}?\.eq\('paciente_id', pacienteId\)/);
});

// ---- Curso «Aprender» (Tarea 9: reproductor de lección) ----

test('completar lección hace upsert de curso_progreso con la paciente logueada', () => {
  assert.match(
    appJs,
    /from\('curso_progreso'\)[\s\S]{0,300}?upsert\([\s\S]{0,200}?paciente_id: paciente\.id/
  );
});

// ---- Curso «Aprender» (Tarea 10: reto de la semana) ----

test('guardar reto actualiza curso_progreso de la paciente logueada', () => {
  assert.match(
    appJs,
    /from\('curso_progreso'\)[\s\S]{0,300}?\.update\([\s\S]{0,300}?\.eq\('paciente_id', paciente\.id\)/
  );
});

// ---- Curso «Aprender» (Parte F: img/intro/foot en tarjetas de lección) ----
//
// intro/foot ya existían en el contenido aprobado de 3 tarjetas (construccion-1
// y construccion-2, ver lecciones.json) como requisito de la Tarea 9 del plan
// ("el reproductor debe pintar intro antes de la <ul> y foot después"), pero
// el forEach de abrirLeccion nunca los pintaba — descubierto al añadir la
// imagen del método del plato. img es nuevo (ilustración de "los dos cuartos
// que completan").

test('abrirLeccion: la tarjeta soporta una imagen opcional (c.img)', () => {
  const block = appJs.match(/aprCur\.cards\.forEach\(\(c, i\) => \{[\s\S]*?\}\);/);
  assert.ok(block, 'no se encontró el forEach de tarjetas en abrirLeccion');
  assert.match(block[0], /c\.img/,
    'la tarjeta debe soportar c.img — ilustración como el método del plato');
});

test('abrirLeccion: la tarjeta pinta intro antes de la lista/párrafo y foot después', () => {
  const block = appJs.match(/aprCur\.cards\.forEach\(\(c, i\) => \{[\s\S]*?\}\);/);
  assert.ok(block, 'no se encontró el forEach de tarjetas en abrirLeccion');
  assert.match(block[0], /c\.intro/,
    'falta pintar c.intro — 3 tarjetas de Construcción ya lo traen en el contenido aprobado (Tarea 9 del plan)');
  assert.match(block[0], /c\.foot/,
    'falta pintar c.foot — 3 tarjetas de Construcción ya lo traen en el contenido aprobado (Tarea 9 del plan)');
});

// ---- JS y CSS en ficheros propios (no inline en las plantillas) ----

const PAGINAS = {
  'index.njk': { css: ['/mi-seguimiento/app.css'], js: ['/mi-seguimiento/app.js'] },
  'empezar.njk': {
    css: ['/mi-seguimiento/onboarding.css', '/mi-seguimiento/empezar.css'],
    js: ['/mi-seguimiento/empezar.js', '/mi-seguimiento/empezar-sesion.js']
  },
  'revision.njk': {
    css: ['/mi-seguimiento/onboarding.css', '/mi-seguimiento/revision.css'],
    js: ['/mi-seguimiento/revision.js', '/mi-seguimiento/revision-sesion.js']
  }
};

for (const [pagina, { css, js }] of Object.entries(PAGINAS)) {
  const njk = read(MS_DIR, pagina);

  test(`${pagina}: sin <style> ni <script> inline`, () => {
    assert.doesNotMatch(njk, /<style[\s>]/, `${pagina} no debe llevar CSS inline`);
    const inline = (njk.match(/<script(?![^>]*src=)[^>]*>/g) || []);
    assert.deepEqual(inline, [], `${pagina} no debe llevar JS inline`);
  });

  test(`${pagina}: declara sus hojas de estilo en orden y carga sus scripts`, () => {
    const fm = njk.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fm, `${pagina}: sin frontmatter`);
    const declaradas = [...fm[1].matchAll(/^\s+- (\S+\.css)\r?$/gm)].map((m) => m[1]);
    assert.deepEqual(declaradas, css);
    for (const src of js) assert.ok(njk.includes(`src="${src}"`), `${pagina}: falta ${src}`);
  });

  for (const f of [...css, ...js]) {
    test(`${pagina}: ${f} existe y no arrastra sintaxis Nunjucks`, () => {
      const txt = read(MS_DIR, path.basename(f));
      assert.doesNotMatch(txt, /\{\{|\{%|\{#/, `${f} contiene sintaxis Nunjucks — no se procesa en build`);
    });
  }
}

test('app.njk inyecta la config de Supabase y las hojas de estilo de la página', () => {
  const layout = read(__dirname, '..', 'src', '_includes', 'layouts', 'app.njk');
  assert.match(layout, /window\.__MS_ENV__\s*=\s*\{[\s\S]*?supabaseUrl: '\{\{ env\.supabaseUrl \}\}'[\s\S]*?supabasePublishableKey: '\{\{ env\.supabasePublishableKey \}\}'/);
  assert.match(layout, /\{%-? for href in styles %\}\s*<link rel="stylesheet" href="\{\{ href \}\}">/);
});

test('los scripts con sesión leen la config de window.__MS_ENV__', () => {
  for (const f of ['app.js', 'empezar-sesion.js', 'revision-sesion.js']) {
    assert.match(read(MS_DIR, f), /window\.__MS_ENV__/, `${f} debe leer la config de window.__MS_ENV__`);
  }
});

test('revision-sesion.js saca el primer nombre con MsLogic.primerNombre (sin copia local)', () => {
  const js = read(MS_DIR, 'revision-sesion.js');
  assert.match(js, /MsLogic\.primerNombre\(/);
  assert.doesNotMatch(js, /charAt\(0\)\.toUpperCase\(\)/, 'capitalización duplicada: usar MsLogic.primerNombre');
});

test('empezar: collectFormData usa MsLogic.entriesToFormData y empezar.njk carga logic.js antes de empezar.js', () => {
  const js = read(MS_DIR, 'empezar.js');
  const njk = read(MS_DIR, 'empezar.njk');
  assert.match(js, /MsLogic\.entriesToFormData\(/);
  assert.match(njk, /<script src="\/mi-seguimiento\/logic\.js"><\/script>[\s\S]*<script src="\/mi-seguimiento\/empezar\.js"><\/script>/);
});

test('revision: saveDraft y el submit serializan con MsLogic.entriesToObject y revision.njk carga logic.js antes de revision.js', () => {
  const js = read(MS_DIR, 'revision.js');
  const njk = read(MS_DIR, 'revision.njk');
  assert.equal((js.match(/MsLogic\.entriesToObject\(/g) || []).length, 2, 'guardado del borrador y envío');
  assert.doesNotMatch(js, /new FormData\(form\);\s*for \(const \[k, v\]/, 'serialización duplicada: usar MsLogic.entriesToObject');
  assert.match(njk, /<script src="\/mi-seguimiento\/logic\.js"><\/script>[\s\S]*<script src="\/mi-seguimiento\/revision\.js"><\/script>/);
});

// ---- Focus trap en todos los modales (aria-modal="true") ----
// Cada página con modales carga focus-trap.js antes de su script y llama a
// MsFocusTrap.autoTrapModals con un selector que cubre sus modales.

const SRC_DIR = path.join(__dirname, '..', 'src');

function ficherosSrc(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? ficherosSrc(p) : [p];
  });
}

const TRAPS = {
  'index.njk': { js: 'app.js', selector: '[role="dialog"][aria-modal="true"]' },
  'empezar.njk': { js: 'empezar.js', selector: '.onb-modal-backdrop' },
  'revision.njk': { js: 'revision.js', selector: '.onb-modal-backdrop' }
};

for (const [pagina, { js, selector }] of Object.entries(TRAPS)) {
  test(`${js} llama a MsFocusTrap.autoTrapModals('${selector}')`, () => {
    const src = read(MS_DIR, js);
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(src, new RegExp('MsFocusTrap\\.autoTrapModals\\(\\s*\'' + esc + '\'\\s*\\)'));
  });

  test(`${pagina} carga focus-trap.js antes de ${js}`, () => {
    const njk = read(MS_DIR, pagina);
    const i = njk.indexOf('src="/mi-seguimiento/focus-trap.js"');
    const j = njk.indexOf(`src="/mi-seguimiento/${js}"`);
    assert.ok(i !== -1, `${pagina} no carga focus-trap.js`);
    assert.ok(j !== -1 && i < j, `focus-trap.js debe cargarse antes que ${js}`);
  });
}

test('todo role="dialog" aria-modal="true" de src/ está cubierto por un selector de trap', () => {
  const sinTrap = [];
  for (const f of ficherosSrc(SRC_DIR).filter((p) => p.endsWith('.njk'))) {
    const txt = fs.readFileSync(f, 'utf8');
    const modales = txt.match(/<[^>]*role="dialog"[^>]*aria-modal="true"[^>]*>/g) || [];
    if (!modales.length) continue;
    const rel = path.relative(SRC_DIR, f);
    // index.njk: el selector de app.js casa con el propio elemento.
    if (rel === path.join('mi-seguimiento', 'index.njk')) continue;
    // Plantilla de la guía de medidas: el backdrop `.onb-modal-backdrop` lleva el hidden.
    if (rel === path.join('_includes', 'onb-modal-medidas.njk') && /class="onb-modal-backdrop"[^>]*hidden/.test(txt)) continue;
    sinTrap.push(rel);
  }
  assert.deepEqual(sinTrap, [], 'modales sin trap de foco: ' + sinTrap.join(', '));
});

test('el banner de consentimiento (no modal) queda fuera del trap', () => {
  const banner = read(SRC_DIR, '_includes', 'consent-banner.njk');
  assert.doesNotMatch(banner, /aria-modal/);
});
