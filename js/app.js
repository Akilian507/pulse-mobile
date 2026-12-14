import { store, MEAL_PRESETS, PLAN_COLORS } from './store.js';
import { speech } from './speech.js';
import { sound } from './sound.js';
import { music } from './music.js';
import { SequenceTimer, buildIntervalSegments, buildPlanSegments } from './timer.js';
import { drawBarChart, drawLineChart, drawTrack } from './charts.js';
import { heartRate } from './bluetooth.js';
import { isNative, tryPlugin } from './platform.js';
import {
  $, $$, escapeHtml as esc, fmtInt, fmtNumber, fmtDuration, fmtLongDuration, fmtClock,
  humanDate, shortDate, dateKey, relativeDay, greeting, clamp, downloadJson, readFileAsText,
  haversineKm, formatPace, vibrate, WakeLockManager, addDays, parseKey, isTyping, debounce, uid,
} from './utils.js';

const viewEl = $('#view');
const overlayRoot = $('#overlay-root');
const toastStack = $('#toast-stack');
const wakeLock = new WakeLockManager();

const app = {
  view: 'home',
  params: new URLSearchParams(),
  cleanup: [],
  afterRender: [],
  modalCleanup: null,
  confirmResolve: null,
  renderTimer: null,
  session: null,
  timerView: null,
  focusTimer: null,
  gps: { watchId: null, points: [], distanceKm: 0, startedAt: 0, elapsed: 0, running: false, timer: null },
  motion: { active: false, handler: null, lastStep: 0 },
  hr: { unsub: null, lastCommit: 0 },
  musicViews: [],
  metronome: { running: false, bpm: 160, beats: 0 },
  statsPeriod: 7,
  motionRenderTimer: null,
  installPrompt: null,
  recognition: null,
  listening: false,
};

const ROUTES = new Set(['home', 'activity', 'timer', 'plans', 'music', 'nutrition', 'stats', 'settings']);
const VIEW_META = {
  home: ['Dashboard', 'Overview'],
  activity: ['Activity', 'Movement'],
  timer: ['Timer', 'Train'],
  plans: ['Training plans', 'Programs'],
  music: ['Music', 'Soundtrack'],
  nutrition: ['Nutrition', 'Fuel'],
  stats: ['Statistics', 'Progress'],
  settings: ['Settings', 'Preferences'],
};

const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const ringSize = 263.9;

function ringBlock(value, max, color, center, unit, label, sub = '') {
  const ratio = max > 0 ? clamp(value / max, 0, 1) : 0;
  const offset = (ringSize * (1 - ratio)).toFixed(1);
  return `<div class="ring-stat">
    <div class="ring-wrap">
      <svg class="ring-svg" viewBox="0 0 100 100" role="img" aria-label="${esc(label)} ${Math.round(ratio * 100)} percent">
        <circle class="ring-track" cx="50" cy="50" r="42"></circle>
        <circle class="ring-value" cx="50" cy="50" r="42" stroke-dasharray="${ringSize}" stroke-dashoffset="${offset}" style="--ring-color:${color}"></circle>
      </svg>
      <div class="ring-center"><strong>${center}</strong><span>${esc(unit)}</span></div>
    </div>
    <div class="ring-label">${esc(label)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>
  </div>`;
}

function viewHead(eyebrow, title, sub, actions = '') {
  return `<div class="view-head">
    <div class="view-head-copy">
      <span class="eyebrow">${esc(eyebrow)}</span>
      <h1>${esc(title)}</h1>
      ${sub ? `<p class="sub">${sub}</p>` : ''}
    </div>
    ${actions ? `<div class="view-head-actions">${actions}</div>` : ''}
  </div>`;
}

function statCard({ iconName, chip, value, unit = '', label, sub = '', badge = '' }) {
  return `<div class="stat-card">
    <div class="stat-card-top">
      <span class="stat-icon" style="--chip:${chip || 'var(--accent)'}">${icon(iconName)}</span>
      ${badge ? `<span class="stat-badge">${badge}</span>` : ''}
    </div>
    <div class="stat-value">${value}${unit ? `<small>${esc(unit)}</small>` : ''}</div>
    <div class="stat-label">${esc(label)}</div>
    ${sub ? `<div class="stat-sub">${sub}</div>` : ''}
  </div>`;
}

function planColorStyle(plan) {
  return `--plane: var(--${PLAN_COLORS.includes(plan?.color) ? plan.color : 'lime'})`;
}

function pctText(value, goal) {
  if (!goal) return '0%';
  return `${Math.round(clamp((value / goal) * 100, 0, 999))}%`;
}

function useImperial() {
  return store.profile.units === 'imperial';
}

function weightValue(kg) {
  return useImperial() ? (Number(kg) || 0) * 2.2046226218 : Number(kg) || 0;
}

function weightUnit() {
  return useImperial() ? 'lb' : 'kg';
}

function distanceValue(km) {
  return useImperial() ? (Number(km) || 0) * 0.6213711922 : Number(km) || 0;
}

function distanceUnit() {
  return useImperial() ? 'mi' : 'km';
}

function heightValue(cm) {
  return useImperial() ? (Number(cm) || 0) / 2.54 : Number(cm) || 0;
}

function heightUnit() {
  return useImperial() ? 'in' : 'cm';
}

function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function queueRender(reason) {
  if (isTyping()) return;
  clearTimeout(app.renderTimer);
  app.renderTimer = setTimeout(() => render(), reason === 'steps' ? 420 : 60);
}

function updateChrome() {
  const [title] = VIEW_META[app.view] || VIEW_META.home;
  const topTitle = $('#topbar-title');
  const topDate = $('#topbar-date');
  if (topTitle) topTitle.textContent = title;
  if (topDate) topDate.textContent = humanDate();
  $$('[data-nav]').forEach((el) => {
    const active = el.dataset.nav === app.view;
    el.classList.toggle('active', active);
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  $$('[data-action="open-more"]').forEach((el) => {
    el.classList.toggle('active', ['music', 'nutrition', 'stats', 'settings'].includes(app.view));
  });
  const profile = $('#sidebar-profile');
  if (profile) {
    const name = store.profile.name || 'Athlete';
    const initial = name.trim().charAt(0).toUpperCase() || 'P';
    profile.innerHTML = `<span class="avatar">${esc(initial)}</span>
      <div style="flex:1;min-width:0"><strong>${esc(name)}</strong><span>${fmtInt(store.goals.steps)} step goal</span></div>
      <a class="icon-btn ghost small" href="#/settings" aria-label="Open settings">${icon('settings')}</a>`;
  }
  updateMusicChrome();
  updateFocusPill();
  updateThemeIcon();
}

function updateThemeIcon() {
  const btn = $('[data-action="toggle-theme"]');
  if (!btn) return;
  const dark = store.settings.theme !== 'light';
  btn.innerHTML = icon(dark ? 'sun' : 'moon');
  btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
}

function updateMusicChrome() {
  const mini = $('#mini-player');
  if (!mini) return;
  const track = music.currentTrack;
  const hasTrack = !!track;
  mini.hidden = !hasTrack && music.tracks.length === 0;
  mini.classList.toggle('is-playing', music.playing);
  const titleEl = $('#mini-title');
  const subEl = $('#mini-sub');
  if (titleEl) titleEl.textContent = track?.name || 'Workout playlist';
  if (subEl) {
    const idx = music.currentIndex;
    subEl.textContent = hasTrack
      ? `${music.tracks.length ? `${idx + 1}/${music.tracks.length}` : ''} â€¢ Pulse player`
      : `${music.tracks.length} tracks ready`;
  }
  const playIcon = $('#mini-play-icon');
  if (playIcon) playIcon.innerHTML = `<use href="#i-${music.playing ? 'pause' : 'play'}"></use>`;
  updateMusicProgress();
}

function updateMusicProgress() {
  const bar = $('#mini-progress-bar');
  if (!bar) return;
  const duration = music.duration || 0;
  const pct = duration > 0 ? clamp((music.currentTime / duration) * 100, 0, 100) : 0;
  bar.style.width = `${pct}%`;
  if (app.view === 'music') {
    const seek = $('#music-seek');
    if (seek && duration > 0 && document.activeElement !== seek) {
      seek.value = String(Math.round((music.currentTime / duration) * 1000));
      seek.disabled = false;
    }
    const cur = $('#music-current');
    const dur = $('#music-duration');
    if (cur) cur.textContent = fmtDuration(music.currentTime);
    if (dur) dur.textContent = fmtDuration(duration);
  }
}

function updateFocusPill() {
  const pill = $('#focus-pill');
  if (!pill) return;
  const active = app.focusTimer;
  pill.hidden = !active;
  if (!active) return;
  const text = $('.focus-pill-text', pill);
  const time = $('.focus-pill-time', pill);
  if (text) text.textContent = active.label || 'Timer';
  if (time) time.textContent = active.time || '00:00';
}

function toast(message, type = 'info', iconName = 'check') {
  if (!toastStack) return;
  const el = document.createElement('div');
  el.className = `toast ${type === 'info' ? '' : type}`.trim();
  el.innerHTML = `<span class="toast-icon">${icon(type === 'error' ? 'x' : type === 'warn' ? 'info' : iconName)}</span><span>${esc(message)}</span>`;
  toastStack.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 240);
  }, 3600);
}

function cleanupView() {
  app.cleanup.forEach((fn) => {
    try { fn(); } catch { /* noop */ }
  });
  app.cleanup = [];
  app.afterRender = [];
}

function openModal({ title, subtitle = '', body = '', actions = '', className = '', onMount = null }) {
  if (app.session) {
    toast('Finish the workout before opening dialogs.', 'warn');
    return;
  }
  closeModal(true);
  document.body.classList.add('modal-open');
  overlayRoot.innerHTML = `<div class="modal" data-modal-backdrop>
    <div class="modal-card ${className}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div><h2>${esc(title)}</h2>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div>
        <button class="icon-btn ghost" data-action="close-modal" aria-label="Close dialog" type="button">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${actions ? `<div class="modal-actions">${actions}</div>` : ''}
    </div>
  </div>`;
  const card = $('.modal-card', overlayRoot);
  const focusable = card?.querySelector('input, select, textarea, button:not([data-action="close-modal"])');
  if (focusable) setTimeout(() => focusable.focus(), 60);
  onMount?.(card);
}

function closeModal(silent = false) {
  if (app.confirmResolve) {
    app.confirmResolve(false);
    app.confirmResolve = null;
  }
  if (app.modalCleanup) {
    try { app.modalCleanup(); } catch { /* noop */ }
    app.modalCleanup = null;
  }
  overlayRoot.innerHTML = '';
  syncBodyLock();
  if (!silent) updateChrome();
}

function askConfirm({ title, message, confirmLabel = 'Confirm', danger = true }) {
  return new Promise((resolve) => {
    openModal({
      title,
      subtitle: message,
      className: 'narrow',
      body: `<div class="notice ${danger ? 'warn' : ''}">${icon(danger ? 'info' : 'check')}<div>This action needs your confirmation.</div></div>`,
      actions: `<button class="btn" data-action="confirm-no" type="button">Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm-yes" type="button">${esc(confirmLabel)}</button>`,
    });
    if ($('.modal')) app.confirmResolve = resolve;
    else resolve(false);
  });
}

function askValue({ title, subtitle = '', label, value = '', type = 'number', min = '', max = '', step = 'any', suffix = '', confirmLabel = 'Save' }) {
  return new Promise((resolve) => {
    openModal({
      title,
      subtitle,
      className: 'narrow',
      body: `<label class="field"><span>${esc(label)}</span>
        <div class="input-suffix"><input class="input" id="ask-value-input" type="${type}" value="${esc(value)}" ${min !== '' ? `min="${min}"` : ''} ${max !== '' ? `max="${max}"` : ''} step="${step}" />${suffix ? `<span>${esc(suffix)}</span>` : ''}</div>
      </label>`,
      actions: `<button class="btn" data-action="confirm-no" type="button">Cancel</button>
        <button class="btn btn-primary" data-action="confirm-value" type="button">${esc(confirmLabel)}</button>`,
      onMount: (card) => {
        const input = $('#ask-value-input', card);
        input?.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            $('[data-action="confirm-value"]', card)?.click();
          }
        });
      },
    });
    if ($('.modal')) app.confirmResolve = resolve;
    else resolve(null);
  });
}

function applyAppearance() {
  const { theme, accent } = store.settings;
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.accent = accent || 'lime';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#eef2f8' : '#06090f';
  updateThemeIcon();
}

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '') || 'home';
  const [name, query = ''] = raw.split('?');
  return { name: ROUTES.has(name) ? name : 'home', params: new URLSearchParams(query) };
}

