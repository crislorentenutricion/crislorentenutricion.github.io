// Arranque y wiring de la vista «Tareas» del backoffice (backoffice-hoy.js):
// carga de datos, pintado de métricas y bloques, aviso de error y los tres
// handlers de botones (copiar comando, descartar valoración, panel de fila).
// Los renderers puros ya tienen sus tests (backoffice-vistas, -hoy-acciones);
// aquí se ejecuta el cableado con un DOM y un Supabase de juguete.
//
// Sin red ni navegador. Los globales (`document`, `window`) se montan por
// test y se restauran, para no contaminar a otros ficheros del runner.

const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");

const BoUi = require("../src/backoffice/ui.js");
const BoLogic = require("../src/backoffice/logic.js");

const guardados = { window: global.window, document: global.document, console_error: console.error };
global.window = global.window || {};
global.window.BoUi = BoUi;
global.window.BoLogic = BoLogic;
const BoHoy = require("../src/backoffice/backoffice-hoy.js");

afterEach(() => {
  global.window = guardados.window || {};
  global.window.BoUi = BoUi;
  global.window.BoLogic = BoLogic;
  delete global.window.BoPaneles;
  delete global.window.confirm;
  if (guardados.document === undefined) delete global.document; else global.document = guardados.document;
  console.error = guardados.console_error;
});

// ---------------------------- dobles ----------------------------

// Consulta encadenable y «esperable», como el builder de supabase-js.
function consulta(res) {
  const p = Promise.resolve(res);
  const q = { select: () => q, eq: () => q, delete: () => q, then: (a, b) => p.then(a, b) };
  return q;
}

function fakeSupa({ tablas = {}, error = null } = {}) {
  const llamadas = [];
  return {
    llamadas,
    from(tabla) {
      llamadas.push(tabla);
      if (error && tabla === 'pacientes') return consulta({ data: null, error });
      return consulta({ data: tablas[tabla] || [], error: null });
    },
  };
}

function fakeBtn(attrs = {}) {
  const l = {};
  return {
    _l: l, attrs,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    addEventListener: (ev, fn) => { l[ev] = fn; },
    closest(sel) {
      if (sel === 'li') return this.fila;
      const m = /^\[([^=\]]+)(?:="([^"]+)")?\]$/.exec(sel);
      if (m && m[1] in attrs && (!m[2] || attrs[m[1]] === m[2])) return this;
      return null;
    },
    fila: null,
  };
}

