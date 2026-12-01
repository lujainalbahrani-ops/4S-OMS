/* Admin application shell (plain browser script).
   Renders the sidebar from ItsNavRegistry, handles the mobile off-canvas menu
   and shows the signed-in user when a session exists. No inline scripts are
   used, so the strict Content-Security-Policy holds. */
(function (global, document) {
  "use strict";

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (key) {
      if (key === "text") node.textContent = attrs[key];
      else if (key === "className") node.className = attrs[key];
      else node.setAttribute(key, attrs[key]);
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(child);
    });
    return node;
  }

  function renderNav(container, currentId) {
    var registry = global.ItsNavRegistry || [];
    registry.forEach(function (section) {
      var list = el("ul", { className: "nav__list" });
      section.items.forEach(function (item) {
        var link;
        if (item.available) {
          link = el("a", { className: "nav__item", href: item.href }, [el("span", { text: item.label })]);
          if (item.id === currentId) link.setAttribute("aria-current", "page");
        } else {
          link = el(
            "span",
            { className: "nav__item", "aria-disabled": "true", title: "Planned for Sprint " + item.sprint },
            [el("span", { text: item.label }), el("span", { className: "nav__tag", text: "S" + item.sprint })]
          );
        }
        list.appendChild(el("li", {}, [link]));
      });
      container.appendChild(
        el("div", { className: "nav__section" }, [el("div", { className: "nav__heading", text: section.heading }), list])
      );
    });
  }

  function setupMobileNav(shell) {
    var toggle = document.querySelector("[data-nav-toggle]");
    var scrim = document.querySelector("[data-nav-scrim]");
    function setOpen(open) {
      shell.setAttribute("data-nav-open", open ? "true" : "false");
      if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
    }
    if (toggle) {
      toggle.addEventListener("click", function () {
        setOpen(shell.getAttribute("data-nav-open") !== "true");
      });
    }
    if (scrim) scrim.addEventListener("click", function () { setOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") setOpen(false);
    });
  }

  async function showUser() {
    var target = document.querySelector("[data-user]");
    if (!target || !global.ItsApi) return;
    try {
      var me = await global.ItsApi.get("/api/auth/me");
      target.textContent = me.displayName || "Signed in";
    } catch (err) {
      // Sprint 0 has no login yet; 401 is the expected state.
      target.textContent = err.status === 401 ? "Not signed in" : "";
    }
  }

  function init() {
    var shell = document.querySelector(".shell");
    var nav = document.querySelector("[data-nav]");
    if (!shell || !nav) return;
    renderNav(nav, document.body.getAttribute("data-page"));
    setupMobileNav(shell);
    showUser();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window, document);