function handleRoute() {
  const { name, params } = parseHash();
  app.view = name;
  app.params = params;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

function render() {
  if (isTyping()) return;
  cleanupView();
  applyAppearance();
  updateChrome();
  const renderers = {
    home: renderHome,
    activity: renderActivity,
    timer: renderTimer,
    plans: renderPlans,
    music: renderMusic,
    nutrition: renderNutrition,
    stats: renderStats,
    settings: renderSettings,
  };
  const fn = renderers[app.view] || renderHome;
  try {
    viewEl.innerHTML = fn();
  } catch (err) {
    console.error('View failed', err);
    viewEl.innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="sub">${esc(err.message || 'Unknown error')}</p></div>`;
    return;
  }
  requestAnimationFrame(() => {
    app.afterRender.forEach((callback) => {
      try { callback(); } catch (err) { console.warn('View setup failed', err); }
    });
  });
}

/* ============================== Home ============================== */

function renderHome() {
  const m = store.metrics();
  const goals = store.goals;
  const plan = store.activePlan;
  const series = store.series(7);
  const streak = store.streak();
  const recent = store.workoutHistory(4);
  const name = store.profile.name?.trim();
  const stepsPct = clamp(m.steps / goals.steps, 0, 1);
  const weekSteps = series.reduce((sum, item) => sum + item.metrics.steps, 0);
  const weekBurned = series.reduce((sum, item) => sum + item.metrics.burned, 0);
  const weekActive = series.reduce((sum, item) => sum + item.metrics.activeMin, 0);
  const weekWorkouts = series.reduce((sum, item) => sum + item.metrics.workouts.length, 0);

  const heroActions = `
    <button class="btn btn-hear" data-action="open-hear" type="button">${icon('headphones')}<span>Hear mode</span></button>
    <button class="btn btn-primary" data-action="start-active-plan" type="button">${icon('play')}<span>Start workout</span></button>`;

  const planMeta = plan ? `
    <span class="chip">${icon('clock')} ${fmtLongDuration(store.planDuration(plan))}</span>
    <span class="chip">${icon('flame')} ~${fmtInt(store.expectedCaloriesFor(plan))} kcal</span>
    <span class="chip">${icon('dumbbell')} ${plural(plan.exercises.length, 'move')}</span>` : '';

  const recentHtml = recent.length
    ? `<div class="recent-list">${recent.map((workout) => `
        <div class="recent-row">
          <span class="recent-icon">${icon(workout.km > 0 ? 'map-pin' : 'dumbbell')}</span>
          <div class="recent-main"><strong>${esc(workout.name)}</strong><span>${relativeDay(workout.dateKey)} â€¢ ${fmtClock(new Date(workout.at))}</span></div>
          <div class="recent-stats"><strong>${fmtInt(workout.calories)} kcal</strong><span>${fmtLongDuration(workout.durationSec)}</span></div>
        </div>`).join('')}</div>`
    : `<div class="empty-state">${icon('activity')}<strong>No workouts logged yet</strong><p>Start a plan or track a run and it will show up here.</p><button class="btn btn-sm" data-action="goto-plans" type="button">Browse plans</button></div>`;

  app.afterRender.push(() => {
    const canvas = $('#home-chart');
    if (canvas) {
      drawBarChart(
        canvas,
        series.map((item) => item.metrics.steps),
        series.map((item) => shortDate(item.date)),
        { goal: goals.steps, emptyText: 'Log steps to see your week' }
      );
    }
  });

  return `${viewHead('Dashboard', `${greeting()}${name ? `, ${name}` : ''}`, `${humanDate()} â€” your goals, movement and training at a glance.`, heroActions)}
    <div class="home-hero">
      <section class="card rings-card">
        <div class="rings-card-head">
          <div><span class="card-kicker">Today's rings</span><p class="sub">${m.steps >= goals.steps ? 'Step goal complete. Keep moving.' : `${fmtInt(Math.max(0, goals.steps - m.steps))} steps to your daily goal.`}</p></div>
          <span class="chip accent">${Math.round(stepsPct * 100)}% active</span>
        </div>
        <div class="rings-row">
          ${ringBlock(m.steps, goals.steps, 'var(--accent)', fmtInt(m.steps), 'steps', 'Steps', `${fmtNumber(distanceValue(m.distanceKm), 2)} ${distanceUnit()}`)}
          ${ringBlock(m.burned, goals.burn, 'var(--orange)', fmtInt(m.burned), 'kcal', 'Burned', `${fmtInt(m.intake.kcal)} eaten`)}
          ${ringBlock(m.intake.kcal, goals.intake, 'var(--cyan)', fmtInt(m.intake.kcal), 'kcal', 'Intake', `${Math.max(0, goals.intake - m.intake.kcal)} left`)}
        </div>
      </section>
      <section class="card streak-card">
        <div>
          <span class="streak-flame">${icon('flame')}</span>
          <span class="card-kicker" style="display:block;margin-top:14px">Current streak</span>
          <div class="streak-big">${streak}<small>${streak === 1 ? 'day' : 'days'}</small></div>
          <p class="sub" style="margin-top:4px">${streak ? 'Consistency is your superpower.' : 'Move today to start a streak.'}</p>
        </div>
        <div style="width:100%">
          <div class="streak-meter"><i style="width:${Math.round(stepsPct * 100)}%"></i></div>
          <p class="sub" style="margin-top:8px">${fmtInt(m.steps)} / ${fmtInt(goals.steps)} steps today</p>
        </div>
      </section>
    </div>

    <div class="stat-grid">
      ${statCard({ iconName: 'droplet', chip: 'var(--cyan)', value: fmtNumber(m.waterMl / 1000, 1), unit: 'L', label: 'Water', sub: `Goal ${fmtNumber(goals.waterMl / 1000, 1)} L`, badge: pctText(m.waterMl, goals.waterMl) })}
      ${statCard({ iconName: 'moon', chip: 'var(--violet)', value: fmtNumber(m.sleepH, 1), unit: 'h', label: 'Sleep', sub: `Goal ${goals.sleepH} h`, badge: pctText(m.sleepH, goals.sleepH) })}
      ${statCard({ iconName: 'target', chip: 'var(--accent)', value: fmtNumber(weightValue(store.lastWeight()), 1), unit: weightUnit(), label: 'Weight', sub: 'Latest entry', badge: weightUnit() })}
      ${statCard({ iconName: 'activity', chip: 'var(--orange)', value: fmtInt(m.activeMin), unit: 'min', label: 'Active time', sub: `Goal ${goals.activeMin} min`, badge: pctText(m.activeMin, goals.activeMin) })}
    </div>

    <div class="today-grid">
      <section class="card plan-spotlight" style="${plan ? planColorStyle(plan) : ''}">
        <div class="plan-top">
          <div>
            <span class="card-kicker">Today's plan</span>
            <h2 class="plan-name">${esc(plan?.name || 'Create your first plan')}</h2>
            <p class="plan-desc">${esc(plan?.description || 'Build a custom session with the plan editor.')}</p>
          </div>
          <span class="plan-tag">${esc(plan?.tag || 'Custom')}</span>
        </div>
        <div class="plan-meta">${planMeta}</div>
        <div class="plan-actions">
          ${plan ? `<button class="btn btn-primary btn-sm" data-action="start-plan" data-id="${esc(plan.id)}" type="button">${icon('play')} Start now</button>
          <button class="btn btn-sm" data-action="edit-plan" data-id="${esc(plan.id)}" type="button">${icon('edit')} Edit plan</button>
          <a class="btn btn-ghost btn-sm" href="#/plans">${icon('clipboard')} All plans</a>` : `<a class="btn btn-primary btn-sm" href="#/plans">${icon('plus')} Create a plan</a>`}
        </div>
      </section>
      <div>
        <div class="section-head" style="margin-top:0"><h2>Quick tools</h2><button class="link" data-action="open-more" type="button">More ${icon('chevron-right')}</button></div>
        <div class="tool-grid">
          <button class="tool-btn" data-action="add-water" data-amount="250" type="button" style="--chip:var(--cyan)"><span class="tool-icon">${icon('droplet')}</span><strong>Add water</strong><span>+250 ml</span></button>
          <button class="tool-btn" data-action="open-meal" type="button" style="--chip:var(--orange)"><span class="tool-icon">${icon('leaf')}</span><strong>Log a meal</strong><span>Calories & macros</span></button>
          <button class="tool-btn" data-action="log-weight" type="button" style="--chip:var(--violet)"><span class="tool-icon">${icon('target')}</span><strong>Weight</strong><span>${fmtNumber(weightValue(store.lastWeight()), 1)} ${weightUnit()} latest</span></button>
          <button class="tool-btn" data-action="log-sleep" type="button" style="--chip:var(--blue)"><span class="tool-icon">${icon('moon')}</span><strong>Sleep</strong><span>${fmtNumber(m.sleepH, 1)} h logged</span></button>
          <button class="tool-btn" data-action="goto-timer" type="button" style="--chip:var(--accent)"><span class="tool-icon">${icon('timer')}</span><strong>Start timer</strong><span>Countdown & intervals</span></button>
          <button class="tool-btn" data-action="open-hear" type="button" style="--chip:var(--red)"><span class="tool-icon">${icon('headphones')}</span><strong>Hear mode</strong><span>Hands-free coach</span></button>
        </div>
      </div>
    </div>

    <section class="card chart-card">
      <div class="chart-head">
        <div><span class="card-kicker">Last 7 days</span><h3 style="margin-top:3px">Step rhythm</h3></div>
        <div class="legend"><span class="legend-dot"></span> Steps per day</div>
      </div>
      <div class="chart-wrap"><canvas id="home-chart" aria-label="Weekly steps chart"></canvas></div>
      <div class="week-summary">
        <div><strong>${fmtInt(weekSteps)}</strong><span>Steps</span></div>
        <div><strong>${fmtInt(weekBurned)}</strong><span>Kcal burned</span></div>
        <div><strong>${fmtInt(weekActive)}</strong><span>Active min</span></div>
        <div><strong>${weekWorkouts}</strong><span>Workouts</span></div>
      </div>
    </section>

    <section class="card">
      <div class="section-head" style="margin-top:0"><h2>Recent workouts</h2><a class="link" href="#/stats">History ${icon('arrow-right')}</a></div>
      ${recentHtml}
    </section>`;
}

/* ============================== Activity ============================== */

function renderActivity() {
  const m = store.metrics();
  const goals = store.goals;
  const series = store.series(7);
  const hr = heartRate.bpm || m.day.heartBpm || null;
  const gps = app.gps;
  const stepsPct = clamp(m.steps / goals.steps, 0, 1);
  const paceSecPerUnit = gps.distanceKm > 0.01 ? gps.elapsed / distanceValue(gps.distanceKm) : 0;
  const motionLabel = app.motion.active ? 'Stop live steps' : 'Start live steps';

  app.afterRender.push(() => {
    const gpsCanvas = $('#gps-canvas');
    if (gpsCanvas) drawTrack(gpsCanvas, gps.points);
    const chart = $('#activity-chart');
    if (chart) {
      drawBarChart(
        chart,
        series.map((item) => item.metrics.steps),
        series.map((item) => shortDate(item.date)),
        { goal: goals.steps }
      );
    }
  });

  return `${viewHead('Activity', 'Move your way', 'Steps, distance, GPS runs and heart rate in one place.', `<button class="btn btn-sm" data-action="log-steps" type="button">${icon('footsteps')} Log steps</button><button class="btn btn-sm" data-action="log-distance" type="button">${icon('map-pin')} Add distance</button>`)}
    <section class="card pedometer-hero">
      <div class="pedometer-content">
        <div class="pedometer-value-block">
          <span class="card-kicker">Step counter</span>
          <div class="pedometer-number" data-live-steps>${fmtInt(m.steps)}<small>/ ${fmtInt(goals.steps)}</small></div>
          <div class="pedometer-sub">
            <span class="chip accent">${pctText(m.steps, goals.steps)} of goal</span>
            <span class="live-dot ${app.motion.active ? 'on' : ''}"><i></i>${app.motion.active ? 'Live sensor on' : 'Sensor idle'}</span>
            <span class="chip">${fmtNumber(distanceValue(m.distanceKm), 2)} ${distanceUnit()}</span>
          </div>
          <div class="pedometer-actions">
            <button class="btn ${app.motion.active ? 'btn-danger' : 'btn-primary'}" data-action="motion-toggle" type="button">${icon(app.motion.active ? 'pause' : 'activity')} ${motionLabel}</button>
            <button class="btn" data-action="log-steps" type="button">${icon('edit')} Adjust</button>
          </div>
        </div>
        <div class="pedometer-ring">
          ${ringBlock(m.steps, goals.steps, 'var(--accent)', Math.round(stepsPct * 100), '%', 'Daily goal')}
        </div>
      </div>
    </section>

    <div class="metric-strip">
      <div class="metric-cell"><span class="label">Distance</span><strong>${fmtNumber(distanceValue(m.distanceKm), 2)}<small>${distanceUnit()}</small></strong></div>
      <div class="metric-cell"><span class="label">Calories</span><strong>${fmtInt(m.burned)}<small>kcal</small></strong></div>
      <div class="metric-cell"><span class="label">Active</span><strong>${fmtInt(m.activeMin)}<small>min</small></strong></div>
    </div>

    <div class="today-grid">
      <section class="card gps-card">
        <div class="chart-head">
          <div><span class="card-kicker">Outdoor session</span><h3 style="margin-top:3px">GPS run tracker</h3></div>
          <span class="chip">${icon('map-pin')} High accuracy</span>
        </div>
        <div class="gps-map"><canvas id="gps-canvas" aria-label="GPS route map"></canvas><span class="gps-badge ${gps.running ? 'on' : ''}"><i></i>${gps.running ? 'Tracking live' : 'Ready to track'}</span></div>
        <div class="gps-stats">
          <div class="gps-stat"><strong id="gps-distance">${fmtNumber(distanceValue(gps.distanceKm), 2)}<small> ${distanceUnit()}</small></strong><span>Distance</span></div>
          <div class="gps-stat"><strong id="gps-pace">${formatPace(paceSecPerUnit)}<small> /${distanceUnit()}</small></strong><span>Pace</span></div>
          <div class="gps-stat"><strong id="gps-time">${fmtDuration(gps.elapsed)}</strong><span>Elapsed</span></div>
        </div>
        <div class="gps-actions">
          ${gps.running
            ? `<button class="btn btn-danger btn-sm" data-action="gps-stop" type="button">${icon('stop')} Stop</button><button class="btn btn-primary btn-sm" data-action="gps-finish" type="button">${icon('check')} Finish & save</button>`
            : `<button class="btn btn-primary btn-sm" data-action="gps-start" type="button">${icon('play')} Start GPS</button>`}
          <button class="btn btn-sm" data-action="gps-reset" type="button" ${gps.running ? 'disabled' : ''}>${icon('refresh')} Reset route</button>
        </div>
        <p class="hr-hint">Location stays on this device. Works best outdoors with a clear sky view.</p>
      </section>

      <section class="card hr-card">
        <div class="chart-head">
          <div><span class="card-kicker">Heart rate</span><h3 style="margin-top:3px">Live pulse</h3></div>
          <span class="chip ${heartRate.connected ? 'accent' : ''}">${heartRate.connected ? 'Connected' : 'Optional'}</span>
        </div>
        <div class="hr-display">
          <span class="hr-heart ${heartRate.bpm ? 'beating' : ''}">${icon('heart')}</span>
          <div class="hr-number" data-live-hr>${hr || '--'}<small>bpm</small></div>
        </div>
        <div class="hr-meta">
          <span class="chip">${hr ? `Zone ${hr >= 160 ? '5' : hr >= 140 ? '4' : hr >= 120 ? '3' : hr >= 100 ? '2' : '1'}` : 'No reading'}</span>
          <span class="chip">${heartRate.name || 'No strap paired'}</span>
        </div>
        <div class="gps-actions">
          ${heartRate.connected
            ? `<button class="btn btn-sm" data-action="hr-disconnect" type="button">Disconnect</button>`
            : `<button class="btn btn-sm btn-primary" data-action="hr-connect" type="button">${icon('bluetooth')} Connect strap</button>`}
          <button class="btn btn-sm" data-action="log-heart" type="button">${icon('edit')} Manual</button>
        </div>
        <p class="hr-hint">Pair a Bluetooth heart-rate strap to see live beats. On browsers without Web Bluetooth, log a reading manually.</p>
        <form class="manual-log" data-form="manual-heart">
          <label class="field"><span>Manual bpm</span><input class="input" type="number" name="bpm" min="30" max="240" placeholder="72" required /></label>
          <label class="field"><span>Mood</span><select class="select" name="mood"><option>Resting</option><option>Active</option><option>Recovery</option></select></label>
          <button class="btn btn-sm" type="submit">${icon('plus')} Save</button>
        </form>
      </section>
    </div>

    <section class="card chart-card">
      <div class="chart-head"><div><span class="card-kicker">Movement trend</span><h3 style="margin-top:3px">Steps this week</h3></div><div class="legend"><span class="legend-dot"></span> Steps</div></div>
      <div class="chart-wrap"><canvas id="activity-chart" aria-label="Activity steps chart"></canvas></div>
    </section>`;
}

/* ============================== Timer ============================== */

function ensureTimerView() {
  if (!app.timerView) {
    app.timerView = {
      mode: 'countdown',
      engine: null,
      stopwatch: { elapsed: 0, laps: [], handle: null },
      lastMode: 'countdown',
    };
  }
  return app.timerView;
}

function renderTimer() {
  const tv = ensureTimerView();
  const mode = tv.mode;
  const engine = tv.engine;
  const state = engine?.state?.();
  let display = '00:00';
  let caption = 'Ready when you are';
  let phase = 'Countdown';
  let phaseClass = 'prepare';
  let progress = 0;
  let phaseDots = '';
  let primaryLabel = 'Start';
  let primaryIcon = 'play';
  let running = false;

  if (mode === 'countdown') {
    const configured = Number($('#timer-min')?.value) * 60 + Number($('#timer-sec')?.value) || 300;
    if (state) {
      display = fmtDuration(state.remaining);
      caption = state.paused ? 'Paused â€” resume when ready' : 'Stay focused. Breathe.';
      progress = 1 - state.remaining / (state.segment?.seconds || configured || 1);
      phase = state.paused ? 'Paused' : 'Countdown';
      phaseClass = 'work';
      running = state.running && !state.paused;
      primaryLabel = state.paused ? 'Resume' : 'Pause';
      primaryIcon = state.paused ? 'play' : 'pause';
    } else {
      display = fmtDuration(configured);
      caption = 'Pick a duration or a quick preset.';
    }
  } else if (mode === 'intervals') {
    if (state) {
      display = fmtDuration(state.remaining);
      caption = state.segment?.sublabel || 'Work hard, rest smart.';
      phase = state.segment?.label || 'Interval';
      phaseClass = state.segment?.type || 'work';
      progress = state.segmentProgress || 0;
      running = state.running && !state.paused;
      primaryLabel = state.paused ? 'Resume' : 'Pause';
      primaryIcon = state.paused ? 'play' : 'pause';
      phaseDots = engine.segments
        .map((seg, index) => `<span class="phase-dot ${seg.type} ${index < state.index ? 'done' : ''}"></span>`)
        .join('');
    } else {
      display = fmtDuration((Number($('#interval-work')?.value) || 30));
      caption = 'Intervals alternate work and rest automatically.';
      phase = 'Intervals';
      phaseClass = 'work';
    }
  } else {
    const sw = tv.stopwatch;
    display = fmtDuration(sw.elapsed);
    caption = sw.laps.length ? `Last lap ${fmtDuration(sw.laps[sw.laps.length - 1])}` : 'Tap lap to record splits.';
    phase = 'Stopwatch';
    phaseClass = 'prepare';
    progress = (sw.elapsed % 60) / 60;
    running = !!sw.handle;
    primaryLabel = running ? 'Pause' : sw.elapsed > 0 ? 'Resume' : 'Start';
    primaryIcon = running ? 'pause' : 'play';
  }

  const dash = 289;
  const offset = (dash * (1 - clamp(progress, 0, 1))).toFixed(1);
  const disableConfig = state?.running ? 'disabled' : '';

  app.afterRender.push(() => updateTimerViewUI(state));

  const configPanel = mode === 'countdown'
    ? `<div class="field-grid">
        <label class="field"><span>Minutes</span><input class="input" id="timer-min" type="number" min="0" max="180" value="${Math.floor((tv.configCountdown || 300) / 60)}" ${disableConfig} /></label>
        <label class="field"><span>Seconds</span><input class="input" id="timer-sec" type="number" min="0" max="59" value="${(tv.configCountdown || 300) % 60}" ${disableConfig} /></label>
      </div>
      <div class="preset-chips">
        ${[1, 3, 5, 10, 15, 20, 30, 45].map((min) => `<button class="chip-btn" data-action="timer-preset" data-minutes="${min}" type="button">${min} min</button>`).join('')}
      </div>`
    : mode === 'intervals'
      ? `<div class="field-grid three">
          <label class="field"><span>Work (s)</span><input class="input" id="interval-work" type="number" min="5" max="600" value="${tv.configWork || 30}" ${disableConfig} /></label>
          <label class="field"><span>Rest (s)</span><input class="input" id="interval-rest" type="number" min="0" max="300" value="${tv.configRest ?? 15}" ${disableConfig} /></label>
          <label class="field"><span>Rounds</span><input class="input" id="interval-rounds" type="number" min="1" max="99" value="${tv.configRounds || 8}" ${disableConfig} /></label>
        </div>
        <div class="field-grid">
          <label class="field"><span>Prepare (s)</span><input class="input" id="interval-prepare" type="number" min="0" max="60" value="${tv.configPrepare ?? 10}" ${disableConfig} /></label>
          <label class="field"><span>Beep</span><select class="select" id="interval-beep" ${disableConfig}><option value="on">On</option><option value="off" ${store.settings.soundEnabled ? '' : 'selected'}>Off</option></select></label>
        </div>
        <div class="preset-chips">
          <button class="chip-btn" data-action="interval-preset" data-work="30" data-rest="15" data-rounds="8" type="button">Tabata-ish 30/15</button>
          <button class="chip-btn" data-action="interval-preset" data-work="40" data-rest="20" data-rounds="6" type="button">40/20 x6</button>
          <button class="chip-btn" data-action="interval-preset" data-work="60" data-rest="30" data-rounds="5" type="button">60/30 x5</button>
        </div>`
      : `<div class="notice">${icon('info')}<div>Stopwatch keeps counting in the background. Use the focus pill in the top bar to jump back.</div></div>
        <div class="lap-list" id="timer-laps">
          ${tv.stopwatch.laps.length
            ? tv.stopwatch.laps.map((lap, i) => `<div class="lap-row"><span>Lap ${i + 1}</span><strong>${fmtDuration(lap)}</strong></div>`).reverse().join('')
            : `<div class="empty-state" style="padding:18px 6px">${icon('timer')}<p>No laps yet.</p></div>`}
        </div>`;

  return `${viewHead('Train', 'Timer studio', 'Countdowns, interval rounds and a simple stopwatch.', `<button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Hear mode</button>`)}
    <div class="segmented" role="tablist" aria-label="Timer mode">
      <button class="${mode === 'countdown' ? 'active' : ''}" data-action="timer-mode" data-mode="countdown" type="button">${icon('clock')} Countdown</button>
      <button class="${mode === 'intervals' ? 'active' : ''}" data-action="timer-mode" data-mode="intervals" type="button">${icon('activity')} Intervals</button>
      <button class="${mode === 'stopwatch' ? 'active' : ''}" data-action="timer-mode" data-mode="stopwatch" type="button">${icon('timer')} Stopwatch</button>
    </div>

    <div class="timer-layout">
      <section class="card timer-stage">
        <span class="timer-round-label ${phaseClass}" id="timer-phase">${esc(phase)}</span>
        <div class="timer-orb">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="timer-ring-bg" cx="50" cy="50" r="46"></circle>
            <circle class="timer-ring-fg" id="timer-ring" cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset="${offset}"></circle>
          </svg>
          <div class="timer-center">
            <div class="timer-time" id="timer-time">${display}</div>
            <div class="timer-caption" id="timer-caption">${esc(caption)}</div>
          </div>
        </div>
        <div class="timer-phase-strip" id="timer-dots">${phaseDots}</div>
        <div class="timer-controls">
          <button class="icon-btn" data-action="timer-reset" aria-label="Reset timer" type="button">${icon('refresh')}</button>
          ${mode === 'intervals' ? `<button class="icon-btn" data-action="timer-back" aria-label="Previous interval" type="button">${icon('skip-back')}</button>` : ''}
          <button class="icon-btn big primary" data-action="timer-toggle" aria-label="${primaryLabel} timer" type="button" id="timer-primary">${icon(primaryIcon)}</button>
          ${mode === 'intervals' ? `<button class="icon-btn" data-action="timer-skip" aria-label="Skip interval" type="button">${icon('skip-forward')}</button>` : ''}
          ${mode === 'stopwatch' ? `<button class="icon-btn" data-action="timer-lap" aria-label="Record lap" type="button">${icon('target')}</button>` : ''}
        </div>
        <div class="section-head" style="margin:6px 0 0"><h3>${mode === 'stopwatch' ? 'Laps' : 'Configuration'}</h3>${mode !== 'stopwatch' ? '<span class="chip">Audio cues</span>' : ''}</div>
      </section>

      <section class="card timer-side-card">
        <h3>${mode === 'countdown' ? 'Set your countdown' : mode === 'intervals' ? 'Build your rounds' : 'Stopwatch'}</h3>
        ${configPanel}
        <div class="notice">${icon('headphones')}<div>Voice cues read the phase changes aloud when Hear mode is available. Sounds follow your settings.</div></div>
      </section>
    </div>`;
}

/* ============================== Plans ============================== */

function renderPlans() {
  const plans = store.plans;
  const activeId = store.activePlan?.id;
  const cards = plans.map((plan) => {
    const duration = store.planDuration(plan);
    const kcal = store.expectedCaloriesFor(plan);
    return `<article class="plan-card ${plan.id === activeId ? 'active' : ''}" style="${planColorStyle(plan)}">
      <div class="plan-card-top">
        <span class="plan-tag">${esc(plan.tag)}</span>
        ${plan.id === activeId ? `<span class="active-flag">${icon('check')} Active</span>` : `<span class="chip">${icon('dumbbell')} ${plan.exercises.length}</span>`}
      </div>
      <div>
        <h3>${esc(plan.name)}</h3>
        <p class="desc" style="margin-top:4px">${esc(plan.description || 'Custom session')}</p>
      </div>
      <div class="plan-card-meta">
        <span class="chip">${icon('clock')} ${fmtLongDuration(duration)}</span>
        <span class="chip">${icon('flame')} ~${fmtInt(kcal)} kcal</span>
        <span class="chip">MET ${fmtNumber(plan.met, 1)}</span>
      </div>
      <div class="plan-card-actions">
        <button class="btn btn-primary btn-sm" data-action="start-plan" data-id="${esc(plan.id)}" type="button">${icon('play')} Start</button>
        ${plan.id === activeId
          ? `<button class="btn btn-sm" data-action="edit-plan" data-id="${esc(plan.id)}" type="button">${icon('edit')} Edit</button>`
          : `<button class="btn btn-sm" data-action="activate-plan" data-id="${esc(plan.id)}" type="button">${icon('check')} Activate</button>`}
        <button class="icon-btn small" data-action="duplicate-plan" data-id="${esc(plan.id)}" aria-label="Duplicate plan" type="button">${icon('clipboard')}</button>
        <button class="icon-btn small" data-action="delete-plan" data-id="${esc(plan.id)}" aria-label="Delete plan" type="button">${icon('trash')}</button>
      </div>
    </article>`;
  }).join('');

  return `${viewHead('Programs', 'Training plans', 'Pick a plan, make it yours, then let the session player coach you through.', `<button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Hear mode</button><button class="btn btn-primary btn-sm" data-action="new-plan" type="button">${icon('plus')} New plan</button>`)}
    <div class="metric-strip">
      <div class="metric-cell"><span class="label">Plans</span><strong>${plans.length}</strong></div>
      <div class="metric-cell"><span class="label">Active</span><strong style="font-size:16px">${esc(store.activePlan?.name || 'None')}</strong></div>
      <div class="metric-cell"><span class="label">Preset library</span><strong>${plans.filter((p) => p.id.startsWith('plan_')).length}<small>plans</small></strong></div>
    </div>
    <div class="plan-grid">${cards || `<div class="empty-state card">${icon('clipboard')}<strong>No plans yet</strong><p>Create a custom plan or restore the presets in Settings.</p><button class="btn btn-primary btn-sm" data-action="new-plan" type="button">${icon('plus')} Create plan</button></div>`}</div>`;
}

function openPlanEditor(planId = null) {
  const plan = planId ? store.plans.find((p) => p.id === planId) : null;
  const draft = plan
    ? structuredClone(plan)
    : { id: null, name: 'My custom plan', tag: 'Custom', color: 'lime', met: 6, description: 'A session built by me.', exercises: [{ id: uid('ex'), name: 'Exercise 1', mode: 'time', workSec: 40, reps: 10, restSec: 15, cue: '' }] };

  const rowHtml = (exercise) => `<div class="plan-editor-row" data-plan-row>
    <label class="field"><span>Exercise</span><input class="input sm" data-row-name type="text" value="${esc(exercise.name)}" maxlength="60" /></label>
    <label class="field"><span>Work s</span><input class="input sm" data-row-work type="number" min="5" max="600" value="${exercise.workSec || 40}" /></label>
    <label class="field"><span>Rest s</span><input class="input sm" data-row-rest type="number" min="0" max="300" value="${exercise.restSec ?? 0}" /></label>
    <label class="field"><span>Mode</span><select class="select" data-row-mode><option value="time" ${exercise.mode !== 'reps' ? 'selected' : ''}>Time</option><option value="reps" ${exercise.mode === 'reps' ? 'selected' : ''}>Reps</option></select></label>
    <div class="row-tools">
      <button class="icon-btn" data-action="plan-row-up" aria-label="Move up" type="button">${icon('chevron-up')}</button>
      <button class="icon-btn" data-action="plan-row-remove" aria-label="Remove exercise" type="button">${icon('trash')}</button>
    </div>
  </div>`;

  openModal({
    title: plan ? 'Edit plan' : 'New training plan',
    subtitle: 'Reorder exercises, set work and rest, then save to your library.',
    className: 'wide',
    body: `<div class="field-grid">
        <label class="field" style="grid-column:span 2"><span>Plan name</span><input class="input" id="plan-name" type="text" maxlength="60" value="${esc(draft.name)}" /></label>
        <label class="field"><span>Tag</span><input class="input" id="plan-tag" type="text" maxlength="24" value="${esc(draft.tag)}" /></label>
        <label class="field"><span>Color</span><select class="select" id="plan-color">${PLAN_COLORS.map((color) => `<option value="${color}" ${draft.color === color ? 'selected' : ''}>${color[0].toUpperCase() + color.slice(1)}</option>`).join('')}</select></label>
        <label class="field"><span>MET intensity</span><input class="input" id="plan-met" type="number" min="1" max="15" step="0.5" value="${draft.met}" /></label>
        <label class="field" style="grid-column:span 2"><span>Description</span><textarea class="input" id="plan-desc" rows="2" maxlength="240">${esc(draft.description)}</textarea></label>
      </div>
      <div>
        <div class="section-head" style="margin:4px 0 10px"><h3>Exercises</h3><span class="chip" id="plan-row-count">${draft.exercises.length} moves</span></div>
        <div id="plan-rows">${draft.exercises.map(rowHtml).join('')}</div>
        <button class="btn btn-sm" data-action="plan-add-row" type="button">${icon('plus')} Add exercise</button>
      </div>`,
    actions: `<button class="btn" data-action="close-modal" type="button">Cancel</button>
      <button class="btn btn-primary" data-action="save-plan" data-id="${esc(draft.id || '')}" type="button">${icon('check')} Save plan</button>`,
    onMount: (card) => {
      const updateCount = () => {
        const count = $$('[data-plan-row]', card).length;
        const el = $('#plan-row-count', card);
        if (el) el.textContent = `${count} move${count === 1 ? '' : 's'}`;
      };
      card.addEventListener('click', (event) => {
        const add = event.target.closest('[data-action="plan-add-row"]');
        if (add) {
          event.preventDefault();
          const rows = $('#plan-rows', card);
          rows.insertAdjacentHTML('beforeend', rowHtml({ name: 'New exercise', mode: 'time', workSec: 40, reps: 10, restSec: 15, cue: '' }));
          updateCount();
          rows.lastElementChild?.querySelector('input')?.focus();
          return;
        }
        const remove = event.target.closest('[data-action="plan-row-remove"]');
        if (remove) {
          event.preventDefault();
          const rows = $$('[data-plan-row]', card);
          if (rows.length <= 1) {
            toast('Keep at least one exercise in the plan.', 'warn');
            return;
          }
          remove.closest('[data-plan-row]')?.remove();
          updateCount();
          return;
        }
        const up = event.target.closest('[data-action="plan-row-up"]');
        if (up) {
          event.preventDefault();
          const row = up.closest('[data-plan-row]');
          const prev = row?.previousElementSibling;
          if (row && prev) row.parentElement.insertBefore(row, prev);
        }
      });
    },
  });
}

/* ============================== Music ============================== */

function renderMusic() {
  ensureTimerView();
  const track = music.currentTrack;
  const duration = music.duration || 0;
  const tracks = music.tracks;
  const trackRows = tracks.map((item, index) => `<div class="track-row ${item.id === music.currentId ? 'playing' : ''}" data-action="music-play" data-id="${esc(item.id)}">
      <span class="track-num">${item.id === music.currentId ? icon('volume') : index + 1}</span>
      <div class="track-main"><strong>${esc(item.name)}</strong><span>${item.type?.replace('audio/', '').toUpperCase() || 'AUDIO'}${item.duration ? ` â€¢ ${fmtDuration(item.duration)}` : ''}</span></div>
      <span class="track-duration">${fmtNumber((item.size || 0) / 1048576, 1)} MB</span>
      <button class="icon-btn ghost small track-remove" data-action="music-remove" data-id="${esc(item.id)}" aria-label="Remove track" type="button">${icon('trash')}</button>
    </div>`).join('');

  app.afterRender.push(() => {
    updateMusicProgress();
    const seek = $('#music-seek');
    if (seek) seek.disabled = !duration;
    const card = $('#music-player-card');
    if (card) card.classList.toggle('playing', music.playing);
    const estimate = $('#music-storage');
    if (estimate) {
      import('./music.js').then(({ estimateMusicStorage }) => estimateMusicStorage()).then((result) => {
        if (!result) { estimate.textContent = 'Browser storage in use'; return; }
        estimate.textContent = `${fmtNumber(result.usage / 1048576, 1)} MB used â€¢ ${fmtNumber(result.quota / 1048576, 0)} MB available`;
      }).catch(() => {});
    }
    const cadence = $('#cadence-number');
    if (cadence) cadence.textContent = app.metronome.bpm;
  });

  return `${viewHead('Soundtrack', 'Music player', 'Load your own audio files. They stay in this browser and play through the mini player.', `<button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Hear mode</button>`)}
    <div class="music-layout">
      <section class="card player-card" id="music-player-card" style="position:relative">
        <div class="np-art"><div class="eq"><span></span><span></span><span></span><span></span><span></span></div></div>
        <div>
          <div class="np-title" id="np-title">${esc(track?.name || 'No track selected')}</div>
          <div class="np-artist" id="np-artist">${tracks.length ? `${tracks.length} tracks in your library` : 'Import music to get started'}</div>
        </div>
        <div class="seek-wrap">
          <input class="range" id="music-seek" type="range" min="0" max="1000" value="0" aria-label="Seek track" disabled />
          <div class="seek-times"><span id="music-current">0:00</span><span id="music-duration">${fmtDuration(duration)}</span></div>
        </div>
        <div class="np-controls">
          <button class="icon-btn ghost" data-action="music-shuffle" aria-label="Toggle shuffle" type="button" style="color:${music.shuffle ? 'var(--accent)' : ''}">${icon('shuffle')}</button>
          <button class="icon-btn" data-action="music-prev" aria-label="Previous track" type="button">${icon('skip-back')}</button>
          <button class="icon-btn main-play" data-action="music-toggle" aria-label="Play or pause" type="button">${icon(music.playing ? 'pause' : 'play')}</button>
          <button class="icon-btn" data-action="music-next" aria-label="Next track" type="button">${icon('skip-forward')}</button>
          <button class="icon-btn ghost" data-action="music-repeat" aria-label="Cycle repeat" type="button" style="color:${music.repeat !== 'off' ? 'var(--accent)' : ''}">${icon('repeat')}</button>
        </div>
        <div class="volume-row">
          ${icon('volume')}
          <input class="range" id="music-volume" type="range" min="0" max="100" value="${Math.round((music.audio.volume || 0.8) * 100)}" aria-label="Music volume" />
          <span class="chip" id="music-repeat-state">${music.repeat === 'off' ? 'No repeat' : music.repeat === 'all' ? 'Repeat all' : 'Repeat one'}</span>
        </div>
      </section>

      <section class="card playlist-card">
        <div class="playlist-head">
          <div><span class="card-kicker">Library</span><h3 style="margin-top:3px">${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}</h3></div>
          <div style="display:flex;gap:7px;flex-wrap:wrap">
            <label class="btn btn-primary btn-sm" style="cursor:pointer">${icon('plus')} Add music<input id="music-file-input" type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.opus" multiple hidden /></label>
            ${tracks.length ? `<button class="btn btn-sm" data-action="music-clear" type="button">${icon('trash')} Clear</button>` : ''}
          </div>
        </div>
        <div class="playlist" id="music-playlist">${trackRows || `<div class="empty-state">${icon('music')}<strong>Your playlist is empty</strong><p>Add MP3, M4A, WAV, OGG or FLAC files up to 150 MB each. Files never leave your device.</p></div>`}</div>
      </section>
    </div>

    <div class="music-tools">
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Run cadence</span><h3 style="margin-top:3px">Metronome</h3></div><span class="chip ${app.metronome.running ? 'accent' : ''}" id="cadence-state">${app.metronome.running ? 'Ticking' : 'Off'}</span></div>
        <div class="cadence-display">
          <div class="cadence-number"><span id="cadence-number">${app.metronome.bpm}</span><small> BPM</small></div>
          <span class="cadence-pulse" id="cadence-pulse">${icon('activity')}</span>
        </div>
        <div class="field-grid">
          <label class="field"><span>Tempo</span><input class="input" id="cadence-bpm" type="number" min="60" max="220" step="1" value="${app.metronome.bpm}" /></label>
          <label class="field"><span>Quick set</span><div class="quick-add-row"><button class="chip-btn" data-action="cadence-bpm" data-bpm="140" type="button">140</button><button class="chip-btn" data-action="cadence-bpm" data-bpm="160" type="button">160</button><button class="chip-btn" data-action="cadence-bpm" data-bpm="180" type="button">180</button></div></label>
        </div>
        <div class="gps-actions" style="margin-top:12px">
          <button class="btn ${app.metronome.running ? 'btn-danger' : 'btn-primary'} btn-sm" data-action="cadence-toggle" type="button">${icon(app.metronome.running ? 'stop' : 'play')} ${app.metronome.running ? 'Stop metronome' : 'Start metronome'}</button>
        </div>
        <p class="hr-hint">A steady 160â€“180 BPM cadence supports efficient running. Keep the volume low enough to hear traffic.</p>
      </section>
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Phone music</span><h3 style="margin-top:3px">iPhone now playing</h3></div><span class="chip">${icon('info')} iOS limit</span></div>
        <p class="hr-hint" style="margin-top:0">iPhone does not allow web/PWA apps to read or control music playing in Spotify/Apple Music. Start your music in the phone app, then control it from Control Center/lock screen while using Pulse.</p>
        <div class="settings-actions" style="margin-top:12px">
          <button class="btn btn-sm" data-action="music-open-system" data-app="apple" type="button">${icon('music')} Apple Music</button>
          <button class="btn btn-sm" data-action="music-open-system" data-app="spotify" type="button">${icon('music')} Spotify</button>
        </div>
      </section>
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Local storage</span><h3 style="margin-top:3px">Music library</h3></div><span class="chip">${icon('download')} On device</span></div>
        <div class="inline-stats">
          <div class="inline-stat"><span>Tracks</span><strong>${tracks.length}</strong></div>
          <div class="inline-stat"><span>Total size</span><strong>${fmtNumber(tracks.reduce((sum, t) => sum + (t.size || 0), 0) / 1048576, 1)} <small>MB</small></strong></div>
          <div class="inline-stat"><span>Repeat</span><strong style="font-size:13px">${music.repeat}</strong></div>
        </div>
        <p class="hr-hint" id="music-storage" style="margin-top:14px">Checking storageâ€¦</p>
        <div class="notice" style="margin-top:10px">${icon('headphones')}<div>Audio is stored in IndexedDB on this device. Clearing browser data removes your library, so keep the original files.</div></div>
        <div class="gps-actions" style="margin-top:12px">
          <button class="btn btn-sm" data-action="music-add-demo" type="button">${icon('info')} How it works</button>
          <button class="btn btn-sm" data-action="goto-timer" type="button">${icon('timer')} Workout timer</button>
        </div>
      </section>
    </div>`;
}

/* ============================== Nutrition ============================== */

function renderNutrition() {
  const m = store.metrics();
  const goals = store.goals;
  const meals = m.meals;
  const proteinGoal = Math.round((goals.intake * 0.25) / 4);
  const carbGoal = Math.round((goals.intake * 0.45) / 4);
  const fatGoal = Math.round((goals.intake * 0.3) / 9);
  const glasses = clamp(Math.ceil(m.waterMl / 250), 0, 10);
  const macros = [
    ['Protein', m.intake.protein, proteinGoal, 'var(--accent)'],
    ['Carbs', m.intake.carbs, carbGoal, 'var(--cyan)'],
    ['Fat', m.intake.fat, fatGoal, 'var(--orange)'],
  ];

  const mealRows = meals.length
    ? meals.map((meal) => `<div class="meal-row">
        <span class="meal-dot" style="--meal:var(--${['lime', 'cyan', 'orange', 'violet', 'red'][Math.floor(meal.kcal) % 5]})"></span>
        <div class="meal-main"><strong>${esc(meal.name)}</strong><span>${fmtClock(new Date(meal.at))} â€¢ P ${fmtNumber(meal.protein, 0)}g C ${fmtNumber(meal.carbs, 0)}g F ${fmtNumber(meal.fat, 0)}g</span></div>
        <span class="meal-kcal">${fmtInt(meal.kcal)}</span>
        <button class="icon-btn ghost small" data-action="remove-meal" data-id="${esc(meal.id)}" aria-label="Remove meal" type="button">${icon('x')}</button>
      </div>`).join('')
    : `<div class="empty-state">${icon('leaf')}<strong>No meals logged</strong><p>Tap a preset or add a custom meal to fill your budget.</p></div>`;

  return `${viewHead('Fuel', 'Nutrition', 'Calories, macros and hydration â€” simple inputs, useful feedback.', `<button class="btn btn-sm" data-action="add-water" data-amount="500" type="button">${icon('droplet')} +500 ml</button><button class="btn btn-primary btn-sm" data-action="open-meal" type="button">${icon('plus')} Add meal</button>`)}
    <div class="nutrition-grid">
      <section class="card budget-card">
        <div class="chart-head"><div><span class="card-kicker">Energy budget</span><h3 style="margin-top:3px">Today's intake</h3></div><span class="chip">${fmtInt(m.intake.kcal)} / ${fmtInt(goals.intake)} kcal</span></div>
        <div class="budget-top">
          <div class="budget-ring">${ringBlock(m.intake.kcal, goals.intake, 'var(--cyan)', fmtInt(Math.max(0, goals.intake - m.intake.kcal)), 'left', 'Budget')}</div>
          <div class="budget-copy">
            <h3 style="font-size:var(--text)">${m.intake.kcal > goals.intake ? 'Over budget' : 'On track'}</h3>
            <p>${fmtInt(m.intake.kcal)} kcal eaten, ${fmtInt(m.burned)} burned. ${m.net > 0 ? `Net +${fmtInt(m.net)}` : `Net ${fmtInt(Math.abs(m.net))} deficit`} kcal today.</p>
            <div class="budget-stats">
              <div class="budget-stat"><span>Eaten</span><strong>${fmtInt(m.intake.kcal)}</strong></div>
              <div class="budget-stat"><span>Burned</span><strong>${fmtInt(m.burned)}</strong></div>
              <div class="budget-stat"><span>Goal</span><strong>${fmtInt(goals.intake)}</strong></div>
            </div>
          </div>
        </div>
        <div class="macro-list">
          ${macros.map(([label, value, goal, color]) => {
            const pct = goal ? clamp((value / goal) * 100, 0, 100) : 0;
            return `<div class="macro-row"><span class="name">${label}</span><span class="macro-bar"><i style="width:${pct}%;--macro:${color}"></i></span><span class="value"><strong>${fmtNumber(value, 0)}</strong> / ${goal} g</span></div>`;
          }).join('')}
        </div>
      </section>

      <section class="card water-card">
        <div class="chart-head"><div><span class="card-kicker">Hydration</span><h3 style="margin-top:3px">Water</h3></div><span class="chip">${icon('droplet')} ${pctText(m.waterMl, goals.waterMl)}</span></div>
        <div class="water-numbers"><strong>${fmtNumber(m.waterMl / 1000, 2)}</strong><span>L of ${fmtNumber(goals.waterMl / 1000, 1)} L</span></div>
        <div class="water-glasses">${Array.from({ length: 10 }, (_, i) => `<span class="glass"><i style="height:${i < glasses ? '100%' : '0%'}"></i></span>`).join('')}</div>
        <div class="quick-add-row">
          <button class="btn btn-sm" data-action="add-water" data-amount="250" type="button">+250</button>
          <button class="btn btn-sm" data-action="add-water" data-amount="500" type="button">+500</button>
          <button class="btn btn-sm btn-ghost" data-action="add-water" data-amount="-250" type="button">âˆ’250</button>
        </div>
        <p class="hr-hint">Aim to sip regularly through the day. Adjust the goal in Settings.</p>
      </section>
    </div>

    <div class="today-grid">
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Meals</span><h3 style="margin-top:3px">Food log</h3></div><span class="chip">${meals.length} entries</span></div>
        <div class="meal-list">${mealRows}</div>
      </section>
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Fast entry</span><h3 style="margin-top:3px">Quick presets</h3></div></div>
        <div class="meal-presets">
          ${MEAL_PRESETS.map((meal) => `<button class="meal-preset" data-action="add-meal-preset" data-name="${esc(meal.name)}" type="button"><strong>${esc(meal.name)}</strong><span>${meal.kcal} kcal â€¢ P${meal.protein} C${meal.carbs} F${meal.fat}</span></button>`).join('')}
        </div>
      </section>
    </div>

    <div class="sleep-weight-grid">
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Recovery</span><h3 style="margin-top:3px">Sleep</h3></div><span class="chip">${fmtNumber(m.sleepH, 1)} h</span></div>
        <div class="inline-stats">
          <div class="inline-stat"><span>Logged</span><strong>${fmtNumber(m.sleepH, 1)} <small>h</small></strong></div>
          <div class="inline-stat"><span>Goal</span><strong>${goals.sleepH} <small>h</small></strong></div>
          <div class="inline-stat"><span>Status</span><strong style="font-size:13px">${m.sleepH >= goals.sleepH ? 'Rested' : 'Catch up'}</strong></div>
        </div>
        <div class="gps-actions" style="margin-top:14px"><button class="btn btn-sm" data-action="log-sleep" type="button">${icon('moon')} Log sleep</button></div>
      </section>
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Body</span><h3 style="margin-top:3px">Weight</h3></div><span class="chip">${fmtNumber(weightValue(store.lastWeight()), 1)} ${weightUnit()}</span></div>
        <div class="inline-stats">
          <div class="inline-stat"><span>Latest</span><strong>${fmtNumber(weightValue(store.lastWeight()), 1)} <small>${weightUnit()}</small></strong></div>
          <div class="inline-stat"><span>Change</span><strong>${fmtNumber(weightValue((store.weightSeries(30).at(-1)?.value || store.lastWeight()) - (store.weightSeries(30)[0]?.value || store.lastWeight())), 1)} <small>${weightUnit()}</small></strong></div>
          <div class="inline-stat"><span>Entries</span><strong>${store.weightSeries(90).length}</strong></div>
        </div>
        <div class="gps-actions" style="margin-top:14px"><button class="btn btn-sm" data-action="log-weight" type="button">${icon('target')} Log weight</button></div>
      </section>
    </div>`;
}

/* ============================== Statistics ============================== */

function renderStats() {
  const period = app.statsPeriod || 7;
  const series = store.series(period);
  const pr = store.personalRecords();
  const history = store.workoutHistory(40);
  const totalSteps = series.reduce((sum, item) => sum + item.metrics.steps, 0);
  const totalBurned = series.reduce((sum, item) => sum + item.metrics.burned, 0);
  const totalActive = series.reduce((sum, item) => sum + item.metrics.activeMin, 0);
  const totalWorkouts = series.reduce((sum, item) => sum + item.metrics.workouts.length, 0);
  const avgSteps = Math.round(totalSteps / Math.max(1, series.length));
  const weight = store.weightSeries(30);
  const weights = weight.length ? weight : store.weightSeries(90);

  const heatDays = [];
  for (let i = 29; i >= 0; i--) {
    const date = addDays(new Date(), -i);
    const key = dateKey(date);
    const metrics = store.metrics(key);
    const ratio = metrics.steps / Math.max(1, store.goals.steps);
    const level = ratio >= 1 ? 4 : ratio >= 0.75 ? 3 : ratio >= 0.5 ? 2 : ratio >= 0.25 ? 1 : 0;
    heatDays.push(`<span class="heat-cell ${key === dateKey() ? 'today' : ''}" data-level="${level}" title="${shortDate(date)}: ${fmtInt(metrics.steps)} steps"></span>`);
  }

  const historyRows = history.length
    ? history.map((workout) => `<div class="history-row">
        <span class="history-date">${relativeDay(workout.dateKey)}</span>
        <div class="history-main"><strong>${esc(workout.name)}</strong><span>${fmtClock(new Date(workout.at))} â€¢ ${workout.type === 'run' ? 'GPS run' : 'Workout'}</span></div>
        <div class="history-stats">
          <div><strong>${fmtInt(workout.calories)}</strong><span>kcal</span></div>
          <div><strong>${fmtLongDuration(workout.durationSec)}</strong><span>time</span></div>
          <button class="icon-btn ghost small" data-action="delete-workout" data-id="${esc(workout.id)}" aria-label="Delete workout" type="button">${icon('trash')}</button>
        </div>
      </div>`).join('')
    : `<div class="empty-state">${icon('chart')}<strong>No history yet</strong><p>Complete a workout or log a GPS run and it will appear here.</p><button class="btn btn-sm btn-primary" data-action="goto-plans" type="button">Start a plan</button></div>`;

  app.afterRender.push(() => {
    const stepsCanvas = $('#stats-steps');
    if (stepsCanvas) drawBarChart(stepsCanvas, series.map((i) => i.metrics.steps), series.map((i) => shortDate(i.date)), { goal: store.goals.steps });
    const calCanvas = $('#stats-calories');
    if (calCanvas) drawBarChart(calCanvas, series.map((i) => i.metrics.burned), series.map((i) => shortDate(i.date)), { goal: store.goals.burn, color: getComputedStyle(document.documentElement).getPropertyValue('--orange').trim() || '#ff9f43' });
    const weightCanvas = $('#stats-weight');
    if (weightCanvas) drawLineChart(weightCanvas, weights.map((item) => ({ value: item.value })), [weights[0] ? shortDate(weights[0].date) : '', weights.at(-1) ? shortDate(weights.at(-1).date) : ''], { valueFormatter: (v) => `${fmtNumber(weightValue(v), 1)} ${weightUnit()}` });
  });

  return `${viewHead('Progress', 'Statistics', 'Patterns over time, personal records and every session you have logged.', `<div class="stats-period" role="tablist" aria-label="Statistics period">${[7, 14, 30].map((days) => `<button class="${period === days ? 'active' : ''}" data-action="stats-period" data-days="${days}" type="button">${days}d</button>`).join('')}</div>`)}
    <div class="summary-grid">
      <div class="summary-tile"><span>Average steps</span><strong>${fmtInt(avgSteps)}</strong><small>per day over ${period} days</small></div>
      <div class="summary-tile"><span>Workouts</span><strong>${totalWorkouts}</strong><small>${fmtInt(totalActive)} active minutes</small></div>
      <div class="summary-tile"><span>Calories burned</span><strong>${fmtInt(totalBurned)}</strong><small>including step energy</small></div>
      <div class="summary-tile"><span>Total steps</span><strong>${fmtInt(totalSteps)}</strong><small>${fmtNumber(totalSteps / 1000, 1)}k steps</small></div>
    </div>

    <div class="stats-chart-grid">
      <section class="card chart-card"><div class="chart-head"><div><span class="card-kicker">Daily</span><h3 style="margin-top:3px">Steps</h3></div><div class="legend"><span class="legend-dot"></span> Goal ${fmtInt(store.goals.steps)}</div></div><div class="chart-wrap"><canvas id="stats-steps" aria-label="Steps bar chart"></canvas></div></section>
      <section class="card chart-card"><div class="chart-head"><div><span class="card-kicker">Daily</span><h3 style="margin-top:3px">Calories burned</h3></div><div class="legend"><span class="legend-dot" style="background:var(--orange)"></span> Goal ${fmtInt(store.goals.burn)}</div></div><div class="chart-wrap"><canvas id="stats-calories" aria-label="Calories bar chart"></canvas></div></section>
    </div>

    <section class="card chart-card">
      <div class="chart-head"><div><span class="card-kicker">Body trend</span><h3 style="margin-top:3px">Weight over 30 days</h3></div><span class="chip">${weights.length} entries</span></div>
      <div class="chart-wrap"><canvas id="stats-weight" aria-label="Weight line chart"></canvas></div>
    </section>

    <div class="today-grid">
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Consistency</span><h3 style="margin-top:3px">Last 30 days</h3></div><span class="chip">${store.streak()} day streak</span></div>
        <div class="heatmap">${heatDays.join('')}</div>
        <div class="heat-legend"><span>Less</span>${[0, 1, 2, 3, 4].map((level) => `<i class="heat-cell" data-level="${level}" style="width:11px;height:11px"></i>`).join('')}<span>More</span></div>
      </section>
      <section class="card">
        <div class="chart-head"><div><span class="card-kicker">Best efforts</span><h3 style="margin-top:3px">Personal records</h3></div><span class="chip">${icon('trophy')} All time</span></div>
        <div class="pr-grid" style="grid-template-columns:1fr">
          <div class="pr-card"><span class="pr-icon">${icon('footsteps')}</span><div><span>Most steps</span><strong>${fmtInt(pr.bestSteps.value)}</strong><small>${pr.bestSteps.key ? relativeDay(pr.bestSteps.key) : 'No data yet'}</small></div></div>
          <div class="pr-card"><span class="pr-icon">${icon('clock')}</span><div><span>Longest workout</span><strong>${fmtLongDuration(pr.longestWorkout.value)}</strong><small>${esc(pr.longestWorkout.name || 'No workouts yet')}</small></div></div>
          <div class="pr-card"><span class="pr-icon">${icon('flame')}</span><div><span>Most calories</span><strong>${fmtInt(pr.mostCalories.value)} kcal</strong><small>${pr.mostCalories.key ? relativeDay(pr.mostCalories.key) : 'No data yet'}</small></div></div>
          <div class="pr-card"><span class="pr-icon">${icon('dumbbell')}</span><div><span>Lifetime sessions</span><strong>${pr.totalWorkouts}</strong><small>${fmtInt(pr.totalMinutes)} training minutes</small></div></div>
        </div>
      </section>
    </div>

    <section class="card">
      <div class="section-head" style="margin-top:0"><h2>Workout history</h2><span class="chip">${history.length} shown</span></div>
      <div class="history-list">${historyRows}</div>
    </section>`;
}

/* ============================== Settings ============================== */

function switchRow({ setting, label, description, checked }) {
  return `<div class="setting-row">
    <div class="setting-copy"><strong>${esc(label)}</strong><span>${esc(description)}</span></div>
    <label class="switch"><input type="checkbox" data-setting="${setting}" ${checked ? 'checked' : ''} /><span></span></label>
  </div>`;
}

function renderSettings() {
  const profile = store.profile;
  const goals = store.goals;
  const settings = store.settings;
  const notificationPermission = 'Notification' in window ? Notification.permission : 'unsupported';
  const installButton = app.installPrompt
    ? `<button class="btn btn-primary btn-sm" data-action="install-app" type="button">${icon('download')} Install app</button>`
    : `<span class="chip">Open browser menu to install</span>`;

  app.afterRender.push(() => {
    const rate = $('#voice-rate');
    if (rate) rate.value = String(settings.voiceRate || 1);
    const rateLabel = $('#voice-rate-value');
    if (rateLabel) rateLabel.textContent = `${fmtNumber(settings.voiceRate || 1, 1)}x`;
  });

  return `${viewHead('Preferences', 'Settings', 'Tune your profile, goals, sound and data â€” everything is stored locally in this browser.', `<button class="btn btn-sm" data-action="export-data" type="button">${icon('download')} Export</button><button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Hear mode</button>`)}
    <div class="settings-grid">
      <section class="card setting-card">
        <h3>${icon('target')} Profile</h3>
        <form data-form="profile-form" style="display:flex;flex-direction:column;gap:12px">
          <label class="field"><span>Display name</span><input class="input" name="name" type="text" maxlength="40" value="${esc(profile.name)}" placeholder="Your name" /></label>
          <div class="field-grid">
            <label class="field"><span>Age</span><input class="input" name="age" type="number" min="10" max="100" value="${profile.age}" /></label>
            <label class="field"><span>Sex</span><select class="select" name="sex"><option value="unspecified" ${profile.sex === 'unspecified' ? 'selected' : ''}>Not specified</option><option value="female" ${profile.sex === 'female' ? 'selected' : ''}>Female</option><option value="male" ${profile.sex === 'male' ? 'selected' : ''}>Male</option></select></label>
            <label class="field"><span>Height (${heightUnit()})</span><input class="input" name="height" type="number" min="${useImperial() ? 39 : 100}" max="${useImperial() ? 91 : 230}" step="0.1" value="${Math.round(heightValue(profile.heightCm) * 10) / 10}" /></label>
            <label class="field"><span>Weight (${weightUnit()})</span><input class="input" name="weight" type="number" min="${useImperial() ? 44 : 20}" max="${useImperial() ? 880 : 400}" step="0.1" value="${Math.round(weightValue(profile.weightKg) * 10) / 10}" /></label>
            <label class="field" style="grid-column:span 2"><span>Units</span><select class="select" name="units"><option value="metric" ${profile.units === 'metric' ? 'selected' : ''}>Metric (kg, km)</option><option value="imperial" ${profile.units === 'imperial' ? 'selected' : ''}>Imperial (lb, mi)</option></select></label>
          </div>
          <button class="btn btn-primary btn-sm" type="submit">${icon('check')} Save profile</button>
        </form>
      </section>

      <section class="card setting-card">
        <h3>${icon('activity')} Daily goals</h3>
        <form data-form="goals-form" style="display:flex;flex-direction:column;gap:12px">
          <div class="field-grid">
            <label class="field"><span>Steps</span><input class="input" name="steps" type="number" min="1000" max="50000" step="500" value="${goals.steps}" /></label>
            <label class="field"><span>Burn (kcal)</span><input class="input" name="burn" type="number" min="100" max="3000" step="50" value="${goals.burn}" /></label>
            <label class="field"><span>Intake (kcal)</span><input class="input" name="intake" type="number" min="800" max="6000" step="50" value="${goals.intake}" /></label>
            <label class="field"><span>Water (ml)</span><input class="input" name="waterMl" type="number" min="500" max="8000" step="250" value="${goals.waterMl}" /></label>
            <label class="field"><span>Sleep (h)</span><input class="input" name="sleepH" type="number" min="4" max="12" step="0.5" value="${goals.sleepH}" /></label>
            <label class="field"><span>Active (min)</span><input class="input" name="activeMin" type="number" min="10" max="300" step="5" value="${goals.activeMin}" /></label>
          </div>
          <button class="btn btn-primary btn-sm" type="submit">${icon('check')} Save goals</button>
        </form>
      </section>

      <section class="card setting-card">
        <h3>${icon('sun')} Appearance & voice</h3>
        <div class="setting-row">
          <div class="setting-copy"><strong>Theme</strong><span>Switch between dark and light.</span></div>
          <div class="theme-toggle">
            <button class="${settings.theme !== 'light' ? 'active' : ''}" data-action="theme-set" data-theme="dark" type="button">${icon('moon')} Dark</button>
            <button class="${settings.theme === 'light' ? 'active' : ''}" data-action="theme-set" data-theme="light" type="button">${icon('sun')} Light</button>
          </div>
        </div>
        <div class="setting-row">
          <div class="setting-copy"><strong>Accent color</strong><span>Changes highlights across the app.</span></div>
          <div class="accent-swatches">
            ${['lime', 'cyan', 'orange', 'violet', 'red'].map((accent) => `<button class="accent-swatch ${accent} ${settings.accent === accent ? 'active' : ''}" data-action="accent-set" data-accent="${accent}" aria-label="${accent} accent" type="button"></button>`).join('')}
          </div>
        </div>
        ${switchRow({ setting: 'voiceEnabled', label: 'Voice coach', description: 'Speak cues during workouts and hear mode.', checked: settings.voiceEnabled })}
        <div class="setting-row">
          <div class="setting-copy"><strong>Voice speed</strong><span>Current <b id="voice-rate-value">${fmtNumber(settings.voiceRate || 1, 1)}x</b></span></div>
          <div style="display:flex;align-items:center;gap:8px;width:150px"><input class="range" id="voice-rate" type="range" min="0.6" max="1.6" step="0.1" value="${settings.voiceRate || 1}" /></div>
        </div>
        <div class="settings-actions">
          <button class="btn btn-sm" data-action="voice-test" type="button">${icon('volume')} Test voice</button>
          <button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Open hear mode</button>
        </div>
      </section>

      <section class="card setting-card">
        <h3>${icon('timer')} Training & alerts</h3>
        ${switchRow({ setting: 'soundEnabled', label: 'Sounds', description: 'Timer beeps, workout cues and metronome.', checked: settings.soundEnabled })}
        ${switchRow({ setting: 'wakeLock', label: 'Keep screen awake', description: 'Request a wake lock during active sessions.', checked: settings.wakeLock })}
        ${switchRow({ setting: 'notifications', label: 'Daily reminder', description: 'A gentle nudge if you are behind your step goal.', checked: settings.notifications })}
        <div class="setting-row">
          <div class="setting-copy"><strong>Reminder time</strong><span>Checked while the app is open.</span></div>
          <input class="input sm" data-setting-input="reminderTime" type="time" value="${settings.reminderTime}" style="width:120px" />
        </div>
        <div class="setting-row">
          <div class="setting-copy"><strong>Metronome default</strong><span>Cadence tempo for the music tools.</span></div>
          <input class="input sm" data-setting-input="metronomeBpm" type="number" min="60" max="220" value="${settings.metronomeBpm}" style="width:90px" />
        </div>
        <div class="setting-row">
          <div class="setting-copy"><strong>Notification permission</strong><span>Browser status: ${notificationPermission}</span></div>
          ${notificationPermission === 'granted' ? `<span class="chip accent">Allowed</span>` : `<button class="btn btn-sm" data-action="request-notifications" type="button">Enable</button>`}
        </div>
      </section>

      <section class="card setting-card">
        <h3>${icon('download')} Your data</h3>
        <p class="data-note">Pulse stores everything on this device. Export a JSON backup before clearing browser data or switching devices.</p>
        <div class="field-grid">
          <div class="inline-stat"><span>Days tracked</span><strong>${Object.keys(store.state.days).length}</strong></div>
          <div class="inline-stat"><span>Workouts</span><strong>${store.personalRecords().totalWorkouts}</strong></div>
          <div class="inline-stat"><span>Plans</span><strong>${store.plans.length}</strong></div>
          <div class="inline-stat"><span>Music tracks</span><strong>${music.tracks.length}</strong></div>
        </div>
        <div class="settings-actions">
          <button class="btn btn-sm btn-primary" data-action="export-data" type="button">${icon('download')} Export JSON</button>
          <label class="btn btn-sm" style="cursor:pointer">${icon('upload')} Import<input id="settings-import" type="file" accept="application/json,.json" hidden /></label>
          <button class="btn btn-sm" data-action="fill-demo" type="button">${icon('info')} Demo data</button>
          <button class="btn btn-sm" data-action="restore-presets" type="button">${icon('refresh')} Restore plans</button>
          <button class="btn btn-sm btn-danger" data-action="reset-data" type="button">${icon('trash')} Reset</button>
        </div>
        <p class="data-note">Import accepts a Pulse export or a raw saved state object. Nothing is uploaded anywhere.</p>
      </section>

      <section class="card setting-card">
        <h3>${icon('info')} About Pulse</h3>
        <div class="about-links">
          <div class="about-row"><span>Version</span><strong>1.0.0</strong></div>
          <div class="about-row"><span>Storage</span><strong>Local browser</strong></div>
          <div class="about-row"><span>Built with</span><strong>Vanilla JS & Web APIs</strong></div>
          <div class="about-row"><span>Privacy</span><strong>No accounts, no uploads</strong></div>
          <div class="about-row"><span>Install</span><strong>${installButton}</strong></div>
        </div>
        <div class="notice">${icon('headphones')}<div>Hear mode uses your device voice. Speech recognition requires Chrome or Edge and microphone permission.</div></div>
        <div class="settings-actions">
          <button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Try hear mode</button>
          <button class="btn btn-sm" data-action="open-more" type="button">${icon('grid')} More tools</button>
        </div>
      </section>
    </div>`;
}

/* ============================== Workout session ============================== */

function syncBodyLock() {
  document.body.classList.toggle('modal-open', !!document.querySelector('.modal, .hear-overlay, .session-overlay'));
}

function startPlanWorkout(planId) {
  const plan = store.plans.find((p) => p.id === planId) || store.activePlan;
  if (!plan) {
    toast('No plan available. Create one first.', 'warn');
    return;
  }
  if (app.session?.timer?.running) {
    toast('A workout is already running. Finish or stop it first.', 'warn');
    return;
  }
  closeModal(true);
  const segments = buildPlanSegments(plan, { prepare: 5 });
  if (!segments.length) {
    toast('This plan has no exercises yet.', 'warn');
    return;
  }
  const totalSec = segments.reduce((sum, seg) => sum + seg.seconds, 0);
  app.session = { plan, timer: null, totalSec, startedAt: Date.now(), finished: false };
  overlayRoot.innerHTML = `<div class="session-overlay" id="session-overlay">
    <div class="session-shell">
      <div class="session-top">
        <div class="session-title-wrap">
          <span class="session-eyebrow">Live workout</span>
          <div class="session-title">${esc(plan.name)}</div>
        </div>
        <button class="icon-btn" data-action="session-stop" aria-label="End workout" type="button">${icon('x')}</button>
      </div>
      <div class="session-main">
        <div class="session-orb" id="session-orb">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle class="session-ring-bg" cx="50" cy="50" r="46"></circle>
            <circle class="session-ring-fg" id="session-ring" cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset="289"></circle>
          </svg>
          <div class="session-time" id="session-time">0:00</div>
        </div>
        <div class="session-phase">
          <span class="timer-round-label prepare" id="session-phase-label">Get ready</span>
          <small id="session-phase-sub">First up</small>
        </div>
        <div class="session-exercise" id="session-exercise">${esc(plan.exercises[0]?.name || '')}</div>
        <p class="session-note" id="session-note">Listen for the cues. The timer keeps pace for you.</p>
        <div class="session-progress">
          <div class="session-progress-track"><i id="session-progress-fill" style="width:0%"></i></div>
          <div class="session-progress-label"><span id="session-progress-text">0% complete</span><span id="session-upnext-label">Next: ${esc(plan.exercises[0]?.name || '')}</span></div>
        </div>
        <div class="session-stats">
          <div class="session-stat"><span>Elapsed</span><strong id="session-elapsed">0:00</strong></div>
          <div class="session-stat"><span>Calories</span><strong id="session-cals">0 <small>kcal</small></strong></div>
          <div class="session-stat"><span>Exercise</span><strong id="session-index">1 / ${plan.exercises.length}</strong></div>
        </div>
      </div>
      <div class="session-controls">
        <button class="icon-btn" data-action="session-back" aria-label="Previous exercise" type="button">${icon('skip-back')}</button>
        <button class="icon-btn main-play" data-action="session-pause" aria-label="Pause workout" type="button" id="session-play">${icon('pause')}</button>
        <button class="icon-btn" data-action="session-skip" aria-label="Skip exercise" type="button">${icon('skip-forward')}</button>
      </div>
      <div class="session-upnext">${icon('headphones')} Voice coach active â€” <strong>${store.settings.voiceEnabled ? 'cues on' : 'captions only'}</strong></div>
      <div class="session-footer">
        <button class="btn btn-sm btn-ghost" data-action="session-stop" type="button">${icon('stop')} End workout</button>
        <button class="btn btn-sm" data-action="open-hear" type="button">${icon('headphones')} Hear commands</button>
      </div>
    </div>
  </div>`;
  syncBodyLock();
  if (store.settings.wakeLock) wakeLock.request();
  if (store.settings.soundEnabled) sound.unlock();

  const timer = new SequenceTimer({
    segments,
    onUpdate: (state) => updateSessionUI(state),
    onSegment: (segment) => {
      if (store.settings.soundEnabled) {
        if (segment.type === 'rest') sound.rest();
        else sound.go();
      }
      vibrate(segment.type === 'work' ? 60 : 30);
      const cue = segment.meta?.exercise?.cue || '';
      if (segment.type === 'prepare') {
        speech.speak(`Get ready. First up, ${segment.sublabel?.replace('First up: ', '') || 'your first move'}.`);
      } else if (segment.type === 'work') {
        speech.speak(`${segment.label}. ${cue || segment.sublabel || ''}`.trim());
      } else if (segment.type === 'rest') {
        speech.speak(`Rest. ${segment.sublabel || ''}`.trim());
      }
    },
    onSecond: (whole, segment) => {
      if (whole <= 3 && whole > 0 && segment?.type !== 'rest' && store.settings.soundEnabled) sound.countdown();
    },
    onFinish: () => completeSession(true),
  });
  app.session.timer = timer;
  timer.start();
  updateSessionUI(timer.state());
}

function updateSessionUI(state) {
  if (!app.session || !state) return;
  const { plan } = app.session;
  const timeEl = $('#session-time');
  if (!timeEl) return;
  const total = state.totalDuration || app.session.totalSec || 1;
  const position = state.position || 0;
  timeEl.textContent = fmtDuration(state.remaining);
  const phaseEl = $('#session-phase-label');
  const subEl = $('#session-phase-sub');
  const exerciseEl = $('#session-exercise');
  const noteEl = $('#session-note');
  const ring = $('#session-ring');
  const orb = $('#session-orb');
  const fill = $('#session-progress-fill');
  const progressText = $('#session-progress-text');
  const upnext = $('#session-upnext-label');
  const elapsedEl = $('#session-elapsed');
  const calsEl = $('#session-cals');
  const indexEl = $('#session-index');
  const playEl = $('#session-play');
  const segment = state.segment;
  const type = segment?.type || 'work';
  const exercise = segment?.meta?.exercise;
  const weight = store.profile.weightKg || 70;
  const calories = Math.round((plan.met * 3.5 * weight * (position / 60)) / 200);

  if (phaseEl) {
    phaseEl.textContent = type === 'rest' ? 'Rest' : type === 'prepare' ? 'Get ready' : 'Work';
    phaseEl.className = `timer-round-label ${type}`;
  }
  if (subEl) subEl.textContent = segment?.sublabel || '';
  if (exerciseEl) exerciseEl.textContent = exercise?.name || (type === 'rest' ? 'Recover' : segment?.label || plan.name);
  if (noteEl) noteEl.textContent = exercise?.cue || (type === 'prepare' ? 'Find your space and get ready.' : type === 'rest' ? 'Slow your breathing. The next round is coming.' : 'Stay controlled and keep breathing.');
  if (ring) ring.style.strokeDashoffset = String(289 * (1 - clamp(state.progress, 0, 1)));
  if (orb) orb.className = `session-orb ${type}`;
  if (fill) fill.style.width = `${Math.round(state.progress * 100)}%`;
  if (progressText) progressText.textContent = `${Math.round(state.progress * 100)}% complete`;
  const nextSeg = app.session.timer?.segments[(state.index ?? 0) + 1];
  if (upnext) upnext.textContent = nextSeg ? `Next: ${nextSeg.meta?.exercise?.name || nextSeg.label}` : 'Final effort';
  if (elapsedEl) elapsedEl.textContent = fmtDuration(position);
  if (calsEl) calsEl.innerHTML = `${calories} <small>kcal</small>`;
  if (indexEl) {
    const idx = exercise ? plan.exercises.findIndex((item) => item.id === exercise.id) : Math.min(plan.exercises.length, state.index);
    indexEl.textContent = `${Math.max(1, idx + 1)} / ${plan.exercises.length}`;
  }
  if (playEl) playEl.innerHTML = icon(state.paused ? 'play' : 'pause');
  app.session.liveCalories = calories;
}

function completeSession(completed = true) {
  const session = app.session;
  if (!session) return;
  const timer = session.timer;
  const position = Math.round(timer?.position || 0);
  session.timer = null;
  try { timer?.stop(); } catch { /* noop */ }
  wakeLock.release();
  const duration = Math.max(0, position);
  if (duration > 20) {
    const weight = store.profile.weightKg || 70;
    const calories = Math.round((session.plan.met * 3.5 * weight * (duration / 60)) / 200);
    store.logWorkout({
      name: session.plan.name,
      planId: session.plan.id,
      type: 'session',
      durationSec: duration,
      calories,
      km: 0,
    });
    if (completed && store.settings.soundEnabled) sound.finish();
    vibrate([80, 60, 80]);
    speech.speak(completed
      ? `Workout complete. ${session.plan.name}. ${duration > 60 ? `${Math.round(duration / 60)} minutes.` : `${duration} seconds.`} Great work.`
      : 'Workout ended and saved.');
    toast(completed ? 'Workout complete. Nice work.' : 'Workout saved.', 'info', 'trophy');
  } else {
    speech.speak('Workout ended.');
    toast('Workout ended.', 'info');
  }
  app.session = null;
  overlayRoot.innerHTML = '';
  syncBodyLock();
  updateFocusPill();
  if ($('#hear-overlay')) updateHearPanel();
  render();
}

function closeHear() {
  app.listening = false;
  try { app.recognition?.stop(); } catch { /* noop */ }
  $('#hear-overlay')?.remove();
  speech.stop();
  speech.enabled = store.settings.voiceEnabled;
  syncBodyLock();
  render();
}

function openHear() {
  if ($('#hear-overlay')) return;
  if (!app.session) closeModal(true);
  const m = store.metrics();
  const recognitionSupported = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  const session = app.session;
  const el = document.createElement('div');
  el.className = 'hear-overlay';
  el.id = 'hear-overlay';
  el.innerHTML = `<div class="hear-shell">
    <div class="hear-top">
      <div><span class="eyebrow">Hands-free</span><h2 style="font-size:20px">Hear mode</h2></div>
      <div style="display:flex;gap:8px;align-items:center">
        <span class="chip accent">${icon('headphones')} Voice coach</span>
        <button class="icon-btn" data-action="hear-close" aria-label="Close hear mode" type="button">${icon('x')}</button>
      </div>
    </div>
    <div class="hear-core">
      <div class="hear-orb-wrap">
        <span class="hear-halo"></span>
        <div class="hear-orb ${app.listening ? 'listening' : ''}" id="hear-orb">
          <div class="hear-eq"><i></i><i></i><i></i><i></i></div>
        </div>
      </div>
      <div class="hear-status" id="hear-status">${app.listening ? 'Listening' : 'Ready'} â€¢ <strong>${speech.enabled ? 'voice on' : 'captions only'}</strong></div>
      <div class="hear-caption" id="hear-caption">Say â€œstatsâ€, â€œstart workoutâ€, â€œpauseâ€, â€œnextâ€ or â€œadd waterâ€. Or just tap a command below.</div>
      <p class="hear-info" id="hear-info">${session ? `Workout in progress: ${esc(session.plan.name)}.` : 'Start a plan and your coach will guide every exercise.'}</p>
      <div class="hear-stats">
        <div class="hear-stat"><span>Steps</span><strong id="hear-steps">${fmtInt(m.steps)}</strong></div>
        <div class="hear-stat"><span>Burned</span><strong id="hear-calories">${fmtInt(m.burned)}</strong></div>
        <div class="hear-stat"><span>Active</span><strong id="hear-active">${fmtInt(m.activeMin)}<small style="font-size:9px"> min</small></strong></div>
      </div>
      <div class="hear-commands">
        ${[['Stats', 'stats'], ['Start workout', 'start workout'], ['Pause', 'pause'], ['Next', 'next'], ['Music', 'music play'], ['Water', 'add water'], ['Time', 'time']].map(([label, cmd]) => `<button class="hear-cmd" data-action="hear-command" data-command="${cmd}" type="button"><strong>â€œ${label}â€</strong></button>`).join('')}
      </div>
    </div>
    <div class="hear-controls">
      <button class="btn ${app.listening ? 'btn-danger' : 'btn-primary'}" data-action="hear-mic" type="button">${icon('mic')} ${app.listening ? 'Stop listening' : recognitionSupported ? 'Start listening' : 'Mic unavailable'}</button>
      <button class="btn" data-action="hear-speak-stats" type="button">${icon('volume')} Read stats</button>
      ${session
        ? `<button class="btn" data-action="session-pause" type="button">${icon('pause')} Pause</button>`
        : `<button class="btn" data-action="hear-start-workout" type="button">${icon('play')} Start workout</button>`}
      <button class="btn btn-ghost" data-action="hear-close" type="button">${icon('x')} Exit</button>
    </div>
    <p class="hear-note">Voice recognition needs Chrome or Edge and microphone permission. Audio cues still work with recognition off. ${recognitionSupported ? '' : 'Microphone recognition is not available in this browser.'}</p>
    <div class="global-caption" data-speech-caption id="hear-caption-mirror" aria-live="polite" style="position:static;transform:none;opacity:1;visibility:visible;margin:0 auto;max-width:100%"></div>
  </div>`;
  document.body.appendChild(el);
  syncBodyLock();
  speech.enabled = store.settings.voiceEnabled;
  speech.speak('Hear mode ready. Say stats, start workout, or help.');
  updateHearPanel();
}

function updateHearPanel() {
  const m = store.metrics();
  const steps = $('#hear-steps');
  const calories = $('#hear-calories');
  const active = $('#hear-active');
  if (steps) steps.textContent = fmtInt(m.steps);
  if (calories) calories.textContent = fmtInt(m.burned);
  if (active) active.innerHTML = `${fmtInt(m.activeMin)}<small style="font-size:9px"> min</small>`;
  const info = $('#hear-info');
  if (info) info.textContent = app.session ? `Workout in progress: ${app.session.plan.name}.` : 'Start a plan and your coach will guide every exercise.';
  const orb = $('#hear-orb');
  if (orb) orb.classList.toggle('listening', app.listening);
  const status = $('#hear-status');
  if (status) status.innerHTML = `${app.listening ? 'Listening' : 'Ready'} â€¢ <strong>${speech.enabled ? 'voice on' : 'captions only'}</strong>`;
}

function setHearCaption(text) {
  const caption = $('#hear-caption');
  if (caption) caption.textContent = text;
}

function speakSummary() {
  const m = store.metrics();
  const streak = store.streak();
  const text = `You have ${fmtInt(m.steps)} steps, ${fmtInt(m.burned)} calories burned, ${fmtNumber(m.waterMl / 1000, 2)} litres of water, and a ${streak} day streak. ${m.steps >= store.goals.steps ? 'Step goal complete.' : `${fmtInt(store.goals.steps - m.steps)} steps to your goal.`}`;
  speech.speak(text);
  return text;
}

function handleVoiceCommand(raw) {
  const text = String(raw || '').toLowerCase().trim();
  if (!text) return;
  setHearCaption(`â€œ${raw}â€`);
  const has = (...words) => words.some((word) => text.includes(word));
  if (has('music play', 'play music')) {
    music.toggle();
    speech.speak('Music toggled.');
  } else if (has('music pause', 'pause music', 'stop music')) {
    music.pause();
    speech.speak('Music paused.');
  } else if (has('next track', 'next song', 'skip track')) {
    music.next();
    speech.speak('Next track.');
  } else if (has('stop workout', 'end workout', 'finish workout')) {
    if (app.session) completeSession(true);
    else speech.speak('There is no workout running.');
  } else if (has('start workout', 'begin workout', 'start plan')) {
    if (app.session) speech.speak('A workout is already running.');
    else startPlanWorkout(store.activePlan?.id);
  } else if (has('pause workout', 'pause')) {
    if (app.session?.timer?.running && !app.session.timer.paused) {
      app.session.timer.pause();
      speech.speak('Workout paused.');
    } else speech.speak('Nothing to pause.');
  } else if (has('resume workout', 'resume', 'continue')) {
    if (app.session?.timer?.paused) {
      app.session.timer.resume();
      speech.speak('Resuming.');
    } else speech.speak('The workout is not paused.');
  } else if (has('next', 'skip')) {
    if (app.session?.timer) {
      app.session.timer.skip();
      speech.speak('Next.');
    } else speech.speak('No workout is running.');
  } else if (has('stats', 'status', 'progress', 'how am i')) {
    speakSummary();
  } else if (has('steps')) {
    speech.speak(`You are at ${fmtInt(store.metrics().steps)} steps today.`);
  } else if (has('calorie', 'burn')) {
    const m = store.metrics();
    speech.speak(`You have burned ${fmtInt(m.burned)} calories and eaten ${fmtInt(m.intake.kcal)}.`);
  } else if (has('water', 'hydrate')) {
    store.addWater(250);
    speech.speak('250 millilitres of water added.');
    toast('Water +250 ml');
  } else if (has('time')) {
    speech.speak(`It is ${fmtClock()}. ${fmtInt(Math.max(0, store.goals.steps - store.metrics().steps))} steps left to your goal.`);
  } else if (has('help', 'commands')) {
    speech.speak('You can say stats, start workout, pause, resume, next, stop workout, add water, music play, time, or exit.');
  } else if (has('exit', 'close', 'stop listening')) {
    closeHear();
    toast('Hear mode closed.');
  } else {
    speech.speak('I did not catch a command. Say help to hear the list.');
  }
  updateHearPanel();
}

function toggleListening() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    toast('Speech recognition is not available in this browser.', 'warn');
    speech.speak('Speech recognition is not supported here, but you can use the command buttons.');
    return;
  }
  if (app.listening) {
    app.listening = false;
    try { app.recognition?.stop(); } catch { /* noop */ }
    updateHearPanel();
    speech.speak('Listening stopped.');
    return;
  }
  try {
    if (!app.recognition) {
      const recognition = new Recognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.lang = 'en-US';
      recognition.onresult = (event) => {
        const result = event.results[event.results.length - 1];
        if (result?.isFinal) handleVoiceCommand(result[0].transcript);
      };
      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          app.listening = false;
          updateHearPanel();
          toast('Microphone permission was denied.', 'warn');
          speech.speak('Microphone permission is needed for voice commands.');
        }
      };
      recognition.onend = () => {
        if (app.listening) {
          try { recognition.start(); } catch { /* noop */ }
        } else {
          updateHearPanel();
        }
      };
      app.recognition = recognition;
    }
    app.recognition.start();
    app.listening = true;
    speech.speak('Listening.');
  } catch {
    app.listening = false;
    toast('Could not start the microphone.', 'error');
  }
  updateHearPanel();
}

/* ============================== Actions ============================== */

async function handleAction(action, el, event) {
  const dataset = el.dataset;
  switch (action) {
    case 'close-modal':
      closeModal();
      break;
    case 'confirm-yes': {
      const resolve = app.confirmResolve;
      app.confirmResolve = null;
      closeModal(true);
      resolve?.(true);
      break;
    }
    case 'confirm-no': {
      const resolve = app.confirmResolve;
      app.confirmResolve = null;
      closeModal(true);
      resolve?.(false);
      break;
    }
    case 'confirm-value': {
      const input = $('#ask-value-input');
      const value = input ? input.value : '';
      const resolve = app.confirmResolve;
      app.confirmResolve = null;
      closeModal(true);
      resolve?.(value === '' ? null : value);
      break;
    }
    case 'open-more':
      openMoreSheet();
      break;
    case 'focus-pill':
      go('timer');
      break;
    case 'goto-timer':
      closeModal(true);
      go('timer');
      break;
    case 'goto-plans':
      closeModal(true);
      go('plans');
      break;
    case 'goto-music':
      closeModal(true);
      go('music');
      break;
    case 'toggle-theme': {
      store.settings.theme = store.settings.theme === 'light' ? 'dark' : 'light';
      store.commit('settings');
      applyAppearance();
      render();
      break;
    }
    case 'theme-set':
      store.settings.theme = dataset.theme === 'light' ? 'light' : 'dark';
      store.commit('settings');
      applyAppearance();
      render();
      break;
    case 'accent-set':
      if (['lime', 'cyan', 'orange', 'violet', 'red'].includes(dataset.accent)) {
        store.settings.accent = dataset.accent;
        store.commit('settings');
        applyAppearance();
        render();
      }
      break;
    case 'open-hear':
      openHear();
      break;
    case 'hear-close':
      closeHear();
      break;
    case 'hear-mic':
      toggleListening();
      break;
    case 'hear-speak-stats':
      speakSummary();
      break;
    case 'hear-start-workout':
      startPlanWorkout(store.activePlan?.id);
      updateHearPanel();
      break;
    case 'hear-command':
      handleVoiceCommand(dataset.command);
      break;
    case 'add-water': {
      const amount = Number(dataset.amount) || 250;
      store.addWater(amount);
      toast(amount > 0 ? `Water +${amount} ml` : `Water ${amount} ml`, 'info', 'droplet');
      break;
    }
    case 'log-steps': {
      const value = await askValue({ title: 'Log steps', subtitle: 'Set todayâ€™s total step count.', label: 'Steps today', value: store.metrics().steps, min: 0, max: 200000, step: 1, suffix: 'steps', confirmLabel: 'Save steps' });
      if (value !== null) {
        store.setSteps(Number(value));
        toast('Steps updated.');
      }
      break;
    }
    case 'log-distance': {
      const imperial = useImperial();
      const value = await askValue({ title: 'Add distance', subtitle: `Add ${imperial ? 'miles' : 'kilometres'} that were not captured by step detection.`, label: 'Distance', value: '0', min: 0, max: imperial ? 310 : 500, step: 0.1, suffix: distanceUnit(), confirmLabel: 'Add distance' });
      if (value !== null) {
        const km = Number(value) / (imperial ? 0.6213711922 : 1);
        store.addExtraKm(km);
        toast(`Distance +${fmtNumber(Number(value), 1)} ${distanceUnit()}`);
      }
      break;
    }
    case 'log-weight': {
      const imperial = useImperial();
      const value = await askValue({ title: 'Log weight', subtitle: 'Your latest weight updates your calorie estimates.', label: 'Weight', value: String(Math.round(weightValue(store.lastWeight()) * 10) / 10), min: imperial ? 44 : 20, max: imperial ? 880 : 400, step: 0.1, suffix: weightUnit(), confirmLabel: 'Save weight' });
      const kg = Number(value) / (imperial ? 2.2046226218 : 1);
      if (value !== null && kg >= 20) {
        store.setWeight(kg);
        toast('Weight logged.');
      }
      break;
    }
    case 'log-sleep': {
      const value = await askValue({ title: 'Log sleep', subtitle: 'How many hours did you sleep last night?', label: 'Sleep', value: store.metrics().sleepH || store.goals.sleepH, min: 0, max: 24, step: 0.5, suffix: 'h', confirmLabel: 'Save sleep' });
      if (value !== null) {
        store.setSleep(Number(value));
        toast('Sleep logged.');
      }
      break;
    }
    case 'log-heart': {
      const value = await askValue({ title: 'Log heart rate', subtitle: 'Enter a resting or post-workout reading.', label: 'Heart rate', value: store.metrics().day.heartBpm || 70, min: 30, max: 240, step: 1, suffix: 'bpm', confirmLabel: 'Save reading' });
      if (value !== null) {
        store.setHeart(Number(value));
        toast('Heart rate saved.');
      }
      break;
    }
    case 'open-meal':
      openMealModal();
      break;
    case 'save-meal': {
      const form = $('#meal-form');
      if (!form) break;
      const name = $('#meal-name')?.value.trim();
      if (!name) {
        toast('Give the meal a name.', 'warn');
        break;
      }
      store.addMeal({
        name,
        kcal: Number($('#meal-kcal')?.value) || 0,
        protein: Number($('#meal-protein')?.value) || 0,
        carbs: Number($('#meal-carbs')?.value) || 0,
        fat: Number($('#meal-fat')?.value) || 0,
      });
      closeModal();
      toast('Meal logged.');
      render();
      break;
    }
    case 'add-meal-preset': {
      const preset = MEAL_PRESETS.find((meal) => meal.name === dataset.name);
      if (preset) {
        store.addMeal(preset);
        toast(`${preset.name} logged.`, 'info', 'leaf');
      }
      break;
    }
    case 'remove-meal':
      store.removeMeal(dataset.id);
      toast('Meal removed.');
      break;
    case 'start-active-plan':
      startPlanWorkout(store.activePlan?.id);
      break;
    case 'start-plan':
      startPlanWorkout(dataset.id);
      break;
    case 'activate-plan':
      store.setActivePlan(dataset.id);
      toast('Active plan updated.');
      break;
    case 'edit-plan':
      openPlanEditor(dataset.id);
      break;
    case 'new-plan':
      openPlanEditor();
      break;
    case 'duplicate-plan': {
      const copy = store.duplicatePlan(dataset.id);
      if (copy) toast(`Created ${copy.name}.`);
      break;
    }
    case 'delete-plan': {
      const plan = store.plans.find((p) => p.id === dataset.id);
      const ok = await askConfirm({ title: 'Delete plan?', message: `â€œ${plan?.name || 'This plan'}â€ will be removed from your library.`, confirmLabel: 'Delete plan' });
      if (ok) {
        store.deletePlan(dataset.id);
        toast('Plan deleted.', 'warn');
      }
      break;
    }
    case 'save-plan': {
      const rows = $$('#plan-rows [data-plan-row]').map((row) => ({
        name: row.querySelector('[data-row-name]')?.value || 'Exercise',
        workSec: Number(row.querySelector('[data-row-work]')?.value) || 40,
        restSec: Number(row.querySelector('[data-row-rest]')?.value) || 0,
        mode: row.querySelector('[data-row-mode]')?.value === 'reps' ? 'reps' : 'time',
        reps: 10,
        cue: '',
      }));
      const existing = dataset.id ? store.plans.find((p) => p.id === dataset.id) : null;
      const saved = store.savePlan({
        id: existing?.id || null,
        name: $('#plan-name')?.value || 'Untitled plan',
        tag: $('#plan-tag')?.value || 'Custom',
        color: $('#plan-color')?.value || 'lime',
        met: Number($('#plan-met')?.value) || 6,
        description: $('#plan-desc')?.value || '',
        exercises: rows.map((row, index) => ({ ...row, id: existing?.exercises[index]?.id || uid('ex') })),
      });
      closeModal();
      toast(`Saved ${saved.name}.`);
      render();
      break;
    }
    case 'delete-workout': {
      const ok = await askConfirm({ title: 'Delete workout?', message: 'This session will be removed from your history and totals.', confirmLabel: 'Delete workout' });
      if (ok) {
        store.deleteWorkout(dataset.id);
        toast('Workout deleted.', 'warn');
      }
      break;
    }
    case 'timer-mode':
      stopTimerEngine();
      stopStopwatch();
      ensureTimerView().mode = dataset.mode || 'countdown';
      render();
      break;
    case 'timer-preset': {
      const tv = ensureTimerView();
      stopTimerEngine();
      tv.configCountdown = (Number(dataset.minutes) || 5) * 60;
      render();
      break;
    }
    case 'interval-preset': {
      const tv = ensureTimerView();
      stopTimerEngine();
      tv.configWork = Number(dataset.work) || 30;
      tv.configRest = Number(dataset.rest) || 15;
      tv.configRounds = Number(dataset.rounds) || 8;
      render();
      break;
    }
    case 'timer-toggle':
      toggleTimer();
      break;
    case 'timer-reset':
      stopTimerEngine();
      stopStopwatch();
      resetStopwatch();
      render();
      break;
    case 'timer-skip': {
      const tv = ensureTimerView();
      tv.engine?.skip();
      if (!tv.engine && tv.mode === 'stopwatch') toast('Stopwatch has no interval to skip.');
      break;
    }
    case 'timer-back': {
      const tv = ensureTimerView();
      tv.engine?.back();
      break;
    }
    case 'timer-lap':
      recordLap();
      break;
    case 'session-pause': {
      if (!app.session?.timer) {
        toast('No workout is running.', 'warn');
        break;
      }
      app.session.timer.toggle();
      updateSessionUI(app.session.timer.state());
      break;
    }
    case 'session-skip':
      app.session?.timer?.skip();
      break;
    case 'session-back':
      app.session?.timer?.back();
      break;
    case 'session-stop': {
      if (!app.session) break;
      if (window.confirm('End this workout and save your progress?')) completeSession(false);
      break;
    }
    case 'motion-toggle':
      if (app.motion.active) stopMotionSensor();
      else await startMotionSensor();
      break;
    case 'gps-start':
      startGps();
      break;
    case 'gps-stop':
      stopGpsTracking();
      toast('GPS tracking stopped.');
      render();
      break;
    case 'gps-finish':
      finishGpsRun();
      break;
    case 'gps-reset':
      stopGpsTracking();
      resetGpsRoute();
      render();
      break;
    case 'hr-connect':
      await connectHeartRate();
      break;
    case 'hr-disconnect':
      heartRate.disconnect();
      break;
    case 'music-play':
      await music.playTrack(dataset.id);
      break;
    case 'music-toggle':
      await music.toggle();
      break;
    case 'music-next':
      music.next();
      break;
    case 'music-prev':
      music.prev();
      break;
    case 'music-shuffle':
      music.toggleShuffle();
      toast(music.shuffle ? 'Shuffle on.' : 'Shuffle off.');
      break;
    case 'music-repeat':
      music.cycleRepeat();
      toast(`Repeat: ${music.repeat}.`);
      break;
    case 'music-remove':
      if (dataset.id) {
        await music.removeTrack(dataset.id);
        toast('Track removed.');
      }
      break;
    case 'music-clear': {
      const ok = await askConfirm({ title: 'Clear music library?', message: 'All imported tracks will be removed from this device.', confirmLabel: 'Clear library' });
      if (ok) {
        for (const track of [...music.tracks]) {
          await music.removeTrack(track.id);
        }
        toast('Music library cleared.', 'warn');
      }
      break;
    }
    case 'music-add-demo':
      openModal({
        title: 'How the music player works',
        subtitle: 'Your audio stays on this device.',
        body: `<div class="notice">${icon('music')}<div>Tap â€œAdd musicâ€, choose audio files, then press play. Tracks are stored in IndexedDB and play through the mini player even while you browse other views.</div></div>
          <div class="notice">${icon('timer')}<div>The player works alongside the workout timer, so you can follow a plan while your playlist keeps going.</div></div>
          <div class="notice warn">${icon('info')}<div>Browsers restrict autoplay until you interact with the page. Tap play once and the player takes over from there.</div></div>`,
        actions: `<button class="btn btn-primary" data-action="close-modal" type="button">Got it</button>`,
      });
      break;
    case 'cadence-bpm': {
      const bpm = Number(dataset.bpm) || 160;
      app.metronome.bpm = bpm;
      const input = $('#cadence-bpm');
      if (input) input.value = String(bpm);
      if (app.metronome.running) startMetronome();
      const label = $('#cadence-number');
      if (label) label.textContent = String(bpm);
      toast(`Cadence ${bpm} BPM.`);
      break;
    }
    case 'music-open-system': {
      const targetApp = target.dataset.app;
      const links = targetApp === 'spotify'
        ? ['spotify://', 'https://open.spotify.com/']
        : ['music://', 'https://music.apple.com/'];
      window.location.href = links[0];
      setTimeout(() => { window.location.href = links[1]; }, 700);
      toast('Start music in your iPhone app, then return to Pulse. Use Control Center to play/pause/skip.', 'info', 'music');
      break;
    }
    case 'cadence-toggle':
      if (app.metronome.running) stopMetronome();
      else startMetronome();
      break;
    case 'stats-period':
      app.statsPeriod = Number(dataset.days) || 7;
      render();
      break;
    case 'export-data':
      downloadJson(`pulse-export-${dateKey()}.json`, store.exportData());
      toast('Backup exported.');
      break;
    case 'fill-demo': {
      const ok = await askConfirm({ title: 'Load demo data?', message: 'This adds a week of realistic sample activity to explore the app. Your profile and plans stay.', confirmLabel: 'Load demo' , danger: false});
      if (ok) {
        store.fillDemoData();
        toast('Demo week loaded.');
      }
      break;
    }
    case 'restore-presets':
      store.restorePresetPlans();
      toast('Preset plans restored.');
      break;
    case 'reset-data': {
      const ok = await askConfirm({ title: 'Reset all data?', message: 'Steps, workouts, meals, plans and preferences will be cleared. Export a backup first.', confirmLabel: 'Reset everything' });
      if (ok) {
        store.reset();
        applyAppearance();
        speech.applySettings({ enabled: store.settings.voiceEnabled, rate: store.settings.voiceRate });
        render();
        toast('All data reset.', 'warn');
      }
      break;
    }
    case 'install-app':
      if (app.installPrompt) {
        app.installPrompt.prompt();
        await app.installPrompt.userChoice.catch(() => null);
        app.installPrompt = null;
        render();
      }
      break;
    case 'request-notifications': {
      if (!('Notification' in window)) {
        toast('Notifications are not supported in this browser.', 'warn');
        break;
      }
      const permission = await Notification.requestPermission().catch(() => 'denied');
      if (permission === 'granted') {
        store.settings.notifications = true;
        store.commit('settings');
        toast('Notifications enabled.');
        render();
      } else {
        toast('Notification permission was not granted.', 'warn');
      }
      break;
    }
    case 'voice-test':
      speech.test();
      toast('Voice coach is speaking.');
      break;
    default:
      break;
  }
}

function go(view) {
  const next = ROUTES.has(view) ? view : 'home';
  if (location.hash === `#/${next}`) handleRoute();
  else location.hash = `#/${next}`;
}

function openMoreSheet() {
  openModal({
    title: 'More tools',
    subtitle: 'Everything else in Pulse.',
    body: `<div class="sheet-grid">
      <a class="sheet-item" href="#/music">${icon('music')}<span>Music</span></a>
      <a class="sheet-item" href="#/nutrition">${icon('leaf')}<span>Nutrition</span></a>
      <a class="sheet-item" href="#/stats">${icon('chart')}<span>Stats</span></a>
      <a class="sheet-item" href="#/settings">${icon('settings')}<span>Settings</span></a>
      <a class="sheet-item" href="#/activity">${icon('map-pin')}<span>GPS run</span></a>
      <a class="sheet-item" href="#/timer">${icon('timer')}<span>Timer</span></a>
      <button class="sheet-item" data-action="open-hear" type="button">${icon('headphones')}<span>Hear mode</span></button>
      <button class="sheet-item" data-action="log-weight" type="button">${icon('target')}<span>Weight</span></button>
    </div>`,
    actions: `<button class="btn btn-ghost" data-action="close-modal" type="button">Close</button>`,
  });
}

function openMealModal() {
  openModal({
    title: 'Log a meal',
    subtitle: 'Add calories and optional macros.',
    body: `<form id="meal-form" class="field-grid" onsubmit="return false">
      <label class="field" style="grid-column:span 2"><span>Meal name</span><input class="input" id="meal-name" type="text" maxlength="80" placeholder="Chicken salad" required /></label>
      <label class="field"><span>Calories</span><input class="input" id="meal-kcal" type="number" min="0" max="5000" placeholder="450" /></label>
      <label class="field"><span>Protein (g)</span><input class="input" id="meal-protein" type="number" min="0" max="500" placeholder="30" /></label>
      <label class="field"><span>Carbs (g)</span><input class="input" id="meal-carbs" type="number" min="0" max="800" placeholder="40" /></label>
      <label class="field"><span>Fat (g)</span><input class="input" id="meal-fat" type="number" min="0" max="300" placeholder="12" /></label>
    </form>`,
    actions: `<button class="btn" data-action="close-modal" type="button">Cancel</button>
      <button class="btn btn-primary" data-action="save-meal" type="button">${icon('plus')} Add meal</button>`,
  });
}

/* ============================== Timer runtime ============================== */

function stopStopwatch() {
  const tv = ensureTimerView();
  if (tv.stopwatch.handle) {
    clearInterval(tv.stopwatch.handle);
    tv.stopwatch.handle = null;
  }
  if (app.focusTimer?.label === 'Stopwatch') {
    app.focusTimer = null;
    updateFocusPill();
  }
}

function resetStopwatch() {
  const tv = ensureTimerView();
  stopStopwatch();
  tv.stopwatch.elapsed = 0;
  tv.stopwatch.laps = [];
  tv.stopwatch.lastLap = 0;
}

function stopTimerEngine() {
  const tv = ensureTimerView();
  if (tv.engine) {
    try { tv.engine.stop(); } catch { /* noop */ }
    tv.engine = null;
  }
  if (app.focusTimer && app.focusTimer.label !== 'Stopwatch') {
    app.focusTimer = null;
    updateFocusPill();
  }
}

function startTimerEngine(segments, label) {
  const tv = ensureTimerView();
  if (tv.engine) tv.engine.stop();
  const engine = new SequenceTimer({
    segments,
    onUpdate: (state) => {
      updateTimerViewUI(state);
      app.focusTimer = { label, time: fmtDuration(state.remaining) };
      updateFocusPill();
    },
    onSegment: (segment) => {
      if (store.settings.soundEnabled) {
        if (segment.type === 'rest') sound.rest();
        else sound.go();
      }
      if (tv.mode === 'intervals') {
        speech.speak(segment.type === 'rest' ? `Rest. ${segment.sublabel}` : `${segment.label}. ${segment.sublabel}`);
      }
    },
    onSecond: (whole) => {
      if (whole <= 3 && whole > 0 && store.settings.soundEnabled) sound.countdown();
    },
    onFinish: () => {
      if (store.settings.soundEnabled) sound.finish();
      vibrate([90, 50, 90]);
      speech.speak('Timer complete.');
      toast('Timer complete. Nice work.', 'info', 'trophy');
      app.focusTimer = null;
      updateFocusPill();
      updateTimerViewUI(tv.engine?.state());
    },
    onState: (state) => {
      if (state === 'stopped') {
        app.focusTimer = null;
        updateFocusPill();
      }
    },
  });
  tv.engine = engine;
  engine.start();
  speech.speak(`${label} started.`);
}

function toggleTimer() {
  const tv = ensureTimerView();
  if (tv.mode === 'stopwatch') {
    toggleStopwatch();
    return;
  }
  if (tv.engine && tv.engine.running) {
    tv.engine.toggle();
    updateTimerViewUI(tv.engine.state());
    return;
  }
  if (tv.mode === 'countdown') {
    const minutes = Number($('#timer-min')?.value) || 0;
    const seconds = Number($('#timer-sec')?.value) || 0;
    const total = Math.max(5, minutes * 60 + seconds);
    tv.configCountdown = total;
    startTimerEngine([{ type: 'work', label: 'Countdown', sublabel: 'One focused block', seconds: total }], 'Countdown');
  } else {
    const work = Math.max(5, Number($('#interval-work')?.value) || tv.configWork || 30);
    const rest = Math.max(0, Number($('#interval-rest')?.value) ?? tv.configRest ?? 15);
    const rounds = Math.max(1, Number($('#interval-rounds')?.value) || tv.configRounds || 8);
    const prepare = Math.max(0, Number($('#interval-prepare')?.value) ?? tv.configPrepare ?? 10);
    tv.configWork = work;
    tv.configRest = rest;
    tv.configRounds = rounds;
    tv.configPrepare = prepare;
    startTimerEngine(buildIntervalSegments({ work, rest, rounds, prepare }), 'Intervals');
  }
}

function toggleStopwatch() {
  const tv = ensureTimerView();
  const sw = tv.stopwatch;
  if (sw.handle) {
    clearInterval(sw.handle);
    sw.handle = null;
    updateTimerViewUI();
    return;
  }
  sw.lastTick = performance.now();
  sw.base = sw.elapsed;
  sw.handle = setInterval(() => {
    sw.elapsed = sw.base + (performance.now() - sw.lastTick) / 1000;
    updateTimerViewUI();
    app.focusTimer = { label: 'Stopwatch', time: fmtDuration(sw.elapsed) };
    updateFocusPill();
  }, 100);
  updateTimerViewUI();
}

function recordLap() {
  const tv = ensureTimerView();
  const sw = tv.stopwatch;
  if (!sw.elapsed) return;
  const split = Math.max(0, sw.elapsed - (sw.lastLap || 0));
  sw.laps.push(split);
  sw.lastLap = sw.elapsed;
  render();
}

function updateTimerViewUI(state = null) {
  if (app.view !== 'timer') return;
  const tv = ensureTimerView();
  if (tv.mode === 'stopwatch') {
    const sw = tv.stopwatch;
    const timeEl = $('#timer-time');
    if (timeEl) timeEl.textContent = fmtDuration(sw.elapsed);
    const caption = $('#timer-caption');
    if (caption) caption.textContent = sw.laps.length ? `Last lap ${fmtDuration(sw.laps[sw.laps.length - 1])}` : 'Tap lap to record splits.';
    const ring = $('#timer-ring');
    if (ring) ring.style.strokeDashoffset = String(289 * (1 - ((sw.elapsed % 60) / 60)));
    const primary = $('#timer-primary');
    if (primary) primary.innerHTML = icon(sw.handle ? 'pause' : 'play');
    return;
  }
  const current = state || tv.engine?.state();
  if (!current) return;
  const timeEl = $('#timer-time');
  const caption = $('#timer-caption');
  const phase = $('#timer-phase');
  const ring = $('#timer-ring');
  const primary = $('#timer-primary');
  const dots = $('#timer-dots');
  if (timeEl) timeEl.textContent = fmtDuration(current.remaining);
  if (caption) caption.textContent = current.paused ? 'Paused â€” resume when ready' : current.segment?.sublabel || current.segment?.label || 'Stay focused.';
  if (phase) {
    phase.textContent = current.paused ? 'Paused' : current.segment?.label || 'Timer';
    phase.className = `timer-round-label ${current.segment?.type || 'work'}`;
  }
  if (ring) ring.style.strokeDashoffset = String(289 * (1 - clamp(current.segmentProgress || 0, 0, 1)));
  if (primary) primary.innerHTML = icon(current.paused || !current.running ? 'play' : 'pause');
  if (dots && tv.engine) {
    dots.innerHTML = tv.engine.segments
      .map((seg, index) => `<span class="phase-dot ${seg.type} ${index < current.index ? 'done' : ''}"></span>`)
      .join('');
  }
}

function startMetronome() {
  const input = $('#cadence-bpm');
  const bpm = clamp(Number(input?.value) || app.metronome.bpm || store.settings.metronomeBpm || 160, 60, 220);
  app.metronome.bpm = bpm;
  app.metronome.running = true;
  app.metronome.beats = 0;
  sound.unlock();
  sound.startMetronome(bpm, {
    accentEvery: 4,
    onBeat: (_index, accent) => {
      app.metronome.beats++;
      const pulse = $('#cadence-pulse');
      if (pulse) {
        pulse.classList.remove('beat');
        void pulse.offsetWidth;
        pulse.classList.add('beat');
      }
      if (accent) vibrate(12);
    },
  });
  render();
  toast(`Metronome ${bpm} BPM.`);
}

function stopMetronome() {
  sound.stopMetronome();
  app.metronome.running = false;
  if (app.view === 'music') render();
  else toast('Metronome stopped.');
}

/* ============================== Sensors ============================== */

async function startMotionSensor() {
  if (!('DeviceMotionEvent' in window)) {
    toast('Motion sensing is not available in this browser.', 'warn');
    return;
  }
  try {
    const request = window.DeviceMotionEvent?.requestPermission;
    if (typeof request === 'function') {
      const permission = await window.DeviceMotionEvent.requestPermission();
      if (permission !== 'granted') {
        toast('Motion permission was denied.', 'warn');
        return;
      }
    }
  } catch {
    toast('Could not request motion permission.', 'warn');
    return;
  }
  if (app.motion.active) return;
  const handler = (event) => {
    const acc = event.accelerationIncludingGravity;
    if (!acc) return;
    const magnitude = Math.hypot(acc.x || 0, acc.y || 0, acc.z || 0);
    const now = performance.now();
    if (magnitude > 13.1 && magnitude < 35 && now - app.motion.lastStep > 280) {
      app.motion.lastStep = now;
      store.addSteps(1);
    }
  };
  window.addEventListener('devicemotion', handler);
  app.motion = { active: true, handler, lastStep: 0 };
  toast('Live step detection is on. Keep your phone on you.');
  render();
}

function stopMotionSensor() {
  if (app.motion.handler) window.removeEventListener('devicemotion', app.motion.handler);
  app.motion = { active: false, handler: null, lastStep: 0 };
  toast('Live step detection off.');
  render();
}

function gpsUpdateUI() {
  const { distanceKm, elapsed } = app.gps;
  const shownDistance = distanceValue(distanceKm);
  const pace = shownDistance > 0.01 ? elapsed / shownDistance : 0;
  const distanceEl = $('#gps-distance');
  if (distanceEl) distanceEl.innerHTML = `${fmtNumber(shownDistance, 2)}<small> ${distanceUnit()}</small>`;
  const paceEl = $('#gps-pace');
  if (paceEl) paceEl.innerHTML = `${formatPace(pace)}<small> /${distanceUnit()}</small>`;
  const timeEl = $('#gps-time');
  if (timeEl) timeEl.textContent = fmtDuration(elapsed);
  const badge = $('.gps-badge');
  if (badge) badge.innerHTML = `<i></i>${app.gps.running ? 'Tracking live' : 'Ready to track'}`;
  const canvas = $('#gps-canvas');
  if (canvas) drawTrack(canvas, app.gps.points);
}

async function startGps() {
  if (app.gps.running) return;
  if (isNative()) {
    const perm = await tryPlugin('Geolocation', (g) => g.requestPermissions?.(), null);
    const state = perm?.location || perm?.coarseLocation;
    if (state === 'denied') { toast('Location permission denied. Enable it in phone settings.', 'error'); return; }
  } else if (!navigator.geolocation) {
    toast('Geolocation is not supported on this device.', 'error');
    return;
  }
  app.gps.points = [];
  app.gps.distanceKm = 0;
  app.gps.elapsed = 0;
  app.gps.startedAt = Date.now();
  app.gps.running = true;
  app.gps.lastError = false;
  const onPos = (position) => {
    const { latitude, longitude, accuracy } = position.coords || {};
    if (latitude == null || longitude == null) return;
    if (accuracy && accuracy > 80) return;
    const point = { lat: latitude, lng: longitude, accuracy, at: Date.now() };
    const previous = app.gps.points[app.gps.points.length - 1];
    if (!previous) {
      app.gps.points.push(point);
    } else {
      const delta = haversineKm(previous, point);
      if (delta >= 0.006) {
        app.gps.points.push(point);
        app.gps.distanceKm += delta;
        if (app.gps.points.length > 3000) app.gps.points.shift();
      }
    }
    gpsUpdateUI();
  };
  const onErr = (error) => {
    if (app.gps.lastError) return;
    app.gps.lastError = true;
    const code = error?.code;
    const message = code === 1 ? 'Location permission denied. Enable it in phone settings.' : 'Could not get a GPS fix. Move outdoors and try again.';
    toast(message, 'error');
    if (code === 1) { stopGpsTracking(); render(); }
  };
  if (isNative()) {
    const nativeId = await tryPlugin('Geolocation', (g) => g.watchPosition({ enableHighAccuracy: true }, (pos, err) => {
      if (err) return onErr(err);
      if (pos) onPos({ coords: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy } });
    }), null);
    if (nativeId != null) app.gps.watchId = { native: true, id: nativeId };
    else { toast('Could not start GPS on this device.', 'error'); app.gps.running = false; return; }
  } else {
    app.gps.watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  }
  app.gps.timer = setInterval(() => {
    app.gps.elapsed = (Date.now() - app.gps.startedAt) / 1000;
    gpsUpdateUI();
  }, 1000);
  if (store.settings.wakeLock) wakeLock.request();
  toast('GPS tracking started.');
  render();
}

async function stopGpsTracking() {
  if (app.gps.watchId != null) {
    const w = app.gps.watchId;
    if (w && w.native) await tryPlugin('Geolocation', (g) => g.clearWatch({ id: w.id }), null);
    else navigator.geolocation?.clearWatch(w);
    app.gps.watchId = null;
  }
  if (app.gps.timer) {
    clearInterval(app.gps.timer);
    app.gps.timer = null;
  }
  app.gps.running = false;
  wakeLock.release();
}

function resetGpsRoute() {
  app.gps.points = [];
  app.gps.distanceKm = 0;
  app.gps.elapsed = 0;
  app.gps.startedAt = 0;
}

function finishGpsRun() {
  const distance = app.gps.distanceKm;
  const elapsed = Math.round(app.gps.elapsed);
  stopGpsTracking();
  if (distance < 0.02 || elapsed < 10) {
    toast('Not enough distance to save this run.', 'warn');
    resetGpsRoute();
    render();
    return;
  }
  const weight = store.profile.weightKg || 70;
  const calories = Math.round((8 * 3.5 * weight * (elapsed / 60)) / 200);
  store.addExtraKm(distance);
  store.logWorkout({ name: 'GPS run', type: 'run', durationSec: elapsed, calories, km: distance });
  const shown = fmtNumber(distanceValue(distance), 2);
  speech.speak(`Run saved. ${shown} ${useImperial() ? 'miles' : 'kilometres'} in ${fmtLongDuration(elapsed)}.`);
  vibrate([80, 60, 80]);
  toast(`Run saved: ${shown} ${distanceUnit()}.`, 'info', 'map-pin');
  resetGpsRoute();
  render();
}

async function connectHeartRate() {
  try {
    await heartRate.connect();
    if (app.view === 'activity') render();
  } catch (error) {
    toast(error.message || 'Could not connect to a heart-rate strap.', 'error');
  }
}

/* ============================== Event wiring ============================== */

function bindEvents() {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('submit', onDocumentSubmit);
  document.addEventListener('change', onDocumentChange);
  document.addEventListener('input', onDocumentInput);
  document.addEventListener('keydown', onDocumentKeydown);
  window.addEventListener('hashchange', handleRoute);
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    app.installPrompt = event;
    if (app.view === 'settings') render();
  });
  window.addEventListener('appinstalled', () => {
    app.installPrompt = null;
    toast('Pulse installed. Launch it from your home screen.', 'info', 'check');
    render();
  });
  window.addEventListener('resize', debounce(() => {
    if (['home', 'activity', 'stats'].includes(app.view) && !app.session) render();
  }, 220));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      store.checkRollover();
      updateChrome();
    } else {
      store.save();
    }
  });
  window.addEventListener('pagehide', () => store.save());
  document.addEventListener('pointerdown', () => sound.unlock(), { once: true });
}

