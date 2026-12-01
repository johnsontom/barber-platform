/** @file Apply, persist, and synchronise the selected light or dark theme. */
(() => {
  const STORAGE_KEY = "barber-finder-theme";
  const root = document.documentElement;
  function applyTheme(theme) {
    const isLight = theme === "light";
    root.dataset.theme = isLight ? "light" : "dark";
    document.querySelectorAll("[data-theme-toggle], #theme-toggle").forEach(button => {
      button.setAttribute("aria-label", isLight ? "Switch to dark theme" : "Switch to light theme");
      button.setAttribute("aria-pressed", String(isLight));
      button.setAttribute("title", isLight ? "Switch to dark theme" : "Switch to light theme");
      const icon = button.querySelector("[data-theme-icon], #theme-icon");
      const label = button.querySelector(".theme-toggle-label");
      if (icon) icon.textContent = isLight ? "\u263e" : "\u2600";
      if (label) label.textContent = isLight ? "Dark mode" : "Light mode";
    });
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute("content", isLight ? "#f7f7f2" : "#11110f");
  }
  let savedTheme = "dark";
  try {
    savedTheme = localStorage.getItem(STORAGE_KEY) || "dark";
  } catch (error) {
    // Continue with dark theme if browser storage is unavailable.
  }
  applyTheme(savedTheme);
  function initialiseControls() {
    // The script runs in the head before the body is painted. Refresh control
    // labels once the page's buttons exist, including a saved light preference.
    applyTheme(root.dataset.theme);
    document.querySelectorAll("[data-theme-toggle], #theme-toggle").forEach(button => {
      button.addEventListener("click", () => {
        const nextTheme = root.dataset.theme === "light" ? "dark" : "light";
        applyTheme(nextTheme);
        try {
          localStorage.setItem(STORAGE_KEY, nextTheme);
        } catch (error) {
          // Theme still works for the current page.
        }
      });
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialiseControls, {
      once: true
    });
  } else {
    initialiseControls();
  }
  window.addEventListener("storage", event => {
    if (event.key === STORAGE_KEY) applyTheme(event.newValue);
  });
})();
