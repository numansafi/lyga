-- Add optional attachment metadata array to feedback submissions

ALTER TABLE feedback
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;
