"use strict";

/**
 * Sprint 0: only the "who am I" endpoint exists, so the admin shell can tell
 * whether a session is present. Login/logout arrive in Sprint 1 together with
 * the users/roles tables. No default or seeded credentials exist.
 */
module.exports = {
  me(req, res) {
    const { userId, displayName, roles, permissions } = req.principal;
    res.json({ success: true, data: { userId, displayName, roles, permissions } });
  },
};
