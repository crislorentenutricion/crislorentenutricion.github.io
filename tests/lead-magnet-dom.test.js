// Flujo del formulario del lead magnet (embudo de captación de correos).
// Ejecuta el src/js/lead-magnet.js REAL en un DOM mínimo y comprueba lo que
// la usuaria ve y lo que se envía. La lógica pura está en lead-magnet-logic.js
// (tests/lead-magnet-logic.test.js); aquí se prueba el cableado: que el
// formulario la llama, que no envía nada si no valida y que pinta la respuesta.
//
// Sin red ni navegador: `fetch` y hCaptcha son dobles. No sustituye a probar
// el alta real en la preview antes de publicar.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const leadMagnetJs = fs.readFileSync(path.join(root, 'src/js/lead-magnet.js'), 'utf8');
const LeadMagnetLogic = require(path.join(root, 'src/js/lead-magnet-logic.js'));

const URL_EF = 'https://proyecto.supabase.co/functions/v1/lead-magnet-alta';

function mkInput(value = '', checked = false) {
  return { value, checked, _l: {}, addEventListener(ev, fn) { this._l[ev] = fn; } };
}

// Monta la página, carga lead-magnet.js, dispara DOMContentLoaded y devuelve
// los elementos y las llamadas registradas.
function montar({ endpoint = URL_EF, sitekey = '', respuesta = { status: 200, body: { ok: true } }, fallaRed = false, campos = {} } = {}) {
  const calls = { fetch: [], track: [], hcaptchaExecute: 0 };
  const classes = new Set();
  const status = {
    textContent: '', hidden: true,
    classList: {
      add: (c) => classes.add(c),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      contains: (c) => classes.has(c),
    },
  };
  const nombre = mkInput(campos.nombre ?? 'Ana');
  const email = mkInput(campos.email ?? 'ana@example.com');
  const consent = mkInput('', campos.consent ?? true);
  const submit = { textContent: 'Quiero el planificador →', disabled: false };
  const form = { _l: {}, resets: 0, addEventListener(ev, fn) { this._l[ev] = fn; }, reset() { this.resets++; } };
  const attrs = { 'data-endpoint-url': endpoint, 'data-hcaptcha-sitekey': sitekey };
  const piezas = {
    '[data-lead-form]': form, '[data-lead-status]': status, '[data-lead-nombre]': nombre,
    '[data-lead-email]': email, '[data-lead-consent]': consent, '[data-lead-submit]': submit,
  };
  const rootEl = { getAttribute: (k) => attrs[k] ?? null, querySelector: (sel) => piezas[sel] || null };
  let onReady = null;
  const document = {
    querySelector: (sel) => (sel === '[data-lead-magnet]' ? rootEl : null),
    getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {} }),
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener: (ev, fn) => { if (ev === 'DOMContentLoaded') onReady = fn; },
  };
  const window = {
    document,
    LeadMagnetLogic,
    amplitude: { track: (n, p) => calls.track.push([n, p]) },
  };
  if (sitekey) {
    window.hcaptcha = {
      render: () => 'w1',
      execute: async () => { calls.hcaptchaExecute++; return { response: 'token-hcaptcha' }; },
    };
  }
  const fetchDoble = async (url, opts) => {
    calls.fetch.push({ url, opts });
    if (fallaRed) throw new TypeError('network');
    return { status: respuesta.status, json: async () => respuesta.body };
  };
  vm.runInNewContext(leadMagnetJs, {
    window, document, fetch: fetchDoble, AbortController, setTimeout, clearTimeout, Date, Promise,
  });
  onReady();
  return {
    calls, status, nombre, email, consent, submit, form,
    esExito: () => classes.has('is-success'),
    esError: () => classes.has('is-error'),
    enviar: () => form._l.submit({ preventDefault() {} }),
  };
}

