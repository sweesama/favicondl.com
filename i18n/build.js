#!/usr/bin/env node
/**
 * i18n Build Script — 从英文源页面生成多语言版本
 * 用法: cd i18n && npm install && npm run build
 *
 * 输出: /{lang}/index.html, /{lang}/tools.html 等
 * 同时给英文根页面注入 hreflang 标签和多语言切换器
 */

import { load } from 'cheerio';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// ─── 配置 ───────────────────────────────────────────────
const DOMAIN = 'https://favicondl.com';
const LANGUAGES = ['zh', 'ja', 'ko', 'es'];
const ALL_LANGS = ['en', ...LANGUAGES];
const PAGES = [
  'index.html',
  'tools.html',
  'documentation.html',
  'privacy.html',
  '404.html',
  'bulk-favicon-downloader.html',
  'pricing.html',
  'sponsor.html',
  'brand-kit-api.html',
  'clearbit-logo-alternative.html',
  'brandfetch-alternative.html',
  'embed.html',
];

// Long-form localized blocks: an element marked data-i18n-block="name" in an
// English source page is replaced (outer HTML) by i18n/blocks/<lang>/<name>.html
// in that language's build. A missing translation file drops the block, so a
// localized page never ships untranslated English prose.
const BLOCKS_DIR = path.join(__dirname, 'blocks');

const ARTICLE_LANG_SUFFIX = {
  en: 'En',
  zh: 'Zh',
  ja: 'Ja',
  ko: 'Ko',
  es: 'Es',
};

const SCHEMA_LANG = {
  en: 'en',
  zh: 'zh-CN',
  ja: 'ja',
  ko: 'ko',
  es: 'es',
};

const BLOG_INDEX_META = {
  en: {
    title: 'Favicon Blog - Guides, Tutorials & Best Practices | Mzu favicondl',
    description: 'Favicon guides, tutorials, and best practices. Learn about favicon sizes, formats, HTML implementation, PWA icons, and troubleshooting tips.',
  },
  zh: {
    title: 'Favicon 指南与教程：尺寸、格式及故障排查 | Mzu favicondl',
    description: '面向开发者和站长的 Favicon 中文指南，涵盖尺寸、格式、HTML 配置、PWA 图标与常见故障排查。',
  },
  ja: {
    title: 'Favicon ガイド・チュートリアル・トラブル対策 | Mzu favicondl',
    description: 'Favicon のサイズ、形式、HTML 設定、PWA アイコン、表示トラブルの解決方法を解説します。',
  },
  ko: {
    title: 'Favicon 가이드: 크기, 형식 및 문제 해결 | Mzu favicondl',
    description: '개발자를 위한 Favicon 가이드입니다. 아이콘 크기, 파일 형식, HTML 설정, PWA와 오류 해결 방법을 다룹니다.',
  },
  es: {
    title: 'Blog de favicon: guías, formatos y soluciones | Mzu favicondl',
    description: 'Guías prácticas sobre favicon: tamaños, formatos, implementación HTML, iconos PWA y solución de errores comunes.',
  },
};

const articlesPath = path.join(ROOT, 'blog', 'articles.json');
const articleRecords = fs.existsSync(articlesPath)
  ? JSON.parse(fs.readFileSync(articlesPath, 'utf-8'))
  : [];
const articlesBySlug = new Map(articleRecords.map((article) => [article.slug, article]));
const NOINDEX_ARTICLE_SLUGS = new Set();

const FLAGS = {
  en: { svg: '1f1fa-1f1f8', name: 'English' },
  zh: { svg: '1f1e8-1f1f3', name: '中文' },
  ja: { svg: '1f1ef-1f1f5', name: '日本語' },
  ko: { svg: '1f1f0-1f1f7', name: '한국어' },
  es: { svg: '1f1ea-1f1f8', name: 'Español' },
};

const flagUrl = (code) =>
  `https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/${FLAGS[code].svg}.svg`;

// ─── 翻译加载 ───────────────────────────────────────────
function loadTranslations() {
  const t = {};
  for (const lang of LANGUAGES) {
    t[lang] = JSON.parse(
      fs.readFileSync(path.join(__dirname, `${lang}.json`), 'utf-8')
    );
  }
  return t;
}

// ─── hreflang 标签生成 ──────────────────────────────
// page 可以是 'index.html' 或 'blog/index.html' 等子目录路径
function hreflangTags(page) {
  const enPath = languagePath(page, 'en');
  const tags = [];
  tags.push(`<link rel="alternate" hreflang="en" href="${DOMAIN}${enPath}">`);
  tags.push(`<link rel="alternate" hreflang="x-default" href="${DOMAIN}${enPath}">`);
  for (const lang of LANGUAGES) {
    tags.push(
      `<link rel="alternate" hreflang="${lang}" href="${DOMAIN}${languagePath(page, lang)}">`
    );
  }
  return '\n    ' + tags.join('\n    ');
}

