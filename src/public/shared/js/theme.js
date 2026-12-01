/* Applies the saved light/dark theme before the page paints (loaded in <head>).
   The choice is stored in this browser only (localStorage "its-theme"). */
(function (root) {
  "use strict";
  var theme = "light";
  try {
    theme = root.localStorage.getItem("its-theme") === "dark" ? "dark" : "light";
  } catch (e) {
    /* storage unavailable: keep light */
  }
  root.document.documentElement.setAttribute("data-theme", theme);
  root.ItsTheme = {
    get: function () {
      return root.document.documentElement.getAttribute("data-theme") || "light";
    },
    set: function (value) {
      var v = value === "dark" ? "dark" : "light";
      root.document.documentElement.setAttribute("data-theme", v);
      try {
        root.localStorage.setItem("its-theme", v);
      } catch (e) {
        /* ignore */
      }
    },
  };
})(window);