test('lead-magnet.js: sin nombre, con email roto o sin consentimiento no se envía nada y se avisa', async () => {
  const casos = [
    [{ nombre: '' }, /tu nombre/i],
    [{ email: '' }, /necesito tu email/i],
    [{ email: 'ana@x' }, /no me cuadra/i],
    [{ consent: false }, /pol[ií]tica de privacidad/i],
  ];
  for (const [campos, mensaje] of casos) {
    const p = montar({ campos });
    await p.enviar();
    assert.equal(p.calls.fetch.length, 0, `no debe haber POST con ${JSON.stringify(campos)}`);
    assert.match(p.status.textContent, mensaje);
    assert.equal(p.esError(), true);
    assert.equal(p.status.hidden, false);
    assert.equal(p.calls.track[0][0], 'lead_magnet_validation_failed');
  }
});

test('lead-magnet.js: envío válido → POST JSON a la Edge Function con el cuerpo normalizado y el token de hCaptcha', async () => {
  const p = montar({ sitekey: 'sitekey-de-prueba', campos: { nombre: '  Ana  María ', email: ' Ana@Example.COM ' } });
  await p.enviar();
  assert.equal(p.calls.fetch.length, 1);
  const { url, opts } = p.calls.fetch[0];
  assert.equal(url, URL_EF);
  assert.equal(opts.method, 'POST');
  assert.equal(opts.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(opts.body), {
    nombre: 'Ana María', email: 'ana@example.com', consent: true, hcaptcha_token: 'token-hcaptcha',
  });
  assert.equal(p.calls.hcaptchaExecute, 1);
});

test('lead-magnet.js: éxito → mensaje de doble opt-in, formulario vaciado y botón bloqueado con la pista', async () => {
  const p = montar();
  await p.enviar();
  assert.match(p.status.textContent, /correo para confirmar/i);
  assert.equal(p.esExito(), true);
  assert.equal(p.form.resets, 1);
  assert.equal(p.submit.disabled, true);
  assert.match(p.submit.textContent, /revisa tu correo/i);
  assert.deepEqual(p.calls.track.map((t) => t[0]), ['lead_magnet_submitted', 'lead_magnet_confirmed']);
});

test('lead-magnet.js: 429 → aviso de reintentos, el botón vuelve a estar disponible y no se vacía el formulario', async () => {
  const p = montar({ respuesta: { status: 429, body: null } });
  await p.enviar();
  assert.match(p.status.textContent, /varios intentos/i);
  assert.equal(p.esError(), true);
  assert.equal(p.submit.disabled, false);
  assert.equal(p.submit.textContent, 'Quiero el planificador →');
  assert.equal(p.form.resets, 0);
  assert.deepEqual(p.calls.track.map((t) => t[0]), ['lead_magnet_submitted', 'lead_magnet_failed']);
});

test('lead-magnet.js: caída de red → mensaje genérico y el botón se libera', async () => {
  const p = montar({ fallaRed: true });
  await p.enviar();
  assert.match(p.status.textContent, /no fue bien/i);
  assert.equal(p.esError(), true);
  assert.equal(p.submit.disabled, false);
  assert.equal(p.calls.track.at(-1)[1].reason, 'network_error');
});

test('lead-magnet.js: build sin URL del endpoint → mensaje genérico y ninguna petición', async () => {
  const p = montar({ endpoint: '' });
  await p.enviar();
  assert.equal(p.calls.fetch.length, 0);
  assert.match(p.status.textContent, /no fue bien/i);
  assert.equal(p.calls.track.at(-1)[1].reason, 'endpoint_not_configured');
});

test('lead-magnet.js: el mensaje de error se limpia en cuanto se edita un campo', async () => {
  const p = montar({ campos: { nombre: '' } });
  await p.enviar();
  assert.equal(p.esError(), true);
  p.nombre._l.input();
  assert.equal(p.esError(), false);
  assert.equal(p.status.hidden, true);
});

test('index.njk carga lead-magnet-logic.js antes que lead-magnet.js y lleva los data-* que lee el script', () => {
  const index = fs.readFileSync(path.join(root, 'src/index.njk'), 'utf8');
  assert.match(index, /lead-magnet-logic\.js[\s\S]*lead-magnet\.js/);
  for (const attr of ['data-lead-magnet', 'data-endpoint-url', 'data-hcaptcha-sitekey', 'data-lead-form',
    'data-lead-status', 'data-lead-nombre', 'data-lead-email', 'data-lead-consent', 'data-lead-submit']) {
    assert.ok(index.includes(attr), `index.njk perdió ${attr}`);
  }
});