// ─── 内链规范化 ─────────────────────────────────────────
// `/index.html` duplicates `/`; point every internal home link at `/`.
// Brand-name anchors ("Mzu favicondl") must point at the homepage, not at a
// random (or non-existent) blog post. String-level so it also covers the
// translation <template> blocks stored in English article sources.
function normalizeInternalLinks(html) {
  return html
    .replace(/(\bhref=)(["'])(?:\/)?index\.html(?=[#?"'])/g, '$1$2/')
    .replace(
      /<a\s+href=(["'])\/blog\/[^"']+\.html\1((?:\s+class=(["'])[^"']*\3)?)\s*>(\s*Mzu favicondl\s*)<\/a>/g,
      '<a href=$1/$1$2>$4</a>'
    );
}

// One natural, keyword-anchored link from each English article body to the
// tool, reusing a phrase that already appears in the text. Skipped when the
// article has no such phrase or already links to the homepage with one.
const TOOL_LINK_PATTERN = /\b(favicon downloader|favicon extractor|favicon grabber|download (?:a |the )?favicons? from (?:a |any )?(?:website|url)|extract (?:a |the )?favicons?)\b/i;

function addContextualToolLink($) {
  const body = $('.article-body').first();
  if (!body.length) return false;
  const hasKeywordLink = body.find('a[href="/"]').toArray()
    .some((el) => TOOL_LINK_PATTERN.test($(el).text()));
  if (hasKeywordLink) return false;

  const blocks = body.find('p, li').toArray();
  for (const block of blocks) {
    if ($(block).closest('pre, code, table, blockquote').length) continue;
    for (const node of block.childNodes || []) {
      if (node.type !== 'text') continue;
      const text = node.data || '';
      const match = text.match(TOOL_LINK_PATTERN);
      if (!match) continue;
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      $(node).replaceWith(`${before}<a href="/">${match[0]}</a>${after}`);
      return true;
    }
  }
  return false;
}

const BLOG_COMMERCIAL_COPY = {
  en: {
    title: 'Need Brand Kit API, Clearbit Replacement, or Embeds?',
    desc: 'Switch from anonymous limits (20 req/min, 3/batch) to a Free Developer Key (300 req/min, 10 domains/batch), or inspect logos, theme colors, and manifests via one edge call.',
    ctaLabel: 'Get Free API Key (300 req/min) →',
    brandKit: 'Brand Kit API',
    clearbit: 'Clearbit Alternative',
    embed: 'Embed Wall',
    pricing: 'Pricing',
  },
  zh: {
    title: '需要在代码里批量提取图标、品牌配色与 Logo？',
    desc: '匿名调用限 20 次/分且单批最多 3 个域名。免费领取 Developer Key 即可解锁 300 次/分、单批 10 域名，并一键获取 Brand Kit 元数据与 Embed 图标墙。',
    ctaLabel: '免费领取 API Key（300 次/分）→',
    brandKit: 'Brand Kit API',
    clearbit: 'Clearbit 替代',
    embed: '图标墙组件',
    pricing: '定价与 Key',
  },
  ja: {
    title: 'コードで Brand Kit API・Clearbit 代替・埋め込みを使う',
    desc: '匿名リクエスト（20回/分・バッチ3件）から無料キー（300回/分・10件）へ即アップグレード。ロゴ、テーマカラー、マニフェストを1リクエストで取得できます。',
    ctaLabel: '無料 API キーを取得 (300回/分) →',
    brandKit: 'Brand Kit API',
    clearbit: 'Clearbit 代替',
    embed: '埋め込みウィジェット',
    pricing: '料金とキー',
  },
  ko: {
    title: '코드에서 Brand Kit API · Clearbit 대안 · 임베드 사용하기',
    desc: '익명 호출(분당 20회, 배치 3개) 대신 무료 개발자 키(분당 300회, 배치 10개)를 발급받아 로고·브랜드 색상·매니페스트를 한 번에 조회하세요.',
    ctaLabel: '무료 API 키 받기 (300회/분) →',
    brandKit: 'Brand Kit API',
    clearbit: 'Clearbit 대안',
    embed: '임베드 위젯',
    pricing: '요금제 및 키',
  },
  es: {
    title: '¿Necesitas Brand Kit API, alternativa a Clearbit o embeds?',
    desc: 'Pasa del límite anónimo (20 req/min, 3 por lote) a una clave gratuita de desarrollador (300 req/min, 10 dominios/lote) para obtener logos, colores y manifiestos.',
    ctaLabel: 'Obtener clave API gratis (300 req/min) →',
    brandKit: 'Brand Kit API',
    clearbit: 'Alternativa a Clearbit',
    embed: 'Muro Embed',
    pricing: 'Precios y Clave',
  },
};

function injectBlogCommercialLinks($, lang, article) {
  $('[data-blog-commercial-cta], [data-blog-commercial-footer]').remove();
  if (!article) return;

  const copy = BLOG_COMMERCIAL_COPY[lang] || BLOG_COMMERCIAL_COPY.en;
  const ctaHtml = `
        <div class="cta-box" data-blog-commercial-cta="1" style="background: linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%); border: 1px solid #bfdbfe; color: #0f172a; margin-bottom: 1.5rem;">
            <h3 style="color: #0f172a;">${copy.title}</h3>
            <p style="color: #334155;">${copy.desc}</p>
            <a href="/pricing#free-key-form" class="cta-btn">${copy.ctaLabel}</a>
            <div style="margin-top: 0.9rem; display: flex; flex-wrap: wrap; justify-content: center; gap: 0.75rem 1.25rem; font-size: 0.875rem;">
                <a href="/brand-kit-api" style="color: #1d4ed8; font-weight: 600; text-decoration: none;">${copy.brandKit} →</a>
                <a href="/clearbit-logo-alternative" style="color: #1d4ed8; font-weight: 600; text-decoration: none;">${copy.clearbit} →</a>
                <a href="/embed" style="color: #1d4ed8; font-weight: 600; text-decoration: none;">${copy.embed} →</a>
            </div>
        </div>`;

  const articleEl = $('article').first();
  if (articleEl.length) {
    const existingCta = articleEl.find('.cta-box').first();
    if (existingCta.length) existingCta.before(ctaHtml);
    else articleEl.append(ctaHtml);
  }

  const footerLinks = $('footer .flex.gap-6').first().length
    ? $('footer .flex.gap-6').first()
    : $('footer a[href="/blog/"], footer a[href$="/blog/"]').parent();
  if (footerLinks.length) {
    footerLinks.addClass('flex-wrap justify-center');
    const linkClass = 'text-gray-500 hover:text-gray-900 text-sm transition-colors';
    footerLinks.append(
      `\n                <a href="/brand-kit-api" class="${linkClass}" data-blog-commercial-footer="1">${copy.brandKit}</a>` +
      `\n                <a href="/clearbit-logo-alternative" class="${linkClass}" data-blog-commercial-footer="1">${copy.clearbit}</a>` +
      `\n                <a href="/embed" class="${linkClass}" data-blog-commercial-footer="1">${copy.embed}</a>` +
      `\n                <a href="/pricing#free-key-form" class="${linkClass}" data-blog-commercial-footer="1">${copy.pricing}</a>`
    );
  }
}

// ─── 语言切换器 HTML ──────────────────────────────
const CLEAN_PAGE_PATHS = {
  'pricing.html': '/pricing',
  'sponsor.html': '/sponsor',
  'brand-kit-api.html': '/brand-kit-api',
  'clearbit-logo-alternative.html': '/clearbit-logo-alternative',
  'brandfetch-alternative.html': '/brandfetch-alternative',
  'embed.html': '/embed',
};

function pageToPath(page) {
  if (CLEAN_PAGE_PATHS[page]) return CLEAN_PAGE_PATHS[page];
  if (page.endsWith('/index.html')) return '/' + page.replace('/index.html', '/');
  if (page === 'index.html') return '/';
  return '/' + page;
}

// The English size guide must not embed zh/ja/ko/es bodies. Those translations
// live on their own URLs. A rebuild reads the localized article body from disk
// and never writes it back into the English file.
const DETACHED_TRANSLATION_PAGES = new Set(['blog/favicon-sizes-guide.html']);

// Spanish size queries consolidate on /es/tamanos-de-favicon.html.
// The blog translations stay on disk and 301 there, so hreflang and the
// language switcher must name that canonical URL, not the blog translation.
// tamanos itself keeps a single English alternate: /blog/favicon-sizes-guide.html.
const SPANISH_SIZE_PATH = '/es/tamanos-de-favicon.html';
const ALT_PATH_OVERRIDES = {
  'blog/favicon-sizes-guide.html': {
    es: SPANISH_SIZE_PATH,
  },
};

// The Spanish homepage is generated from the English nav, which has no size
// guide item. Inject the link here so a later i18n build does not drop it.
function ensureSpanishHomepageSizeLink($, lang, page) {
  if (lang !== 'es' || page !== 'index.html') return;
  const href = SPANISH_SIZE_PATH;
  const already = $('nav a.nav-link').filter((_, el) => $(el).attr('href') === href);
  if (already.length) return;
  const blog = $('nav a.nav-link').filter((_, el) => {
    const value = $(el).attr('href') || '';
    return value === '/es/blog/' || value === '/es/blog';
  }).first();
  const link = `<a href="${href}" class="nav-link">Tamaño</a>`;
  if (blog.length) blog.after(`\n                ${link}`);
  else $('.lang-dropdown').first().before(`${link}\n                `);
}

function languagePath(page, lang) {
  const override = ALT_PATH_OVERRIDES[page]?.[lang];
  if (override) return override;
  const pagePath = pageToPath(page);
  return lang === 'en' ? pagePath : `/${lang}${pagePath}`;
}

function getArticleRecord(page) {
  const match = page.match(/^blog\/([^/]+)\.html$/);
  if (!match || match[1] === 'index') return null;
  return articlesBySlug.get(match[1]) || null;
}

function applyArticleIndexingPolicy($, article) {
  if (!article || !NOINDEX_ARTICLE_SLUGS.has(article.slug)) return;
  $('meta[name="robots"]').attr('content', 'noindex, follow');
}

function getArticleText(article, field, lang) {
  if (!article) return '';
  const suffix = ARTICLE_LANG_SUFFIX[lang] || 'En';
  return article[`${field}${suffix}`] || article[`${field}En`] || '';
}

function updateArticleJsonLd($, article, lang, pagePath) {
  if (!article) return;
  let node = $('script[type="application/ld+json"]').first();
  const canonical = `${DOMAIN}${lang === 'en' ? '' : `/${lang}`}${pagePath}`;

  if (!node.length) {
    const data = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: getArticleText(article, 'title', lang),
      description: getArticleText(article, 'desc', lang),
      datePublished: article.publishDate,
      dateModified: article.publishDate,
      author: { '@type': 'Organization', name: 'Mzu favicondl' },
      publisher: { '@type': 'Organization', name: 'Mzu favicondl' },
      mainEntityOfPage: canonical,
      inLanguage: SCHEMA_LANG[lang] || lang,
    };
    $('head').append(`<script type="application/ld+json">${JSON.stringify(data, null, 2)}</script>`);
    node = $('script[type="application/ld+json"]').first();
    return;
  }

  try {
    const data = JSON.parse(node.html());
    data.headline = getArticleText(article, 'title', lang);
    data.description = getArticleText(article, 'desc', lang);
    data.mainEntityOfPage = canonical;
    data.inLanguage = SCHEMA_LANG[lang] || lang;
    node.text(JSON.stringify(data, null, 2));
  } catch (error) {
    console.warn(`⚠️  无法更新 ${pagePath} 的 JSON-LD: ${error.message}`);
  }
}

function readDetachedLocaleBody(page, lang) {
  const file = path.join(ROOT, lang, page);
  if (!fs.existsSync(file)) return '';
  const $ = load(fs.readFileSync(file, 'utf-8'), { decodeEntities: false });
  const body = $('.article-body').first();
  return body.length ? (body.html() || '') : '';
}

function findArticleBodyHtml($, lang, page = '') {
  if (lang !== 'en' && DETACHED_TRANSLATION_PAGES.has(page)) {
    const detached = readDetachedLocaleBody(page, lang);
    if (detached.replace(/\s+/g, ' ').trim().length >= 200) return detached;
  }

  const direct = $(`.article-body[data-lang="${lang}"]`).first();
  if (direct.length) return direct.html() || '';

  const template = $(`template[data-article-lang="${lang}"]`).first();
  if (template.length) return template.html() || '';

  if (lang !== 'en') return findArticleBodyHtml($, 'en', page);
  return '';
}

function localizeArticlePage($, article, lang, page) {
  if (!article) return;

  const selectedBody = findArticleBodyHtml($, lang, page);
  const anchor = $('.article-body').first();
  if (anchor.length) {
    anchor.before(`<div class="article-body">${selectedBody}</div>`);
  } else {
    $('article').append(`<div class="article-body">${selectedBody}</div>`);
  }
  $('.article-body[data-lang], template[data-article-lang]').remove();

  const title = getArticleText(article, 'title', lang);
  $('article h1').first().text(title);
  $('article nav span.text-gray-600').first().text(title);

  updateArticleJsonLd($, article, lang, pageToPath(page));
  appendArticleFaqJsonLd($, lang);
}

// Visible <h2 id="faq"> + following h3/p pairs inside an article body become
// FAQPage JSON-LD on the localized page. English source files stay untouched
// because patchEnglishPage does not call this.
function appendArticleFaqJsonLd($, lang) {
  const scripts = $('script[type="application/ld+json"]').toArray();
  for (const el of scripts) {
    try {
      const parsed = JSON.parse($(el).html());
      const types = [].concat(parsed['@type'] || []);
      if (types.includes('FAQPage')) return;
    } catch {
      /* ignore unrelated invalid blocks */
    }
  }

  const heading = $('.article-body h2#faq').first();
  if (!heading.length) return;
  const faq = [];
  let node = heading.next();
  while (node && node.length && !node.is('h2')) {
    if (node.is('h3')) {
      const question = node.text().replace(/\s+/g, ' ').trim();
      const answerEl = node.next();
      if (answerEl.is('p')) {
        const answer = answerEl.text().replace(/\s+/g, ' ').trim();
        if (question && answer) {
          faq.push({
            '@type': 'Question',
            name: question,
            acceptedAnswer: { '@type': 'Answer', text: answer },
          });
        }
      }
    }
    node = node.next();
  }
  if (!faq.length) return;

  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    inLanguage: SCHEMA_LANG[lang] || lang,
    mainEntity: faq,
  };
  $('head').append(`\n    <script type="application/ld+json">${JSON.stringify(data, null, 2)}</script>`);
}

function storeTranslationsAsTemplates($, page = '') {
  if (DETACHED_TRANSLATION_PAGES.has(page)) {
    $('template[data-article-lang]').remove();
    $('.article-body[data-lang]').each(function () {
      if ($(this).attr('data-lang') !== 'en') $(this).remove();
    });
    return;
  }

  const englishBody = $('.article-body[data-lang="en"]').first();
  if (!englishBody.length) return;

  for (const lang of LANGUAGES) {
    const body = $(`.article-body[data-lang="${lang}"]`).first();
    const existingTemplate = $(`template[data-article-lang="${lang}"]`).first();
    if (body.length) {
      if (existingTemplate.length) {
        // A manually reviewed translation body is authoritative. Replacing the
        // old template lets editors correct a published translation without
        // hand-editing the generated localized pages.
        existingTemplate.replaceWith(
          `<template data-article-lang="${lang}">${body.html() || ''}</template>`
        );
      } else {
        englishBody.after(`<template data-article-lang="${lang}">${body.html() || ''}</template>`);
      }
    }
    body.remove();
  }

  englishBody.removeAttr('style');
}

function updateEnglishArticleLabels($, article) {
  if (!article) return;
  const titleByLanguage = Object.fromEntries(
    ALL_LANGS.map((lang) => [lang, getArticleText(article, 'title', lang)])
  );
  // Optional on-page heading. The <title> stays within the ~60 character
  // SERP limit; h1En can be a fuller sentence without changing JSON-LD.
  const visibleHeading = article.h1En || titleByLanguage.en;
  const labels = $('article h1, article nav span.text-gray-600');
  labels.each(function () {
    $(this).text(visibleHeading);
    for (const lang of ALL_LANGS) {
      $(this).attr(`data-${lang}`, lang === 'en' ? visibleHeading : titleByLanguage[lang]);
    }
  });
}

function stripTranslationAttributes($) {
  $('[data-en], [data-zh], [data-ja], [data-ko], [data-es]').each(function () {
    for (const lang of ALL_LANGS) $(this).removeAttr(`data-${lang}`);
  });
}

function switcherDropdown(currentLang, page) {
  const options = ALL_LANGS.map((lang) => {
    const href = languagePath(page, lang);
    const active = lang === currentLang ? ' active' : '';
    return `<a href="${href}" class="lang-option${active}" style="text-decoration:none;"><img src="${flagUrl(lang)}" alt="${FLAGS[lang].name}" decoding="async" style="width:18px;height:18px;"><span>${FLAGS[lang].name}</span></a>`;
  }).join('\n                        ');

  return `<div class="lang-dropdown">
                    <button id="lang-toggle" class="lang-btn">
                        <img class="lang-flag" src="${flagUrl(currentLang)}" alt="${FLAGS[currentLang].name}" decoding="async" style="width:20px;height:20px;">
                        <svg class="w-3 h-3 opacity-40" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                    </button>
                    <div id="lang-menu" class="lang-menu">
                        ${options}
                    </div>
                </div>`;
}

// ─── 移动端语言切换器 ─────────────────────────────
function switcherMobile(currentLang, page) {
  return ALL_LANGS.map((lang) => {
    const href = languagePath(page, lang);
    const active = lang === currentLang ? ' active' : '';
    return `<a href="${href}" class="lang-mobile-btn${active}" style="text-decoration:none;"><img src="${flagUrl(lang)}" alt="${FLAGS[lang].name}" decoding="async" style="width:18px;height:18px;"><span>${FLAGS[lang].name}</span></a>`;
  }).join('\n                    ');
}

// ─── JS/CSS 相对路径改为绝对路径 ───────────────────────
function absolutifyScripts($) {
  $('script[src]').each(function () {
    const src = $(this).attr('src');
    if (!src) return;
    // 跳过已经是绝对路径或外部 CDN
    if (src.startsWith('/') || src.startsWith('http')) return;
    // 相对路径改为绝对路径（如 main.js?v=xxx → /main.js?v=xxx）
    $(this).attr('src', '/' + src);
  });
  $('link[rel="stylesheet"][href]').each(function () {
    const href = $(this).attr('href');
    if (!href) return;
    if (href.startsWith('/') || href.startsWith('http')) return;
    $(this).attr('href', '/' + href);
  });
}

// ─── 内部链接前缀 ──────────────────────────────────────
function prefixLinks($, lang) {
  $('a[href]').each(function () {
    let href = $(this).attr('href');
    if (!href) return;
    // 跳过外部链接、锚点、javascript、mailto
    if (/^(https?:|mailto:|javascript:|#)/i.test(href)) return;
    // 构建可重复执行：先移除已有语言前缀，避免 /ja/zh/blog/... 这类路径。
    href = href.replace(/^\/(zh|ja|ko|es)(?=\/)/, '');
    // favicon-best-size-2026.html 已 301 合并到常青主攻页 favicon-sizes-guide.html
    if (href.startsWith('/blog/favicon-best-size-2026.html')) {
      href = href.replace('/blog/favicon-best-size-2026.html', '/blog/favicon-sizes-guide.html');
      $(this).attr('href', href);
    }
    const baseHref = href.split(/[?#]/)[0];
    // 对 .html 链接、目录链接以及 clean 路由 (/pricing, /sponsor, /brand-kit-api 等) 加语言前缀
    if (
      baseHref.endsWith('.html') ||
      baseHref === '/' ||
      baseHref.endsWith('/') ||
      Object.values(CLEAN_PAGE_PATHS).includes(baseHref)
    ) {
      const prefix = href.startsWith('/') ? `/${lang}` : `/${lang}/`;
      $(this).attr('href', prefix + href);
    }
  });
  if (lang === 'es') {
    const spanishSizeSources = [
      '/es/blog/favicon-sizes-guide.html',
      '/es/blog/favicon-best-size-2026.html',
    ];
    $('a[href]').each(function () {
      let href = $(this).attr('href') || '';
      for (const source of spanishSizeSources) {
        if (!href.startsWith(source)) continue;
        href = href.replace(source, SPANISH_SIZE_PATH);
        $(this).attr('href', href);
      }
    });
  }
}

// ─── 替换文本内容 ───────────────────────────────────────
function translateContent($, lang, strings) {
  $('[data-en]').each(function () {
    const enText = $(this).attr('data-en');
    const inlineTranslation = $(this).attr(`data-${lang}`);
    const translated = inlineTranslation || strings[enText];

    if (translated && $(this).children().length === 0) {
      $(this).text(translated);
    }
  });
}

// ─── 替换 meta 标签 ────────────────────────────────────
function translateMeta($, lang, pageMeta, page, article) {
  // lang 属性
  $('html').attr('lang', lang);

  const blogIndexMeta = page === 'blog/index.html' ? BLOG_INDEX_META[lang] : null;
  const articleTitle = getArticleText(article, 'title', lang);
  const articleDescription = getArticleText(article, 'desc', lang);
  const resolvedMeta = article
    ? {
        // Article titles are keyword-first and carry no brand suffix (it was
        // truncated in SERPs and pushed titles past ~60 characters).
        title: articleTitle,
        description: articleDescription,
        ogTitle: articleTitle,
        ogDescription: articleDescription,
      }
    : (blogIndexMeta || pageMeta);

  // title
  if (resolvedMeta?.title) $('head title').first().text(resolvedMeta.title);

  // meta description
  if (resolvedMeta?.description)
    $('meta[name="description"]').attr('content', resolvedMeta.description);

  // OG
  if (resolvedMeta?.ogTitle || resolvedMeta?.title) {
    const socialTitle = resolvedMeta.ogTitle || resolvedMeta.title;
    $('meta[property="og:title"]').attr('content', socialTitle);
    $('meta[name="twitter:title"]').attr('content', socialTitle);
  }
  if (resolvedMeta?.ogDescription || resolvedMeta?.description) {
    const socialDescription = resolvedMeta.ogDescription || resolvedMeta.description;
    $('meta[property="og:description"]').attr('content', socialDescription);
    $('meta[name="twitter:description"]').attr('content', socialDescription);
  }

  // Canonical + OG URL
  const pagePath = pageToPath(page);
  const langPrefix = lang === 'en' ? '' : `/${lang}`;
  const pageUrl = `${DOMAIN}${langPrefix}${pagePath}`;

  if (page === '404.html') {
    let robots = $('meta[name="robots"]').first();
    if (!robots.length) {
      $('head').append('<meta name="robots" content="noindex, follow">');
      robots = $('meta[name="robots"]').first();
    }
    robots.attr('content', 'noindex, follow');
    $('link[rel="canonical"], link[rel="alternate"][hreflang]').remove();
  } else {
    let canonical = $('link[rel="canonical"]').first();
    if (!canonical.length) {
      $('head').append(`<link rel="canonical" href="${pageUrl}">`);
      canonical = $('link[rel="canonical"]').first();
    }
    canonical.attr('href', pageUrl);
  }

  let ogUrl = $('meta[property="og:url"]').first();
  if (!ogUrl.length) {
    $('head').append(`<meta property="og:url" content="${pageUrl}">`);
    ogUrl = $('meta[property="og:url"]').first();
  }
  ogUrl.attr('content', pageUrl);
}

// ─── 替换语言切换器 ────────────────────────────────────
function replaceSwitcher($, lang, page) {
  // 桌面端：替换 .lang-dropdown
  const desktopDropdown = $('.lang-dropdown').first();
  if (desktopDropdown.length) {
    desktopDropdown.replaceWith(switcherDropdown(lang, page));
  }

  // 移动端：替换 .lang-mobile-group
  const mobileGroup = $('.lang-mobile-group');
  if (mobileGroup.length) {
    mobileGroup.html(switcherMobile(lang, page));
  }
}

function localizeBlocks($, lang) {
  $('[data-i18n-block]').each(function () {
    const name = $(this).attr('data-i18n-block');
    const file = path.join(BLOCKS_DIR, lang, `${name}.html`);
    if (name && /^[a-z0-9-]+$/.test(name) && fs.existsSync(file)) {
      $(this).replaceWith(fs.readFileSync(file, 'utf-8').trim());
    } else {
      console.warn(`⚠️  ${lang}: no translation for block "${name}", block removed`);
      $(this).remove();
    }
  });
}

// Structured data marked data-i18n-jsonld is rebuilt from the localized page
// itself, so the JSON-LD always matches the visible translated text:
// FAQPage from the "#faq" section (h3 question + p answer), WebApplication
// name/description from the h1 and meta description, BreadcrumbList names from
// the visible breadcrumb, and every URL moved to the language prefix.
function localizeStructuredData($, lang) {
  const prefix = `${DOMAIN}/${lang}`;
  const localUrl = (url) => (typeof url === 'string' && url.startsWith(`${DOMAIN}/`) && !/^https:\/\/favicondl\.com\/(zh|ja|ko|es)\//.test(url)
    ? prefix + url.slice(DOMAIN.length)
    : url);
  const clean = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  $('script[type="application/ld+json"][data-i18n-jsonld]').each(function () {
    let data;
    try { data = JSON.parse($(this).html()); } catch (error) {
      console.warn(`⚠️  ${lang}: invalid data-i18n-jsonld block removed: ${error.message}`);
      $(this).remove();
      return;
    }
    const faq = [];
    $('#faq').nextAll('div').first().children('div').each(function () {
      const q = clean($(this).children('h3').first().text());
      const a = clean($(this).children('p').text());
      if (q && a) faq.push({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } });
    });
    const crumbs = $('nav').filter((_, el) => $(el).children('a, span').length >= 2 && !$(el).find('.lang-dropdown').length)
      .first().children('a, span:not(.mx-2)').toArray().map((el) => clean($(el).text()));
    const nodes = Array.isArray(data['@graph']) ? data['@graph'] : [data];
    const kept = [];
    for (const node of nodes) {
      if (node['@type'] === 'FAQPage') {
        if (!faq.length) continue;
        node.mainEntity = faq;
      } else if (node['@type'] === 'WebApplication') {
        node.name = clean($('h1').first().text()) || node.name;
        node.description = $('meta[name="description"]').attr('content') || node.description;
        node.url = localUrl(node.url);
      } else if (node['@type'] === 'BreadcrumbList') {
        (node.itemListElement || []).forEach((item, i) => {
          if (crumbs[i]) item.name = crumbs[i];
          item.item = localUrl(item.item);
        });
      }
      node.inLanguage = SCHEMA_LANG[lang] || lang;
      kept.push(node);
    }
    if (!kept.length) { $(this).remove(); return; }
    const out = Array.isArray(data['@graph']) ? { ...data, '@graph': kept } : kept[0];
    $(this).removeAttr('data-i18n-jsonld');
    $(this).text(`\n${JSON.stringify(out, null, 2)}\n    `);
  });
}

// ─── 构建单个语言页面 ──────────────────────────────────
function buildPage(html, lang, page, translations) {
  const $ = load(html, { decodeEntities: false });
  const t = translations[lang];
  const pageName = page.replace('.html', '');
  const article = getArticleRecord(page);

  // 0a. Localized long-form blocks (see BLOCKS_DIR).
  localizeBlocks($, lang);

  // 0. English-only blocks (e.g. long-form homepage guide + FAQPage JSON-LD)
  //    have no translations yet; drop them from localized pages instead of
  //    shipping untranslated English text.
  $('[data-i18n-only="en"]').remove();

  // 1. Meta 标签
  translateMeta($, lang, t._pages?.[pageName], page, article);
  applyArticleIndexingPolicy($, article);

  // 2. 文本内容替换
  translateContent($, lang, t._strings || {});
  localizeStructuredData($, lang);

  // 每个语言 URL 只输出对应语言正文，避免五份正文同时进入索引。
  localizeArticlePage($, article, lang, page);
  injectBlogCommercialLinks($, lang, article);

  // 3. hreflang（先移除已有的，保证幂等）
  $('link[rel="alternate"][hreflang]').remove();
  if (page !== '404.html') $('link[rel="canonical"]').after(hreflangTags(page));

  // 4. JS/CSS 相对路径改绝对路径
  absolutifyScripts($);

  // 5. 内部链接加前缀（必须在替换切换器之前执行）
  prefixLinks($, lang);

  // 6. 语言切换器（在 prefixLinks 之后，避免切换器链接被二次加前缀）
  replaceSwitcher($, lang, page);

  // 输出页不再携带其他语言的 data-* 文案，减少重复文本与错误抓取。
  stripTranslationAttributes($);
  ensureSpanishHomepageSizeLink($, lang, page);

  // 输出（支持子目录如 blog/index.html）
  const outFile = path.join(ROOT, lang, page);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, normalizeHtmlOutput($.html()), 'utf-8');
}

function normalizeHtmlOutput(html) {
  const protectedBlocks = [];
  const masked = html.replace(/<(pre|template|textarea)\b[\s\S]*?<\/\1>/gi, (block) => {
    const token = `\uE000FAVICONDL_BLOCK_${protectedBlocks.length}\uE001`;
    protectedBlocks.push(block.replace(/[ \t]+(?=\r?\n|$)/g, ''));
    return token;
  });

  const normalized = masked
    .replace(/[ \t]+(?=\r?\n|$)/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();

  const restored = normalized.replace(/\uE000FAVICONDL_BLOCK_(\d+)\uE001/g, (_, index) => (
    protectedBlocks[Number(index)]
  ));

  return `${restored}\n`;
}

// ─── 给英文根页面注入 hreflang + 多语言切换器 ─────────
function patchEnglishPage(html, page) {
  const $ = load(html, { decodeEntities: false });
  const article = getArticleRecord(page);

  // 如果已经有 hreflang，先移除（幂等）
  $('link[rel="alternate"][hreflang]').remove();

  // 先补齐 canonical / OG URL，404 则保持 noindex 且不设 canonical。
  translateMeta($, 'en', null, page, article);

  // 注入 hreflang
  if (page !== '404.html') $('link[rel="canonical"]').after(hreflangTags(page));

  // 替换语言切换器
  replaceSwitcher($, 'en', page);

  // 英文源页保留英文正文；其他语言译文放入 template，供后续构建使用但不渲染。
  if (article) {
    storeTranslationsAsTemplates($, page);
    addContextualToolLink($);
    injectBlogCommercialLinks($, 'en', article);
    updateEnglishArticleLabels($, article);
    updateArticleJsonLd($, article, 'en', pageToPath(page));
    applyArticleIndexingPolicy($, article);
  }

  return normalizeHtmlOutput($.html());
}

// ─── 复制静态资源软链接 ────────────────────────────────
function ensureSharedAssets(lang) {
  // 各语言目录需要能访问到 /favicons/、/blog/ 等资源
  // 因为 Vercel 是静态服务，语言目录下的页面用的是绝对路径 /favicons/...
  // 所以不需要复制资源，绝对路径直接指向根目录
}

// ─── 清理语言目录中的过期 JS 文件 ─────────────────────────
function cleanOldJsFiles(lang) {
  const jsFiles = ['main.js', 'tools.js'];
  const outDir = path.join(ROOT, lang);
  for (const file of jsFiles) {
    const dest = path.join(outDir, file);
    if (fs.existsSync(dest)) {
      fs.unlinkSync(dest);
    }
  }
}

// ─── 主流程 ─────────────────────────────────────────────
async function main() {
  console.log('🌐 i18n Build — 开始生成多语言页面\n');
  console.log(`   语言: ${ALL_LANGS.join(', ')}`);
  console.log(`   页面: ${PAGES.join(', ')}\n`);

  const translations = loadTranslations();
  let totalPages = 0;

  for (const page of PAGES) {
    const srcPath = path.join(ROOT, page);
    if (!fs.existsSync(srcPath)) {
      console.log(`⚠️  跳过 ${page}（文件不存在）`);
      continue;
    }
    // Strip BOM if present, so cheerio parses <head> correctly
    const rawBuf = fs.readFileSync(srcPath);
    const html = normalizeInternalLinks(rawBuf[0] === 0xEF && rawBuf[1] === 0xBB && rawBuf[2] === 0xBF
      ? rawBuf.slice(3).toString('utf-8')
      : rawBuf.toString('utf-8'));

    // 为每种目标语言生成页面
    for (const lang of LANGUAGES) {
      buildPage(html, lang, page, translations);
      totalPages++;
    }

    // 更新英文根页面（注入 hreflang + 多语言切换器）
    const patchedEnglish = patchEnglishPage(html, page);
    fs.writeFileSync(srcPath, patchedEnglish, { encoding: 'utf-8' });

    console.log(`✅ ${page} → en(patched), ${LANGUAGES.join(', ')}`);
  }

  // 清理旧的 JS 重定向文件（不再需要）
  for (const lang of LANGUAGES) {
    ensureSharedAssets(lang);
    cleanOldJsFiles(lang);
  }

  // ─── 博客页面 ────────────────────────────────
  const blogDir = path.join(ROOT, 'blog');
  if (fs.existsSync(blogDir)) {
    const blogFiles = fs.readdirSync(blogDir)
      .filter(f => f.endsWith('.html'));
    console.log(`\n   博客页面: ${blogFiles.join(', ')}\n`);

    for (const file of blogFiles) {
      const blogPage = `blog/${file}`;  // 如 'blog/index.html'
      const srcPath = path.join(ROOT, blogPage);
      const rawBlogBuf = fs.readFileSync(srcPath);
      const html = normalizeInternalLinks(rawBlogBuf[0] === 0xEF && rawBlogBuf[1] === 0xBB && rawBlogBuf[2] === 0xBF
        ? rawBlogBuf.slice(3).toString('utf-8')
        : rawBlogBuf.toString('utf-8'));

      for (const lang of LANGUAGES) {
        buildPage(html, lang, blogPage, translations);
        totalPages++;
      }

      // 给英文博客页注入 hreflang + 切换器
      const patchedBlog = patchEnglishPage(html, blogPage);
      fs.writeFileSync(srcPath, patchedBlog, { encoding: 'utf-8' });

      console.log(`✅ ${blogPage} → en(patched), ${LANGUAGES.join(', ')}`);
    }
  }

  console.log(`\n🎉 完成！共生成 ${totalPages} 个多语言页面`);
  console.log('   目录:', LANGUAGES.map((l) => `/${l}/`).join(', '));
}

main().catch((err) => {
  console.error('❌ 构建失败:', err);
  process.exit(1);
});