function click(btn) {
  const ev = { target: btn, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
  btn._l.click(ev);
  return ev;
}

// Monta #bloques y #estado-auth. `botones` es lo que devuelve querySelectorAll
// por selector, ya que el HTML que se asigna a innerHTML no se parsea.
function montarDom({ botones = {}, sinBloques = false } = {}) {
  const insertados = [];
  const metricasEl = { outerHTML: '' };
  const root = {
    innerHTML: '',
    parentNode: { insertBefore: (n) => insertados.push(n) },
    querySelectorAll: (sel) => botones[sel] || [],
  };
  const estado = { className: '', textContent: '' };
  const creados = [];
  global.document = {
    getElementById: (id) => {
      if (id === 'bloques') return sinBloques ? null : root;
      if (id === 'estado-auth') return estado;
      return null;
    },
    createElement: (tag) => {
      const el = { tag, id: '', className: '', innerHTML: '', removed: false,
        _consultas: {}, querySelector: (s) => el._consultas[s] || null,
        remove() { this.removed = true; } };
      creados.push(el);
      if (tag === 'div') el.parentNode = {};
      if (tag === 'div') Object.defineProperty(el, 'outerHTML', { set(v) { metricasEl.outerHTML = v; }, get() { return metricasEl.outerHTML; } });
      return el;
    },
  };
  return { root, estado, metricasEl, insertados, creados };
}

// ---------------------------- arrancar ----------------------------

test('arrancar: sin datos pinta las métricas a cero y el mensaje de día despejado', async () => {
  const dom = montarDom();
  const supa = fakeSupa();
  await BoHoy.arrancar(supa);
  assert.deepEqual(
    [...new Set(supa.llamadas)].sort(),
    ['checkins', 'menus', 'pacientes', 'pagos', 'sesiones', 'valoraciones'],
    'carga las seis tablas de la vista'
  );
  assert.match(dom.metricasEl.outerHTML, /data-bo-block="metricas"/);
  assert.match(dom.metricasEl.outerHTML, /data-bo-metrica="activas"[\s\S]*?>0</);
  assert.match(dom.root.innerHTML, /data-bo-block="vacio"/);
  assert.match(dom.root.innerHTML, /Sin tareas pendientes/);
});

test('arrancar: una valoración confirmada ya pasada aparece en «Pendientes de resolver» con su botón de descartar', async () => {
  const dom = montarDom();
  const ayer = new Date(Date.now() - 3 * 86400000).toISOString();
  await BoHoy.arrancar(fakeSupa({ tablas: {
    valoraciones: [{ id: 'v1', nombre: 'ANA PRUEBA', email: 'a@x.es', telefono: '', fecha: ayer, calendar_event_id: 'e1', status: 'confirmed' }],
  } }));
  assert.match(dom.root.innerHTML, /data-bo-block="pendientes"/);
  assert.match(dom.root.innerHTML, /data-bo-valoracion-id="v1"/);
  assert.doesNotMatch(dom.root.innerHTML, /data-bo-block="vacio"/);
});

test('arrancar: un error de Supabase vacía los bloques y avisa con el mensaje del servidor', async () => {
  const dom = montarDom();
  console.error = () => {};
  await BoHoy.arrancar(fakeSupa({ error: { message: 'permission denied' } }));
  assert.equal(dom.root.innerHTML, '');
  assert.equal(dom.estado.className, 'bo-estado is-error');
  assert.match(dom.estado.textContent, /No se pudieron cargar los datos: Supabase: permission denied/);
});

test('arrancar: sin contenedor #bloques no consulta nada ni lanza', async () => {
  montarDom({ sinBloques: true });
  const supa = fakeSupa();
  await BoHoy.arrancar(supa);
  assert.deepEqual(supa.llamadas, []);
});

test('arrancar: fuera del navegador (sin document) no hace nada', async () => {
  delete global.document;
  const supa = fakeSupa();
  await BoHoy.arrancar(supa);
  assert.deepEqual(supa.llamadas, []);
});

// ---------------------------- copiar comando ----------------------------

test('botón [data-bo-comando]: copia el comando, frena el clic y no apila listeners si se vuelve a cablear', async () => {
  const copiados = [];
  const prev = BoUi.copiarComando;
  BoUi.copiarComando = (cmd, btn) => copiados.push([cmd, btn]);
  try {
    const btn = fakeBtn({ 'data-bo-comando': '/enviar-menu ANA' });
    const vacio = fakeBtn({ 'data-bo-comando': '' });
    montarDom({ botones: { '[data-bo-comando]': [btn, vacio] } });
    await BoHoy.arrancar(fakeSupa());
    const ev = click(btn);
    assert.equal(ev.prevented && ev.stopped, true, 'no navega al enlace padre');
    assert.deepEqual(copiados, [['/enviar-menu ANA', btn]]);
    click(vacio);
    assert.equal(copiados.length, 1, 'un comando vacío no copia nada');
    const antes = btn._l.click;
    await BoHoy.arrancar(fakeSupa());
    assert.equal(btn._l.click, antes, 'el botón ya cableado conserva su único listener');
  } finally {
    BoUi.copiarComando = prev;
  }
});

// ---------------------------- descartar valoración ----------------------------

test('botón descartar: confirmar borra la valoración por id y volver a arrancar recarga', async () => {
  const toasts = [];
  const prev = BoUi.toast;
  BoUi.toast = (m) => toasts.push(String(m));
  global.window.confirm = () => true;
  try {
    const btn = fakeBtn({
      'data-bo-action': 'descartar-valoracion',
      'data-bo-valoracion-id': 'v1',
      'data-bo-valoracion-nombre': 'ANA PRUEBA',
    });
    montarDom({ botones: { '[data-bo-action="descartar-valoracion"]': [btn] } });
    const supa = fakeSupa();
    await BoHoy.arrancar(supa);
    const antes = supa.llamadas.length;
    click(btn);
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    assert.ok(supa.llamadas.slice(antes).includes('valoraciones'), 'borra en valoraciones');
    assert.ok(toasts.includes('Valoración descartada'));
  } finally {
    BoUi.toast = prev;
  }
});

test('botón descartar: si Cristina cancela el confirm no se toca Supabase', async () => {
  global.window.confirm = () => false;
  const btn = fakeBtn({ 'data-bo-action': 'descartar-valoracion', 'data-bo-valoracion-id': 'v1', 'data-bo-valoracion-nombre': 'ANA' });
  montarDom({ botones: { '[data-bo-action="descartar-valoracion"]': [btn] } });
  const supa = fakeSupa();
  await BoHoy.arrancar(supa);
  const antes = supa.llamadas.length;
  click(btn);
  await new Promise((r) => setImmediate(r));
  assert.equal(supa.llamadas.length, antes);
});

// ---------------------------- panel de fila ----------------------------

function filaConBoton(attrs) {
  const btn = fakeBtn({ 'data-bo-action': 'panel-fila', ...attrs });
  btn.fila = { after: (n) => { btn.fila.insertado = n; }, insertado: null };
  return btn;
}

function panelesDoble() {
  const r = { renderizados: [], conectados: [] };
  global.window.BoPaneles = {
    renderPanelAccion: (accion, ctx) => { r.renderizados.push([accion, ctx]); return '<form>' + accion + '</form>'; },
    conectarPanel: (cont, accion, deps) => { r.conectados.push([cont, accion, deps]); },
  };
  return r;
}

test('panel de fila «alta»: abre el panel tras la fila con nombre y email de la prospecta, y un segundo clic lo cierra', async () => {
  const paneles = panelesDoble();
  const btn = filaConBoton({ 'data-bo-panel': 'alta', 'data-bo-prefill-nombre': 'ANA PRUEBA', 'data-bo-prefill-email': 'a@x.es' });
  const dom = montarDom({ botones: { '[data-bo-action="panel-fila"]': [btn] } });
  await BoHoy.arrancar(fakeSupa());

  const ev = click(btn);
  assert.equal(ev.prevented && ev.stopped, true);
  const panel = btn.fila.insertado;
  assert.equal(panel.className, 'bo-panel-fila');
  assert.equal(panel.innerHTML, '<form>alta</form>');
  assert.deepEqual(paneles.renderizados[0], ['alta', { prefill: { nombre: 'ANA PRUEBA', email: 'a@x.es' } }]);
  assert.deepEqual(paneles.conectados[0][2].ctxAccion(), paneles.renderizados[0][1], 'el envío usa el mismo contexto que el pintado');

  click(btn);
  assert.equal(panel.removed, true, 'el segundo clic cierra el panel');
  assert.equal(paneles.renderizados.length, 1, 'y no abre otro');
  assert.ok(dom.root);
});

test('panel de fila «registrar-pago»: contexto de renovación vencida y un panel nuevo cierra el anterior', async () => {
  const paneles = panelesDoble();
  const a = filaConBoton({ 'data-bo-panel': 'registrar-pago', 'data-bo-paciente-id': 'p1', 'data-bo-prefill-nombre': 'LUCIA' });
  const b = filaConBoton({ 'data-bo-panel': 'registrar-pago', 'data-bo-paciente-id': 'p2', 'data-bo-prefill-nombre': 'MARTA' });
  montarDom({ botones: { '[data-bo-action="panel-fila"]': [a, b] } });
  await BoHoy.arrancar(fakeSupa());

  click(a);
  const panelA = a.fila.insertado;
  assert.deepEqual(paneles.renderizados[0][1], { pagosPrevios: 1, pacienteId: 'p1', prefill: { nombre: 'LUCIA' } });
  click(b);
  assert.equal(panelA.removed, true, 'abrir otro cierra el panel anterior');
  assert.equal(b.fila.insertado.removed, false);
  assert.equal(paneles.renderizados[1][1].pacienteId, 'p2');
});

test('panel de fila: el botón Cancelar del panel lo cierra y «recargar» tras guardar vuelve a pintar la vista', async () => {
  const paneles = panelesDoble();
  const btn = filaConBoton({ 'data-bo-panel': 'alta' });
  montarDom({ botones: { '[data-bo-action="panel-fila"]': [btn] } });
  const supa = fakeSupa();
  await BoHoy.arrancar(supa);

  // El panel real trae un botón Cancelar; el doble de createElement lo expone vía querySelector.
  const cancelar = { _l: {}, addEventListener(ev, fn) { this._l[ev] = fn; } };
  const crear = global.document.createElement;
  global.document.createElement = (tag) => {
    const el = crear(tag);
    if (tag === 'li') el._consultas['[data-bo-action="cerrar-panel"]'] = cancelar;
    return el;
  };
  click(btn);
  const panel = btn.fila.insertado;
  cancelar._l.click();
  assert.equal(panel.removed, true);

  click(btn);                       // reabre (el cierre dejó el estado limpio)
  const antes = supa.llamadas.length;
  await paneles.conectados[1][2].recargar();
  assert.ok(supa.llamadas.length > antes, 'recargar vuelve a consultar Supabase');
});
