import Link from 'next/link';
import styles from '@/app/SeoPages.module.css';
import { JsonLd } from '@/components/JsonLd';
import { TrackedCtaButton } from '@/components/LandingAnalytics';
import { SeoPageShell } from '@/components/SeoPageShell';
import {
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  getSeoContentBySlug,
  getSeoContentHref,
  type SeoGuide,
} from '@/lib/seo';

export function GuideArticleView({ item }: { item: SeoGuide }) {
  const hubLabel = item.kind === 'compare' ? 'Compare' : 'Guides';
  const hubHref = item.kind === 'compare' ? '/compare' : '/guides';
  const itemHref = getSeoContentHref(item);

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', path: '/' },
    { name: hubLabel, path: hubHref },
    { name: item.shortTitle, path: itemHref },
  ]);
  const articleJsonLd = buildArticleJsonLd(item);
  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: item.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  const relatedItems = item.relatedSlugs
    .map((relatedSlug) => getSeoContentBySlug(relatedSlug))
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  return (
    <SeoPageShell
      breadcrumbs={[
        { name: 'Home', href: '/' },
        { name: hubLabel, href: hubHref },
        { name: item.shortTitle },
      ]}
    >
      <JsonLd data={breadcrumbJsonLd} />
      <JsonLd data={articleJsonLd} />
      <JsonLd data={faqJsonLd} />

      <article className={styles.card}>
        <span className={styles.eyebrow}>{item.category}</span>
        <h1 className={styles.title}>{item.title}</h1>
        <p className={styles.metaRow}>
          {item.readTime} · Updated {item.updatedAt}
        </p>

        <div className={styles.quickAnswer}>
          <p className={styles.quickAnswerLabel}>In short</p>
          <p className={styles.quickAnswerText}>{item.quickAnswer}</p>
        </div>

        <figure className={styles.screenshotFigure}>
          <img
            src={item.heroScreenshot.src}
            alt={item.heroScreenshot.alt}
            className={styles.screenshotImg}
            loading="eager"
          />
          {item.heroScreenshot.caption ? (
            <figcaption className={styles.screenshotCaption}>{item.heroScreenshot.caption}</figcaption>
          ) : null}
        </figure>

        <section className={styles.section}>
          <h2 className={styles.heading}>Step by step</h2>
          <div className={styles.visualStepsList}>
            {item.steps.map((step, index) => (
              <div key={step.title} className={styles.visualStepRow}>
                <div className={styles.visualStepText}>
                  <span className={styles.stepNumber}>Step {index + 1}</span>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepDetail}>{step.detail}</p>
                </div>
                <div className={styles.visualStepMedia}>
                  <img
                    src={step.screenshot.src}
                    alt={step.screenshot.alt}
                    className={styles.visualStepImg}
                    loading="lazy"
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className={styles.section}>
          <h2 className={styles.heading}>{item.keyPointsHeading}</h2>
          <ul className={styles.list}>
            {item.keyPoints.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>

        {item.comparison ? (
          <section className={styles.section}>
            <h2 className={styles.heading}>Side-by-side comparison</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Feature</th>
                    <th>{item.comparison.alternativeLabel}</th>
                    <th>Lyga</th>
                  </tr>
                </thead>
                <tbody>
                  {item.comparison.rows.map((row) => (
                    <tr key={row.feature}>
                      <td>{row.feature}</td>
                      <td>{row.alternative}</td>
                      <td className={styles.lygaCell}>{row.lyga}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className={styles.section}>
          <h2 className={styles.heading}>Frequently asked questions</h2>
          <div className={styles.faqList}>
            {item.faqs.map((faq) => (
              <div key={faq.question} className={styles.faqItem}>
                <h3 className={styles.faqQuestion}>{faq.question}</h3>
                <p className={styles.faqAnswer}>{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <div className={styles.ctaBanner}>
          <div>
            <p className={styles.ctaBannerTitle}>Try Lyga in your browser</p>
            <p className={styles.ctaBannerCopy}>
              Free up to 250 MB per file with no card or desktop install required.
            </p>
          </div>
          <TrackedCtaButton href="/login" plan="hero" className={styles.ctaButton}>
            Get started free →
          </TrackedCtaButton>
        </div>

        {relatedItems.length > 0 ? (
          <section className={styles.section}>
            <h2 className={styles.heading}>More like this</h2>
            <div className={styles.grid}>
              {relatedItems.map((related) => (
                <Link
                  key={related.slug}
                  href={getSeoContentHref(related)}
                  className={styles.guideCard}
                >
                  <div>
                    <span className={styles.eyebrow}>{related.category}</span>
                    <h3 className={styles.guideCardTitle}>{related.shortTitle}</h3>
                    <p className={styles.guideCardCopy}>{related.metaDescription}</p>
                  </div>
                  <span className={styles.guideCardLink}>Read more →</span>
                </Link>
              ))}
            </div>
          </section>
        ) : null}
      </article>
    </SeoPageShell>
  );
}