function onDocumentClick(event) {
  const actionEl = event.target.closest?.('[data-action]');
  const backdrop = event.target.closest?.('[data-modal-backdrop]');
  if (backdrop && event.target === backdrop) {
    closeModal();
    return;
  }
  const link = event.target.closest?.('a[href^="#/"]');
  if (link && !actionEl) {
    if (!app.session) closeModal(true);
    return;
  }
  if (!actionEl) return;
  if (actionEl.tagName === 'BUTTON' || actionEl.tagName === 'A') event.preventDefault();
  const action = actionEl.dataset.action;
  if (!action || actionEl.disabled) return;
  handleAction(action, actionEl, event).catch((error) => {
    console.error('Action failed:', action, error);
    toast(error.message || 'That action could not be completed.', 'error');
  });
}

function onDocumentSubmit(event) {
  const form = event.target;
  if (!form?.dataset?.form) return;
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form).entries());
  switch (form.dataset.form) {
    case 'profile-form': {
      const priorImperial = store.profile.units === 'imperial';
      const heightCm = priorImperial ? Number(data.height) * 2.54 : Number(data.height);
      const weightKg = priorImperial ? Number(data.weight) / 2.2046226218 : Number(data.weight);
      store.profile.name = String(data.name || '').trim().slice(0, 40);
      store.profile.age = clamp(Number(data.age) || 30, 10, 100);
      store.profile.sex = ['female', 'male', 'unspecified'].includes(data.sex) ? data.sex : 'unspecified';
      store.profile.heightCm = clamp(heightCm || 175, 100, 230);
      store.profile.weightKg = clamp(weightKg || 72, 20, 400);
      store.profile.units = data.units === 'imperial' ? 'imperial' : 'metric';
      store.commit('profile');
      toast('Profile saved.');
      render();
      break;
    }
    case 'goals-form': {
      store.goals.steps = clamp(Number(data.steps) || 8000, 1000, 50000);
      store.goals.burn = clamp(Number(data.burn) || 500, 100, 3000);
      store.goals.intake = clamp(Number(data.intake) || 2200, 800, 6000);
      store.goals.waterMl = clamp(Number(data.waterMl) || 2500, 500, 8000);
      store.goals.sleepH = clamp(Number(data.sleepH) || 8, 4, 12);
      store.goals.activeMin = clamp(Number(data.activeMin) || 30, 10, 300);
      store.commit('goals');
      toast('Daily goals saved.');
      render();
      break;
    }
    case 'manual-heart': {
      const bpm = Number(data.bpm);
      if (!Number.isFinite(bpm) || bpm < 30 || bpm > 240) {
        toast('Enter a heart rate between 30 and 240 bpm.', 'warn');
        break;
      }
      store.setHeart(Math.round(bpm));
      form.reset();
      toast('Heart rate saved.');
      render();
      break;
    }
    default:
      break;
  }
}

