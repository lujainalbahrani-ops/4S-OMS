"use strict";
/* Chapters shared by the desktop manuals. Every builder takes the reader's own capabilities (can.*) and writes ONLY
   about what that reader sees and does. Nothing here names another user type or compares access. */

module.exports = (L, R) => {
  const { figure, steps, card, fields, dots, chip, ui, chain } = L;
  const can = R.can;
  const P = (o) => o; // page helper (readability)

  /* ---------------- front matter ---------------- */
  const about = () => P({
    chTag: "INTRO", crumb: "About this manual", kicker: "Before you start", title: "About this manual",
    lede: R.aboutLede,
    body: () => `<div class="cols w3"><div>
      <h3>How this manual is organised</h3>
      <p>${R.aboutOrg}</p>
      <h3>Conventions</h3>
      <table class="ft wide"><tr><th>You see</th><th>It means</th></tr>
        <tr><td>${ui("Save changes")}</td><td>A button, tab or menu item, written exactly as it appears on screen.</td></tr>
        <tr><td><span class="steps"><span class="k m" style="display:inline-grid">1</span></span></td><td>A numbered marker beside a screenshot. The step with the same number explains it.</td></tr>
        <tr><td>${chip("Approved", "green")} ${chip("Waiting", "amber")}</td><td>A status badge, coloured as in the application.</td></tr>
        <tr><td><b>Bold text</b></td><td>The name of a field, column or screen.</td></tr>
        <tr><td><span style="color:var(--rec)">*</span></td><td>A required field. The form cannot be saved without it.</td></tr>
      </table>
    </div><div>
      ${card("note", "The screenshots", "<p>Every screenshot was taken from 4S-OMS in its dark theme, using demonstration data. Names, numbers and assets in the pictures are examples, not real records. Because they come from a demonstration copy, the small badge in the top bar reads <b>Test</b>; on the 4S-OMS you use every day it reads <b>Live</b>.</p>")}
      ${card("tip", "Dark or light", "<p>4S-OMS opens in the dark theme. You can switch to light at any time; everything works the same way. See Chapter 2.</p>")}
      ${card("warn", "Keep your password private", "<p>Never share your 4S-OMS password or sign in for someone else. Every change you make is recorded in the system's log under your name.</p>")}
    </div></div>`,
  });

  /* ---------------- 1. getting started ---------------- */
  const gettingStarted = () => ({
    title: "Getting started", osd: "SIGN IN", pos: "24% 34%",
    intro: "Sign in, keep your session safe, change your password and sign out. Everything you need on your first day.",
    pages: [
      P({ toc: "Sign in", kicker: "Getting started", title: "Sign in to 4S-OMS", lede: "4S-OMS runs in your web browser on a computer. Open the address you were given; the sign-in page appears.",
        body: (ctx) => `<div class="cols w3r"><div>${steps([
            { m: 1, t: "Type your work <b>Email</b>." },
            { m: 2, t: "Type your <b>Password</b>." },
            { m: 3, t: "On your own computer, you can tick <b>Remember me for 30 days on this device</b>.", sub: "Without it you stay signed in for 12 hours." },
            { m: 4, t: `Select ${ui("Sign in")}. ${R.landingText}` },
          ])}
          ${card("caution", "If sign-in fails", `<p>The page always shows the same message: <i>“Sign-in failed. Check your email and password, or try again later.”</i> After <b>5 wrong passwords</b> in a row the account is locked for <b>15 minutes</b>, even with the right password. Wait, then try again carefully.</p>`)}
          </div><div>${figure(ctx, { shot: "login", title: "Sign in · 4S-OMS", width: 106, caption: "The sign-in page", marks: [{ key: "email" }, { key: "password" }, { key: "remember" }, { key: "submit" }] })}
          ${card("tip", "Shared computers", "<p>Do not tick <b>Remember me</b> on a shared or public computer, and always sign out when you leave it.</p>")}</div></div>` }),
      P({ toc: "Change your password", kicker: "Getting started", title: "Change your password", lede: "You can change your password whenever you like, from the user menu in the top-right corner.",
        body: (ctx) => `<div class="cols"><div>${figure(ctx, { shot: "change-password", title: "Change your password", width: 87, caption: "Change your password", marks: [{ key: "current" }, { key: "new" }, { key: "repeat" }, { key: "save" }] })}</div><div>${steps([
            "Open the user menu (your name, top right) and select <b>Change password</b>.",
            { m: 1, t: "Type your <b>Current or temporary password</b>." },
            { m: 2, t: "Type the <b>New password</b>." },
            { m: 3, t: "Type it again in <b>Repeat new password</b>." },
            { m: 4, t: `Select ${ui("Save new password")}. You return to the page you were on.` },
          ])}
          ${card("note", "Messages you may see", `<p><i>“The two new passwords do not match.”</i>: retype the new password in both boxes.<br><i>“Current password is not correct”</i>: check the first box.</p>`)}
          ${card("note", "Temporary passwords", "<p>If you were given a temporary password, 4S-OMS may ask you to choose your own before you continue. The <b>Cancel</b> button is then hidden.</p>")}
          </div></div>` }),
      P({ toc: "Sign out and sessions", kicker: "Getting started", title: "Sign out and stay secure", lede: "Your session ends when you sign out, after 12 hours, or after 30 days if you chose Remember me.",
        body: (ctx) => `<div class="cols w3"><div>${figure(ctx, { shot: "usermenu", title: "User menu", width: 104, caption: "The user menu", marks: [{ key: "identity" }, { key: "theme" }, { key: "change" }, { key: "signout" }] })}</div><div>${steps([
            { m: 1, t: "Your name, email and role." },
            { m: 2, t: "Switch between the dark and light theme." },
            { m: 3, t: "Change password." },
            { m: 4, t: `${ui("Sign out")} ends your session in this browser.` },
          ])}${card("tip", "Good habits", dots(["Sign out when you leave a shared computer.", "Lock your screen when you step away.", "If you think someone knows your password, change it at once."]))}</div></div>` }),
    ],
  });

  /* ---------------- 2. your workspace ---------------- */
  const groupsText = R.navGroups.map((g) => `<tr><td>${g.name}</td><td>${g.items.join(", ")}</td></tr>`).join("");
  const workspace = () => ({
    title: "Your workspace", osd: "INTERFACE", art: "route",
    intro: "Every 4S-OMS page is built the same way: the sidebar on the left, the top bar above, and the page itself. Learn it once and every screen feels familiar.",
    pages: [
      P({ toc: "The main screen", kicker: "Your workspace", title: "The main screen at a glance", lede: "This is what you see after signing in. The parts marked here are the same on every page.",
        body: (ctx) => figure(ctx, { shot: "shell", title: "4S-OMS", tag: "OVERVIEW", caption: "The main screen", marks: [{ key: "sidebar" }, { key: "crumb" }, { key: "head" }, { key: "theme" }, { key: "bell" }, { key: "user" }, { key: "collapse" }] }) +
          `<div class="cols">${"<div>" + steps([
            { m: 1, t: "<b>Sidebar</b>: every page you use, grouped by subject." },
            { m: 2, t: "<b>Breadcrumb</b>: the section and page you are on." },
            { m: 3, t: "<b>Page header</b>: title, a short description and the page's main buttons." },
            { m: 4, t: "<b>Theme</b> button: dark or light." },
          ]) + "</div><div>" + steps([
            { m: 5, t: "<b>Notifications</b> bell, with the number of unread items." },
            { m: 6, t: "<b>User menu</b>: password, theme, sign out." },
            { m: 7, t: "<b>Collapse sidebar</b> to icons, for more room." },
          ]) + "</div>"}</div>` }),
      P({ toc: "Sidebar and counts", kicker: "Your workspace", title: "The sidebar", lede: "The sidebar lists the pages of your workspace. A small number beside a page shows work that is waiting there.",
        body: (ctx) => `<div class="cols lf"><div>${figure(ctx, { shot: "sidebar", title: "Sidebar", width: 62, maxH: 168, caption: "Your sidebar", bar: false, marks: R.sidebarMarks })}</div><div>
          <h3>Your pages</h3><table class="ft wide"><tr><th>Group</th><th>Pages</th></tr>${groupsText}</table>
          ${R.sidebarCounts ? `<h3>Counts</h3>${steps(R.sidebarCounts)}` : ""}
          ${card("tip", "More room", `<p>Select <b>Collapse sidebar</b> at the bottom of the sidebar to shrink it to icons. 4S-OMS remembers your choice in this browser.</p>`)}
          </div></div>` }),
      P({ toc: "Notifications", kicker: "Your workspace", title: "Notifications", lede: R.bellLede,
        body: (ctx) => { const ma = L.marksOf(ctx, "bell").includes("markall"); return `<div class="cols w3"><div>${figure(ctx, { shot: "bell", title: "Notifications", width: 100, caption: "The notifications panel", marks: ma ? [{ key: "bell" }, { key: "markall" }, { key: "item" }] : [{ key: "bell" }, { key: "item" }] })}</div><div>${steps([
            { m: 1, t: "Select the bell. The number shows unread notifications (up to <b>99+</b>)." },
            ma ? { m: 2, t: `${ui("Mark all as read")} clears the count.` } : { t: `When some are unread, ${ui("Mark all as read")} appears at the top and clears the count.` },
            { m: ma ? 3 : 2, t: "Select a notification to open the page it is about. It is marked as read." },
          ])}${R.bellTypes ? `<h3>What you are notified about</h3>${dots(R.bellTypes)}` : ""}${card("note", "Good to know", "<p>The list refreshes every two minutes and keeps notifications for 60 days. The bell shows the latest 30.</p>")}</div></div>`; } }),
      P({ toc: "Tables, search and filters", kicker: "Your workspace", title: "Tables, search and filters", lede: "Most pages show a list. They all work the same way.",
        body: () => `<div class="tiles t2">
          <div class="tile"><div class="ic">Search</div><b>Search box</b><p>Type part of a number or name. The list narrows as you type. Each page's search box says what it searches, for example <i>“IMEI or location”</i>.</p></div>
          <div class="tile"><div class="ic">Tabs</div><b>Tabs and status filters</b><p>Buttons above a list split it by type or status. Most show a count, so you can see at a glance how many items each holds.</p></div>
          <div class="tile"><div class="ic">Pages</div><b>Paging</b><p>Long lists are split into pages. Use <b>Previous</b> and <b>Next</b> under the list; <i>“Page 2 of 7”</i> shows where you are.</p></div>
          <div class="tile"><div class="ic">Links</div><b>Links between pages</b><p>Asset numbers, SIM numbers and dashboard tiles are often links. Select one to jump to the related record.</p></div>
        </div>
        ${R.excel ? `<h3>Excel files</h3><table class="ft wide"><tr><th>Button</th><th>What it does</th></tr>${R.excel.map((r) => `<tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join("")}</table>` : ""}
        <h3>Messages</h3>
        <div class="cols"><div>${card("tip", "Confirmation", "<p>A short message appears at the bottom of the screen when an action succeeds, then fades after a few seconds.</p>")}</div><div>${card("caution", "Errors", "<p>When something cannot be saved, a red message inside the dialog explains why. Correct it and try again; nothing is saved until the message is gone.</p>")}</div></div>` }),
    ],
  });

  return { about, gettingStarted, workspace, can, P };
};
