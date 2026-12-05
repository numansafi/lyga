export type WorkspaceTheme = 'dark' | 'light';

export const WORKSPACE_THEME_STORAGE_KEY = 'lyga.workspaceTheme';

export function parseWorkspaceTheme(value: string | null | undefined): WorkspaceTheme {
  return value === 'light' ? 'light' : 'dark';
}

export function nextWorkspaceTheme(current: WorkspaceTheme): WorkspaceTheme {
  return current === 'light' ? 'dark' : 'light';
}

export function getWorkspaceThemeBackground(theme: WorkspaceTheme): string {
  return theme === 'light' ? '#f2f6f5' : '#0a0f0e';
}

export function getWorkspaceThemeLabel(theme: WorkspaceTheme): string {
  return theme === 'light' ? 'Daylight Spruce' : 'Mineral Dark';
}
