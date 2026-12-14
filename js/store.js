import { uid, dateKey, addDays, parseKey, clamp } from './utils.js';

export const STORAGE_KEY = 'pulse.sports.v1';

export const PLAN_COLORS = ['lime', 'cyan', 'orange', 'violet', 'red', 'teal'];

export const MEAL_PRESETS = [
  { name: 'Banana', kcal: 105, protein: 1.3, carbs: 27, fat: 0.4 },
  { name: 'Greek yogurt', kcal: 130, protein: 12, carbs: 8, fat: 5 },
  { name: 'Chicken & rice', kcal: 520, protein: 42, carbs: 58, fat: 12 },
  { name: 'Protein shake', kcal: 220, protein: 30, carbs: 12, fat: 5 },
  { name: 'Oats & berries', kcal: 330, protein: 11, carbs: 54, fat: 8 },
  { name: 'Eggs (2)', kcal: 156, protein: 13, carbs: 1, fat: 11 },
  { name: 'Salmon & veg', kcal: 460, protein: 38, carbs: 22, fat: 24 },
  { name: 'Coffee with milk', kcal: 45, protein: 2, carbs: 4, fat: 2 },
];

function ex(name, workSec, restSec, cue, reps = 0, mode = 'time') {
  return { id: uid('ex'), name, mode, workSec, reps, restSec, cue: cue || '' };
}

export function presetPlans() {
  return [
    {
      id: 'plan_foundation',
      name: 'Full Body Foundation',
      tag: 'Strength',
      color: 'lime',
      met: 6,
      description: 'A joint-friendly circuit that wakes up every major muscle group. Perfect for busy days.',
      exercises: [
        ex('Jumping jacks', 45, 15, 'Light bounce, keep breathing.'),
        ex('Bodyweight squats', 45, 15, 'Chest tall, knees track over toes.'),
        ex('Incline push-ups', 40, 15, 'Use a wall or bench if needed.'),
        ex('Reverse lunges', 45, 15, 'Alternate legs, stay balanced.'),
        ex('Glute bridges', 40, 15, 'Squeeze at the top for one second.'),
        ex('Plank', 40, 20, 'Brace your core and hold steady.'),
        ex('Standing march', 40, 0, 'Easy pace, arms swinging.'),
      ],
    },
    {
      id: 'plan_hiit',
      name: 'HIIT Inferno',
      tag: 'Cardio',
      color: 'orange',
      met: 9,
      description: 'Short, sharp intervals to spike your heart rate and torch calories. Give it everything.',
      exercises: [
        ex('Burpees', 30, 15, 'Pace yourself. Step back if you need to.'),
        ex('Mountain climbers', 30, 15, 'Fast knees, strong shoulders.'),
        ex('High knees', 30, 15, 'Quick feet, tall posture.'),
        ex('Squat jumps', 30, 15, 'Land soft, sink into the next rep.'),
        ex('Plank shoulder taps', 30, 15, 'Keep hips level.'),
        ex('Skater hops', 30, 15, 'Side to side, controlled landing.'),
        ex('Burpee to reach', 30, 0, 'Last push. Finish strong.'),
      ],
    },
    {
      id: 'plan_core',
      name: 'Core Crusher',
      tag: 'Core',
      color: 'violet',
      met: 5,
      description: 'A focused core session that trains your abs from every angle. No equipment needed.',
      exercises: [
        ex('Dead bug', 40, 15, 'Lower back stays glued to the floor.'),
        ex('Bicycle crunch', 40, 15, 'Slow and controlled, twist from the ribs.'),
        ex('Forearm plank', 45, 20, 'Squeeze glutes, breathe steadily.'),
        ex('Leg raises', 40, 20, 'Press your lower back down.'),
        ex('Russian twists', 40, 15, 'Rotate your torso, not just your arms.'),
        ex('Hollow hold', 30, 20, 'Find the hardest shape you can hold cleanly.'),
        ex('Side plank left', 30, 10, 'Stack your shoulders and hips.'),
        ex('Side plank right', 30, 0, 'Stay strong to the final second.'),
      ],
    },
    {
      id: 'plan_mobility',
      name: 'Morning Mobility',
      tag: 'Mobility',
      color: 'cyan',
      met: 3,
      description: 'Eight gentle minutes to unlock stiff hips, shoulders and spine before your day begins.',
      exercises: [
        ex('Cat-cow flow', 45, 10, 'Move with your breath.'),
        ex('Worlds greatest stretch', 60, 10, 'Reach long, rotate slowly.'),
        ex('Hip circles', 45, 10, 'Draw big smooth circles.'),
        ex('Shoulder rolls', 40, 10, 'Up, back and down.'),
        ex('Downward dog to cobra', 50, 10, 'Flowing between the two shapes.'),
        ex('Thread the needle', 50, 10, 'Switch sides halfway through.'),
        ex('Standing forward fold', 45, 0, 'Let your head hang heavy.'),
      ],
    },
    {
      id: 'plan_runner',
      name: "Runner's Circuit",
      tag: 'Endurance',
      color: 'teal',
      met: 7,
      description: 'Strength and stability for runners. Build the engine that keeps your stride healthy.',
      exercises: [
        ex('March in place', 60, 10, 'Warm up the hips and ankles.'),
        ex('Walking lunges', 45, 15, 'Long stride, upright torso.'),
        ex('Single-leg glute bridge', 40, 15, 'Switch legs halfway.'),
        ex('Calf raises', 45, 15, 'Rise high, lower slowly.'),
        ex('Lateral band walk', 40, 15, 'Stay low, push through the hips.'),
        ex('Wall sit', 45, 20, 'Thighs parallel to the floor.'),
        ex('Hamstring walkout', 40, 10, 'Small steps, big stretch.'),
      ],
    },
    {
      id: 'plan_express',
      name: '10 Minute Express',
      tag: 'Express',
      color: 'red',
      met: 7,
      description: 'When time is tight. Ten focused minutes, full-body effort, zero excuses.',
      exercises: [
        ex('Squat to reach', 40, 10, 'Reach tall at the top.'),
        ex('Push-ups', 35, 10, 'Any variation works.'),
        ex('Reverse lunge knee drive', 40, 10, 'Alternate sides.'),
        ex('Plank up-downs', 35, 10, 'Strong hips, no sagging.'),
        ex('Butt kicks', 35, 10, 'Quick turnover.'),
        ex('Squat pulse', 35, 10, 'Stay low and keep moving.'),
        ex('Standing knee to elbow', 35, 0, 'Controlled crunch at the top.'),
      ],
    },
  ];
}

