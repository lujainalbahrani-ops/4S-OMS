/* Admin application shell (plain browser script). Needs api-client.js, ui.js,
   nav-registry.js (and theme.js in <head>).
   - Checks the session (GET /api/auth/me). Signed out -> sign-in page; a
     temporary password that must be changed -> the change-password form.
   - Renders the sidebar from ItsNavRegistry, showing only what the user may
     open (the server enforces permissions; this only mirrors them).
   - Top bar: breadcrumb, environment chip and the user menu (theme, change
     password, sign out). In a narrow window the user menu is in the sidebar.
   - When ready, sets window.ItsSession and fires "its:ready" for page scripts.
   No inline scripts are used, so the strict Content-Security-Policy holds. */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;

  function loginUrl(extra) {
    var next = global.location.pathname + global.location.search;
    return "/admin/login.html?" + (extra ? extra + "&" : "") + "next=" + encodeURIComponent(next);
  }

  function canSee(item, principal) {
    return !item.permission || principal.permissions.indexOf(item.permission) !== -1;
  }

  function findCurrent(currentId) {
    var found = null;
    (global.ItsNavRegistry || []).forEach(function (section) {
      section.items.forEach(function (item) {
        if (item.id === currentId) found = { section: section, item: item };
      });
    });
    return found;
  }

  function renderNav(container, currentId, principal) {
    (global.ItsNavRegistry || []).forEach(function (section) {
      var visible = section.items.filter(function (item) { return canSee(item, principal); });
      if (!visible.length) return;
      var list = el("ul", { className: "nav__list" });
      visible.forEach(function (item) {
        var link;
        if (item.available) {
          link = el("a", { className: "nav__item", href: item.href }, [ui.icon(item.icon), el("span", { className: "nav__label", text: item.label })]);
          if (item.id === currentId) link.setAttribute("aria-current", "page");
        } else {
          link = el("span", { className: "nav__item", "aria-disabled": "true", title: "Planned for Sprint " + item.sprint }, [
            ui.icon(item.icon),
            el("span", { className: "nav__label", text: item.label }),
            el("span", { className: "nav__tag", text: "S" + item.sprint }),
          ]);
        }
        list.appendChild(el("li", {}, [link]));
      });
      container.appendChild(el("div", { className: "nav__section" }, [el("div", { className: "nav__heading", text: section.heading }), list]));
    });
  }

  function renderBreadcrumb(currentId) {
    var title = document.querySelector(".topbar__title");
    var found = findCurrent(currentId);
    if (!title || !found || found.item.id === "home") return;
    var text = title.textContent;
    ui.clear(title);
    title.appendChild(el("span", { className: "topbar__crumb", text: found.section.heading }));
    title.appendChild(ui.icon("chevron-right"));
    title.appendChild(el("span", { text: text }));
  }

  function setupMobileNav(shell) {
    var toggle = document.querySelector("[data-nav-toggle]");
    var scrim = document.querySelector("[data-nav-scrim]");
    function setOpen(open) {
      shell.setAttribute("data-nav-open", open ? "true" : "false");
      if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
    }
    if (toggle) {
      ui.clear(toggle);
      toggle.appendChild(ui.icon("menu"));
      toggle.appendChild(el("span", { className: "visually-hidden", text: "Open navigation" }));
      toggle.addEventListener("click", function () {
        setOpen(shell.getAttribute("data-nav-open") !== "true");
      });
    }
    if (scrim) scrim.addEventListener("click", function () { setOpen(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") setOpen(false);
    });
  }

  async function signOut(button) {
    button.disabled = true;
    try {
      await global.ItsApi.post("/api/auth/logout", {});
    } finally {
      global.location.href = "/admin/login.html";
    }
  }

  function roleLabel(code) {
    return code.split("_").map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" ");
  }

  function renderUserMenu(principal) {
    var changeHref = "/admin/login.html?change=1&next=" + encodeURIComponent(global.location.pathname);
    var target = document.querySelector("[data-user]");
    if (target) {
      ui.clear(target);
      var themeLabel = el("span", {});
      var themeIcon = el("span", {});
      function refreshTheme() {
        var dark = global.ItsTheme && global.ItsTheme.get() === "dark";
        themeLabel.textContent = dark ? "Light theme" : "Dark theme";
        ui.clear(themeIcon).appendChild(ui.icon(dark ? "sun" : "moon"));
      }
      var themeBtn = el("button", { className: "usermenu__item", type: "button", "data-theme-toggle": "" }, [themeIcon, themeLabel]);
      themeBtn.addEventListener("click", function () {
        global.ItsTheme.set(global.ItsTheme.get() === "dark" ? "light" : "dark");
        refreshTheme();
      });
      refreshTheme();
      var outBtn = el("button", { className: "usermenu__item usermenu__item--danger", type: "button", "data-sign-out": "" }, [ui.icon("log-out"), el("span", { text: "Sign out" })]);
      outBtn.addEventListener("click", function () { signOut(outBtn); });

      var panel = el("div", { className: "usermenu__panel", role: "menu", hidden: true, id: "usermenu-panel" }, [
        el("div", { className: "usermenu__head" }, [
          ui.avatar(principal.displayName),
          el("div", {}, [
            el("div", { className: "usermenu__name", text: principal.displayName }),
            el("div", { className: "usermenu__email", text: principal.email }),
            el("div", { className: "usermenu__roles" }, principal.roles.map(function (r) { return el("span", { className: "chip", text: roleLabel(r) }); })),
          ]),
        ]),
        themeBtn,
        el("a", { className: "usermenu__item", href: changeHref }, [ui.icon("key-round"), el("span", { text: "Change password" })]),
        outBtn,
      ]);
      var button = el("button", { className: "usermenu__button", type: "button", "aria-haspopup": "menu", "aria-expanded": "false", "aria-controls": "usermenu-panel", "data-user-menu": "" }, [
        ui.avatar(principal.displayName, true),
        el("span", { className: "topbar__name", text: principal.displayName }),
        ui.icon("chevron-down"),
      ]);
      function setOpen(open) {
        panel.hidden = !open;
        button.setAttribute("aria-expanded", open ? "true" : "false");
      }
      button.addEventListener("click", function (e) {
        e.stopPropagation();
        setOpen(panel.hidden);
      });
      document.addEventListener("click", function (e) {
        if (!panel.hidden && !panel.contains(e.target)) setOpen(false);
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") setOpen(false);
      });
      target.appendChild(el("div", { className: "usermenu" }, [button, panel]));
    }

    var sidebar = document.querySelector(".sidebar");
    var footer = document.querySelector(".sidebar__footer");
    if (sidebar && !document.querySelector("[data-sidebar-user]")) {
      var sideOut = el("button", { className: "btn btn--small sidebar__user-btn", type: "button", "data-sign-out": "" }, [ui.icon("log-out", "icon--sm"), "Sign out"]);
      sideOut.addEventListener("click", function () { signOut(sideOut); });
      var block = el("div", { className: "sidebar__user", "data-sidebar-user": "" }, [
        el("div", { className: "sidebar__user-name", text: principal.displayName }),
        el("div", { className: "sidebar__user-email", text: principal.email }),
        el("div", { className: "sidebar__user-actions" }, [
          el("a", { className: "btn btn--small sidebar__user-btn", href: changeHref }, [ui.icon("key-round", "icon--sm"), "Change password"]),
          sideOut,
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

    var page = document.body.getAttribute("data-page");
    renderNav(nav, page, principal);
    renderBreadcrumb(page);
    renderUserMenu(principal);

    var needed = document.body.getAttribute("data-permission");
    if (needed && principal.permissions.indexOf(needed) === -1) {
      var content = document.querySelector("#content");
      if (content) {
        ui.clear(content);
        content.appendChild(el("div", { className: "notice notice--warning" }, [ui.icon("lock"), el("span", { text: "You do not have permission to open this page." })]));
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
