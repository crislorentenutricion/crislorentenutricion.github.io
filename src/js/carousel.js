// Las fotos de los carruseles de los posts pasan solas; se paran con el ratón,
// el dedo o el teclado encima. Sin JS el carrusel sigue funcionando deslizando.
document.querySelectorAll(".post-carousel").forEach((track) => {
  const total = track.querySelectorAll("figure").length;
  const go = (step) => {
    const next = (Math.round(track.scrollLeft / track.clientWidth) + step + total) % total;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
  };

  // Flechas sobre los laterales de la foto
  const wrap = document.createElement("div");
  wrap.className = "post-carousel-wrap";
  track.before(wrap);
  wrap.append(track);
  [["prev", "‹", "Foto anterior", -1], ["next", "›", "Foto siguiente", 1]].forEach(([side, text, label, step]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `post-carousel-btn is-${side}`;
    b.textContent = text;
    b.setAttribute("aria-label", label);
    b.addEventListener("click", () => go(step));
    wrap.append(b);
  });

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let visible = false;
  let paused = false;
  wrap.addEventListener("pointerenter", () => { paused = true; });
  wrap.addEventListener("pointerleave", () => { paused = false; });
  wrap.addEventListener("focusin", () => { paused = true; });
  wrap.addEventListener("focusout", () => { paused = false; });
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }, { threshold: 0.6 }).observe(track);
  setInterval(() => {
    if (visible && !paused) go(1);
  }, 4000);
});
