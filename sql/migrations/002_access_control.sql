-- 002_access_control.sql
-- Sprint 1 (security part) - Data Model v0.3 section 4.
--
-- Users, roles, permissions (per role and per user), the Technician List,
-- the append-only audit log and application settings. Seeds the permission
-- catalogue (must match src/auth/permissions.js) and the two built-in roles
-- confirmed so far: System Administrator and Operator (CR-7). Other user
-- types become new rows in "roles" later; no code change is needed.
--
-- No user accounts are created here. The first System Administrator is
-- created locally with:  npm run admin:create
BEGIN;

-- ---------------------------------------------------------------- permissions
CREATE TABLE permissions (
  code                  text        PRIMARY KEY CHECK (code ~ '^[a-z]+(\.[a-z_]+)+$'),
  description           text        NOT NULL,
  system_admin_only     boolean     NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE permissions IS 'Permission catalogue used by the route guards (src/auth/permissions.js).';
COMMENT ON COLUMN permissions.system_admin_only IS 'Can never be given to another role or as a per-user grant.';

-- ---------------------------------------------------------------------- roles
CREATE TABLE roles (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  name        text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  description text        NOT NULL DEFAULT '',
  is_system   boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX roles_name_lower_uq ON roles (lower(name));
COMMENT ON TABLE roles IS 'User types. Built-in roles (is_system) cannot be deleted.';

CREATE TABLE role_permissions (
  role_id         uuid NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
  permission_code text NOT NULL REFERENCES permissions (code),
  PRIMARY KEY (role_id, permission_code)
);

-- ---------------------------------------------------------------------- users
CREATE TABLE users (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  email                 text        NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND length(email) <= 254),
  display_name          text        NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 100),
  password_hash         text        NOT NULL CHECK (password_hash ~ '^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$'),
  is_active             boolean     NOT NULL DEFAULT true,
  must_change_password  boolean     NOT NULL DEFAULT false,
  failed_login_count    integer     NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until          timestamptz,
  last_login_at         timestamptz,
  password_changed_at   timestamptz NOT NULL DEFAULT now(),
  created_by_user_id    uuid        REFERENCES users (id),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (email);
COMMENT ON TABLE users IS 'People who sign in to the admin application. Technicians are not users.';

CREATE TABLE user_roles (
  user_id            uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role_id            uuid        NOT NULL REFERENCES roles (id),
  granted_by_user_id uuid        REFERENCES users (id),
  granted_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);
CREATE INDEX user_roles_role_idx ON user_roles (role_id);

CREATE TABLE user_permissions (
  user_id            uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  permission_code    text        NOT NULL REFERENCES permissions (code),
  granted_by_user_id uuid        REFERENCES users (id),
  granted_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_code)
);
COMMENT ON TABLE user_permissions IS 'Extra rights for one user ("only if granted" in the specification).';

-- ---------------------------------------------------------------- technicians
CREATE TABLE technicians (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name text        NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 100),
  is_active    boolean     NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX technicians_name_lower_uq ON technicians (lower(btrim(display_name)));
COMMENT ON TABLE technicians IS 'Technician List for the no-login technician form. employee_id is added with employees (Sprint 1, master data).';

-- ----------------------------------------------------------------- audit_logs
CREATE TABLE audit_logs (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  actor_user_id uuid        REFERENCES users (id),
  actor_label   text        NOT NULL,
  action        text        NOT NULL CHECK (action ~ '^[a-z_]+\.[a-z_]+$'),
  entity_type   text        NOT NULL,
  entity_id     uuid,
  entity_label  text,
  reason        text,
  before_json   jsonb,
  after_json    jsonb,
  request_id    text
);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX audit_logs_created_idx ON audit_logs (created_at DESC);
COMMENT ON TABLE audit_logs IS 'Permanent record of every change. Append-only: UPDATE, DELETE and TRUNCATE are blocked by triggers.';

CREATE FUNCTION audit_logs_append_only() RETURNS trigger
LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% is not allowed)', TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$fn$;

