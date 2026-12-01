"use strict";

/** @file Support community discussion forms and reply interactions. */
(() => {
  const category = document.querySelector("[data-forum-category]");
  const salon = document.querySelector("[data-forum-salon]");
  if (category && salon) {
    const update = () => {
      salon.hidden = category.value !== "salons";
      salon.querySelector("select").disabled = salon.hidden;
    };
    category.addEventListener("change", update);
    update();
  }
  document.querySelectorAll("[data-confirm-delete]").forEach(form => {
    form.addEventListener("submit", event => {
      if (!window.confirm(form.dataset.confirmDelete)) event.preventDefault();
    });
  });
})();
