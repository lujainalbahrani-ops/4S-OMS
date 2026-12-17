/* Admin application shell (plain browser script). Needs api-client.js, ui.js,
   nav-registry.js (and theme.js in <head>).
   - Checks the session (GET /api/auth/me). Signed out -> sign-in page; a
     temporary password that must be changed -> the change-password form.
   - Renders the sidebar from ItsNavRegistry, showing only what the user may
     open (the server enforces permissions; this only mirrors them).
   - Top bar: breadcrumb, environment chip and the user menu (theme, change
     password, sign out). In a narrow window the user menu is in the sidebar.
   - Home is for System Administrators only: anyone else opening it goes to their
     first page (the Dashboard), see ItsLandingPage.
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
    if (item.role && (principal.roles || []).indexOf(item.role) === -1) return false;
    return !item.permission || principal.permissions.indexOf(item.permission) !== -1;
  }

  /** The first page for this user: Home for System Administrators, otherwise the Dashboard
      (or, without Dashboard access, the first screen they may open). */
  function landingPage(principal) {
    var first = null;
    (global.ItsNavRegistry || []).forEach(function (section) {
      section.items.forEach(function (item) {
        if (!first && item.available && canSee(item, principal)) first = item.href;
      });
    });
    if ((principal.roles || []).indexOf("system_administrator") !== -1) return "/admin/";
    if (principal.permissions.indexOf("dashboard.view") !== -1) return "/admin/dashboard.html";
    return first || "/admin/dashboard.html";
  }
  global.ItsLandingPage = landingPage;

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
          link = el("a", { className: "nav__item", href: item.href, "data-nav-id": item.id }, [ui.icon(item.icon), el("span", { className: "nav__label", text: item.label })]);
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
    var narrow = global.matchMedia ? global.matchMedia("(max-width: 900px)") : { matches: false };
    var label = el("span", { className: "visually-hidden" });
    function syncLabel() {
      var collapsed = document.documentElement.getAttribute("data-sidebar") === "collapsed";
      label.textContent = narrow.matches ? "Open navigation" : collapsed ? "Expand sidebar" : "Collapse sidebar";
      if (toggle) {
        toggle.title = label.textContent;
        if (!narrow.matches) toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
      }
    }
    if (toggle) {
      ui.clear(toggle);
      toggle.appendChild(ui.icon("menu"));
      toggle.appendChild(label);
      toggle.addEventListener("click", function () {
        if (narrow.matches) return setOpen(shell.getAttribute("data-nav-open") !== "true");
        var collapse = document.documentElement.getAttribute("data-sidebar") !== "collapsed";
        if (collapse) document.documentElement.setAttribute("data-sidebar", "collapsed");
        else document.documentElement.removeAttribute("data-sidebar");
        try { global.localStorage.setItem("its-sidebar", collapse ? "collapsed" : "expanded"); } catch (e) { /* ignore */ }
        syncLabel();
      });
      if (narrow.addEventListener) narrow.addEventListener("change", syncLabel);
      syncLabel();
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
      });
      global.addEventListener("its:theme", refreshTheme);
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

  // ---- Environment label (top bar chip + sidebar footer), from the server: Live on the published app.
  var ENVIRONMENTS = {
    production: { label: "Live", tone: "success" },
    development: { label: "Local development", tone: "warning" },
    test: { label: "Test", tone: "warning" },
  };
  function renderEnvironment(environment) {
    var env = ENVIRONMENTS[environment] || ENVIRONMENTS.development;
    var chip = document.querySelector("[data-env]");
    if (chip) {
      chip.textContent = env.label;
      chip.className = "badge badge--" + env.tone + " topbar__env";
      chip.hidden = false;
    }
    var footer = document.querySelector("[data-env-footer]");
    if (footer) {
      footer.textContent = env.label;
      footer.setAttribute("data-env-footer", environment === "production" ? "live" : "local");
      footer.hidden = false;
    }
  }

  // ---- Dark / light theme button in the top bar, next to the bell (the user menu keeps its option too).
  function renderThemeButton() {
    var bell = document.querySelector(".bell");
    var host = bell || document.querySelector("[data-user]");
    if (!host || !global.ItsTheme || document.querySelector("[data-theme-button]")) return;
    var button = el("button", { type: "button", className: "btn btn--ghost btn--icon theme-button", "data-theme-button": "" });
    function refresh() {
      var dark = global.ItsTheme.get() === "dark";
      ui.clear(button).appendChild(ui.icon(dark ? "sun" : "moon"));
      var label = dark ? "Switch to light theme" : "Switch to dark theme";
      button.setAttribute("aria-label", label);
      button.title = label;
      button.setAttribute("aria-pressed", dark ? "true" : "false");
    }
    button.addEventListener("click", function () { global.ItsTheme.set(global.ItsTheme.get() === "dark" ? "light" : "dark"); });
    global.addEventListener("its:theme", refresh);
    refresh();
    host.parentNode.insertBefore(button, host);
  }

  // ---- Bin Quraya logo in the far right corner of the top bar, after the user badge: white version in dark mode, black in light mode.
  function renderBrand() {
    var host = document.querySelector("[data-user]");
    if (!host || document.querySelector("[data-topbar-brand]")) return;
    var img = function (v) {
      return el("img", { className: "topbar__brand-img topbar__brand-img--" + v, src: "/shared/img/brand/binquraya-" + v + ".png", alt: v === "white" ? "Bin Quraya" : "", width: "173", height: "96" });
    };
    host.parentNode.insertBefore(el("div", { className: "topbar__brand", "data-topbar-brand": "" }, [img("white"), img("black")]), host.nextSibling);
  }

  // ---- Notification bell (top bar) and sidebar counts (Sprint 6).
  function renderBell() {
    var host = document.querySelector("[data-user]");
    if (!host || document.querySelector("[data-bell]")) return;
    var count = el("span", { className: "bell__count", hidden: true });
    var button = el("button", { type: "button", className: "btn btn--ghost btn--icon bell__button", "aria-label": "Notifications", "aria-haspopup": "true", "aria-expanded": "false", "aria-controls": "bell-panel", "data-bell": "" }, [ui.icon("bell"), count]);
    var list = el("div", { className: "bell__list" });
    var markAll = el("button", { type: "button", className: "btn btn--ghost btn--small", text: "Mark all as read" });
    var panel = el("div", { className: "bell__panel", id: "bell-panel", hidden: true }, [el("div", { className: "bell__head" }, [el("strong", { text: "Notifications" }), markAll]), list]);
    host.parentNode.insertBefore(el("div", { className: "bell" }, [button, panel]), host);

    function show(data) {
      count.hidden = !data.unread;
      count.textContent = data.unread > 99 ? "99+" : String(data.unread);
      button.setAttribute("aria-label", data.unread ? "Notifications, " + data.unread + " unread" : "Notifications");
      markAll.hidden = !data.unread;
      ui.clear(list);
      if (!data.items.length) list.appendChild(el("p", { className: "bell__empty", text: "No notifications." }));
      data.items.forEach(function (n) {
        var item = el(n.link ? "a" : "div", { className: "bell__item" + (n.read ? "" : " bell__item--unread"), href: n.link || null, "data-notification": n.type }, [
          el("span", { className: "bell__title", text: n.title }),
          n.body ? el("span", { className: "bell__body", text: n.body }) : null,
          el("span", { className: "bell__time", text: ui.relativeTime(n.createdAt) }),
        ]);
        item.addEventListener("click", function (e) {
          if (n.read) return;
          e.preventDefault();
          global.ItsApi.post("/api/admin/notifications/read", { id: n.id }).catch(function () {}).then(function () {
            if (n.link) global.location.href = n.link;
            else load();
          });
        });
        list.appendChild(item);
      });
    }
    function load() { global.ItsApi.get("/api/admin/notifications").then(show).catch(function () {}); }
    function setOpen(open) {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) load();
    }
    button.addEventListener("click", function (e) { e.stopPropagation(); setOpen(panel.hidden); });
    markAll.addEventListener("click", function (e) {
      e.stopPropagation();
      global.ItsApi.post("/api/admin/notifications/read", {}).then(show).catch(function () {});
    });
    document.addEventListener("click", function (e) { if (!panel.hidden && !panel.contains(e.target) && e.target !== button) setOpen(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
    load();
    setInterval(load, 120000);
  }

  function loadNavCounts() {
    global.ItsApi.get("/api/admin/dashboard/counts").then(function (counts) {
      Object.keys(counts).forEach(function (id) {
        var link = document.querySelector('[data-nav-id="' + id + '"]');
        if (!link) return;
        var old = link.querySelector(".nav__count");
        if (old) old.remove();
        if (counts[id]) link.appendChild(el("span", { className: "nav__count", text: counts[id] > 999 ? "999+" : String(counts[id]) }));
      });
    }).catch(function () {});
  }

  /**
   * Session started / Session ended (Audit Log): the platform open in this browser tab.
   * The tab keeps its session id in sessionStorage (same tab = same session across pages
   * and reloads, a new tab = a new session), signals every minute while open and says when
   * a page closes. A duplicated tab inherits the id: it asks the other tabs first and starts
   * its own session when another tab answers.
   */
  function startPresence() {
    var KEY = "its.tabSession";
    var id = null;
    try { id = global.sessionStorage.getItem(KEY); } catch (e) { id = null; }
    var tabToken = Math.random().toString(36).slice(2);
    var channel = typeof global.BroadcastChannel === "function" ? new global.BroadcastChannel("its-presence") : null;
    if (channel) {
      channel.onmessage = function (e) {
        var m = e.data || {};
        if (m.ask && id && m.ask === id && m.from !== tabToken) channel.postMessage({ taken: id, to: m.from });
        if (m.taken && m.to === tabToken && m.taken === id) id = null; // another open tab has this session
      };
    }
    function signal() {
      global.ItsApi.post("/api/admin/presence", { sessionId: id, page: global.location.pathname })
        .then(function (r) {
          if (!r || !r.sessionId) return;
          id = r.sessionId;
          try { global.sessionStorage.setItem(KEY, id); } catch (e) { /* private mode: one session per page */ }
        })
        .catch(function () {});
    }
    function begin() {
      signal();
      setInterval(signal, 60000);
    }
    if (channel && id) {
      channel.postMessage({ ask: id, from: tabToken });
      setTimeout(begin, 250);
    } else {
      begin();
    }
    global.addEventListener("pagehide", function () {
      if (!id || !global.navigator.sendBeacon) return;
      global.navigator.sendBeacon("/api/admin/presence/leave", new Blob([JSON.stringify({ sessionId: id })], { type: "application/json" }));
    });
    // Back/forward cache: the page comes back without loading again.
    global.addEventListener("pageshow", function (e) { if (e.persisted) signal(); });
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
    if (page === "home" && (principal.roles || []).indexOf("system_administrator") === -1) {
      return void global.location.replace(landingPage(principal));
    }
    startPresence();
    renderNav(nav, page, principal);
    nav.querySelectorAll(".nav__item").forEach(function (a) {
      var name = a.querySelector(".nav__label");
      if (name && !a.title) a.title = name.textContent;
    });
    renderBreadcrumb(page);
    renderEnvironment(principal.environment);
    renderUserMenu(principal);
    renderBell();
    renderThemeButton();
    renderBrand();
    loadNavCounts();
    global.ItsRefreshNavCounts = loadNavCounts;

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
    // Every page script has now attached its handlers (they run during the event above).
    document.documentElement.setAttribute("data-app-ready", "");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window, document);
