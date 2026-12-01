"use strict";

/** @file Print the salon's prepared QR poster when its assets are ready. */
document.querySelector("[data-print-poster]")?.addEventListener("click", async () => {
  const posterImage = document.querySelector(".salon-qr-poster-image");
  try {
    if (posterImage) await posterImage.decode();
    window.print();
  } catch {
    const notice = document.createElement("p");
    notice.setAttribute("role", "alert");
    notice.textContent = "The QR image could not load. Reload the page before printing.";
    document.querySelector(".salon-qr-print-toolbar").appendChild(notice);
  }
});
