/* Users & Roles page. Requires users.manage (checked by the server). */
(function (global, document) {
  "use strict";

  var ui = global.ItsUi;
  var el = ui.el;
  var state = { users: [], roles: [], permissions: [], tab: "users", me: null };

  function statusBadges(u) {
    var out = [];
    out.push(u.isActive ? ui.badge("Active", "success") : ui.badge("Inactive", "neutral"));
    if (u.lockedUntil) out.push(ui.badge("Locked", "danger"));
    if (u.mustChangePassword) out.push(ui.badge("Must change password", "warning"));
    return el("span", { className: "badge-row" }, out);
  }

  function showTemporaryPassword(title, email, password) {
    var code = el("code", { className: "temp-password", text: password });
    var copy = ui.iconButton("copy", "Copy", "btn btn--secondary", function () {
      if (global.navigator.clipboard) global.navigator.clipboard.writeText(password).then(function () { ui.toast("Copied to the clipboard"); });
    });
    var d = ui.openDialog({ title: title, icon: "key-round", cancelLabel: "Done" });
    d.body.appendChild(el("p", { text: "Give this temporary password to " + email + " privately. It is shown only once; they must change it when they first sign in." }));
    d.body.appendChild(el("div", { className: "temp-password-row" }, [code, copy]));
  }

  function roleOptions(selectedIds) {
    return ui.checkboxList(
      state.roles.map(function (r) { return { value: r.id, label: r.name, hint: r.description }; }),
      selectedIds
    );
  }

  function permissionOptions(selected, forRole) {
    return ui.checkboxList(
      state.permissions.map(function (p) {
        return { value: p.code, label: p.code, hint: p.description + (p.systemAdminOnly ? " — System Administrator only" : ""), disabled: p.systemAdminOnly };
      }),
      selected,
      { name: forRole ? "role-permissions" : "extra-permissions" }
    );
  }

  function openUserDialog(user) {
    var isNew = !user;
    var email = el("input", { className: "input", type: "email", maxlength: "254", value: user ? user.email : "", disabled: !isNew, required: true, placeholder: "name@binquraya.com" });
    var name = el("input", { className: "input", type: "text", maxlength: "100", value: user ? user.displayName : "", required: true });
    var active = el("input", { type: "checkbox", checked: user ? user.isActive : true });
    var roles = roleOptions(user ? user.roles.map(function (r) { return r.id; }) : []);
    var extras = permissionOptions(user ? user.extraPermissions : [], false);

    var d = ui.openDialog({
      title: isNew ? "Add user" : "Edit " + user.displayName,
      icon: isNew ? "user-plus" : "user-cog",
      submitLabel: isNew ? "Create user" : "Save changes",
      onSubmit: async function () {
        var body = { displayName: name.value, roleIds: roles.values(), extraPermissions: extras.values() };
        if (!body.roleIds.length) throw { message: "Choose at least one role." };
        if (isNew) {
          body.email = email.value;
          var created = await global.ItsApi.post("/api/admin/users", body);
          await load();
          showTemporaryPassword("User created", created.user.email, created.temporaryPassword);
        } else {
          body.isActive = active.checked;
          await global.ItsApi.patch("/api/admin/users/" + user.id, body);
          await load();
          ui.toast("Changes saved");
        }
      },
    });
    d.body.appendChild(ui.field("Email", email, isNew ? "Used to sign in. Cannot be changed later." : null));
    d.body.appendChild(ui.field("Name", name));
    if (!isNew) d.body.appendChild(el("label", { className: "toggle" }, [active, el("span", { text: "Active — can sign in" })]));
    d.body.appendChild(el("h3", { className: "dialog__section", text: "Roles" }));
    d.body.appendChild(roles);
    d.body.appendChild(el("details", { className: "dialog__details" }, [
      el("summary", { text: "Extra permissions for this user only (optional)" }),
      extras,
    ]));
    if (isNew) d.body.appendChild(el("p", { className: "field__hint", text: "A temporary password is created and shown once after saving." }));
  }

  async function resetPassword(user) {
    var d = ui.openDialog({
      title: "Reset password",
      icon: "key-round",
      submitLabel: "Reset password",
      onSubmit: async function () {
        var res = await global.ItsApi.post("/api/admin/users/" + user.id + "/reset-password", {});
        await load();
        showTemporaryPassword("Password reset", res.user.email, res.temporaryPassword);
      },
    });
    d.body.appendChild(el("p", { text: "Create a new temporary password for " + user.displayName + "? They are signed out everywhere and must choose a new password at the next sign-in. A locked account is unlocked." }));
  }

  function openRoleDialog(role) {
    var isNew = !role;
    var code = el("input", { className: "input mono", type: "text", maxlength: "50", value: role ? role.code : "", disabled: !isNew, required: true, placeholder: "e.g. inventory_officer" });
    var name = el("input", { className: "input", type: "text", maxlength: "100", value: role ? role.name : "", required: true });
    var description = el("textarea", { className: "input", maxlength: "500", rows: "2" });
    description.value = role ? role.description : "";
    var perms = permissionOptions(role ? role.permissions : [], true);
    var d = ui.openDialog({
      title: isNew ? "Add role" : "Edit role · " + role.name,
      icon: "shield",
      submitLabel: isNew ? "Create role" : "Save changes",
      onSubmit: async function () {
        var body = { name: name.value, description: description.value, permissions: perms.values() };
        if (isNew) {
          body.code = code.value;
          await global.ItsApi.post("/api/admin/roles", body);
        } else {
          await global.ItsApi.patch("/api/admin/roles/" + role.id, body);
        }
        await load();
        ui.toast(isNew ? "Role created" : "Changes saved");
      },
    });
    d.body.appendChild(ui.field("Code", code, isNew ? "Lowercase letters, digits and _. Cannot be changed later." : null));
    d.body.appendChild(ui.field("Name", name));
    d.body.appendChild(ui.field("Description", description));
    d.body.appendChild(el("h3", { className: "dialog__section", text: "Permissions" }));
    d.body.appendChild(perms);
  }

  async function deleteRole(role) {
    var d = ui.openDialog({
      title: "Delete role",
      icon: "trash-2",
      submitLabel: "Delete role",
      onSubmit: async function () {
        await global.ItsApi.del("/api/admin/roles/" + role.id);
        await load();
        ui.toast("Role deleted");
      },
    });
    d.body.appendChild(el("p", { text: "Delete the role “" + role.name + "”? This cannot be undone." }));
  }

  function renderStats() {
    var box = ui.clear(document.querySelector("[data-stats]"));
    var active = state.users.filter(function (u) { return u.isActive; }).length;
    var pending = state.users.filter(function (u) { return u.mustChangePassword; }).length;
    box.appendChild(ui.stat("users", state.users.length, "Users"));
    box.appendChild(ui.stat("circle-check", active, "Active", "green"));
    box.appendChild(ui.stat("key-round", pending, "Waiting to set a password", "amber"));
    box.appendChild(ui.stat("shield", state.roles.length, "Roles (user types)", "slate"));
  }

  function renderUsers() {
    var body = ui.clear(document.querySelector("[data-users-body]"));
    if (!state.users.length) return body.appendChild(ui.emptyState("users", "No users yet.", 5));
    state.users.forEach(function (u) {
      var isMe = state.me && u.id === state.me.userId;
      body.appendChild(el("tr", { "data-user-row": u.email }, [
        el("td", {}, [el("div", { className: "person" }, [
          ui.avatar(u.displayName),
          el("div", {}, [
            el("div", { className: "person__name" }, [u.displayName, isMe ? el("span", { className: "you", text: "You" }) : null]),
            el("div", { className: "person__meta mono", text: u.email }),
          ]),
        ])]),
        el("td", {}, [el("span", { className: "chip-row" }, u.roles.map(function (r) { return el("span", { className: "chip" }, [ui.icon("shield"), r.name]); })
          .concat(u.extraPermissions.length ? [el("span", { className: "chip", text: "+" + u.extraPermissions.length + " extra" })] : []))]),
        el("td", {}, [statusBadges(u)]),
        el("td", { className: "nowrap", title: ui.formatDateTime(u.lastLoginAt), text: ui.relativeTime(u.lastLoginAt) }),
        el("td", {}, [el("div", { className: "row-actions" }, [
          ui.iconButton("pencil", "Edit", "btn btn--secondary btn--small", function () { openUserDialog(u); }),
          ui.iconButton("key-round", "Reset password", "btn btn--ghost btn--small", function () { resetPassword(u); }),
        ])]),
      ]));
    });
  }

  function renderRoles() {
    var body = ui.clear(document.querySelector("[data-roles-body]"));
    state.roles.forEach(function (r) {
      var isAdminRole = r.code === "system_administrator";
      body.appendChild(el("tr", { "data-role-row": r.code }, [
        el("td", {}, [el("div", { className: "person" }, [
          el("span", { className: "stat__icon" + (r.isSystem ? "" : " stat__icon--slate") }, [ui.icon(isAdminRole ? "shield-check" : "shield")]),
          el("div", {}, [
            el("div", { className: "person__name" }, [r.name, r.isSystem ? el("span", { className: "you", text: "Built-in" }) : null]),
            el("div", { className: "person__meta mono", text: r.code }),
          ]),
        ])]),
        el("td", { className: "muted", text: r.description || "–" }),
        el("td", {}, [el("span", { className: "chip", text: isAdminRole ? "All permissions" : r.permissions.length + " permissions" })]),
        el("td", { className: "num", text: String(r.userCount) }),
        el("td", {}, [el("div", { className: "row-actions" }, [
          isAdminRole ? el("span", { className: "muted small", text: "Always has every permission" }) :
            ui.iconButton("pencil", "Edit", "btn btn--secondary btn--small", function () { openRoleDialog(r); }),
          !r.isSystem ? ui.iconButton("trash-2", "Delete", "btn btn--ghost btn--small", function () { deleteRole(r); }) : null,
        ])]),
      ]));
    });
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll("[data-tab]").forEach(function (b) { b.setAttribute("aria-selected", b.getAttribute("data-tab") === tab ? "true" : "false"); });
    document.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== tab; });
    document.querySelector("[data-add-label]").textContent = tab === "users" ? "Add user" : "Add role";
  }

  async function load() {
    var results = await Promise.all([
      global.ItsApi.get("/api/admin/users"),
      global.ItsApi.get("/api/admin/roles"),
      global.ItsApi.get("/api/admin/roles/permissions"),
    ]);
    state.users = results[0];
    state.roles = results[1];
    state.permissions = results[2];
    renderStats();
    renderUsers();
    renderRoles();
  }

  global.addEventListener("its:ready", function (e) {
    state.me = e.detail;
    document.querySelectorAll("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { setTab(b.getAttribute("data-tab")); });
    });
    document.querySelector("[data-add]").addEventListener("click", function () {
      if (state.tab === "users") openUserDialog(null);
      else openRoleDialog(null);
    });
    setTab("users");
    load().catch(function (err) { ui.toast(ui.errorText(err), "danger"); });
  });
})(window, document);
