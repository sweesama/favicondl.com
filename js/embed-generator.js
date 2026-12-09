(function (global) {
  var ALLOWED_SIZES = [32, 48, 64];
  var PRESETS = {
    saas: 'stripe.com\nlinear.app\nvercel.com\nnotion.so\nfigma.com\nsupabase.com',
    ai: 'openai.com\nanthropic.com\nperplexity.ai\ncursor.com\nreplit.com\nhuggingface.co',
    integrations: 'github.com\nslack.com\nhubspot.com\nzapier.com\ndiscord.com\natlassian.com'
  };

  function normalizeSize(raw) {
    var num = Number(raw);
    if (!Number.isFinite(num)) return 48;
    var best = ALLOWED_SIZES[0];
    var bestDiff = Math.abs(num - best);
    for (var i = 1; i < ALLOWED_SIZES.length; i++) {
      var diff = Math.abs(num - ALLOWED_SIZES[i]);
      if (diff < bestDiff) {
        best = ALLOWED_SIZES[i];
        bestDiff = diff;
      }
    }
    return best;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function stripToDomain(raw) {
    var val = String(raw || '').trim().toLowerCase();
    if (!val) return '';
    val = val.replace(/^https?:\/\//, '');
    val = val.split(/[/?#]/)[0];
    val = val.replace(/:\d+$/, '').replace(/^www\./, '').replace(/\.+$/, '');
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/.test(val)) {
      return '';
    }
    return val;
  }

  function parseDomains(raw, max) {
    var limit = typeof max === 'number' && max > 0 ? max : 20;
    var parts = String(raw || '').split(/[\r\n,;\s]+/);
    var out = [];
    var seen = new Set();
    for (var i = 0; i < parts.length; i++) {
      var clean = stripToDomain(parts[i]);
      if (!clean || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
      if (out.length >= limit) break;
    }
    return out;
  }

  function domainToLabel(domain) {
    var host = String(domain || '').split('.')[0] || domain;
    if (!host) return '';
    return host.charAt(0).toUpperCase() + host.slice(1);
  }

  function iconUrlFor(domain, size) {
    return 'https://favicondl.com/api/extract?url=' + encodeURIComponent(domain) + '&size=' + size;
  }

  function buildEmbedSnippet(opts) {
    var domains = Array.isArray(opts && opts.domains) ? opts.domains : [];
    var style = opts && opts.style ? opts.style : 'logo-wall';
    var size = normalizeSize(opts && opts.size);
    var theme = opts && opts.theme === 'dark' ? 'dark' : 'light';
    var includeAttribution = opts && opts.includeAttribution === false ? false : true;

    if (!domains.length) return '';

    var displayPx = size <= 32 ? 24 : size <= 48 ? 28 : 32;

    if (style === 'markdown') {
      var badges = domains.map(function (d) {
        var label = escapeHtml(domainToLabel(d));
        var safeDomain = escapeHtml(d);
        return '<a href="https://' + safeDomain + '"><img src="' + iconUrlFor(d, size) + '" width="' + displayPx + '" height="' + displayPx + '" alt="' + label + ' logo" /></a>';
      }).join(' ');
      if (includeAttribution) {
        return '<p align="left">\n  ' + badges + '\n  <br /><sub>Icons by <a href="https://favicondl.com/embed">FaviconDL</a></sub>\n</p>';
      }
      return '<p align="left">\n  ' + badges + '\n</p>';
    }

    var isDark = theme === 'dark';
    var containerBg = isDark ? '#0f172a' : '#ffffff';
    var containerBorder = isDark ? '#1e293b' : '#e5e7eb';
    var chipBg = isDark ? '#1e293b' : '#f9fafb';
    var chipBorder = isDark ? '#334155' : '#e5e7eb';
    var textColor = isDark ? '#f8fafc' : '#111827';
    var subColor = isDark ? '#94a3b8' : '#6b7280';

    var attrHtml = includeAttribution
      ? '\n  <div style="margin-top:10px;font-size:12px;color:' + subColor + ';">Icons by <a href="https://favicondl.com/embed" rel="noopener" style="color:inherit;text-decoration:underline;">FaviconDL</a></div>'
      : '';

    if (style === 'link-cards') {
      var cards = domains.map(function (d) {
        var label = escapeHtml(domainToLabel(d));
        var safeDomain = escapeHtml(d);
        return '    <a href="https://' + safeDomain + '" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;border:1px solid ' + chipBorder + ';background:' + chipBg + ';text-decoration:none;color:' + textColor + ';">\n' +
          '      <img src="' + iconUrlFor(d, size) + '" width="' + displayPx + '" height="' + displayPx + '" alt="' + label + ' icon" loading="lazy" style="border-radius:6px;flex-shrink:0;" />\n' +
          '      <span style="min-width:0;"><strong style="display:block;font-size:13px;line-height:1.2;">' + label + '</strong><span style="display:block;font-size:11px;color:' + subColor + ';">' + safeDomain + '</span></span>\n' +
          '    </a>';
      }).join('\n');

      return '<div style="font-family:system-ui,-apple-system,sans-serif;padding:14px;border-radius:14px;border:1px solid ' + containerBorder + ';background:' + containerBg + ';">\n' +
        '  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:10px;">\n' +
        cards + '\n  </div>' + attrHtml + '\n</div>';
    }

    var chips = domains.map(function (d) {
      var label = escapeHtml(domainToLabel(d));
      var safeDomain = escapeHtml(d);
      return '    <a href="https://' + safeDomain + '" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:8px;padding:7px 12px;border-radius:9999px;border:1px solid ' + chipBorder + ';background:' + chipBg + ';text-decoration:none;color:' + textColor + ';font-size:13px;font-weight:500;">\n' +
        '      <img src="' + iconUrlFor(d, size) + '" width="' + (displayPx - 4) + '" height="' + (displayPx - 4) + '" alt="' + label + ' icon" loading="lazy" style="border-radius:4px;" />\n' +
        '      <span>' + label + '</span>\n' +
        '    </a>';
    }).join('\n');

    return '<div style="font-family:system-ui,-apple-system,sans-serif;padding:14px;border-radius:14px;border:1px solid ' + containerBorder + ';background:' + containerBg + ';">\n' +
      '  <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;">\n' +
      chips + '\n  </div>' + attrHtml + '\n</div>';
  }

  var api = {
    parseDomains: parseDomains,
    buildEmbedSnippet: buildEmbedSnippet,
    domainToLabel: domainToLabel,
    escapeHtml: escapeHtml,
    normalizeSize: normalizeSize
  };

  global.FaviconDLEmbed = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      var input = document.getElementById('embed-domains-input');
      if (!input) return;

      var styleSelect = document.getElementById('embed-style-select');
      var sizeSelect = document.getElementById('embed-size-select');
      var themeSelect = document.getElementById('embed-theme-select');
      var attrToggle = document.getElementById('embed-attribution-toggle');
      var previewBox = document.getElementById('embed-preview-box');
      var codeOut = document.getElementById('embed-code-output');
      var copyBtn = document.getElementById('embed-copy-btn');
      var countEl = document.getElementById('embed-domain-count');
      var presetBtns = document.querySelectorAll('[data-embed-preset]');

      var COPIED_MSG = {
        en: 'Copied HTML!',
        zh: '已复制代码！',
        ja: 'コピーしました！',
        ko: '복사되었습니다!',
        es: '¡Código copiado!'
      };

      function getLang() {
        var l = (document.documentElement.getAttribute('lang') || 'en').toLowerCase().slice(0, 2);
        return COPIED_MSG[l] ? l : 'en';
      }

      function render() {
        var domains = parseDomains(input.value, 20);
        if (countEl) countEl.textContent = String(domains.length);

        var opts = {
          domains: domains,
          style: styleSelect ? styleSelect.value : 'logo-wall',
          size: sizeSelect ? Number(sizeSelect.value) : 48,
          theme: themeSelect ? themeSelect.value : 'light',
          includeAttribution: attrToggle ? attrToggle.checked : true
        };

        var snippet = buildEmbedSnippet(opts);
        if (codeOut) codeOut.textContent = snippet;

        if (previewBox) {
          if (!snippet) {
            previewBox.textContent = 'Enter at least one valid domain (e.g. stripe.com) above.';
          } else {
            previewBox.innerHTML = snippet;
          }
        }
      }

      input.addEventListener('input', render);
      if (styleSelect) styleSelect.addEventListener('change', render);
      if (sizeSelect) sizeSelect.addEventListener('change', render);
      if (themeSelect) themeSelect.addEventListener('change', render);
      if (attrToggle) attrToggle.addEventListener('change', render);

      presetBtns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-embed-preset');
          if (PRESETS[key]) {
            input.value = PRESETS[key];
            render();
          }
        });
      });

      if (copyBtn && codeOut) {
        var origLabel = copyBtn.textContent;
        copyBtn.addEventListener('click', function () {
          var text = codeOut.textContent || '';
          if (!text) return;
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              copyBtn.textContent = COPIED_MSG[getLang()] || COPIED_MSG.en;
              setTimeout(function () {
                copyBtn.textContent = origLabel;
              }, 1600);
              if (typeof window.favicondlTrack === 'function') {
                window.favicondlTrack('embed_copy', {
                  style: styleSelect ? styleSelect.value : 'logo-wall',
                  count: parseDomains(input.value, 20).length,
                  theme: themeSelect ? themeSelect.value : 'light',
                  attribution: attrToggle && attrToggle.checked ? 'yes' : 'no'
                });
              }
            }).catch(function () {});
          }
        });
      }

      render();
    });
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
