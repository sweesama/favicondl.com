(function () {
  var MESSAGES = {
    en: {
      loading: 'Extracting brand kit from live website...',
      enterDomain: 'Please enter a domain or URL, such as stripe.com.',
      requestFailed: 'Could not extract brand metadata for this domain. Please check the domain and try again.',
      noColor: 'None declared',
      noManifest: 'No web manifest detected',
      manifestFound: '{name} ({count} icons)',
      copied: 'Copied!',
      copyCurl: 'Copy cURL',
      copyJson: 'Copy JSON',
      fallbackTitle: 'No <title> detected',
      fallbackDesc: 'No meta description declared on this page.'
    },
    zh: {
      loading: '正在实时提取官网品牌资产...',
      enterDomain: '请输入域名或网址，例如 stripe.com。',
      requestFailed: '无法提取该域名的品牌资产，请检查域名后重试。',
      noColor: '未声明主题色',
      noManifest: '未检测到 Web Manifest',
      manifestFound: '{name}（{count} 个图标）',
      copied: '已复制！',
      copyCurl: '复制 cURL',
      copyJson: '复制 JSON',
      fallbackTitle: '未检测到标题',
      fallbackDesc: '该页面未声明 meta description。'
    },
    ja: {
      loading: 'サイトからブランドキットを抽出しています...',
      enterDomain: 'stripe.com などのドメインまたは URL を入力してください。',
      requestFailed: 'このドメインのブランド情報を取得できませんでした。ドメインを確認して再試行してください。',
      noColor: '未設定',
      noManifest: 'Web Manifest なし',
      manifestFound: '{name}（アイコン {count} 件）',
      copied: 'コピーしました！',
      copyCurl: 'cURL をコピー',
      copyJson: 'JSON をコピー' ,
      fallbackTitle: 'タイトル未検出',
      fallbackDesc: 'meta description は設定されていません。'
    },
    ko: {
      loading: '웹사이트에서 브랜드 키트를 실시간 추출하는 중...',
      enterDomain: 'stripe.com 같은 도메인이나 URL을 입력해 주세요.',
      requestFailed: '이 도메인의 브랜드 메타데이터를 가져오지 못했습니다. 도메인을 확인한 뒤 다시 시도해 주세요.',
      noColor: '지정 안 됨',
      noManifest: 'Web Manifest 없음',
      manifestFound: '{name} (아이콘 {count}개)',
      copied: '복사됨!',
      copyCurl: 'cURL 복사',
      copyJson: 'JSON 복사',
      fallbackTitle: '제목 없음',
      fallbackDesc: 'meta description이 선언되지 않았습니다.'
    },
    es: {
      loading: 'Extrayendo el Brand Kit del sitio web en vivo...',
      enterDomain: 'Introduce un dominio o URL, por ejemplo stripe.com.',
      requestFailed: 'No pudimos extraer los metadatos de marca de este dominio. Revisa el dominio e inténtalo de nuevo.',
      noColor: 'No declarado',
      noManifest: 'Sin Web Manifest detectado',
      manifestFound: '{name} ({count} iconos)',
      copied: '¡Copiado!',
      copyCurl: 'Copiar cURL',
      copyJson: 'Copiar JSON',
      fallbackTitle: 'Sin <title> detectado',
      fallbackDesc: 'La página no declara meta description.'
    }
  };

  function getLang() {
    var htmlLang = (document.documentElement.getAttribute('lang') || 'en').toLowerCase().slice(0, 2);
    return MESSAGES[htmlLang] ? htmlLang : 'en';
  }

  function normalizeInput(raw) {
    var value = String(raw || '').trim();
    if (!value) return '';
    return value.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }

  function safeHexColor(value) {
    if (typeof value !== 'string') return '';
    var trimmed = value.trim();
    return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed) ? trimmed : '';
  }

  function flashButton(btn, originalText, copiedText) {
    if (!btn) return;
    btn.textContent = copiedText;
    setTimeout(function () {
      btn.textContent = originalText;
    }, 1600);
  }

  function copyText(text, btn, originalLabel, msg, kind) {
    if (!text) return;
    var done = function () {
      flashButton(btn, originalLabel, msg.copied);
      if (typeof window.favicondlTrack === 'function') {
        window.favicondlTrack('code_copy', { snippet_kind: kind, source: 'brand_playground' });
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {});
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('brand-playground-form');
    if (!form) return;

    var lang = getLang();
    var msg = MESSAGES[lang] || MESSAGES.en;

    var input = document.getElementById('brand-domain-input');
    var submitBtn = document.getElementById('brand-submit-btn');
    var statusEl = document.getElementById('brand-status');
    var resultWrap = document.getElementById('brand-result');
    var iconEl = document.getElementById('brand-icon-img');
    var titleEl = document.getElementById('brand-site-title');
    var domainEl = document.getElementById('brand-site-domain');
    var descEl = document.getElementById('brand-site-desc');
    var swatchEl = document.getElementById('brand-color-swatch');
    var colorTextEl = document.getElementById('brand-color-text');
    var manifestEl = document.getElementById('brand-manifest-text');
    var candidatesEl = document.getElementById('brand-candidates-count');
    var langEl = document.getElementById('brand-lang-text');
    var ogWrap = document.getElementById('brand-og-wrap');
    var ogImg = document.getElementById('brand-og-img');
    var curlCode = document.getElementById('brand-curl-code');
    var jsonPre = document.getElementById('brand-json-pre');
    var copyCurlBtn = document.getElementById('brand-copy-curl');
    var copyJsonBtn = document.getElementById('brand-copy-json');
    var chips = document.querySelectorAll('[data-brand-sample]');

    var lastCurl = '';
    var lastJson = '';

    function setStatus(text, isError) {
      if (!statusEl) return;
      if (!text) {
        statusEl.classList.add('hidden');
        statusEl.textContent = '';
        return;
      }
      statusEl.textContent = text;
      statusEl.classList.remove('hidden');
      statusEl.className = isError
        ? 'mt-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-xl px-4 py-3'
        : 'mt-4 text-sm text-gray-600 bg-gray-100 border border-gray-200 rounded-xl px-4 py-3';
    }

    function renderResult(data, queryDomain) {
      if (!resultWrap) return;
      resultWrap.classList.remove('hidden');

      var resolvedDomain = data.domain || queryDomain;
      var iconUrl = (data.favicon && (data.favicon.proxyUrl || data.favicon.iconUrl)) || ('/api/favicon?url=' + encodeURIComponent(resolvedDomain) + '&size=128');
      if (iconEl) {
        iconEl.src = iconUrl;
        iconEl.alt = resolvedDomain + ' icon';
      }
      if (titleEl) {
        titleEl.textContent = data.siteName || data.title || resolvedDomain || msg.fallbackTitle;
      }
      if (domainEl) {
        domainEl.textContent = data.pageUrl || ('https://' + resolvedDomain);
      }
      if (descEl) {
        descEl.textContent = data.description || msg.fallbackDesc;
      }

      var rawColor = data.themeColor || (data.manifest && data.manifest.themeColor) || '';
      var hex = safeHexColor(rawColor);
      if (swatchEl) {
        swatchEl.style.backgroundColor = hex || '#e5e7eb';
      }
      if (colorTextEl) {
        colorTextEl.textContent = rawColor || msg.noColor;
      }

      if (manifestEl) {
        if (data.manifest) {
          var mName = data.manifest.shortName || data.manifest.name || resolvedDomain;
          var mCount = typeof data.manifest.iconCount === 'number' ? data.manifest.iconCount : 0;
          manifestEl.textContent = msg.manifestFound.replace('{name}', mName).replace('{count}', String(mCount));
        } else {
          manifestEl.textContent = msg.noManifest;
        }
      }

      if (candidatesEl) {
        candidatesEl.textContent = String(Array.isArray(data.candidates) ? data.candidates.length : 0);
      }
      if (langEl) {
        langEl.textContent = data.language || '—';
      }

      if (ogWrap && ogImg) {
        if (data.ogImage && /^https?:\/\//i.test(data.ogImage)) {
          ogImg.src = data.ogImage;
          ogImg.alt = resolvedDomain + ' Open Graph preview';
          ogWrap.classList.remove('hidden');
          ogImg.onerror = function () {
            ogWrap.classList.add('hidden');
          };
        } else {
          ogWrap.classList.add('hidden');
        }
      }

      lastCurl = 'curl "https://favicondl.com/api/brand?url=' + encodeURIComponent(resolvedDomain) + '&size=128"';
      lastJson = JSON.stringify(data, null, 2);

      if (curlCode) curlCode.textContent = lastCurl;
      if (jsonPre) jsonPre.textContent = lastJson;
    }

    function runLookup(rawDomain, source) {
      var clean = normalizeInput(rawDomain);
      if (!clean) {
        setStatus(msg.enterDomain, true);
        return;
      }
      if (input) input.value = clean;
      setStatus(msg.loading, false);
      if (submitBtn) submitBtn.disabled = true;

      if (typeof window.favicondlTrack === 'function') {
        window.favicondlTrack('playground_run', {
          domain: clean.split('/')[0],
          trigger: source || 'form'
        });
      }

      fetch('/api/brand?url=' + encodeURIComponent(clean) + '&size=128')
        .then(function (res) {
          return res.json().then(function (data) {
            return { ok: res.ok, data: data };
          });
        })
        .then(function (payload) {
          if (!payload.ok || !payload.data || payload.data.ok === false) {
            setStatus((payload.data && payload.data.error) || msg.requestFailed, true);
            return;
          }
          setStatus('', false);
          renderResult(payload.data, clean);
        })
        .catch(function () {
          setStatus(msg.requestFailed, true);
        })
        .finally(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      runLookup(input ? input.value : '', 'form');
    });

    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var sample = chip.getAttribute('data-brand-sample');
        if (sample) runLookup(sample, 'sample_chip');
      });
    });

    if (copyCurlBtn) {
      var origCurlLabel = copyCurlBtn.textContent || msg.copyCurl;
      copyCurlBtn.addEventListener('click', function () {
        copyText(lastCurl, copyCurlBtn, origCurlLabel, msg, 'brand_curl');
      });
    }

    if (copyJsonBtn) {
      var origJsonLabel = copyJsonBtn.textContent || msg.copyJson;
      copyJsonBtn.addEventListener('click', function () {
        copyText(lastJson, copyJsonBtn, origJsonLabel, msg, 'brand_json');
      });
    }

    var initial = input && input.value ? input.value : 'stripe.com';
    runLookup(initial, 'initial');
  });
})();
