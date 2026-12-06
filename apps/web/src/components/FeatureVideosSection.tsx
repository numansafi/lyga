import { VideoShowcaseCard } from './VideoShowcaseCard';
import styles from './FeatureVideosSection.module.css';

interface FeatureVideoItem {
  id: string;
  title: string;
  subtitle: string;
  src: string;
  poster: string;
  ariaLabel: string;
  surface: 'page' | 'muted';
}

const FEATURE_VIDEOS: FeatureVideoItem[] = [
  {
    id: 'heic-to-jpg',
    title: 'Save .HEIC as .JPG locally',
    subtitle: 'Convert phone photos right in your browser without uploading to a converter.',
    src: '/videos/heic-to-jpg.mp4',
    poster: '/videos/heic-to-jpg-poster.jpg',
    ariaLabel: 'Preview showing one-click local HEIC to JPG conversion inside Lyga',
    surface: 'page',
  },
  {
    id: 'folder-sync',
    title: 'Auto-save straight to your PC folder',
    subtitle: 'Link a local folder once and incoming 4K clips land straight on disk.',
    src: '/videos/folder-sync.mp4',
    poster: '/videos/folder-sync-poster.jpg',
    ariaLabel: 'Preview showing incoming 4K video automatically saving to a linked PC folder',
    surface: 'muted',
  },
  {
    id: 'shared-links',
    title: 'Share with an encrypted link',
    subtitle:
      'Send a single file or media album with the key in the URL—no account needed to open.',
    src: '/videos/shared-links.mp4',
    poster: '/videos/shared-links-poster.jpg',
    ariaLabel: 'Preview showing sharing an encrypted file link and copying it from Shared links',
    surface: 'page',
  },
];

export function FeatureVideosSection() {
  return (
    <div className={styles.wrapper}>
      {FEATURE_VIDEOS.map((item) => (
        <section
          key={item.id}
          aria-labelledby={`feature-heading-${item.id}`}
          className={`${styles.band} ${item.surface === 'muted' ? styles.bandMuted : styles.bandPage}`}
        >
          <div className={styles.inner}>
            <div className={styles.header}>
              <h2 id={`feature-heading-${item.id}`} className={styles.title}>
                {item.title}
              </h2>
              <p className={styles.subtitle}>{item.subtitle}</p>
            </div>

            <VideoShowcaseCard
              src={item.src}
              poster={item.poster}
              ariaLabel={item.ariaLabel}
              variant="feature"
            />
          </div>
        </section>
      ))}
    </div>
  );
}
