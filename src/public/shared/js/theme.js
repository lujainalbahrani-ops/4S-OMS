/* Applies the saved light/dark theme before the page paints (loaded in <head>).
   Dark is the default (3 Dec 2026); a user who switches to light keeps light. The choice is
   stored in this browser only (localStorage "its-theme"). */
(function (root) {
  "use strict";
  var theme = "dark";
  try {
    theme = root.localStorage.getItem("its-theme") === "light" ? "light" : "dark";
  } catch (e) {
    /* storage unavailable: keep the default (dark) */
  }
  root.document.documentElement.setAttribute("data-theme", theme);
  // Desktop sidebar: expanded or collapsed to icons (localStorage "its-sidebar").
  try {
    if (root.localStorage.getItem("its-sidebar") === "collapsed") root.document.documentElement.setAttribute("data-sidebar", "collapsed");
  } catch (e) {
    /* ignore */
  }
  root.ItsTheme = {
    get: function () {
      return root.document.documentElement.getAttribute("data-theme") || "dark";
    },
    set: function (value) {
      var v = value === "dark" ? "dark" : "light";
      root.document.documentElement.setAttribute("data-theme", v);
      try {
        root.localStorage.setItem("its-theme", v);
      } catch (e) {
        /* ignore */
      }
      // Lets every theme control on the page (top-bar button, user menu) show the new state.
      root.dispatchEvent(new root.CustomEvent("its:theme", { detail: v }));
    },
  };
})(window);