export function defaultState() {
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    profile: {
      name: '',
      age: 30,
      sex: 'unspecified',
      heightCm: 175,
      weightKg: 72,
      units: 'metric',
    },
    goals: {
      steps: 8000,
      burn: 500,
      intake: 2200,
      waterMl: 2500,
      sleepH: 8,
      activeMin: 30,
    },
    settings: {
      theme: 'dark',
      accent: 'lime',
      voiceEnabled: true,
      voiceRate: 1,
      soundEnabled: true,
      wakeLock: true,
      notifications: false,
      reminderTime: '18:00',
      metronomeBpm: 160,
    },
    activePlanId: 'plan_foundation',
    plans: presetPlans(),
    days: {},
    lastNotify: '',
  };
}

function emptyDay() {
  return {
    steps: 0,
    extraKm: 0,
    waterMl: 0,
    sleepH: 0,
    weightKg: null,
    heartBpm: null,
    heartAt: null,
    meals: [],
    workouts: [],
    note: '',
    createdAt: new Date().toISOString(),
  };
}

function mergeState(saved) {
  const base = defaultState();
  if (!saved || typeof saved !== 'object') return base;
  const merged = {
    ...base,
    ...saved,
    profile: { ...base.profile, ...(saved.profile || {}) },
    goals: { ...base.goals, ...(saved.goals || {}) },
    settings: { ...base.settings, ...(saved.settings || {}) },
    days: saved.days && typeof saved.days === 'object' ? saved.days : {},
    plans: Array.isArray(saved.plans) && saved.plans.length ? saved.plans : base.plans,
  };
  for (const key of Object.keys(merged.days)) {
    merged.days[key] = { ...emptyDay(), ...merged.days[key] };
  }
  return merged;
}

