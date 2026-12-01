"use strict";

/** @file Edit a salon's home coverage limits and travel pricing bands. */
(() => {
  const form = document.getElementById("home-settings-form");
  if (!form) return;
  const bands = document.getElementById("home-travel-bands");
  const add = document.getElementById("add-home-band");
  const rows = () => Array.from(bands.querySelectorAll("[data-band-row]"));
  const template = rows()[0]?.cloneNode(true);
  if (!template) return;
  function update() {
    const current = rows();
    current.forEach((row, index) => {
      row.querySelector("legend").textContent = `Travel band ${index + 1}`;
      for (const [selector, key, prefix] of [["[data-band-limit]", "upToMiles", "distance"], ["[data-band-fee]", "fee", "fee"]]) {
        const input = row.querySelector(selector);
        const label = input.parentElement.querySelector("label");
        input.id = `home-band-${prefix}-${index}`;
        input.name = `bands[${index}][${key}]`;
        label.htmlFor = input.id;
      }
      const remove = row.querySelector("[data-remove-band]");
      remove.hidden = current.length === 1;
      remove.setAttribute("aria-label", `Remove travel band ${index + 1}`);
    });
    add.hidden = false;
    add.disabled = current.length >= 20;
  }
  add.addEventListener("click", () => {
    if (rows().length >= 20) return;
    const row = template.cloneNode(true);
    row.querySelectorAll("input").forEach(input => {
      input.value = "";
    });
    bands.append(row);
    update();
    row.querySelector("input").focus();
  });
  bands.addEventListener("click", event => {
    const remove = event.target.closest("[data-remove-band]");
    if (!remove || rows().length <= 1) return;
    remove.closest("[data-band-row]").remove();
    update();
    add.focus();
  });
  update();
})();
