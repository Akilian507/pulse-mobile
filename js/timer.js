/**
 * Drift-free sequence timer built on elapsed wall-clock time.
 * Segments can represent prepare / work / rest phases, interval rounds or a
 * plan workout. It keeps running when the tab is hidden and catches up.
 */
export class SequenceTimer extends EventTarget {
  constructor({ segments = [], onUpdate, onSegment, onSecond, onFinish, onState } = {}) {
    super();
    this.segments = segments.filter((s) => Number(s.seconds) > 0);
    this.totalDuration = this.segments.reduce((sum, s) => sum + Number(s.seconds), 0);
    this.onUpdate = onUpdate || null;
    this.onSegment = onSegment || null;
    this.onSecond = onSecond || null;
    this.onFinish = onFinish || null;
    this.onState = onState || null;
    this.index = -1;
    this.running = false;
    this.paused = false;
    this.totalElapsed = 0;
    this.startedAt = 0;
    this.lastWhole = null;
    this._handle = null;
  }

  get position() {
    if (this.running && !this.paused) {
      return Math.min(this.totalDuration, this.totalElapsed + (performance.now() - this.startedAt) / 1000);
    }
    return Math.min(this.totalDuration, this.totalElapsed);
  }

  get segment() {
    return this.segments[Math.max(0, this.index)] || null;
  }

  get remaining() {
    const state = this.state();
    return state.remaining;
  }

  _locate(position) {
    let acc = 0;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      if (position < acc + seg.seconds || i === this.segments.length - 1) {
        return { index: i, offset: acc, within: Math.min(seg.seconds, Math.max(0, position - acc)) };
      }
      acc += seg.seconds;
    }
    return { index: Math.max(0, this.segments.length - 1), offset: 0, within: 0 };
  }

  _startOf(index) {
    return this.segments.slice(0, Math.max(0, index)).reduce((sum, s) => sum + s.seconds, 0);
  }

  _endOf(index) {
    return this._startOf(index) + (this.segments[index]?.seconds || 0);
  }

  state() {
    const position = this.position;
    const { index, within } = this._locate(position);
    const segment = this.segments[index] || null;
    const segmentRemaining = segment ? Math.max(0, segment.seconds - within) : 0;
    return {
      index,
      segment,
      position,
      totalDuration: this.totalDuration,
      totalRemaining: Math.max(0, this.totalDuration - position),
      remaining: segmentRemaining,
      progress: this.totalDuration ? Math.min(1, position / this.totalDuration) : 0,
      segmentProgress: segment ? Math.min(1, within / segment.seconds) : 0,
      paused: this.paused,
      running: this.running,
    };
  }

  _loop() {
    clearInterval(this._handle);
    this._handle = setInterval(() => this._sync(), 100);
  }

  _sync() {
    if (!this.segments.length) return;
    if (!this.running) return;
    if (!this.paused && this.position >= this.totalDuration - 0.0001) {
      this._complete();
      return;
    }
    const state = this.state();
    const { index, segment } = state;
    if (index !== this.index) {
      this.index = index;
      this.lastWhole = null;
      this.onSegment?.(segment, index, this);
      this.dispatchEvent(new CustomEvent('segment', { detail: { segment, index } }));
    }
    this.onUpdate?.(state);
    if (!this.paused) {
      const whole = Math.ceil(state.remaining);
      if (whole !== this.lastWhole) {
        this.lastWhole = whole;
        this.onSecond?.(whole, segment, this);
      }
    }
  }

  start() {
    if (!this.segments.length) return;
    if (this.running) this.stop();
    this.index = -1;
    this.totalElapsed = 0;
    this.startedAt = performance.now();
    this.running = true;
    this.paused = false;
    this.lastWhole = null;
    this.onState?.('started');
    this._loop();
    this._sync();
  }

  pause() {
    if (!this.running || this.paused) return;
    this.totalElapsed = this.position;
    this.paused = true;
    clearInterval(this._handle);
    this._handle = null;
    this.onState?.('paused');
    this._sync();
    this.dispatchEvent(new CustomEvent('pause'));
  }

  resume() {
    if (!this.running || !this.paused) return;
    this.startedAt = performance.now();
    this.paused = false;
    this.onState?.('resumed');
    this._loop();
    this._sync();
    this.dispatchEvent(new CustomEvent('resume'));
  }

  toggle() {
    if (this.paused) this.resume();
    else this.pause();
  }

  skip() {
    if (!this.running) return;
    const end = this._endOf(this.index);
    this.totalElapsed = Math.min(this.totalDuration, end);
    this.startedAt = performance.now();
    this.lastWhole = null;
    if (this.totalElapsed >= this.totalDuration - 0.0001) {
      this._complete();
      return;
    }
    this._sync();
  }

  back() {
    if (!this.running) return;
    const state = this.state();
    const start = this._startOf(state.index);
    const target = state.position - start > 2.5 ? start : this._startOf(Math.max(0, state.index - 1));
    this.totalElapsed = Math.max(0, target);
    this.startedAt = performance.now();
    this.lastWhole = null;
    this._sync();
  }

  stop() {
    const wasRunning = this.running;
    this.running = false;
    this.paused = false;
    clearInterval(this._handle);
    this._handle = null;
    if (wasRunning) this.onState?.('stopped');
    this.dispatchEvent(new CustomEvent('stop'));
  }

  _complete() {
    this.totalElapsed = this.totalDuration;
    this.running = false;
    this.paused = false;
    clearInterval(this._handle);
    this._handle = null;
    this.onUpdate?.(this.state());
    this.onState?.('finished');
    this.onFinish?.({ durationSec: Math.round(this.totalDuration) });
    this.dispatchEvent(new CustomEvent('finish'));
  }

  dispose() {
    this.stop();
  }
}