function onDocumentChange(event) {
  const target = event.target;
  if (!target) return;

  if (target.matches('[data-setting]')) {
    void handleSettingToggle(target);
    return;
  }

  if (target.matches('[data-setting-input]')) {
    const key = target.dataset.settingInput;
    let value = target.value;
    if (key === 'metronomeBpm') {
      value = clamp(Number(value) || 160, 60, 220);
      target.value = String(value);
      app.metronome.bpm = value;
      if (app.metronome.running) startMetronome();
    }
    store.settings[key] = value;
    store.saveSoon();
    return;
  }

  if (target.id === 'music-file-input') {
    const files = Array.from(target.files || []);
    target.value = '';
    void addMusicFiles(files);
    return;
  }

  if (target.id === 'settings-import') {
    const file = target.files?.[0];
    target.value = '';
    if (file) void importSettingsFile(file);
    return;
  }

  if (target.id === 'cadence-bpm') {
    const bpm = clamp(Number(target.value) || 160, 60, 220);
    target.value = String(bpm);
    app.metronome.bpm = bpm;
    store.settings.metronomeBpm = bpm;
    store.saveSoon();
    if (app.metronome.running) {
      target.blur();
      startMetronome();
    } else {
      const label = $('#cadence-number');
      if (label) label.textContent = String(bpm);
    }
    return;
  }
}

