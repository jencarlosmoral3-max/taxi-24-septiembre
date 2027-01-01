const WHATSAPP = ""; // solo dígitos con código de país, p. ej. "591XXXXXXXX"

const numero = WHATSAPP.replace(/\D/g, "");
if (numero) {
  for (const a of document.querySelectorAll("[data-wa]")) {
    a.href = `https://wa.me/${numero}?text=${encodeURIComponent(a.dataset.wa)}`;
    a.textContent = a.dataset.label;
    a.hidden = false;
  }
  for (const p of document.querySelectorAll(".piloto")) p.hidden = true;
}

if ("IntersectionObserver" in window && matchMedia("(prefers-reduced-motion: no-preference)").matches) {
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.remove("oculto"); io.unobserve(e.target); }
  }, { rootMargin: "0px 0px -8% 0px" });
  for (const el of document.querySelectorAll(".ver")) {
    if (el.getBoundingClientRect().top > innerHeight) { el.classList.add("oculto"); io.observe(el); }
  }
}
