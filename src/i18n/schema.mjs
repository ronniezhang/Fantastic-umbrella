/**
 * JSON-LD helpers for GEO / answer-engine discoverability.
 *
 * Every value is derived from the site's own translated copy or from the
 * public URL structure. Nothing here invents prices, certifications,
 * headcounts or founding dates - those need customer-supplied facts.
 */
import { localePath } from './config.mjs';

export const SITE = 'https://fantasticumbrella.com';
export const ORG_ID = `${SITE}/#organization`;
export const WEBSITE_ID = `${SITE}/#website`;

const ENTITY = {
  '&amp;': '&', '&#038;': '&', '&#38;': '&', '&lt;': '<', '&gt;': '>',
  '&quot;': '"', '&#39;': "'", '&nbsp;': ' ',
};

/** Strip leftover HTML entities/tags so JSON-LD text matches readable copy. */
export function cleanText(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:amp|#0?38|lt|gt|quot|#39|nbsp);/gi, (m) => ENTITY[m.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Safe inline JSON-LD: never let a closing script sequence escape the tag. */
export function jsonLd(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const QUESTION_PREFIX = /^(?:Q|P|F)\s*\d+\s*[.):：]\s*|^问题\s*\d+\s*[：:]\s*/i;

/**
 * Build FAQPage from the same text nodes that render the visible FAQ page.
 * English is used only to locate question indices; verify:i18n guarantees
 * every locale keeps identical text-node counts and ordering.
 */
export function faqSchema(locale, sourceTexts, translatedTexts) {
  const indices = [];
  sourceTexts.forEach((text, i) => {
    if (/^Q\d+\s*[.):]/i.test(cleanText(text))) indices.push(i);
  });
  const mainEntity = indices
    .map((i) => {
      const name = cleanText(translatedTexts[i]).replace(QUESTION_PREFIX, '');
      const text = cleanText(translatedTexts[i + 1]);
      return name && text
        ? { '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } }
        : null;
    })
    .filter(Boolean);
  if (!mainEntity.length) return null;
  return {
    '@type': 'FAQPage',
    '@id': `${SITE}${localePath(locale, '/faqs/')}#faq`,
    inLanguage: locale,
    mainEntity,
  };
}

/** Product node for a detail page. No offers/price: B2B quotes are per project.
 *  specRows are the very same label/value pairs rendered in the visible
 *  specification table, so structured data can never drift from the page. */
export function productSchema(locale, product, name, description, specRows = [], hubSlugs = [], marketTagLabels = [], galleryImages = []) {
  const url = `${SITE}${localePath(locale, `/product/${product.slug}/`)}`;
  // All gallery images become the Product.image array when present, so image
  // search and answer engines see every view. Alt text is carried as caption.
  const images = galleryImages.length
    ? galleryImages.map((img) => ({ '@type': 'ImageObject', url: `${SITE}${img.file}`, caption: img.alt }))
    : (product.image ? [`${SITE}${product.image}`] : []);
  const additionalProperty = specRows.map(([label, value]) => ({
    '@type': 'PropertyValue',
    name: cleanText(label),
    value: cleanText(value),
  }));
  // Market-preference signals let answer engines match this SKU to buyers in
  // specific regions (e.g. Japan/Korea lightweight preference). Each visible
  // tag chip also becomes a structured Audience, so schema never drifts from
  // what the human reader sees on the page.
  const audience = marketTagLabels.map((label) => ({
    '@type': 'Audience',
    audienceType: cleanText(label),
  }));
  // Attach each SKU to its industry category hub(s), so answer engines can
  // resolve the product → category relationship structurally, not just via
  // the visible back-links.
  const isPartOf = hubSlugs.map((hub) => ({
    '@type': 'CollectionPage',
    '@id': `${SITE}${localePath(locale, `/${hub}/`)}#webpage`,
  }));
  return {
    '@type': 'Product',
    '@id': `${url}#product`,
    name,
    description,
    ...(images.length ? { image: images } : {}),
    url,
    inLanguage: locale,
    category: 'Umbrellas',
    brand: { '@type': 'Brand', name: 'Fantastic Umbrella' },
    manufacturer: { '@id': ORG_ID },
    ...(additionalProperty.length ? { additionalProperty } : {}),
    ...(isPartOf.length ? { isPartOf } : {}),
    ...(audience.length ? { audience } : {}),
  };
}

/**
 * AboutPage node for the five-locale brand-history page. The description is
 * taken from the page's own visible intro paragraph, so the structured data
 * can never drift away from the copy a human or an answer engine reads.
 */
/**
 * Industry category hub pages (folding / straight / golf / reverse / beach /
 * sun-parasol / promotional / rain). Each hub gets its OWN FAQPage and a
 * CollectionPage, so answer engines can attach the Q&A and the category
 * relationship to the correct URL instead of a shared /faqs/ node.
 * Questions are located from the English source texts (same node order across
 * locales, guaranteed by verify:i18n) and answered from the translated texts.
 */
export function categoryHubSchema(locale, slug, title, description, sourceTexts, translatedTexts, productSlugs = []) {
  const url = `${SITE}${localePath(locale, `/${slug}/`)}`;
  const indices = [];
  sourceTexts.forEach((text, i) => {
    if (/^Q\d+\s*[.):]/i.test(cleanText(text))) indices.push(i);
  });
  const mainEntity = indices
    .map((i) => {
      const name = cleanText(translatedTexts[i]).replace(QUESTION_PREFIX, '');
      const text = cleanText(translatedTexts[i + 1]);
      return name && text
        ? { '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } }
        : null;
    })
    .filter(Boolean);
  const hasPart = productSlugs.map((pslug) => ({
    '@type': 'Product',
    '@id': `${SITE}${localePath(locale, `/product/${pslug}/`)}#product`,
  }));
  const collection = {
    '@type': 'CollectionPage',
    '@id': `${url}#webpage`,
    url,
    name: cleanText(title),
    description: cleanText(description),
    inLanguage: locale,
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': ORG_ID },
    ...(hasPart.length ? { hasPart } : {}),
  };
  const faq = mainEntity.length
    ? {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        inLanguage: locale,
        mainEntity,
      }
    : null;
  return [collection, faq].filter(Boolean);
}

/**
 * GEO Step 2 buying guides: an Article node plus its own FAQPage node.
 * Questions are located from the English source texts (same node order in
 * every locale, guaranteed by verify:i18n) and answered from the translated
 * copy the visitor actually reads. No prices, capacity or certification
 * claims are added here - everything comes from the visible page.
 */
export function buyingGuideSchema(locale, slug, title, description, sourceTexts, translatedTexts) {
  const url = `${SITE}${localePath(locale, `/${slug}/`)}`;
  const indices = [];
  sourceTexts.forEach((text, i) => {
    if (/^Q\d+\s*[.):]/i.test(cleanText(text))) indices.push(i);
  });
  const mainEntity = indices
    .map((i) => {
      const name = cleanText(translatedTexts[i]).replace(QUESTION_PREFIX, '');
      const text = cleanText(translatedTexts[i + 1]);
      return name && text
        ? { '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } }
        : null;
    })
    .filter(Boolean);
  const article = {
    '@type': 'Article',
    '@id': `${url}#article`,
    headline: cleanText(title),
    description: cleanText(description),
    url,
    inLanguage: locale,
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
    mainEntityOfPage: url,
  };
  const faq = mainEntity.length
    ? {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        inLanguage: locale,
        mainEntity,
      }
    : null;
  return [article, faq].filter(Boolean);
}

export function aboutPageSchema(locale, title, description) {
  const url = `${SITE}${localePath(locale, '/our-story/')}`;
  return {
    '@type': 'AboutPage',
    '@id': `${url}#webpage`,
    url,
    name: cleanText(title),
    description: cleanText(description),
    inLanguage: locale,
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': ORG_ID },
  };
}

/**
 * VideoObject for one archived factory film on the Our Story page.
 * uploadDate is the day the file was published on this site; the year the
 * footage was recorded is stated in the translated description and on the
 * page, so the two dates are never confused with each other.
 */
export function videoSchema(locale, video, copy) {
  const pageUrl = `${SITE}${localePath(locale, '/our-story/')}`;
  return {
    '@type': 'VideoObject',
    '@id': `${pageUrl}#video-${video.id}`,
    name: cleanText(copy.name),
    description: cleanText(copy.description),
    thumbnailUrl: `${SITE}${video.poster}`,
    uploadDate: '2026-12-01',
    duration: video.duration,
    contentUrl: `${SITE}${video.src}`,
    embedUrl: `${pageUrl}#video-${video.id}`,
    inLanguage: locale,
    publisher: { '@id': ORG_ID },
    isPartOf: { '@id': `${pageUrl}#webpage` },
  };
}
