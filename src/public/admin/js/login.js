/* Sign-in page, also used for changing the password (forced after a temporary
   password, or from the user menu with ?change=1). */
(function (global, document) {
  "use strict";

  var params = new URLSearchParams(global.location.search);
  var loginForm = document.querySelector("[data-login-form]");
  var changeForm = document.querySelector("[data-change-form]");

  /** First page after sign-in: Home for System Administrators, the Dashboard for everyone else
      (same rule as ItsLandingPage in shell.js), unless the sign-in page was opened for another page. */
  function landing(principal) {
    var p = principal || {};
    if ((p.roles || []).indexOf("system_administrator") !== -1) return "/admin/";
    return (p.permissions || []).indexOf("dashboard.view") !== -1 ? "/admin/dashboard.html" : "/admin/";
  }

  function safeNext(principal) {
    var asked = params.get("next");
    var next = asked && asked !== "/admin/" ? asked : landing(principal);
    // Only same-site admin paths; never an external URL.
    if (!/^\/admin\/[A-Za-z0-9_\-./?=&%]*$/.test(next) || next.indexOf("//") !== -1 || next.indexOf("login.html") !== -1) return "/admin/";
    return next;
  }

  function showError(node, err) {
    var msg = err && err.errors && err.errors.length ? err.errors.map(function (e) { return e.message; }).join(" · ") : (err && err.message) || "Something went wrong.";
    if (err && err.status === 429) msg = "Too many sign-in attempts. Wait a few minutes and try again.";
    node.textContent = msg;
    node.hidden = false;
  }

  function showChange(forced) {
    loginForm.hidden = true;
    changeForm.hidden = false;
    document.title = "Change password · 4S-OMS";
    document.querySelector("[data-change-intro]").textContent = forced
      ? "You signed in with a temporary password. Choose your own password to continue."
      : "Choose a new password.";
    document.querySelector("[data-change-cancel]").hidden = forced;
    changeForm.querySelector('[name="currentPassword"]').focus();
  }

  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var error = document.querySelector("[data-login-error]");
    error.hidden = true;
    var button = loginForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      var principal = await global.ItsApi.post("/api/auth/login", {
        email: loginForm.email.value,
        password: loginForm.password.value,
        remember: loginForm.remember.checked,
      });
      loginForm.password.value = "";
      if (principal.mustChangePassword) return showChange(true);
      global.location.href = safeNext(principal);
    } catch (err) {
      loginForm.password.value = "";
      showError(error, err);
    } finally {
      button.disabled = false;
    }
  });

  changeForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    var error = document.querySelector("[data-change-error]");
    error.hidden = true;
    if (changeForm.newPassword.value !== changeForm.repeatPassword.value) {
      error.textContent = "The two new passwords do not match.";
      error.hidden = false;
      return;
    }
    var button = changeForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
      var updated = await global.ItsApi.post("/api/auth/password", {
        currentPassword: changeForm.currentPassword.value,
        newPassword: changeForm.newPassword.value,
      });
      global.location.href = safeNext(updated);
    } catch (err) {
      if (err.status === 401) {
        changeForm.hidden = true;
        loginForm.hidden = false;
        return;
      }
      showError(error, err);
    } finally {
      button.disabled = false;
    }
  });

  var signedIn = null; // the signed-in user, when the page opened for a password change
  document.querySelector("[data-change-cancel]").addEventListener("click", function () {
    global.location.href = safeNext(signedIn);
  });

  async function init() {
    var me = null;
    try {
      me = await global.ItsApi.get("/api/auth/me");
    } catch (err) {
      me = null;
    }
    signedIn = me;
    if (me && (me.mustChangePassword || params.get("change") === "1")) return showChange(Boolean(me.mustChangePassword));
    if (me) return void (global.location.href = safeNext(me));
    loginForm.email.focus();
  }

  init();
})(window, document);
