// El workflow de CI (deploy.yml) y el package.json tienen garantías que no se
// ven al leer el código de la web: versión de Node, umbral de cobertura en el
// CI, acciones fijadas por SHA, escáneres de seguridad como puerta del deploy
// y publicación solo desde main. Son tests de texto sobre los ficheros reales,
// sin red ni YAML parser (el repo no tiene dependencias de ejecución).

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { ROOT } = require("./_helpers/paths");

const deploy = fs.readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

// Devuelve el bloque de un job: desde «  nombre:» hasta el siguiente job o el final.
function job(nombre) {
  const inicio = deploy.indexOf(`\n  ${nombre}:\n`);
  assert.ok(inicio !== -1, `deploy.yml no tiene el job «${nombre}»`);
  const resto = deploy.slice(inicio + 1);
  const siguiente = resto.search(/\n {2}[a-z][\w-]*:\n/);
  return "\n" + (siguiente === -1 ? resto : resto.slice(0, siguiente));
}

test("CI: Node 24 y package.json declara engines >=22", () => {
  assert.match(deploy, /node-version:\s*'24'/);
  assert.doesNotMatch(deploy, /node-version:\s*'?(?!24)\d+/);
  assert.equal(pkg.engines && pkg.engines.node, ">=22");
});

test("CI: ejecuta test:coverage (umbral) y no el test:unit sin umbral", () => {
  assert.match(deploy, /run:\s*npm run test:coverage/);
  assert.doesNotMatch(deploy, /npm run test:unit/);
  assert.match(pkg.scripts["test:coverage"], /--test-coverage-lines=85/);
  assert.match(pkg.scripts["test:coverage"], /--test-coverage-branches=78/);
  assert.match(pkg.scripts["test:coverage"], /--test-coverage-functions=85/);
});

test("CI: todas las acciones externas van fijadas por SHA de commit con el tag en un comentario", () => {
  const usos = [...deploy.matchAll(/^\s*uses:\s*(\S+)(.*)$/gm)];
  assert.ok(usos.length >= 4, "el workflow debe usar acciones (checkout x2, setup-node, gh-pages)");
  for (const [, ref, resto] of usos) {
    assert.match(ref, /@[0-9a-f]{40}$/, `acción sin fijar por SHA: ${ref}`);
    assert.match(resto, /#\s*v\d/, `falta el tag en un comentario: ${ref}`);
  }
});

test("CI: el job de seguridad pasa Semgrep (p/default y p/secrets) y gitleaks sobre todo el historial", () => {
  const seg = job("seguridad");
  assert.match(seg, /fetch-depth:\s*0/);
  assert.match(seg, /semgrep scan --config p\/default --config p\/secrets --metrics=off --error/);
  assert.match(seg, /sha256sum --check --strict/, "el binario de gitleaks se verifica por hash");
  assert.match(seg, /gitleaks"? git \. /);
  assert.doesNotMatch(seg, /continue-on-error/, "un hallazgo debe poder fallar el job");
});

test("CI: el deploy depende del job de seguridad y publica solo desde main, nunca en PR ni en el repaso semanal", () => {
  const dep = job("build-and-deploy");
  assert.match(dep, /needs:\s*seguridad/);
  assert.match(dep, /if:\s*github\.event_name != 'schedule'/);
  const paso = dep.match(/- name: Deploy to GitHub Pages[\s\S]*?(?=\n      - name:)/);
  assert.ok(paso, "falta el paso de deploy");
  assert.match(paso[0], /if:\s*github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
  assert.match(dep, /permissions:\s*\n\s*contents:\s*write/, "solo este job escribe");
  assert.match(deploy.split("\njobs:")[0], /permissions:\s*\n\s*contents:\s*read/, "por defecto el token es de solo lectura");
});

test(".gitleaksignore existe y solo trae fingerprints de las tres familias de claves públicas", () => {
  const txt = fs.readFileSync(path.join(ROOT, ".gitleaksignore"), "utf8");
  const lineas = txt.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
  assert.ok(lineas.length > 0);
  for (const l of lineas) {
    assert.match(l, /^[0-9a-f]{40}:[^:]+:generic-api-key:\d+$/, `fingerprint con otro formato o regla: ${l}`);
  }
});
