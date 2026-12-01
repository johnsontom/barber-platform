/** @file Display salon details and galleries in the homepage modal. */
(() => {
  "use strict";

  function initSalonModal() {
    const modal = document.getElementById("salonModal");
    if (!modal || modal.dataset.modalInitialized === "true") return;
    const mainImage = document.getElementById("salonModalImage");
    const title = document.getElementById("salonModalTitle");
    const locationText = document.getElementById("salonModalLocation");
    const description = document.getElementById("salonModalDescription");
    const counter = document.getElementById("salonModalCounter");
    const thumbnails = document.getElementById("salonModalThumbnails");
    const explore = document.getElementById("salonModalExplore");
    const dialog = modal.querySelector(".salon-modal-dialog");
    const previousButton = modal.querySelector(".salon-modal-prev");
    const nextButton = modal.querySelector(".salon-modal-next");
    if (!mainImage || !title || !locationText || !description || !counter || !thumbnails || !explore || !dialog) {
      console.error("Salon modal markup is missing required elements.");
      return;
    }
    modal.dataset.modalInitialized = "true";
    let photos = [];
    let currentIndex = 0;
    let previousFocus = null;
    let touchStartX = null;
    let touchStartY = null;
    function showPhoto(index) {
      if (!photos.length) return;
      currentIndex = (index + photos.length) % photos.length;
      mainImage.src = photos[currentIndex];
      mainImage.alt = `${title.textContent || "Salon"} photo ${currentIndex + 1}`;
      counter.textContent = `${currentIndex + 1} / ${photos.length}`;
      Array.from(thumbnails.children).forEach((button, i) => {
        const active = i === currentIndex;
        button.setAttribute("aria-current", active ? "true" : "false");
        button.classList.toggle("is-active", active);
      });
      if (previousButton) previousButton.disabled = photos.length < 2;
      if (nextButton) nextButton.disabled = photos.length < 2;
    }
    function getCardPhotos(card) {
      let gallery = [];
      try {
        const parsed = JSON.parse(card.dataset.salonGallery || "[]");
        if (Array.isArray(parsed)) gallery = parsed;
      } catch (error) {
        console.warn("Could not read salon gallery.", error);
      }
      const galleryUrls = gallery.map(item => typeof item === "string" ? item : item?.image_url).filter(Boolean);
      const cover = card.dataset.salonCover || card.querySelector(".salon-cover")?.currentSrc || card.querySelector(".salon-cover")?.src || "";
      const uniquePhotos = [cover, ...galleryUrls].filter(Boolean).filter((url, index, all) => all.indexOf(url) === index);
      return uniquePhotos.length ? uniquePhotos : ["https://images.unsplash.com/photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=1200&q=85"];
    }
    function openModal(card) {
      previousFocus = document.activeElement;
      title.textContent = card.dataset.salonName || "Salon";
      locationText.textContent = [card.dataset.salonAddress, card.dataset.salonCity].filter(Boolean).join(", ");
      description.textContent = card.dataset.salonDescription || "Explore this salon and its services.";
      const salonId = card.dataset.salonId;
      explore.href = salonId ? `/salons/${encodeURIComponent(salonId)}` : "/";
      photos = getCardPhotos(card);
      thumbnails.replaceChildren();
      photos.forEach((photo, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "salon-modal-thumbnail";
        button.setAttribute("aria-label", `View photo ${index + 1}`);
        const image = document.createElement("img");
        image.src = photo;
        image.alt = "";
        image.loading = "lazy";
        button.appendChild(image);
        button.addEventListener("click", () => {
          showPhoto(index);
        });
        thumbnails.appendChild(button);
      });
      showPhoto(0);
      modal.hidden = false;
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("salon-modal-open");
      document.body.style.overflow = "hidden";
      requestAnimationFrame(() => dialog.focus());
    }
    function closeModal() {
      if (modal.hidden) return;
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
      document.body.classList.remove("salon-modal-open");
      document.body.style.overflow = "";
      mainImage.removeAttribute("src");
      thumbnails.replaceChildren();
      if (previousFocus && typeof previousFocus.focus === "function") {
        previousFocus.focus();
      }
      previousFocus = null;
    }

    // Event delegation keeps the modal working after search
    // replaces the salon results grid.
    document.addEventListener("click", event => {
      const target = event.target instanceof Element ? event.target : event.target.parentElement;
      if (!target) return;
      const closeControl = target.closest("[data-close-salon-modal]");
      if (closeControl && modal.contains(closeControl)) {
        closeModal();
        return;
      }
      const arrow = target.closest(".salon-modal-prev, .salon-modal-next");
      if (arrow && modal.contains(arrow)) {
        showPhoto(arrow.matches(".salon-modal-prev") ? currentIndex - 1 : currentIndex + 1);
        return;
      }
      const card = target.closest("[data-salon-card]");
      if (!card) return;

      // Preserve links and buttons inside each card.
      if (target.closest("a, button, input, select, textarea")) {
        return;
      }
      event.preventDefault();
      openModal(card);
    });
    document.addEventListener("keydown", event => {
      const target = event.target instanceof Element ? event.target : null;
      if (modal.hidden) {
        const card = target?.closest("[data-salon-card]");
        if (card && (event.key === "Enter" || event.key === " ")) {
          if (target.closest("a, button, input, select, textarea")) {
            return;
          }
          event.preventDefault();
          openModal(card);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeModal();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        showPhoto(currentIndex - 1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        showPhoto(currentIndex + 1);
      } else if (event.key === "Tab") {
        const focusable = Array.from(dialog.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(element => !element.hidden);
        if (!focusable.length) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    // Swipe through photos on mobile.
    mainImage.addEventListener("touchstart", event => {
      if (!event.changedTouches.length) return;
      touchStartX = event.changedTouches[0].clientX;
      touchStartY = event.changedTouches[0].clientY;
    }, {
      passive: true
    });
    mainImage.addEventListener("touchend", event => {
      if (touchStartX === null || touchStartY === null || !event.changedTouches.length) {
        return;
      }
      const deltaX = event.changedTouches[0].clientX - touchStartX;
      const deltaY = event.changedTouches[0].clientY - touchStartY;
      touchStartX = null;
      touchStartY = null;
      if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
        showPhoto(currentIndex + (deltaX < 0 ? 1 : -1));
      }
    }, {
      passive: true
    });
    modal.querySelector(".salon-modal-close")?.addEventListener("click", closeModal);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initSalonModal, {
      once: true
    });
  } else {
    initSalonModal();
  }
})();
