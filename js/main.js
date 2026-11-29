// js/main.js
// 豆包拆书库 · BookBreak 核心交互逻辑（纯原生 JavaScript，零依赖构建）
(function () {
  'use strict';

  var THEME_STORAGE_KEY = 'bookbreak_theme';
  var WORDS_PER_MINUTE = 400;
  var SEARCH_DEBOUNCE_MS = 200;
  var PAGE_SIZE = 24;
  var DESKTOP_TAG_LIMIT = 16;

  // 应用状态
  var state = {
    books: [],
    dataStatus: 'ok', // 'ok' | 'empty' | 'error'
    hasMarked: false,
    searchQuery: '',
    activeTag: null,
    tagsExpanded: false,
    visibleCount: PAGE_SIZE,
    activeBookId: null,
    savedScrollY: 0,
    lastTriggerEl: null,
    debounceTimer: null,
    copyFeedbackTimer: null
  };

  // DOM 引用
  var dom = {
    searchInput: document.getElementById('searchInput'),
    clearSearchBtn: document.getElementById('clearSearchBtn'),
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    tagBar: document.getElementById('tagBar'),
    markedErrorBanner: document.getElementById('markedErrorBanner'),
    statsSection: document.getElementById('statsSection'),
    statsText: document.getElementById('statsText'),
    filterStatusWrap: document.getElementById('filterStatusWrap'),
    filterMatchText: document.getElementById('filterMatchText'),
    resetFilterBtn: document.getElementById('resetFilterBtn'),
    cardsContainer: document.getElementById('cardsContainer'),
    loadMoreWrap: document.getElementById('loadMoreWrap'),
    loadMoreBtn: document.getElementById('loadMoreBtn'),
    stateContainer: document.getElementById('stateContainer'),
    footerYear: document.getElementById('footerYear'),
    // 弹窗相关
    detailModal: document.getElementById('detailModal'),
    modalBackdrop: document.getElementById('modalBackdrop'),
    modalPanel: document.getElementById('modalPanel'),
    readProgressBar: document.getElementById('readProgressBar'),
    modalHeaderTitle: document.getElementById('modalHeaderTitle'),
    copyLinkBtn: document.getElementById('copyLinkBtn'),
    copyLinkText: document.getElementById('copyLinkText'),
    closeModalBtn: document.getElementById('closeModalBtn'),
    modalScrollBody: document.getElementById('modalScrollBody'),
    modalBookTitle: document.getElementById('modalBookTitle'),
    modalMetaRow: document.getElementById('modalMetaRow'),
    modalTagsRow: document.getElementById('modalTagsRow'),
    modalContent: document.getElementById('modalContent'),
    modalBottomStats: document.getElementById('modalBottomStats'),
    backToTopBtn: document.getElementById('backToTopBtn')
  };

  /* =========================================================
   * 1. 工具函数：HTML 转义、正则转义、字数统计、安全 Markdown 渲染
   * ========================================================= */

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 正则字面量转义：防止用户输入 c++ / [] / () / \ 时报错
   */
  function escapeRegExp(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 剔除 Markdown 标记符号与多余空白，提取有效正文文本
   * 规则：不把 # > - * 反引号 表格竖线 等语法符号和空白算入字数
   */
  function extractPlainText(markdown) {
    if (typeof markdown !== 'string' || !markdown) {
      return '';
    }
    var text = markdown.replace(/\r\n?/g, '\n');

    // 移除 HTML 注释
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    // 移除围栏代码块的围栏行（```lang / ~~~lang）
    text = text.replace(/^[ \t]*(?:`{3,}|~{3,})[^\n]*$/gm, '');
    // 图片语法 ![alt](url) -> 保留 alt
    text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    // 链接语法 [label](url) -> 保留 label
    text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    // 移除引用式链接定义 [id]: https://...
    text = text.replace(/^[ \t]*\[[^\]]+\]:[ \t]+\S+.*$/gm, '');
    // 移除表格分隔行 | :--- | :---: |
    text = text.replace(/^[ \t]*\|?(?:[ \t]*:?-{2,}:?[ \t]*\|)+[ \t]*:?-{2,}:?[ \t]*\|?[ \t]*$/gm, '');
    // 移除水平分割线 --- / *** / ___
    text = text.replace(/^[ \t]*(?:[-*_][ \t]*){3,}$/gm, '');
    // 移除标题前缀 # ~ ######
    text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, '');
    // 移除引用前缀 >
    text = text.replace(/^[ \t]*(?:>[ \t]*)+/gm, '');
    // 移除列表与任务列表标记 - / * / + / 1. / [ ]
    text = text.replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '');
    // 移除行内语法符号：反引号、表格竖线、加粗/斜体/删除线标记、残留 # 与 >
    text = text.replace(/[`|*~#>]/g, '');
    text = text.replace(/_{2,}/g, '');
    // 移除多余空白后统计有效字符
    return text.replace(/\s+/g, '');
  }

  /**
   * 估算阅读时长（按 400 字/分钟，至少 1 分钟）
   */
  function estimateReadMinutes(wordCount) {
    return Math.max(1, Math.ceil(wordCount / WORDS_PER_MINUTE));
  }

  /**
   * 卡片文本关键词安全高亮（先对原文本分段匹配，再对每段单独 HTML 转义，杜绝实体误匹配与 XSS）
   */
  function highlightText(rawText, query) {
    var safeSource = String(rawText || '');
    var trimmed = (query || '').trim();
    if (!trimmed) {
      return escapeHtml(safeSource);
    }
    var regex = new RegExp(escapeRegExp(trimmed), 'gi');
    var result = '';
    var lastIndex = 0;
    var match;

    while ((match = regex.exec(safeSource)) !== null) {
      if (match[0].length === 0) {
        regex.lastIndex += 1;
        continue;
      }
      result += escapeHtml(safeSource.slice(lastIndex, match.index));
      result += '<mark class="search-highlight">' + escapeHtml(match[0]) + '</mark>';
      lastIndex = regex.lastIndex;
    }
    result += escapeHtml(safeSource.slice(lastIndex));
    return result;
  }

  /**
   * 正文渲染前转义原始 HTML（禁止 HTML 注入），同时保护 Markdown 代码块与 > 金句语法
   */
  function escapeRawHtmlBeforeMarkdown(markdown) {
    var source = String(markdown || '').replace(/\r\n?/g, '\n');
    var placeholders = [];

    function stash(segment) {
      var token = '@@BOOKBREAK_CODE_' + placeholders.length + '@@';
      placeholders.push(segment);
      return token;
    }

    // 1. 暂存围栏代码块，避免 marked 再次转义导致双重 &lt;
    var masked = source.replace(/(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g, function (match) {
      return stash(match);
    });

    // 2. 暂存行内代码片段
    masked = masked.replace(/(`+)([^`\n]+?)\1/g, function (match) {
      return stash(match);
    });

    // 3. 在非代码区域转义所有 <（彻底阻断任何原始 HTML 标签注入，同时不影响行首 > 引用金句）
    masked = masked.replace(/</g, '&lt;');

    // 4. 还原代码块占位符
    return masked.replace(/@@BOOKBREAK_CODE_(\d+)@@/g, function (_, idx) {
      return placeholders[Number(idx)];
    });
  }

  /**
   * 对 marked 输出的 HTML 做二次 DOM 清洗并包裹表格防溢出
   */
  function sanitizeAndEnhanceHtml(rawHtml) {
    var parser = new DOMParser();
    var doc = parser.parseFromString(rawHtml, 'text/html');
    var forbiddenTags = ['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'form', 'svg'];

    forbiddenTags.forEach(function (tag) {
      var nodes = doc.body.querySelectorAll(tag);
      for (var i = 0; i < nodes.length; i++) {
        nodes[i].remove();
      }
    });

    var allElements = doc.body.querySelectorAll('*');
    for (var j = 0; j < allElements.length; j++) {
      var el = allElements[j];
      var attrs = Array.prototype.slice.call(el.attributes);
      for (var k = 0; k < attrs.length; k++) {
        var attrName = attrs[k].name.toLowerCase();
        var attrVal = attrs[k].value.trim();

        // 移除所有内联事件处理器与危险属性
        if (attrName.indexOf('on') === 0 || attrName === 'srcdoc') {
          el.removeAttribute(attrs[k].name);
          continue;
        }

        // 校验链接与资源协议
        if (attrName === 'href' || attrName === 'src') {
          var lowerVal = attrVal.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
          var isSafeUrl =
            lowerVal.indexOf('http://') === 0 ||
            lowerVal.indexOf('https://') === 0 ||
            lowerVal.indexOf('mailto:') === 0 ||
            lowerVal.indexOf('#') === 0 ||
            lowerVal.indexOf('/') === 0 ||
            lowerVal.indexOf('./') === 0;
          if (!isSafeUrl) {
            el.removeAttribute(attrs[k].name);
          }
        }
      }

      if (el.tagName === 'A' && el.hasAttribute('href')) {
        var href = el.getAttribute('href') || '';
        if (href.indexOf('http://') === 0 || href.indexOf('https://') === 0) {
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      }
    }

    // 为表格包裹横向滚动容器
    var tables = doc.body.querySelectorAll('table');
    for (var t = 0; t < tables.length; t++) {
      var table = tables[t];
      var wrapper = doc.createElement('div');
      wrapper.className = 'md-table-wrap';
      table.parentNode.insertBefore(wrapper, table);
      wrapper.appendChild(table);
    }

    return doc.body.innerHTML;
  }

  function renderSafeMarkdown(markdown) {
    if (!state.hasMarked) {
      return (
        '<div class="p-4 rounded-xl border border-red-300 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200 text-sm">' +
        '<p class="font-semibold mb-1">无法渲染 Markdown 正文</p>' +
        '<p>本地解析库 <code>js/marked.min.js</code> 未加载成功，请检查文件是否完整后刷新页面。</p>' +
        '</div>'
      );
    }
    var safeMd = escapeRawHtmlBeforeMarkdown(markdown);
    var parsedHtml = window.marked.parse(safeMd, {
      gfm: true,
      breaks: true
    });
    return sanitizeAndEnhanceHtml(parsedHtml);
  }

  /* =========================================================
   * 2. 数据校验与预处理
   * ========================================================= */

  function isValidBookItem(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return false;
    }
    var hasRequiredStrings =
      typeof item.id === 'string' && item.id.trim() !== '' &&
      typeof item.title === 'string' && item.title.trim() !== '' &&
      typeof item.author === 'string' &&
      typeof item.summary === 'string' &&
      typeof item.createTime === 'string' &&
      typeof item.content === 'string';
    var hasValidTags = Array.isArray(item.tags) && item.tags.every(function (t) {
      return typeof t === 'string';
    });
    return hasRequiredStrings && hasValidTags;
  }

  function loadAndValidateData() {
    state.hasMarked = Boolean(window.marked && typeof window.marked.parse === 'function');
    if (!state.hasMarked && dom.markedErrorBanner) {
      dom.markedErrorBanner.classList.remove('hidden');
    }

    if (typeof window.BOOKS === 'undefined' || !Array.isArray(window.BOOKS)) {
      state.dataStatus = 'error';
      state.books = [];
      return;
    }

    if (window.BOOKS.length === 0) {
      state.dataStatus = 'empty';
      state.books = [];
      return;
    }

    // 校验数组元素结构完整性
    for (var i = 0; i < window.BOOKS.length; i++) {
      if (!isValidBookItem(window.BOOKS[i])) {
        state.dataStatus = 'error';
        state.books = [];
        return;
      }
    }

    // 预处理字数、阅读时长、纯文本索引，并按 createTime 倒序排列
    var enriched = window.BOOKS.map(function (book) {
      var cleanTags = book.tags
        .map(function (t) { return t.trim(); })
        .filter(Boolean);
      var plainText = extractPlainText(book.content);
      var wordCount = plainText.length;
      var readMinutes = estimateReadMinutes(wordCount);

      return {
        id: book.id.trim(),
        title: book.title.trim(),
        author: book.author.trim() || '佚名',
        tags: cleanTags,
        summary: book.summary.trim(),
        createTime: book.createTime.trim(),
        content: book.content,
        plainText: plainText,
        wordCount: wordCount,
        readMinutes: readMinutes,
        searchHaystack: (
          book.title + '\n' +
          book.author + '\n' +
          cleanTags.join(' ') + '\n' +
          plainText
        ).toLowerCase()
      };
    });

    enriched.sort(function (a, b) {
      if (a.createTime === b.createTime) {
        return b.id.localeCompare(a.id);
      }
      return b.createTime.localeCompare(a.createTime);
    });

    state.books = enriched;
    state.dataStatus = 'ok';
  }

  /* =========================================================
   * 3. 主题切换（深色模式）
   * ========================================================= */

  function syncThemeButtonA11y() {
    if (!dom.themeToggleBtn) return;
    var isDark = document.documentElement.classList.contains('dark');
    dom.themeToggleBtn.setAttribute('aria-pressed', String(isDark));
    dom.themeToggleBtn.setAttribute('aria-label', isDark ? '切换为浅色模式' : '切换为深色模式');
    dom.themeToggleBtn.setAttribute('title', isDark ? '切换为浅色模式' : '切换为深色模式');
  }

  function initThemeToggle() {
    syncThemeButtonA11y();

    dom.themeToggleBtn.addEventListener('click', function () {
      var isCurrentlyDark = document.documentElement.classList.contains('dark');
      var nextTheme = isCurrentlyDark ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
      try {
        localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      } catch (err) {
        // 忽略受限存储异常
      }
      syncThemeButtonA11y();
    });

    // 若用户未手动覆盖，跟随系统浅/深色变化
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      var handleSystemThemeChange = function (e) {
        try {
          if (localStorage.getItem(THEME_STORAGE_KEY)) return;
        } catch (err) {
          // ignore
        }
        document.documentElement.classList.toggle('dark', e.matches);
        syncThemeButtonA11y();
      };
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', handleSystemThemeChange);
      } else if (typeof mq.addListener === 'function') {
        mq.addListener(handleSystemThemeChange);
      }
    }
  }

  /* =========================================================
   * 4. 筛选逻辑与页面渲染
   * ========================================================= */

  function getFilteredBooks() {
    var trimmedQuery = state.searchQuery.trim();
    var queryRegex = trimmedQuery ? new RegExp(escapeRegExp(trimmedQuery), 'i') : null;

    return state.books.filter(function (book) {
      // 标签与搜索为 AND 叠加关系
      if (state.activeTag && book.tags.indexOf(state.activeTag) === -1) {
        return false;
      }
      if (queryRegex) {
        var matched =
          queryRegex.test(book.title) ||
          queryRegex.test(book.author) ||
          queryRegex.test(book.summary) ||
          queryRegex.test(book.plainText) ||
          book.tags.some(function (tag) { return queryRegex.test(tag); });
        if (!matched) return false;
      }
      return true;
    });
  }

  function renderStatsBar(filteredCount) {
    if (state.dataStatus !== 'ok') {
      dom.statsSection.classList.add('hidden');
      return;
    }

    dom.statsSection.classList.remove('hidden');
    var total = state.books.length;
    var latestDate = state.books[0] && state.books[0].createTime ? state.books[0].createTime : '--';
    dom.statsText.textContent = '共 ' + total + ' 篇 · 最近更新于 ' + latestDate;

    var hasActiveFilter = Boolean(state.activeTag || state.searchQuery.trim());
    if (hasActiveFilter) {
      dom.filterStatusWrap.classList.remove('hidden');
      dom.filterStatusWrap.classList.add('flex');
      var parts = [];
      if (state.activeTag) parts.push('#' + state.activeTag);
      if (state.searchQuery.trim()) parts.push('「' + state.searchQuery.trim() + '」');
      dom.filterMatchText.textContent = '筛选 ' + parts.join(' + ') + '：命中 ' + filteredCount + ' 篇';
    } else {
      dom.filterStatusWrap.classList.add('hidden');
      dom.filterStatusWrap.classList.remove('flex');
    }
  }

  function renderTagBar() {
    if (state.dataStatus !== 'ok') {
      dom.tagBar.innerHTML = '';
      return;
    }

    // 统计每个标签的出现次数
    var countMap = Object.create(null);
    state.books.forEach(function (book) {
      book.tags.forEach(function (tag) {
        countMap[tag] = (countMap[tag] || 0) + 1;
      });
    });

    var tags = Object.keys(countMap).sort(function (a, b) {
      if (countMap[b] !== countMap[a]) {
        return countMap[b] - countMap[a];
      }
      return a.localeCompare(b, 'zh-CN');
    });

    if (tags.length === 0) {
      dom.tagBar.innerHTML = '';
      return;
    }

    var shouldCollapseDesktop = !state.tagsExpanded && tags.length > DESKTOP_TAG_LIMIT;
    var html = tags
      .map(function (tag, idx) {
        var isActive = state.activeTag === tag;
        var hideOnDesktop = shouldCollapseDesktop && idx >= DESKTOP_TAG_LIMIT && !isActive;
        var visibilityClass = hideOnDesktop ? 'inline-flex sm:hidden' : 'inline-flex';
        var baseClass =
          'shrink-0 ' + visibilityClass + ' items-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-full text-sm font-medium border transition-colors cursor-pointer select-none';
        var stateClass = isActive
          ? 'bg-amberInk text-paper-card border-amberInk dark:bg-amber-500 dark:text-stone-950 dark:border-amber-500 shadow-sm'
          : 'bg-paper-card text-ink-secondary border-paper-border hover:border-paper-hover hover:text-amberInk dark:bg-charcoal-card dark:text-ink-darkSecondary dark:border-charcoal-border dark:hover:border-charcoal-hover dark:hover:text-amber-400';

        return (
          '<button type="button" data-tag="' + escapeHtml(tag) + '" aria-pressed="' + String(isActive) + '" class="' + baseClass + ' ' + stateClass + '">' +
            '<span>' + escapeHtml(tag) + '</span>' +
            '<span class="text-xs opacity-75">' + countMap[tag] + '</span>' +
          '</button>'
        );
      })
      .join('');

    if (tags.length > DESKTOP_TAG_LIMIT) {
      var hiddenCount = tags.length - DESKTOP_TAG_LIMIT;
      var toggleLabel = state.tagsExpanded ? '收起标签' : '展开全部 (+' + hiddenCount + ')';
      html +=
        '<button type="button" data-tag-toggle="true" aria-expanded="' + String(state.tagsExpanded) + '" class="hidden sm:inline-flex shrink-0 items-center gap-1 min-h-[34px] px-3 py-1 rounded-full text-xs font-medium text-amberInk dark:text-amber-400 bg-paper-soft/80 dark:bg-charcoal-soft border border-dashed border-amberInk/40 dark:border-amber-400/40 hover:bg-paper-soft dark:hover:bg-charcoal-hover transition-colors cursor-pointer">' +
          toggleLabel +
        '</button>';
    }

    dom.tagBar.innerHTML = html;
  }

  function renderStateBlock(type) {
    dom.cardsContainer.innerHTML = '';
    dom.cardsContainer.classList.add('hidden');
    if (dom.loadMoreWrap) {
      dom.loadMoreWrap.classList.add('hidden');
    }
    dom.stateContainer.classList.remove('hidden');

    if (type === 'error') {
      dom.stateContainer.innerHTML =
        '<div role="alert" class="my-8 max-w-lg mx-auto text-center p-8 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30">' +
          '<div class="w-12 h-12 mx-auto mb-4 rounded-full bg-red-100 dark:bg-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center">' +
            '<svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>' +
          '</div>' +
          '<h2 class="font-serif text-lg font-bold text-red-900 dark:text-red-200">数据加载失败，请检查 data/books.js 语法</h2>' +
          '<p class="mt-2 text-sm text-red-800/85 dark:text-red-300/80 leading-relaxed">请确认 <code class="font-mono px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50">data/books.js</code> 正确定义了 <code class="font-mono px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-900/50">window.BOOKS</code> 数组，且每条笔记包含完整的必填字段与合法逗号语法。</p>' +
        '</div>';
      return;
    }

    if (type === 'empty') {
      dom.stateContainer.innerHTML =
        '<div class="my-8 max-w-lg mx-auto text-center p-8 rounded-2xl border border-paper-border dark:border-charcoal-border bg-paper-card dark:bg-charcoal-card">' +
          '<div class="w-12 h-12 mx-auto mb-4 rounded-full bg-paper-soft dark:bg-charcoal-soft text-amberInk dark:text-amber-400 flex items-center justify-center">' +
            '<svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg>' +
          '</div>' +
          '<h2 class="font-serif text-lg font-bold text-ink-primary dark:text-ink-darkPrimary">还没有拆书笔记，去 data/books.js 添加第一条吧</h2>' +
          '<p class="mt-2 text-sm text-ink-secondary dark:text-ink-darkSecondary leading-relaxed">可参考 <code class="font-mono px-1.5 py-0.5 rounded bg-paper-soft dark:bg-charcoal-soft">README.md</code> 中的数据结构模板，将第一篇拆书内容追加到 <code class="font-mono px-1.5 py-0.5 rounded bg-paper-soft dark:bg-charcoal-soft">window.BOOKS</code> 数组中。</p>' +
        '</div>';
      return;
    }

    if (type === 'no-results') {
      dom.stateContainer.innerHTML =
        '<div class="my-8 max-w-lg mx-auto text-center p-8 rounded-2xl border border-paper-border dark:border-charcoal-border bg-paper-card dark:bg-charcoal-card">' +
          '<div class="w-12 h-12 mx-auto mb-4 rounded-full bg-paper-soft dark:bg-charcoal-soft text-ink-muted dark:text-ink-darkMuted flex items-center justify-center">' +
            '<svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>' +
          '</div>' +
          '<h2 class="font-serif text-lg font-bold text-ink-primary dark:text-ink-darkPrimary">没有找到匹配的拆书笔记</h2>' +
          '<p class="mt-2 text-sm text-ink-secondary dark:text-ink-darkSecondary">试试更换搜索关键词，或取消当前标签筛选条件。</p>' +
          '<button type="button" id="emptyResetBtn" class="mt-5 inline-flex items-center justify-center min-h-[44px] px-5 py-2 rounded-xl text-sm font-medium bg-amberInk text-paper-card dark:bg-amber-500 dark:text-stone-950 hover:bg-amberInk-hover dark:hover:bg-amber-400 transition-colors">清除全部筛选</button>' +
        '</div>';

      var emptyResetBtn = document.getElementById('emptyResetBtn');
      if (emptyResetBtn) {
        emptyResetBtn.addEventListener('click', resetAllFilters);
      }
    }
  }

  function renderCards() {
    if (state.dataStatus === 'error') {
      renderStatsBar(0);
      renderStateBlock('error');
      return;
    }
    if (state.dataStatus === 'empty') {
      renderStatsBar(0);
      renderStateBlock('empty');
      return;
    }

    var filtered = getFilteredBooks();
    renderStatsBar(filtered.length);

    if (filtered.length === 0) {
      renderStateBlock('no-results');
      return;
    }

    dom.stateContainer.classList.add('hidden');
    dom.stateContainer.innerHTML = '';
    dom.cardsContainer.classList.remove('hidden');

    var q = state.searchQuery;
    var visibleBooks = filtered.slice(0, state.visibleCount);
    var cardsHtml = visibleBooks
      .map(function (book) {
        var tagsHtml = book.tags
          .map(function (tag) {
            var isCurrentTag = state.activeTag === tag;
            var tagStyle = isCurrentTag
              ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40'
              : 'bg-paper-soft text-ink-secondary border-paper-border/80 dark:bg-charcoal-soft dark:text-ink-darkSecondary dark:border-charcoal-border';
            return (
              '<span class="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs border ' + tagStyle + '">' +
                highlightText(tag, q) +
              '</span>'
            );
          })
          .join('');

        return (
          '<article class="book-card group relative flex flex-col justify-between p-5 sm:p-6 rounded-2xl bg-paper-card dark:bg-charcoal-card border border-paper-border dark:border-charcoal-border hover:border-paper-hover dark:hover:border-charcoal-hover cursor-pointer focus-within:ring-2 focus-within:ring-amberInk/40 dark:focus-within:ring-amber-400/40" data-book-id="' + escapeHtml(book.id) + '" tabindex="0" role="button" aria-label="阅读《' + escapeHtml(book.title) + '》拆书笔记">' +
            '<div>' +
              '<!-- 作者与创建时间 -->' +
              '<div class="flex items-center justify-between gap-3 text-xs text-ink-muted dark:text-ink-darkMuted mb-2.5">' +
                '<span class="truncate font-medium text-ink-secondary dark:text-ink-darkSecondary">' + highlightText(book.author, q) + '</span>' +
                '<time datetime="' + escapeHtml(book.createTime) + '" class="shrink-0 tabular-nums">' + escapeHtml(book.createTime) + '</time>' +
              '</div>' +

              '<!-- 书名 -->' +
              '<h2 class="font-serif text-xl font-bold leading-snug text-ink-primary dark:text-ink-darkPrimary group-hover:text-amberInk dark:group-hover:text-amber-400 transition-colors">' +
                highlightText(book.title, q) +
              '</h2>' +

              '<!-- 两行截断摘要 -->' +
              '<p class="summary-clamp mt-2.5 text-sm leading-relaxed text-ink-secondary dark:text-ink-darkSecondary">' +
                highlightText(book.summary, q) +
              '</p>' +
            '</div>' +

            '<!-- 底部标签 + 字数与预计阅读时长 -->' +
            '<div class="mt-5 pt-3.5 border-t border-paper-border/75 dark:border-charcoal-border/80 flex flex-wrap items-center justify-between gap-2.5">' +
              '<div class="flex flex-wrap items-center gap-1.5">' + tagsHtml + '</div>' +
              '<div class="flex items-center gap-1.5 text-xs text-ink-muted dark:text-ink-darkMuted tabular-nums shrink-0">' +
                '<span>约 ' + book.wordCount.toLocaleString('zh-CN') + ' 字</span>' +
                '<span aria-hidden="true">·</span>' +
                '<span>预计 ' + book.readMinutes + ' 分钟</span>' +
              '</div>' +
            '</div>' +
          '</article>'
        );
      })
      .join('');

    dom.cardsContainer.innerHTML = cardsHtml;

    // 分页按需加载控制（超过 PAGE_SIZE 时分批渲染，保持列表流畅）
    if (dom.loadMoreWrap && dom.loadMoreBtn) {
      var remaining = filtered.length - visibleBooks.length;
      if (remaining > 0) {
        dom.loadMoreWrap.classList.remove('hidden');
        dom.loadMoreBtn.textContent = '加载更多（剩余 ' + remaining + ' 篇）';
      } else {
        dom.loadMoreWrap.classList.add('hidden');
      }
    }
  }

  function resetAllFilters() {
    state.searchQuery = '';
    state.activeTag = null;
    state.visibleCount = PAGE_SIZE;
    if (dom.searchInput) {
      dom.searchInput.value = '';
    }
    updateClearSearchVisibility();
    renderTagBar();
    renderCards();
  }

  function updateClearSearchVisibility() {
    if (!dom.clearSearchBtn) return;
    if (dom.searchInput.value.length > 0) {
      dom.clearSearchBtn.classList.remove('hidden');
      dom.clearSearchBtn.classList.add('flex');
    } else {
      dom.clearSearchBtn.classList.add('hidden');
      dom.clearSearchBtn.classList.remove('flex');
    }
  }

  /* =========================================================
   * 5. 详情弹窗、滚动锁定与 URL Hash 定位
   * ========================================================= */

  function findBookById(id) {
    for (var i = 0; i < state.books.length; i++) {
      if (state.books[i].id === id) {
        return state.books[i];
      }
    }
    return null;
  }

  function setUrlHashSilently(bookId) {
    try {
      var baseUrl = window.location.href.split('#')[0];
      if (bookId) {
        history.replaceState(null, '', baseUrl + '#' + encodeURIComponent(bookId));
      } else {
        history.replaceState(null, '', baseUrl);
      }
    } catch (err) {
      // 某些受限环境不支持 replaceState 时忽略，避免触发滚动跳动
    }
  }

  function lockBodyScroll() {
    if (state.activeBookId !== null) return;
    state.savedScrollY = window.scrollY || window.pageYOffset || 0;
    var scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = scrollbarWidth + 'px';
    }
  }

  function unlockBodyScroll() {
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    document.body.style.paddingRight = '';
    window.scrollTo(0, state.savedScrollY);
  }

  function updateModalScrollIndicators() {
    var el = dom.modalScrollBody;
    if (!el) return;
    var maxScroll = el.scrollHeight - el.clientHeight;
    var progress = maxScroll > 0 ? Math.min(100, Math.max(0, (el.scrollTop / maxScroll) * 100)) : 0;
    dom.readProgressBar.style.width = progress.toFixed(1) + '%';

    if (el.scrollTop > 220) {
      dom.backToTopBtn.classList.remove('hidden');
      dom.backToTopBtn.classList.add('inline-flex');
    } else {
      dom.backToTopBtn.classList.add('hidden');
      dom.backToTopBtn.classList.remove('inline-flex');
    }
  }

  function openModal(bookId, triggerEl, syncHash) {
    var book = findBookById(bookId);
    if (!book) return;

    var wasAlreadyOpen = state.activeBookId !== null;
    if (!wasAlreadyOpen) {
      state.lastTriggerEl = triggerEl || document.activeElement;
      lockBodyScroll();
    }

    state.activeBookId = book.id;

    // 填充元信息与安全渲染后的正文
    dom.modalHeaderTitle.textContent = book.title;
    dom.modalBookTitle.textContent = book.title;
    dom.modalMetaRow.innerHTML =
      '<span>作者：' + escapeHtml(book.author) + '</span>' +
      '<span aria-hidden="true">·</span>' +
      '<time datetime="' + escapeHtml(book.createTime) + '">更新于 ' + escapeHtml(book.createTime) + '</time>' +
      '<span aria-hidden="true">·</span>' +
      '<span>约 ' + book.wordCount.toLocaleString('zh-CN') + ' 字（预计 ' + book.readMinutes + ' 分钟）</span>';

    dom.modalTagsRow.innerHTML = book.tags
      .map(function (tag) {
        return (
          '<button type="button" data-modal-tag="' + escapeHtml(tag) + '" title="点击查看「' + escapeHtml(tag) + '」标签下的全部拆书" class="inline-flex items-center min-h-[44px] sm:min-h-[32px] px-3 sm:px-2.5 py-1 sm:py-0.5 rounded-md text-xs bg-paper-soft text-ink-secondary border border-paper-border hover:border-amberInk/60 hover:text-amberInk dark:bg-charcoal-soft dark:text-ink-darkSecondary dark:border-charcoal-border dark:hover:border-amber-400/60 dark:hover:text-amber-400 transition-colors cursor-pointer">' +
            '#' + escapeHtml(tag) +
          '</button>'
        );
      })
      .join('');

    dom.modalContent.innerHTML = renderSafeMarkdown(book.content);
    dom.modalBottomStats.textContent = book.wordCount.toLocaleString('zh-CN') + ' 字 · 预计 ' + book.readMinutes + ' 分钟';

    // 重置复制按钮状态
    if (state.copyFeedbackTimer) {
      clearTimeout(state.copyFeedbackTimer);
      state.copyFeedbackTimer = null;
    }
    dom.copyLinkText.textContent = '复制链接';

    // 展示弹窗并重置滚动位置
    dom.detailModal.classList.remove('hidden');
    dom.modalScrollBody.scrollTop = 0;
    updateModalScrollIndicators();

    if (syncHash !== false) {
      setUrlHashSilently(book.id);
    }

    // 聚焦关闭按钮便于键盘操作
    dom.closeModalBtn.focus({ preventScroll: true });
  }

  function closeModal(syncHash) {
    if (state.activeBookId === null) return;

    dom.detailModal.classList.add('hidden');
    state.activeBookId = null;

    if (syncHash !== false) {
      setUrlHashSilently('');
    }

    unlockBodyScroll();

    // 焦点回到触发弹窗的原卡片
    if (state.lastTriggerEl && typeof state.lastTriggerEl.focus === 'function') {
      try {
        state.lastTriggerEl.focus({ preventScroll: true });
      } catch (err) {
        // ignore
      }
    }
    state.lastTriggerEl = null;
  }

  function copyShareLink() {
    if (!state.activeBookId) return;
    var shareUrl = window.location.href.split('#')[0] + '#' + encodeURIComponent(state.activeBookId);

    function showSuccess() {
      dom.copyLinkText.textContent = '已复制';
      if (state.copyFeedbackTimer) clearTimeout(state.copyFeedbackTimer);
      state.copyFeedbackTimer = setTimeout(function () {
        dom.copyLinkText.textContent = '复制链接';
      }, 2000);
    }

    function fallbackCopy(text) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        showSuccess();
      } catch (err) {
        dom.copyLinkText.textContent = '请手动复制';
      }
      document.body.removeChild(textarea);
    }

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function' && window.isSecureContext) {
      navigator.clipboard.writeText(shareUrl).then(showSuccess).catch(function () {
        fallbackCopy(shareUrl);
      });
    } else {
      fallbackCopy(shareUrl);
    }
  }

  function handleHashRoute() {
    var rawHash = (window.location.hash || '').replace(/^#/, '').trim();
    if (!rawHash) {
      if (state.activeBookId !== null) {
        closeModal(false);
      }
      return;
    }

    var targetId = rawHash;
    try {
      targetId = decodeURIComponent(rawHash);
    } catch (err) {
      // 保留原始 hash 字符串
    }

    var matchedBook = findBookById(targetId);
    if (matchedBook) {
      openModal(matchedBook.id, null, false);
    }
  }

  /* =========================================================
   * 6. 事件绑定与初始化
   * ========================================================= */

  function bindEvents() {
    // 搜索框输入（200ms 防抖）
    dom.searchInput.addEventListener('input', function () {
      updateClearSearchVisibility();
      if (state.debounceTimer) {
        clearTimeout(state.debounceTimer);
      }
      state.debounceTimer = setTimeout(function () {
        state.searchQuery = dom.searchInput.value;
        state.visibleCount = PAGE_SIZE;
        renderCards();
      }, SEARCH_DEBOUNCE_MS);
    });

    // 搜索框清空按钮
    dom.clearSearchBtn.addEventListener('click', function () {
      if (state.debounceTimer) {
        clearTimeout(state.debounceTimer);
      }
      dom.searchInput.value = '';
      state.searchQuery = '';
      state.visibleCount = PAGE_SIZE;
      updateClearSearchVisibility();
      renderCards();
      dom.searchInput.focus();
    });

    // 重置全部筛选按钮
    dom.resetFilterBtn.addEventListener('click', resetAllFilters);

    // 加载更多按钮（分页追加渲染）
    if (dom.loadMoreBtn) {
      dom.loadMoreBtn.addEventListener('click', function () {
        state.visibleCount += PAGE_SIZE;
        renderCards();
      });
    }

    // 标签栏事件委托：单选切换，再次点击取消；桌面端支持展开/收起超多标签
    dom.tagBar.addEventListener('click', function (e) {
      var toggleBtn = e.target.closest('button[data-tag-toggle]');
      if (toggleBtn) {
        state.tagsExpanded = !state.tagsExpanded;
        renderTagBar();
        return;
      }
      var btn = e.target.closest('button[data-tag]');
      if (!btn) return;
      var clickedTag = btn.getAttribute('data-tag');
      state.activeTag = state.activeTag === clickedTag ? null : clickedTag;
      state.visibleCount = PAGE_SIZE;
      renderTagBar();
      renderCards();
    });

    // 卡片点击与键盘打开弹窗
    dom.cardsContainer.addEventListener('click', function (e) {
      var card = e.target.closest('[data-book-id]');
      if (!card) return;
      openModal(card.getAttribute('data-book-id'), card, true);
    });

    dom.cardsContainer.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var card = e.target.closest('[data-book-id]');
      if (!card) return;
      e.preventDefault();
      openModal(card.getAttribute('data-book-id'), card, true);
    });

    // 弹窗关闭：关闭按钮、点击遮罩、Esc 键
    dom.closeModalBtn.addEventListener('click', function () {
      closeModal(true);
    });
    dom.modalBackdrop.addEventListener('click', function () {
      closeModal(true);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.activeBookId !== null) {
        e.preventDefault();
        closeModal(true);
      }
    });

    // 弹窗内点击标签：关闭弹窗并跳转筛选该标签下的全部拆书
    dom.modalTagsRow.addEventListener('click', function (e) {
      var tagBtn = e.target.closest('button[data-modal-tag]');
      if (!tagBtn) return;
      var targetTag = tagBtn.getAttribute('data-modal-tag');
      if (!targetTag) return;

      closeModal(true);
      if (state.debounceTimer) {
        clearTimeout(state.debounceTimer);
      }
      state.searchQuery = '';
      if (dom.searchInput) {
        dom.searchInput.value = '';
      }
      updateClearSearchVisibility();
      state.activeTag = targetTag;
      state.visibleCount = PAGE_SIZE;
      renderTagBar();
      renderCards();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // 弹窗内复制分享链接
    dom.copyLinkBtn.addEventListener('click', copyShareLink);

    // 弹窗滚动进度与回到顶部按钮
    dom.modalScrollBody.addEventListener('scroll', updateModalScrollIndicators, { passive: true });
    dom.backToTopBtn.addEventListener('click', function () {
      dom.modalScrollBody.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // URL Hash 变化监听
    window.addEventListener('hashchange', handleHashRoute);
  }

  function init() {
    if (dom.footerYear) {
      dom.footerYear.textContent = String(new Date().getFullYear());
    }
    initThemeToggle();
    loadAndValidateData();
    renderTagBar();
    renderCards();
    bindEvents();

    // 支持直接打开 index.html#book001
    if (state.dataStatus === 'ok') {
      handleHashRoute();
    }
  }

  init();
})();