function onDocumentInput(event) {
  const target = event.target;
  if (!target) return;
  if (target.id === 'music-seek') {
    const ratio = clamp(Number(target.value) / 1000, 0, 1);
    music.seek(music.duration * ratio);
    return;
  }
  if (target.id === 'music-volume') {
    const volume = clamp(Number(target.value), 0, 100);
    music.setVolume(volume / 100);
    store.settings.musicVolume = volume;
    store.saveSoon();
    return;
  }
  if (target.id === 'voice-rate') {
    const rate = clamp(Number(target.value) || 1, 0.6, 1.6);
    store.settings.voiceRate = rate;
    speech.applySettings({ rate });
    const label = $('#voice-rate-value');
    if (label) label.textContent = `${fmtNumber(rate, 1)}x`;
    store.saveSoon();
  }
}

function onDocumentKeydown(event) {
  if (event.key === 'Escape') {
    if ($('.modal')) {
      event.preventDefault();
      closeModal();
      return;
    }
    if ($('#hear-overlay')) {
      event.preventDefault();
      closeHear();
      return;
    }
    return;
  }
  if (event.key !== ' ' && event.code !== 'Space') return;
  if (isTyping()) return;
  const tag = document.activeElement?.tagName;
  if (['BUTTON', 'A', 'SELECT'].includes(tag)) return;
  if (app.session?.timer) {
    event.preventDefault();
    app.session.timer.toggle();
    updateSessionUI(app.session.timer.state());
    return;
  }
  if (app.view === 'timer' && !$('.modal') && !$('#hear-overlay')) {
    const tv = ensureTimerView();
    if (tv.engine?.running || tv.stopwatch.handle) {
      event.preventDefault();
      toggleTimer();
    }
  }
}

