-- 015_notifications.sql
-- Sprint 6 part 1: in-app notifications (the bell in the top bar; CR-3, CR-8, CR-12).
-- Each notification is for the users who hold one permission (audience_permission),
-- e.g. new operations for approvers, consumption warnings for inventory viewers.
-- Warnings are in-app only, never email (decision 30 Nov 2026).
BEGIN;

CREATE TABLE notifications (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  type                text        NOT NULL CHECK (type ~ '^[a-z][a-z0-9_.]{2,60}$'),
  title               text        NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
  body                text        CHECK (body IS NULL OR length(body) <= 500),
  audience_permission text        NOT NULL REFERENCES permissions (code),
  link                text        CHECK (link IS NULL OR link ~ '^/admin/[A-Za-z0-9_./?=&%-]*$'),
  entity_type         text,
  entity_id           uuid,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_audience_idx ON notifications (audience_permission, created_at DESC);
COMMENT ON TABLE notifications IS 'In-app notifications for the users holding audience_permission; links stay inside /admin.';

CREATE TABLE notification_reads (
  notification_id uuid        NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  user_id         uuid        NOT NULL REFERENCES users (id),
  read_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notification_id, user_id)
);
COMMENT ON TABLE notification_reads IS 'Who has read which notification.';

COMMIT;