class Store extends EventTarget {
  constructor() {
    super();
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    } catch {
      saved = null;
    }
    this.state = mergeState(saved);
    this._saveTimer = null;
    this._todayKey = dateKey();
    this.day(this._todayKey);
  }

  get profile() {
    return this.state.profile;
  }

  get goals() {
    return this.state.goals;
  }

  get settings() {
    return this.state.settings;
  }

  get plans() {
    return this.state.plans;
  }

  get activePlan() {
    return this.state.plans.find((p) => p.id === this.state.activePlanId) || this.state.plans[0] || null;
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch (err) {
      console.warn('Could not save data', err);
    }
  }

  saveSoon(delay = 700) {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.save(), delay);
  }

  emit(reason = 'change') {
    this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
  }

  commit(reason = 'change') {
    this.save();
    this.emit(reason);
  }

  subscribe(fn) {
    const handler = (event) => fn(event.detail?.reason || 'change');
    this.addEventListener('change', handler);
    return () => this.removeEventListener('change', handler);
  }

  checkRollover() {
    const current = dateKey();
    if (current !== this._todayKey) {
      this._todayKey = current;
      this.day(current);
      this.emit('rollover');
      return true;
    }
    return false;
  }

  day(key = dateKey()) {
    if (!this.state.days[key]) {
      this.state.days[key] = emptyDay();
    }
    const d = this.state.days[key];
    if (!Array.isArray(d.meals)) d.meals = [];
    if (!Array.isArray(d.workouts)) d.workouts = [];
    return d;
  }

  addSteps(count) {
    const n = Math.round(Number(count) || 0);
    if (!n) return;
    const d = this.day();
    d.steps = Math.max(0, d.steps + n);
    this.saveSoon();
    this.emit('steps');
  }

  setSteps(count) {
    const d = this.day();
    d.steps = Math.max(0, Math.round(Number(count) || 0));
    this.commit('steps');
  }

  addExtraKm(km) {
    const d = this.day();
    d.extraKm = Math.max(0, (d.extraKm || 0) + (Number(km) || 0));
    this.commit('distance');
  }

  addWater(ml) {
    const d = this.day();
    d.waterMl = clamp(d.waterMl + (Number(ml) || 0), 0, 20000);
    this.commit('water');
  }

  setSleep(hours) {
    const d = this.day();
    d.sleepH = clamp(Number(hours) || 0, 0, 24);
    this.commit('sleep');
  }

  setWeight(kg) {
    const d = this.day();
    const value = clamp(Number(kg) || 0, 20, 400);
    if (!value) return;
    d.weightKg = value;
    this.state.profile.weightKg = value;
    this.commit('weight');
  }

  setHeart(bpm, { commit = true } = {}) {
    const d = this.day();
    d.heartBpm = Math.round(Number(bpm) || 0);
    d.heartAt = Date.now();
    if (commit) this.commit('heart');
    else this.saveSoon();
  }

  setNote(note) {
    this.day().note = String(note || '').slice(0, 500);
    this.commit('note');
  }

  addMeal(meal) {
    const d = this.day();
    d.meals.push({
      id: uid('meal'),
      name: String(meal.name || 'Meal').slice(0, 80),
      kcal: Math.max(0, Math.round(Number(meal.kcal) || 0)),
      protein: Math.max(0, Number(meal.protein) || 0),
      carbs: Math.max(0, Number(meal.carbs) || 0),
      fat: Math.max(0, Number(meal.fat) || 0),
      at: Date.now(),
    });
    this.commit('meal');
  }

  removeMeal(id) {
    const d = this.day();
    d.meals = d.meals.filter((m) => m.id !== id);
    this.commit('meal');
  }

  logWorkout(workout) {
    const d = this.day();
    d.workouts.push({
      id: uid('wo'),
      name: String(workout.name || 'Workout').slice(0, 80),
      planId: workout.planId || null,
      type: workout.type || 'session',
      durationSec: Math.max(0, Math.round(Number(workout.durationSec) || 0)),
      calories: Math.max(0, Math.round(Number(workout.calories) || 0)),
      km: Math.max(0, Number(workout.km) || 0),
      at: Date.now(),
    });
    this.commit('workout');
  }

  deleteWorkout(id) {
    const d = this.day();
    d.workouts = d.workouts.filter((w) => w.id !== id);
    this.commit('workout');
  }

  savePlan(plan) {
    const index = this.state.plans.findIndex((p) => p.id === plan.id);
    const clean = {
      ...plan,
      id: plan.id || uid('plan'),
      name: String(plan.name || 'Untitled plan').slice(0, 60),
      tag: String(plan.tag || 'Custom').slice(0, 24),
      description: String(plan.description || '').slice(0, 240),
      met: clamp(Number(plan.met) || 6, 1, 15),
      color: PLAN_COLORS.includes(plan.color) ? plan.color : 'lime',
      exercises: (plan.exercises || []).map((item) => ({
        id: item.id || uid('ex'),
        name: String(item.name || 'Exercise').slice(0, 60),
        mode: item.mode === 'reps' ? 'reps' : 'time',
        workSec: clamp(Math.round(Number(item.workSec) || 40), 5, 600),
        reps: clamp(Math.round(Number(item.reps) || 10), 1, 200),
        restSec: clamp(Math.round(Number(item.restSec) || 0), 0, 300),
        cue: String(item.cue || '').slice(0, 160),
      })),
    };
    if (index >= 0) this.state.plans[index] = clean;
    else this.state.plans.push(clean);
    if (!this.state.activePlanId) this.state.activePlanId = clean.id;
    this.commit('plans');
    return clean;
  }

  duplicatePlan(id) {
    const source = this.state.plans.find((p) => p.id === id);
    if (!source) return null;
    const copy = {
      ...structuredClone(source),
      id: uid('plan'),
      name: `${source.name} copy`,
      exercises: source.exercises.map((item) => ({ ...item, id: uid('ex') })),
    };
    this.state.plans.push(copy);
    this.commit('plans');
    return copy;
  }

  deletePlan(id) {
    this.state.plans = this.state.plans.filter((p) => p.id !== id);
    if (this.state.activePlanId === id) {
      this.state.activePlanId = this.state.plans[0]?.id || null;
    }
    this.commit('plans');
  }

  setActivePlan(id) {
    if (!this.state.plans.some((p) => p.id === id)) return;
    this.state.activePlanId = id;
    this.commit('plans');
  }

  restorePresetPlans() {
    const existing = new Set(this.state.plans.map((p) => p.id));
    for (const plan of presetPlans()) {
      if (!existing.has(plan.id)) this.state.plans.push(plan);
    }
    this.commit('plans');
  }

  metrics(key = dateKey()) {
    const d = this.day(key);
    const profile = this.state.profile;
    const weightKg = d.weightKg || profile.weightKg || 70;
    const strideKm = (profile.heightCm * 0.415) / 100 / 1000;
    const stepKm = d.steps * strideKm;
    const distanceKm = stepKm + (d.extraKm || 0);
    const stepCalories = d.steps * weightKg * 0.0005;
    const workoutCalories = d.workouts.reduce((sum, w) => sum + (w.calories || 0), 0);
    const workoutSec = d.workouts.reduce((sum, w) => sum + (w.durationSec || 0), 0);
    const burned = Math.round(stepCalories + workoutCalories);
    const intake = d.meals.reduce(
      (acc, m) => {
        acc.kcal += m.kcal || 0;
        acc.protein += m.protein || 0;
        acc.carbs += m.carbs || 0;
        acc.fat += m.fat || 0;
        return acc;
      },
      { kcal: 0, protein: 0, carbs: 0, fat: 0 }
    );
    intake.kcal = Math.round(intake.kcal);
    const activeMin = Math.round(d.steps / 200 + workoutSec / 60);
    return {
      day: d,
      weightKg,
      distanceKm,
      stepKm,
      stepCalories: Math.round(stepCalories),
      workoutCalories,
      workoutSec,
      burned,
      intake,
      activeMin,
      net: intake.kcal - burned,
      waterMl: d.waterMl || 0,
      sleepH: d.sleepH || 0,
      steps: d.steps || 0,
      workouts: d.workouts || [],
      meals: d.meals || [],
    };
  }

  series(days = 7) {
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = addDays(new Date(), -i);
      const key = dateKey(date);
      out.push({ key, date, metrics: this.metrics(key) });
    }
    return out;
  }

  lastWeight() {
    const keys = Object.keys(this.state.days).sort().reverse();
    for (const key of keys) {
      const w = this.state.days[key]?.weightKg;
      if (w) return w;
    }
    return this.state.profile.weightKg;
  }

  weightSeries(days = 30) {
    const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const date = addDays(new Date(), -i);
      const key = dateKey(date);
      const d = this.state.days[key];
      if (d?.weightKg) out.push({ key, date, value: d.weightKg });
    }
    return out;
  }

  streak() {
    let count = 0;
    for (let i = 0; i < 366; i++) {
      const key = dateKey(addDays(new Date(), -i));
      const d = this.state.days[key];
      if (!d) break;
      const hit = (d.steps || 0) >= this.state.goals.steps * 0.4 || (d.workouts || []).length > 0;
      if (hit) count++;
      else if (i > 0) break;
      else break;
    }
    return count;
  }

  personalRecords() {
    let bestSteps = { key: null, value: 0 };
    let longestWorkout = { key: null, value: 0, name: '' };
    let mostCalories = { key: null, value: 0 };
    let totalWorkouts = 0;
    let totalMinutes = 0;
    for (const [key, d] of Object.entries(this.state.days)) {
      if ((d.steps || 0) > bestSteps.value) bestSteps = { key, value: d.steps || 0 };
      const m = this.metrics(key);
      if (m.burned > mostCalories.value) mostCalories = { key, value: m.burned };
      for (const w of d.workouts || []) {
        totalWorkouts++;
        totalMinutes += (w.durationSec || 0) / 60;
        if ((w.durationSec || 0) > longestWorkout.value) {
          longestWorkout = { key, value: w.durationSec || 0, name: w.name };
        }
      }
    }
    return { bestSteps, longestWorkout, mostCalories, totalWorkouts, totalMinutes: Math.round(totalMinutes) };
  }

  workoutHistory(limit = 60) {
    const list = [];
    for (const [key, d] of Object.entries(this.state.days)) {
      for (const w of d.workouts || []) {
        list.push({ ...w, dateKey: key });
      }
    }
    list.sort((a, b) => (b.at || 0) - (a.at || 0));
    return list.slice(0, limit);
  }

  expectedCaloriesFor(plan) {
    if (!plan) return 0;
    const activeSec = plan.exercises.reduce((sum, e) => sum + (e.mode === 'reps' ? e.reps * 3 : e.workSec), 0);
    const minutes = activeSec / 60;
    const met = Number(plan.met) || 6;
    return Math.round((met * 3.5 * (this.state.profile.weightKg || 70) * minutes) / 200);
  }

  planDuration(plan) {
    if (!plan) return 0;
    return plan.exercises.reduce((sum, e) => {
      const work = e.mode === 'reps' ? e.reps * 3 : e.workSec;
      return sum + work + (e.restSec || 0);
    }, 0);
  }

  exportData() {
    return {
      app: 'Pulse Sports',
      exportedAt: new Date().toISOString(),
      data: this.state,
    };
  }

  importData(payload) {
    const data = payload?.data && payload.data.profile ? payload.data : payload;
    if (!data || !data.profile) throw new Error('This file does not contain Pulse Sports data.');
    this.state = mergeState(data);
    this._todayKey = dateKey();
    this.commit('import');
  }

  reset() {
    const settings = { ...this.state.settings };
    this.state = defaultState();
    this.state.settings = settings;
    this._todayKey = dateKey();
    this.commit('reset');
  }

  fillDemoData() {
    const demoPlans = this.state.plans.length ? this.state.plans : presetPlans();
    const meals = MEAL_PRESETS;
    for (let i = 6; i >= 0; i--) {
      const date = addDays(new Date(), -i);
      const key = dateKey(date);
      const day = this.day(key);
      const base = 5200 + Math.round(Math.random() * 5200) + (i < 3 ? 900 : 0);
      day.steps = base;
      day.extraKm = i % 3 === 0 ? 2.4 + Math.random() * 3 : 0;
      day.waterMl = 1200 + Math.round(Math.random() * 1400);
      day.sleepH = 6.2 + Math.random() * 2.1;
      day.weightKg = Math.round((this.state.profile.weightKg + (Math.random() - 0.5) * 1.4) * 10) / 10;
      day.heartBpm = 62 + Math.round(Math.random() * 12);
      const plan = demoPlans[Math.floor(Math.random() * demoPlans.length)];
      if (i !== 5) {
        const duration = Math.round(this.planDuration(plan) * (0.7 + Math.random() * 0.5));
        day.workouts = [
          {
            id: uid('wo'),
            name: plan.name,
            planId: plan.id,
            type: 'session',
            durationSec: duration,
            calories: Math.round((plan.met * 3.5 * this.state.profile.weightKg * (duration / 60)) / 200),
            km: 0,
            at: date.getTime() + 16 * 3600 * 1000,
          },
        ];
      }
      day.meals = meals.slice(0, 2 + Math.floor(Math.random() * 3)).map((m) => ({
        ...m,
        id: uid('meal'),
        at: date.getTime() + 8 * 3600 * 1000,
      }));
      day.note = '';
    }
    this.commit('demo');
  }
}

export const store = new Store();