async function handleSettingToggle(target) {
  const key = target.dataset.setting;
  const value = !!target.checked;
  if (key === 'notifications' && value) {
    if (!('Notification' in window)) {
      target.checked = false;
      toast('Notifications are not supported in this browser.', 'warn');
      return;
    }
    const permission = await Notification.requestPermission().catch(() => 'denied');
    if (permission !== 'granted') {
      target.checked = false;
      store.settings.notifications = false;
      store.commit('settings');
      toast('Notification permission was not granted.', 'warn');
      render();
      return;
    }
  }
  store.settings[key] = value;
  store.commit('settings');
  if (key === 'soundEnabled') {
    sound.enabled = value;
    if (!value) sound.stopMetronome();
  }
  if (key === 'wakeLock' && !value) wakeLock.release();
  if (key === 'voiceEnabled') speech.applySettings({ enabled: value });
  render();
}

async function addMusicFiles(files) {
  if (!files.length) return;
  toast(`Importing ${files.length} track${files.length === 1 ? '' : 's'}â€¦`, 'info', 'music');
  try {
    const result = await music.addFiles(files);
    const added = result?.added?.length ?? result?.added ?? files.length;
    toast(`${added} track${added === 1 ? '' : 's'} added.`, 'info', 'music');
    if (app.view === 'music') render();
  } catch (error) {
    console.error('Music import failed', error);
    toast(error.message || 'Could not import those files.', 'error');
  }
}

