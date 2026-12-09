import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_SEO_CONTENT,
  MARKETING_SITE_URL,
  SEO_COMPARISONS,
  SEO_GUIDES,
  SITE_DESCRIPTION,
  SITE_FAQS,
  SITE_TITLE,
  buildArticleJsonLd,
  buildBreadcrumbJsonLd,
  buildHomepageJsonLd,
  getComparisonBySlug,
  getGuideBySlug,
  getSeoContentBySlug,
  getSeoContentHref,
  resolveSiteOriginForRequest,
} from './seo.ts';

describe('seo helpers', () => {
  it('resolves canonical marketing origin for production and localhost', () => {
    assert.equal(resolveSiteOriginForRequest('uselyga.com'), MARKETING_SITE_URL);
    assert.equal(resolveSiteOriginForRequest('www.uselyga.com'), MARKETING_SITE_URL);
    assert.equal(resolveSiteOriginForRequest('localhost:3000'), 'http://localhost:3000');
    assert.equal(resolveSiteOriginForRequest('dev.uselyga.com'), 'https://dev.uselyga.com');
  });

  it('builds valid homepage JSON-LD @graph with Organization, WebSite, SoftwareApplication, and FAQPage', () => {
    const graph = buildHomepageJsonLd();
    assert.equal(graph['@context'], 'https://schema.org');
    assert.ok(Array.isArray(graph['@graph']));
    const types = graph['@graph'].map((node) => node['@type']);
    assert.deepEqual(types, ['Organization', 'WebSite', 'SoftwareApplication', 'FAQPage']);

    const faqNode = graph['@graph'][3] as { mainEntity: unknown[] };
    assert.equal(faqNode.mainEntity.length, SITE_FAQS.length);

    assert.ok(SITE_TITLE.length >= 50 && SITE_TITLE.length <= 60, `Title length: ${SITE_TITLE.length}`);
    assert.ok(
      SITE_DESCRIPTION.length >= 145 && SITE_DESCRIPTION.length <= 160,
      `Description length: ${SITE_DESCRIPTION.length}`
    );
  });

  it('builds BreadcrumbList and Article JSON-LD for guides and comparisons', () => {
    const guide = SEO_GUIDES[0];
    assert.ok(guide);
    const breadcrumb = buildBreadcrumbJsonLd([
      { name: 'Home', path: '/' },
      { name: 'Guides', path: '/guides' },
      { name: guide.shortTitle, path: `/guides/${guide.slug}` },
    ]);
    assert.equal(breadcrumb['@type'], 'BreadcrumbList');
    assert.equal(breadcrumb.itemListElement.length, 3);
    assert.equal(breadcrumb.itemListElement[0]?.position, 1);
    assert.equal(breadcrumb.itemListElement[2]?.item, `${MARKETING_SITE_URL}/guides/${guide.slug}`);

    const article = buildArticleJsonLd(guide);
    assert.equal(article['@type'], 'Article');
    assert.equal(article.headline, guide.title);
    assert.equal(article.mainEntityOfPage, `${MARKETING_SITE_URL}/guides/${guide.slug}`);

    const comp = SEO_COMPARISONS[0];
    assert.ok(comp);
    assert.equal(getSeoContentHref(comp), `/compare/${comp.slug}`);
  });

  it('separates guides and comparisons cleanly with valid metadata and per-step screenshots', () => {
    assert.ok(SEO_GUIDES.length >= 3);
    assert.ok(SEO_COMPARISONS.length >= 3);

    const slugs = new Set<string>();
    for (const item of ALL_SEO_CONTENT) {
      assert.ok(!slugs.has(item.slug), `Duplicate slug: ${item.slug}`);
      slugs.add(item.slug);
      assert.ok(
        item.metaTitle.length >= 30 && item.metaTitle.length <= 65,
        `Title length for ${item.slug}: ${item.metaTitle.length}`
      );
      assert.ok(
        item.metaDescription.length >= 100 && item.metaDescription.length <= 165,
        `Description length for ${item.slug}: ${item.metaDescription.length}`
      );
      assert.ok(item.steps.length === 3, `Expected 3 steps for ${item.slug}`);
      assert.ok(item.keyPoints.length >= 3, `Expected >= 3 keyPoints for ${item.slug}`);
      assert.ok(item.heroScreenshot.src.startsWith('/'));
      for (const step of item.steps) {
        assert.ok(step.screenshot.src.startsWith('/'));
        assert.ok(step.screenshot.alt.length > 10);
      }
      assert.ok(item.faqs.length >= 2);
      assert.equal(getSeoContentBySlug(item.slug)?.slug, item.slug);
      if (item.kind === 'guide') {
        assert.equal(getGuideBySlug(item.slug)?.slug, item.slug);
        assert.equal(getComparisonBySlug(item.slug), undefined);
      } else {
        assert.equal(getComparisonBySlug(item.slug)?.slug, item.slug);
        assert.equal(getGuideBySlug(item.slug), undefined);
      }
      for (const related of item.relatedSlugs) {
        assert.ok(getSeoContentBySlug(related), `Broken relatedSlug ${related} in ${item.slug}`);
      }
    }
    assert.equal(getGuideBySlug('non-existent-guide'), undefined);
  });
});
