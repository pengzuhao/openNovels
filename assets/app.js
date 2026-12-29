/* ==========================================================================
   openNovels · Zero-Dependency Static E-Reader Engine
   ========================================================================== */

(function () {
  "use strict";

  const STORAGE_PREF = "opennovels_prefs_v1";
  const STORAGE_PROGRESS = "opennovels_progress_v1";

  const state = {
    catalog: null,
    currentBook: null,
    currentChapterIndex: -1,
    lightboxItems: [],
    lightboxIndex: -1,
    prefs: { theme: "paper", size: "md", font: "serif" },
    progress: {},
  };

  const els = {
    app: document.getElementById("app"),
    progressBar: document.getElementById("progress-bar"),
    btnHome: document.getElementById("btn-home"),
    btnToc: document.getElementById("btn-toc"),
    btnSettings: document.getElementById("btn-settings"),
    topbarCrumb: document.getElementById("topbar-crumb"),
    settingsPanel: document.getElementById("settings-panel"),
    tocDrawer: document.getElementById("toc-drawer"),
    drawerBackdrop: document.getElementById("drawer-backdrop"),
    drawerTitle: document.getElementById("drawer-book-title"),
    drawerMeta: document.getElementById("drawer-book-meta"),
    drawerList: document.getElementById("drawer-list"),
    btnCloseToc: document.getElementById("btn-close-toc"),
    lightbox: document.getElementById("lightbox"),
    lightboxBackdrop: document.getElementById("lightbox-backdrop"),
    lightboxClose: document.getElementById("lightbox-close"),
    lightboxPrev: document.getElementById("lightbox-prev"),
    lightboxNext: document.getElementById("lightbox-next"),
    lightboxImg: document.getElementById("lightbox-img"),
    lightboxTitle: document.getElementById("lightbox-title"),
    lightboxCaption: document.getElementById("lightbox-caption"),
    lightboxCounter: document.getElementById("lightbox-counter"),
  };

  function loadStorage() {
    try {
      const savedPref = JSON.parse(localStorage.getItem(STORAGE_PREF) || "null");
      if (savedPref) Object.assign(state.prefs, savedPref);
      const savedProg = JSON.parse(localStorage.getItem(STORAGE_PROGRESS) || "null");
      if (savedProg) state.progress = savedProg;
    } catch (_) {}
    applyPrefs();
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_PREF, JSON.stringify(state.prefs));
    } catch (_) {}
  }

  function saveProgress(bookId, chapterId, scrollRatio) {
    state.progress[bookId] = {
      chapterId,
      scrollRatio: Math.max(0, Math.min(1, scrollRatio || 0)),
      updatedAt: Date.now(),
    };
    try {
      localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
    } catch (_) {}
  }

  function applyPrefs() {
    const root = document.documentElement;
    root.dataset.theme = state.prefs.theme;
    root.dataset.size = state.prefs.size;
    root.dataset.font = state.prefs.font;

    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setTheme === state.prefs.theme);
    });
    document.querySelectorAll("[data-set-size]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setSize === state.prefs.size);
    });
    document.querySelectorAll("[data-set-font]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setFont === state.prefs.font);
    });
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatInline(raw) {
    let text = escapeHtml(raw);
    // Inline code first
    text = text.replace(/`([^`]+)`/g, "<code>$1</code>");
    // Bold
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // Italic
    text = text.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
    // Explicit line breaks (trailing two spaces)
    text = text.replace(/  \n/g, "<br />");
    return text;
  }

  function renderMarkdown(md) {
    const lines = md.replace(/\r\n/g, "\n").split("\n");
    const out = [];
    let i = 0;
    let firstChapterH1Seen = false;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      const fenceMatch = trimmed.match(/^(`{3,})[^`]*$/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const closeRe = new RegExp(`^\`{${fence.length},}$`);
        const codeLines = [];
        i++;
        while (i < lines.length && !closeRe.test(lines[i].trim())) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push(`<pre class="log-block"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        out.push("<hr />");
        i++;
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const content = formatInline(hMatch[2].trim());
        const isVolBanner = level === 1 && /^第[一二三四五六七八九十]+卷/.test(hMatch[2].trim());
        if (level === 1 && !isVolBanner) firstChapterH1Seen = true;
        const cls = isVolBanner ? ' class="vol-banner"' : "";
        out.push(`<h${level}${cls}>${content}</h${level}>`);
        i++;
        continue;
      }

      if (trimmed.startsWith(">")) {
        const bqLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bqLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        const inner = bqLines
          .map((l) => (l ? `<p>${formatInline(l)}</p>` : ""))
          .join("");
        out.push(`<blockquote>${inner}</blockquote>`);
        continue;
      }

      // Paragraph block (group consecutive non-empty plain lines)
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^---+$/.test(lines[i].trim()) &&
        !/^#{1,3}\s+/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith(">") &&
        !/^(`{3,})[^`]*$/.test(lines[i].trim())
      ) {
        pLines.push(lines[i]);
        i++;
      }
      const joined = pLines.join("\n").trim();
      const isMetaLine =
        firstChapterH1Seen &&
        out.length <= 6 &&
        (/^\*\*(公元|静默纪元|新纪元)/.test(joined) || /^\*\*视角：/.test(joined));

      if (isMetaLine) {
        out.push(`<p class="meta-line">${formatInline(joined.replace(/\n/g, "  \n"))}</p>`);
      } else {
        out.push(`<p>${formatInline(joined.replace(/\n/g, "  \n"))}</p>`);
      }
    }

    return out.join("\n");
  }

  function renderHome() {
    state.currentBook = null;
    state.currentChapterIndex = -1;
    els.btnToc.hidden = true;
    els.topbarCrumb.hidden = true;
    els.progressBar.style.width = "0%";
    document.title = "openNovels · 开源阅读书架";

    const booksHtml = state.catalog.books
      .map((book) => {
        const prog = state.progress[book.id];
        const savedChapter = prog
          ? book.chapters.find((c) => c.id === prog.chapterId)
          : null;
        const startTarget = savedChapter ? savedChapter.id : book.chapters[0].id;
        const startLabel = savedChapter
          ? `继续阅读 · ${savedChapter.shortTitle}`
          : "开始阅读";

        const volumesHtml = book.volumes
          .map((vol) => {
            const items = book.chapters
              .filter((c) => c.volume === vol.id)
              .map(
                (c) => `
                  <a class="chapter-link-card" href="#/${book.id}/${c.id}">
                    <span>${escapeHtml(c.title)}</span>
                    <span>${c.words.toLocaleString()} 字</span>
                  </a>`
              )
              .join("");
            return `
              <div class="vol-block">
                <h3 class="vol-heading">${escapeHtml(vol.title)}</h3>
                <div class="chapter-grid">${items}</div>
              </div>`;
          })
          .join("");

        const galleryHtml =
          book.gallery && book.gallery.length
            ? `
          <section class="shelf-gallery">
            <h2 class="shelf-toc-title">概念设定图</h2>
            <div class="gallery-grid">
              ${book.gallery
                .map(
                  (item, idx) => `
                  <button type="button" class="gallery-card" data-book-id="${escapeHtml(book.id)}" data-gallery-idx="${idx}" aria-label="查看大图：${escapeHtml(item.title)}">
                    <div class="gallery-frame">
                      <img src="./${book.path}/images/${encodeURIComponent(item.file)}" alt="${escapeHtml(item.title)}" loading="lazy" />
                    </div>
                    <div class="gallery-meta">
                      <span class="gallery-title">${escapeHtml(item.title)}</span>
                      <span class="gallery-caption">${escapeHtml(item.caption)}</span>
                    </div>
                  </button>`
                )
                .join("")}
            </div>
          </section>`
            : "";

        return `
          <section class="book-card">
            <div class="book-cover">
              <div>
                <div class="cover-series">openNovels · 01</div>
                <div class="cover-title">${escapeHtml(book.title)}</div>
                <div class="cover-en">${escapeHtml(book.englishTitle)}</div>
              </div>
              <div class="cover-clock">04:07 · -00:00:03</div>
            </div>
            <div class="book-info">
              <div>
                <h2 class="book-title">${escapeHtml(book.title)}</h2>
                <div class="book-meta">${escapeHtml(book.genre)} · ${(book.totalWords / 10000).toFixed(1)} 万汉字 · ${book.chapters.length} 节 · ${escapeHtml(book.status)}</div>
                <blockquote class="book-quote">${escapeHtml(book.epigraph)}</blockquote>
                <p class="book-synopsis">${escapeHtml(book.synopsis)}</p>
              </div>
              <div class="book-actions">
                <a class="btn-primary" href="#/${book.id}/${startTarget}">${escapeHtml(startLabel)}</a>
                <a class="btn-secondary" href="./${book.path}/${encodeURIComponent(book.fullBookFile)}" download>下载全本 Markdown</a>
              </div>
            </div>
          </section>
          ${galleryHtml}
          <section class="shelf-toc">
            <h2 class="shelf-toc-title">全书目录</h2>
            ${volumesHtml}
          </section>`;
      })
      .join("");

    els.app.innerHTML = `
      <div class="shelf-wrap">
        <div class="shelf-hero">
          <div class="shelf-kicker">Open Reading Shelf</div>
          <h1 class="shelf-heading">openNovels</h1>
          <p class="shelf-sub">个人原创长篇小说开源阅读书架。零广告、零追踪，支持离线下载与护眼沉浸阅读。</p>
        </div>
        ${booksHtml}
      </div>`;

    els.app.querySelectorAll(".gallery-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        const book = state.catalog.books.find((b) => b.id === btn.dataset.bookId);
        if (!book || !book.gallery) return;
        const items = book.gallery.map((g) => ({
          src: `./${book.path}/images/${encodeURIComponent(g.file)}`,
          title: g.title,
          caption: g.caption,
        }));
        openLightbox(items, Number(btn.dataset.galleryIdx) || 0);
      });
    });

    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function renderLightbox() {
    if (!state.lightboxItems.length || state.lightboxIndex < 0) return;
    const item = state.lightboxItems[state.lightboxIndex];
    els.lightboxImg.src = item.src;
    els.lightboxImg.alt = item.title;
    els.lightboxTitle.textContent = item.title;
    els.lightboxCaption.textContent = item.caption;
    els.lightboxCounter.textContent = `${state.lightboxIndex + 1} / ${state.lightboxItems.length}`;
    const multi = state.lightboxItems.length > 1;
    els.lightboxPrev.hidden = !multi;
    els.lightboxNext.hidden = !multi;
  }

  function openLightbox(items, index) {
    state.lightboxItems = items;
    state.lightboxIndex = index;
    els.settingsPanel.hidden = true;
    closeDrawer();
    renderLightbox();
    els.lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    els.lightboxClose.focus();
  }

  function closeLightbox() {
    if (els.lightbox.hidden) return;
    els.lightbox.hidden = true;
    els.lightboxImg.src = "";
    state.lightboxItems = [];
    state.lightboxIndex = -1;
    document.body.style.overflow = "";
  }

  function stepLightbox(delta) {
    const len = state.lightboxItems.length;
    if (!len) return;
    state.lightboxIndex = (state.lightboxIndex + delta + len) % len;
    renderLightbox();
  }

  function populateDrawer(book, activeId) {
    els.drawerTitle.textContent = book.title;
    els.drawerMeta.textContent = `${(book.totalWords / 10000).toFixed(1)} 万字 · 共 ${book.chapters.length} 节`;

    const frag = document.createDocumentFragment();
    book.volumes.forEach((vol) => {
      const h = document.createElement("div");
      h.className = "drawer-vol";
      h.textContent = vol.title;
      frag.appendChild(h);

      book.chapters
        .filter((c) => c.volume === vol.id)
        .forEach((c) => {
          const btn = document.createElement("button");
          btn.className = "drawer-item" + (c.id === activeId ? " active" : "");
          btn.innerHTML = `<span>${escapeHtml(c.title)}</span><span class="drawer-item-words">${c.words.toLocaleString()}</span>`;
          btn.addEventListener("click", () => {
            closeDrawer();
            location.hash = `#/${book.id}/${c.id}`;
          });
          frag.appendChild(btn);
        });
    });

    els.drawerList.innerHTML = "";
    els.drawerList.appendChild(frag);
  }

  async function renderChapter(book, chapterId) {
    const idx = book.chapters.findIndex((c) => c.id === chapterId);
    if (idx === -1) {
      state.currentBook = book;
      state.currentChapterIndex = -1;
      els.btnToc.hidden = false;
      els.topbarCrumb.hidden = false;
      els.topbarCrumb.textContent = `${book.title} · 未找到章节`;
      els.progressBar.style.width = "0%";
      document.title = `未找到该章节 · ${book.title}`;
      populateDrawer(book, "");
      els.app.innerHTML = `
        <div class="error-state">
          <h2>未找到该章节</h2>
          <p>章节标识 <code>${escapeHtml(chapterId)}</code> 不存在或已更名。</p>
          <p><a class="btn-primary" href="#/">返回书架</a></p>
        </div>`;
      return;
    }

    state.currentBook = book;
    state.currentChapterIndex = idx;
    const chapter = book.chapters[idx];
    const prev = idx > 0 ? book.chapters[idx - 1] : null;
    const next = idx < book.chapters.length - 1 ? book.chapters[idx + 1] : null;

    els.btnToc.hidden = false;
    els.topbarCrumb.hidden = false;
    els.topbarCrumb.textContent = `${book.title} · ${chapter.shortTitle}`;
    document.title = `${chapter.title} · ${book.title}`;
    populateDrawer(book, chapter.id);

    els.app.innerHTML = `<div class="loading-state">正在加载章节…</div>`;

    try {
      const res = await fetch(`./${book.path}/chapters/${chapter.file}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const md = await res.text();
      const html = renderMarkdown(md);

      els.app.innerHTML = `
        <div class="reader-wrap">
          <article class="reader-article">${html}</article>
          <nav class="reader-nav" aria-label="章节导航">
            <button id="nav-prev" class="nav-btn reader-nav-prev" ${prev ? "" : "disabled"}>
              ${prev ? `← ${escapeHtml(prev.shortTitle)}` : "已是开篇"}
            </button>
            <button id="nav-toc-inline" class="nav-btn reader-nav-mid">目录</button>
            <button id="nav-next" class="nav-btn reader-nav-next" ${next ? "" : "disabled"}>
              ${next ? `${escapeHtml(next.shortTitle)} →` : "全书完"}
            </button>
          </nav>
        </div>`;

      if (prev) {
        document.getElementById("nav-prev").addEventListener("click", () => {
          location.hash = `#/${book.id}/${prev.id}`;
        });
      }
      if (next) {
        document.getElementById("nav-next").addEventListener("click", () => {
          location.hash = `#/${book.id}/${next.id}`;
        });
      }
      document.getElementById("nav-toc-inline").addEventListener("click", openDrawer);

      // Restore scroll position if returning to same saved chapter
      const saved = state.progress[book.id];
      if (saved && saved.chapterId === chapter.id && saved.scrollRatio > 0.02 && saved.scrollRatio < 0.96) {
        requestAnimationFrame(() => {
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
          window.scrollTo({ top: Math.round(maxScroll * saved.scrollRatio), behavior: "instant" });
          updateScrollProgress();
        });
      } else {
        window.scrollTo({ top: 0, behavior: "instant" });
        saveProgress(book.id, chapter.id, 0);
        updateScrollProgress();
      }
    } catch (err) {
      els.app.innerHTML = `
        <div class="error-state">
          <h2>章节加载失败</h2>
          <p>无法读取正文文件（${escapeHtml(String(err.message || err))}）。请刷新页面重试。</p>
          <p><a class="btn-secondary" href="#/">返回书架</a></p>
        </div>`;
    }
  }

  function openDrawer() {
    els.tocDrawer.hidden = false;
    els.drawerBackdrop.hidden = false;
    els.settingsPanel.hidden = true;
    const active = els.drawerList.querySelector(".drawer-item.active");
    if (active) active.scrollIntoView({ block: "center" });
  }

  function closeDrawer() {
    els.tocDrawer.hidden = true;
    els.drawerBackdrop.hidden = true;
  }

  let scrollTimer = null;
  function updateScrollProgress() {
    if (!state.currentBook || state.currentChapterIndex < 0) {
      els.progressBar.style.width = "0%";
      return;
    }
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    els.progressBar.style.width = `${(ratio * 100).toFixed(1)}%`;

    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      const ch = state.currentBook.chapters[state.currentChapterIndex];
      if (ch) saveProgress(state.currentBook.id, ch.id, ratio);
    }, 250);
  }

  function route() {
    closeDrawer();
    closeLightbox();
    els.settingsPanel.hidden = true;
    if (!state.catalog) return;

    const hash = location.hash.replace(/^#\/?/, "").trim();
    if (!hash) {
      renderHome();
      return;
    }

    const parts = hash.split("/").filter(Boolean);
    const book = state.catalog.books.find((b) => b.id === parts[0]);
    if (!book) {
      renderHome();
      return;
    }
    const chapterId = parts[1] || book.chapters[0].id;
    renderChapter(book, chapterId);
  }

  function bindEvents() {
    els.btnHome.addEventListener("click", () => {
      location.hash = "#/";
    });
    els.btnToc.addEventListener("click", openDrawer);
    els.btnCloseToc.addEventListener("click", closeDrawer);
    els.drawerBackdrop.addEventListener("click", closeDrawer);
    els.lightboxBackdrop.addEventListener("click", closeLightbox);
    els.lightboxClose.addEventListener("click", closeLightbox);
    els.lightboxPrev.addEventListener("click", () => stepLightbox(-1));
    els.lightboxNext.addEventListener("click", () => stepLightbox(1));

    els.btnSettings.addEventListener("click", (e) => {
      e.stopPropagation();
      els.settingsPanel.hidden = !els.settingsPanel.hidden;
    });

    document.addEventListener("click", (e) => {
      if (!els.settingsPanel.hidden && !els.settingsPanel.contains(e.target) && e.target !== els.btnSettings) {
        els.settingsPanel.hidden = true;
      }
    });

    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prefs.theme = btn.dataset.setTheme;
        applyPrefs();
        savePrefs();
      });
    });
    document.querySelectorAll("[data-set-size]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prefs.size = btn.dataset.setSize;
        applyPrefs();
        savePrefs();
      });
    });
    document.querySelectorAll("[data-set-font]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.prefs.font = btn.dataset.setFont;
        applyPrefs();
        savePrefs();
      });
    });

    window.addEventListener("hashchange", route);
    window.addEventListener("scroll", updateScrollProgress, { passive: true });

    document.addEventListener("keydown", (e) => {
      if (e.target && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      if (!els.lightbox.hidden) {
        if (e.key === "Escape") closeLightbox();
        else if (e.key === "ArrowLeft") stepLightbox(-1);
        else if (e.key === "ArrowRight") stepLightbox(1);
        return;
      }
      if (e.key === "Escape") {
        closeDrawer();
        els.settingsPanel.hidden = true;
        return;
      }
      if (!state.currentBook) return;
      if (e.key === "ArrowLeft" && state.currentChapterIndex > 0) {
        const prev = state.currentBook.chapters[state.currentChapterIndex - 1];
        location.hash = `#/${state.currentBook.id}/${prev.id}`;
      } else if (
        e.key === "ArrowRight" &&
        state.currentChapterIndex < state.currentBook.chapters.length - 1
      ) {
        const next = state.currentBook.chapters[state.currentChapterIndex + 1];
        location.hash = `#/${state.currentBook.id}/${next.id}`;
      }
    });
  }

  async function init() {
    loadStorage();
    bindEvents();
    try {
      const res = await fetch("./books.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.catalog = await res.json();
      route();
    } catch (err) {
      els.app.innerHTML = `
        <div class="error-state">
          <h2>书架目录加载失败</h2>
          <p>${escapeHtml(String(err.message || err))}</p>
        </div>`;
    }
  }

  init();
})();
