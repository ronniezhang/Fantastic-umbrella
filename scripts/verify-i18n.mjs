/**
 * Translation integrity check. Run in CI before build and locally with
 * `npm run verify:i18n`. Fails loudly on any structural drift so a missing
 * translation can never silently ship half-English pages.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALES, DEFAULT_LOCALE, NON_DEFAULT_LOCALES } from '../src/i18n/config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

function keyPaths(value, prefix = '') {
  if (Array.isArray(value)) return [`${prefix}[]`];
  if (value && typeof value === 'object') {
    return Object.keys(value).flatMap((key) =>
      keyPaths(value[key], prefix ? `${prefix}.${key}` : key),
    );
  }
  return [prefix];
}

const errors = [];
const warnings = [];

// 1. UI dictionaries: identical key structure, correct lang tag, placeholders.
const uiFiles = Object.fromEntries(LOCALES.map((l) => [l, read(`src/i18n/ui/${l}.json`)]));
const uiKeys = keyPaths(uiFiles[DEFAULT_LOCALE]).sort();
for (const locale of NON_DEFAULT_LOCALES) {
  const keys = keyPaths(uiFiles[locale]).sort();
  for (const key of uiKeys) if (!keys.includes(key)) errors.push(`ui/${locale}.json missing key ${key}`);
  for (const key of keys) if (!uiKeys.includes(key)) errors.push(`ui/${locale}.json extra key ${key}`);
  if (uiFiles[locale].lang !== locale) errors.push(`ui/${locale}.json lang must be "${locale}"`);
}

const placeholders = ['{count}', '{primary}', '{secondary}', '{email}', '{name}', '{company}'];
for (const p of placeholders) {
  const english = JSON.stringify(uiFiles[DEFAULT_LOCALE]).includes(p);
  for (const locale of NON_DEFAULT_LOCALES) {
    if (english && !JSON.stringify(uiFiles[locale]).includes(p)) {
      errors.push(`ui/${locale}.json lost placeholder ${p}`);
    }
  }
}

// 2. Page bodies: same slugs, same text-node counts, no raw HTML in translations.
const pageFiles = Object.fromEntries(LOCALES.map((l) => [l, read(`src/i18n/pages/${l}.json`)]));
const slugs = Object.keys(pageFiles[DEFAULT_LOCALE].pages);
for (const slug of slugs) {
  const expected = pageFiles[DEFAULT_LOCALE].pages[slug].texts.length;
  for (const locale of NON_DEFAULT_LOCALES) {
    const entry = pageFiles[locale]?.pages?.[slug];
    if (!entry) { errors.push(`pages/${locale}.json missing slug ${slug}`); continue; }
    if (entry.texts.length !== expected) {
      errors.push(`pages/${locale}.json ${slug}: ${entry.texts.length} texts, expected ${expected}`);
    }
    entry.texts.forEach((text, i) => {
      if (/[<>]/.test(text)) errors.push(`pages/${locale}.json ${slug}[${i}] contains raw < or >`);
    });
    const translated = entry.texts.filter((t) => t && t.trim()).length;
    const coverage = Math.round((translated / expected) * 100);
    if (coverage < 60) warnings.push(`pages/${locale}.json ${slug}: only ${coverage}% translated`);
  }
}

// 3. Product copy: identical slug sets.
const productFiles = Object.fromEntries(LOCALES.map((l) => [l, read(`src/i18n/products/${l}.json`)]));
const productSlugs = Object.keys(productFiles[DEFAULT_LOCALE]).sort();
for (const locale of NON_DEFAULT_LOCALES) {
  const keys = Object.keys(productFiles[locale]).sort();
  if (keys.join('|') !== productSlugs.join('|')) {
    errors.push(`products/${locale}.json slug set differs from en.json`);
  }
  for (const slug of productSlugs) {
    const copy = productFiles[locale][slug];
    if (!copy?.name || typeof copy.short !== 'string') {
      errors.push(`products/${locale}.json ${slug} missing name/short`);
    }
  }
}

// 4. Story media captions: identical key structure, array lengths and no
//    empty strings across locales, so no image/video ships with English text.
const mediaFiles = Object.fromEntries(LOCALES.map((l) => [l, read(`src/i18n/media/${l}.json`)]));
const mediaKeys = keyPaths(mediaFiles[DEFAULT_LOCALE]).sort();
for (const locale of NON_DEFAULT_LOCALES) {
  const keys = keyPaths(mediaFiles[locale]).sort();
  for (const key of mediaKeys) if (!keys.includes(key)) errors.push(`media/${locale}.json missing key ${key}`);
  for (const key of keys) if (!mediaKeys.includes(key)) errors.push(`media/${locale}.json extra key ${key}`);
  for (const field of ['images', 'videos']) {
    const expectedCount = mediaFiles[DEFAULT_LOCALE][field].length;
    const actualCount = mediaFiles[locale][field].length;
    if (actualCount !== expectedCount) errors.push(`media/${locale}.json ${field}: ${actualCount} entries, expected ${expectedCount}`);
  }
}

function emptyStrings(value, prefix = '') {
  if (Array.isArray(value)) return value.flatMap((item, i) => emptyStrings(item, `${prefix}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => emptyStrings(item, prefix ? `${prefix}.${key}` : key));
  }
  return typeof value === 'string' && !value.trim() ? [prefix] : [];
}
for (const [locale, file] of Object.entries(mediaFiles)) {
  emptyStrings(file).forEach((key) => errors.push(`media/${locale}.json empty string at ${key}`));
}

// 5. Non-Chinese body copy must not contain CJK characters. The Chinese legal
//    name and the predecessor's full Chinese name belong in the labelled
//    entity card (lang="zh-CN"), in Organization JSON-LD and in /zh/ - never
//    inside a running English/Spanish/French/German sentence.
for (const locale of LOCALES.filter((l) => l !== 'zh')) {
  for (const [slug, entry] of Object.entries(pageFiles[locale].pages)) {
    entry.texts.forEach((text, i) => {
      if (/[\u3400-\u9fff]/.test(text)) {
        errors.push(`pages/${locale}.json ${slug}[${i}] has CJK text in non-Chinese body copy`);
      }
    });
  }
}

// 6. Product specifications: identical dictionary structure, no CJK outside
//    /zh/, the data file must cover exactly the product catalogue, and every
//    enum value used must have a translation in all five locales.
const specFiles = Object.fromEntries(LOCALES.map((l) => [l, read(`src/i18n/specs/${l}.json`)]));
const specData = read('src/data/product-specs.json');
const catalog = read('src/data/products.json');
const specKeys = keyPaths(specFiles[DEFAULT_LOCALE]).sort();
for (const locale of NON_DEFAULT_LOCALES) {
  const keys = keyPaths(specFiles[locale]).sort();
  for (const key of specKeys) if (!keys.includes(key)) errors.push(`specs/${locale}.json missing key ${key}`);
  for (const key of keys) if (!specKeys.includes(key)) errors.push(`specs/${locale}.json extra key ${key}`);
  if (locale !== 'zh' && /[\u3400-\u9fff]/.test(JSON.stringify(specFiles[locale]))) {
    errors.push(`specs/${locale}.json has CJK text in non-Chinese spec copy`);
  }
}
const catalogSlugs = catalog.map((p) => p.slug).sort();
if (catalogSlugs.join('|') !== Object.keys(specData).sort().join('|')) {
  errors.push('product-specs.json slug set differs from products.json');
}
const specLabels = specFiles[DEFAULT_LOCALE].labels;
const specValues = specFiles[DEFAULT_LOCALE].values;
for (const [slug, spec] of Object.entries(specData)) {
  for (const [field, value] of Object.entries(spec)) {
    if (!(field in specLabels)) errors.push(`product-specs.json ${slug}.${field} has no label`);
    if (field === 'packing') {
      if (!Number.isFinite(value.pcs) || !value.carton) errors.push(`product-specs.json ${slug}.packing incomplete`);
    } else if (field === 'printing') {
      value.forEach((v) => {
        if (!(v in specValues)) errors.push(`product-specs.json ${slug}.printing uses unknown value ${v}`);
      });
    } else if (field !== 'sku' && !Number.isFinite(value) && !(value in specValues)) {
      errors.push(`product-specs.json ${slug}.${field} uses unknown value ${value}`);
    }
  }
}

console.log(`UI keys: ${uiKeys.length} · page slugs: ${slugs.length} · text nodes: ${slugs.reduce((n, s) => n + pageFiles[DEFAULT_LOCALE].pages[s].texts.length, 0)} · products: ${productSlugs.length}`);
console.log(`Story media: ${mediaKeys.length} keys · ${mediaFiles[DEFAULT_LOCALE].images.length} images · ${mediaFiles[DEFAULT_LOCALE].videos.length} videos × ${LOCALES.length} locales`);
for (const locale of NON_DEFAULT_LOCALES) {
  const total = slugs.reduce((n, s) => n + pageFiles[DEFAULT_LOCALE].pages[s].texts.length, 0);
  const filled = slugs.reduce((n, s) => n + pageFiles[locale].pages[s].texts.filter((t) => t && t.trim()).length, 0);
  console.log(`  ${locale}: ${filled}/${total} body segments translated (${Math.round((filled / total) * 100)}%)`);
}
warnings.forEach((w) => console.log(`WARN  ${w}`));
if (errors.length) {
  errors.forEach((e) => console.error(`ERROR ${e}`));
  process.exit(1);
}
console.log('Body copy: no CJK characters outside the labelled entity card and /zh/');
console.log('i18n integrity: OK');
