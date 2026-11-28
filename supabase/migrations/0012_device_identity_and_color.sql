-- Persistent browser instance identity & deterministic color slot for paired devices

ALTER TABLE workspace_devices
  ADD COLUMN IF NOT EXISTS client_instance_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS color_slot SMALLINT NULL CHECK (color_slot >= 0 AND color_slot <= 3);

-- Backfill stable color slots for existing paired devices
WITH ranked AS (
  SELECT
    id,
    ((ROW_NUMBER() OVER (PARTITION BY workspace_id ORDER BY created_at ASC) - 1) % 4)::SMALLINT AS slot
  FROM workspace_devices
  WHERE color_slot IS NULL
)
UPDATE workspace_devices d
SET color_slot = ranked.slot
FROM ranked
WHERE d.id = ranked.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_workspace_client
  ON workspace_devices (workspace_id, client_instance_id)
  WHERE client_instance_id IS NOT NULL;
