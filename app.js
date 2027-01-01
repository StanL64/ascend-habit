/* ASCEND — Habit System
   Local-first PWA. Data is stored in IndexedDB, with a localStorage fallback. */
(() => {
  'use strict';

  const DB_NAME = 'ascend-habit-db';
  const DB_VERSION = 1;
  const STORE_NAME = 'app-state';
  const STATE_KEY = 'main';
  const FALLBACK_KEY = 'ascend-habit-fallback-v1';
  const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const COLORS = [
    { name: 'Violet', value: '#8b5cf6' }, { name: 'Cyan', value: '#06b6d4' },
    { name: 'Emerald', value: '#10b981' }, { name: 'Orange', value: '#f97316' },
    { name: 'Rose', value: '#f43f5e' }, { name: 'Blue', value: '#3b82f6' },
    { name: 'Yellow', value: '#eab308' }, { name: 'Pink', value: '#d946ef' }
  ];
  const ICONS = ['🎯', '📚', '💧', '🏃', '🧘', '🎸', '🧹', '🧠', '✍️', '💻', '🎨', '🌱', '🛏️', '🎵', '🧊', '⚡'];
  const RANK_TIERS = ['E', 'D', 'C', 'B', 'A', 'S', 'SS', 'SSS', 'NATIONAL', 'NATIONAL+', 'MONARCH', 'SHADOW MONARCH'];
  const RANKS = RANK_TIERS.flatMap((tier) => ['I', 'II', 'III', 'IV', 'V'].map((step) => `${tier} · ${step}`));
  const RANK_THRESHOLDS = RANKS.map((_, index) => Math.round(50000 * Math.pow(index / (RANKS.length - 1), 1.35)));

  let state = createInitialState();
  let activeTab = 'home';
  let activeModal = null;
  let progressRange = 90;
  let selectedProgressHabit = '';
  let deferredInstallPrompt = null;
  let notificationTimer = null;
  let lastNotificationMinute = '';
  let dbPromise = null;

  const app = document.getElementById('app');
  const importInput = document.getElementById('import-file');

  function createInitialState() {
    return {
      profile: { name: 'Hunter', createdAt: dateKey(new Date()) },
      habits: [],
      todos: [],
      logs: {},
      settings: { notifications: false }
    };
  }

  function uid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function dateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseDate(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }

  function addDays(date, amount) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    result.setDate(result.getDate() + amount);
    return result;
  }

  function fmtDate(date, options = {}) {
    return new Intl.DateTimeFormat('en-US', options).format(date);
  }

  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function normalizeState(input) {
    const fresh = createInitialState();
    if (!input || typeof input !== 'object') return fresh;
    const profile = input.profile && typeof input.profile === 'object' ? input.profile : {};
    const habits = Array.isArray(input.habits) ? input.habits : [];
    const todos = Array.isArray(input.todos) ? input.todos : [];
    const logs = input.logs && typeof input.logs === 'object' ? input.logs : {};
    return {
      profile: { ...fresh.profile, ...profile, name: String(profile.name || 'Hunter').slice(0, 40) },
      habits: habits.filter((h) => h && typeof h === 'object' && h.id && h.name).map((h) => ({
        id: String(h.id), name: String(h.name), icon: ICONS.includes(h.icon) ? h.icon : '🎯',
        color: COLORS.some((c) => c.value === h.color) ? h.color : COLORS[0].value,
        days: Array.isArray(h.days) ? h.days.map(Number).filter((d) => d >= 0 && d <= 6) : [0,1,2,3,4,5,6],
        time: /^([01]\d|2[0-3]):[0-5]\d$/.test(h.time) ? h.time : '08:00',
        location: String(h.location || ''), description: String(h.description || ''),
        xp: Math.max(1, Math.min(1000, Number(h.xp) || 20)), createdAt: h.createdAt || dateKey(new Date())
      })),
      todos: todos.filter((t) => t && typeof t === 'object' && t.id && t.title).map((t) => ({
        id: String(t.id), title: String(t.title), description: String(t.description || ''),
        date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : dateKey(new Date()),
        time: /^([01]\d|2[0-3]):[0-5]\d$/.test(t.time) ? t.time : '', done: Boolean(t.done),
        createdAt: t.createdAt || dateKey(new Date())
      })),
      logs,
      settings: { notifications: Boolean(input.settings?.notifications) }
    };
  }

  function openDB() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('IndexedDB is not available'));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Failed to open the database'));
      });
    }
    return dbPromise;
  }

  async function loadState() {
    try {
      const db = await openDB();
      const stored = await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(STATE_KEY);
        request.onsuccess = () => resolve(request.result?.data || null);
        request.onerror = () => reject(request.error);
      });
      if (stored) return normalizeState(stored);
    } catch (error) {
      console.warn('Could not read IndexedDB. Trying fallback storage.', error);
    }
    try {
      const backup = localStorage.getItem(FALLBACK_KEY);
      if (backup) return normalizeState(JSON.parse(backup));
    } catch (error) {
      console.warn('Could not read fallback storage.', error);
    }
    return createInitialState();
  }

  async function saveState() {
    const snapshot = JSON.parse(JSON.stringify(state));
    try { localStorage.setItem(FALLBACK_KEY, JSON.stringify(snapshot)); } catch (error) { console.warn('Fallback storage is full or unavailable.', error); }
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ id: STATE_KEY, data: snapshot });
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error || new Error('Could not save data'));
        tx.onabort = () => reject(tx.error || new Error('Storage transaction was cancelled'));
      });
      setSaveIndicator('saved');
    } catch (error) {
      console.error('Could not save to IndexedDB.', error);
      setSaveIndicator('warning');
    }
  }

  function setSaveIndicator(status) {
    const el = document.querySelector('[data-save-status]');
    if (!el) return;
    el.dataset.status = status;
    el.innerHTML = status === 'saved'
      ? '<span class="status-dot"></span> Saved on this device'
      : '<span class="status-dot"></span> Check available storage';
  }

  function getTodayLog(habitId, key = dateKey(new Date())) {
    return state.logs?.[key]?.[habitId] || { done: false, value: '', xp: 0 };
  }

  function saveHabitLog(habit, key, value) {
    if (!state.logs[key]) state.logs[key] = {};
    const done = Boolean(value);
    state.logs[key][habit.id] = {
      done,
      value: '',
      xp: done ? Number(habit.xp || 20) : 0,
      updatedAt: new Date().toISOString()
    };
    saveState();
    render();
  }

  function totalXP() {
    let total = 0;
    Object.values(state.logs || {}).forEach((day) => {
      Object.values(day || {}).forEach((entry) => { total += Math.max(0, Number(entry?.xp) || 0); });
    });
    return total;
  }

  function getRank(xp = totalXP()) {
    let index = 0;
    for (let i = 0; i < RANK_THRESHOLDS.length; i += 1) {
      if (xp >= RANK_THRESHOLDS[i]) index = i;
      else break;
    }
    const currentThreshold = RANK_THRESHOLDS[index];
    const nextThreshold = RANK_THRESHOLDS[index + 1];
    const progress = nextThreshold ? Math.max(0, Math.min(100, ((xp - currentThreshold) / (nextThreshold - currentThreshold)) * 100)) : 100;
    return { name: RANKS[index], index, currentThreshold, nextThreshold, progress, remaining: nextThreshold ? Math.max(0, nextThreshold - xp) : 0 };
  }

  function habitOccurs(habit, date) {
    return Array.isArray(habit.days) && habit.days.includes(date.getDay());
  }

  function scheduledHabitItems(date) {
    const key = dateKey(date);
    return state.habits.filter((habit) => habitOccurs(habit, date)).map((habit) => ({
      type: 'habit', id: habit.id, time: habit.time || '08:00', habit, log: getTodayLog(habit.id, key)
    }));
  }

  function getTodoDateItems(key) {
    return state.todos.filter((todo) => todo.date === key).map((todo) => ({ type: 'todo', id: todo.id, time: todo.time || '', todo }));
  }

  function allXPForHabit(habitId) {
    let total = 0;
    Object.values(state.logs || {}).forEach((day) => { total += Math.max(0, Number(day?.[habitId]?.xp) || 0); });
    return total;
  }

  function calculateHabitStats(habit, rangeDays = 365) {
    const today = new Date();
    const todayKey = dateKey(today);
    const created = parseDate(habit.createdAt || todayKey);
    const earliest = addDays(today, -(rangeDays - 1));
    const start = created > earliest ? created : earliest;
    let completions = 0;
    let scheduled = 0;
    let missed = 0;
    const cells = [];
    let currentStreak = 0;
    let streakStarted = false;
    for (let i = rangeDays - 1; i >= 0; i -= 1) {
      const date = addDays(today, -i);
      const key = dateKey(date);
      const isScheduled = date >= created && habitOccurs(habit, date);
      const log = state.logs?.[key]?.[habit.id];
      const done = Boolean(log?.done);
      if (isScheduled) {
        scheduled += 1;
        if (done) completions += 1;
        else if (key < todayKey) missed += 1;
      }
      cells.push({ key, date, scheduled: isScheduled, done, value: log?.value ?? '' });
    }
    for (let i = 0; i < 370; i += 1) {
      const date = addDays(today, -i);
      if (date < created) break;
      if (!habitOccurs(habit, date)) continue;
      const log = state.logs?.[dateKey(date)]?.[habit.id];
      if (log?.done) { currentStreak += 1; streakStarted = true; }
      else {
        if (i === 0) continue; // Today is still in progress; yesterday's streak remains valid.
        break;
      }
    }
    if (!streakStarted) currentStreak = 0;
    const daysSinceStart = Math.max(1, Math.floor((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(created.getFullYear(), created.getMonth(), created.getDate())) / 86400000) + 1);
    return {
      completions, scheduled, missed, currentStreak, daysSinceStart,
      consistency: scheduled ? Math.round((completions / scheduled) * 100) : 0,
      cells
    };
  }

  function icon(name) {
    const paths = {
      home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
      habit: '<path d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8"/><circle cx="12" cy="12" r="4"/>',
      todo: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
      progress: '<path d="M4 19V5m0 14h17M8 15l4-4 3 2 5-7"/>',
      plus: '<path d="M12 5v14M5 12h14"/>',
      chevron: '<path d="m9 18 6-6-6-6"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
      edit: '<path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16z"/>',
      trash: '<path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
      check: '<path d="m5 12 4 4L19 6"/>',
      close: '<path d="m6 6 12 12M18 6 6 18"/>',
      shield: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"/><path d="m9 12 2 2 4-4"/>',
      download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
      upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/>',
      bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
      spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l1 2.5 2.5 1-2.5 1L19 23l-1-2.5-2.5-1 2.5-1z"/>',
      info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
      back: '<path d="m15 18-6-6 6-6"/>',
      menu: '<path d="M4 6h16M4 12h16M4 18h16"/>'
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true" class="icon-svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.spark}</svg>`;
  }

  function renderHeader() {
    const xp = totalXP();
    const rank = getRank(xp);
    const initials = (state.profile.name || 'H').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
    return `
      <header class="topbar">
        <div class="brand-lockup"><div class="brand-mark">A</div><div><div class="brand-name">ASCEND<span class="brand-dot">.</span></div><div class="brand-subtitle">HABIT SYSTEM / HUNTER MODE</div></div></div>
        <div class="top-actions">
          <button class="icon-button" data-action="open-profile" aria-label="Edit profile" title="Profile">${initials || 'H'}</button>
          <button class="icon-button" data-action="open-settings" aria-label="Settings" title="Settings">${icon('menu')}</button>
        </div>
      </header>
      <section class="hunter-card">
        <div class="hunter-topline"><div class="hunter-avatar">${escapeHTML(initials || 'H')}</div><div class="hunter-identity"><span class="eyebrow">PLAYER PROFILE</span><strong>${escapeHTML(state.profile.name || 'Hunter')}</strong><span class="rank-label">${escapeHTML(rank.name)}</span></div><div class="xp-total"><strong>${xp.toLocaleString('en-US')}</strong><span>TOTAL XP</span></div></div>
        <div class="rank-progress-head"><span>RANK PROGRESS</span><span>${rank.nextThreshold ? `${xp.toLocaleString('en-US')} / ${rank.nextThreshold.toLocaleString('en-US')} XP` : 'MAX RANK'}</span></div>
        <div class="rank-track"><div class="rank-fill" style="width:${rank.progress}%"></div></div>
        <div class="rank-foot"><span>${rank.nextThreshold ? `${rank.remaining.toLocaleString('en-US')} XP to next rank` : 'Maximum rank reached — XP can still increase'}</span><span>${rank.index + 1} / ${RANKS.length}</span></div>
      </section>`;
  }

  function renderBottomNav() {
    const tabs = [
      ['home', 'Home', 'home'], ['habits', 'Habit', 'habit'], ['todo', 'To-do', 'todo'], ['progress', 'Progress', 'progress']
    ];
    return `<nav class="bottom-nav" aria-label="Main navigation">${tabs.map(([id, label, glyph]) => `
      <button class="nav-item ${activeTab === id ? 'active' : ''}" data-action="navigate" data-tab="${id}" ${activeTab === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`).join('')}</nav>`;
  }

  function renderHome() {
    const today = new Date();
    const todayKey = dateKey(today);
    const tomorrow = addDays(today, 1);
    const tomorrowKey = dateKey(tomorrow);
    const habitItems = scheduledHabitItems(today);
    const todoItems = getTodoDateItems(todayKey);
    const tomorrowTodos = getTodoDateItems(tomorrowKey).sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99'));
    const completedToday = habitItems.filter((item) => item.log.done).length;
    const totalToday = habitItems.length;
    const byHour = new Map();
    for (const item of [...habitItems, ...todoItems]) {
      const hour = item.time ? Number(item.time.slice(0, 2)) : 99;
      if (!byHour.has(hour)) byHour.set(hour, []);
      byHour.get(hour).push(item);
    }
    const hours = Array.from({ length: 24 }, (_, h) => {
      const list = (byHour.get(h) || []).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
      return `<div class="timeline-row ${list.length ? 'has-events' : 'is-empty'}"><div class="timeline-time">${String(h).padStart(2, '0')}:00</div><div class="timeline-rail"><span class="timeline-node ${list.length ? 'lit' : ''}"></span></div><div class="timeline-content">${list.length ? list.map(renderAgendaItem).join('') : '<span class="empty-hour">No events scheduled</span>'}</div></div>`;
    }).join('');
    const untimed = byHour.get(99) || [];
    return `
      <section class="page-heading"><div><span class="eyebrow">DAILY OVERVIEW</span><h1>Command Center</h1><p class="muted">Take small steps. Level up every day.</p></div><div class="date-chip">${icon('calendar')}<span>${escapeHTML(fmtDate(today, { day: 'numeric', month: 'short', year: 'numeric' }))}</span></div></section>
      <section class="today-summary panel"><div><span class="eyebrow">TODAY</span><h2>${escapeHTML(fmtDate(today, { weekday: 'long' }))}</h2><p>${escapeHTML(fmtDate(today, { day: 'numeric', month: 'long', year: 'numeric' }))}</p></div><div class="today-count"><strong>${completedToday}<i>/</i>${totalToday}</strong><span>HABITS COMPLETED</span></div><div class="today-ring" style="--progress:${totalToday ? (completedToday / totalToday) * 100 : 0}%"><span>${totalToday ? Math.round(completedToday / totalToday * 100) : 0}%</span></div></section>
      <section class="section-block"><div class="section-heading"><div><span class="eyebrow">YOUR SCHEDULE</span><h2>Today’s Schedule</h2></div><span class="section-meta">00:00 — 23:00</span></div>
        <div class="timeline">${hours}${untimed.length ? `<div class="timeline-row has-events"><div class="timeline-time">ALL DAY</div><div class="timeline-rail"><span class="timeline-node lit"></span></div><div class="timeline-content">${untimed.map(renderAgendaItem).join('')}</div></div>` : ''}</div>
      </section>
      <section class="section-block tomorrow-block"><div class="section-heading"><div><span class="eyebrow">UP NEXT</span><h2>Tomorrow’s To-dos</h2><p class="muted">${escapeHTML(fmtDate(tomorrow, { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div><button class="text-button" data-action="navigate" data-tab="todo">View all ${icon('chevron')}</button></div>
        ${tomorrowTodos.length ? `<div class="tomorrow-list">${tomorrowTodos.map(({ todo }) => `<label class="todo-preview ${todo.done ? 'is-done' : ''}"><input type="checkbox" data-action="toggle-todo" data-id="${escapeHTML(todo.id)}" ${todo.done ? 'checked' : ''}><span class="todo-preview-check">${icon('check')}</span><span class="todo-preview-copy"><strong>${escapeHTML(todo.title)}</strong><small>${todo.time ? `${escapeHTML(todo.time)} · ` : ''}${escapeHTML(todo.description || 'No description')}</small></span></label>`).join('')}</div>` : `<div class="empty-state compact"><div class="empty-icon">${icon('calendar')}</div><div><strong>No to-dos for tomorrow yet</strong><p>Add reminders to get tomorrow’s plans ready.</p></div><button class="small-primary" data-action="create-todo" data-date="${tomorrowKey}">+ Add</button></div>`}
      </section>`;
  }

  function renderAgendaItem(item) {
    if (item.type === 'todo') {
      const todo = item.todo;
      return `<article class="agenda-card todo-agenda ${todo.done ? 'is-done' : ''}"><div class="agenda-icon todo-icon">${icon('todo')}</div><div class="agenda-copy"><strong>${escapeHTML(todo.title)}</strong><span>To-do reminder</span><details class="agenda-details"><summary>View details</summary><p>${escapeHTML(todo.description || 'No additional notes.')}</p></details></div><label class="agenda-check" title="Mark as complete"><input type="checkbox" data-action="toggle-todo" data-id="${escapeHTML(todo.id)}" ${todo.done ? 'checked' : ''}><span>${icon('check')}</span></label></article>`;
    }
    const habit = item.habit;
    const log = item.log;
    return `<article class="agenda-card" style="--habit-color:${habit.color}"><div class="agenda-icon">${escapeHTML(habit.icon)}</div><div class="agenda-copy"><strong>${escapeHTML(habit.name)}</strong><span>${escapeHTML(habit.location || 'Scheduled habit')} · +${habit.xp} XP</span><details class="agenda-details"><summary>View details & goal</summary><p>${escapeHTML(habit.description || 'No description yet.')}</p><p class="goal-line"><b>Goal:</b> Complete this habit today</p></details></div>
      <label class="agenda-check ${log.done ? 'checked' : ''}" title="Mark as complete"><input type="checkbox" data-action="toggle-habit" data-id="${escapeHTML(habit.id)}" data-date="${dateKey(new Date())}" ${log.done ? 'checked' : ''}><span>${icon('check')}</span></label></article>`;
  }

  function renderHabits() {
    const today = new Date();
    const todayKey = dateKey(today);
    const sorted = [...state.habits].sort((a, b) => a.time.localeCompare(b.time));
    return `
      <section class="page-heading"><div><span class="eyebrow">YOUR ROUTINE DATABASE</span><h1>My Habits</h1><p class="muted">Build consistency, one checkbox at a time.</p></div><button class="primary-button desktop-add" data-action="create-habit">${icon('plus')} Add Habit</button></section>
      <div class="habit-summary-row"><div class="mini-stat"><span>ACTIVE HABITS</span><strong>${state.habits.length}</strong></div><div class="mini-stat"><span>DONE TODAY</span><strong>${sorted.filter((h) => habitOccurs(h, today) && getTodayLog(h.id, todayKey).done).length}<small> / ${sorted.filter((h) => habitOccurs(h, today)).length}</small></strong></div><div class="mini-stat"><span>XP TODAY</span><strong>${sorted.reduce((sum, h) => sum + (getTodayLog(h.id, todayKey).done ? Number(getTodayLog(h.id, todayKey).xp || 0) : 0), 0)}</strong></div></div>
      ${sorted.length ? `<div class="habit-grid">${sorted.map(renderHabitCard).join('')}</div>` : `<div class="empty-panel"><div class="empty-art">${icon('spark')}</div><span class="eyebrow">START YOUR JOURNEY</span><h2>No habits yet</h2><p>Add your first routine. Choose its days, time, and the XP you will earn when you complete it.</p><button class="primary-button" data-action="create-habit">${icon('plus')} Create Your First Habit</button></div>`}
      <button class="fab" data-action="create-habit" aria-label="Add habit">${icon('plus')}</button>`;
  }

  function renderHabitCard(habit) {
    const log = getTodayLog(habit.id);
    const today = new Date();
    const todayKey = dateKey(today);
    const scheduledToday = habitOccurs(habit, today);
    const lastSeven = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(today, i - 6);
      const done = Boolean(state.logs?.[dateKey(date)]?.[habit.id]?.done);
      return `<span class="week-dot ${done ? 'done' : habitOccurs(habit, date) ? 'miss' : ''}" title="${escapeHTML(fmtDate(date, { weekday: 'long', day: 'numeric', month: 'short' }))}"></span>`;
    }).join('');
    return `<article class="habit-card" style="--habit-color:${habit.color}"><div class="habit-card-top"><div class="habit-icon">${escapeHTML(habit.icon)}</div><div class="habit-title-wrap"><h3>${escapeHTML(habit.name)}</h3><span class="habit-time">${escapeHTML(habit.time)} · ${escapeHTML(habit.location || 'No location set')}</span></div><button class="more-button" data-action="habit-menu" data-id="${escapeHTML(habit.id)}" aria-label="Edit habit">•••</button></div>
      <p class="habit-description">${escapeHTML(habit.description || 'No description.')}</p><div class="habit-days">${DAY_LABELS.map((label, index) => `<span class="day-pill ${habit.days.includes(index) ? 'selected' : ''}">${label}</span>`).join('')}</div>
      <div class="habit-card-bottom"><div><span class="eyebrow">7-DAY ACTIVITY</span><div class="week-dots">${lastSeven}</div></div><div class="habit-xp">+${habit.xp}<small>XP</small></div></div>
      <div class="habit-card-actions"><span class="today-state ${log.done ? 'complete' : scheduledToday ? '' : 'not-scheduled'}">${log.done ? `${icon('check')} Completed today` : scheduledToday ? 'Not completed today' : 'Not scheduled today'}</span><button class="complete-button ${log.done ? 'completed' : ''}" data-action="toggle-habit" data-id="${escapeHTML(habit.id)}" data-date="${todayKey}" ${!scheduledToday ? 'disabled' : ''}>${log.done ? 'Undo' : 'Complete'} ${icon('check')}</button></div>
      <div class="habit-menu" data-menu-for="${escapeHTML(habit.id)}" hidden><button data-action="edit-habit" data-id="${escapeHTML(habit.id)}">${icon('edit')} Edit</button><button class="danger-text" data-action="delete-habit" data-id="${escapeHTML(habit.id)}">${icon('trash')} Delete</button></div>
    </article>`;
  }

  function renderTodos() {
    const todayKey = dateKey(new Date());
    const grouped = new Map();
    [...state.todos].sort((a, b) => `${a.date} ${a.time || '99:99'}`.localeCompare(`${b.date} ${b.time || '99:99'}`)).forEach((todo) => {
      if (!grouped.has(todo.date)) grouped.set(todo.date, []);
      grouped.get(todo.date).push(todo);
    });
    const groups = [...grouped.entries()].map(([key, todos]) => {
      const date = parseDate(key);
      const label = key === todayKey ? 'Today' : key === dateKey(addDays(new Date(), 1)) ? 'Tomorrow' : fmtDate(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return `<section class="todo-date-group"><div class="todo-date-heading"><div><span class="eyebrow">${escapeHTML(label)}</span><h2>${escapeHTML(fmtDate(date, { day: 'numeric', month: 'long', year: 'numeric' }))}</h2></div><span class="date-count">${todos.filter((t) => t.done).length}/${todos.length} completed</span></div><div class="todo-list">${todos.map(renderTodoCard).join('')}</div></section>`;
    }).join('');
    return `<section class="page-heading"><div><span class="eyebrow">MISSION BOARD</span><h1>To-do List</h1><p class="muted">Keep track of reminders and tasks you need to complete.</p></div><button class="primary-button desktop-add" data-action="create-todo">${icon('plus')} Add To-do</button></section>
      ${state.todos.length ? groups : `<div class="empty-panel"><div class="empty-art">${icon('todo')}</div><span class="eyebrow">NO ACTIVE MISSIONS</span><h2>Your task board is empty</h2><p>Add plans, deadlines, and notes. Tomorrow’s to-dos will also appear on Home.</p><button class="primary-button" data-action="create-todo">${icon('plus')} Add Your First To-do</button></div>`}
      <button class="fab" data-action="create-todo" aria-label="Add to-do">${icon('plus')}</button>`;
  }

  function renderTodoCard(todo) {
    return `<article class="todo-card ${todo.done ? 'is-done' : ''}"><label class="todo-check"><input type="checkbox" data-action="toggle-todo" data-id="${escapeHTML(todo.id)}" ${todo.done ? 'checked' : ''}><span>${icon('check')}</span></label><div class="todo-card-copy"><h3>${escapeHTML(todo.title)}</h3><p>${escapeHTML(todo.description || 'No additional notes.')}</p><span class="todo-meta">${icon('clock')} ${todo.time ? escapeHTML(todo.time) : 'All day'}</span></div><div class="todo-card-actions"><button data-action="edit-todo" data-id="${escapeHTML(todo.id)}" aria-label="Edit to-do">${icon('edit')}</button><button data-action="delete-todo" data-id="${escapeHTML(todo.id)}" aria-label="Delete to-do">${icon('trash')}</button></div></article>`;
  }

  function renderProgress() {
    if (!state.habits.length) {
      return `<section class="page-heading"><div><span class="eyebrow">PERFORMANCE REPORT</span><h1>Progress</h1><p class="muted">Track your consistency and progress for every habit.</p></div></section><div class="empty-panel"><div class="empty-art">${icon('progress')}</div><span class="eyebrow">NOTHING TO TRACK YET</span><h2>Your progress will appear here</h2><p>Create a habit first. Every completed activity will be recorded automatically in your progress calendar.</p><button class="primary-button" data-action="navigate" data-tab="habits">Go to Habits</button></div>`;
    }
    if (!state.habits.some((habit) => habit.id === selectedProgressHabit)) selectedProgressHabit = state.habits[0].id;
    const habit = state.habits.find((item) => item.id === selectedProgressHabit);
    const stats = calculateHabitStats(habit, progressRange);
    const xp = allXPForHabit(habit.id);
    const cellList = stats.cells;
    const pad = cellList.length ? cellList[0].date.getDay() : 0;
    const cells = [...Array(pad).fill(null), ...cellList];
    const cellHTML = cells.map((cell) => {
      if (!cell) return '<span class="heat-cell blank"></span>';
      const level = cell.done ? 4 : 0;
      const stateClass = cell.done ? `level-${level}` : cell.scheduled && cell.key < dateKey(new Date()) ? 'missed' : 'idle';
      return `<span class="heat-cell ${stateClass}" style="--heat-color:${habit.color}" title="${escapeHTML(fmtDate(cell.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))} · ${cell.done ? 'Completed' : cell.scheduled ? 'Not completed' : 'Not scheduled'}"></span>`;
    }).join('');
    const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `<section class="page-heading"><div><span class="eyebrow">PERFORMANCE REPORT</span><h1>Progress</h1><p class="muted">Review your habit patterns, streaks, and consistency.</p></div></section>
      <section class="progress-selector panel"><div><span class="eyebrow">SELECT HABIT</span><h2>Habit Performance</h2></div><select id="progress-habit-select" aria-label="Select habit">${state.habits.map((item) => `<option value="${escapeHTML(item.id)}" ${item.id === habit.id ? 'selected' : ''}>${escapeHTML(item.name)}</option>`).join('')}</select></section>
      <section class="stats-grid"><div class="stat-card stat-streak"><span class="stat-icon">🔥</span><span class="eyebrow">CURRENT STREAK</span><strong>${stats.currentStreak}<small>days</small></strong><p>Consecutive scheduled days</p></div><div class="stat-card"><span class="stat-icon">⌛</span><span class="eyebrow">TIME SINCE STARTED</span><strong>${stats.daysSinceStart}<small>days</small></strong><p>Since this habit was created</p></div><div class="stat-card"><span class="stat-icon">✓</span><span class="eyebrow">COMPLETIONS</span><strong>${stats.completions}<small>times</small></strong><p>${xp.toLocaleString('en-US')} XP earned</p></div><div class="stat-card stat-missed"><span class="stat-icon">×</span><span class="eyebrow">MISSED DAYS</span><strong>${stats.missed}<small>days</small></strong><p>${stats.consistency}% consistency</p></div></section>
      <section class="section-block heatmap-panel panel"><div class="section-heading"><div><span class="eyebrow">ACTIVITY MAP</span><h2>${escapeHTML(habit.name)}</h2><p class="muted">Each square represents one day.</p></div><div class="range-switch">${[30,90,365].map((range) => `<button data-action="set-range" data-range="${range}" class="${progressRange === range ? 'active' : ''}">${range === 365 ? '1 Year' : `${range} Days`}</button>`).join('')}</div></div><div class="heatmap-wrap"><div class="weekday-labels">${labels.map((label) => `<span>${label}</span>`).join('')}</div><div class="heatmap-grid" style="grid-template-rows:repeat(7, 13px)">${cellHTML}</div></div><div class="heatmap-legend"><span>No data yet</span><i class="legend-box idle"></i><i class="legend-box missed"></i><i class="legend-box done" style="--heat-color:${habit.color}"></i><span>Completed</span></div><div class="heatmap-foot"><span>${stats.completions} completions out of ${stats.scheduled} scheduled days</span><strong>${stats.consistency}% consistency</strong></div></section>
      <section class="section-block insight-panel panel"><div class="section-heading"><div><span class="eyebrow">HABIT DETAILS</span><h2>Habit Summary</h2></div><span class="habit-color-chip" style="--habit-color:${habit.color}"></span></div><div class="detail-grid"><div><span>Schedule</span><strong>${habit.days.map((d) => DAY_LABELS[d]).join(', ') || 'Not set'}</strong></div><div><span>Time</span><strong>${escapeHTML(habit.time)}</strong></div><div><span>Daily goal</span><strong>Checklist</strong></div><div><span>XP per completion</span><strong>+${habit.xp} XP</strong></div></div></section>`;
  }

  function renderModal() {
    if (!activeModal) return '';
    if (activeModal.type === 'profile') return renderProfileModal();
    if (activeModal.type === 'settings') return renderSettingsModal();
    if (activeModal.type === 'habit') return renderHabitModal(activeModal.id);
    if (activeModal.type === 'todo') return renderTodoModal(activeModal.id, activeModal.date);
    return '';
  }

  function renderProfileModal() {
    return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title" data-modal-content><div class="modal-header"><div><span class="eyebrow">PLAYER IDENTITY</span><h2 id="modal-title">Edit Profile</h2></div><button class="icon-button" data-action="close-modal">${icon('close')}</button></div><form data-form="profile"><label class="field-label">Player name<input name="name" maxlength="40" required value="${escapeHTML(state.profile.name)}" placeholder="Enter your name"></label><div class="form-note">This name will appear on your profile card and rank.</div><div class="modal-actions"><button type="button" class="secondary-button" data-action="close-modal">Cancel</button><button class="primary-button" type="submit">Save Profile</button></div></form></section></div>`;
  }

  function renderSettingsModal() {
    return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card settings-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" data-modal-content><div class="modal-header"><div><span class="eyebrow">SYSTEM CONTROL</span><h2 id="modal-title">Settings & Data</h2></div><button class="icon-button" data-action="close-modal">${icon('close')}</button></div><div class="settings-section"><div class="settings-item"><div class="settings-icon">${icon('shield')}</div><div><strong>Device Storage</strong><p>Your data is saved automatically in this browser using IndexedDB, with a local fallback.</p></div></div><div class="save-status" data-save-status data-status="saved"><span class="status-dot"></span> Saved on this device</div></div><div class="settings-section"><h3>Backup & Restore</h3><p class="muted">Save a copy of your data so it can be restored or moved to another device.</p><div class="settings-buttons"><button class="secondary-button" data-action="export-backup">${icon('download')} Export Backup</button><button class="secondary-button" data-action="import-backup">${icon('upload')} Import Backup</button></div></div><div class="settings-section"><h3>Installation & Offline Access</h3><p class="muted">Use the install button when available. After opening the app once over HTTPS, its main files can be used offline.</p><button class="secondary-button full-button" data-action="install-app">${icon('download')} Install to Home Screen</button><p class="tiny-note" id="install-help">On iPhone: open the Share menu in Safari, then select “Add to Home Screen”.</p></div><div class="settings-section"><h3>Notifications</h3><p class="muted">Web reminders can only be checked while the app is open. The browser cannot guarantee notifications when the app is closed.</p><button class="secondary-button full-button" data-action="toggle-notifications">${icon('bell')} ${state.settings.notifications ? 'Turn Off Reminder Checks' : 'Enable Checks While App Is Open'}</button></div><div class="modal-actions"><button class="primary-button" data-action="close-modal">Done</button></div></section></div>`;
  }

  function renderHabitModal(id) {
    const habit = id ? state.habits.find((item) => item.id === id) : null;
    const days = habit?.days || [0,1,2,3,4,5,6];
    const color = habit?.color || COLORS[0].value;
    return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card large-modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" data-modal-content><div class="modal-header"><div><span class="eyebrow">HABIT CONFIGURATION</span><h2 id="modal-title">${habit ? 'Edit Habit' : 'Create New Habit'}</h2></div><button type="button" class="icon-button" data-action="close-modal" aria-label="Close">${icon('close')}</button></div><form data-form="habit" data-id="${escapeHTML(habit?.id || '')}" novalidate>
      <div class="form-grid"><label class="field-label span-2">Habit Name<input name="name" required maxlength="70" autocomplete="off" value="${escapeHTML(habit?.name || '')}" placeholder="e.g. Make the bed"></label>
      <div class="field-label span-2">Choose an Icon<div class="icon-picker">${ICONS.map((item) => `<label class="icon-choice"><input type="radio" name="icon" value="${escapeHTML(item)}" ${item === (habit?.icon || '🎯') ? 'checked' : ''}><span>${escapeHTML(item)}</span></label>`).join('')}</div></div>
      <div class="field-label span-2">Reminder Days<div class="day-picker">${DAY_LABELS.map((day, index) => `<label><input type="checkbox" name="days" value="${index}" ${days.includes(index) ? 'checked' : ''}><span>${day}</span></label>`).join('')}</div></div>
      <label class="field-label">Reminder Time<input type="time" name="time" required value="${escapeHTML(habit?.time || '08:00')}"></label><label class="field-label">Location<input name="location" maxlength="70" autocomplete="off" value="${escapeHTML(habit?.location || '')}" placeholder="e.g. Bedroom"></label>
      <label class="field-label span-2">Description<textarea name="description" rows="2" maxlength="240" placeholder="Notes or instructions for this habit...">${escapeHTML(habit?.description || '')}</textarea></label>
      <label class="field-label">XP Reward<input type="number" min="1" max="1000" name="xp" required inputmode="numeric" value="${escapeHTML(String(habit?.xp || 20))}"></label><div class="field-label">Card Color<div class="color-picker">${COLORS.map((item) => `<label title="${item.name}"><input type="radio" name="color" value="${item.value}" ${item.value === color ? 'checked' : ''}><span style="--swatch:${item.value}"></span></label>`).join('')}</div></div>
      </div><div class="form-note">Check off this habit when you complete it. You will earn the XP reward each time you mark it as complete.</div><div class="modal-actions"><button type="button" class="secondary-button" data-action="close-modal">Cancel</button><button type="submit" class="primary-button habit-submit">${habit ? 'Save Changes' : 'Make Habit'}</button></div>
      </form></section></div>`;
  }

  function renderTodoModal(id, date) {
    const todo = id ? state.todos.find((item) => item.id === id) : null;
    const defaultDate = date || dateKey(addDays(new Date(), 1));
    return `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title" data-modal-content><div class="modal-header"><div><span class="eyebrow">MISSION CONFIGURATION</span><h2 id="modal-title">${todo ? 'Edit To-do' : 'Add To-do'}</h2></div><button class="icon-button" data-action="close-modal">${icon('close')}</button></div><form data-form="todo" data-id="${escapeHTML(todo?.id || '')}"><label class="field-label">To-do Title<input name="title" required maxlength="90" value="${escapeHTML(todo?.title || '')}" placeholder="e.g. Pack your school bag"></label><label class="field-label">Description<textarea name="description" rows="3" maxlength="300" placeholder="Details you need to remember...">${escapeHTML(todo?.description || '')}</textarea></label><div class="form-grid"><label class="field-label">Date<input type="date" name="date" required value="${escapeHTML(todo?.date || defaultDate)}"></label><label class="field-label">Time (optional)<input type="time" name="time" value="${escapeHTML(todo?.time || '09:00')}"></label></div><div class="form-note">To-dos scheduled for tomorrow will automatically appear on Home today.</div><div class="modal-actions"><button type="button" class="secondary-button" data-action="close-modal">Cancel</button><button type="submit" class="primary-button">${todo ? 'Save Changes' : 'Add To-do'}</button></div></form></section></div>`;
  }

  function render() {
    const page = activeTab === 'home' ? renderHome() : activeTab === 'habits' ? renderHabits() : activeTab === 'todo' ? renderTodos() : renderProgress();
    app.innerHTML = `${renderHeader()}<main class="main-content">${page}</main>${renderBottomNav()}${renderModal()}<div class="toast-region" aria-live="polite" id="toast-region"></div>`;
  }

  function openModal(type, id = null, date = null) {
    activeModal = { type, id, date };
    render();
    // Do not autofocus form fields: mobile browsers would open the keyboard and scroll the modal.
  }

  function closeModal() { activeModal = null; render(); }

  function toast(message, kind = 'success') {
    const region = document.getElementById('toast-region');
    if (!region) return;
    region.innerHTML = `<div class="toast ${kind}">${kind === 'success' ? icon('check') : icon('info')}<span>${escapeHTML(message)}</span></div>`;
    setTimeout(() => { if (region) region.innerHTML = ''; }, 2800);
  }

  function exportBackup() {
    const payload = { app: 'ASCEND Habit System', version: 1, exportedAt: new Date().toISOString(), data: state };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `ascend-backup-${dateKey(new Date())}.json`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
    toast('Backup created. Store this JSON file somewhere safe.');
  }

  async function importBackup(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const candidate = parsed?.data || parsed;
      if (!candidate || typeof candidate !== 'object' || !Array.isArray(candidate.habits) || !Array.isArray(candidate.todos) || typeof candidate.logs !== 'object') {
        throw new Error('This file is not a recognized ASCEND backup.');
      }
      if (!window.confirm('Importing will replace the data currently in this app. Make sure you have exported a backup of your existing data. Continue?')) return;
      state = normalizeState(candidate);
      await saveState();
      selectedProgressHabit = state.habits[0]?.id || '';
      activeTab = 'home'; activeModal = null; render();
      toast('Backup restored successfully.');
    } catch (error) {
      toast(error.message || 'The backup file could not be read.', 'error');
    } finally {
      importInput.value = '';
    }
  }

  function isHabitCompleted(habitId, date) {
    return Boolean(state.logs?.[date]?.[habitId]?.done);
  }

  async function maybeNotifyDueHabits() {
    if (!state.settings.notifications || !('Notification' in window) || Notification.permission !== 'granted') return;
    const now = new Date();
    const minute = `${dateKey(now)}-${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (minute === lastNotificationMinute) return;
    lastNotificationMinute = minute;
    const due = scheduledHabitItems(now).filter((item) => item.time === minute.slice(11) && !item.log.done);
    if (due.length) {
      const names = due.slice(0, 2).map((item) => item.habit.name).join(', ');
      try { new Notification('ASCEND · Habit Reminder', { body: due.length > 2 ? `${names}, and ${due.length - 2} other habits.` : `Time for: ${names}`, icon: './icon-192.png' }); } catch (error) { console.warn('Notifications are unavailable.', error); }
    }
  }

  async function handleClick(event) {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    const action = control.dataset.action;
    const id = control.dataset.id;
    if (action === 'navigate') { activeTab = control.dataset.tab; activeModal = null; render(); return; }
    if (action === 'create-habit') { openModal('habit'); return; }
    if (action === 'edit-habit') { openModal('habit', id); return; }
    if (action === 'delete-habit') {
      const habit = state.habits.find((item) => item.id === id);
      if (habit && window.confirm(`Delete habit “${habit.name}”? Previously earned XP will be kept.`)) {
        state.habits = state.habits.filter((item) => item.id !== id);
        await saveState(); render(); toast('Habit deleted.');
      }
      return;
    }
    if (action === 'habit-menu') {
      const menu = document.querySelector(`[data-menu-for="${CSS.escape(id)}"]`);
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    if (action === 'toggle-habit') {
      const habit = state.habits.find((item) => item.id === id);
      if (!habit) return;
      const key = control.dataset.date || dateKey(new Date());
      const current = getTodayLog(id, key);
      saveHabitLog(habit, key, !current.done);
      toast(!current.done ? `+${habit.xp} XP · ${habit.name} completed!` : 'Checklist unchecked.');
      return;
    }
    if (action === 'create-todo') { openModal('todo', null, control.dataset.date || null); return; }
    if (action === 'edit-todo') { openModal('todo', id); return; }
    if (action === 'delete-todo') {
      const todo = state.todos.find((item) => item.id === id);
      if (todo && window.confirm(`Delete to-do “${todo.title}”?`)) {
        state.todos = state.todos.filter((item) => item.id !== id);
        await saveState(); render(); toast('To-do deleted.');
      }
      return;
    }
    if (action === 'toggle-todo') {
      const todo = state.todos.find((item) => item.id === id);
      if (!todo) return;
      todo.done = !todo.done;
      await saveState(); render();
      toast(todo.done ? 'To-do marked as complete.' : 'To-do status updated.');
      return;
    }
    if (action === 'open-profile') { openModal('profile'); return; }
    if (action === 'open-settings') { openModal('settings'); return; }
    if (action === 'close-modal') {
      if (event.target === control || control.closest('[data-modal-content]') || control.classList.contains('modal-backdrop')) {
        if (control.classList.contains('modal-backdrop') && event.target !== control) return;
        closeModal();
      }
      return;
    }
    if (action === 'export-backup') { exportBackup(); return; }
    if (action === 'import-backup') { importInput.click(); return; }
    if (action === 'install-app') {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const result = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        const help = document.getElementById('install-help');
        if (help) help.textContent = result.outcome === 'accepted' ? 'Installation request accepted.' : 'The app was not installed. You can try again from your browser menu.';
      } else {
        toast('Use your browser menu: “Install app” or “Add to Home Screen”.', 'info');
      }
      return;
    }
    if (action === 'toggle-notifications') {
      if (!('Notification' in window)) { toast('This browser does not support web notifications.', 'error'); return; }
      if (state.settings.notifications) {
        state.settings.notifications = false;
        if (notificationTimer) window.clearInterval(notificationTimer);
        notificationTimer = null;
        await saveState(); render(); toast('Reminder checks turned off.');
      } else {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
          state.settings.notifications = true;
          await saveState(); render();
          maybeNotifyDueHabits();
          if (notificationTimer) window.clearInterval(notificationTimer);
          notificationTimer = window.setInterval(maybeNotifyDueHabits, 15000);
          toast('Reminders are active while the app is open.');
        } else toast('Notification permission was not granted.', 'error');
      }
      return;
    }
    if (action === 'set-range') { progressRange = Number(control.dataset.range) || 90; render(); return; }
  }

  async function handleSubmit(event) {
    const form = event.target.closest('form[data-form]');
    if (!form) return;
    event.preventDefault();
    const formType = form.dataset.form;
    const data = new FormData(form);
    if (formType === 'profile') {
      const name = String(data.get('name') || '').trim();
      if (!name) return;
      state.profile.name = name.slice(0, 40);
      await saveState(); closeModal(); toast('Profile updated.'); return;
    }
    if (formType === 'habit') {
      const submitButton = form.querySelector('button[type="submit"]');
      try {
        const name = String(data.get('name') || '').trim();
        const days = data.getAll('days').map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
        const time = String(data.get('time') || '');
        const xpRaw = Number(data.get('xp'));
        const xp = Math.max(1, Math.min(1000, Math.round(Number.isFinite(xpRaw) && xpRaw > 0 ? xpRaw : 20)));
        const iconValue = String(data.get('icon') || '🎯');
        const colorValue = String(data.get('color') || COLORS[0].value);

        if (!name) { toast('Please enter a habit name.', 'error'); form.querySelector('[name="name"]')?.focus(); return; }
        if (!days.length) { toast('Select at least one reminder day.', 'error'); form.querySelector('.day-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) { toast('Choose a valid reminder time.', 'error'); form.querySelector('[name="time"]')?.focus(); return; }

        if (submitButton) { submitButton.disabled = true; submitButton.textContent = 'Saving...'; }
        const id = form.dataset.id || uid();
        const existing = state.habits.find((item) => item.id === id);
        const habit = {
          id,
          name: name.slice(0, 70),
          icon: ICONS.includes(iconValue) ? iconValue : '🎯',
          color: COLORS.some((item) => item.value === colorValue) ? colorValue : COLORS[0].value,
          days,
          time,
          location: String(data.get('location') || '').trim().slice(0, 70),
          description: String(data.get('description') || '').trim().slice(0, 240),
            xp,
          createdAt: existing?.createdAt || dateKey(new Date())
        };

        if (existing) state.habits = state.habits.map((item) => item.id === id ? habit : item);
        else state.habits.push(habit);
        selectedProgressHabit = id;
        await saveState();
        closeModal();
        toast(existing ? 'Habit updated successfully.' : 'New habit created successfully.');
      } catch (error) {
        console.error('Could not save habit.', error);
        toast('Could not save this habit. Please try again.', 'error');
        if (submitButton) { submitButton.disabled = false; submitButton.textContent = form.dataset.id ? 'Save Changes' : 'Make Habit'; }
      }
      return;
    }
    if (formType === 'todo') {
      const title = String(data.get('title') || '').trim();
      const date = String(data.get('date') || '');
      if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { toast('Please enter a title and date.', 'error'); return; }
      const id = form.dataset.id || uid();
      const existing = state.todos.find((item) => item.id === id);
      const todo = {
        id, title: title.slice(0, 90), description: String(data.get('description') || '').trim().slice(0, 300),
        date, time: String(data.get('time') || ''), done: existing?.done || false,
        createdAt: existing?.createdAt || dateKey(new Date())
      };
      if (existing) state.todos = state.todos.map((item) => item.id === id ? todo : item);
      else state.todos.push(todo);
      await saveState(); closeModal(); toast(existing ? 'To-do updated successfully.' : 'To-do added successfully.'); return;
    }
  }

  function onChange(event) {
    const target = event.target;
    if (target.id === 'progress-habit-select') {
      selectedProgressHabit = target.value; render(); return;
    }
  }

  function onKeydown(event) {
    if (event.key === 'Escape' && activeModal) closeModal();
  }

  async function init() {
    state = await loadState();
    selectedProgressHabit = state.habits[0]?.id || '';
    if (navigator.storage?.persist) {
      try { await navigator.storage.persist(); } catch (_) { /* optional browser capability */ }
    }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch((error) => console.warn('Service worker registration failed.', error));
    }
    render();
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', onKeydown);
    importInput.addEventListener('change', (event) => importBackup(event.target.files?.[0]));
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault(); deferredInstallPrompt = event;
    });
    window.addEventListener('appinstalled', () => { deferredInstallPrompt = null; toast('ASCEND was installed successfully.'); });
    if (state.settings.notifications) {
      maybeNotifyDueHabits();
      notificationTimer = window.setInterval(maybeNotifyDueHabits, 15000);
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) maybeNotifyDueHabits(); });
    // Reminder checks begin only after permission + setting are enabled in this session.
  }

  init().catch((error) => {
    console.error(error);
    app.innerHTML = `<main class="fatal-error"><h1>ASCEND could not load</h1><p>Refresh the page. If the problem continues, export your data or check your browser storage settings.</p></main>`;
  });
})();