async function importSettingsFile(file) {
  try {
    const text = await readFileAsText(file);
    const parsed = JSON.parse(text);
    store.importData(parsed);
    if (app.timerView?.engine) stopTimerEngine();
    applyAppearance();
    speech.applySettings({ enabled: store.settings.voiceEnabled, rate: store.settings.voiceRate });
    sound.enabled = store.settings.soundEnabled;
    render();
    toast('Backup imported.', 'info', 'check');
  } catch (error) {
    console.error('Import failed', error);
    toast(error.message || 'This file could not be imported.', 'error');
  }
}

/* ============================== Notifications ============================== */

function checkReminder() {
  const settings = store.settings;
  if (!settings.notifications || !('Notification' in window) || Notification.permission !== 'granted') return;
  if (store.state.lastNotify === dateKey()) return;
  const [hours, minutes] = String(settings.reminderTime || '18:00').split(':').map(Number);
  const now = new Date();
  if (now.getHours() * 60 + now.getMinutes() < (hours || 18) * 60 + (minutes || 0)) return;
  const metrics = store.metrics();
  if (metrics.steps >= store.goals.steps) return;
  try {
    new Notification('Pulse check-in', {
      body: `${fmtInt(store.goals.steps - metrics.steps)} steps to go. A short walk would close the gap.`,
      icon: './assets/icon-192.png',
      badge: './assets/icon-192.png',
      tag: 'pulse-daily',
    });
    store.state.lastNotify = dateKey();
    store.saveSoon();
  } catch {
    /* notification failures are non-fatal */
  }
}

