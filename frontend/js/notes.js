/**
 * FoodLedger global shared notes (home page).
 * Independent feature - does not touch Food/Egg flows.
 */
(function () {
  const api = window.FoodLedgerApi;
  if (!api) return;

  const els = {
    openBtn: document.getElementById('btnOpenNotes'),
    modal: document.getElementById('notesModal'),
    closeBtn: document.getElementById('btnCloseNotes'),
    addBtn: document.getElementById('btnAddNote'),
    list: document.getElementById('notesList'),
    count: document.getElementById('notesCount'),
    title: document.getElementById('noteTitleInput'),
    content: document.getElementById('noteContentInput'),
    status: document.getElementById('notesSaveStatus'),
    deleteBtn: document.getElementById('btnDeleteNote'),
    confirmModal: document.getElementById('noteDeleteConfirmModal'),
    confirmMsg: document.getElementById('noteDeleteConfirmMessage'),
    cancelDelete: document.getElementById('btnCancelNoteDelete'),
    confirmDelete: document.getElementById('btnConfirmNoteDelete'),
  };
  if (!els.openBtn || !els.modal) return;

  let notes = [];
  let activeId = null;
  let saveTimer = null;
  let saving = false;
  let pendingSave = false;
  let lastSavedFingerprint = '';
  let isCreating = false;
  let deleteTargetId = null;
  let createPromise = null; // tracks in-flight optimistic create

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.innerHTML = `
      <span class="toast-dot" aria-hidden="true"></span>
      <span class="toast-msg">${escapeHtml(message)}</span>
      <button class="toast-close" aria-label="Dismiss">&times;</button>
    `;
    el.querySelector('.toast-close').addEventListener('click', () => el.remove());
    container.appendChild(el);
    setTimeout(() => { el.classList.add('toast-out'); setTimeout(() => el.remove(), 250); }, 4200);
  }

  function setStatus(text, state) {
    els.status.textContent = text;
    els.status.dataset.state = state || '';
  }

  function currentFingerprint() {
    return JSON.stringify({ id: activeId, title: els.title.value, content: els.content.value });
  }

  function isTempId(id) {
    return typeof id === 'string' && id.startsWith('tmp-');
  }

  function hasUnsavedChanges() {
    if (!activeId) return false;
    // For a temp note that hasn't been created on server yet, treat non-empty/edited content as unsaved.
    if (isTempId(activeId)) return true;
    return currentFingerprint() !== lastSavedFingerprint;
  }

  function setEditorEnabled(enabled) {
    els.title.disabled = !enabled;
    els.content.disabled = !enabled;
    els.deleteBtn.disabled = !enabled;
  }

  function updateCount() {
    // count only real notes for clarity, but temp is also a note the user sees
    els.count.textContent = String(notes.length);
  }

  function fmtTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' });
  }

  function getActiveNote() {
    return notes.find(n => n.id === activeId) || null;
  }

  function renderList() {
    updateCount();
    if (!notes.length) {
      els.list.innerHTML = '<div class="notes-empty">No notes yet. Click + to create one.</div>';
      return;
    }
    els.list.innerHTML = notes.map(n => {
      const active = n.id === activeId ? ' is-active' : '';
      const title = (n.title || '').trim() || 'Untitled';
      const preview = (n.content || '').trim().replace(/\s+/g, ' ');
      const snippet = preview ? preview.slice(0, 48) + (preview.length > 48 ? '?' : '') : 'No content yet';
      return `
        <div class="note-list-item${active}">
          <button type="button" class="note-list-select" data-note-id="${escapeHtml(String(n.id))}" aria-label="Open note ${escapeHtml(title)}">
            <span class="note-list-title">${escapeHtml(title)}</span>
            <span class="note-list-snippet">${escapeHtml(snippet)}</span>
            <span class="note-list-meta">${escapeHtml(isTempId(n.id) ? 'New note' : fmtTime(n.updated_at || n.created_at))}</span>
          </button>
          <button type="button" class="note-list-delete" data-delete-note-id="${escapeHtml(String(n.id))}" aria-label="Delete note ${escapeHtml(title)}" title="Delete note">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>`;
    }).join('');

    els.list.querySelectorAll('[data-note-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const raw = btn.getAttribute('data-note-id');
        const id = /^\d+$/.test(raw) ? Number(raw) : raw;
        if (!id || id === activeId) return;
        await openNote(id);
      });
    });
    els.list.querySelectorAll('[data-delete-note-id]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const raw = btn.getAttribute('data-delete-note-id');
        const id = /^\d+$/.test(raw) ? Number(raw) : raw;
        await requestDeleteConfirm(id);
      });
    });
  }

  function syncActiveNoteFromEditor() {
    const n = getActiveNote();
    if (!n) return;
    n.title = els.title.value;
    n.content = els.content.value;
    n.updated_at = new Date().toISOString();
  }

  function loadLocalNoteIntoEditor(id) {
    const note = notes.find(n => n.id === id);
    if (!note) return false;
    activeId = note.id;
    els.title.value = note.title || '';
    els.content.value = note.content || '';
    lastSavedFingerprint = isTempId(note.id) ? '' : currentFingerprint();
    setEditorEnabled(true);
    setStatus(isTempId(note.id) ? 'Saving...' : 'Saved', isTempId(note.id) ? 'saving' : 'saved');
    renderList();
    return true;
  }

  async function refreshNotes(selectId = activeId) {
    const fetched = await api.listNotes();
    const serverNotes = Array.isArray(fetched) ? fetched : [];
    // Preserve any in-flight temp note at top.
    const temp = notes.find(n => isTempId(n.id));
    notes = serverNotes;
    if (temp) {
      // keep temp note if it's still the active unsynced one
      if (activeId === temp.id) notes.unshift(temp);
    }
    if (selectId && notes.some(n => n.id === selectId)) {
      activeId = selectId;
    } else if (activeId && !notes.some(n => n.id === activeId)) {
      activeId = notes.length ? notes[0].id : null;
    }
    renderList();
    return notes;
  }

  async function openNote(id) {
    if (isCreating && isTempId(activeId)) return;
    if (hasUnsavedChanges()) {
      await saveNow({ silentToast: true });
      // if save failed, keep user on current note with content intact
      if (hasUnsavedChanges()) return;
    }
    // Use local data immediately for fast open (list already includes content).
    if (loadLocalNoteIntoEditor(id)) return;
    // Fallback: fetch if not found locally
    try {
      const note = await api.getNote(id);
      const idx = notes.findIndex(n => n.id === note.id);
      if (idx >= 0) notes[idx] = note; else notes.unshift(note);
      loadLocalNoteIntoEditor(note.id);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Could not open note.', 'error');
    }
  }

  function scheduleSave() {
    if (!activeId) return;
    clearTimeout(saveTimer);
    setStatus('Saving...', 'saving');
    saveTimer = setTimeout(() => { saveNow({ silentToast: true }); }, 700);
  }

  async function saveNow({ silentToast = false } = {}) {
    if (!activeId) return;
    clearTimeout(saveTimer);

    // If this is a temp note (optimistic create), wait for in-flight create or retry create.
    if (isTempId(activeId)) {
      if (createPromise) {
        setStatus('Saving...', 'saving');
        try { await createPromise; } catch (_) { /* handled below */ }
      }
      if (isTempId(activeId)) {
        // Creation never succeeded (or failed). Retry create now using current editor values.
        const tempId = activeId;
        const retryTitle = (els.title.value || '').trim() || nextUntitledTitleLocal();
        const retryContent = els.content.value || '';
        setStatus('Saving...', 'saving');
        try {
          const created = await api.createNote({});
          const idx = notes.findIndex(n => n.id === tempId);
          const real = {
            id: created.id,
            title: created.title || retryTitle,
            content: created.content || '',
            created_at: created.created_at,
            updated_at: created.updated_at,
          };
          if (idx >= 0) notes[idx] = real; else notes.unshift(real);
          if (activeId === tempId) {
            activeId = real.id;
            // apply user's typed content/title over server defaults
            const titleToSave = (els.title.value || '').trim() || real.title;
            els.title.value = titleToSave;
            // keep content as typed
            real.title = titleToSave;
            real.content = els.content.value;
            lastSavedFingerprint = ''; // force save below
            renderList();
          }
        } catch (err) {
          console.error(err);
          setStatus('Save failed', 'error');
          if (!silentToast) showToast(err.message || 'Could not save note.', 'error');
          return;
        }
      }
      // fall through to normal save for the new real id
    }

    const noteId = activeId;
    const titleRaw = els.title.value;
    const title = titleRaw.trim();
    const content = els.content.value;

    if (!title) {
      setStatus('Title cannot be empty', 'error');
      if (!silentToast) showToast('Note title cannot be empty.', 'error');
      return;
    }

    const fingerprint = JSON.stringify({ id: noteId, title: titleRaw, content });
    if (fingerprint === lastSavedFingerprint && !pendingSave) {
      setStatus('Saved', 'saved');
      return;
    }

    if (saving) {
      pendingSave = true;
      return;
    }

    saving = true;
    pendingSave = false;
    setStatus('Saving...', 'saving');
    try {
      const updated = await api.updateNote(noteId, { title, content });
      if (activeId === noteId) {
        els.title.value = updated.title || title;
        // If user typed more while request was in flight, keep local content and resave.
        if (els.content.value === content) {
          els.content.value = updated.content || '';
        }
        const n = notes.find(x => x.id === noteId);
        if (n) {
          n.title = updated.title;
          n.content = (els.content.value === content ? (updated.content || '') : els.content.value);
          n.updated_at = updated.updated_at;
          n.created_at = updated.created_at || n.created_at;
        }
        // Move updated note to top locally (matches server ordering by updated_at desc)
        const existing = notes.find(x => x.id === noteId);
        notes = notes.filter(x => x.id !== noteId);
        notes.unshift(existing || {
          id: updated.id,
          title: updated.title,
          content: updated.content || '',
          created_at: updated.created_at,
          updated_at: updated.updated_at,
        });
        renderList();
        lastSavedFingerprint = JSON.stringify({ id: noteId, title: els.title.value, content: els.content.value });
        // If user changed while saving, schedule another save.
        if (currentFingerprint() !== JSON.stringify({ id: noteId, title: updated.title, content: updated.content || '' })) {
          pendingSave = true;
        }
        setStatus(pendingSave ? 'Saving...' : 'Saved', pendingSave ? 'saving' : 'saved');
      }
    } catch (err) {
      console.error(err);
      setStatus('Save failed', 'error');
      if (!silentToast) showToast(err.message || 'Could not save note.', 'error');
      // keep unsaved content in editor
    } finally {
      saving = false;
      if (pendingSave && activeId === noteId) {
        pendingSave = false;
        scheduleSave();
      }
    }
  }

  function nextUntitledTitleLocal() {
    const used = new Set();
    notes.forEach(n => {
      const name = String(n.title || '').trim();
      const m = /^untitled\s+(\d+)$/i.exec(name);
      if (m) used.add(Number(m[1]));
    });
    let i = 1;
    while (used.has(i)) i += 1;
    return `Untitled ${i}`;
  }

  async function createNote() {
    if (isCreating) return;
    // Save current note first if needed (preserve data). This is quick when already saved.
    if (hasUnsavedChanges() && !isTempId(activeId)) {
      await saveNow({ silentToast: true });
      if (hasUnsavedChanges()) {
        showToast('Please fix/save the current note before creating a new one.', 'error');
        return;
      }
    }

    // Optimistic UI: show new note immediately.
    isCreating = true;
    els.addBtn.disabled = true;
    const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const localTitle = nextUntitledTitleLocal();
    const tempNote = {
      id: tempId,
      title: localTitle,
      content: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      _optimistic: true,
    };
    notes.unshift(tempNote);
    activeId = tempId;
    els.title.value = tempNote.title;
    els.content.value = '';
    lastSavedFingerprint = '';
    setEditorEnabled(true);
    setStatus('Saving...', 'saving');
    renderList();
    els.title.focus();
    els.title.select();

    // Persist asynchronously (DB save happens here).
    createPromise = (async () => {
      const created = await api.createNote({});
      // Replace temp note with real server note.
      const idx = notes.findIndex(n => n.id === tempId);
      const real = {
        id: created.id,
        title: created.title || localTitle,
        content: created.content || '',
        created_at: created.created_at,
        updated_at: created.updated_at,
      };
      if (idx >= 0) notes[idx] = real; else notes.unshift(real);
      if (activeId === tempId) {
        activeId = real.id;
        // Keep any user edits that happened while create was in flight.
        const userTitle = els.title.value;
        const userContent = els.content.value;
        const userEditedTitle = userTitle !== localTitle;
        const userEditedContent = userContent !== '';
        els.title.value = userEditedTitle ? userTitle : real.title;
        els.content.value = userContent;
        // Sync local model with what user sees
        real.title = els.title.value;
        real.content = els.content.value;
        lastSavedFingerprint = JSON.stringify({ id: real.id, title: real.title, content: real.content });
        renderList();
        if (userEditedTitle || userEditedContent) {
          // User typed during creation: persist those edits now.
          setStatus('Saving...', 'saving');
          await saveNow({ silentToast: true });
        } else {
          setStatus('Saved', 'saved');
        }
      } else {
        renderList();
      }
      return real;
    })();

    try {
      await createPromise;
    } catch (err) {
      console.error(err);
      // Keep temp note and content so user does not lose work.
      setStatus('Save failed', 'error');
      showToast(err.message || 'Could not create note. Your text is still here; try again.', 'error');
      // Leave temp note in place; a subsequent edit/save will retry creation via save path.
      // Mark createPromise null so saveNow can handle.
    } finally {
      isCreating = false;
      els.addBtn.disabled = false;
      // don't null createPromise here if failed? keep it resolved/rejected; saveNow checks isTempId
      if (activeId && !isTempId(activeId)) createPromise = null;
    }
  }

  function openDeleteConfirm(noteId = activeId) {
    const note = notes.find(n => n.id === noteId);
    if (!note) return;
    deleteTargetId = note.id;
    els.confirmMsg.textContent = `Are you sure you want to delete "${(note.title || 'Untitled').trim() || 'Untitled'}"? This action cannot be undone.`;
    els.confirmModal.classList.add('is-open');
    els.confirmModal.setAttribute('aria-hidden', 'false');
    // Notes window already uses body.modal-open? not necessary but keeps scroll locked on small screens
    document.body.classList.add('modal-open');
  }

  async function requestDeleteConfirm(noteId = activeId) {
    const note = notes.find(n => n.id === noteId);
    if (!note) return;
    // Temp (unsaved) notes are local-only; keep existing behavior.
    if (isTempId(note.id)) {
      openDeleteConfirm(note.id);
      return;
    }
    openDeleteConfirm(note.id);
  }

  function closeDeleteConfirm() {
    deleteTargetId = null;
    els.confirmModal.classList.remove('is-open');
    els.confirmModal.setAttribute('aria-hidden', 'true');
    // keep body locked only if another modal is open (history modal uses same class)
    const anyOtherOpen = document.querySelectorAll('.modal-overlay.is-open').length > 0;
    if (!anyOtherOpen) document.body.classList.remove('modal-open');
  }

  async function confirmDelete() {
    if (!deleteTargetId) return;
    const id = deleteTargetId;
    els.confirmDelete.disabled = true;
    try {
      if (isTempId(id)) {
        // Not persisted yet; just remove locally.
        notes = notes.filter(n => n.id !== id);
      } else {
        await api.deleteNote(id);
        notes = notes.filter(n => n.id !== id);
      }
      if (activeId === id) {
        activeId = null;
        lastSavedFingerprint = '';
        els.title.value = '';
        els.content.value = '';
        setEditorEnabled(false);
        setStatus('Select or create a note', '');
      }
      closeDeleteConfirm();
      // Refresh in background to reflect shared changes; keep UI responsive.
      renderList();
      if (!activeId && notes.length) {
        loadLocalNoteIntoEditor(notes[0].id);
      } else if (!notes.length) {
        setEditorEnabled(false);
        setStatus('Select or create a note', '');
      }
      showToast('Note deleted.', 'success');
      // Background sync (no blocking)
      refreshNotes(activeId || null).catch((err) => {
        console.error(err);
        showToast('Note deleted, but the shared notes list could not be refreshed.', 'error');
      });
    } catch (err) {
      console.error(err);
      showToast(err.message || 'Could not delete note.', 'error');
    } finally {
      els.confirmDelete.disabled = false;
    }
  }

  async function openNotesWindow() {
    els.modal.classList.add('is-open');
    els.modal.setAttribute('aria-hidden', 'false');
    els.openBtn.setAttribute('aria-expanded', 'true');
    try {
      const previousActive = activeId;
      const fetched = await api.listNotes();
      const serverNotes = Array.isArray(fetched) ? fetched : [];
      const temp = notes.find(n => isTempId(n.id));
      notes = serverNotes;
      if (temp && previousActive === temp.id) notes.unshift(temp);

      if (previousActive && notes.some(n => n.id === previousActive)) {
        if (isTempId(previousActive)) {
          loadLocalNoteIntoEditor(previousActive);
        } else if (hasUnsavedChanges()) {
          renderList();
        } else {
          loadLocalNoteIntoEditor(previousActive); // uses fresh server data from list
        }
      } else if (notes.length) {
        loadLocalNoteIntoEditor(notes[0].id);
      } else {
        activeId = null;
        setEditorEnabled(false);
        els.title.value = '';
        els.content.value = '';
        lastSavedFingerprint = '';
        setStatus('Select or create a note', '');
        renderList();
      }
    } catch (err) {
      console.error(err);
      // If we already have notes loaded, keep them visible.
      if (notes.length) {
        renderList();
        if (activeId && notes.some(n => n.id === activeId)) loadLocalNoteIntoEditor(activeId);
        showToast('Could not refresh notes. Showing last loaded notes.', 'error');
      } else {
        setStatus('Could not load notes', 'error');
        showToast(err.message || 'Could not load notes.', 'error');
      }
    }
  }

  async function closeNotesWindow() {
    if (hasUnsavedChanges()) {
      await saveNow({ silentToast: true });
      if (hasUnsavedChanges()) {
        showToast('Note could not be saved. Please try again before closing.', 'error');
        return;
      }
    }
    els.modal.classList.remove('is-open');
    els.modal.setAttribute('aria-hidden', 'true');
    els.openBtn.setAttribute('aria-expanded', 'false');
  }

  function bind() {
    els.openBtn.addEventListener('click', () => {
      if (els.modal.classList.contains('is-open')) closeNotesWindow();
      else openNotesWindow();
    });
    els.closeBtn.addEventListener('click', closeNotesWindow);
    els.addBtn.addEventListener('click', createNote);
    els.deleteBtn.addEventListener('click', () => requestDeleteConfirm());

    els.title.addEventListener('input', () => {
      if (!activeId) return;
      syncActiveNoteFromEditor();
      renderList();
      scheduleSave();
    });
    els.content.addEventListener('input', () => {
      if (!activeId) return;
      syncActiveNoteFromEditor();
      renderList();
      scheduleSave();
    });
    els.title.addEventListener('blur', () => { if (activeId && hasUnsavedChanges()) saveNow({ silentToast: true }); });
    els.content.addEventListener('blur', () => { if (activeId && hasUnsavedChanges()) saveNow({ silentToast: true }); });

    els.cancelDelete.addEventListener('click', closeDeleteConfirm);
    els.confirmDelete.addEventListener('click', confirmDelete);
    els.confirmModal.addEventListener('click', (e) => {
      if (e.target === els.confirmModal) closeDeleteConfirm();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (els.confirmModal.classList.contains('is-open')) { closeDeleteConfirm(); return; }
        if (els.modal.classList.contains('is-open')) closeNotesWindow();
      }
    });
  }

  bind();
})();
