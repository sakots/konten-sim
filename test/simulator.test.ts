import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { simulate, settings, settle } from '../src/simulator.ts';

test('昇降段は境界を区別し移動先の初期値を使う', () => {
  assert.deepEqual(settle(0, 20_000, 4500), [1, 0]);
  assert.deepEqual(settle(4, 0, 4500), [4, 0]);
  assert.deepEqual(settle(3, -1, 4500), [3, 0]);
  assert.deepEqual(settle(15, -1, 4500), [14, 4_500_000]);
  assert.deepEqual(settle(15, 200, 4500), [16, 100]);
  assert.deepEqual(settle(34, 201, 4500), [34, 200]);
});

test('実験延長で共通の観測点が変わらず、人数と対局枠が保存される', () => {
  const base = settings({players: 13, k: 32, repetitions: 2, seed: '42'});
  const short = simulate(base);
  const long = simulate({...base, k: 64});
  assert.deepEqual(short, simulate(base));
  for (const [i, run] of short.runs.entries()) {
    assert.deepEqual(run.snapshots[3], long.runs[i].snapshots[1]);
    for (const snapshot of run.snapshots) {
      assert.equal(snapshot.ranks.reduce((a, b) => a + b), base.players);
      assert.equal(snapshot.konten, snapshot.ranks.slice(15).reduce((a, b) => a + b) / base.players);
    }
    assert.equal(run.rooms.reduce((sum, room) => sum + room.tables * 4 + room.skipped, 0), base.players * 64);
    assert.ok(run.rooms.reduce((sum, room) => sum + room.tables, 0) > 0);
  }
});

test('CLIで三麻と比較シナリオを実行できる', () => {
  const result = JSON.parse(execFileSync(process.execPath, ['src/cli.ts', '--compare', '{"players":7,"k":4,"repetitions":1,"format":"3-east"}'], {encoding:'utf8'}));
  assert.equal(result[0].settings.format, '3-east');
  assert.equal(result[0].rounds, 8);
  assert.deepEqual(new Set(result.map((x: {settings: {format: string}}) => x.settings.format)), new Set(['3-east','3-south','4-east','4-south']));
  assert.equal(result[0].runs[0].rooms.reduce((sum: number, room: {tables: number; skipped: number}) => sum + room.tables * 3 + room.skipped, 0), 56);
});
