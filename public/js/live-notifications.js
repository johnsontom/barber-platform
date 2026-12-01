"use strict";

/** @file Poll unread changes and refresh visible appointment or message details. */
(() => {
  const root = document.querySelector("[data-live-notifications]");
  if (!root) return;
  const status = root.querySelector("[data-live-status]");
  const toasts = root.querySelector("[data-live-toasts]");
  const baseTitle = document.title;
  let current = null,
    polling = false,
    reading = false,
    stopped = false,
    timer;
  const appointmentIds = new Map(),
    messageIds = new Map();
  function badge(element, count, label) {
    let node = element.querySelector(".live-badge");
    if (!node) {
      node = document.createElement("span");
      node.className = "live-badge";
      (element.matches("a.dashboard-feature-card") ? element.querySelector("strong") || element : element).appendChild(node);
    }
    node.hidden = !count;
    node.textContent = count > 99 ? "99+" : String(count);
    node.setAttribute("aria-label", `${count} ${label}`);
  }
  function paint(data) {
    for (const [href, count, label] of [["/messages", data.messages.count, "unread messages"], ["/appointments", data.appointments.count, "new appointment updates"], ["/appointments/manage", data.appointments.count, "new appointment updates"]]) {
      document.querySelectorAll(`a[href="${href}"]`).forEach(element => badge(element, count, label));
    }
    const items = new Map(data.appointments.items.map(item => [String(item.id), item]));
    document.querySelectorAll("[data-live-appointment-id]").forEach(card => {
      const item = items.get(card.dataset.liveAppointmentId);
      card.classList.toggle("live-card-updated", Boolean(item));
      const heading = card.querySelector("summary .appointment-summary-side, .customer-appointment-top, .record-title") || card;
      badge(heading, item ? item.changes : 0, "new appointment updates");
    });
    const total = data.messages.count + data.appointments.count;
    document.title = total ? `(${total}) ${baseTitle}` : baseTitle;
  }
  function toast(title, text, url) {
    if (!/^\/(?:messages\/\d+|appointments\/\d+\/confirmation)$/.test(url)) return;
    const box = document.createElement("article");
    box.className = "live-toast";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const body = document.createElement("p");
    body.textContent = text;
    const link = document.createElement("a");
    link.href = url;
    link.textContent = "View details";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Dismiss notification");
    close.addEventListener("click", () => box.remove());
    box.append(heading, body, link, close);
    toasts.appendChild(box);
    while (toasts.children.length > 3) toasts.firstElementChild.remove();
    window.setTimeout(() => box.remove(), 12000);
  }
  async function pageSnapshot() {
    const response = await fetch(window.location.href, {
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        "X-Live-Refresh": "1"
      }
    });
    if (!response.ok || response.redirected) throw new Error("Page refresh paused");
    return new DOMParser().parseFromString(await response.text(), "text/html");
  }
  async function refreshAppointments() {
    const path = window.location.pathname;
    const detail = document.querySelector("main[data-live-appointment-view]");
    const selectors = path === "/dashboard" ? [".customer-appointments"] : ["/appointments", "/appointments/manage"].includes(path) ? [".appointment-list-section", ".stat-strip", ".app-tabs", ".appointment-search .app-help", ".app-search .app-help"] : detail ? ["main[data-live-appointment-view]"] : [];
    if (!selectors.some(selector => document.querySelector(selector))) return;
    const opened = Array.from(document.querySelectorAll("details[data-live-appointment-id][open]")).map(card => card.dataset.liveAppointmentId);
    const parsed = await pageSnapshot();
    const scrollY = window.scrollY;
    for (const selector of selectors) {
      const before = Array.from(document.querySelectorAll(selector)),
        after = Array.from(parsed.querySelectorAll(selector));
      for (let i = 0; i < before.length; i++) {
        const replacement = before[i].id ? after.find(node => node.id === before[i].id) : after[i];
        if (replacement) before[i].replaceWith(replacement);
      }
    }
    document.querySelectorAll(".live-search-empty").forEach(node => node.remove());
    const empty = parsed.querySelector(".live-search-empty");
    if (empty) document.querySelector(".appointment-search, .app-search")?.after(empty);
    document.querySelectorAll("details[data-live-appointment-id]").forEach(card => {
      if (opened.includes(card.dataset.liveAppointmentId)) card.open = true;
    });
    window.scrollTo(window.scrollX, scrollY);
  }
  async function refreshInbox() {
    const list = document.querySelector(".conversation-list");
    if (!list) return;
    const parsed = await pageSnapshot(),
      replacement = parsed.querySelector(".conversation-list");
    if (replacement) {
      const scroll = list.scrollTop;
      list.replaceWith(replacement);
      replacement.scrollTop = scroll;
    }
  }
  async function acknowledgeOpen() {
    if (!current || reading || document.hidden || !root.dataset.token) return;
    const detail = document.querySelector("[data-live-appointment-view]");
    const opened = new Set(Array.from(document.querySelectorAll("details[data-live-appointment-id][open]")).map(card => card.dataset.liveAppointmentId));
    if (detail) opened.add(detail.dataset.liveAppointmentView);
    const appointments = current.appointments.items.filter(item => opened.has(String(item.id))).map(item => ({
      id: item.id,
      eventId: item.eventId
    }));
    if (!appointments.length) return;
    reading = true;
    try {
      const response = await fetch("/api/live-notifications/appointments/read", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-Live-Refresh": "1"
        },
        body: JSON.stringify({
          platform_token: root.dataset.token,
          appointments
        })
      });
      if (response.ok) window.setTimeout(refresh, 0);
    } catch {/* Unread indicators remain available for the next retry. */} finally {
      reading = false;
    }
  }
  async function refresh() {
    if (polling || stopped || document.hidden) return;
    polling = true;
    try {
      const ids = Array.from(document.querySelectorAll("[data-live-appointment-id], [data-live-appointment-view]")).map(node => node.dataset.liveAppointmentId || node.dataset.liveAppointmentView).filter(id => /^\d+$/.test(id));
      const endpoint = new URL("/api/live-notifications", window.location.origin);
      if (ids.length) endpoint.searchParams.set("visible_ids", Array.from(new Set(ids)).slice(0, 50).join(","));
      const response = await fetch(endpoint, {
        cache: "no-store",
        credentials: "same-origin",
        headers: {
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(10000)
      });
      if (response.status === 401 || response.status === 403 || response.redirected) {
        stopped = true;
        status.textContent = "Sign in again to resume live updates.";
        return;
      }
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) throw new Error("Live refresh paused");
      const data = await response.json();
      if (current) {
        const message = data.messages.conversations.find(item => item.unreadCount && !item.lastSenderIsMe && item.lastMessageId > (messageIds.get(item.id) || 0));
        if (message) {
          toast("New message", `${message.otherName}: ${message.lastMessage}`, `/messages/${message.id}`);
          messageIds.set(message.id, message.lastMessageId);
        }
        const appointment = data.appointments.items.find(item => item.eventId > (appointmentIds.get(item.id) || 0));
        if (appointment) {
          toast(appointment.kind === "created" ? "New appointment" : "Appointment updated", `${appointment.reference} · ${appointment.serviceName} · ${appointment.statusLabel}`, appointment.url);
          appointmentIds.set(appointment.id, appointment.eventId);
        }
      }
      const changedAppointments = !current ? data.appointments.count > 0 : current.appointments.version !== data.appointments.version;
      const changedMessages = !current ? true : current.messages.version !== data.messages.version;
      // Keep the displayed snapshot bound until refresh succeeds. A failed
      // refresh never marks a change that the user has not seen as read.
      const pending = [];
      if (changedAppointments) pending.push(refreshAppointments());
      if (changedMessages) pending.push(refreshInbox());
      await Promise.all(pending);
      current = data;
      data.messages.conversations.forEach(item => messageIds.set(item.id, item.lastMessageId));
      data.appointments.items.forEach(item => appointmentIds.set(item.id, item.eventId));
      paint(data);
      status.textContent = "Live updates on";
      await acknowledgeOpen();
    } catch {
      status.textContent = "Reconnecting to live updates…";
    } finally {
      polling = false;
    }
  }
  document.addEventListener("toggle", event => {
    if (event.target.matches?.("details[data-live-appointment-id]") && event.target.open) acknowledgeOpen();
  }, true);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener("focus", refresh);
  window.addEventListener("live:messages-changed", refresh);
  function schedule() {
    if (!stopped) timer = window.setTimeout(async () => {
      await refresh();
      schedule();
    }, 5000);
  }
  window.addEventListener("pagehide", () => {
    stopped = true;
    window.clearTimeout(timer);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      stopped = false;
      refresh();
      schedule();
    }
  });
  refresh();
  schedule();
})();
