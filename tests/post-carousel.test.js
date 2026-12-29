const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { ROOT, POSTS_DIR } = require("./_helpers/paths");
const SRC = path.join(ROOT, "src");

const posts = fs.readdirSync(POSTS_DIR).filter((f) => f.endsWith(".njk"))
  .map((f) => [f, fs.readFileSync(path.join(POSTS_DIR, f), "utf8")])
  .filter(([, html]) => html.includes('class="post-carousel"'));

test("hay al menos un post con carrusel", () => {
  assert.ok(posts.length > 0);
});

test("cada foto de carrusel existe en jpg y webp, con alt y medidas", () => {
  for (const [file, html] of posts) {
    for (const [, block] of html.matchAll(/<div class="post-carousel"[^>]*>([\s\S]*?)<\/div>/g)) {
      const imgs = block.match(/<img [^>]+>/g) || [];
      assert.ok(imgs.length > 1, `${file}: carrusel con menos de 2 fotos`);
      for (const img of imgs) {
        const src = img.match(/src="([^"]+)"/)[1];
        assert.ok(fs.existsSync(path.join(SRC, src)), `${file}: falta ${src}`);
        assert.ok(fs.existsSync(path.join(SRC, src.replace(/\.jpg$/, ".webp"))), `${file}: falta webp de ${src}`);
        assert.match(img, /alt="[^"]{10,}"/);
        assert.match(img, /width="\d+" height="\d+"/);
        assert.match(img, /loading="lazy"/);
      }
    }
  }
});

test("el carrusel se desliza con scroll-snap", () => {
  const css = fs.readFileSync(path.join(SRC, "css", "style.css"), "utf8");
  assert.match(css, /\.post-carousel\s*\{[^}]*scroll-snap-type:\s*x mandatory/);
});

test("cada foto ocupa todo el ancho: no asoma la siguiente", () => {
  const css = fs.readFileSync(path.join(SRC, "css", "style.css"), "utf8");
  assert.match(css, /\.post-carousel figure\s*\{[^}]*flex:\s*0 0 100%/);
});

test("los posts con carrusel cargan el pase automático", () => {
  for (const [file, html] of posts) {
    assert.ok(html.includes('src="/js/carousel.js"'), `${file}: falta carousel.js`);
  }
  assert.ok(fs.existsSync(path.join(SRC, "js", "carousel.js")));
});

test("cada foto del carrusel lleva su pie", () => {
  for (const [file, html] of posts) {
    const fotos = (html.match(/<picture>/g) || []).length;
    const pies = (html.match(/<figcaption>[^<]{5,}<\/figcaption>/g) || []).length;
    assert.equal(pies, fotos, `${file}: faltan pies de foto`);
  }
});

test("las fotos pasan solas, con pausa y respetando «reducir movimiento»", () => {
  const js = fs.readFileSync(path.join(SRC, "js", "carousel.js"), "utf8");
  for (const clave of ["setInterval", "prefers-reduced-motion", "pointerenter", "IntersectionObserver"]) {
    assert.ok(js.includes(clave), `falta ${clave}`);
  }
});

test("flechas a los lados de la foto, sin contador", () => {
  const js = fs.readFileSync(path.join(SRC, "js", "carousel.js"), "utf8");
  const css = fs.readFileSync(path.join(SRC, "css", "style.css"), "utf8");
  assert.match(js, /Foto anterior/);
  assert.match(js, /Foto siguiente/);
  assert.match(css, /\.post-carousel-btn\s*\{[^}]*position:\s*absolute/);
});
