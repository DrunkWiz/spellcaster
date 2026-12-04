import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { initialPractice, LESSON, practiceStep, practiceView, type PracticeEvent, type PracticeState } from '../../src/core/practice';

const run = (events: PracticeEvent[], s: PracticeState = initialPractice()) => events.reduce((st, e) => practiceStep(st, e).state, s);

describe('practice progression', () => {
  it('gesture path: aim → grab → banish → undo completes, all via gesture', () => {
    const s = run([
      { type: 'aim', input: 'gesture' },
      { type: 'grab', input: 'gesture' },
      { type: 'banish', input: 'gesture' },
      { type: 'undo', input: 'gesture' },
    ]);
    expect(s.step).toBe('done');
    expect(s.ghost).toBe('field');
    expect(LESSON.every((k) => s.via[k] === 'gesture')).toBe(true);
    expect(practiceView(s, true).instruction).toContain('Practice complete using gesture controls');
  });

  it('mouse path: select → banish → undo completes, and the copy says gestures were NOT tested', () => {
    const s = run([
      { type: 'select', input: 'mouse' },
      { type: 'banish', input: 'mouse' },
      { type: 'undo', input: 'mouse' },
    ]);
    expect(s.step).toBe('done');
    expect(LESSON.every((k) => s.via[k] === 'mouse')).toBe(true);
    const copy = practiceView(s, false).instruction;
    expect(copy).toMatch(/doesn't test your gestures/);
    expect(copy).not.toMatch(/using gesture controls/);
  });

  it('mixed path is reported honestly (only the steps actually done by mouse are listed)', () => {
    const s = run([
      { type: 'aim', input: 'gesture' },
      { type: 'grab', input: 'gesture' },
      { type: 'banish', input: 'mouse' },
      { type: 'undo', input: 'gesture' },
    ]);
    expect(practiceView(s, true).instruction).toContain('for: flick.');
  });

  it('a jar counts as the throw step, and undo returns the ghost', () => {
    const s = run([{ type: 'select', input: 'mouse' }, { type: 'jar', input: 'mouse' }]);
    expect(s).toMatchObject({ step: 'undo', ghost: 'jarred' });
    expect(run([{ type: 'undo', input: 'mouse' }], s)).toMatchObject({ step: 'done', ghost: 'field' });
  });

  it('out-of-order events are safe: undo with the ghost on the field does nothing', () => {
    const r = practiceStep(initialPractice(), { type: 'undo', input: 'mouse' });
    expect(r.state).toEqual(initialPractice());
    expect(r.note).toMatch(/Nothing to undo/);
    expect(practiceStep(initialPractice(), { type: 'aim', input: 'gesture' }).state.step).toBe('pinch');
    // Aiming again once past the point step changes nothing.
    const later = run([{ type: 'select', input: 'mouse' }]);
    expect(practiceStep(later, { type: 'aim', input: 'gesture' }).state).toBe(later);
  });

  it('after completion the ghost can still be banished and returned (free play), step stays done', () => {
    const done = run([{ type: 'select', input: 'mouse' }, { type: 'banish', input: 'mouse' }, { type: 'undo', input: 'mouse' }]);
    const again = run([{ type: 'banish', input: 'gesture' }], done);
    expect(again).toMatchObject({ step: 'done', ghost: 'banished' });
    expect(again.via).toEqual(done.via); // free play never rewrites the record
  });

  it('property: any event sequence keeps a valid state; actions count only real practice changes', () => {
    const ev = fc.oneof(
      fc.constant<PracticeEvent>({ type: 'aim', input: 'gesture' }),
      fc.constant<PracticeEvent>({ type: 'grab', input: 'gesture' }),
      fc.constant<PracticeEvent>({ type: 'select', input: 'mouse' }),
      fc.constantFrom<PracticeEvent>(
        { type: 'banish', input: 'gesture' },
        { type: 'banish', input: 'mouse' },
        { type: 'jar', input: 'mouse' },
        { type: 'undo', input: 'gesture' },
        { type: 'undo', input: 'mouse' },
      ),
    );
    fc.assert(
      fc.property(fc.array(ev, { maxLength: 40 }), (events) => {
        let s = initialPractice();
        for (const e of events) {
          const before = s;
          s = practiceStep(s, e).state;
          expect(['point', 'pinch', 'flick', 'undo', 'done']).toContain(s.step);
          expect(s.actions - before.actions).toBe(before.ghost !== s.ghost ? 1 : 0);
          // The step never goes backwards.
          const r = (x: string) => ['point', 'pinch', 'flick', 'undo', 'done'].indexOf(x);
          expect(r(s.step)).toBeGreaterThanOrEqual(r(before.step));
          // Undo is the step only while the ghost is away.
          if (s.step === 'undo') expect(s.ghost).not.toBe('field');
          const v = practiceView(s, true);
          expect(v.number).toBeGreaterThanOrEqual(1);
          expect(v.number).toBeLessThanOrEqual(4);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('copy is input-specific: mouse copy never asks for a gesture', () => {
    let s = initialPractice();
    for (const e of [{ type: 'select', input: 'mouse' }, { type: 'banish', input: 'mouse' }] as PracticeEvent[]) {
      expect(practiceView(s, false).instruction).not.toMatch(/finger|fist|pinch thumb|throw your hand/i);
      s = practiceStep(s, e).state;
    }
    expect(practiceView(s, false).instruction).toBe('Press Undo (Ctrl Z).');
    expect(practiceView(s, true).instruction).toMatch(/fist/);
  });
});

describe('ghost ageing samples', () => {
  it('one sample per rot level, in order, labelled from the real thresholds', async () => {
    const { ageingSamples } = await import('../../src/core/practice');
    const { ROT_ORDER, rotForAge, ROT_THRESHOLDS } = await import('../../src/core/rot');
    const s = ageingSamples();
    expect(s.map((x) => x.rot)).toEqual(ROT_ORDER);
    expect(s.map((x) => x.range)).toEqual(['under 1 h', '1 h to 1 day', '1 day to 3 days', '3 days or more']);
    expect(s.every((x) => x.title.startsWith('Sample:') && x.tag.startsWith('sample ·') && x.id.startsWith('sample:'))).toBe(true);
    // The ranges agree with the rule they describe.
    expect(rotForAge(ROT_THRESHOLDS.stale - 1)).toBe('fresh');
    expect(rotForAge(ROT_THRESHOLDS.rotting - 1)).toBe('stale');
    expect(rotForAge(ROT_THRESHOLDS.dead - 1)).toBe('rotting');
    expect(rotForAge(ROT_THRESHOLDS.dead)).toBe('dead');
  });
});
