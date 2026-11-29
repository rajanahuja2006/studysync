(() => {
  // ════════════════════════════════════════════════════════
  // HELPERS
  // ════════════════════════════════════════════════════════
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const initials = (v) => (String(v || 'S').trim()[0] || 'S').toUpperCase();
  const formatDate = (v) => new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const formatTime = (v) => new Date(v).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  // ════════════════════════════════════════════════════════
  // STATE
  // ════════════════════════════════════════════════════════
  const state = {
    token:         localStorage.getItem('studysync-token'),
    user:          JSON.parse(localStorage.getItem('studysync-user') || 'null'),
    authMode:      'login',
    rooms:         [],
    sessions:      [],
    filePreviewUrls: [],
    socket:        null,
    currentRoom:   null,
    timer:         null,
    timerInterval: null,
    timerEnd:      null,
    quoteInterval: null,
    quoteIndex:    -1,
    call:          null,
    screenStream:  null,
  };

  // ════════════════════════════════════════════════════════
  // ANIMATIONS — Particle system for auth screen
  // ════════════════════════════════════════════════════════
  function spawnAuthParticles() {
    const container = $('#auth-particles');
    if (!container) return;
    const colors = ['#7c6fef', '#a78bfa', '#38bdf8', '#34d399', '#f472b6'];
    for (let i = 0; i < 25; i++) {
      const p = document.createElement('div');
      p.className = 'particle';
      p.style.cssText = `
        left: ${Math.random() * 100}%;
        width: ${2 + Math.random() * 4}px;
        height: ${2 + Math.random() * 4}px;
        background: ${colors[Math.floor(Math.random() * colors.length)]};
        animation-duration: ${12 + Math.random() * 20}s;
        animation-delay: ${Math.random() * 15}s;
        border-radius: ${Math.random() > 0.5 ? '50%' : '2px'};
        box-shadow: 0 0 6px currentColor;
      `;
      container.append(p);
    }
  }

  // Scroll progress bar
  function initScrollProgress() {
    const bar = $('#scroll-progress');
    if (!bar) return;
    document.addEventListener('scroll', () => {
      const pct = (scrollY / (document.documentElement.scrollHeight - innerHeight)) * 100;
      bar.style.width = `${Math.min(100, pct)}%`;
    }, { passive: true });
  }

  // Ripple effect on buttons
  function addRipple(el) {
    el.addEventListener('click', (e) => {
      const r = document.createElement('span');
      r.className = 'ripple';
      const rect = el.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      r.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - rect.left - size/2}px;top:${e.clientY - rect.top - size/2}px`;
      el.style.position = 'relative';
      el.style.overflow = 'hidden';
      el.append(r);
      setTimeout(() => r.remove(), 600);
    });
  }

  // Spawn timer particles when session is running
  function spawnTimerParticles() {
    const container = $('#timer-particles');
    if (!container) return;
    container.innerHTML = '';
    for (let i = 0; i < 20; i++) {
      const p = document.createElement('div');
      p.className = 'timer-particle';
      const angle = (i / 20) * Math.PI * 2;
      p.style.cssText = `
        left: 50%; top: 50%;
        --tx: ${Math.cos(angle) * 60}px;
        --ty: ${Math.sin(angle) * 60}px;
        animation-duration: ${2 + Math.random() * 3}s;
        animation-delay: ${Math.random() * 3}s;
        background: ${['#7c6fef','#a78bfa','#38bdf8','#f472b6'][Math.floor(Math.random()*4)]};
      `;
      container.append(p);
    }
  }

  // Number counter animation
  function animateNumber(el, target, duration = 600) {
    const start = parseInt(el.textContent) || 0;
    const startTime = performance.now();
    function update(now) {
      const progress = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      el.textContent = Math.round(start + (target - start) * eased);
      if (progress < 1) requestAnimationFrame(update);
    }
    requestAnimationFrame(update);
  }

  // ════════════════════════════════════════════════════════
  // API
  // ════════════════════════════════════════════════════════
  async function api(path, options = {}) {
    const response = await fetch(`/api${path}`, {
      ...options,
      headers: {
        ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
        ...options.headers,
      },
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && state.token) signOut('Your session expired. Please sign in again.');
      throw new Error(result.error || `Request failed (${response.status})`);
    }
    return result;
  }

  // ════════════════════════════════════════════════════════
  // NOTICE TOAST
  // ════════════════════════════════════════════════════════
  function showNotice(message, type = 'success') {
    const notice = $('#app-notice');
    notice.textContent = message;
    notice.className = `notice ${type}`;
    notice.classList.remove('hidden');
    clearTimeout(showNotice._t);
    showNotice._t = setTimeout(() => notice.classList.add('hidden'), 5000);
  }

  // ════════════════════════════════════════════════════════
  // AUTH
  // ════════════════════════════════════════════════════════
  function showAuth(message = '') {
    $('#auth-screen').classList.remove('hidden');
    $('#app-screen').classList.add('hidden');
    $('#auth-error').textContent = message;
    $('#auth-error').classList.toggle('hidden', !message);
    spawnAuthParticles();
  }

  function showApp() {
    $('#auth-screen').classList.add('hidden');
    $('#app-screen').classList.remove('hidden');
    $('#profile-name').textContent = state.user.username;
    $('#profile-avatar').textContent = initials(state.user.username);
    $('#welcome-heading').textContent = `Ready to focus, ${state.user.username}?`;
    $('#today-label').textContent = new Date().toLocaleDateString(undefined, {
      weekday: 'long', month: 'long', day: 'numeric',
    }).toUpperCase();
    // Ripple all buttons
    setTimeout(() => $$('.button').forEach(addRipple), 300);
  }

  function signOut(message = '') {
    endCall();
    if (state.socket) state.socket.disconnect();
    state.socket = null;
    if (state.timerInterval) clearInterval(state.timerInterval);
    state.token = null;
    state.user = null;
    state.currentRoom = null;
    localStorage.removeItem('studysync-token');
    localStorage.removeItem('studysync-user');
    showAuth(message);
  }

  function setAuthMode(mode) {
    state.authMode = mode;
    const reg = mode === 'register';
    $$('.auth-tab').forEach((t) => t.classList.toggle('active', t.dataset.authMode === mode));
    $('#username-field').classList.toggle('hidden', !reg);
    $('#username-field input').required = reg;
    $('#auth-title').textContent = reg ? 'Create your account' : 'Good to see you';
    $('#auth-subtitle').textContent = reg
      ? 'A better study routine starts right here.'
      : 'Sign in to pick up where you left off.';
    $('#auth-submit').innerHTML = `${reg ? 'Create account' : 'Sign in'} <span aria-hidden="true">→</span>`;
    $('#auth-error').classList.add('hidden');
  }

  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = Object.fromEntries(form.entries());
    const reg = state.authMode === 'register';
    const btn = $('#auth-submit');
    btn.disabled = true;
    btn.innerHTML = `<span style="display:inline-block;animation:spin .8s linear infinite">◌</span> ${reg ? 'Creating...' : 'Signing in...'}`;
    $('#auth-error').classList.add('hidden');
    try {
      const result = await api(`/auth/${reg ? 'register' : 'login'}`, {
        method: 'POST', body: JSON.stringify(body),
      });
      state.token = result.token;
      state.user = result.user;
      localStorage.setItem('studysync-token', result.token);
      localStorage.setItem('studysync-user', JSON.stringify(result.user));
      showApp();
      connectSocket();
      await loadDashboard();
    } catch (err) {
      $('#auth-error').textContent = err.message;
      $('#auth-error').classList.remove('hidden');
      // shake animation
      const card = $('.auth-card');
      card.style.animation = 'none';
      card.style.transform = 'translateX(-8px)';
      setTimeout(() => {
        card.style.transform = 'translateX(8px)';
        setTimeout(() => { card.style.transform = ''; card.style.animation = ''; }, 100);
      }, 100);
    } finally {
      btn.disabled = false;
      btn.innerHTML = `${reg ? 'Create account' : 'Sign in'} <span aria-hidden="true">→</span>`;
    }
  });

  $$('.auth-tab').forEach((t) => t.addEventListener('click', () => setAuthMode(t.dataset.authMode)));
  $('#logout-button')?.addEventListener('click', () => signOut());
  $('#mobile-logout-button')?.addEventListener('click', () => signOut());

  // ════════════════════════════════════════════════════════
  // SOCKET.IO
  // ════════════════════════════════════════════════════════
  function connectSocket() {
    if (!window.io || !state.token) return;
    if (state.socket) state.socket.disconnect();
    state.socket = window.io({ auth: { token: state.token } });
    state.socket.on('connect_error', (err) => showNotice(`Realtime chat unavailable: ${err.message}`, 'error'));
    state.socket.on('room_error',    ({ message }) => showNotice(message || 'Could not join this study room.', 'error'));
    state.socket.on('room_files_changed', ({ roomId }) => refreshSharedFiles(roomId));
    state.socket.on('room_files_error',  ({ message }) => showNotice(message || 'Room members may need to refresh shared files.', 'error'));
    state.socket.on('new_message', (msg) => {
      if (state.currentRoom && msg.roomId === state.currentRoom.id) appendMessage(msg);
    });
    state.socket.on('user_joined', ({ onlineUsers }) => updateOnlineCount(onlineUsers));
    state.socket.on('user_left',   ({ onlineUsers }) => updateOnlineCount(onlineUsers));
    state.socket.on('timer_update', (data) => {
      if (data.type === 'start') showNotice(`🎯 ${data.startedBy} started a focus session!`, 'success');
      if (data.type === 'stop')  showNotice(`${data.stoppedBy} ended their focus session.`);
    });

    // ── WebRTC events ──
    state.socket.on('rtc_active_call', ({ roomId, activeUsers }) => {
      if (state.currentRoom?.id !== roomId || state.call) return;
      $('#call-status').innerHTML = `<span style="color:var(--green);font-weight:700">● ACTIVE CALL:</span> ${escapeHtml(activeUsers.join(', '))} in this call! Click Voice or Video to join.`;
      $('#call-panel').classList.add('active-call');
      showNotice(`📞 Active call with ${activeUsers.join(', ')}! Click Voice or Video to join.`, 'success');
    });
    state.socket.on('rtc_peers', ({ peers }) => {
      if (!state.call || state.currentRoom?.id !== state.call.roomId) return;
      (peers || []).forEach((p) => preparePeer(p.peerId, p.username));
      updateCallStatus();
    });
    state.socket.on('rtc_peer_joined', handlePeerJoined);
    state.socket.on('rtc_peer_left',   ({ peerId }) => removePeer(peerId));
    state.socket.on('rtc_offer',        handleOffer);
    state.socket.on('rtc_answer',       handleAnswer);
    state.socket.on('rtc_ice_candidate', handleIceCandidate);
    state.socket.on('rtc_error', ({ message }) => showNotice(message || 'The room call could not connect.', 'error'));
  }

  // ════════════════════════════════════════════════════════
  // DASHBOARD
  // ════════════════════════════════════════════════════════
  async function loadDashboard() {
    try {
      const [roomData, sessionData] = await Promise.all([
        api('/rooms'),
        api('/focus/history'),
      ]);
      state.rooms    = roomData.rooms    || [];
      state.sessions = sessionData.sessions || [];
      renderRooms();
      renderHistory();
      updateStats();
      populateFocusRooms();
      if (!$('#page-leaderboard').classList.contains('hidden')) await loadLeaderboard();
    } catch (err) {
      showNotice(err.message, 'error');
    }
  }

  function updateStats() {
    const rooms    = state.rooms.length;
    const sessions = state.sessions.filter((s) => s.ended_at).length;
    const minutes  = state.sessions.reduce((t, s) => t + Number(s.minutes || 0), 0);
    animateNumber($('#stat-rooms'),    rooms);
    animateNumber($('#stat-sessions'), sessions);
    animateNumber($('#stat-minutes'),  minutes);
  }

  function roomCard(room) {
    return `<article class="room-card" data-join-room="${escapeHtml(room.id)}">
      <div class="room-card-top">
        <span class="room-symbol">◫</span>
        <span class="room-tag">Study room</span>
      </div>
      <h3>${escapeHtml(room.name)}</h3>
      <p>Hosted by ${escapeHtml(room.owner || 'a student')}</p>
      <div class="room-card-bottom">
        <span>${Number(room.member_count || 0)} ${Number(room.member_count || 0) === 1 ? 'member' : 'members'}</span>
        <button class="text-button" data-join-room="${escapeHtml(room.id)}" type="button">Join room →</button>
      </div>
    </article>`;
  }

  function renderRooms() {
    const empty = `<div class="empty-state"><strong>Your study spaces are waiting.</strong>Create a room or invite a study buddy.</div>`;
    $('#rooms-list').innerHTML    = state.rooms.length ? state.rooms.map(roomCard).join('') : empty;
    $('#overview-rooms').innerHTML = state.rooms.length ? state.rooms.slice(0, 3).map(roomCard).join('') : empty;
    populateFocusRooms();
  }

  function populateFocusRooms() {
    const sel = $('#focus-room-select');
    const prev = sel.value;
    sel.innerHTML = '<option value="">Choose a room</option>' +
      state.rooms.map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.name)}</option>`).join('');
    if (state.rooms.some((r) => r.id === prev)) sel.value = prev;
    if (state.currentRoom && state.rooms.some((r) => r.id === state.currentRoom.id)) sel.value = state.currentRoom.id;
  }

  $('#create-room-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const btn  = $('button[type="submit"]', e.currentTarget);
    btn.disabled = true;
    btn.textContent = 'Creating...';
    try {
      await api('/rooms', { method: 'POST', body: JSON.stringify({ name: form.get('name') }) });
      e.currentTarget.reset();
      await loadDashboard();
      showNotice('🎉 Your study room is ready!');
    } catch (err) {
      showNotice(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = 'Create room <span aria-hidden="true">+</span>';
    }
  });

  // ════════════════════════════════════════════════════════
  // NAVIGATION
  // ════════════════════════════════════════════════════════
  async function openRoom(roomId) {
    if (!roomId) return;
    let room = state.rooms.find((r) => r.id === roomId);
    if (!room) {
      try {
        const data = await api('/rooms');
        state.rooms = data.rooms || [];
        room = state.rooms.find((r) => r.id === roomId);
      } catch {}
    }
    if (!room) return;

    // Visual feedback
    const activeBtns = document.querySelectorAll(`[data-join-room="${CSS.escape(roomId)}"]`);
    activeBtns.forEach((btn) => {
      if (btn.tagName === 'BUTTON') {
        btn.disabled = true;
        btn.textContent = 'Entering...';
      }
    });

    try {
      await api(`/rooms/${encodeURIComponent(roomId)}/join`, { method: 'POST', body: '{}' });
      if (state.currentRoom && state.currentRoom.id !== room.id) {
        endCall();
        state.socket?.emit('leave_room', { roomId: state.currentRoom.id });
      }
      state.currentRoom = room;
      $('#active-room-name').textContent = room.name;
      $('#active-room-meta').textContent = `Hosted by ${room.owner || 'a student'} · ${Number(room.member_count || 0)} members`;
      navigate('room');
      const [messages, members, files] = await Promise.all([
        api(`/rooms/${encodeURIComponent(roomId)}/messages`),
        api(`/rooms/${encodeURIComponent(roomId)}/members`),
        api(`/rooms/${encodeURIComponent(roomId)}/files`),
      ]);
      $('#chat-messages').innerHTML = '';
      (messages.messages || []).forEach((m) => appendMessage({
        ...m, userId: m.user_id, createdAt: m.created_at,
      }));
      renderMembers(members.members || []);
      renderSharedFiles(files.files || [], roomId);
      if (state.socket?.connected)       state.socket.emit('join_room', { roomId });
      else if (state.socket) state.socket.once('connect', () => state.socket.emit('join_room', { roomId }));
    } catch (err) {
      showNotice(err.message, 'error');
    } finally {
      activeBtns.forEach((btn) => {
        if (btn.tagName === 'BUTTON') {
          btn.disabled = false;
          btn.textContent = 'Join room →';
        }
      });
    }
  }

  document.addEventListener('click', (e) => {
    const join = e.target.closest('[data-join-room]');
    if (join) {
      e.preventDefault();
      e.stopPropagation();
      openRoom(join.dataset.joinRoom);
      return;
    }
    const page = e.target.closest('[data-page]');
    if (page) {
      e.preventDefault();
      navigate(page.dataset.page);
    }
  });

  function navigate(page) {
    if (page === 'focus' && state.currentRoom) $('#focus-room-select').value = state.currentRoom.id;
    $$('.page').forEach((s) => s.classList.toggle('hidden', s.id !== `page-${page}`));
    $$('.nav-item').forEach((it) =>
      it.classList.toggle('active', it.dataset.page === page || (page === 'room' && it.dataset.page === 'rooms')));
    const titles = { overview: 'Overview', rooms: 'Study rooms', room: 'Study room', focus: 'Focus timer', leaderboard: 'Leaderboard', history: 'Session history' };
    $('#page-title').textContent = titles[page] || 'Overview';
    if (page === 'rooms')       loadDashboard();
    if (page === 'leaderboard') loadLeaderboard();
    if (page === 'history')     loadHistory();
    // scroll to top
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ════════════════════════════════════════════════════════
  // CHAT
  // ════════════════════════════════════════════════════════
  function appendMessage(msg) {
    const container = $('#chat-messages');
    $('.chat-empty', container)?.remove();
    const mine = msg.userId === state.user.id || msg.user_id === state.user.id;
    const el = document.createElement('article');
    el.className = `chat-message${mine ? ' mine' : ''}`;
    el.innerHTML = `
      <p class="chat-author">${escapeHtml(msg.username || state.user.username)}</p>
      <div class="chat-bubble">${escapeHtml(msg.content)}</div>
      <time class="chat-time">${escapeHtml(formatTime(msg.createdAt || msg.created_at || Date.now()))}</time>`;
    container.append(el);
    container.scrollTop = container.scrollHeight;
  }

  function renderMembers(members) {
    $('#member-count').textContent = members.length;
    $('#room-members').innerHTML = members.length
      ? members.map((m) => `
          <div class="member">
            <span class="avatar">${escapeHtml(initials(m.username))}</span>
            <span>${escapeHtml(m.username)}${m.id === state.user.id ? ' (you)' : ''}</span>
            <i class="member-status"></i>
          </div>`).join('')
      : '<p class="muted" style="font-size:10px">No members yet.</p>';
  }

  function updateOnlineCount(online) {
    if (!Array.isArray(online)) return;
    $('#member-count').textContent = online.length;
  }

  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('input[name="content"]', e.currentTarget);
    const content = input.value.trim();
    if (!content || !state.currentRoom || !state.socket?.connected) {
      if (!state.socket?.connected) showNotice('Chat is reconnecting. Try again in a moment.', 'error');
      return;
    }
    state.socket.emit('send_message', { roomId: state.currentRoom.id, content });
    input.value = '';
    // Flash send button
    const btn = $('.send-button');
    btn.style.transform = 'scale(.8) rotate(-15deg)';
    setTimeout(() => { btn.style.transform = ''; }, 200);
  });

  // ════════════════════════════════════════════════════════
  // SHARED FILES
  // ════════════════════════════════════════════════════════
  function formatFileSize(bytes) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderSharedFiles(files, roomId) {
    state.filePreviewUrls.forEach((u) => URL.revokeObjectURL(u));
    state.filePreviewUrls = [];
    $('#notes-count').textContent = `${files.length} ${files.length === 1 ? 'file' : 'files'}`;
    const list = $('#notes-list');
    list.replaceChildren();
    if (!files.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<strong>No shared notes yet.</strong>Upload a PDF or photo to share with this room.';
      list.append(empty);
      return;
    }
    files.forEach((file) => {
      const item = document.createElement('article');
      item.className = 'note-file-card';
      item.dataset.fileId = file.id;
      const preview = document.createElement('div');
      preview.className = 'note-file-preview';
      if (file.content_type.startsWith('image/')) {
        const img = document.createElement('img');
        img.alt = `Preview of ${file.original_name}`;
        img.loading = 'lazy';
        preview.append(img);
        fetch(`/api/rooms/${encodeURIComponent(roomId)}/files/${encodeURIComponent(file.id)}`, {
          headers: { Authorization: `Bearer ${state.token}` },
        }).then((r) => { if (!r.ok) throw new Error(); return r.blob(); })
          .then((blob) => {
            if (state.currentRoom?.id !== roomId || !item.isConnected) return;
            const url = URL.createObjectURL(blob);
            state.filePreviewUrls.push(url);
            img.src = url;
          })
          .catch(() => { img.remove(); preview.textContent = 'Preview N/A'; });
      } else {
        preview.textContent = 'PDF';
      }
      const details = document.createElement('div');
      details.className = 'note-file-details';
      details.innerHTML = `
        <strong>${escapeHtml(file.original_name)}</strong>
        <p>${escapeHtml(file.note || 'Shared study material')}</p>
        <small>${escapeHtml(file.uploaded_by)} · ${formatFileSize(Number(file.size_bytes))} · ${formatDate(file.created_at)}</small>`;
      const dl = document.createElement('button');
      dl.className = 'button button-secondary note-download';
      dl.type = 'button';
      dl.textContent = '↓ Download';
      dl.addEventListener('click', () => downloadSharedFile(file, roomId, dl));
      item.append(preview, details, dl);
      list.append(item);
    });
  }

  async function refreshSharedFiles(roomId) {
    if (!roomId || state.currentRoom?.id !== roomId) return;
    try {
      const r = await api(`/rooms/${encodeURIComponent(roomId)}/files`);
      if (state.currentRoom?.id === roomId) renderSharedFiles(r.files || [], roomId);
    } catch (err) { showNotice(err.message, 'error'); }
  }

  async function downloadSharedFile(file, roomId, btn) {
    btn.disabled = true;
    btn.textContent = '⏳ Downloading...';
    try {
      const r = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/files/${encodeURIComponent(file.id)}`, {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Download failed (${r.status})`); }
      const url  = URL.createObjectURL(await r.blob());
      const link = document.createElement('a');
      link.href = url; link.download = file.original_name;
      document.body.append(link); link.click(); link.remove();
      URL.revokeObjectURL(url);
      showNotice('✓ File downloaded!');
    } catch (err) { showNotice(err.message, 'error'); }
    finally { btn.disabled = false; btn.textContent = '↓ Download'; }
  }

  $('#notes-upload-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd    = new FormData(e.currentTarget);
    const file  = fd.get('file');
    const btn   = $('#notes-upload-button');
    const errEl = $('#notes-error');
    errEl.classList.add('hidden');
    if (!(file instanceof File) || !file.size) { errEl.textContent = 'Choose a PDF or photo to share.'; errEl.classList.remove('hidden'); return; }
    if (file.size > 10 * 1024 * 1024)          { errEl.textContent = 'Files must be 10 MB or smaller.'; errEl.classList.remove('hidden'); return; }
    if (!state.currentRoom)                     { errEl.textContent = 'Join a study room first.';         errEl.classList.remove('hidden'); return; }
    btn.disabled = true; btn.textContent = '⏳ Sharing...';
    try {
      await api(`/rooms/${encodeURIComponent(state.currentRoom.id)}/files`, { method: 'POST', body: fd });
      e.currentTarget.reset();
      const rid = state.currentRoom.id;
      if (state.socket?.connected) state.socket.emit('room_file_shared', { roomId: rid });
      await refreshSharedFiles(rid);
      showNotice('📎 Study material shared with the room!');
    } catch (err) { errEl.textContent = err.message; errEl.classList.remove('hidden'); }
    finally { btn.disabled = false; btn.innerHTML = 'Share file →'; }
  });

  // ════════════════════════════════════════════════════════
  // LEADERBOARD
  // ════════════════════════════════════════════════════════
  async function loadLeaderboard() {
    const btn = $('#refresh-leaderboard');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Loading...'; }
    try {
      const { leaderboard = [] } = await api('/leaderboard');
      const medals = ['🥇', '🥈', '🥉'];
      $('#leaderboard-list').innerHTML = leaderboard.length
        ? leaderboard.map((e, i) => `
            <div class="leaderboard-row">
              <span><span class="rank-pill">${medals[i] || (i + 1)}</span></span>
              <span class="student-cell">
                <span class="avatar">${escapeHtml(initials(e.username))}</span>
                ${escapeHtml(e.username)}${e.id === state.user.id ? ' <small style="color:var(--purple-2)">(you)</small>' : ''}
              </span>
              <strong>${Number(e.total_minutes || 0).toLocaleString()} min</strong>
            </div>`).join('')
        : '<div class="empty-state">No study minutes recorded yet. Start your first focus session!</div>';
    } catch (err) { showNotice(err.message, 'error'); }
    finally { if (btn) { btn.disabled = false; btn.textContent = '↺ Refresh'; } }
  }

  $('#refresh-leaderboard').addEventListener('click', loadLeaderboard);

  // ════════════════════════════════════════════════════════
  // HISTORY
  // ════════════════════════════════════════════════════════
  function renderHistory() {
    const rows = state.sessions;
    $('#history-list').innerHTML = rows.length
      ? rows.map((s) => `
          <div class="history-row">
            <strong>${escapeHtml(s.room_name)}</strong>
            <span>${escapeHtml(formatDate(s.started_at))}</span>
            <span>${Number(s.minutes || 0)} min</span>
            <span class="history-status${s.ended_at ? '' : ' in-progress'}">${s.ended_at ? 'Completed' : 'In progress'}</span>
          </div>`).join('')
      : '<div class="empty-state">No sessions just yet. Your first focus session will show up here.</div>';
  }

  async function loadHistory() {
    const btn = $('#refresh-history');
    if (btn) { btn.disabled = true; }
    try {
      const r = await api('/focus/history');
      state.sessions = r.sessions || [];
      renderHistory();
      updateStats();
    } catch (err) { showNotice(err.message, 'error'); }
    finally { if (btn) { btn.disabled = false; } }
  }

  $('#refresh-history').addEventListener('click', loadHistory);

  // ════════════════════════════════════════════════════════
  // FOCUS TIMER
  // ════════════════════════════════════════════════════════
  const focusQuotes = [
    'You only need to take the next small step.',
    'A little progress is still progress.',
    'Give this moment your attention — that is enough.',
    'You are building a habit, one focused minute at a time.',
    'Begin where you are. Use what you have. Do what you can.',
    'Breathe in, let the noise go, and return to your work.',
    'Consistency grows quietly, one session at a time.',
    'You do not need perfect focus. Just gently begin again.',
    'Make this minute count, then take the next one.',
    'Your effort today is a gift to your future self.',
    'Deep work is a superpower in the age of distraction.',
    'The secret of getting ahead is getting started.',
  ];

  function rotateFocusQuote() {
    state.quoteIndex = (state.quoteIndex + 1) % focusQuotes.length;
    const banner = $('#focus-quote-banner');
    banner.classList.add('changing');
    $('#focus-quote-text').textContent = `"${focusQuotes[state.quoteIndex]}"`;
    setTimeout(() => banner.classList.remove('changing'), 200);
  }

  function startFocusQuotes() {
    $('#timer-card').classList.add('is-running');
    $('#focus-quote-banner').classList.remove('hidden');
    spawnTimerParticles();
    rotateFocusQuote();
    state.quoteInterval = setInterval(rotateFocusQuote, 12000);
  }

  function stopFocusQuotes() {
    if (state.quoteInterval) clearInterval(state.quoteInterval);
    state.quoteInterval = null;
    $('#timer-card').classList.remove('is-running');
    $('#focus-quote-banner').classList.add('hidden');
    $('#timer-particles').innerHTML = '';
  }

  function updateTimer() {
    const remaining = Math.max(0, Math.ceil((state.timerEnd - Date.now()) / 1000));
    const mins = String(Math.floor(remaining / 60)).padStart(2, '0');
    const secs = String(remaining % 60).padStart(2, '0');
    $('#timer-display').textContent = `${mins}:${secs}`;
    // Update page title
    document.title = remaining > 0 ? `${mins}:${secs} · StudySync` : 'StudySync — session done!';
    if (remaining === 0) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
      $('#timer-status').textContent = 'TIME TO TAKE A BREATH';
      showNotice('🎉 Focus session complete! End the session to save your progress.');
      // Fire confetti burst
      triggerConfetti();
    }
  }

  function triggerConfetti() {
    const colors = ['#7c6fef','#a78bfa','#38bdf8','#34d399','#f472b6','#fbbf24'];
    for (let i = 0; i < 60; i++) {
      setTimeout(() => {
        const c = document.createElement('div');
        c.style.cssText = `
          position:fixed; z-index:9999; pointer-events:none;
          width:${4 + Math.random() * 8}px; height:${4 + Math.random() * 8}px;
          background:${colors[Math.floor(Math.random()*colors.length)]};
          border-radius:${Math.random()>.5?'50%':'2px'};
          left:${20+Math.random()*60}%; top:0;
          animation: confettiFall ${1.5+Math.random()*2}s ease-in forwards;
        `;
        document.body.append(c);
        setTimeout(() => c.remove(), 4000);
      }, i * 30);
    }
    // Inject confetti keyframes once
    if (!$('#confetti-style')) {
      const s = document.createElement('style');
      s.id = 'confetti-style';
      s.textContent = `@keyframes confettiFall {
        from { transform: translateY(-20px) rotate(0deg); opacity:1; }
        to   { transform: translateY(100vh) rotate(${Math.random()*720-360}deg) translateX(${Math.random()*200-100}px); opacity:0; }
      }`;
      document.head.append(s);
    }
  }

  $('#focus-duration').addEventListener('change', (e) => {
    if (!state.timer) {
      const v = Number(e.target.value);
      $('#timer-display').textContent = `${String(v).padStart(2,'0')}:00`;
    }
  });

  $('#focus-start').addEventListener('click', async () => {
    const roomId = $('#focus-room-select').value;
    const errEl  = $('#focus-error');
    errEl.classList.add('hidden');
    if (!roomId) { errEl.textContent = 'Choose a study room before starting.'; errEl.classList.remove('hidden'); return; }
    const btn = $('#focus-start');
    btn.disabled = true;
    try {
      const { sessionId } = await api('/focus/start', { method: 'POST', body: JSON.stringify({ roomId }) });
      state.timer    = { sessionId, roomId };
      state.timerEnd = Date.now() + Number($('#focus-duration').value) * 60 * 1000;
      const room = state.rooms.find((r) => r.id === roomId);
      $('#timer-room-label').textContent = room?.name || 'Study room';
      $('#timer-status').textContent     = 'FOCUS SESSION IN PROGRESS';
      $('#focus-start').classList.add('hidden');
      $('#focus-stop').classList.remove('hidden');
      startFocusQuotes();
      if (state.socket?.connected)
        state.socket.emit('timer_start', { roomId, durationMinutes: Number($('#focus-duration').value) });
      updateTimer();
      state.timerInterval = setInterval(updateTimer, 1000);
      showNotice("🎯 Focus session started. You've got this!");
    } catch (err) { errEl.textContent = err.message; errEl.classList.remove('hidden'); }
    finally { btn.disabled = false; }
  });

  $('#focus-stop').addEventListener('click', async () => {
    if (!state.timer) return;
    const btn = $('#focus-stop');
    btn.disabled = true;
    try {
      const result = await api('/focus/stop', { method: 'POST', body: JSON.stringify({ sessionId: state.timer.sessionId }) });
      if (state.socket?.connected) state.socket.emit('timer_stop', { roomId: state.timer.roomId });
      if (state.timerInterval) clearInterval(state.timerInterval);
      state.timerInterval = null;
      stopFocusQuotes();
      state.timer    = null;
      state.timerEnd = null;
      const dur = Number($('#focus-duration').value);
      $('#timer-display').textContent   = `${String(dur).padStart(2,'0')}:00`;
      $('#timer-status').textContent    = 'READY WHEN YOU ARE';
      $('#timer-room-label').textContent = 'Choose a room to begin';
      $('#focus-stop').classList.add('hidden');
      $('#focus-start').classList.remove('hidden');
      document.title = 'StudySync';
      await loadDashboard();
      showNotice(`✓ Session saved — ${result.minutes} focused minute${result.minutes === 1 ? '' : 's'}! 🔥`);
    } catch (err) { showNotice(err.message, 'error'); }
    finally { btn.disabled = false; }
  });

  // ════════════════════════════════════════════════════════
  // WEBRTC — PERFECT IMPLEMENTATION
  // ════════════════════════════════════════════════════════

  /* ICE servers — public STUN + free Metered.ca TURN relay for cross-network/mobile connections */
  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:openrelay.metered.ca:80' },
    {
      urls: [
        'turn:openrelay.metered.ca:80',
        'turn:openrelay.metered.ca:443',
        'turn:openrelay.metered.ca:443?transport=tcp',
      ],
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ];

  function createCallTile(peerId, username, isLocal = false) {
    const tile = document.createElement('article');
    tile.className = `call-tile${isLocal ? ' local-call-tile' : ''}`;
    tile.dataset.peerId = peerId;

    const video = document.createElement('video');
    video.autoplay = true; video.playsInline = true; video.muted = isLocal;
    video.style.display = 'none';

    const avatarEl = document.createElement('span');
    avatarEl.className = 'call-avatar';
    avatarEl.textContent = initials(username);

    const nameEl = document.createElement('span');
    nameEl.className = 'call-name';
    nameEl.innerHTML = `<span class="call-name-dot"></span><span class="call-name-text">${escapeHtml(isLocal ? `${username} (you)` : username)}</span>`;

    tile.append(video, avatarEl, nameEl);

    if (isLocal) {
      const tag = document.createElement('span');
      tag.className = 'call-badge-tag';
      tag.textContent = 'YOU';
      tile.append(tag);
    }

    if (!isLocal) {
      const audio = document.createElement('audio');
      audio.autoplay = true; audio.style.display = 'none';
      tile.append(audio);
    }

    // Speaking detection (audio level visualization)
    tile.addEventListener('speakstart', () => tile.classList.add('speaking'));
    tile.addEventListener('speakstop',  () => tile.classList.remove('speaking'));

    return tile;
  }

  function updateCallStatus() {
    if (!state.call) return;
    const count = state.call.peers.size;
    const mode  = state.call.mode === 'video' ? 'Video' : 'Voice';
    const elapsedSec = state.callStartTime ? Math.max(0, Math.floor((Date.now() - state.callStartTime) / 1000)) : 0;
    const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const secs = String(elapsedSec % 60).padStart(2, '0');
    const timerStr = `${mins}:${secs}`;

    const statusEl = $('#call-status');
    if (statusEl) {
      statusEl.innerHTML = `
        <span class="call-status-live">
          <span class="pulse-dot"></span>
          <strong>LIVE</strong>
          <span class="call-timer-badge">${timerStr}</span>
        </span>
        <span class="call-status-info">
          ${mode} call · ${count ? `${count + 1} connected` : 'waiting for others to join'}
        </span>
      `;
    }
    // Show wave animation
    const wave = $('#chat-wave');
    if (wave) wave.style.display = count ? 'flex' : 'none';
  }

  function preparePeer(peerId, username) {
    if (!state.call || peerId === state.socket?.id) return null;
    if (state.call.peers.has(peerId)) return state.call.peers.get(peerId);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { peerId, username: username || 'Study buddy', connection: pc, stream: new MediaStream(), pendingCandidates: [] };

    // Add local tracks to peer
    state.call.localStream.getTracks().forEach((track) => pc.addTrack(track, state.call.localStream));

    // Screen share track if active
    if (state.screenStream) {
      state.screenStream.getTracks().forEach((track) => pc.addTrack(track, state.screenStream));
    }

    const tile = createCallTile(peerId, peer.username);
    $('#call-participants').append(tile);
    state.call.peers.set(peerId, peer);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate && state.socket?.connected) {
        state.socket.emit('rtc_signal', {
          roomId: state.call?.roomId,
          targetSocketId: peerId,
          type: 'ice_candidate',
          candidate: candidate.toJSON(),
        });
      }
    };

    pc.ontrack = ({ track, streams }) => {
      const remote = streams[0];
      if (remote) peer.stream = remote;
      else peer.stream.addTrack(track);

      const tileEl = $(`[data-peer-id="${CSS.escape(peerId)}"]`, $('#call-participants'));
      if (!tileEl) return;
      const videoEl = tileEl.querySelector('video');
      const audioEl = tileEl.querySelector('audio');
      if (videoEl) { videoEl.srcObject = peer.stream; }
      if (audioEl) { audioEl.srcObject = peer.stream; }

      const hasVideo = peer.stream.getVideoTracks().some((t) => t.enabled && t.readyState === 'live');
      if (videoEl) videoEl.style.display = hasVideo ? 'block' : 'none';
      tileEl.querySelector('.call-avatar').style.display = hasVideo ? 'none' : 'grid';

      // Audio level detection for speaking indicator
      setupAudioLevelDetection(peer.stream, tileEl);
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        showNotice(`⚠️ Could not connect to ${peer.username}. Try a different network.`, 'error');
        pc.restartIce();
      }
      if (pc.connectionState === 'disconnected') {
        setTimeout(() => { if (pc.connectionState !== 'connected') removePeer(peerId); }, 5000);
      }
    };

    updateCallStatus();
    return peer;
  }

  function setupAudioLevelDetection(stream, tileEl) {
    try {
      const ctx      = new AudioContext();
      const source   = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let speaking = false;
      function check() {
        if (!tileEl.isConnected) { ctx.close(); return; }
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        if (avg > 15 && !speaking) { speaking = true; tileEl.dispatchEvent(new Event('speakstart')); }
        if (avg < 8  &&  speaking) { speaking = false; tileEl.dispatchEvent(new Event('speakstop')); }
        requestAnimationFrame(check);
      }
      check();
    } catch {}
  }

  async function sendCallSignal(peerId, type, value) {
    if (!state.socket?.connected || !state.call) return;
    const signal = { roomId: state.call.roomId, targetSocketId: peerId, type };
    if (type === 'offer' || type === 'answer') signal.sdp = value;
    if (type === 'ice_candidate') signal.candidate = value;
    state.socket.emit('rtc_signal', signal);
  }

  async function handlePeerJoined({ peerId, username, roomId }) {
    if (state.currentRoom?.id !== roomId || peerId === state.socket?.id) return;
    if (!state.call) {
      $('#call-status').innerHTML = `<span style="color:var(--green);font-weight:700">● ACTIVE CALL:</span> ${escapeHtml(username)} joined the call! Click Voice or Video to join.`;
      $('#call-panel').classList.add('active-call');
      showNotice(`📞 ${username} is in a call in this room! Click Voice or Video to join.`, 'success');
      return;
    }
    const peer = preparePeer(peerId, username);
    if (!peer || peer.connection.signalingState !== 'stable') return;
    try {
      const offer = await peer.connection.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
      await peer.connection.setLocalDescription(offer);
      await sendCallSignal(peerId, 'offer', peer.connection.localDescription);
    } catch (err) {
      showNotice(`Could not start call with ${peer.username}: ${err.message}`, 'error');
    }
  }

  async function applyPendingCandidates(peer) {
    while (peer.pendingCandidates.length && peer.connection.remoteDescription) {
      const c = peer.pendingCandidates.shift();
      await peer.connection.addIceCandidate(new RTCIceCandidate(c));
    }
  }

  async function handleOffer({ senderSocketId, username, sdp, roomId }) {
    if (!state.call || roomId !== state.call.roomId) return;
    const peer = preparePeer(senderSocketId, username);
    if (!peer) return;
    try {
      await peer.connection.setRemoteDescription(new RTCSessionDescription(sdp));
      await applyPendingCandidates(peer);
      const answer = await peer.connection.createAnswer();
      await peer.connection.setLocalDescription(answer);
      await sendCallSignal(senderSocketId, 'answer', peer.connection.localDescription);
    } catch (err) {
      showNotice(`Could not answer ${peer.username}'s call: ${err.message}`, 'error');
    }
  }

  async function handleAnswer({ senderSocketId, sdp, roomId }) {
    const peer = state.call?.roomId === roomId && state.call.peers.get(senderSocketId);
    if (!peer) return;
    try {
      if (peer.connection.signalingState === 'stable') return;
      await peer.connection.setRemoteDescription(new RTCSessionDescription(sdp));
      await applyPendingCandidates(peer);
    } catch (err) {
      showNotice(`Call with ${peer.username} failed: ${err.message}`, 'error');
    }
  }

  async function handleIceCandidate({ senderSocketId, candidate, roomId }) {
    if (!state.call || roomId !== state.call.roomId || !candidate) return;
    const peer = preparePeer(senderSocketId, 'Study buddy');
    if (!peer) return;
    try {
      if (peer.connection.remoteDescription) {
        await peer.connection.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        peer.pendingCandidates.push(candidate);
      }
    } catch {}
  }

  async function startCall(mode) {
    if (!state.currentRoom || !state.socket?.connected) {
      showNotice('Join a study room and wait for connection before calling.', 'error'); return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      if (location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
        const httpsUrl = `https://${location.hostname}:${location.port === '3002' ? '3444' : '3443'}`;
        showNotice(`⚠️ Camera/mic requires HTTPS on external devices! Switch to ${httpsUrl}`, 'error');
        setTimeout(() => {
          if (confirm('Mobile and external browsers block camera/mic over plain HTTP.\n\nSwitch to secure HTTPS now?')) {
            location.href = httpsUrl;
          }
        }, 300);
      } else {
        showNotice('WebRTC camera/mic is not supported or was blocked by this browser.', 'error');
      }
      return;
    }
    if (state.call) endCall();

    const constraints = {
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: mode === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    };

    try {
      const localStream = await navigator.mediaDevices.getUserMedia(constraints);
      state.call = { mode, roomId: state.currentRoom.id, localStream, peers: new Map() };

      const container = $('#call-participants');
      container.replaceChildren();
      const localTile = createCallTile('local', state.user.username, true);
      container.append(localTile);

      const localVideo = localTile.querySelector('video');
      localVideo.srcObject = localStream;
      const hasCamera = localStream.getVideoTracks().length > 0 && localStream.getVideoTracks()[0].enabled;
      if (hasCamera) localVideo.style.display = 'block';
      localTile.querySelector('.call-avatar').style.display = hasCamera ? 'none' : 'grid';

      container.classList.remove('hidden');
      $('#call-panel').classList.add('active-call');
      $('#voice-call-button').classList.add('hidden');
      $('#video-call-button').classList.add('hidden');
      $('#toggle-microphone').classList.remove('hidden');
      $('#toggle-camera').classList.remove('hidden');
      $('#toggle-camera').innerHTML = hasCamera ? '📹 Camera off' : '📷 Camera on';
      $('#toggle-camera').setAttribute('aria-pressed', hasCamera ? 'false' : 'true');
      $('#screen-share-button').classList.remove('hidden');
      $('#leave-call-button').classList.remove('hidden');
      $('#toggle-microphone').innerHTML = '🎙 Mute mic';
      $('#toggle-microphone').setAttribute('aria-pressed', 'false');

      state.callStartTime = Date.now();
      if (state.callTimerInterval) clearInterval(state.callTimerInterval);
      state.callTimerInterval = setInterval(updateCallStatus, 1000);

      updateCallStatus();
      state.socket.emit('rtc_join', { roomId: state.currentRoom.id, mode });
      showNotice(`📹 ${mode === 'video' ? 'Video' : 'Voice'} call started! Waiting for others...`);

      // Setup local audio detection
      setupAudioLevelDetection(localStream, localTile);
    } catch (err) {
      const detail =
        err.name === 'NotAllowedError'  ? 'Allow microphone/camera access in your browser settings.' :
        err.name === 'NotFoundError'    ? 'No mic or camera found. Check your device.' :
        err.name === 'NotReadableError' ? 'Your mic/camera is in use by another app.' :
                                          `Could not start the call: ${err.message}`;
      showNotice(detail, 'error');
    }
  }

  // Screen share
  async function startScreenShare() {
    if (!state.call) return;
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: true,
      });
      state.screenStream = screenStream;

      // Replace video track in all peer connections
      const videoTrack = screenStream.getVideoTracks()[0];
      state.call.peers.forEach((peer) => {
        const sender = peer.connection.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(videoTrack);
        else peer.connection.addTrack(videoTrack, screenStream);
      });

      // Update local tile
      const localTile = $('.local-call-tile');
      const localVideo = localTile?.querySelector('video');
      if (localTile) localTile.classList.add('is-sharing-screen');
      if (localVideo) { localVideo.srcObject = screenStream; localVideo.style.display = 'block'; }

      const btn = $('#screen-share-button');
      btn.textContent = '🛑 Stop sharing';
      btn.classList.replace('button-secondary', 'button-danger');

      // Auto-stop when user stops sharing via browser UI
      videoTrack.addEventListener('ended', stopScreenShare);
      showNotice('🖥 Screen sharing started!');
    } catch (err) {
      if (err.name !== 'NotAllowedError') showNotice(`Screen share failed: ${err.message}`, 'error');
    }
  }

  function stopScreenShare() {
    if (!state.screenStream) return;
    state.screenStream.getTracks().forEach((t) => t.stop());
    state.screenStream = null;

    // Restore camera track
    const camTrack = state.call?.localStream.getVideoTracks()[0];
    const localTile = $('.local-call-tile');
    if (localTile) localTile.classList.remove('is-sharing-screen');
    if (camTrack) {
      state.call.peers.forEach((peer) => {
        const sender = peer.connection.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(camTrack);
      });
      const localVideo = localTile?.querySelector('video');
      if (localVideo) localVideo.srcObject = state.call.localStream;
    }

    const btn = $('#screen-share-button');
    if (btn) { btn.innerHTML = '🖥 Share screen'; btn.classList.replace('button-danger', 'button-secondary'); }
  }

  function removePeer(peerId) {
    const peer = state.call?.peers.get(peerId);
    if (!peer) return;
    peer.connection.close();
    state.call.peers.delete(peerId);
    $(`[data-peer-id="${CSS.escape(peerId)}"]`, $('#call-participants'))?.remove();
    updateCallStatus();
    showNotice(`${peer.username} left the call.`);
  }

  function endCall(notify = true) {
    if (state.screenStream) stopScreenShare();
    if (state.callTimerInterval) {
      clearInterval(state.callTimerInterval);
      state.callTimerInterval = null;
    }
    state.callStartTime = null;

    const call = state.call;
    if (call && notify && state.socket?.connected) state.socket.emit('rtc_leave');
    call?.peers.forEach((p) => p.connection.close());
    call?.localStream.getTracks().forEach((t) => t.stop());
    state.call = null;
    $('#call-participants')?.replaceChildren();
    $('#call-participants')?.classList.add('hidden');
    $('#call-panel')?.classList.remove('active-call');
    $('#voice-call-button')?.classList.remove('hidden');
    $('#video-call-button')?.classList.remove('hidden');
    $('#toggle-microphone')?.classList.add('hidden');
    $('#toggle-camera')?.classList.add('hidden');
    $('#screen-share-button')?.classList.add('hidden');
    $('#leave-call-button')?.classList.add('hidden');
    if ($('#call-status')) $('#call-status').textContent = 'Start a voice or video call with your room.';
    const wave = $('#chat-wave');
    if (wave) wave.style.display = 'none';
    document.title = 'StudySync';
  }

  // Call button handlers
  $('#voice-call-button').addEventListener('click', () => startCall('audio'));
  $('#video-call-button').addEventListener('click', () => startCall('video'));
  $('#leave-call-button').addEventListener('click', () => endCall());
  $('#screen-share-button').addEventListener('click', () => {
    if (state.screenStream) stopScreenShare();
    else startScreenShare();
  });

  $('#toggle-microphone').addEventListener('click', (e) => {
    const tracks = state.call?.localStream.getAudioTracks() || [];
    if (!tracks.length) return;
    const muted = tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = !muted; });
    e.currentTarget.innerHTML = muted ? '🔇 Unmute mic' : '🎙 Mute mic';
    e.currentTarget.setAttribute('aria-pressed', String(muted));
    e.currentTarget.classList.toggle('button-danger', muted);
  });

  $('#toggle-camera').addEventListener('click', async (e) => {
    if (!state.call) return;
    let tracks = state.call.localStream.getVideoTracks();
    if (!tracks.length) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        const newTrack = camStream.getVideoTracks()[0];
        state.call.localStream.addTrack(newTrack);
        state.call.peers.forEach((peer) => {
          peer.connection.addTrack(newTrack, state.call.localStream);
          peer.connection.createOffer().then((offer) => {
            peer.connection.setLocalDescription(offer);
            sendCallSignal(peer.peerId, 'offer', peer.connection.localDescription);
          });
        });
        const localVideo = $('.local-call-tile video');
        const localAvatar = $('.local-call-tile .call-avatar');
        if (localVideo) { localVideo.srcObject = state.call.localStream; localVideo.style.display = 'block'; }
        if (localAvatar) localAvatar.style.display = 'none';
        e.currentTarget.innerHTML = '📹 Camera off';
        e.currentTarget.setAttribute('aria-pressed', 'false');
        e.currentTarget.classList.remove('button-danger');
        showNotice('📷 Camera activated!');
        return;
      } catch (err) {
        showNotice(`Camera access error: ${err.message}`, 'error');
        return;
      }
    }
    const on = tracks[0].enabled;
    tracks.forEach((t) => { t.enabled = !on; });
    e.currentTarget.innerHTML = on ? '📷 Camera on' : '📹 Camera off';
    e.currentTarget.setAttribute('aria-pressed', String(on));
    e.currentTarget.classList.toggle('button-danger', on);
    const localVideo = $('.local-call-tile video');
    const localAvatar = $('.local-call-tile .call-avatar');
    if (localVideo) localVideo.style.display = on ? 'none' : 'block';
    if (localAvatar) localAvatar.style.display = on ? 'grid' : 'none';
  });

  // ════════════════════════════════════════════════════════
  // KEYBOARD SHORTCUTS
  // ════════════════════════════════════════════════════════
  document.addEventListener('keydown', (e) => {
    if (!state.user) return;
    // Ctrl/Cmd + K → chat focus
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      const chatInput = $('input[name="content"]');
      if (chatInput) chatInput.focus();
    }
    // Escape → end call
    if (e.key === 'Escape' && state.call) endCall();
    // M → mute/unmute when in call
    if (e.key === 'm' && state.call && document.activeElement.tagName !== 'INPUT') {
      $('#toggle-microphone')?.click();
    }
  });

  // ════════════════════════════════════════════════════════
  // CLEANUP
  // ════════════════════════════════════════════════════════
  window.addEventListener('beforeunload', () => endCall());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    // Resume heartbeat when tab becomes visible
    if (state.socket && !state.socket.connected) state.socket.connect();
  });

  // ════════════════════════════════════════════════════════
  // BOOT
  // ════════════════════════════════════════════════════════
  initScrollProgress();

  // Add global spin animation
  const style = document.createElement('style');
  style.textContent = '@keyframes spin { to { transform: rotate(360deg); } }';
  document.head.append(style);

  if (state.token && state.user) {
    showApp();
    connectSocket();
    loadDashboard();
  } else {
    showAuth();
  }
})();
