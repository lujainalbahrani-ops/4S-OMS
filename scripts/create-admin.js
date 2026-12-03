#!/usr/bin/env node
"use strict";

/**
 * Create a System Administrator account in the configured database.
 *
 *   npm run admin:create -- --email you@company.com --name "Your Name"
 *
 * Run it yourself in a terminal: the password is typed twice with hidden input.
 * It is never accepted on the command line, from a file or from an environment
 * variable, so it cannot end up in shell history, logs or the repository.
 * There are no default or seeded accounts in this application.
 *
 * Hosted production database (e.g. Replit, whose published app has its own database):
 *   npm run admin:create -- --email you@company.com --name "Your Name" --ask-database-url
 * asks for that database's connection address with hidden input too (used for this run only,
 * never stored or printed), and connects in production mode.
 */

const { getConfig } = require("../src/config/env");
const db = require("../src/config/db");
const migrator = require("../src/db/migrator");
const { hashPassword, checkPasswordPolicy } = require("../src/auth/password");
const audit = require("../src/services/audit.service");
const { ROLES } = require("../src/auth/permissions");

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--email") out.email = argv[++i];
    else if (argv[i] === "--name") out.name = argv[++i];
    else if (argv[i] === "--ask-database-url") out.askDatabaseUrl = true;
    else if (argv[i] === "--help" || argv[i] === "-h") out.help = true;
  }
  return out;
}

/** Read a line from the terminal without echoing it. */
function askHidden(prompt) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          return reject(new Error("Cancelled"));
        }
        if (ch === "\u0008" || ch === "\u007f") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const usage = 'Usage: npm run admin:create -- --email you@company.com --name "Your Name" [--ask-database-url]';
  if (args.help) return console.log(usage);
  if (!args.email || !args.name) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const email = String(args.email).trim().toLowerCase();
  const name = String(args.name).trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) throw new Error("That email address is not valid.");
  if (!name || name.length > 100) throw new Error("The name must be 1 to 100 characters.");
  if (!process.stdin.isTTY) throw new Error("Run this in an interactive terminal: the password must be typed, not piped.");

  if (args.askDatabaseUrl) {
    const url = (await askHidden("Production database address (DATABASE_URL, hidden): ")).trim();
    if (!/^postgres(ql)?:\/\//i.test(url)) throw new Error("That is not a postgres:// connection address.");
    process.env.DATABASE_URL = url;
    process.env.NODE_ENV = "production";
    // Production settings are checked on start; this command does not use sessions, so a throw-away
    // secret is enough when the shell has none.
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) process.env.SESSION_SECRET = require("node:crypto").randomBytes(48).toString("hex");
  }

  const config = getConfig();
  if (!config.db.configured) throw new Error("DATABASE_URL is not set (see LOCAL_DEVELOPMENT_SETUP.md).");
  const st = await migrator.status({ pool: db.getPool(), migrationsDir: config.paths.migrationsDir });
  if (st.pending.length || st.mismatched.length) throw new Error("The database is not up to date. Run: npm run db:migrate");

  const existing = await db.query("SELECT 1 FROM users WHERE email = $1", [email]);
  if (existing.rows.length) throw new Error(`A user with the email ${email} already exists.`);

  console.log(`Creating System Administrator "${name}" <${email}> in database "${config.db.name}".`);
  console.log(`Password rules: ${config.auth.passwordMinLength} to 128 characters. Typing is hidden.`);
  const pw1 = await askHidden("Password: ");
  checkPasswordPolicy(pw1);
  const pw2 = await askHidden("Repeat password: ");
  if (pw1 !== pw2) throw new Error("The two passwords do not match. Nothing was created.");
  const hash = await hashPassword(pw1);

  const user = await db.withTransaction(async (c) => {
    const { rows } = await c.query(
      "INSERT INTO users (email, display_name, password_hash, must_change_password) VALUES ($1, $2, $3, false) RETURNING id",
      [email, name, hash]
    );
    const id = rows[0].id;
    await c.query("INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE code = $2", [id, ROLES.SYSTEM_ADMINISTRATOR]);
    await audit.record(c, {
      actor: { userId: null, label: "admin:create (local command line)" },
      action: "user.created",
      entityType: "user",
      entityId: id,
      entityLabel: email,
      after: { email, displayName: name, isActive: true, roles: [ROLES.SYSTEM_ADMINISTRATOR], extraPermissions: [] },
    });
    return { id };
  });
  console.log(`Done. System Administrator created (id ${user.id}). Sign in at /admin/login.html`);
}

main()
  .catch((err) => {
    console.error(`FAILED - ${err.details ? err.details.map((d) => d.message).join("; ") : err.message}`);
    process.exitCode = 1;
  })
  .finally(() => db.closePool());
