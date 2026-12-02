'use client';

import {
  Database,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileJson,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Image as ImageIcon,
  KeyRound,
  Package,
  PenTool,
  Presentation,
  type LucideIcon,
} from 'lucide-react';
import { resolveFileBadgeSpec, type FileBadgeIconKey } from '@/lib/mvp/file-badge';
import styles from '@/app/app/Workspace.module.css';

const BADGE_ICONS: Record<FileBadgeIconKey, LucideIcon> = {
  image: ImageIcon,
  video: FileVideo,
  audio: FileAudio,
  archive: FileArchive,
  doc: FileText,
  sheet: FileSpreadsheet,
  slides: Presentation,
  code: FileCode,
  json: FileJson,
  design: PenTool,
  font: FileType,
  pkg: Package,
  db: Database,
  key: KeyRound,
  file: File,
};

export function DarkFileBadge({ ext }: { ext: string }) {
  const { tone, icon, label } = resolveFileBadgeSpec(ext);
  const Icon = BADGE_ICONS[icon];

  return (
    <div className={styles.darkFileBadge} data-tone={tone}>
      <span className={styles.darkFileIconTop}>
        <Icon size={16} strokeWidth={2} aria-hidden="true" />
      </span>
      <span className={styles.darkFileExt}>{label}</span>
    </div>
  );
}
