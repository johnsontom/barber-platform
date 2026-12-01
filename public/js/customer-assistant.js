/** @file Control the customer chat widget, bounded history, and safely rendered responses. */
(function () {
  "use strict";

  if (/^\/(?:admin(?:\/|$)|salons\/(?:manage|services|availability)|appointments\/manage)/.test(location.pathname)) return;
  async function start() {
    let config;
    try {
      const response = await fetch("/api/customer-assistant", {
        credentials: "same-origin",
        headers: {
          Accept: "application/json"
        }
      });
      if (!response.ok) return;
      config = await response.json();
      if (typeof config.token !== "string") return;
    } catch {
      return;
    }
    function element(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    }
    const root = element("div", "finder-assistant");
    const launcher = element("button", "finder-assistant-launcher", "✦ Ask Barber Finder");
    launcher.type = "button";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "finder-assistant-panel");
    const panel = element("section", "finder-assistant-panel");
    panel.id = "finder-assistant-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-labelledby", "finder-assistant-title");
    const header = element("header", "finder-assistant-header");
    const heading = element("div");
    const title = element("h2", "", "Your appointment assistant");
    title.id = "finder-assistant-title";
    const mode = element("p", "finder-assistant-mode", config.mode === "ai" ? "AI help · Live salon information" : "Salon search & website help");
    heading.append(title, mode);
    const close = element("button", "finder-assistant-icon", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close assistant");
    header.append(heading, close);
    const conversation = element("div", "finder-assistant-conversation");
    conversation.setAttribute("role", "log");
    conversation.setAttribute("aria-label", "Conversation with Barber Finder");
    conversation.setAttribute("aria-live", "polite");
    conversation.setAttribute("aria-relevant", "additions");
    const prompts = element("div", "finder-assistant-prompts");
    const form = element("form", "finder-assistant-form");
    const label = element("label", "finder-assistant-sr", "Your question");
    label.htmlFor = "finder-assistant-input";
    const input = element("textarea", "finder-assistant-input");
    input.id = "finder-assistant-input";
    input.rows = 2;
    input.maxLength = 1000;
    input.placeholder = "A beard trim in London under £25…";
    input.required = true;
    const send = element("button", "finder-assistant-send", "Send");
    send.type = "submit";
    send.setAttribute("aria-label", "Send your question");
    const status = element("p", "finder-assistant-status");
    status.setAttribute("role", "status");
    const footer = element("div", "finder-assistant-footer");
    const privacy = element("small", "", config.mode === "ai" ? "AI can make mistakes. Questions and public salon information are sent to OpenAI. Check details before booking; keep passwords, card details and home addresses out of chat." : "Check details before booking. Keep passwords, card details and home addresses out of chat.");
    const reset = element("button", "finder-assistant-reset", "New chat");
    reset.type = "button";
    footer.append(privacy, reset);
    form.append(label, input, send);
    panel.append(header, conversation, prompts, status, form, footer);
    root.append(panel, launcher);
    document.body.append(root);
    let history = [],
      busy = false,
      requestController = null,
      requestVersion = 0;
    const context = /^\/salons\/(\d+)(?:\/book)?\/?$/.exec(location.pathname);
    const salonId = context ? Number(context[1]) : null;
    function scrollToLatest() {
      conversation.scrollTop = conversation.scrollHeight;
    }
    function say(role, text) {
      const bubble = element("div", "finder-assistant-message finder-assistant-message-" + role);
      bubble.append(element("span", "finder-assistant-speaker", role === "user" ? "You" : "Barber Finder"), element("p", "", text));
      conversation.append(bubble);
      scrollToLatest();
      return bubble;
    }
    function safeUrl(value) {
      return typeof value === "string" && (/^\/salons\/\d+(?:\/book)?$/.test(value) || ["/#discover", "/appointments", "/login", "/messages", "/forum", "/about"].includes(value)) ? value : null;
    }
    function addLink(parent, label, value, className) {
      const url = safeUrl(value);
      if (!url) return;
      const link = element("a", className || "finder-assistant-link", label);
      link.href = url;
      parent.append(link);
    }
    function showCards(parent, salons) {
      if (!Array.isArray(salons)) return;
      for (const salon of salons.slice(0, 6)) {
        if (!safeUrl(salon.url)) continue;
        const card = element("article", "finder-assistant-salon");
        card.append(element("span", "finder-assistant-category", salon.category || "Salon"), element("h3", "", salon.name), element("p", "", [salon.address, salon.city].filter(Boolean).join(", ")));
        const facts = [];
        if (salon.rating != null) facts.push(Number(salon.rating).toFixed(1) + "/5 · " + Number(salon.review_count) + " reviews");
        if (salon.from_price != null) facts.push("Services from £" + Number(salon.from_price).toFixed(2));
        if (salon.home_visits) facts.push("Home visits offered");
        card.append(element("p", "finder-assistant-facts", facts.join(" · ")));
        if (Array.isArray(salon.services) && salon.services.length) {
          const menu = element("ul", "finder-assistant-menu");
          for (const service of salon.services.slice(0, 3)) menu.append(element("li", "", service.name + " · " + service.price + " · " + service.duration_minutes + " min"));
          card.append(menu);
        }
        const actions = element("div", "finder-assistant-card-actions");
        addLink(actions, "View salon", salon.url);
        addLink(actions, "Check booking times →", salon.booking_url);
        card.append(actions);
        parent.append(card);
      }
    }
    function setBusy(value) {
      busy = value;
      send.disabled = value;
      input.disabled = value;
      conversation.setAttribute("aria-busy", String(value));
      status.textContent = value ? "Finding your answer…" : "";
      for (const button of prompts.querySelectorAll("button")) button.disabled = value;
    }
    async function ask(text) {
      if (busy || !text.trim()) return;
      const message = text.trim().slice(0, 1000),
        version = ++requestVersion;
      say("user", message);
      input.value = "";
      setBusy(true);
      const controller = new AbortController();
      requestController = controller;
      const timer = setTimeout(() => controller.abort(), 35000);
      try {
        const response = await fetch("/api/customer-assistant", {
          method: "POST",
          credentials: "same-origin",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json"
          },
          body: JSON.stringify({
            token: config.token,
            message,
            history,
            salon_id: salonId
          })
        });
        const result = await response.json();
        if (version !== requestVersion) return;
        if (!response.ok) throw new Error(result.error || "I couldn't get an answer. Please try again.");
        if (typeof result.message !== "string") throw new Error("I couldn't read that reply. Please try again.");
        const bubble = say("assistant", result.message);
        if (result.notice) bubble.append(element("small", "finder-assistant-notice", result.notice));
        showCards(bubble, result.salons);
        const links = element("div", "finder-assistant-card-actions");
        for (const link of (Array.isArray(result.links) ? result.links : []).slice(0, 4)) addLink(links, link.label, link.url);
        bubble.append(links);
        const names = (Array.isArray(result.salons) ? result.salons : []).map(salon => salon.name).join(", ");
        history.push({
          role: "user",
          content: message
        }, {
          role: "assistant",
          content: (result.message + (names ? "\nShown salons: " + names : "")).slice(0, 2000)
        });
        history = history.slice(-6);
        mode.textContent = result.mode === "ai" ? "AI help · Live salon information" : "Salon search & website help";
        scrollToLatest();
      } catch (error) {
        if (version === requestVersion) {
          status.textContent = error.name === "AbortError" ? "That took too long. Please try again or use the homepage search." : error.message;
          input.value = message;
        }
      } finally {
        clearTimeout(timer);
        if (version === requestVersion) {
          const errorText = status.textContent;
          setBusy(false);
          status.textContent = errorText === "Finding your answer…" ? "" : errorText;
          if (!panel.hidden) input.focus();
        }
      }
    }
    function welcome() {
      say("assistant", salonId ? "Hi! Ask me about this salon, its services and prices, or how to book. I can also help you explore other salons." : "Hi! Tell me the treatment, town and budget you have in mind. I can help you find a salon or explain how the website works.");
    }
    function toggle(open) {
      panel.hidden = !open;
      launcher.setAttribute("aria-expanded", String(open));
      if (open) {
        input.focus();
        scrollToLatest();
      } else launcher.focus();
    }
    for (const [label, text] of [["Find a salon", "Help me find a salon"], ["How to book", "How do I book an appointment?"], ["Booking fees", "What are the booking fees?"], ["Home visits", "How do home appointments work?"]]) {
      const button = element("button", "", label);
      button.type = "button";
      button.addEventListener("click", () => ask(text));
      prompts.append(button);
    }
    launcher.addEventListener("click", () => toggle(panel.hidden));
    close.addEventListener("click", () => toggle(false));
    panel.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        event.preventDefault();
        toggle(false);
      }
    });
    input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        if (input.value.trim()) ask(input.value);
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      ask(input.value);
    });
    reset.addEventListener("click", () => {
      ++requestVersion;
      requestController?.abort();
      history = [];
      conversation.textContent = "";
      input.value = "";
      setBusy(false);
      welcome();
      input.focus();
    });
    welcome();
  }
  start();
})();
