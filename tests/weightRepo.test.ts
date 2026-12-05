import { describe, expect, it } from 'vitest';
import {
  deleteWeight,
  getLatestWeight,
  getSettings,
  getWeightForDate,
  listWeights,
  listWeightsBetween,
  restoreWeight,
  saveSettings,
  undoWeightSave,
  updateWeight,
  upsertWeight,
} from '../src/db/repo';

describe('weights repo', () => {
  it('creates one entry per date and overwrites the same date (unique index never throws)', async () => {
    const first = await upsertWeight({ date: '2026-12-05', weightLb: 182.44 });
    expect(first.previous).toBeUndefined();
    expect(first.entry).toMatchObject({ date: '2026-12-05', weightLb: 182.4 });

    const second = await upsertWeight({ date: '2026-12-05', weightLb: 181.6 });
    expect(second.previous?.weightLb).toBe(182.4);
    expect(second.entry.id).toBe(first.entry.id);
    expect(second.entry.createdAt).toBe(first.entry.createdAt);

    const all = await listWeights();
    expect(all).toHaveLength(1);
    expect(all[0].weightLb).toBe(181.6);
  });

  it('keeps the note unless one is given; blank clears it', async () => {
    await upsertWeight({ date: '2026-12-05', weightLb: 182, note: '  after run ' });
    expect((await getWeightForDate('2026-12-05'))?.note).toBe('after run');
    await upsertWeight({ date: '2026-12-05', weightLb: 181 });
    expect((await getWeightForDate('2026-12-05'))?.note).toBe('after run');
    await upsertWeight({ date: '2026-12-05', weightLb: 181, note: '' });
    expect((await getWeightForDate('2026-12-05'))?.note).toBeUndefined();
  });

  it('undo of a save removes a new entry or restores the overwritten one', async () => {
    const created = await upsertWeight({ date: '2026-12-04', weightLb: 183 });
    const overwritten = await upsertWeight({ date: '2026-12-04', weightLb: 185 });
    await undoWeightSave(overwritten);
    expect((await getWeightForDate('2026-12-04'))?.weightLb).toBe(183);
    await undoWeightSave(created);
    expect(await listWeights()).toEqual([]);
  });

  it('refuses out-of-range weights and bad dates', async () => {
    await expect(upsertWeight({ date: '2026-12-05', weightLb: 49 })).rejects.toThrow(RangeError);
    await expect(upsertWeight({ date: '2026-12-05', weightLb: 701 })).rejects.toThrow(RangeError);
    await expect(upsertWeight({ date: '2026-02-30', weightLb: 180 })).rejects.toThrow(RangeError);
    expect(await listWeights()).toEqual([]);
  });

  it('updates weight and note, keeping the date', async () => {
    const { entry } = await upsertWeight({ date: '2026-12-03', weightLb: 180 });
    const next = await updateWeight(entry.id, { weightLb: 179.25, note: 'travel' });
    expect(next).toMatchObject({ date: '2026-12-03', weightLb: 179.3, note: 'travel' });
    await expect(updateWeight(entry.id, { weightLb: 20 })).rejects.toThrow(RangeError);
    const cleared = await updateWeight(entry.id, { note: undefined });
    expect(cleared.note).toBeUndefined();
  });

  it('delete + restore puts it back; a newer weigh-in on that day wins', async () => {
    const { entry } = await upsertWeight({ date: '2026-12-02', weightLb: 181 });
    const deleted = await deleteWeight(entry.id);
    expect(await listWeights()).toEqual([]);
    expect(await restoreWeight(deleted!)).toBe(true);
    expect(await listWeights()).toEqual([entry]);

    await deleteWeight(entry.id);
    await upsertWeight({ date: '2026-12-02', weightLb: 179 });
    expect(await restoreWeight(deleted!)).toBe(false);
    const all = await listWeights();
    expect(all).toHaveLength(1);
    expect(all[0].weightLb).toBe(179);
  });

  it('lists oldest first, by range, and finds the latest', async () => {
    for (const [date, lb] of [
      ['2026-12-05', 180],
      ['2026-11-01', 186],
      ['2026-11-20', 183],
    ] as const) {
      await upsertWeight({ date, weightLb: lb });
    }
    expect((await listWeights()).map((e) => e.date)).toEqual([
      '2026-11-01',
      '2026-11-20',
      '2026-12-05',
    ]);
    expect((await listWeightsBetween('2026-11-01', '2026-11-20')).map((e) => e.weightLb)).toEqual([
      186, 183,
    ]);
    expect(await listWeightsBetween('2026-12-06', '2026-12-01')).toEqual([]);
    expect((await getLatestWeight())?.date).toBe('2026-12-05');
  });

  it('saves and clears the goal weight in settings', async () => {
    await saveSettings({ goalWeightLb: 175 });
    expect((await getSettings()).goalWeightLb).toBe(175);
    await saveSettings({ goalWeightLb: undefined });
    expect('goalWeightLb' in (await getSettings())).toBe(false);
    await expect(saveSettings({ goalWeightLb: 10 })).rejects.toThrow(RangeError);
  });
});
