/* Small UI helpers shared by admin pages (plain browser script, no modules).
   All text is inserted with textContent, never innerHTML, so data from the
   server can never inject markup. */
(function (global, document) {
  "use strict";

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

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
    return node;
  }

  function formatDateTime(value) {
    if (!value) return "–";
    var d = new Date(value);
    if (isNaN(d.getTime())) return "–";
    return d.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function badge(text, tone) {
    return el("span", { className: "badge badge--" + (tone || "neutral"), text: text });
  }

  var toastTimer = null;
  function toast(message, tone) {
    var node = document.querySelector("[data-toast]");
    if (!node) {
      node = el("div", { className: "toast", role: "status", "aria-live": "polite", "data-toast": "" });
      document.body.appendChild(node);
    }
    node.textContent = message;
    node.className = "toast toast--" + (tone || "success") + " toast--visible";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      node.className = "toast";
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
   * options: title, submitLabel, onSubmit(async) -> close on success; cancelLabel.
   */
  function openDialog(options) {
    var error = el("p", { className: "form-error", role: "alert", hidden: true });
    var body = el("div", { className: "dialog__body" });
    var submit = options.submitLabel ? el("button", { className: "btn btn--primary", type: "submit", text: options.submitLabel }) : null;
    var cancel = el("button", { className: "btn btn--secondary", type: "button", text: options.cancelLabel || (submit ? "Cancel" : "Close") });
    var form = el("form", { className: "dialog__form", method: "dialog", novalidate: true }, [
      el("h2", { className: "dialog__title", text: options.title }),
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
        error.textContent = errorText(err);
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

  global.ItsUi = { el: el, clear: clear, formatDateTime: formatDateTime, badge: badge, toast: toast, errorText: errorText, openDialog: openDialog, field: field, checkboxList: checkboxList };
})(window, document);
