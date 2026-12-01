"use strict";

const authService = require("../services/auth.service");

/**
 * Sign-in, sign-out, "who am I" and own-password change for Operators and
 * System Administrators. The session holds only the user id; the session id
 * is regenerated at sign-in (prevents session fixation).
 */

function publicPrincipal(p) {
  return {
    userId: p.userId,
    email: p.email,
    displayName: p.displayName,
    roles: p.roles,
    permissions: p.permissions,
    mustChangePassword: Boolean(p.mustChangePassword),
  };
}

function regenerate(req) {
  return new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
}

function save(req) {
  return new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}

module.exports = {
  me(req, res) {
    res.json({ success: true, data: publicPrincipal(req.principal) });
  },

  async login(req, res) {
    const principal = await authService.login({ ...req.body, requestId: req.id });
    await regenerate(req);
    req.session.userId = principal.userId;
    await save(req);
    res.json({ success: true, data: publicPrincipal(principal) });
  },

  async logout(req, res) {
    if (req.session) {
      await new Promise((resolve) => req.session.destroy(() => resolve()));
    }
    res.clearCookie(req.app.locals.sessionCookieName || "its.sid", { path: "/" });
    res.json({ success: true, data: { signedOut: true } });
  },

  async changePassword(req, res) {
    const principal = await authService.changeOwnPassword(req.principal, { ...req.body, requestId: req.id });
    res.json({ success: true, data: publicPrincipal(principal) });
  },
};
