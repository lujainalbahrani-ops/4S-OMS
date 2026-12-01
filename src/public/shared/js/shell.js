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

  function renderUserMenu(principal) {
    var target = document.querySelector("[data-user]");
    if (!target) return;
    target.textContent = "";
    var signOut = el("button", { className: "btn btn--ghost btn--small", type: "button", text: "Sign out", "data-sign-out": "" });
    signOut.addEventListener("click", async function () {
      signOut.disabled = true;
      try {
        await global.ItsApi.post("/api/auth/logout", {});
      } finally {
        global.location.href = "/admin/login.html";
      }
    });
    target.appendChild(el("span", { className: "topbar__name", text: principal.displayName, title: principal.email }));
    target.appendChild(el("a", { className: "btn btn--ghost btn--small", href: "/admin/login.html?change=1&next=" + encodeURIComponent(global.location.pathname), text: "Change password" }));
    target.appendChild(signOut);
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
