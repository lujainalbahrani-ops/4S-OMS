-- 037: Session started / Session ended in the Audit Log (17 Dec 2026).
-- A session is the platform open in one browser tab, whatever the sign-in: it starts when a
-- tab opens the platform and ends when that tab is closed or leaves the platform. Moving
-- between pages or reloading in the same tab is the same session. While open, the tab sends
-- a signal every minute (last_seen_at); when it closes it says so (leaving_at). The session
-- is ended a short while after leaving, or when the signal stops (browser quit, computer
-- asleep, connection lost); ended_at is then the last signal.
BEGIN;
CREATE TABLE platform_sessions (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid        NOT NULL REFERENCES users (id),
  started_at   timestamptz NOT NULL DEFAULT now(),
  first_page   text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  leaving_at   timestamptz,
  ended_at     timestamptz,
  end_reason   text        CHECK (end_reason IN ('closed', 'no_signal')),
  ip           text,
  browser      text,
  CONSTRAINT platform_sessions_end_check CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
CREATE INDEX platform_sessions_open_idx ON platform_sessions (last_seen_at) WHERE ended_at IS NULL;
COMMENT ON TABLE platform_sessions IS 'The platform open in a browser tab (Session started / Session ended in the Audit Log).';
COMMIT;
