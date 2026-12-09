/**
 * Mzu favicondl - 即时网站图标获取器
 * 主页核心功能模块
 * 
 * 功能：
 * - 多源Favicon获取（Google、DuckDuckGo、直接获取）
 * - 实时预览
 * - 多格式下载
 * - 中英文切换
 */

class FaviconTool {
    constructor() {
        this.currentDomain = '';
        this.currentSize = 32;
        this.currentLang = this.loadSavedLanguage();
        this.faviconCache = new Map(); // 缓存已获取的favicon
        this.workerBaseUrl = this.initWorkerBaseUrl();
        this.apiBase = this.initApiBase();
        this.candidateCache = new Map(); // domain -> icon candidates from /api/extract
        this.iconMetaCache = new Map(); // domain -> native size of the chosen icon
        this.iconMeta = null;
        this.currentPreviewUrl = '';
        this.selectedIconUrl = '';
        this.fetchSeq = 0;
        this.init();
    }

    loadSavedLanguage() {
        const SUPPORTED = ['en', 'zh', 'ja', 'ko', 'es'];
        // 1. 优先从 URL 路径检测语言（/zh/、/ja/ 等）
        try {
            const pathMatch = window.location.pathname.match(/^\/(zh|ja|ko|es)(\/|$)/);
            if (pathMatch) return pathMatch[1];
        } catch {}
        // 2. 查询参数（兼容旧链接）
        try {
            const url = new URL(window.location.href);
            const fromQuery = String(url.searchParams.get('lang') || '').trim();
            if (SUPPORTED.includes(fromQuery)) return fromQuery;
        } catch {}
        // 3. localStorage
        const STORAGE_KEY = 'mzu_favicondl_lang';
        try {
            const saved = String(localStorage.getItem(STORAGE_KEY) || '').trim();
            if (saved === 'zh' || saved === 'en') return saved;
        } catch {}
        return 'en';
    }

