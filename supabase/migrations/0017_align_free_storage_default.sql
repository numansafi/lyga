-- Align workspaces.storage_limit_bytes default with Free plan cap (1 GiB)
ALTER TABLE public.workspaces
  ALTER COLUMN storage_limit_bytes SET DEFAULT 1073741824;
