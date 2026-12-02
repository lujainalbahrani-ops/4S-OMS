/* Small UI helpers shared by admin pages (plain browser script, no modules).
   All text is inserted with textContent, never innerHTML, so data from the
   server can never inject markup. */
(function (global, document) {
  "use strict";

  var SVG_NS = "http://www.w3.org/2000/svg";
  var SPRITE = "/shared/img/icons.svg";

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      var v = attrs[key];
      if (v === undefined || v === null || v === false) return;
      if (key === "text") node.textContent = v;
      else if (key === "className") node.className = v;
      else if (key.indexOf("on") === 0 && typeof v === "function") node.addEventListener(key.slice(2), v);
      else if (v === true) node.setAttribute(key, "");
      else node.setAttribute(key, v);
    });
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  /** Lucide icon from the self-hosted sprite (decorative: hidden from screen readers). */
  function icon(name, extraClass) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "icon" + (extraClass ? " " + extraClass : ""));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    var use = document.createElementNS(SVG_NS, "use");
    use.setAttribute("href", SPRITE + "#i-" + name);
    svg.appendChild(use);
    return svg;
  }

  /** Button with an icon and a visible label. */
  function iconButton(iconName, label, className, onClick, attrs) {
    var b = el("button", Object.assign({ className: className || "btn btn--secondary btn--small", type: "button" }, attrs || {}), [icon(iconName, "icon--sm"), label]);
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function initials(name) {
    var parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
    var first = parts[0] ? parts[0][0] : "?";
    var last = parts.length > 1 ? parts[parts.length - 1].replace(/[^A-Za-z؀-ۿ]/g, "")[0] || "" : "";
    return (first + last).toUpperCase();
  }

  var AVATAR_TONES = ["", "avatar--slate", "avatar--amber", "avatar--rose", "avatar--teal"];
  function avatar(name, small) {
    var h = 0;
    String(name || "").split("").forEach(function (c) { h = (h * 31 + c.charCodeAt(0)) >>> 0; });
    return el("span", { className: "avatar " + AVATAR_TONES[h % AVATAR_TONES.length] + (small ? " avatar--sm" : ""), "aria-hidden": "true", text: initials(name) });
  }

  function formatDateTime(value) {
    if (!value) return "–";
    var d = new Date(value);
    if (isNaN(d.getTime())) return "–";
    return d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function relativeTime(value) {
    if (!value) return "Never";
    var diff = (Date.now() - new Date(value).getTime()) / 1000;
    if (diff < 60) return "Just now";
    if (diff < 3600) return Math.floor(diff / 60) + " min ago";
    if (diff < 86400) return Math.floor(diff / 3600) + " h ago";
    if (diff < 7 * 86400) return Math.floor(diff / 86400) + " d ago";
    return formatDateTime(value);
  }

  function badge(text, tone) {
    return el("span", { className: "badge badge--" + (tone || "neutral"), text: text });
  }

  function emptyState(iconName, text, colspan) {
    return el("tr", {}, [el("td", { colspan: String(colspan), className: "table__empty" }, [
      el("div", { className: "empty" }, [icon(iconName), el("span", { text: text })]),
    ])]);
  }

  var toastTimer = null;
  function toast(message, tone) {
    var node = document.querySelector("[data-toast]");
    if (!node) {
      node = el("div", { className: "toast", role: "status", "aria-live": "polite", "data-toast": "" });
      document.body.appendChild(node);
    }
    clear(node);
    node.appendChild(icon(tone === "danger" ? "triangle-alert" : "circle-check"));
    node.appendChild(el("span", { text: message }));
    node.className = "toast toast--" + (tone || "success") + " toast--visible";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.className = "toast toast--" + (tone || "success");
    }, 3500);
  }

  /** Turn an API error into a readable message (field errors included). */
  function errorText(err) {
    if (!err) return "Something went wrong.";
    if (err.errors && err.errors.length) {
      return err.errors.map(function (e) { return e.message; }).join(" · ");
    }
    return err.message || "Something went wrong.";
  }

  /**
   * Modal dialog built on <dialog>. Returns { dialog, body, error, close }.
   * options: title, icon, submitLabel, onSubmit(async) -> close on success; cancelLabel.
   */
  function openDialog(options) {
    var errorText_ = el("span");
    var error = el("p", { className: "form-error", role: "alert", hidden: true }, [icon("triangle-alert", "icon--sm"), errorText_]);
    var body = el("div", { className: "dialog__body" });
    var submit = options.submitLabel ? el("button", { className: "btn btn--primary", type: "submit", text: options.submitLabel }) : null;
    var cancel = el("button", { className: "btn btn--secondary", type: "button", text: options.cancelLabel || (submit ? "Cancel" : "Close") });
    var form = el("form", { className: "dialog__form", method: "dialog", novalidate: true }, [
      el("div", { className: "dialog__head" }, [
        el("span", { className: "dialog__head-icon" }, [icon(options.icon || "sparkles")]),
        el("h2", { className: "dialog__title", text: options.title }),
      ]),
      body,
      error,
      el("div", { className: "dialog__actions" }, [cancel, submit]),
    ]);
    var dialog = el("dialog", { className: "dialog" }, [form]);
    document.body.appendChild(dialog);

    function close() {
      dialog.close();
      dialog.remove();
    }
    cancel.addEventListener("click", close);
    dialog.addEventListener("cancel", function (e) {
      e.preventDefault();
      close();
    });
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!options.onSubmit) return close();
      error.hidden = true;
      if (submit) submit.disabled = true;
      try {
        var keepOpen = await options.onSubmit();
        if (!keepOpen) close();
      } catch (err) {
        errorText_.textContent = errorText(err);
        error.hidden = false;
      } finally {
        if (submit) submit.disabled = false;
      }
    });
    dialog.showModal();
    return { dialog: dialog, body: body, error: error, close: close };
  }

  function field(label, input, hint) {
    return el("label", { className: "field" }, [
      el("span", { className: "field__label", text: label }),
      input,
      hint ? el("span", { className: "field__hint", text: hint }) : null,
    ]);
  }

  function checkboxList(items, selected, options) {
    var opts = options || {};
    var wrap = el("div", { className: "checklist" });
    items.forEach(function (item) {
      var box = el("input", { type: "checkbox", value: item.value, checked: selected.indexOf(item.value) !== -1, disabled: item.disabled });
      wrap.appendChild(el("label", { className: "checklist__item" + (item.disabled ? " checklist__item--disabled" : "") }, [
        box,
        el("span", {}, [el("span", { className: "checklist__label", text: item.label }), item.hint ? el("span", { className: "checklist__hint", text: item.hint }) : null]),
      ]));
    });
    wrap.values = function () {
      return Array.prototype.slice.call(wrap.querySelectorAll("input:checked")).map(function (i) { return i.value; });
    };
    if (opts.name) wrap.setAttribute("data-name", opts.name);
    return wrap;
  }

  function stat(iconName, value, label, tone) {
    return el("div", { className: "stat" }, [
      el("span", { className: "stat__icon" + (tone ? " stat__icon--" + tone : "") }, [icon(iconName)]),
      el("div", {}, [el("div", { className: "stat__value", text: String(value) }), el("div", { className: "stat__label", text: label })]),
    ]);
  }

  /** "YYYY-MM-DD" -> "15 Mar 2027" (dates without a time, shown as written). */
  function formatDate(value) {
    if (!value) return "–";
    var m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return formatDateTime(value);
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  }

  /** Days from today (local) to a "YYYY-MM-DD" date; negative when past. */
  function daysUntil(value) {
    var m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    var now = new Date();
    var today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - today) / 86400000);
  }

  /** Expiry status chip: icon + words, never colour alone. */
  function expiryChip(date, prefix) {
    var days = daysUntil(date);
    var tone, iconName, text;
    if (days === null) { tone = "none"; iconName = "circle-dashed"; text = "No date"; }
    else if (days < 0) { tone = "expired"; iconName = "circle-x"; text = "Expired " + formatDate(date); }
    else if (days <= 30) { tone = "soon"; iconName = "clock"; text = (days === 0 ? "Expires today" : "Expires in " + days + " d"); }
    else { tone = "ok"; iconName = "circle-check"; text = "Valid to " + formatDate(date); }
    return el("span", { className: "expiry expiry--" + tone, title: date ? formatDate(date) : "" }, [icon(iconName), (prefix ? prefix + " · " : "") + text]);
  }

  /** Simple pager: "Page 2 of 9" with previous / next buttons. */
  function pager(container, page, pageSize, total, onChange) {
    clear(container);
    var pages = Math.max(1, Math.ceil(total / pageSize));
    container.hidden = pages <= 1;
    if (pages <= 1) return;
    container.appendChild(el("span", { className: "muted", text: "Page " + page + " of " + pages }));
    container.appendChild(iconButton("chevron-left", "Previous", "btn btn--secondary btn--small", function () { onChange(page - 1); }, { disabled: page <= 1 }));
    container.appendChild(iconButton("chevron-right", "Next", "btn btn--secondary btn--small", function () { onChange(page + 1); }, { disabled: page >= pages }));
  }

  function debounce(fn, ms) {
    var t = null;
    return function () {
      var args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(null, args); }, ms || 250);
    };
  }

  /** Monthly data used, as a % of the SIM's allowance with the MB / GB underneath (80 %+ orange, 100 %+ red). */
  function mb(v) {
    return v >= 1024 ? (v / 1024).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " GB" : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " MB";
  }
  function usage(u) {
    if (!u) return el("span", { className: "muted", text: "–" });
    var tone = u.pct >= 100 ? " usage--over" : u.pct >= 80 ? " usage--high" : "";
    return el("span", { className: "usage" + tone, title: "Usage till " + formatDate(u.usageTill) }, [
      el("span", { className: "usage__pct", text: u.pct.toLocaleString(undefined, { maximumFractionDigits: 1 }) + " %" }),
      el("span", { className: "cell-sub", text: mb(u.mb) }),
    ]);
  }

  global.ItsUi = {
    usage: usage, mb: mb,
    formatDate: formatDate, daysUntil: daysUntil, expiryChip: expiryChip, pager: pager, debounce: debounce,
    el: el, icon: icon, iconButton: iconButton, clear: clear, avatar: avatar, initials: initials,
    formatDateTime: formatDateTime, relativeTime: relativeTime, badge: badge, emptyState: emptyState,
    toast: toast, errorText: errorText, openDialog: openDialog, field: field, checkboxList: checkboxList, stat: stat,
  };
})(window, document);