    // 全局点击拦截器（URL 路由模式下已不需要加 ?lang= 参数）
    setupLangInterceptor() {
        // 如果当前在语言子目录（/zh/、/ja/ 等），不再拦截链接
        // 因为链接已经是正确的 URL 路由形式
        if (/^\/(zh|ja|ko|es)(\/|$)/.test(window.location.pathname)) return;
        // 仅对英文根页面保留旧的 ?lang= 兼容逻辑
        document.addEventListener('click', (e) => {
            const a = e.target.closest('a[href]');
            if (!a) return;
            const href = a.getAttribute('href') || '';
            if (!href || href.startsWith('#')) return;
            if (/^(https?:|mailto:|javascript:)/i.test(href)) return;
            if (!/\.html(\?|#|$)/i.test(href)) return;

            e.preventDefault();
            try {
                const url = new URL(href, window.location.href);
                url.searchParams.set('lang', this.currentLang);
                try {
                    const w = new URL(window.location.href).searchParams.get('worker');
                    if (w) url.searchParams.set('worker', w);
                } catch {}
                window.location.href = url.href;
            } catch {
                window.location.href = a.href;
            }
        });
    }

    // 更新语言下拉菜单的显示状态
    updateLangDropdown() {
        const FLAGS = {
            en: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/1f1fa-1f1f8.svg',
            zh: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/1f1e8-1f1f3.svg',
            ja: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/1f1ef-1f1f5.svg',
            ko: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/1f1f0-1f1f7.svg',
            es: 'https://cdn.jsdelivr.net/gh/twitter/twemoji@14.0.2/assets/svg/1f1ea-1f1f8.svg',
        };
        const flagSrc = FLAGS[this.currentLang] || FLAGS.en;
        document.querySelectorAll('.lang-flag').forEach(el => {
            el.src = flagSrc;
        });
        document.querySelectorAll('.lang-option').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.lang === this.currentLang);
        });
        document.querySelectorAll('.lang-mobile-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.lang === this.currentLang);
        });
    }

    saveLanguagePreference() {
        const STORAGE_KEY = 'mzu_favicondl_lang';
        try {
            localStorage.setItem(STORAGE_KEY, this.currentLang);
        } catch {
        }
    }

    init() {
        this.bindEvents();
        this.updateLanguage();
        this.updateLangDropdown();
        this.setupLangInterceptor();
        window.faviconTool = this;
    }

    initWorkerBaseUrl() {
        const STORAGE_KEY = 'mzu_favicondl_worker_base';
        const DEFAULT_WORKER_BASE = 'https://icy-glade-6d04favicon.sweeyeah.workers.dev';

        try {
            const url = new URL(window.location.href);
            const fromQuery = (url.searchParams.get('worker') || '').trim();
            if (fromQuery) {
                if (/^(off|0|false)$/i.test(fromQuery)) {
                    try {
                        localStorage.removeItem(STORAGE_KEY);
                    } catch {
                    }
                    return '';
                }
                const normalized = this.normalizeWorkerBaseUrl(fromQuery);
                if (normalized) {
                    localStorage.setItem(STORAGE_KEY, normalized);
                    return normalized;
                }
            }
        } catch {
        }

        try {
            const saved = (localStorage.getItem(STORAGE_KEY) || '').trim();
            const normalizedSaved = this.normalizeWorkerBaseUrl(saved);
            if (normalizedSaved) return normalizedSaved;
        } catch {
        }

        return this.normalizeWorkerBaseUrl(DEFAULT_WORKER_BASE);
    }

    normalizeWorkerBaseUrl(value) {
        const s = String(value || '').trim();
        if (!s) return '';
        try {
            const u = new URL(s);
            u.hash = '';
            u.search = '';
            u.pathname = '';
            return u.toString().replace(/\/$/, '');
        } catch {
            return '';
        }
    }

    async fetchJsonWithTimeout(url, timeoutMs = 8000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
            if (!res.ok) return null;
            return await res.json();
        } catch {
            return null;
        } finally {
            clearTimeout(timer);
        }
    }

    // Same-origin API (Vercel function) when the page is served over http(s);
    // the legacy Cloudflare Worker is only used if that is unavailable.
    initApiBase() {
        try {
            const { protocol, origin } = window.location;
            if (protocol === 'http:' || protocol === 'https:') return origin;
        } catch {
        }
        return 'https://favicondl.com';
    }

    iconMetaFrom(data) {
        if (!data) return null;
        const vector = !!data.vector || data.format === 'svg';
        return {
            vector,
            width: vector ? null : (data.nativeWidth || data.width || null),
            height: vector ? null : (data.nativeHeight || data.height || null),
            format: data.nativeFormat || data.format || null,
        };
    }

    rememberIconMeta(domain, data) {
        const meta = this.iconMetaFrom(data);
        this.iconMeta = meta;
        if (domain && meta) this.iconMetaCache.set(this.cleanDomain(domain), meta);
        return meta;
    }

    async fetchFaviconViaWorker(domain, size) {
        const sz = typeof size === 'number' ? size : 128;
        if (this.apiBase) {
            // Omit size so the preview and download use the original file.
            // The selected size is applied in the browser, with a warning when
            // it is larger than this native image.
            const apiUrl = `${this.apiBase}/api/extract?url=${encodeURIComponent(domain)}&format=json`;
            const apiData = await this.fetchJsonWithTimeout(apiUrl, 14000);
            if (apiData && apiData.ok) {
                if (Array.isArray(apiData.candidates)) {
                    this.candidateCache.set(this.cleanDomain(domain), apiData.candidates);
                }
                return apiData;
            }
        }
        const base = this.workerBaseUrl;
        if (!base) return null;
        const url = `${base}/api/favicon?domain=${encodeURIComponent(domain)}&size=${encodeURIComponent(sz)}`;
        const data = await this.fetchJsonWithTimeout(url, 8000);
        if (!data || !data.ok) return null;
        return data;
    }

    // ==================== 事件绑定 ====================
    bindEvents() {
        // 域名输入
        const domainInput = document.getElementById('domain-input');
        if (domainInput) {
            // 使用防抖处理输入
            let debounceTimer;
            domainInput.addEventListener('input', (e) => {
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => this.handleDomainInput(e, false), 700);
            });
            domainInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    clearTimeout(debounceTimer);
                    this.handleDomainInput(e, true);
                }
            });
        }

        // 尺寸选择
        document.querySelectorAll('input[name="size"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                this.currentSize = Number(e.target.value) || 32;
                const exportToggle = document.getElementById('export-size-toggle');
                if (exportToggle) exportToggle.checked = true;
                if (this.currentDomain && this.currentPreviewUrl) {
                    this.showPreview(this.currentPreviewUrl);
                    return;
                }
                if (this.currentDomain) {
                    this.fetchFavicon();
                } else {
                    this.updateDownloadUi();
                }
            });
        });

        document.getElementById('export-size-toggle')?.addEventListener('change', () => {
            this.updateSizeNotes();
            this.updateDownloadUi();
        });

        // 复制按钮
        document.getElementById('copy-url-btn')?.addEventListener('click', () => {
            const url = document.getElementById('api-url')?.textContent;
            if (url) this.copyToClipboard(url, {
                event: 'copy_snippet',
                snippet_type: 'direct_url',
                snippet_language: 'url',
                tool: 'homepage',
            });
        });

        document.getElementById('copy-html-btn')?.addEventListener('click', () => {
            const html = document.getElementById('html-code')?.textContent;
            if (html) this.copyToClipboard(html, {
                event: 'copy_snippet',
                snippet_type: 'favicon_html',
                snippet_language: 'html',
                tool: 'homepage',
            });
        });

        document.getElementById('hero-embed-copy-btn')?.addEventListener('click', () => {
            const code = document.getElementById('hero-embed-code')?.textContent;
            if (code) this.copyToClipboard(code, {
                event: 'copy_snippet',
                snippet_type: 'hero_embed_img',
                snippet_language: 'html',
                tool: 'homepage',
            });
        });

        // 下载和重置按钮
        document.getElementById('download-btn')?.addEventListener('click', () => this.downloadFavicon());
        document.getElementById('new-search-btn')?.addEventListener('click', () => this.resetForm());

        // 移动端菜单
        document.getElementById('mobile-menu-button')?.addEventListener('click', () => {
            document.getElementById('mobile-menu')?.classList.toggle('hidden');
        });

        // 语言切换
        const langToggle = document.getElementById('lang-toggle');
        const langMenu = document.getElementById('lang-menu');
        if (langToggle && langMenu) {
            langToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                langMenu.classList.toggle('show');
            });
            document.addEventListener('click', () => langMenu.classList.remove('show'));
            langMenu.addEventListener('click', (e) => e.stopPropagation());
        }
        document.querySelectorAll('.lang-option, .lang-mobile-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const lang = btn.dataset.lang;
                if (lang) this.setLanguage(lang);
            });
        });
    }

    // ==================== 域名处理 ====================
    handleDomainInput(e, forceRefresh = false) {
        let domain = e.target.value.trim();
        
        // 清理域名格式
        domain = this.cleanDomain(domain);
        
        if (domain && this.isValidDomain(domain)) {
            this.currentDomain = domain;
            this.fetchFavicon(forceRefresh);
        }
    }

    async downloadFirstAvailableBlob(urls, makeTransparent, targetSize) {
        for (const url of urls) {
            try {
                const response = await fetch(url, { cache: 'no-store' });
                if (!response.ok) continue;
                const blob = await response.blob();
                const finalBlob = await this.normalizeIconBlob(blob, makeTransparent, targetSize);
                if (finalBlob) return finalBlob;
            } catch {
            }
        }
        return null;
    }

    async writeBlobToFileHandle(handle, blob) {
        try {
            const writable = await handle.createWritable();
            await writable.write(await blob.arrayBuffer());
            await writable.close();
            return true;
        } catch {
            try {
                const writable = await handle.createWritable();
                await writable.close();
            } catch {
            }
            return false;
        }
    }

    cleanDomain(domain) {
        // 移除协议前缀
        domain = domain.replace(/^https?:\/\//i, '');
        // 移除www前缀（可选）
        domain = domain.replace(/^www\./, '');
        // 移除路径
        domain = domain.split('/')[0];
        // 移除端口
        domain = domain.split(':')[0];
        return domain.toLowerCase();
    }

    isValidDomain(domain) {
        // 简单的域名验证
        if (!domain || domain.length < 3) return false;
        if (!domain.includes('.')) return false;
        // 基本格式检查
        const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/;
        return domainRegex.test(domain);
    }

    // ==================== Favicon 获取 ====================
    
    /**
     * 获取Favicon的多个来源
     * 按优先级尝试不同的服务
     */
    getFaviconSources(domain, size, requestedSz) {
        const base = typeof size === 'number' ? size : 32;
        const sz = typeof requestedSz === 'number' ? requestedSz : base;
        return [
            // Google Favicon服务 - 最可靠
            `https://www.google.com/s2/favicons?domain=${domain}&sz=${sz}`,
            `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`https://${domain}`)}&sz=${sz}`,
            `https://www.google.com/s2/favicons?domain_url=${encodeURIComponent(`http://${domain}`)}&sz=${sz}`,
            // DuckDuckGo - 备选
            `https://icons.duckduckgo.com/ip3/${domain}.ico`,
            // 直接获取网站favicon
            `https://${domain}/favicon.ico`,
            `https://${domain}/favicon.png`,
            `https://${domain}/apple-touch-icon.png`,
            `https://${domain}/apple-touch-icon-precomposed.png`,
            `https://${domain}/android-chrome-192x192.png`,
            `https://${domain}/android-chrome-512x512.png`,
            `http://${domain}/favicon.ico`,
            `http://${domain}/favicon.png`,
            `http://${domain}/apple-touch-icon.png`,
            `http://${domain}/apple-touch-icon-precomposed.png`,
            `http://${domain}/android-chrome-192x192.png`,
            `http://${domain}/android-chrome-512x512.png`,
            // 使用t3.gstatic.com（Google另一个服务）
            `https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=${sz}`,
            `https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=http://${domain}&size=${sz}`
        ];
    }

    withCacheBust(url) {
        // t, v and _ are stripped by the API and only created a unique CDN miss.
        // Enter still skips the in-page cache via forceRefresh.
        return url;
    }

    getDomainVariants(domain) {
        const d = String(domain || '').trim();
        if (!d) return [];
        const variants = [d];
        if (!d.startsWith('www.')) {
            variants.push(`www.${d}`);
        }
        return Array.from(new Set(variants));
    }

    async fetchTextThroughJina(targetUrl) {
        try {
            const url = `https://r.jina.ai/${targetUrl}`;
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 8000);
            const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
            clearTimeout(timer);
            if (!res.ok) return '';
            return await res.text();
        } catch {
            return '';
        }
    }

    async fetchTextThroughAllOrigins(targetUrl) {
        try {
            const url = `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`;

            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 8000);
            const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
            clearTimeout(timer);

            if (!res.ok) return '';
            const data = await res.json();
            return typeof data?.contents === 'string' ? data.contents : '';
        } catch {
            return '';
        }
    }

    async fetchPageHtmlViaProxy(pageUrl) {
        const html = await this.fetchTextThroughAllOrigins(pageUrl);
        if (html) return html;
        return await this.fetchTextThroughJina(pageUrl);
    }

    extractIconUrlsFromHtml(html, baseUrl) {
        const out = [];
        const add = (u) => {
            try {
                const abs = new URL(u, baseUrl).toString();
                out.push(abs);
            } catch {
            }
        };

        const linkTagRegex = /<link\b[^>]*>/gi;
        const relRegex = /\brel\s*=\s*(["'])(.*?)\1/i;
        const hrefRegex = /\bhref\s*=\s*(["'])(.*?)\1/i;

        for (const tag of html.match(linkTagRegex) || []) {
            const relMatch = tag.match(relRegex);
            const hrefMatch = tag.match(hrefRegex);
            if (!relMatch || !hrefMatch) continue;
            const rel = String(relMatch[2] || '').toLowerCase();
            if (!rel.includes('icon')) continue;
            add(hrefMatch[2]);
        }

        const metaTagRegex = /<meta\b[^>]*>/gi;
        const propRegex = /\bproperty\s*=\s*(["'])(.*?)\1/i;
        const contentRegex = /\bcontent\s*=\s*(["'])(.*?)\1/i;

        for (const tag of html.match(metaTagRegex) || []) {
            const propMatch = tag.match(propRegex);
            const contentMatch = tag.match(contentRegex);
            if (!propMatch || !contentMatch) continue;
            const prop = String(propMatch[2] || '').toLowerCase();
            if (prop === 'og:image') {
                add(contentMatch[2]);
            }
        }

        return Array.from(new Set(out));
    }

    async discoverIconUrlsFromSite(domain) {
        const candidates = [];
        const pages = [`https://${domain}/`, `http://${domain}/`];
        for (const pageUrl of pages) {
            const html = await this.fetchPageHtmlViaProxy(pageUrl);
            if (!html) continue;
            const found = this.extractIconUrlsFromHtml(html, pageUrl);
            for (const u of found) candidates.push(u);
        }
        return Array.from(new Set(candidates));
    }

    async resolveFirstFaviconUrl(domain, size, forceRefresh) {
        const requestedSize = typeof size === 'number' ? size : 32;
        const fetchSz = Math.min(512, Math.max(64, requestedSize * 4));

        const domains = this.getDomainVariants(domain);

        let workerLowQualityFallback = '';
        let fallbackMeta = null;
        const isFallbackSource = (source) => {
            const name = String(source || '').toLowerCase();
            return name === 'google_s2' || name === 'duckduckgo';
        };

        for (const d of domains.slice(0, 1)) {
            const workerData = await this.fetchFaviconViaWorker(d, fetchSz);
            if (workerData?.proxyUrl) {
                if (isFallbackSource(workerData.source)) {
                    workerLowQualityFallback = workerLowQualityFallback || workerData.proxyUrl;
                    fallbackMeta = fallbackMeta || this.iconMetaFrom(workerData);
                } else {
                    this.rememberIconMeta(d, workerData);
                    return forceRefresh ? this.withCacheBust(workerData.proxyUrl) : workerData.proxyUrl;
                }
            }
            if (workerData?.iconUrl) {
                if (isFallbackSource(workerData.source)) {
                    workerLowQualityFallback = workerLowQualityFallback || workerData.iconUrl;
                    fallbackMeta = fallbackMeta || this.iconMetaFrom(workerData);
                } else {
                    this.rememberIconMeta(d, workerData);
                    return forceRefresh ? this.withCacheBust(workerData.iconUrl) : workerData.iconUrl;
                }
            }
        }

        const discoveredPromise = Promise.all(domains.map((d) => this.discoverIconUrlsFromSite(d)))
            .then((arr) => Array.from(new Set(arr.flat())))
            .catch(() => []);

        const allSources = Array.from(
            new Set(
                domains.flatMap((d) => {
                    const sourcesHi = this.getFaviconSources(d, size, fetchSz);
                    const sourcesLo = this.getFaviconSources(d, size, requestedSize);
                    return [...sourcesHi, ...sourcesLo];
                })
            )
        );

        const isAggregator = (u) =>
            u.includes('www.google.com/s2/favicons') ||
            u.includes('icons.duckduckgo.com/ip3/') ||
            u.includes('t3.gstatic.com/faviconV2');

        const primarySources = allSources.filter((u) => !isAggregator(u));
        const aggregatorSources = allSources.filter((u) => isAggregator(u));

        const maxPrimaryTries = 18;
        let tries = 0;

        for (const url of primarySources) {
            if (tries >= maxPrimaryTries) break;
            tries++;
            try {
                await this.preloadImageWithTimeout(url, 2500);
                this.iconMeta = null;
                return url;
            } catch {
            }
        }

        const discovered = await discoveredPromise;
        if (discovered.length) {
            const discoveredToTry = discovered.flatMap((u) => {
                const out = [];
                out.push(forceRefresh ? this.withCacheBust(u) : u);
                out.push(this.buildProxyUrl(u));
                out.push(forceRefresh ? this.withCacheBust(this.buildProxyUrl(u)) : this.buildProxyUrl(u));
                return out;
            });

            for (const url of discoveredToTry) {
                try {
                    await this.preloadImageWithTimeout(url, 2500);
                    this.iconMeta = null;
                    return url;
                } catch {
                }
            }
        }

        // 最后回退：聚合器服务（Google S2 / DuckDuckGo / gstatic）
        for (const url of aggregatorSources) {
            try {
                const finalUrl = forceRefresh ? this.withCacheBust(url) : url;
                await this.preloadImageWithTimeout(finalUrl, 2500);
                this.iconMeta = null;
                return finalUrl;
            } catch {}
            try {
                const proxyUrl = forceRefresh ? this.withCacheBust(this.buildProxyUrl(url)) : this.buildProxyUrl(url);
                await this.preloadImageWithTimeout(proxyUrl, 2500);
                this.iconMeta = null;
                return proxyUrl;
            } catch {}
        }

        if (workerLowQualityFallback) {
            this.iconMeta = fallbackMeta;
            if (fallbackMeta) this.iconMetaCache.set(this.cleanDomain(domain), fallbackMeta);
            return forceRefresh ? this.withCacheBust(workerLowQualityFallback) : workerLowQualityFallback;
        }

        return null;
    }

    async fetchFavicon(forceRefresh = false) {
        if (!this.currentDomain) return;

        this.showLoading(false);
        this.hideError();

        // 检查缓存
        const cacheKey = this.currentDomain;
        if (!forceRefresh && this.faviconCache.has(cacheKey)) {
            this.selectedIconUrl = '';
            this.iconMeta = this.iconMetaCache.get(this.currentDomain) || this.iconMeta;
            const cachedUrl = this.faviconCache.get(cacheKey);
            this.currentPreviewUrl = cachedUrl;
            this.showPreview(cachedUrl);
            this.renderCandidates(this.candidateCache.get(this.currentDomain) || [], cachedUrl);
            this.showLoading(false);
            return;
        }

        const seq = ++this.fetchSeq;
        this.selectedIconUrl = '';
        this.iconMeta = null;
        this.renderCandidates([]);
        const quickUrl = this.getQuickFaviconUrl(this.currentDomain, this.currentSize);
        this.showPreview(quickUrl);

        try {
            const faviconUrl = await this.resolveFirstFaviconUrl(this.currentDomain, this.currentSize, forceRefresh);
            if (seq !== this.fetchSeq) return;

            if (!faviconUrl) {
                const fetchErrMsgs = {
                    zh: '无法抓取该网站的图标：目标网站可能开启了防爬虫/人机验证（WAF）、需要登录访问，或未公开提供 favicon。请检查网址是否正确，或直接输入主域名（如 example.com）重试。',
                    en: 'Could not fetch this site\'s favicon: the target website may be blocking automated requests (anti-bot/WAF protection), require login, or not publish a favicon. Please check the URL or try the root domain (e.g. example.com).',
                    ja: 'このサイトのファビコンを取得できませんでした。対象サイトがボット対策（WAF）で自動アクセスをブロックしているか、ログインが必要、またはファビコンを公開していない可能性があります。URLを確認するか、ルートドメイン（例: example.com）でお試しください。',
                    ko: '이 사이트의 파비콘을 가져올 수 없습니다. 대상 웹사이트가 봇 차단(WAF)으로 자동 요청을 막고 있거나, 로그인이 필요하거나, 파비콘을 제공하지 않을 수 있습니다. URL을 확인하거나 루트 도메인(예: example.com)으로 다시 시도해 보세요.',
                    es: 'No se pudo obtener el favicon de este sitio: es posible que el sitio web de destino bloquee solicitudes automáticas (protección antibots/WAF), requiera inicio de sesión o no publique un favicon. Comprueba la URL o prueba con el dominio raíz (p. ej., example.com).',
                };
                this.showError(fetchErrMsgs[this.currentLang] || fetchErrMsgs.en);
                return;
            }

            this.faviconCache.set(cacheKey, faviconUrl);
            this.currentPreviewUrl = faviconUrl;
            this.renderCandidates(this.candidateCache.get(this.currentDomain) || [], faviconUrl);
            if (this.isAggregatorUrl(faviconUrl) && !this.isAggregatorUrl(quickUrl)) {
                return;
            }
            if (faviconUrl !== quickUrl) {
                this.showPreview(faviconUrl);
            }
        } catch {
        }
    }

    preloadImage(url, useCors = false) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            // 只有在需要Canvas操作时才设置crossOrigin
            if (useCors) {
                img.crossOrigin = 'anonymous';
            }
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Image load failed'));
            img.src = url;
        });
    }

    preloadImageWithTimeout(url, timeoutMs = 2500) {
        return new Promise((resolve, reject) => {
            let done = false;
            const img = new Image();

            const timer = setTimeout(() => {
                if (done) return;
                done = true;
                try {
                    img.src = '';
                } catch {
                }
                reject(new Error('Image load timeout'));
            }, timeoutMs);

            img.onload = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(img);
            };
            img.onerror = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                reject(new Error('Image load failed'));
            };
            img.src = url;
        });
    }

    buildFaviconUrl(domain, size) {
        const sz = typeof size === 'number' ? size : 32;
        return `https://www.google.com/s2/favicons?domain=${domain}&sz=${sz}`;
    }

    getQuickFaviconUrl(domain, size) {
        const sz = typeof size === 'number' ? size : 32;
        const normalized = this.cleanDomain(domain);

        const builtin = {
            'chatgpt.com': '/favicon/chatgpt/files/png-48x48-03.png',
        };

        if (normalized && builtin[normalized]) {
            return builtin[normalized];
        }

        try {
            const raw = localStorage.getItem('mzu_favicondl_favicon_overrides') || '';
            const overrides = raw ? JSON.parse(raw) : null;
            const hit = overrides && normalized && overrides[normalized];
            if (hit) {
                return String(hit);
            }
        } catch {
        }

        return this.buildFaviconUrl(normalized || domain, sz);
    }

    isAggregatorUrl(u) {
        const s = String(u || '');
        return (
            s.includes('www.google.com/s2/favicons') ||
            s.includes('icons.duckduckgo.com/ip3/') ||
            s.includes('t3.gstatic.com/faviconV2')
        );
    }

    // ==================== 预览显示 ====================
    updateSizeNotes() {
        const note = document.getElementById('native-size-note');
        const warning = document.getElementById('upscale-warning');
        if (!note && !warning) return;

        const lang = this.currentLang || 'en';
        const meta = this.iconMeta;
        const selected = typeof this.currentSize === 'number' ? this.currentSize : 32;
        const exportOn = this.isExportSizeEnabled();

        const nativeLabel = {
            en: (w, h) => `Native size: ${w}×${h}`,
            zh: (w, h) => `原始尺寸：${w}×${h}`,
            ja: (w, h) => `元のサイズ: ${w}×${h}`,
            ko: (w, h) => `원본 크기: ${w}×${h}`,
            es: (w, h) => `Tamaño original: ${w}×${h}`,
        };
        const vectorLabel = {
            en: 'Native icon: SVG (sharp at any size)',
            zh: '原始图标：SVG（任意尺寸都清晰）',
            ja: '元のアイコン: SVG（どのサイズでも鮮明）',
            ko: '원본 아이콘: SVG (어떤 크기에서도 선명)',
            es: 'Icono original: SVG (nítido a cualquier tamaño)',
        };
        const warnLabel = {
            en: (n, source) => `Selected size is ${n}px, larger than the ${source} source. This export is upscaled and may look soft.`,
            zh: (n, source) => `所选尺寸为 ${n}px，大于原图 ${source}。导出会放大图片，可能看起来发虚。`,
            ja: (n, source) => `選択中の ${n}px は元画像（${source}）より大きいため、書き出すと拡大され、ぼやけて見えることがあります。`,
            ko: (n, source) => `선택한 ${n}px는 원본(${source})보다 커서, 내보내면 확대되며 흐려 보일 수 있습니다.`,
            es: (n, source) => `El tamaño elegido (${n}px) es mayor que el original (${source}). La exportación se amplía y puede verse borrosa.`,
        };

        if (note) {
            if (!meta) {
                note.textContent = '';
            } else if (meta.vector) {
                note.textContent = vectorLabel[lang] || vectorLabel.en;
            } else if (meta.width && meta.height) {
                const format = nativeLabel[lang] || nativeLabel.en;
                note.textContent = format(meta.width, meta.height);
            } else {
                note.textContent = '';
            }
        }

        const nativeMax = meta && !meta.vector && meta.width && meta.height
            ? Math.max(meta.width, meta.height)
            : 0;
        const showWarning = !!(warning && meta && exportOn && nativeMax > 0 && selected > nativeMax);
        if (warning) {
            warning.classList.toggle('hidden', !showWarning);
            if (showWarning) {
                const source = meta.width === meta.height ? `${meta.width}px` : `${meta.width}×${meta.height}`;
                const format = warnLabel[lang] || warnLabel.en;
                warning.textContent = format(selected, source);
            } else {
                warning.textContent = '';
            }
        }
    }

    getEffectiveExportDimensions() {
        const selected = typeof this.currentSize === 'number' ? this.currentSize : 32;
        if (this.isExportSizeEnabled()) {
            return { width: selected, height: selected, vector: false, resized: true };
        }
        const meta = this.iconMeta;
        if (meta && meta.width && meta.height) {
            return { width: meta.width, height: meta.height, vector: !!meta.vector, resized: false };
        }
        return { width: null, height: null, vector: !!(meta && meta.vector), resized: false };
    }

    getPermanentEmbedUrl(requestedSize) {
        if (!this.currentDomain) return '';
        const allowed = [16, 32, 48, 64, 128, 180, 192, 256, 512];
        const num = Number(requestedSize);
        let size = 64;
        if (Number.isFinite(num)) {
            size = allowed.reduce((best, cur) => (Math.abs(cur - num) < Math.abs(best - num) ? cur : best), allowed[0]);
        }
        return `https://favicondl.com/api/extract?url=${encodeURIComponent(this.currentDomain)}&size=${size}`;
    }

    updateDownloadUi() {
        const lang = this.currentLang || 'en';
        const selected = typeof this.currentSize === 'number' ? this.currentSize : 32;
        const effective = this.getEffectiveExportDimensions();
        const w = effective.width || selected;
        const h = effective.height || selected;
        const embedUrl = this.getPermanentEmbedUrl(w);

        const htmlCode = document.getElementById('html-code');
        if (htmlCode && embedUrl) {
            htmlCode.textContent = `<img src="${embedUrl}" alt="${this.currentDomain} favicon" width="${w}" height="${h}" loading="lazy" />`;
        }

        const apiUrl = document.getElementById('api-url');
        if (apiUrl && embedUrl) {
            apiUrl.textContent = embedUrl;
        }

        const downloadLabel = document.querySelector('#download-btn span');
        if (downloadLabel) {
            const sizeTag = effective.width && effective.height
                ? `${effective.width}×${effective.height}`
                : effective.vector
                    ? 'SVG'
                    : { en: 'Original', zh: '原图', ja: 'オリジナル', ko: '원본', es: 'Original' }[lang] || 'Original';
            const verbs = { en: 'Download', zh: '下载', ja: 'ダウンロード', ko: '다운로드', es: 'Descargar' };
            downloadLabel.textContent = `${verbs[lang] || verbs.en} (${sizeTag})`;
        }

        const toggleLabel = document.getElementById('export-size-toggle-label');
        if (toggleLabel) {
            const labels = {
                en: `Export at selected size (${selected}×${selected})`,
                zh: `按上方尺寸缩放导出 (${selected}×${selected})`,
                ja: `選択サイズにリサイズして書き出す (${selected}×${selected})`,
                ko: `선택한 크기로 변환해 내보내기 (${selected}×${selected})`,
                es: `Exportar al tamaño elegido (${selected}×${selected})`,
            };
            toggleLabel.textContent = labels[lang] || labels.en;
        }
    }

    showPreview(faviconUrl) {
        const previewSection = document.getElementById('preview-section');
        const previewIcon = document.getElementById('preview-icon');
        const previewDomain = document.getElementById('preview-domain');
        const apiUrl = document.getElementById('api-url');

        if (!previewSection) return;

        // 更新预览图标
        if (previewIcon) {
            previewIcon.src = faviconUrl;
            previewIcon.alt = `${this.currentDomain} favicon`;
        }

        if (previewDomain) {
            previewDomain.textContent = this.currentDomain;
        }

        // 生成显示用的URL
        const displayUrl = faviconUrl;
        if (apiUrl) apiUrl.textContent = displayUrl;

        this.currentPreviewUrl = faviconUrl;
        this.updateSizeNotes();
        this.updateDownloadUi();

        // 显示预览区域
        previewSection.classList.remove('hidden');
        previewSection.classList.add('fade-in');
    }

    // ==================== 下载功能 ====================
    async downloadFavicon() {
        if (!this.currentDomain) return;

        const requestedSize = typeof this.currentSize === 'number' ? this.currentSize : 32;
        const makeTransparent = this.isTransparentBackgroundEnabled();
        const downloadMode = this.getDownloadMode();
        const forceExportSize = this.isExportSizeEnabled();
        const exportSize = forceExportSize ? requestedSize : null;
        const nativeW = this.iconMeta?.width;
        const nativeH = this.iconMeta?.height;

        const filename = forceExportSize
            ? `${this.currentDomain}-favicon-${requestedSize}x${requestedSize}.png`
            : nativeW && nativeH
                ? `${this.currentDomain}-favicon-${nativeW}x${nativeH}.png`
                : `${this.currentDomain}-favicon-original.png`;

        const fetchSz = Math.min(512, Math.max(64, requestedSize * 4));

        this.setDownloadButtonLoading(true);

        try {
            if (this.selectedIconUrl) {
                const ok = await this.tryDownloadFromUrl(this.selectedIconUrl, filename, makeTransparent, exportSize);
                if (ok) return;
            }
            const workerData = await this.fetchFaviconViaWorker(this.currentDomain, fetchSz);
            if (workerData?.proxyUrl) {
                const ok = await this.tryDownloadFromUrl(workerData.proxyUrl, filename, makeTransparent, exportSize);
                if (ok) return;
            }
            if (workerData?.iconUrl) {
                const ok = await this.tryDownloadFromUrl(workerData.iconUrl, filename, makeTransparent, exportSize);
                if (ok) return;
            }

            const sourcesHi = this.getFaviconSources(this.currentDomain, this.currentSize, fetchSz);
            const sourcesLo = this.getFaviconSources(this.currentDomain, this.currentSize, requestedSize);
            const sources = Array.from(new Set([...sourcesHi, ...sourcesLo]));
            const proxiedSources = sources.map(u => this.buildProxyUrl(u));
            const allSources = [...sources, ...proxiedSources];

            if (downloadMode === 'saveas' && this.supportsSaveFilePicker()) {
                const blobPromise = this.downloadFirstAvailableBlob(allSources, makeTransparent, exportSize);
                const handle = await this.openSaveFilePicker(filename);
                if (!handle) return;

                const finalBlob = await blobPromise;
                if (!finalBlob) return;

                const ok = await this.writeBlobToFileHandle(handle, finalBlob);
                if (ok) {
                    this.trackHomepageDownload(exportSize);
                    this.showToast(
                        this.currentLang === 'zh'
                            ? '已保存。注意：浏览器不允许网页读取你保存到的本地路径。'
                            : 'Saved. Note: browsers do not allow web pages to read the local save path.'
                    );
                    return;
                }
            } else {
                for (const url of allSources) {
                    const ok = await this.tryDownloadFromUrl(url, filename, makeTransparent, exportSize);
                    if (ok) return;
                }
            }

            const downloadBlockedMsgs = {
                zh: '目标网站的防盗链/安全策略或浏览器限制阻止了自动下载。请在预览图标上右键选择“图片另存为”。',
                en: 'The target website\'s protection or browser security blocked automatic download. Please right-click the preview icon and choose “Save image as…”.',
                ja: '対象サイトの保護設定またはブラウザのセキュリティ制限により自動ダウンロードできませんでした。プレビューアイコンを右クリックして「名前を付けて画像を保存」を選んでください。',
                ko: '대상 웹사이트의 보호 정책 또는 브라우저 보안 제한으로 자동 다운로드가 차단되었습니다. 미리보기 아이콘을 마우스 오른쪽 버튼으로 클릭하고 "다른 이름으로 이미지 저장"을 선택해 주세요.',
                es: 'La protección del sitio de destino o la seguridad del navegador impidió la descarga automática. Haz clic derecho en el icono de vista previa y elige "Guardar imagen como…".',
            };
            this.showToast(downloadBlockedMsgs[this.currentLang] || downloadBlockedMsgs.en);
        } finally {
            this.setDownloadButtonLoading(false);
        }
    }

    async tryDownloadFromUrl(url, filename, makeTransparent, targetSize) {
        try {
            const response = await fetch(url, { cache: 'no-store' });
            if (!response.ok) return false;

            const blob = await response.blob();
            const finalBlob = await this.normalizeIconBlob(blob, makeTransparent, targetSize);
            if (!finalBlob) return false;

            const blobUrl = URL.createObjectURL(finalBlob);
            this.triggerDownload(blobUrl, filename);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 300);
            this.trackHomepageDownload(targetSize);
            this.showToast(
                this.currentLang === 'zh'
                    ? '已保存。注意：浏览器不允许网页读取你保存到的本地路径。'
                    : 'Saved. Note: browsers do not allow web pages to read the local save path.'
            );
            return true;
        } catch {
            return false;
        }
    }

    async normalizeIconBlob(blob, makeTransparent, targetSize) {
        try {
            const bitmap = await this.createBitmapFromBlob(blob);
            if (!bitmap) return null;

            const srcCanvas = document.createElement('canvas');
            srcCanvas.width = bitmap.width;
            srcCanvas.height = bitmap.height;
            const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
            srcCtx.imageSmoothingEnabled = true;
            srcCtx.imageSmoothingQuality = 'high';
            srcCtx.drawImage(bitmap, 0, 0);

            if (makeTransparent) {
                const imageData = srcCtx.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
                const hasAlpha = this.imageHasTransparency(imageData);
                if (!hasAlpha) {
                    const bg = this.pickBackgroundColor(imageData);
                    this.makeBackgroundTransparent(imageData, bg);
                    srcCtx.putImageData(imageData, 0, 0);
                }
            }

            const outSize = typeof targetSize === 'number' && targetSize > 0 ? targetSize : srcCanvas.width;
            let outCanvas = srcCanvas;
            if (srcCanvas.width !== outSize || srcCanvas.height !== outSize) {
                const resized = document.createElement('canvas');
                resized.width = outSize;
                resized.height = outSize;
                const rctx = resized.getContext('2d', { willReadFrequently: true });
                rctx.imageSmoothingEnabled = true;
                rctx.imageSmoothingQuality = 'high';
                rctx.clearRect(0, 0, outSize, outSize);
                rctx.drawImage(srcCanvas, 0, 0, outSize, outSize);
                outCanvas = resized;
            }

            const out = await new Promise((resolve) => outCanvas.toBlob(resolve, 'image/png'));
            return out || null;
        } catch {
            return null;
        }
    }

    supportsSaveFilePicker() {
        return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
    }

    getDownloadMode() {
        const checked = document.querySelector('input[name="download-mode"]:checked');
        return checked?.value || 'saveas';
    }

    async openSaveFilePicker(filename) {
        try {
            return await window.showSaveFilePicker({
                suggestedName: filename,
                types: [
                    {
                        description: 'PNG Image',
                        accept: { 'image/png': ['.png'] }
                    }
                ]
            });
        } catch {
            return null;
        }
    }

    async tryDownloadToFileHandle(url, handle, makeTransparent) {
        try {
            const response = await fetch(url, { cache: 'no-store' });
            if (!response.ok) return false;

            const blob = await response.blob();
            const finalBlob = await this.normalizeIconBlob(blob, makeTransparent);
            if (!finalBlob) return false;

            const writable = await handle.createWritable();
            await writable.write(await finalBlob.arrayBuffer());
            await writable.close();
            return true;
        } catch {
            try {
                const writable = await handle.createWritable();
                await writable.close();
            } catch {
            }
            return false;
        }
    }

    isTransparentBackgroundEnabled() {
        const el = document.getElementById('transparent-bg-toggle');
        return !!el && !!el.checked;
    }

    isExportSizeEnabled() {
        const el = document.getElementById('export-size-toggle');
        return !!el && !!el.checked;
    }

    async createBitmapFromBlob(blob) {
        if (typeof createImageBitmap === 'function') {
            try {
                return await createImageBitmap(blob);
            } catch {
            }
        }

        return await new Promise((resolve) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth || img.width;
                canvas.height = img.naturalHeight || img.height;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);
                URL.revokeObjectURL(url);
                resolve(canvas);
            };
            img.onerror = () => {
                URL.revokeObjectURL(url);
                resolve(null);
            };
            img.src = url;
        });
    }

    imageHasTransparency(imageData) {
        const data = imageData.data;
        for (let i = 3; i < data.length; i += 4) {
            if (data[i] !== 255) return true;
        }
        return false;
    }

    pickBackgroundColor(imageData) {
        const { width, height, data } = imageData;
        const step = Math.max(1, Math.floor(Math.min(width, height) / 24));
        const buckets = new Map();

        const add = (x, y) => {
            const idx = (y * width + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const key = `${r >> 4},${g >> 4},${b >> 4}`;
            buckets.set(key, (buckets.get(key) || 0) + 1);
        };

        for (let x = 0; x < width; x += step) {
            add(x, 0);
            add(x, height - 1);
        }
        for (let y = 0; y < height; y += step) {
            add(0, y);
            add(width - 1, y);
        }

        let bestKey = '15,15,15';
        let bestCount = -1;
        for (const [k, c] of buckets.entries()) {
            if (c > bestCount) {
                bestCount = c;
                bestKey = k;
            }
        }
        const [qr, qg, qb] = bestKey.split(',').map(Number);
        return { r: (qr << 4) + 8, g: (qg << 4) + 8, b: (qb << 4) + 8 };
    }

    makeBackgroundTransparent(imageData, bg) {
        const data = imageData.data;

        const t1 = 16;
        const t2 = 64;
        const t1Sq = t1 * t1;
        const t2Sq = t2 * t2;

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            const dr = r - bg.r;
            const dg = g - bg.g;
            const db = b - bg.b;
            const d2 = dr * dr + dg * dg + db * db;

            if (d2 <= t1Sq) {
                data[i + 3] = 0;
            } else if (d2 <= t2Sq) {
                const d = Math.sqrt(d2);
                data[i + 3] = Math.round(255 * (d - t1) / (t2 - t1));
            }

            const a = data[i + 3];
            if (a > 0 && a < 255) {
                const af = a / 255;
                data[i] = Math.max(0, Math.min(255, Math.round((r - bg.r * (1 - af)) / af)));
                data[i + 1] = Math.max(0, Math.min(255, Math.round((g - bg.g * (1 - af)) / af)));
                data[i + 2] = Math.max(0, Math.min(255, Math.round((b - bg.b * (1 - af)) / af)));
                if (a < 10) data[i + 3] = 0;
            }
        }

        this.denoiseAlpha(imageData);
    }

    denoiseAlpha(imageData) {
        const { width, height, data } = imageData;
        if (!width || !height) return;

        const alpha = new Uint8ClampedArray(width * height);
        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            alpha[p] = data[i + 3];
        }

        const idx = (x, y) => y * width + x;
        const next = new Uint8ClampedArray(alpha);

        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const p = idx(x, y);
                const a = alpha[p];
                if (a === 0 || a === 255) continue;

                let transparent = 0;
                let opaque = 0;
                for (let yy = -1; yy <= 1; yy++) {
                    for (let xx = -1; xx <= 1; xx++) {
                        if (xx === 0 && yy === 0) continue;
                        const na = alpha[idx(x + xx, y + yy)];
                        if (na <= 20) transparent++;
                        if (na >= 235) opaque++;
                    }
                }

                if (a < 40 && transparent >= 6) {
                    next[p] = 0;
                } else if (a > 215 && opaque >= 6) {
                    next[p] = 255;
                }
            }
        }

        for (let i = 0, p = 0; i < data.length; i += 4, p++) {
            data[i + 3] = next[p];
        }
    }

    setDownloadButtonLoading(isLoading) {
        const btn = document.getElementById('download-btn');
        if (!btn) return;

        if (!btn.dataset.originalText) {
            btn.dataset.originalText = btn.textContent || '';
        }

        btn.disabled = !!isLoading;
        btn.style.opacity = isLoading ? '0.7' : '';
        btn.style.cursor = isLoading ? 'not-allowed' : '';

        if (isLoading) {
            btn.textContent = this.currentLang === 'zh' ? '下载中…' : 'Downloading…';
        } else {
            btn.textContent = btn.dataset.originalText;
        }
    }

    getFileExtensionFromContentType(contentType) {
        if (contentType.includes('image/png')) return 'png';
        if (contentType.includes('image/jpeg')) return 'jpg';
        if (contentType.includes('image/webp')) return 'webp';
        if (contentType.includes('image/gif')) return 'gif';
        if (contentType.includes('image/svg+xml')) return 'svg';
        if (contentType.includes('image/x-icon') || contentType.includes('image/vnd.microsoft.icon')) return 'ico';
        return '';
    }

    buildProxyUrl(originalUrl) {
        if (this.apiBase) {
            return `${this.apiBase}/api/proxy?url=${encodeURIComponent(String(originalUrl))}`;
        }
        if (this.workerBaseUrl) {
            return `${this.workerBaseUrl}/api/proxy?url=${encodeURIComponent(String(originalUrl))}`;
        }
        const urlWithoutScheme = String(originalUrl).replace(/^https?:\/\//, '');
        return `https://images.weserv.nl/?url=${encodeURIComponent(urlWithoutScheme)}`;
    }

    triggerDownload(url, filename) {
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    }

    // Successful homepage save only. Failures and a cancelled save picker
    // return earlier and must not count as a download.
    trackHomepageDownload(targetSize) {
        const sized = typeof targetSize === 'number' && targetSize > 0;
        const sourceFormat = this.iconMeta && this.iconMeta.format ? this.iconMeta.format : undefined;
        this.trackEvent('favicon_download', {
            tool: 'homepage',
            download_type: 'single',
            file_format: 'png',
            icon_size: sized ? String(targetSize) : 'original',
            file_count: 1,
            source_format: sourceFormat,
        });
    }

    trackEvent(name, params) {
        try {
            if (typeof window.favicondlTrack === 'function') window.favicondlTrack(name, params);
        } catch {
        }
    }

    // ==================== 候选图标（多尺寸/格式） ====================
    candidateLabel(c) {
        const fmt = String(c.format || '').toUpperCase();
        if (c.vector) return c.rel === 'mask-icon' ? 'SVG (mono)' : 'SVG';
        if (c.width && c.height) return `${c.width}×${c.height} ${fmt}`;
        return fmt || '?';
    }

    renderCandidates(candidates, activeUrl) {
        const card = document.querySelector('#preview-section .preview-card');
        if (!card) return;
        let box = document.getElementById('icon-candidates');
        const list = Array.isArray(candidates) ? candidates.filter((c) => c && c.proxyUrl) : [];
        if (list.length < 2) {
            if (box) box.remove();
            return;
        }
        if (!box) {
            box = document.createElement('div');
            box.id = 'icon-candidates';
            box.className = 'mb-8 pb-8 border-b border-gray-100';
            const firstRow = card.firstElementChild;
            if (firstRow && firstRow.nextSibling) card.insertBefore(box, firstRow.nextSibling);
            else card.appendChild(box);
        }
        const titles = {
            en: 'Icons found on this site (pick one to preview and download)',
            zh: '在该网站找到的图标（点击选择要预览和下载的版本）',
            ja: 'このサイトで見つかったアイコン（クリックで選択）',
            ko: '이 사이트에서 찾은 아이콘 (클릭해서 선택)',
            es: 'Iconos encontrados en este sitio (elige uno para ver y descargar)',
        };
        box.innerHTML = '';
        const title = document.createElement('p');
        title.className = 'text-sm text-gray-500 mb-3';
        title.textContent = titles[this.currentLang] || titles.en;
        box.appendChild(title);
        const row = document.createElement('div');
        row.className = 'flex flex-wrap gap-2';
        box.appendChild(row);

        for (const c of list) {
            const btn = document.createElement('button');
            btn.type = 'button';
            const stripBust = (u) => String(u || '').replace(/[?&]v=\d+$/, '');
            const isActive = activeUrl && (stripBust(activeUrl) === c.proxyUrl || stripBust(activeUrl) === c.url);
            btn.className = `flex flex-col items-center gap-1 p-2 rounded-xl border ${isActive ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-400'}`;
            btn.title = c.url;
            const img = document.createElement('img');
            img.src = c.proxyUrl;
            img.alt = this.candidateLabel(c);
            img.width = 32;
            img.height = 32;
            img.loading = 'lazy';
            img.className = 'w-8 h-8 object-contain';
            img.onerror = () => btn.remove();
            const label = document.createElement('span');
            label.className = 'text-xs text-gray-500 whitespace-nowrap';
            label.textContent = this.candidateLabel(c);
            btn.appendChild(img);
            btn.appendChild(label);
            btn.addEventListener('click', () => {
                this.selectedIconUrl = c.proxyUrl;
                const exportToggle = document.getElementById('export-size-toggle');
                if (exportToggle) exportToggle.checked = false;
                this.rememberIconMeta(this.currentDomain, c);
                this.showPreview(c.proxyUrl);
                row.querySelectorAll('button').forEach((b) => {
                    b.classList.remove('border-blue-500', 'bg-blue-50');
                    b.classList.add('border-gray-200');
                });
                btn.classList.remove('border-gray-200');
                btn.classList.add('border-blue-500', 'bg-blue-50');
            });
            row.appendChild(btn);
        }
    }

    // ==================== 工具方法 ====================
    async copyToClipboard(text, meta) {
        const notify = () => {
            this.showToast(this.currentLang === 'zh' ? '复制成功！' : 'Copied!');
            if (meta && meta.event) {
                const params = Object.assign({}, meta);
                delete params.event;
                this.trackEvent(meta.event, params);
            }
        };
        try {
            await navigator.clipboard.writeText(text);
            notify();
        } catch {
            // 降级方案
            const textArea = document.createElement('textarea');
            textArea.value = text;
            textArea.style.position = 'fixed';
            textArea.style.opacity = '0';
            document.body.appendChild(textArea);
            textArea.select();
            document.execCommand('copy');
            document.body.removeChild(textArea);
            notify();
        }
    }

    resetForm() {
        const domainInput = document.getElementById('domain-input');
        const previewSection = document.getElementById('preview-section');
        
        if (domainInput) domainInput.value = '';
        if (previewSection) previewSection.classList.add('hidden');
        
        this.currentDomain = '';
        this.selectedIconUrl = '';
        this.currentPreviewUrl = '';
        this.iconMeta = null;
        this.updateSizeNotes();
        this.renderCandidates([]);
        this.hideError();
        domainInput?.focus();
    }

    showLoading(show) {
        const indicator = document.getElementById('loading-indicator');
        if (indicator) {
            indicator.classList.toggle('hidden', !show);
        }
    }

    showError(message) {
        const errorMessage = document.getElementById('error-message');
        const errorText = document.getElementById('error-text');
        if (errorText) errorText.textContent = message;
        if (errorMessage) errorMessage.classList.remove('hidden');
    }

    hideError() {
        document.getElementById('error-message')?.classList.add('hidden');
    }

    showToast(message) {
        const toast = document.getElementById('success-toast');
        const toastMessage = document.getElementById('toast-message');
        
        if (toastMessage) toastMessage.textContent = message;
        if (toast) {
            toast.style.transform = 'translateX(0)';
            setTimeout(() => {
                toast.style.transform = 'translateX(200%)';
            }, 3000);
        }
    }

    // ==================== 语言切换 ====================
    setLanguage(lang) {
        if (lang !== 'zh' && lang !== 'en') return;
        if (lang === this.currentLang) return;
        this.currentLang = lang;
        this.saveLanguagePreference();
        this.updateLanguage();
        this.updateLangDropdown();
        document.getElementById('lang-menu')?.classList.remove('show');
    }

    updateLanguage() {
        // 对 ja/ko/es 页面，文本已由构建脚本翻译，不需要 JS 覆盖
        if (['ja', 'ko', 'es'].includes(this.currentLang)) return;
        // 仅 en/zh 使用 data 属性切换
        document.querySelectorAll('[data-zh][data-en]').forEach(el => {
            const text = el.getAttribute(`data-${this.currentLang}`);
            if (text) el.textContent = text;
        });
        this.updateSizeNotes();
        this.updateDownloadUi();
    }

    // 热门网站点击
    selectDomain(domain) {
        const domainInput = document.getElementById('domain-input');
        if (domainInput) {
            domainInput.value = domain;
            this.currentDomain = domain;
            this.fetchFavicon();
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }
}

// 初始化
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => new FaviconTool());
} else {
    new FaviconTool();
}