/* ============================== Subscriptions ============================== */

function bindSubscriptions() {
  store.subscribe((reason) => {
    if (reason === 'rollover') {
      updateChrome();
      toast('A new day starts. Goals reset.', 'info', 'sun');
    }
    if ($('#hear-overlay')) updateHearPanel();
    queueRender(reason);
  });

  music.addEventListener('change', (event) => {
    updateMusicChrome();
    const reason = event.detail?.reason;
    if (reason === 'error') {
      toast('That track could not be played. The file may have moved.', 'error');
      return;
    }
    if (reason === 'time') return;
    if (app.view === 'music' && !['meta'].includes(reason)) queueRender();
  });

  speech.addEventListener('start', () => {
    $('#hear-overlay')?.classList.add('speaking');
  });
  speech.addEventListener('end', () => {
    $('#hear-overlay')?.classList.remove('speaking');
  });

  heartRate.addEventListener('bpm', (event) => {
    const bpm = Number(event.detail?.bpm) || 0;
    if (!bpm) return;
    app.hr.lastBpm = bpm;
    $$('[data-live-hr]').forEach((el) => { el.innerHTML = `${bpm}<small>bpm</small>`; });
    const now = Date.now();
    if (now - (app.hr.lastCommit || 0) > 10000) {
      app.hr.lastCommit = now;
      store.setHeart(bpm);
    } else {
      store.setHeart(bpm, { commit: false });
    }
    if ($('#hear-overlay')) updateHearPanel();
  });

  heartRate.addEventListener('connected', (event) => {
    toast(`Heart-rate strap â€œ${event.detail?.name || 'monitor'}â€ connected.`, 'info', 'heart');
    if (app.view === 'activity') render();
  });

  heartRate.addEventListener('disconnected', () => {
    if (heartRate.connected) return;
    toast('Heart-rate strap disconnected.', 'info');
    if (app.view === 'activity') render();
  });
}

/* ============================== Boot ============================== */

function init() {
  applyAppearance();
  speech.applySettings({ enabled: store.settings.voiceEnabled, rate: store.settings.voiceRate });
  sound.enabled = store.settings.soundEnabled;
  music.setVolume(Number(store.settings.musicVolume ?? 80) / 100);
  bindEvents();
  bindSubscriptions();
  void music.init();
  if (!location.hash) history.replaceState(null, '', '#/home');
  handleRoute();
  checkReminder();
  setInterval(checkReminder, 60000);
  setTimeout(checkReminder, 4000);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('Service worker registration failed', error);
    });
  }
}

init();