CREATE TRIGGER audit_logs_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_append_only();

CREATE TRIGGER audit_logs_no_truncate
  BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_append_only();

-- --------------------------------------------------------------- app_settings
CREATE TABLE app_settings (
  key                text        PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]*$'),
  value              jsonb       NOT NULL,
  description        text        NOT NULL DEFAULT '',
  updated_by_user_id uuid        REFERENCES users (id),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE app_settings IS 'Values the System Administrator can change without a code release.';

-- ======================================================================= seed
INSERT INTO permissions (code, description, system_admin_only) VALUES
  ('dashboard.view',      'View the dashboard',                                                false),
  ('operations.submit',   'Submit operations on behalf of a technician',                       false),
  ('operations.view',     'View operations and their history',                                 false),
  ('operations.approve',  'Approve or reject operations',                                      false),
  ('operations.edit',     'Correct an operation (System Administrator only, with a reason)',   true),
  ('operations.return',   'Return an approved operation to the approver (CR-5)',               false),
  ('assets.view',         'View assets',                                                       false),
  ('assets.manage',       'Edit app-managed asset fields: department / project and driver',    false),
  ('inventory.view',      'View devices and SIM cards',                                        false),
  ('inventory.manage',    'Add, import and update devices and SIM cards',                      false),
  ('employees.view',      'View employees',                                                    false),
  ('employees.manage',    'Manage employee-related data in the app',                           false),
  ('technicians.manage',  'Manage the Technician List',                                        false),
  ('consumption.import',  'Import weekly SIM consumption files',                               false),
  ('cancellation.manage', 'Manage Public SIM cancellation batches',                            false),
  ('fms.confirm',         'Confirm that a change was entered in the FMS',                      false),
  ('reports.view',        'View reports',                                                      false),
  ('audit.view',          'View the audit log',                                                false),
  ('integrations.manage', 'Manage the Google Sheets integration (System Administrator only)',   true),
  ('users.manage',        'Manage users, roles and permissions',                               false),
  ('settings.manage',     'Change application settings',                                       false);

INSERT INTO roles (code, name, description, is_system) VALUES
  ('system_administrator', 'System Administrator', 'Full access. Always has every permission.', true),
  ('operator', 'Operator',
   'Views data; edits department / project and driver; confirms FMS updates; may return operations to approval (confirmed 30 Nov 2026, CR-7).',
   true);

-- The System Administrator always has every permission (enforced in code as well).
INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code FROM roles r CROSS JOIN permissions p WHERE r.code = 'system_administrator';

INSERT INTO role_permissions (role_id, permission_code)
SELECT r.id, p.code
FROM roles r
JOIN (VALUES ('dashboard.view'), ('operations.submit'), ('operations.view'), ('assets.view'), ('assets.manage'),
             ('inventory.view'), ('employees.view'), ('employees.manage'), ('fms.confirm'),
             ('operations.return'), ('reports.view')) AS p (code) ON true
WHERE r.code = 'operator';

INSERT INTO app_settings (key, value, description) VALUES
  ('sim.allowance_mb.gps',            '10',    'Monthly data allowance of a GPS SIM, in MB'),
  ('sim.allowance_mb.dashcam',        '10240', 'Monthly data allowance of a Dashcam SIM, in MB (10 GB)'),
  ('sim.billing_month_start_day',     '28',    'Day of the month on which the SIM billing month starts'),
  ('inventory.low_stock_threshold',   '80',    'Stock below this number is shown as low on the dashboard'),
  ('trucks.operation_card_warn_days', '30',    'Operation cards expiring within this many days are listed'),
  ('trucks.no_operation_card_age',    '20',    'Trucks this many years old or more do not need an operation card'),
  ('auth.max_failed_logins',          '5',     'Failed sign-ins before an account is locked'),
  ('auth.lock_minutes',               '15',    'Minutes an account stays locked after too many failed sign-ins');

COMMIT;
