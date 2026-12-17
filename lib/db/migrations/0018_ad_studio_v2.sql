ALTER TABLE "ad_projects"
  DROP CONSTRAINT "ad_duration",
  ADD CONSTRAINT "ad_duration" CHECK (
    target_duration_seconds BETWEEN 6 AND 120
    AND end_card_seconds BETWEEN 0 AND 4
    AND target_duration_seconds - end_card_seconds >= 3
  );
