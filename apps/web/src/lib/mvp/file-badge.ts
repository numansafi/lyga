import { IMAGE_EXTS, VIDEO_EXTS } from './feed-selectors.ts';

export type FileBadgeTone =
  | 'pdf'
  | 'video'
  | 'audio'
  | 'media'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'code'
  | 'zip'
  | 'design'
  | 'pkg'
  | 'other';

export type FileBadgeIconKey =
  | 'image'
  | 'video'
  | 'audio'
  | 'archive'
  | 'doc'
  | 'sheet'
  | 'slides'
  | 'code'
  | 'json'
  | 'design'
  | 'font'
  | 'pkg'
  | 'db'
  | 'key'
  | 'file';

export interface FileBadgeSpec {
  tone: FileBadgeTone;
  icon: FileBadgeIconKey;
  label: string;
}

const EXTRA_IMAGE_EXTS = new Set(['tiff', 'tif', 'raw', 'dng', 'cr2', 'nef', 'arw', 'ico']);
const EXTRA_VIDEO_EXTS = new Set(['mkv', 'avi', '3gp', 'flv', 'wmv', 'mpeg', 'mpg', 'mts', 'hevc']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg', 'opus', 'wma', 'aiff']);
const ARCHIVE_EXTS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'tgz', 'zst']);
const PDF_EXTS = new Set(['pdf']);
const DOC_EXTS = new Set(['doc', 'docx', 'rtf', 'odt', 'pages', 'txt', 'md', 'mdx', 'log', 'tex', 'epub']);
const SHEET_EXTS = new Set(['csv', 'tsv', 'xls', 'xlsx', 'ods', 'numbers']);
const SLIDES_EXTS = new Set(['ppt', 'pptx', 'key', 'odp']);
const CONFIG_JSON_EXTS = new Set(['json', 'jsonc', 'jsonl', 'yaml', 'yml', 'toml', 'xml', 'env', 'ini', 'conf']);
const CODE_EXTS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'cc', 'h', 'hpp',
  'cs', 'rb', 'php', 'swift', 'kt', 'kts', 'sh', 'bash', 'zsh', 'ps1', 'sql', 'html', 'htm',
  'css', 'scss', 'sass', 'less', 'vue', 'svelte', 'astro', 'dart', 'lua', 'r', 'zig', 'graphql',
]);
const DESIGN_EXTS = new Set(['fig', 'psd', 'ai', 'sketch', 'xd', 'blend', 'eps', 'indd', 'afdesign']);
const FONT_EXTS = new Set(['ttf', 'otf', 'woff', 'woff2', 'eot']);
const DB_EXTS = new Set(['db', 'sqlite', 'sqlite3', 'duckdb', 'parquet', 'mdb']);
const KEY_EXTS = new Set(['pem', 'key', 'crt', 'cer', 'p12', 'pfx', 'pub', 'gpg', 'asc']);
const PKG_EXTS = new Set(['dmg', 'exe', 'msi', 'pkg', 'app', 'apk', 'ipa', 'deb', 'rpm', 'appimage', 'iso', 'wasm']);

const BADGE_RULES: ReadonlyArray<readonly [Set<string>, FileBadgeTone, FileBadgeIconKey]> = [
  [PDF_EXTS, 'pdf', 'doc'],
  [IMAGE_EXTS, 'media', 'image'],
  [EXTRA_IMAGE_EXTS, 'media', 'image'],
  [VIDEO_EXTS, 'video', 'video'],
  [EXTRA_VIDEO_EXTS, 'video', 'video'],
  [AUDIO_EXTS, 'audio', 'audio'],
  [ARCHIVE_EXTS, 'zip', 'archive'],
  [SHEET_EXTS, 'sheet', 'sheet'],
  [SLIDES_EXTS, 'slides', 'slides'],
  [CONFIG_JSON_EXTS, 'code', 'json'],
  [CODE_EXTS, 'code', 'code'],
  [DESIGN_EXTS, 'design', 'design'],
  [FONT_EXTS, 'design', 'font'],
  [DB_EXTS, 'pkg', 'db'],
  [KEY_EXTS, 'pkg', 'key'],
  [PKG_EXTS, 'pkg', 'pkg'],
  [DOC_EXTS, 'doc', 'doc'],
];

/** Resolve the semantic tone, icon key, and 4-char label for a file extension. */
export function resolveFileBadgeSpec(ext: string): FileBadgeSpec {
  const norm = ext.trim().toLowerCase().replace(/^\./, '');
  const label = (norm || 'file').slice(0, 4);

  for (const [exts, tone, icon] of BADGE_RULES) {
    if (exts.has(norm)) {
      return { tone, icon, label };
    }
  }

  return { tone: 'other', icon: 'file', label };
}
