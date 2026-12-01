/** @file Coordinate homepage search, filters, and salon-card interactions. */
document.addEventListener("DOMContentLoaded", () => {
  const form = document.querySelector(".search-panel");
  const serviceSelect = form?.querySelector('select[name="service"]');
  const locationInput = form?.querySelector('input[name="location"]');
  const chips = document.querySelectorAll(".filter-chip");
  const navigation = performance.getEntriesByType("navigation")[0];
  const filterValues = {
    all: "",
    fade: "fade",
    classic: "full-cut",
    beard: "beard"
  };
  chips.forEach(chip => {
    chip.addEventListener("click", () => {
      if (!form || !serviceSelect) return;
      const filter = chip.dataset.filter;
      serviceSelect.value = filterValues[filter] ?? "";
      form.requestSubmit();
    });
  });

  // Scroll to the salon listings when the search button is used.
  form?.addEventListener("submit", () => {
    // The browser submits the GET request to the Express homepage route.
  });

  // Reveal cards smoothly as they enter the viewport.
  const revealTargets = document.querySelectorAll(".salon-card, .step-card");
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      });
    }, {
      threshold: 0.12
    });
    revealTargets.forEach(item => {
      item.style.opacity = "0";
      item.style.transform = "translateY(14px)";
      item.style.transition = "opacity .6s ease, transform .6s ease";
      observer.observe(item);
    });
    const style = document.createElement("style");
    style.textContent = ".salon-card.is-visible,.step-card.is-visible{opacity:1!important;transform:translateY(0)!important}";
    document.head.appendChild(style);
  }
});
function initialiseSalonDescriptions() {
  document.querySelectorAll(".salon-description-wrap").forEach(wrap => {
    const description = wrap.querySelector(".salon-description");
    const button = wrap.querySelector(".salon-description-toggle");
    if (!description || !button) return;
    description.classList.remove("is-expanded");
    button.textContent = "See more";
    button.setAttribute("aria-expanded", "false");
    requestAnimationFrame(() => {
      const lineHeight = parseFloat(getComputedStyle(description).lineHeight);
      const maxHeight = (Number.isFinite(lineHeight) ? lineHeight : 24) * 2;
      button.hidden = description.scrollHeight <= maxHeight + 2;
    });
  });
}
document.addEventListener("click", event => {
  const button = event.target.closest(".salon-description-toggle");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  const description = button.closest(".salon-description-wrap")?.querySelector(".salon-description");
  if (!description) return;
  const expanded = description.classList.toggle("is-expanded");
  button.textContent = expanded ? "See less" : "See more";
  button.setAttribute("aria-expanded", String(expanded));
});
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initialiseSalonDescriptions);
} else {
  initialiseSalonDescriptions();
}
window.addEventListener("resize", initialiseSalonDescriptions);