export function buildIntervalSegments(config) {
  const rounds = Math.max(1, Math.round(config.rounds || 1));
  const work = Math.max(5, Math.round(config.work || 30));
  const rest = Math.max(0, Math.round(config.rest ?? 15));
  const prepare = Math.max(0, Math.round(config.prepare ?? 10));
  const restAfterLast = !!config.restAfterLast;
  const segments = [];
  if (prepare > 0) {
    segments.push({
      type: 'prepare',
      label: 'Get ready',
      sublabel: `${rounds} round${rounds === 1 ? '' : 's'} coming up`,
      seconds: prepare,
      meta: { round: 0, rounds },
    });
  }
  for (let round = 1; round <= rounds; round++) {
    segments.push({
      type: 'work',
      label: 'Work',
      sublabel: `Round ${round} of ${rounds}`,
      seconds: work,
      meta: { round, rounds },
    });
    if (rest > 0 && (round < rounds || restAfterLast)) {
      segments.push({
        type: 'rest',
        label: 'Rest',
        sublabel: round < rounds ? `Next: round ${round + 1} of ${rounds}` : 'You made it',
        seconds: rest,
        meta: { round, rounds },
      });
    }
  }
  return segments;
}

export function buildPlanSegments(plan, { prepare = 5 } = {}) {
  if (!plan?.exercises?.length) return [];
  const segments = [];
  const total = plan.exercises.length;
  const first = plan.exercises[0];
  if (prepare > 0) {
    segments.push({
      type: 'prepare',
      label: 'Get ready',
      sublabel: `First up: ${first.name}`,
      seconds: prepare,
      meta: { round: 0, total },
    });
  }
  plan.exercises.forEach((exercise, i) => {
    const workSeconds =
      exercise.mode === 'reps' ? Math.max(10, Math.round((exercise.reps || 10) * 3)) : exercise.workSec || 40;
    segments.push({
      type: 'work',
      label: exercise.name,
      sublabel: exercise.mode === 'reps' ? `${exercise.reps || 10} reps` : `${workSeconds} seconds`,
      seconds: workSeconds,
      meta: { exercise, index: i, total, round: i + 1, cue: exercise.cue },
    });
    const next = plan.exercises[i + 1];
    if (exercise.restSec > 0 && next) {
      segments.push({
        type: 'rest',
        label: 'Rest',
        sublabel: `Next: ${next.name}`,
        seconds: exercise.restSec,
        meta: { index: i, total, round: i + 1, next },
      });
    }
  });
  return segments;
}
