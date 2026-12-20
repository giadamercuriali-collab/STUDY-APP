(() => {
  const STORAGE_KEY = 'giuriquiz_progress_v1';
  const THEME_KEY = 'giuriquiz_theme';

  const state = {
    data: null,
    articles: {},
    glossary: {},
    acronyms: [],
    acronymsMap: {},
    view: 'home',
    subjectId: null,
    quiz: null, // { title, questions, index, score, answered, selected, sessionWrong }
    progress: loadProgress(),
  };

  const mainEl = document.getElementById('main-content');
  const titleEl = document.getElementById('header-title');
  const backBtn = document.getElementById('btn-back');
  const refreshBtn = document.getElementById('btn-refresh');
  const themeBtn = document.getElementById('btn-theme');

  function loadProgress() {
    try {
      const p = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
      const answered = p.answered || {};
      const simAnswered = p.simAnswered || {};
      const profAnswered = p.profAnswered || {};
      let chapterAnswered = p.chapterAnswered || {};
      let migratedChapterV1 = Boolean(p.migratedChapterV1);
      // Migra automaticamente i progressi pregressi in chapterAnswered senza perdere il lavoro già svolto
      if (!migratedChapterV1 && Object.keys(answered).length > 0 && Object.keys(chapterAnswered).length === 0) {
        chapterAnswered = {};
        for (const [qid, ok] of Object.entries(answered)) {
          if (!(qid in simAnswered)) chapterAnswered[qid] = ok;
        }
        migratedChapterV1 = true;
      }
      return {
        answered,
        chapterAnswered,
        simAnswered,
        profAnswered,
        wrongIds: p.wrongIds || [],
        studiedIds: p.studiedIds || [],
        studiedChapters: p.studiedChapters || [],
        migratedChapterV1,
      };
    } catch {
      return {
        answered: {},
        chapterAnswered: {},
        simAnswered: {},
        profAnswered: {},
        wrongIds: [],
        studiedIds: [],
        studiedChapters: [],
        migratedChapterV1: true,
      };
    }
  }

  function saveProgress() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
  }

  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
    themeBtn.textContent = saved === 'dark' ? '☀️' : '🌙';
  }

  themeBtn.addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem(THEME_KEY, next);
    themeBtn.textContent = next === 'dark' ? '☀️' : '🌙';
  });

  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      refreshBtn.textContent = '⏳';
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.update()));
        }
      } catch {}
      location.reload();
    });
  }

  backBtn.addEventListener('click', () => {
    if (state.view === 'lesson_detail') {
      openLessons(state.subjectId);
    } else if (state.view === 'quiz' || state.view === 'results') {
      if (state.subjectId) openSubject(state.subjectId);
      else openHome();
    } else {
      openHome();
    }
  });

  function setHeader(title, showBack) {
    titleEl.textContent = title;
    backBtn.classList.toggle('hidden', !showBack);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function resolveArticleKey(rawText, subjectHint) {
    const m = rawText.match(/(\d+(?:\s*(?:bis|ter|quater|quinquies|sexies))?)/i);
    if (!m) return null;
    const num = m[1].replace(/\s+/g, ' ').toLowerCase();
    const numInt = parseInt(num, 10);
    const low = rawText.toLowerCase();
    const hint = (subjectHint || '').toLowerCase();
    let code = '';
    if (low.includes('tfue')) code = 'tfue';
    else if (/\btue\b/.test(low)) code = 'tue';
    else if (low.includes('cedu')) code = 'cedu';
    else if (low.includes('prel')) code = 'preleggi';
    else if (/\b(?:l\.|legge|d\.lgs|d\.p\.r)\b/.test(low)) code = 'legge';
    else if (low.includes('cost')) code = 'cost';
    else if (low.includes('c.c') || low.includes('cod. civ')) code = 'cc';
    else if (low.includes('c.p.c')) code = 'cpc';
    else if (low.includes('c.p.')) code = 'cp';
    else if (hint.includes('cost')) {
      if (numInt > 139) return null;
      code = 'cost';
    } else {
      code = 'cc';
    }

    const k1 = `${code}:${num}`;
    if (state.articles[k1]) return k1;
    // Non fare mai fallback incrociato tra Costituzione e Codice Civile o altri trattati/leggi
    if (code === 'cost' || code === 'cc' || code === 'tfue' || code === 'tue' || code === 'cedu' || code === 'preleggi') {
      return k1;
    }
    return null;
  }

  let glossaryRegex = null;
  let acronymRegex = null;

  function buildGlossaryRegex() {
    const keys = Object.keys(state.glossary || {}).sort((a, b) => b.length - a.length);
    if (!keys.length) {
      glossaryRegex = null;
      return;
    }
    const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    glossaryRegex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');
  }

  function buildAcronymRegex() {
    const list = state.acronyms || [];
    if (!list.length) {
      acronymRegex = null;
      state.acronymsMap = {};
      return;
    }
    const map = {};
    for (const item of list) {
      if (item && item.acronym) map[item.acronym] = item;
    }
    state.acronymsMap = map;
    const keys = Object.keys(map).sort((a, b) => b.length - a.length);
    const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // Match case-sensitively outside ASCII/Latin letters so lowercase words (es. "pa", "ue") are untouched
    acronymRegex = new RegExp(`(^|[^A-Za-z\\u00C0-\\u00FF0-9])(${escaped.join('|')})(?![A-Za-z\\u00C0-\\u00FF0-9])`, 'g');
  }

  function linkifyLegalTerms(safeHtml, subjectHint) {
    const hint = (subjectHint || '').toLowerCase();
    if (!glossaryRegex || (!hint.includes('legal') && !hint.includes('english'))) return safeHtml;
    // Skip existing HTML tags and already-linkified buttons
    return safeHtml.split(/(<button\b[\s\S]*?<\/button>|<[^>]+>)/g).map((part) => {
      if (!part || part.startsWith('<')) return part;
      return part.replace(glossaryRegex, (match) => {
        const key = match.toLowerCase();
        if (!state.glossary[key]) return match;
        return `<button type="button" class="art-link term-link" data-term="${esc(key)}">${match}</button>`;
      });
    }).join('');
  }

  function linkifyAcronyms(safeHtml) {
    if (!acronymRegex) return safeHtml;
    return safeHtml.split(/(<button\b[\s\S]*?<\/button>|<[^>]+>)/g).map((part) => {
      if (!part || part.startsWith('<')) return part;
      return part.replace(acronymRegex, (fullMatch, prefix, abbr) => {
        if (!state.acronymsMap[abbr]) return fullMatch;
        return `${prefix}<button type="button" class="art-link acro-link" data-acro="${esc(abbr)}">${abbr}</button>`;
      });
    }).join('');
  }

  function linkifyArticles(str, subjectHint) {
    const safe = esc(str);
    const withArts = safe.replace(
      /\b(artt?\.?\s+\d+(?:\s*(?:bis|ter|quater|quinquies|sexies))?(?:\s*(?:,|e)\s*\d+(?:\s*(?:bis|ter|quater))?)*\s*(?:c\.c\.|Cost\.|c\.p\.c\.|c\.p\.|TFUE|TUE|CEDU|disp\.?\s*prel\.?|preleggi|(?:l\.|d\.lgs\.|d\.p\.r\.)\s*(?:n\.\s*)?\d+\/\d+)?)/gi,
      (match) => {
        const key = resolveArticleKey(match, subjectHint);
        if (!key) return match;
        return `<button type="button" class="art-link" data-art="${esc(key)}" data-raw="${esc(match)}">${match}</button>`;
      }
    );
    return linkifyAcronyms(linkifyLegalTerms(withArts, subjectHint));
  }

  function showAcronymModal(abbr) {
    const entry = state.acronymsMap[abbr];
    if (!entry) return;
    const modal = document.getElementById('art-modal');
    const codeEl = document.getElementById('art-modal-code');
    const titleElM = document.getElementById('art-modal-title');
    const bodyEl = document.getElementById('art-modal-body');
    codeEl.textContent = `🔤 Acronimo · ${entry.category || 'Diritto'}`;
    titleElM.textContent = `${entry.acronym} — ${entry.full}`;
    const refHtml = entry.ref
      ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--border)"><strong>Riferimenti:</strong> ${linkifyArticles(entry.ref)}</div>`
      : '';
    bodyEl.innerHTML = `${linkifyArticles(entry.desc || '')}${refHtml}`;
    modal.classList.remove('hidden');
  }

  function showGlossaryModal(key) {
    const entry = state.glossary[key];
    if (!entry) return;
    const modal = document.getElementById('art-modal');
    const codeEl = document.getElementById('art-modal-code');
    const titleElM = document.getElementById('art-modal-title');
    const bodyEl = document.getElementById('art-modal-body');
    codeEl.textContent = entry.false_friend
      ? `⚠️ False Friend · ${entry.category || 'Legal English'}`
      : `📖 Dizionario · ${entry.category || 'Legal English'}`;
    titleElM.textContent = `${entry.term} → ${entry.it}`;
    bodyEl.textContent = entry.note || '';
    modal.classList.remove('hidden');
  }

  const CC_BOOKS = {
    1: { roman: 'I', short: 'Libro I · Persone e famiglia', full: 'Libro I — Delle persone e della famiglia (Artt. 1–455)' },
    2: { roman: 'II', short: 'Libro II · Successioni', full: 'Libro II — Delle successioni (Artt. 456–809)' },
    3: { roman: 'III', short: 'Libro III · Proprietà', full: 'Libro III — Della proprietà (Artt. 810–1172)' },
    4: { roman: 'IV', short: 'Libro IV · Obbligazioni', full: 'Libro IV — Delle obbligazioni (Artt. 1173–2059)' },
    5: { roman: 'V', short: 'Libro V · Lavoro', full: 'Libro V — Del lavoro (Artt. 2060–2642)' },
    6: { roman: 'VI', short: 'Libro VI · Tutela diritti', full: 'Libro VI — Della tutela dei diritti (Artt. 2643–2969)' },
  };

  function getConstPartLabel(num) {
    const n = parseInt(num, 10);
    if (!n) return 'Costituzione';
    if (n <= 12) return 'Principi fondamentali';
    if (n <= 54) return 'Parte I · Diritti e doveri';
    return 'Parte II · Ordinamento';
  }

  function showArticleModal(key, rawLabel) {
    const modal = document.getElementById('art-modal');
    const codeEl = document.getElementById('art-modal-code');
    const titleElM = document.getElementById('art-modal-title');
    const bodyEl = document.getElementById('art-modal-body');
    const entry = state.articles[key];
    if (entry) {
      if (key.startsWith('cc:') && entry.book && CC_BOOKS[entry.book]) {
        codeEl.textContent = `Codice Civile · ${CC_BOOKS[entry.book].full.split(' (')[0]}`;
      } else if (key.startsWith('cost:')) {
        codeEl.textContent = `Costituzione Italiana · ${getConstPartLabel(entry.num)}`;
      } else {
        codeEl.textContent = entry.code || 'Norma';
      }
      if (key.startsWith('cost_trans:')) {
        titleElM.textContent = entry.title || `Disposizione transitoria ${entry.num}`;
      } else {
        titleElM.textContent = `Art. ${entry.num}${entry.title ? ' — ' + entry.title : ''}`;
      }
      bodyEl.textContent = entry.text;
    } else {
      codeEl.textContent = 'Riferimento normativo';
      titleElM.textContent = rawLabel || key;
      bodyEl.textContent = 'Testo integrale non ancora presente in archivio per questo articolo specifico.';
    }
    modal.classList.remove('hidden');
  }

  document.addEventListener('click', (ev) => {
    const acroBtn = ev.target.closest('.acro-link');
    if (acroBtn) {
      ev.stopPropagation();
      showAcronymModal(acroBtn.dataset.acro);
      return;
    }
    const termBtn = ev.target.closest('.term-link');
    if (termBtn) {
      ev.stopPropagation();
      showGlossaryModal(termBtn.dataset.term);
      return;
    }
    const btn = ev.target.closest('.art-link');
    if (btn) {
      ev.stopPropagation();
      showArticleModal(btn.dataset.art, btn.dataset.raw);
      return;
    }
    if (ev.target.id === 'art-modal' || ev.target.id === 'art-modal-close') {
      document.getElementById('art-modal').classList.add('hidden');
    }
  });

  function allQuestions() {
    const out = [];
    for (const subj of state.data.subjects) {
      for (const q of subj.questions) out.push({ ...q, subjectName: subj.name, subjectId: subj.id });
    }
    return out;
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function openHome() {
    state.view = 'home';
    state.subjectId = null;
    state.quiz = null;
    setHeader('GiuriQuiz', false);

    const all = allQuestions();
    const total = all.length;
    const answeredCount = Object.keys(state.progress.answered).length;
    const correctCount = Object.values(state.progress.answered).filter(Boolean).length;
    const acc = answeredCount ? Math.round((correctCount / answeredCount) * 100) : 0;
    const wrongSet = new Set(state.progress.wrongIds);
    const wrongQs = all.filter((q) => wrongSet.has(q.id));
    const wrongCount = wrongQs.length;
    const totalExamples = state.data.subjects.reduce((s, x) => s + (x.examples?.length || 0), 0);
    const totalSummaries = state.data.subjects.reduce((s, x) => s + (x.summaries?.length || 0), 0);

    const artKeys = Object.keys(state.articles || {});
    const costBtnCount = artKeys.filter((k) => k.startsWith('cost:')).length;
    const ccBtnCount = artKeys.filter((k) => k.startsWith('cc:')).length;
    const otherBtnCount = artKeys.filter((k) => !k.startsWith('cost:') && !k.startsWith('cost_trans:') && !k.startsWith('cc:') && !k.startsWith('preleggi:')).length;

    let html = `
      <div class="stats-grid">
        <div class="stat-box">
          <div class="stat-val">${answeredCount}/${total}</div>
          <div class="stat-lbl">Completate</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${acc}%</div>
          <div class="stat-lbl">Precisione</div>
        </div>
        <div class="stat-box">
          <div class="stat-val">${wrongCount}</div>
          <div class="stat-lbl">Da ripassare</div>
        </div>
      </div>

      <div class="action-row">
        <button class="btn btn-primary" id="btn-review-wrong" ${wrongCount ? '' : 'disabled'}>
          🔁 Ripassa errori (${wrongCount})
        </button>
        <button class="btn btn-secondary" id="btn-lessons">
          📅 Lezioni & Flashcard
        </button>
      </div>
      <div class="action-row">
        <button class="btn btn-secondary" id="btn-summaries">
          📖 Schede studio (${totalSummaries})
        </button>
        <button class="btn btn-secondary" id="btn-examples">
          💡 Esempi prof (${totalExamples})
        </button>
      </div>
      <div class="action-row">
        <button class="btn btn-secondary" id="btn-cost">
          🏛️ Costituzione (${costBtnCount})
        </button>
        <button class="btn btn-secondary" id="btn-cc">
          ⚖️ Codice Civile (${ccBtnCount})
        </button>
      </div>
      <div class="action-row">
        <button class="btn btn-secondary" id="btn-acronyms">
          🔤 Acronimi (${state.acronyms.length})
        </button>
        <button class="btn btn-secondary" id="btn-other-norms">
          🌐 Norme UE & Altre (${otherBtnCount})
        </button>
      </div>

      <div class="section-title">Materie</div>
    `;

    for (const subj of state.data.subjects) {
      const qCount = subj.questions.length;
      const done = subj.questions.filter((q) => q.id in state.progress.answered).length;
      const pct = qCount ? Math.round((done / qCount) * 100) : 0;
      html += `
        <div class="card subject-card" data-subj="${esc(subj.id)}">
          <div class="subject-head">
            <div>
              <div class="subject-name">${esc(subj.name)}</div>
              <div class="subject-prof">${esc(subj.prof || '')}</div>
            </div>
            <span class="badge">${qCount} domande</span>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          <div class="source-caption">${done} di ${qCount} risposte date (${pct}%) · ${(subj.examples || []).length} esempi dalle lezioni</div>
        </div>
      `;
    }

    mainEl.innerHTML = html;

    document.getElementById('btn-review-wrong').addEventListener('click', () => {
      if (wrongQs.length) startQuiz('Ripasso errori', shuffle(wrongQs));
    });

    document.getElementById('btn-lessons').addEventListener('click', () => openLessons(null));
    document.getElementById('btn-summaries').addEventListener('click', () => openSummaries(null));
    document.getElementById('btn-examples').addEventListener('click', openExamples);
    document.getElementById('btn-cost').addEventListener('click', openConstitution);
    document.getElementById('btn-cc').addEventListener('click', openCivilCode);
    document.getElementById('btn-acronyms').addEventListener('click', openAcronyms);
    document.getElementById('btn-other-norms').addEventListener('click', openOtherNorms);

    mainEl.querySelectorAll('.subject-card').forEach((el) => {
      el.addEventListener('click', () => openSubject(el.dataset.subj));
    });
  }

  function openSubject(subjectId) {
    const subj = state.data.subjects.find((s) => s.id === subjectId);
    if (!subj) return openHome();
    state.view = 'subject';
    state.subjectId = subjectId;
    setHeader(subj.name, true);

    const chaptersMap = new Map();
    const sortedQs = [...subj.questions].sort((a, b) => {
      const ca = a.chapter_num ?? 9999;
      const cb = b.chapter_num ?? 9999;
      if (ca !== cb) return ca - cb;
      return (a.sort_key || '9999').localeCompare(b.sort_key || '9999');
    });
    for (const q of sortedQs) {
      const ch = q.chapter || q.date_label || q.topic || 'Generale';
      if (!chaptersMap.has(ch)) chaptersMap.set(ch, []);
      chaptersMap.get(ch).push(q);
    }

    const profTests = subj.questions.filter((q) => q.source_type === 'prof_test');
    const profAnsweredMap = state.progress.profAnswered || {};
    const profDone = profTests.filter((q) => q.id in profAnsweredMap).length;
    const hasProfResume = profDone > 0 && profDone < profTests.length;
    const profPct = profTests.length ? Math.round((profDone / profTests.length) * 100) : 0;
    const wrongInSubj = subj.questions.filter((q) => state.progress.wrongIds.includes(q.id));

    let html = `
      <div class="card">
        <div class="subject-head">
          <div>
            <div class="subject-name">${esc(subj.name)}</div>
            <div class="subject-prof">${esc(subj.prof || '')}</div>
          </div>
          <span class="badge">${subj.questions.length} domande</span>
        </div>
        <div class="action-row" style="margin-top:14px">
          <button class="btn btn-primary" id="btn-sim-20" ${subj.questions.length ? '' : 'disabled'}>🎯 Simulazione (20)</button>
          <button class="btn btn-secondary" id="btn-prof-only" ${profTests.length ? '' : 'disabled'}>${hasProfResume ? `📝 Riprendi Test prof (${profDone + 1}/${profTests.length})` : `📝 Test prof (${profTests.length})`}</button>
        </div>
        ${profDone > 0 && profTests.length > 0 ? `
          <div style="margin-top:10px">
            <div class="progress-track" style="margin:0 0 4px"><div class="progress-fill" style="width:${profPct}%"></div></div>
            <div class="chapter-foot">
              <div class="topic-meta">📝 Test prof: ${profDone}/${profTests.length} completate${profDone === profTests.length ? ' ✅' : ''}</div>
              <button type="button" class="btn btn-secondary btn-xs" id="btn-prof-restart">↺ Da capo</button>
            </div>
          </div>
        ` : ''}
        <div class="action-row" style="margin-top:10px">
          <button class="btn btn-secondary" id="btn-subj-lessons" ${(subj.summaries || []).length ? '' : 'disabled'}>
            📅 Lezioni & Flashcard
          </button>
          <button class="btn btn-secondary" id="btn-subj-summaries" ${(subj.summaries || []).length ? '' : 'disabled'}>
            📖 Schede (${(subj.summaries || []).length})
          </button>
        </div>
        ${wrongInSubj.length ? `<button class="btn btn-secondary btn-block" id="btn-subj-wrong" style="margin-top:10px">🔁 Ripassa errori della materia (${wrongInSubj.length})</button>` : ''}
      </div>

      <div class="section-title">Quiz per Capitolo</div>
    `;

    if (!chaptersMap.size) {
      html += `<div class="empty-state card">Nessun quiz ancora generato per questa materia.</div>`;
    } else {
      const studiedSet = new Set(state.progress.studiedChapters || []);
      for (const [chap, qs] of chaptersMap.entries()) {
        const chapKey = `${subj.id}::${chap}`;
        const isStudied = studiedSet.has(chapKey);
        const doneInChap = qs.filter((q) => q.id in state.progress.chapterAnswered).length;
        const simOnlyCnt = qs.filter(
          (q) => !(q.id in state.progress.chapterAnswered) && (q.id in state.progress.simAnswered)
        ).length;
        const pct = qs.length ? Math.round((doneInChap / qs.length) * 100) : 0;
        const profCnt = qs.filter((q) => q.source_type === 'prof_test').length;
        const manCnt = qs.filter((q) => q.source_type === 'manuale_domande').length;
        const parts = [];
        if (simOnlyCnt) parts.push(`🎯 ${simOnlyCnt} in simulazione`);
        if (profCnt) parts.push(`📝 ${profCnt} Test Prof`);
        if (manCnt) parts.push(`📖 ${manCnt} Manuale`);
        const extra = parts.length ? ` · ${parts.join(' · ')}` : '';
        const hasResume = doneInChap > 0 && doneInChap < qs.length;

        html += `
          <div class="topic-item chapter-item ${isStudied ? 'studied' : ''}" data-chapter="${esc(chap)}">
            <div class="chapter-main">
              <div class="chapter-head">
                <div style="font-weight:600">${esc(chap)}</div>
                <button type="button" class="btn btn-secondary btn-xs btn-chap-studied ${isStudied ? 'active' : ''}" data-chap-key="${esc(chapKey)}">
                  ${isStudied ? '✅ Ripassato' : 'Segna ripassato'}
                </button>
              </div>
              <div class="progress-track" style="margin:6px 0 4px"><div class="progress-fill" style="width:${pct}%"></div></div>
              <div class="chapter-foot">
                <div class="topic-meta">${doneInChap}/${qs.length} nel capitolo${extra}</div>
                <div class="chapter-actions">
                  ${hasResume ? `<button type="button" class="btn btn-secondary btn-xs btn-chap-restart" data-chapter="${esc(chap)}">↺ Da capo</button>` : ''}
                  <span class="badge">${hasResume ? `Riprendi (${doneInChap + 1}/${qs.length})` : `${qs.length} domande`}</span>
                </div>
              </div>
            </div>
          </div>
        `;
      }
    }

    mainEl.innerHTML = html;

    document.getElementById('btn-sim-20').addEventListener('click', () => {
      startQuiz(`${subj.name} — Simulazione`, shuffle(subj.questions).slice(0, 20), { mode: 'sim' });
    });

    document.getElementById('btn-prof-only').addEventListener('click', () => {
      const remaining = profTests.filter((q) => !(q.id in (state.progress.profAnswered || {})));
      if (remaining.length > 0 && remaining.length < profTests.length) {
        startQuiz(`${subj.name} — Test del Professore`, remaining, {
          mode: 'prof',
          totalInChapter: profTests.length,
          offsetInChapter: profTests.length - remaining.length,
        });
      } else {
        startQuiz(`${subj.name} — Test del Professore`, profTests, {
          mode: 'prof',
          totalInChapter: profTests.length,
          offsetInChapter: 0,
        });
      }
    });

    const profRestartBtn = document.getElementById('btn-prof-restart');
    if (profRestartBtn) {
      profRestartBtn.addEventListener('click', () => {
        if (!state.progress.profAnswered) state.progress.profAnswered = {};
        for (const q of profTests) delete state.progress.profAnswered[q.id];
        saveProgress();
        startQuiz(`${subj.name} — Test del Professore`, profTests, {
          mode: 'prof',
          totalInChapter: profTests.length,
          offsetInChapter: 0,
        });
      });
    }

    document.getElementById('btn-subj-lessons').addEventListener('click', () => {
      openLessons(subj.id);
    });

    document.getElementById('btn-subj-summaries').addEventListener('click', () => {
      openSummaries(subj.id);
    });

    const wrongBtn = document.getElementById('btn-subj-wrong');
    if (wrongBtn) {
      wrongBtn.addEventListener('click', () => startQuiz(`${subj.name} — Errori`, shuffle(wrongInSubj), { mode: 'general' }));
    }

    mainEl.querySelectorAll('.btn-chap-studied').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const key = btn.dataset.chapKey;
        const set = new Set(state.progress.studiedChapters || []);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        state.progress.studiedChapters = Array.from(set);
        saveProgress();
        openSubject(subjectId);
      });
    });

    mainEl.querySelectorAll('.btn-chap-restart').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const ch = btn.dataset.chapter;
        const qs = chaptersMap.get(ch) || [];
        startQuiz(ch, qs, { mode: 'chapter', totalInChapter: qs.length, offsetInChapter: 0 });
      });
    });

    mainEl.querySelectorAll('.topic-item').forEach((el) => {
      el.addEventListener('click', () => {
        const ch = el.dataset.chapter;
        const qs = chaptersMap.get(ch) || [];
        const remaining = qs.filter((q) => !(q.id in state.progress.chapterAnswered));
        if (remaining.length > 0 && remaining.length < qs.length) {
          startQuiz(ch, remaining, {
            mode: 'chapter',
            totalInChapter: qs.length,
            offsetInChapter: qs.length - remaining.length,
          });
        } else {
          startQuiz(ch, qs, { mode: 'chapter', totalInChapter: qs.length, offsetInChapter: 0 });
        }
      });
    });
  }

  function snapshotQuestionMeta(q) {
    if (!q) return { simSeen: false, prevResult: null };
    return {
      simSeen: q.id in (state.progress.simAnswered || {}),
      prevResult: q.id in (state.progress.answered || {}) ? state.progress.answered[q.id] : null,
    };
  }

  function startQuiz(title, questions, opts = {}) {
    state.view = 'quiz';
    state.quiz = {
      title,
      questions,
      mode: opts.mode || 'general',
      totalInChapter: opts.totalInChapter || questions.length,
      offsetInChapter: opts.offsetInChapter || 0,
      index: 0,
      score: 0,
      answered: false,
      selected: -1,
      sessionWrong: [],
      qMeta: snapshotQuestionMeta(questions[0]),
    };
    renderQuestion();
  }

  function renderQuestion() {
    const qz = state.quiz;
    const q = qz.questions[qz.index];
    setHeader(qz.title, true);

    const pct = Math.round(((qz.index + (qz.answered ? 1 : 0)) / qz.questions.length) * 100);
    const letters = ['A', 'B', 'C', 'D', 'E'];
    const isProfTest = q.source_type === 'prof_test';
    const isManuale = q.source_type === 'manuale_domande';
    const badgeLabel = isProfTest ? '📝 Test Prof' : isManuale ? '📖 Domande Manuale' : '✨ AI + Lezione';
    const captionText = q.chapter && q.topic && q.chapter !== q.topic
      ? `${q.chapter} · ${q.topic}`
      : (q.topic || q.chapter || '');

    const meta = qz.qMeta || { simSeen: false, prevResult: null };
    const statusBadges = [];
    if (meta.simSeen && qz.mode !== 'sim') {
      statusBadges.push(`<span class="badge sim-seen">🎯 Vista in simulazione</span>`);
    }
    if (meta.prevResult === true) {
      statusBadges.push(`<span class="badge hist-ok">✅ Già risposta bene</span>`);
    } else if (meta.prevResult === false) {
      statusBadges.push(`<span class="badge hist-err">❌ Sbagliata in passato</span>`);
    }

    const counterLabel = qz.offsetInChapter > 0
      ? `Domanda ${qz.offsetInChapter + qz.index + 1} di ${qz.totalInChapter} (${qz.index + 1}/${qz.questions.length} rimaste)`
      : `Domanda ${qz.index + 1} di ${qz.questions.length}`;

    let html = `
      <div class="quiz-header">
        <span>${counterLabel}</span>
        <span class="badge ${isProfTest ? 'prof-test' : ''}">${badgeLabel}</span>
      </div>
      ${statusBadges.length ? `<div class="badge-row">${statusBadges.join('')}</div>` : ''}
      <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>

      <div class="card">
        <div class="source-caption">${esc(captionText)}</div>
        <div class="question-text">${linkifyArticles(q.question, state.subjectId || qz.title)}</div>
        <div class="options-list">
          ${q.options.map((opt, idx) => {
            let cls = 'option-btn';
            if (qz.answered) {
              if (idx === q.correct) cls += ' correct';
              else if (idx === qz.selected) cls += ' wrong';
            }
            return `
              <button class="${cls}" data-idx="${idx}" ${qz.answered ? 'disabled' : ''}>
                <span class="option-letter">${letters[idx] || idx + 1}</span>
                <span>${esc(opt)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;

    if (qz.answered) {
      const ok = qz.selected === q.correct;
      html += `
        <div class="feedback-box">
          <div class="feedback-status ${ok ? 'ok' : 'err'}">
            ${ok ? '✅ Risposta esatta!' : '❌ Risposta errata'}
          </div>
          <div>${linkifyArticles(q.explanation || 'Nessuna spiegazione disponibile.', state.subjectId || qz.title)}</div>
          ${q.prof_example ? `
            <div class="prof-example-box">
              <div class="prof-example-title">💡 Esempio / intervento del prof a lezione</div>
              <div>${linkifyArticles(q.prof_example, state.subjectId || qz.title)}</div>
            </div>
          ` : ''}
          ${q.source_detail ? `<div class="source-caption">Fonte: ${esc(q.source_detail)}</div>` : ''}
          <button class="btn btn-primary btn-block" id="btn-next">
            ${qz.index + 1 < qz.questions.length ? 'Prossima domanda →' : 'Vedi risultati →'}
          </button>
        </div>
      `;
    }

    mainEl.innerHTML = html;

    if (!qz.answered) {
      mainEl.querySelectorAll('.option-btn').forEach((btn) => {
        btn.addEventListener('click', () => selectAnswer(Number(btn.dataset.idx)));
      });
    } else {
      document.getElementById('btn-next').addEventListener('click', () => {
        if (qz.index + 1 < qz.questions.length) {
          qz.index++;
          qz.answered = false;
          qz.selected = -1;
          qz.qMeta = snapshotQuestionMeta(qz.questions[qz.index]);
          renderQuestion();
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          renderResults();
        }
      });
    }
  }

  function selectAnswer(idx) {
    const qz = state.quiz;
    const q = qz.questions[qz.index];
    qz.answered = true;
    qz.selected = idx;
    const ok = idx === q.correct;
    if (ok) qz.score++;
    else qz.sessionWrong.push(q);

    state.progress.answered[q.id] = ok;
    if (qz.mode === 'sim') {
      state.progress.simAnswered[q.id] = ok;
    } else if (qz.mode === 'chapter') {
      state.progress.chapterAnswered[q.id] = ok;
    } else if (qz.mode === 'prof') {
      if (!state.progress.profAnswered) state.progress.profAnswered = {};
      state.progress.profAnswered[q.id] = ok;
    }
    const wrongSet = new Set(state.progress.wrongIds);
    if (ok) wrongSet.delete(q.id);
    else wrongSet.add(q.id);
    state.progress.wrongIds = Array.from(wrongSet);
    saveProgress();

    renderQuestion();
  }

  function renderResults() {
    state.view = 'results';
    const qz = state.quiz;
    const total = qz.questions.length;
    const pct = total ? Math.round((qz.score / total) * 100) : 0;
    setHeader('Risultato', true);

    let html = `
      <div class="card" style="text-align:center">
        <div style="font-size:2.4rem;font-weight:800;color:var(--accent)">${qz.score} / ${total}</div>
        <div style="color:var(--muted);margin-bottom:16px">Precisione: ${pct}%</div>
        <div class="action-row">
          <button class="btn btn-secondary" id="btn-back-menu">Torna indietro</button>
          <button class="btn btn-primary" id="btn-retry-wrong" ${qz.sessionWrong.length ? '' : 'disabled'}>
            Ripeti errori (${qz.sessionWrong.length})
          </button>
        </div>
      </div>
    `;

    if (qz.sessionWrong.length) {
      html += `<div class="section-title">Domande da rivedere</div>`;
      for (const q of qz.sessionWrong) {
        html += `
          <div class="card">
            <div style="font-weight:600;margin-bottom:6px">${esc(q.question)}</div>
            <div style="color:var(--ok);font-size:0.9rem;margin-bottom:6px">✓ ${esc(q.options[q.correct])}</div>
            <div style="font-size:0.88rem;color:var(--muted)">${esc(q.explanation || '')}</div>
            ${q.prof_example ? `<div class="prof-example-box" style="margin-top:8px"><div class="prof-example-title">💡 Esempio del prof</div>${esc(q.prof_example)}</div>` : ''}
          </div>
        `;
      }
    }

    mainEl.innerHTML = html;
    document.getElementById('btn-back-menu').addEventListener('click', () => {
      if (state.subjectId) openSubject(state.subjectId);
      else openHome();
    });
    const retryBtn = document.getElementById('btn-retry-wrong');
    if (retryBtn && qz.sessionWrong.length) {
      retryBtn.addEventListener('click', () => startQuiz(`${qz.title} — Errori`, qz.sessionWrong));
    }
  }

  function openExamples() {
    state.view = 'examples';
    setHeader('Esempi dei Professori', true);

    const allEx = [];
    for (const s of state.data.subjects) {
      for (const ex of s.examples || []) {
        allEx.push({ ...ex, subject: s.name });
      }
    }

    mainEl.innerHTML = `
      <input type="search" id="ex-search" class="search-input" placeholder="Cerca un argomento, parola chiave o lezione..." />
      <div id="ex-list" style="display:flex;flex-direction:column;gap:12px"></div>
    `;

    const listEl = document.getElementById('ex-list');
    const searchEl = document.getElementById('ex-search');

    function renderList(filter) {
      const f = filter.trim().toLowerCase();
      const filtered = allEx.filter((e) =>
        !f ||
        (e.topic || '').toLowerCase().includes(f) ||
        (e.text || '').toLowerCase().includes(f) ||
        (e.subject || '').toLowerCase().includes(f)
      );
      if (!filtered.length) {
        listEl.innerHTML = `<div class="empty-state card">Nessun esempio trovato.</div>`;
        return;
      }
      listEl.innerHTML = filtered.slice(0, 80).map((e) => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:6px">
            <span class="badge prof-test">${esc(e.subject)}</span>
            <span class="source-caption">${esc(e.source || '')}</span>
          </div>
          <div style="font-weight:700;margin-bottom:4px">${esc(e.topic || 'Esempio a lezione')}</div>
          <div style="font-size:0.92rem">${esc(e.text)}</div>
        </div>
      `).join('');
    }

    renderList('');
    searchEl.addEventListener('input', () => renderList(searchEl.value));
  }

  function wrapFlowLines(text, maxChars) {
    const words = String(text || '').trim().split(/\s+/);
    const lines = [];
    let cur = '';
    for (const w of words) {
      if ((cur ? cur.length + 1 : 0) + w.length <= maxChars) {
        cur = cur ? `${cur} ${w}` : w;
      } else {
        if (cur) lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    if (!lines.length) lines.push('');
    return lines;
  }

  function renderFlowchartSVG(flow, fallbackTitle) {
    if (!flow) return '';
    if (Array.isArray(flow)) {
      return flow.map((f) => renderFlowchartSVG(f, fallbackTitle)).join('');
    }
    if (flow.layout === 'multi_section' && Array.isArray(flow.sections)) {
      return flow.sections.map((sec) => renderFlowchartSVG(sec, fallbackTitle)).join('');
    }

    const strokeCol = '#1e293b';
    const lineCol = '#94a3b8';

    function drawTextLines(lines, tx, ty, fontSize, lineH, weight = '600', fill = '#0f172a') {
      const totalH = lines.length * lineH;
      const startY = ty - totalH / 2 + lineH * 0.78;
      return lines.map((ln, idx) =>
        `<text x="${tx}" y="${(startY + idx * lineH).toFixed(1)}" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${esc(ln)}</text>`
      ).join('');
    }

    function drawArrow(x1, y1, x2, y2) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const baseX = x2 - ux * 10;
      const baseY = y2 - uy * 10;
      const px = -uy * 5.5;
      const py = ux * 5.5;
      return `
        <line x1="${x1}" y1="${y1}" x2="${baseX.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="${lineCol}" stroke-width="2" />
        <polygon points="${x2},${y2} ${(baseX + px).toFixed(1)},${(baseY + py).toFixed(1)} ${(baseX - px).toFixed(1)},${(baseY - py).toFixed(1)}" fill="#ffffff" stroke="${lineCol}" stroke-width="1.8" stroke-linejoin="round" />
      `;
    }

    function drawEdgeLabel(label, lx, topY, maxW = 340) {
      if (!label) return 0;
      const lines = wrapFlowLines(label, 34);
      const lh = 13;
      const boxH = lines.length * lh + 8;
      const maxLen = Math.max(...lines.map((l) => l.length));
      const bw = Math.min(maxW, Math.max(84, maxLen * 6.4 + 16));
      els.push(`<rect x="${(lx - bw / 2).toFixed(1)}" y="${topY}" width="${bw.toFixed(1)}" height="${boxH}" rx="7" fill="var(--surface-2)" stroke="${lineCol}" stroke-width="1" />`);
      els.push(drawTextLines(lines, lx, topY + boxH / 2, 10, lh, '700', 'var(--text)'));
      return boxH;
    }

    function drawBranchPill(label, bcx, topY, maxW) {
      if (!label) return;
      const pbw = Math.min(maxW, Math.max(54, String(label).length * 6.1 + 14));
      els.push(`<rect x="${(bcx - pbw / 2).toFixed(1)}" y="${topY}" width="${pbw.toFixed(1)}" height="18" rx="6" fill="var(--bg)" stroke="${lineCol}" stroke-width="1" />`);
      els.push(`<text x="${bcx}" y="${topY + 12.5}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.6" font-weight="700" fill="var(--accent)">${esc(label)}</text>`);
    }

    const els = [];
    let W = 480;
    let totalH = 20;

    if (flow.layout === 'tree') {
      const branches = (flow.branches || []).slice(0, 3);
      const n = Math.max(1, branches.length);
      W = n >= 3 ? 580 : n === 2 ? 480 : 400;
      const cx = W / 2;
      const boxW = 310;
      let y = 14;

      const rootLines = wrapFlowLines(flow.root || flow.start || '', 36);
      const rootH = Math.max(44, rootLines.length * 16 + 18);
      els.push(`<rect x="${cx - boxW / 2}" y="${y}" width="${boxW}" height="${rootH}" rx="12" fill="#fbcfe8" stroke="${strokeCol}" stroke-width="2" />`);
      els.push(drawTextLines(rootLines, cx, y + rootH / 2, 11.5, 15, '700'));
      let prevY = y + rootH;

      let stemEndY = prevY + 16;
      if (flow.edge_label) {
        const pillY = prevY + 8;
        els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${pillY}" stroke="${lineCol}" stroke-width="2" />`);
        const pillH = drawEdgeLabel(flow.edge_label, cx, pillY, W - 24);
        stemEndY = pillY + pillH + 10;
        els.push(`<line x1="${cx}" y1="${pillY + pillH}" x2="${cx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      } else {
        els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      }

      const gap = 14;
      const margin = 14;
      const bw = (W - margin * 2 - gap * (n - 1)) / n;
      const maxChars = n >= 3 ? 19 : 26;
      const hasLabels = branches.some((b) => b.label);
      const branchTopY = stemEndY + (hasLabels ? 36 : 16);

      const firstBx = margin + bw / 2;
      const lastBx = margin + (n - 1) * (bw + gap) + bw / 2;
      if (n > 1) {
        els.push(`<line x1="${firstBx}" y1="${stemEndY}" x2="${lastBx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      }

      const bWrapped = branches.map((b) => wrapFlowLines(b.text || '', maxChars));
      const bh = Math.max(48, Math.max(...bWrapped.map((l) => l.length)) * 14.5 + 18);

      let maxBottom = branchTopY + bh;
      branches.forEach((b, idx) => {
        const bx = margin + idx * (bw + gap);
        const bcx = bx + bw / 2;
        els.push(drawArrow(bcx, stemEndY, bcx, branchTopY));
        if (b.label) drawBranchPill(b.label, bcx, stemEndY + 4, bw - 8);
        els.push(`<rect x="${bx.toFixed(1)}" y="${branchTopY}" width="${bw.toFixed(1)}" height="${bh}" rx="11" fill="#bae6fd" stroke="${strokeCol}" stroke-width="2" />`);
        els.push(drawTextLines(bWrapped[idx], bcx, branchTopY + bh / 2, 10.4, 14, '600'));

        // Nodi foglia indipendenti sotto ciascun ramo (SENZA convergenza!)
        let curY = branchTopY + bh;
        for (const ch of (b.children || []).slice(0, 2)) {
          const chTop = curY + 20;
          els.push(drawArrow(bcx, curY, bcx, chTop));
          const chLines = wrapFlowLines(ch, maxChars);
          const chH = Math.max(42, chLines.length * 14 + 16);
          els.push(`<rect x="${bx.toFixed(1)}" y="${chTop}" width="${bw.toFixed(1)}" height="${chH}" rx="11" fill="#86efac" stroke="${strokeCol}" stroke-width="2" />`);
          els.push(drawTextLines(chLines, bcx, chTop + chH / 2, 10, 13.5, '600'));
          curY = chTop + chH;
          if (curY > maxBottom) maxBottom = curY;
        }
      });
      totalH = maxBottom + 14;
    } else if (flow.layout === 'convergent') {
      const branches = (flow.branches || []).slice(0, 3);
      const n = Math.max(1, branches.length);
      W = n >= 3 ? 580 : n === 2 ? 480 : 400;
      const cx = W / 2;
      const boxW = 310;
      let y = 14;

      const sLines = wrapFlowLines(flow.start || '', 36);
      const sH = Math.max(44, sLines.length * 16 + 18);
      els.push(`<rect x="${cx - boxW / 2}" y="${y}" width="${boxW}" height="${sH}" rx="12" fill="#fbcfe8" stroke="${strokeCol}" stroke-width="2" />`);
      els.push(drawTextLines(sLines, cx, y + sH / 2, 11.5, 15, '700'));
      let prevY = y + sH;

      let stemEndY = prevY + 16;
      if (flow.edge_label) {
        const pillY = prevY + 8;
        els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${pillY}" stroke="${lineCol}" stroke-width="2" />`);
        const pillH = drawEdgeLabel(flow.edge_label, cx, pillY, W - 24);
        stemEndY = pillY + pillH + 10;
        els.push(`<line x1="${cx}" y1="${pillY + pillH}" x2="${cx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      } else {
        els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      }

      const gap = 14;
      const margin = 14;
      const bw = (W - margin * 2 - gap * (n - 1)) / n;
      const maxChars = n >= 3 ? 19 : 26;
      const hasLabels = branches.some((b) => b.label);
      const branchTopY = stemEndY + (hasLabels ? 36 : 16);

      const firstBx = margin + bw / 2;
      const lastBx = margin + (n - 1) * (bw + gap) + bw / 2;
      if (n > 1) {
        els.push(`<line x1="${firstBx}" y1="${stemEndY}" x2="${lastBx}" y2="${stemEndY}" stroke="${lineCol}" stroke-width="2" />`);
      }

      const bWrapped = branches.map((b) => wrapFlowLines(typeof b === 'string' ? b : (b.text || ''), maxChars));
      const bh = Math.max(50, Math.max(...bWrapped.map((l) => l.length)) * 14.5 + 20);

      branches.forEach((b, idx) => {
        const bx = margin + idx * (bw + gap);
        const bcx = bx + bw / 2;
        els.push(drawArrow(bcx, stemEndY, bcx, branchTopY));
        if (typeof b === 'object' && b.label) drawBranchPill(b.label, bcx, stemEndY + 4, bw - 8);
        els.push(`<rect x="${bx.toFixed(1)}" y="${branchTopY}" width="${bw.toFixed(1)}" height="${bh}" rx="11" fill="#bae6fd" stroke="${strokeCol}" stroke-width="2" />`);
        els.push(drawTextLines(bWrapped[idx], bcx, branchTopY + bh / 2, 10.4, 14, '600'));
      });

      const mergeY = branchTopY + bh + 16;
      branches.forEach((_, idx) => {
        const bcx = margin + idx * (bw + gap) + bw / 2;
        els.push(`<line x1="${bcx}" y1="${branchTopY + bh}" x2="${bcx}" y2="${mergeY}" stroke="${lineCol}" stroke-width="2" />`);
      });
      if (n > 1) {
        els.push(`<line x1="${firstBx}" y1="${mergeY}" x2="${lastBx}" y2="${mergeY}" stroke="${lineCol}" stroke-width="2" />`);
      }

      let endY = mergeY + 24;
      if (flow.end_label) {
        const pillY = mergeY + 8;
        els.push(`<line x1="${cx}" y1="${mergeY}" x2="${cx}" y2="${pillY}" stroke="${lineCol}" stroke-width="2" />`);
        const pillH = drawEdgeLabel(flow.end_label, cx, pillY, W - 24);
        endY = pillY + pillH + 16;
        els.push(drawArrow(cx, pillY + pillH, cx, endY));
      } else {
        els.push(drawArrow(cx, mergeY, cx, endY));
      }
      const endLines = wrapFlowLines(flow.end || '', 36);
      const endH = Math.max(46, endLines.length * 15 + 18);
      els.push(`<rect x="${cx - boxW / 2}" y="${endY}" width="${boxW}" height="${endH}" rx="12" fill="#86efac" stroke="${strokeCol}" stroke-width="2" />`);
      els.push(drawTextLines(endLines, cx, endY + endH / 2, 11, 14.5, '700'));
      totalH = endY + endH + 14;
    } else if (flow.layout === 'decision') {
      W = 470;
      const cx = 132;
      const boxW = 220;
      const sideX = 282;
      const sideW = 172;
      let y = 14;

      const sLines = wrapFlowLines(flow.start || '', 26);
      const sH = Math.max(44, sLines.length * 16 + 18);
      els.push(`<rect x="${cx - boxW / 2}" y="${y}" width="${boxW}" height="${sH}" rx="12" fill="#fbcfe8" stroke="${strokeCol}" stroke-width="2" />`);
      els.push(drawTextLines(sLines, cx, y + sH / 2, 11.5, 15, '700'));
      let prevY = y + sH;

      const decs = flow.decisions || [];
      for (let i = 0; i < decs.length; i++) {
        const d = decs[i];
        let nextY = prevY + 24;
        if (d.edge_label) {
          const pillY = prevY + 8;
          els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${pillY}" stroke="${lineCol}" stroke-width="2" />`);
          const pillH = drawEdgeLabel(d.edge_label, cx, pillY, 240);
          nextY = pillY + pillH + 16;
          els.push(drawArrow(cx, pillY + pillH, cx, nextY));
        } else {
          els.push(drawArrow(cx, prevY, cx, nextY));
        }

        const qLines = wrapFlowLines(d.question || '', 20);
        const dH = Math.max(92, qLines.length * 16 + 46);
        const dW = 224;
        const dCy = nextY + dH / 2;
        const pts = `${cx},${nextY} ${cx + dW / 2},${dCy} ${cx},${nextY + dH} ${cx - dW / 2},${dCy}`;
        els.push(`<polygon points="${pts}" fill="#fef08a" stroke="${strokeCol}" stroke-width="2" stroke-linejoin="round" />`);
        els.push(drawTextLines(qLines, cx, dCy, 10.5, 14, '700'));

        // Ramo laterale (es. "Sì" o "No" SEMPRE esplicito!)
        const sideLabel = d.side_label || (d.yes_outcome ? 'Sì' : 'No');
        const sideOutcome = d.side_outcome || d.yes_outcome || d.no_outcome || '';
        const downLabel = d.down_label || (sideLabel === 'Sì' ? 'No' : 'Sì');

        if (sideOutcome) {
          const oLines = wrapFlowLines(sideOutcome, 23);
          const oH = Math.max(46, oLines.length * 14.5 + 18);
          const oY = dCy - oH / 2;
          els.push(drawArrow(cx + dW / 2, dCy, sideX, dCy));
          const lblX = (cx + dW / 2 + sideX) / 2 - 2;
          els.push(`<rect x="${(lblX - 15).toFixed(1)}" y="${(dCy - 21).toFixed(1)}" width="30" height="16" rx="5" fill="var(--bg)" stroke="${lineCol}" stroke-width="1" />`);
          els.push(`<text x="${lblX}" y="${(dCy - 9.5).toFixed(1)}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10.2" font-weight="700" fill="var(--accent)">${esc(sideLabel)}</text>`);
          els.push(`<rect x="${sideX}" y="${oY.toFixed(1)}" width="${sideW}" height="${oH}" rx="12" fill="#86efac" stroke="${strokeCol}" stroke-width="2" />`);
          els.push(drawTextLines(oLines, sideX + sideW / 2, dCy, 10.2, 13.5, '600'));
        }

        prevY = nextY + dH;
        if (i === decs.length - 1) {
          const downArrowEnd = prevY + 34;
          els.push(drawArrow(cx, prevY, cx, downArrowEnd));
          els.push(`<rect x="${cx + 8}" y="${prevY + 6}" width="32" height="17" rx="5" fill="var(--bg)" stroke="${lineCol}" stroke-width="1" />`);
          els.push(`<text x="${cx + 24}" y="${prevY + 18}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10.2" font-weight="700" fill="var(--accent)">${esc(downLabel)}</text>`);
          const endTop = downArrowEnd;
          const endText = d.down_outcome || d.no_next || flow.end || '';
          const eLines = wrapFlowLines(endText, 26);
          const eH = Math.max(46, eLines.length * 15 + 18);
          els.push(`<rect x="${cx - boxW / 2}" y="${endTop}" width="${boxW}" height="${eH}" rx="12" fill="#86efac" stroke="${strokeCol}" stroke-width="2" />`);
          els.push(drawTextLines(eLines, cx, endTop + eH / 2, 11, 14.5, '700'));
          totalH = endTop + eH + 14;
        } else {
          const nextDec = decs[i + 1];
          const gapH = nextDec && nextDec.edge_label ? 24 : 18;
          els.push(`<rect x="${cx + 8}" y="${prevY + 4}" width="32" height="17" rx="5" fill="var(--bg)" stroke="${lineCol}" stroke-width="1" />`);
          els.push(`<text x="${cx + 24}" y="${prevY + 16}" text-anchor="middle" font-family="system-ui, sans-serif" font-size="10.2" font-weight="700" fill="var(--accent)">${esc(downLabel)}</text>`);
          els.push(`<line x1="${cx}" y1="${prevY}" x2="${cx}" y2="${prevY + gapH}" stroke="${lineCol}" stroke-width="2" />`);
          prevY = prevY + gapH;
        }
      }
    } else {
      return '';
    }

    const headerTitle = flow.title || fallbackTitle || '';
    const isWide = W > 420;
    return `
      <div class="flowchart-card">
        ${headerTitle ? `<div class="flowchart-header">${esc(headerTitle)}</div>` : ''}
        <div class="flowchart-wrap ${isWide ? 'wide' : ''}">
          <svg style="min-width:${isWide ? W + 'px' : '100%'}" viewBox="0 0 ${W} ${totalH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(headerTitle || flow.root || flow.start)}">${els.join('')}</svg>
        </div>
        ${isWide ? `<div class="flowchart-hint">↔ Scorri orizzontalmente per vedere tutti i rami</div>` : ''}
      </div>
    `;
  }

  function renderCardVisuals(c, defaultFlow = true) {
    const fc = c.flowchart;
    const hasFlow = Boolean(
      fc && (
        (fc.layout === 'multi_section' && Array.isArray(fc.sections) && fc.sections.length) ||
        fc.layout === 'tree' ||
        fc.layout === 'convergent' ||
        fc.layout === 'decision'
      )
    );
    const hasSchema = Boolean(c.schema && c.schema.length);
    if (!hasFlow && !hasSchema) return '';
    const initMode = hasFlow && defaultFlow ? 'flowchart' : hasSchema ? 'diagram' : 'flowchart';

    return `
      <div class="view-tabs" data-tabs="${esc(c.id || c.topic)}">
        ${hasFlow ? `<button type="button" class="view-tab ${initMode === 'flowchart' ? 'active' : ''}" data-mode="flowchart">🔀 Flusso</button>` : ''}
        ${hasSchema ? `<button type="button" class="view-tab ${initMode === 'diagram' ? 'active' : ''}" data-mode="diagram">🗺️ Diagramma</button>` : ''}
        ${hasSchema ? `<button type="button" class="view-tab" data-mode="outline">🗂️ Schema</button>` : ''}
      </div>
      ${hasFlow ? `
        <div class="flowchart-pane" data-pane="flowchart" style="display:${initMode === 'flowchart' ? 'block' : 'none'}">
          ${renderFlowchartSVG(c.flowchart, c.topic)}
        </div>
      ` : ''}
      ${hasSchema ? `
        <div class="diagram-wrap" data-pane="diagram" style="display:${initMode === 'diagram' ? 'flex' : 'none'}">
          <div class="diag-root">${esc(c.topic)}</div>
          <div class="diag-arrow">▼</div>
          <div class="diag-branches">
            ${c.schema.map((n, idx) => `
              <div class="diag-branch c${idx % 4}">
                <div class="diag-branch-head">${esc(n.nodo)}</div>
                ${(n.figli && n.figli.length) ? `
                  <div class="diag-leaves">
                    ${n.figli.map((fg) => `<div class="diag-leaf">${esc(fg)}</div>`).join('')}
                  </div>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </div>
        <div class="schema-box" data-pane="outline" style="display:none">
          <div class="schema-title">🗂️ Schema riassuntivo</div>
          ${c.schema.map((n) => `
            <div class="schema-node">
              <div class="schema-parent">${esc(n.nodo)}</div>
              ${(n.figli && n.figli.length) ? `
                <ul class="schema-children">
                  ${n.figli.map((fg) => `<li>${esc(fg)}</li>`).join('')}
                </ul>
              ` : ''}
            </div>
          `).join('')}
        </div>
      ` : ''}
    `;
  }

  function wireVisualTabs(rootEl) {
    rootEl.querySelectorAll('.view-tabs[data-tabs]').forEach((tabs) => {
      tabs.querySelectorAll('.view-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
          const box = tabs.parentElement;
          const mode = tab.dataset.mode;
          tabs.querySelectorAll('.view-tab').forEach((t) => t.classList.remove('active'));
          tab.classList.add('active');
          const fp = box.querySelector('[data-pane="flowchart"]');
          const dp = box.querySelector('[data-pane="diagram"]');
          const op = box.querySelector('[data-pane="outline"]');
          if (fp) fp.style.display = mode === 'flowchart' ? 'flex' : 'none';
          if (dp) dp.style.display = mode === 'diagram' ? 'flex' : 'none';
          if (op) op.style.display = mode === 'outline' ? 'block' : 'none';
        });
      });
    });
  }

  function openSummaries(initialSubjectId) {
    state.view = 'summaries';
    setHeader('Schede Riassuntive', true);

    let activeSubj = initialSubjectId || 'all';
    const allCards = [];
    for (const s of state.data.subjects) {
      for (const c of s.summaries || []) {
        allCards.push({ ...c, subjectId: s.id, subjectName: s.name });
      }
    }

    mainEl.innerHTML = `
      <div class="chips-row" id="sum-chips">
        <button class="chip ${activeSubj === 'all' ? 'active' : ''}" data-id="all">Tutte (${allCards.length})</button>
        ${state.data.subjects.map((s) => `
          <button class="chip ${activeSubj === s.id ? 'active' : ''}" data-id="${esc(s.id)}">
            ${esc(s.name)} (${(s.summaries || []).length})
          </button>
        `).join('')}
      </div>
      <input type="search" id="sum-search" class="search-input" placeholder="Cerca un argomento o articolo (es. contratto, art. 1321)..." />
      <div id="sum-list" style="display:flex;flex-direction:column;gap:12px"></div>
    `;

    const listEl = document.getElementById('sum-list');
    const searchEl = document.getElementById('sum-search');

    function renderCards() {
      const f = searchEl.value.trim().toLowerCase();
      const studiedSet = new Set(state.progress.studiedIds);
      const filtered = allCards.filter((c) => {
        if (activeSubj !== 'all' && c.subjectId !== activeSubj) return false;
        if (!f) return true;
        return (
          (c.topic || '').toLowerCase().includes(f) ||
          (c.key_points || []).join(' ').toLowerCase().includes(f) ||
          (c.schema || []).map((n) => `${n.nodo} ${(n.figli || []).join(' ')}`).join(' ').toLowerCase().includes(f) ||
          (c.norme || []).join(' ').toLowerCase().includes(f) ||
          (c.prof_tip || '').toLowerCase().includes(f)
        );
      });

      if (!filtered.length) {
        listEl.innerHTML = `<div class="empty-state card">Nessuna scheda trovata. Le schede complete arriveranno al termine dell'elaborazione dei materiali.</div>`;
        return;
      }

      listEl.innerHTML = filtered.map((c) => {
        const isStudied = studiedSet.has(c.id);
        return `
          <div class="card summary-card ${isStudied ? 'studied' : ''}" data-card="${esc(c.id)}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
              <span class="badge">${esc(c.subjectName)}</span>
              <button class="btn btn-secondary btn-sm btn-toggle-studied" data-id="${esc(c.id)}">
                ${isStudied ? '✅ Ripassata' : 'Segna ripassata'}
              </button>
            </div>
            <div style="font-size:1.05rem;font-weight:700">${esc(c.topic)}</div>
            <ul class="summary-points">
              ${(c.key_points || []).map((pt) => `<li>${linkifyArticles(pt, c.subjectId)}</li>`).join('')}
            </ul>
            ${renderCardVisuals(c, true)}
            ${(c.norme && c.norme.length) ? `
              <div class="norme-row">
                ${c.norme.map((n) => `<span class="norma-pill">${linkifyArticles(n, c.subjectId)}</span>`).join('')}
              </div>
            ` : ''}
            ${c.prof_tip ? `
              <div class="prof-example-box" style="margin-top:10px">
                <div class="prof-example-title">💡 Nota / esempio del prof</div>
                <div>${linkifyArticles(c.prof_tip, c.subjectId)}</div>
              </div>
            ` : ''}
            ${c.source ? `<div class="source-caption" style="margin-top:8px">Fonte: ${esc(c.source)}</div>` : ''}
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.btn-toggle-studied').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          const set = new Set(state.progress.studiedIds);
          if (set.has(id)) set.delete(id);
          else set.add(id);
          state.progress.studiedIds = Array.from(set);
          saveProgress();
          renderCards();
        });
      });

      wireVisualTabs(listEl);
    }

    document.getElementById('sum-chips').querySelectorAll('.chip').forEach((ch) => {
      ch.addEventListener('click', () => {
        activeSubj = ch.dataset.id;
        document.getElementById('sum-chips').querySelectorAll('.chip').forEach((x) => x.classList.remove('active'));
        ch.classList.add('active');
        renderCards();
      });
    });

    searchEl.addEventListener('input', renderCards);
    renderCards();
  }

  function buildFlashcardsForLesson(subj, card) {
    if (card.flashcards && card.flashcards.length) return card.flashcards;
    const fc = [];
    const src = (card.source || '').split('#')[0];
    for (const q of subj.questions || []) {
      if (src && q.source_detail && q.source_detail.includes(src)) {
        fc.push({
          front: q.question,
          back: `✓ ${q.options[q.correct]}\n\n${q.explanation || ''}`,
        });
      }
    }
    for (const pt of card.key_points || []) {
      const arrow = pt.split('→');
      if (arrow.length === 2) {
        fc.push({ front: `Cosa significa: ${arrow[0].trim()}?`, back: arrow[1].trim() });
      }
    }
    for (const n of card.schema || []) {
      for (const fg of n.figli || []) {
        const parts = fg.split(/:\s+/);
        if (parts.length >= 2 && parts[0].length <= 60) {
          fc.push({
            front: `Cos'è / come funziona: ${parts[0].trim()}?`,
            back: parts.slice(1).join(': ').trim(),
          });
        }
      }
    }
    if (card.prof_tip) {
      fc.push({
        front: `💡 Quale esempio ha fatto il prof su "${card.topic}"?`,
        back: card.prof_tip,
      });
    }
    if (!fc.length && (card.key_points || []).length) {
      fc.push({ front: `Spiega in sintesi: ${card.topic}`, back: card.key_points[0] });
    }
    return fc;
  }

  function openLessons(initialSubjectId) {
    state.view = 'lessons';
    setHeader('Lezioni & Flashcard', true);
    let activeSubj = initialSubjectId || state.data.subjects[0]?.id || 'privato';

    mainEl.innerHTML = `
      <div class="chips-row" id="les-chips">
        ${state.data.subjects.map((s) => `
          <button class="chip ${activeSubj === s.id ? 'active' : ''}" data-id="${esc(s.id)}">
            ${esc(s.name)} (${(s.summaries || []).length})
          </button>
        `).join('')}
      </div>
      <input type="search" id="les-search" class="search-input" placeholder="Filtra per data o argomento..." />
      <div id="les-list" class="lesson-day-group"></div>
    `;

    const listEl = document.getElementById('les-list');
    const searchEl = document.getElementById('les-search');

    function renderList() {
      const subj = state.data.subjects.find((s) => s.id === activeSubj);
      if (!subj) return;
      const f = searchEl.value.trim().toLowerCase();
      const cards = [...(subj.summaries || [])].sort((a, b) =>
        (a.sort_key || '9999').localeCompare(b.sort_key || '9999')
      );
      const filtered = cards.filter((c) =>
        !f ||
        (c.topic || '').toLowerCase().includes(f) ||
        (c.date_label || '').toLowerCase().includes(f) ||
        (c.source || '').toLowerCase().includes(f)
      );
      if (!filtered.length) {
        listEl.innerHTML = `<div class="empty-state card">Nessuna lezione trovata.</div>`;
        return;
      }

      let html = '';
      let lastDay = null;
      filtered.forEach((c, idx) => {
        const day = c.date_label || 'Materiali e Dispense';
        if (day !== lastDay) {
          lastDay = day;
          html += `<div class="day-header">📅 ${esc(day)}</div>`;
        }
        const fcCount = buildFlashcardsForLesson(subj, c).length;
        html += `
          <div class="topic-item" data-cidx="${idx}">
            <div style="min-width:0">
              <div style="font-weight:600">${esc(c.topic)}</div>
              <div class="topic-meta">${esc(c.source || '')} · 🃏 ${fcCount} flashcard</div>
            </div>
            <span class="badge">Apri →</span>
          </div>
        `;
      });
      listEl.innerHTML = html;

      listEl.querySelectorAll('.topic-item').forEach((el) => {
        el.addEventListener('click', () => openLessonDetail(subj, filtered[Number(el.dataset.cidx)]));
      });
    }

    document.getElementById('les-chips').querySelectorAll('.chip').forEach((ch) => {
      ch.addEventListener('click', () => {
        activeSubj = ch.dataset.id;
        document.getElementById('les-chips').querySelectorAll('.chip').forEach((x) => x.classList.remove('active'));
        ch.classList.add('active');
        renderList();
      });
    });
    searchEl.addEventListener('input', renderList);
    renderList();
  }

  function openLessonDetail(subj, card) {
    state.view = 'lesson_detail';
    state.subjectId = subj.id;
    setHeader(card.date_label ? `${subj.name} · ${card.date_label}` : subj.name, true);
    const flashcards = buildFlashcardsForLesson(subj, card);
    const srcBase = (card.source || '').split('#')[0];
    const relatedExamples = (subj.examples || []).filter((e) =>
      srcBase && e.source && e.source.includes(srcBase)
    );

    let fcIdx = 0;
    let mode = 'flashcards'; // flashcards | summary | examples

    function render() {
      let body = `
        <div class="card">
          <div class="source-caption">${esc(card.date_label || subj.name)} · ${esc(card.source || '')}</div>
          <div style="font-size:1.08rem;font-weight:700;margin-top:4px">${esc(card.topic)}</div>
          <div class="view-tabs" style="margin-top:12px">
            <button class="view-tab ${mode === 'flashcards' ? 'active' : ''}" data-m="flashcards">🃏 Flashcard (${flashcards.length})</button>
            <button class="view-tab ${mode === 'summary' ? 'active' : ''}" data-m="summary">📖 Scheda & Diagramma</button>
            <button class="view-tab ${mode === 'examples' ? 'active' : ''}" data-m="examples">💡 Prof (${relatedExamples.length})</button>
          </div>
        </div>
      `;

      if (mode === 'flashcards') {
        const cur = flashcards[fcIdx] || { front: card.topic, back: 'Nessuna flashcard' };
        body += `
          <div class="quiz-header">
            <span>Flashcard ${fcIdx + 1} di ${flashcards.length}</span>
            <span class="badge">Tocca per girare</span>
          </div>
          <div class="flashcard-stage" id="fc-stage">
            <div class="flashcard-inner">
              <div class="flashcard-face">
                <div class="flashcard-label">Domanda / Concetto</div>
                <div class="flashcard-body" style="white-space:pre-line">${esc(cur.front)}</div>
                <div class="flashcard-hint">👆 Tocca la carta per vedere la risposta</div>
              </div>
              <div class="flashcard-face flashcard-back">
                <div class="flashcard-label" style="color:var(--accent)">Risposta / Sintesi</div>
                <div class="flashcard-body" style="white-space:pre-line;font-size:0.96rem">${esc(cur.back)}</div>
                <div class="flashcard-hint">👆 Tocca per tornare al fronte</div>
              </div>
            </div>
          </div>
          <div class="fc-controls">
            <button class="btn btn-secondary" id="fc-prev" ${fcIdx === 0 ? 'disabled' : ''}>← Prec</button>
            <button class="btn btn-secondary" id="fc-flip">🔄 Gira</button>
            <button class="btn btn-primary" id="fc-next" ${fcIdx >= flashcards.length - 1 ? 'disabled' : ''}>Succ →</button>
          </div>
        `;
      } else if (mode === 'summary') {
        body += `
          <div class="card">
            <ul class="summary-points">
              ${(card.key_points || []).map((pt) => `<li>${linkifyArticles(pt, subj.id)}</li>`).join('')}
            </ul>
            ${renderCardVisuals(card, true)}
            ${(card.norme && card.norme.length) ? `
              <div class="norme-row">
                ${card.norme.map((n) => `<span class="norma-pill">${esc(n)}</span>`).join('')}
              </div>
            ` : ''}
            ${card.prof_tip ? `
              <div class="prof-example-box" style="margin-top:10px">
                <div class="prof-example-title">💡 Nota / esempio del prof</div>
                <div>${esc(card.prof_tip)}</div>
              </div>
            ` : ''}
          </div>
        `;
      } else {
        if (!relatedExamples.length && !card.prof_tip) {
          body += `<div class="card empty-state">Nessun esempio audio collegato specificamente a questo file.</div>`;
        } else {
          if (card.prof_tip) {
            body += `<div class="card"><div class="prof-example-box"><div class="prof-example-title">💡 Nota sintetica del prof</div>${esc(card.prof_tip)}</div></div>`;
          }
          body += relatedExamples.map((e) => `
            <div class="card">
              <div style="font-weight:700;margin-bottom:4px">${esc(e.topic || 'Esempio a lezione')}</div>
              <div style="font-size:0.92rem">${esc(e.text)}</div>
            </div>
          `).join('');
        }
      }

      mainEl.innerHTML = body;

      mainEl.querySelectorAll('.view-tab[data-m]').forEach((t) => {
        t.addEventListener('click', () => {
          mode = t.dataset.m;
          render();
        });
      });
      wireVisualTabs(mainEl);

      if (mode === 'flashcards') {
        const stage = document.getElementById('fc-stage');
        stage.addEventListener('click', () => stage.classList.toggle('flipped'));
        document.getElementById('fc-flip').addEventListener('click', () => stage.classList.toggle('flipped'));
        document.getElementById('fc-prev').addEventListener('click', () => {
          if (fcIdx > 0) { fcIdx--; render(); }
        });
        document.getElementById('fc-next').addEventListener('click', () => {
          if (fcIdx < flashcards.length - 1) { fcIdx++; render(); }
        });
      }
    }

    render();
  }

  function openAcronyms() {
    state.view = 'acronyms';
    setHeader('Acronimi Giuridici', true);

    const list = state.acronyms || [];
    const categories = Array.from(new Set(list.map((a) => a.category).filter(Boolean)));
    let activeCat = 'all';

    mainEl.innerHTML = `
      <div class="chips-row" id="acro-chips">
        <button class="chip active" data-cat="all">Tutti (${list.length})</button>
        ${categories.map((cat) => {
          const cnt = list.filter((a) => a.category === cat).length;
          return `<button class="chip" data-cat="${esc(cat)}">${esc(cat)} (${cnt})</button>`;
        }).join('')}
      </div>
      <input type="search" id="acro-search" class="search-input" placeholder="Cerca sigla o significato (es. CSM, PdR, TFUE, SCIA)..." />
      <div id="acro-list" style="display:flex;flex-direction:column;gap:10px"></div>
    `;

    const listEl = document.getElementById('acro-list');
    const searchEl = document.getElementById('acro-search');

    function renderAcronyms() {
      const q = searchEl.value.trim().toLowerCase();
      const filtered = list.filter((a) => {
        if (activeCat !== 'all' && a.category !== activeCat) return false;
        if (!q) return true;
        return (
          (a.acronym || '').toLowerCase().includes(q) ||
          (a.full || '').toLowerCase().includes(q) ||
          (a.desc || '').toLowerCase().includes(q) ||
          (a.ref || '').toLowerCase().includes(q)
        );
      });

      if (!filtered.length) {
        listEl.innerHTML = `<div class="empty-state card">Nessun acronimo trovato per "${esc(searchEl.value)}".</div>`;
        return;
      }

      listEl.innerHTML = filtered.map((a) => `
        <div class="card">
          <div class="acro-card-head">
            <span class="acro-abbr">${esc(a.acronym)}</span>
            <span class="badge">${esc(a.category || 'Diritto')}</span>
          </div>
          <div class="acro-full">${esc(a.full)}</div>
          <div class="acro-desc">${linkifyArticles(a.desc || '')}</div>
          ${a.ref ? `
            <div class="norme-row" style="margin-top:8px">
              <span class="norma-pill">${linkifyArticles(a.ref)}</span>
            </div>
          ` : ''}
        </div>
      `).join('');
    }

    document.getElementById('acro-chips').querySelectorAll('.chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.getElementById('acro-chips').querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        activeCat = chip.dataset.cat;
        renderAcronyms();
      });
    });

    searchEl.addEventListener('input', renderAcronyms);
    renderAcronyms();
  }

  function romanToInt(r) {
    const vals = { I: 1, V: 5, X: 10, L: 50 };
    let total = 0;
    const s = String(r || '').toUpperCase().trim();
    for (let i = 0; i < s.length; i++) {
      const cur = vals[s[i]] || 0;
      const nxt = vals[s[i + 1]] || 0;
      total += cur < nxt ? -cur : cur;
    }
    return total || 999999;
  }

  function parseArtSortTuple(key, entry) {
    const [prefix] = key.split(':');
    const orderMap = { cost: 1, cost_trans: 2, preleggi: 3, cc: 4, tue: 5, tfue: 6, cedu: 7, cpc: 8, cp: 9 };
    const numStr = String(entry.num || key.split(':')[1] || '0').toLowerCase();
    if (prefix === 'cost_trans') {
      return [orderMap[prefix], romanToInt(numStr), ''];
    }
    const m = numStr.match(/^(\d+)(.*)$/);
    const n = m ? parseInt(m[1], 10) : 999999;
    const suf = m ? m[2].trim() : numStr;
    return [orderMap[prefix] || 99, n, suf];
  }

  function getSortedArticles(filterFn) {
    return Object.entries(state.articles || {})
      .map(([key, entry]) => ({ key, prefix: key.split(':')[0], ...entry }))
      .filter(filterFn)
      .sort((a, b) => {
        const ta = parseArtSortTuple(a.key, a);
        const tb = parseArtSortTuple(b.key, b);
        if (ta[0] !== tb[0]) return ta[0] - tb[0];
        if (ta[1] !== tb[1]) return ta[1] - tb[1];
        return ta[2].localeCompare(tb[2]);
      });
  }

  function renderNormsBrowser({ viewName, headerTitle, entries, chips, initialChip, searchPlaceholder, pageSize = 100, getBanner = null }) {
    state.view = viewName;
    setHeader(headerTitle, true);

    let activeChipId = initialChip;
    let showLimit = pageSize;

    mainEl.innerHTML = `
      ${chips.length > 1 ? `
        <div class="chips-row" id="norm-chips">
          ${chips.map((ch) => `
            <button class="chip ${ch.id === activeChipId ? 'active' : ''}" data-id="${esc(ch.id)}">${esc(ch.label)}</button>
          `).join('')}
        </div>
      ` : ''}
      <input type="search" id="norm-search" class="search-input" placeholder="${esc(searchPlaceholder)}" />
      <div id="norm-banner" class="codes-count-note"></div>
      <div id="norm-list" style="display:flex;flex-direction:column;gap:10px"></div>
    `;

    const listEl = document.getElementById('norm-list');
    const bannerEl = document.getElementById('norm-banner');
    const searchEl = document.getElementById('norm-search');

    function renderList() {
      const activeChip = chips.find((c) => c.id === activeChipId) || chips[0];
      const q = searchEl.value.trim().toLowerCase();
      const numMatch = q.match(/^(?:art\.?\s*)?(\d+(?:\s*(?:bis|ter|quater|quinquies|sexies|septies|octies|novies|decies))?)$/i);
      const qNum = numMatch ? numMatch[1].replace(/\s+/g, ' ').toLowerCase() : null;

      const filtered = entries.filter((e) => {
        if (activeChip && !activeChip.match(e)) return false;
        if (!q) return true;
        const numLow = String(e.num || '').toLowerCase();
        if (qNum && numLow === qNum) return true;
        return (
          numLow.includes(q) ||
          `art. ${numLow}`.includes(q) ||
          (e.title || '').toLowerCase().includes(q) ||
          (e.text || '').toLowerCase().includes(q) ||
          (e.code || '').toLowerCase().includes(q)
        );
      });

      if (qNum) {
        filtered.sort((a, b) => {
          const aEx = String(a.num || '').toLowerCase() === qNum ? 0 : 1;
          const bEx = String(b.num || '').toLowerCase() === qNum ? 0 : 1;
          return aEx - bEx;
        });
      }

      if (!filtered.length) {
        bannerEl.textContent = '';
        listEl.innerHTML = `<div class="empty-state card">Nessun articolo trovato per "${esc(searchEl.value)}".</div>`;
        return;
      }

      const visible = q ? filtered : filtered.slice(0, showLimit);
      const customBanner = getBanner ? getBanner(activeChipId, filtered.length, visible.length) : '';
      bannerEl.textContent = customBanner || (
        visible.length < filtered.length
          ? `Visualizzati ${visible.length} di ${filtered.length} articoli (usa la ricerca o scorri per caricarne altri)`
          : `${filtered.length} ${filtered.length === 1 ? 'articolo' : 'articoli'}`
      );

      let html = visible.map((e) => {
        let topBadge = e.code || e.prefix.toUpperCase();
        let rightLabel = '';
        if (e.prefix === 'cost') {
          topBadge = 'Costituzione';
          rightLabel = getConstPartLabel(e.num);
        } else if (e.prefix === 'cost_trans') {
          topBadge = 'Disp. transitorie';
          rightLabel = 'Costituzione';
        } else if (e.prefix === 'cc' && e.book && CC_BOOKS[e.book]) {
          topBadge = `Libro ${CC_BOOKS[e.book].roman}`;
          rightLabel = CC_BOOKS[e.book].full.split(' (')[0].replace(/^Libro [IVX]+ — /, '');
        } else if (e.prefix === 'preleggi') {
          topBadge = 'Preleggi';
          rightLabel = 'Disp. legge in generale';
        }

        const headingTitle = e.prefix === 'cost_trans'
          ? (e.title || `Disposizione transitoria ${e.num}`)
          : `Art. ${e.num}${e.title ? ' — ' + e.title : ''}`;

        return `
          <div class="card code-art-card" data-key="${esc(e.key)}">
            <div class="code-art-head">
              <span class="badge">${esc(topBadge)}</span>
              ${rightLabel ? `<span class="source-caption">${esc(rightLabel)}</span>` : ''}
            </div>
            <div class="code-art-title">${esc(headingTitle)}</div>
            <div class="code-art-preview">${esc(e.text)}</div>
          </div>
        `;
      }).join('');

      if (visible.length < filtered.length) {
        const remaining = filtered.length - visible.length;
        html += `
          <div class="action-row">
            <button type="button" class="btn btn-secondary" id="btn-norm-more">Mostra altri (+${Math.min(pageSize, remaining)})</button>
            <button type="button" class="btn btn-secondary" id="btn-norm-all">Mostra tutti (${filtered.length})</button>
          </div>
        `;
      }

      listEl.innerHTML = html;

      listEl.querySelectorAll('.code-art-card').forEach((card) => {
        card.addEventListener('click', () => {
          const key = card.dataset.key;
          showArticleModal(key, key);
        });
      });

      const moreBtn = document.getElementById('btn-norm-more');
      if (moreBtn) {
        moreBtn.addEventListener('click', () => {
          showLimit += pageSize;
          renderList();
        });
      }
      const allBtn = document.getElementById('btn-norm-all');
      if (allBtn) {
        allBtn.addEventListener('click', () => {
          showLimit = filtered.length;
          renderList();
        });
      }
    }

    const chipsRow = document.getElementById('norm-chips');
    if (chipsRow) {
      chipsRow.querySelectorAll('.chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          chipsRow.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
          activeChipId = chip.dataset.id;
          showLimit = pageSize;
          renderList();
        });
      });
    }

    searchEl.addEventListener('input', renderList);
    renderList();
  }

  function openConstitution() {
    const entries = getSortedArticles((e) => e.prefix === 'cost' || e.prefix === 'cost_trans');
    const cMain = entries.filter((e) => e.prefix === 'cost');
    const cTrans = entries.filter((e) => e.prefix === 'cost_trans');
    const cPrinc = cMain.filter((e) => parseInt(e.num, 10) <= 12);
    const cP1 = cMain.filter((e) => { const n = parseInt(e.num, 10); return n >= 13 && n <= 54; });
    const cP2 = cMain.filter((e) => parseInt(e.num, 10) >= 55);

    const chips = [
      { id: 'all_art', label: `Articoli (${cMain.length})`, match: (e) => e.prefix === 'cost' },
      { id: 'princ', label: `Principi fond. (${cPrinc.length})`, match: (e) => e.prefix === 'cost' && parseInt(e.num, 10) <= 12 },
      { id: 'p1', label: `Parte I · Diritti (${cP1.length})`, match: (e) => e.prefix === 'cost' && parseInt(e.num, 10) >= 13 && parseInt(e.num, 10) <= 54 },
      { id: 'p2', label: `Parte II · Ordinamento (${cP2.length})`, match: (e) => e.prefix === 'cost' && parseInt(e.num, 10) >= 55 },
      { id: 'trans', label: `Disp. transitorie (${cTrans.length})`, match: (e) => e.prefix === 'cost_trans' },
      { id: 'all', label: `Tutta (${entries.length})`, match: () => true },
    ];

    renderNormsBrowser({
      viewName: 'constitution',
      headerTitle: 'Costituzione Italiana',
      entries,
      chips,
      initialChip: 'all_art',
      searchPlaceholder: 'Cerca n. articolo o parola (es. 117, uguaglianza, Governo)...',
      pageSize: 200,
    });
  }

  function openCivilCode() {
    const entries = getSortedArticles((e) => e.prefix === 'cc' || e.prefix === 'preleggi');
    const cnt = (b) => entries.filter((e) => e.prefix === 'cc' && e.book === b).length;
    const preCount = entries.filter((e) => e.prefix === 'preleggi').length;
    const ccCount = entries.filter((e) => e.prefix === 'cc').length;

    const chips = [
      { id: 'b1', label: `Libro I (${cnt(1)})`, match: (e) => e.prefix === 'cc' && e.book === 1 },
      { id: 'b2', label: `Libro II (${cnt(2)})`, match: (e) => e.prefix === 'cc' && e.book === 2 },
      { id: 'b3', label: `Libro III (${cnt(3)})`, match: (e) => e.prefix === 'cc' && e.book === 3 },
      { id: 'b4', label: `Libro IV (${cnt(4)})`, match: (e) => e.prefix === 'cc' && e.book === 4 },
      { id: 'b5', label: `Libro V (${cnt(5)})`, match: (e) => e.prefix === 'cc' && e.book === 5 },
      { id: 'b6', label: `Libro VI (${cnt(6)})`, match: (e) => e.prefix === 'cc' && e.book === 6 },
      { id: 'pre', label: `Preleggi (${preCount})`, match: (e) => e.prefix === 'preleggi' },
      { id: 'all', label: `Tutti (${ccCount + preCount})`, match: () => true },
    ];

    renderNormsBrowser({
      viewName: 'civil_code',
      headerTitle: 'Codice Civile (6 Libri)',
      entries,
      chips,
      initialChip: 'b1',
      searchPlaceholder: 'Cerca n. articolo o parola (es. 1321, 2043, contratto, usucapione)...',
      pageSize: 100,
      getBanner: (chipId, total, shown) => {
        const prefixMap = {
          b1: CC_BOOKS[1].full,
          b2: CC_BOOKS[2].full,
          b3: CC_BOOKS[3].full,
          b4: CC_BOOKS[4].full,
          b5: CC_BOOKS[5].full,
          b6: CC_BOOKS[6].full,
          pre: 'Preleggi — Disposizioni sulla legge in generale (Artt. 1–31)',
          all: 'Intero Codice Civile + Preleggi',
        };
        const title = prefixMap[chipId] || '';
        return shown < total
          ? `${title} · Visualizzati ${shown} di ${total} articoli`
          : `${title} · ${total} articoli`;
      },
    });
  }

  function openOtherNorms() {
    const entries = getSortedArticles((e) => !['cost', 'cost_trans', 'cc', 'preleggi'].includes(e.prefix));
    const chips = [
      { id: 'all', label: `Tutte (${entries.length})`, match: () => true },
    ];
    renderNormsBrowser({
      viewName: 'other_norms',
      headerTitle: 'Norme UE, CEDU & Codici',
      entries,
      chips,
      initialChip: 'all',
      searchPlaceholder: 'Cerca TFUE, TUE, CEDU, c.p., c.p.c....',
      pageSize: 100,
    });
  }

  async function init() {
    initTheme();
    saveProgress();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    try {
      const [res, artRes, glosRes, acroRes] = await Promise.all([
        fetch('./data/quizzes.json'),
        fetch('./data/articles.json').catch(() => null),
        fetch('./data/legal_glossary.json').catch(() => null),
        fetch('./data/acronyms.json').catch(() => null),
      ]);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      // Rimuove eventuali ID di errori obsoleti (domande rimosse o sostituite nei quiz)
      const validIds = new Set(allQuestions().map((q) => q.id));
      const cleanedWrong = (state.progress.wrongIds || []).filter((id) => validIds.has(id));
      if (cleanedWrong.length !== (state.progress.wrongIds || []).length) {
        state.progress.wrongIds = cleanedWrong;
        saveProgress();
      }
      if (artRes && artRes.ok) {
        state.articles = await artRes.json();
      }
      if (glosRes && glosRes.ok) {
        state.glossary = await glosRes.json();
        buildGlossaryRegex();
      }
      if (acroRes && acroRes.ok) {
        state.acronyms = await acroRes.json();
        buildAcronymRegex();
      }
      openHome();
    } catch (err) {
      mainEl.innerHTML = `<div class="card empty-state">Impossibile caricare i quiz (${esc(err.message)}).</div>`;
    }
  }

  init();
})();

