/* Admin application shell (plain browser script).
   - Checks the session (GET /api/auth/me). Signed out -> sign-in page; a
     temporary password that must be changed -> the change-password form.
   - Renders the sidebar from ItsNavRegistry, showing only what the user may
     open (the server enforces permissions; this only mirrors them).
   - Shows the user menu (change password, sign out) and the mobile menu.
   - When ready, sets window.ItsSession and fires "its:ready" for page scripts.
   No inline scripts are used, so the strict Content-Security-Policy holds. */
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

  function loginUrl(extra) {
    var next = global.location.pathname + global.location.search;
    return "/admin/login.html?" + (extra ? extra + "&" : "") + "next=" + encodeURIComponent(next);
  }

  function canSee(item, principal) {
    return !item.permission || principal.permissions.indexOf(item.permission) !== -1;
  }

  function renderNav(container, currentId, principal) {
    var registry = global.ItsNavRegistry || [];
    registry.forEach(function (section) {
      var visible = section.items.filter(function (item) { return canSee(item, principal); });
      if (!visible.length) return;
      var list = el("ul", { className: "nav__list" });
      visible.forEach(function (item) {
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

  function signOutButton(className) {
    var button = el("button", { className: className, type: "button", text: "Sign out", "data-sign-out": "" });
    button.addEventListener("click", async function () {
      button.disabled = true;
      try {
        await global.ItsApi.post("/api/auth/logout", {});
      } finally {
        global.location.href = "/admin/login.html";
      }
    });
    return button;
  }

  /* User menu: in the top bar on wide screens; inside the slide-out menu on
     phones, where the top bar has no room for it (CSS shows one or the other). */
  function renderUserMenu(principal) {
    var changeHref = "/admin/login.html?change=1&next=" + encodeURIComponent(global.location.pathname);
    var target = document.querySelector("[data-user]");
    if (target) {
      target.textContent = "";
      target.appendChild(el("span", { className: "topbar__name", text: principal.displayName, title: principal.email }));
      target.appendChild(el("a", { className: "btn btn--ghost btn--small", href: changeHref, text: "Change password" }));
      target.appendChild(signOutButton("btn btn--ghost btn--small"));
    }
    var sidebar = document.querySelector(".sidebar");
    var footer = document.querySelector(".sidebar__footer");
    if (sidebar && !document.querySelector("[data-sidebar-user]")) {
      var block = el("div", { className: "sidebar__user", "data-sidebar-user": "" }, [
        el("div", { className: "sidebar__user-name", text: principal.displayName }),
        el("div", { className: "sidebar__user-email", text: principal.email }),
        el("div", { className: "sidebar__user-actions" }, [
          el("a", { className: "btn btn--small sidebar__user-btn", href: changeHref, text: "Change password" }),
          signOutButton("btn btn--small sidebar__user-btn"),
        ]),
      ]);
      if (footer) sidebar.insertBefore(block, footer);
      else sidebar.appendChild(block);
    }
  }

  async function init() {
    var shell = document.querySelector(".shell");
    var nav = document.querySelector("[data-nav]");
    if (!shell || !nav) return;
    setupMobileNav(shell);

    global.addEventListener("its:unauthorized", function () {
      global.location.href = loginUrl();
    });

    var principal;
    try {
      principal = await global.ItsApi.get("/api/auth/me");
    } catch (err) {
      if (err.status === 401) return void (global.location.href = loginUrl());
      if (err.status === 403 && err.code === "PASSWORD_CHANGE_REQUIRED") return void (global.location.href = loginUrl("change=1"));
      var user = document.querySelector("[data-user]");
      if (user) user.textContent = "Session check failed";
      return;
    }
    if (principal.mustChangePassword) return void (global.location.href = loginUrl("change=1"));

    renderNav(nav, document.body.getAttribute("data-page"), principal);
    renderUserMenu(principal);

    var needed = document.body.getAttribute("data-permission");
    if (needed && principal.permissions.indexOf(needed) === -1) {
      var content = document.querySelector("#content");
      if (content) {
        content.textContent = "";
        content.appendChild(el("div", { className: "notice notice--warning", text: "You do not have permission to open this page." }));
      }
      return;
    }

    global.ItsSession = {
      principal: principal,
      can: function (permission) { return principal.permissions.indexOf(permission) !== -1; },
    };
    global.dispatchEvent(new CustomEvent("its:ready", { detail: principal }));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window, document);
