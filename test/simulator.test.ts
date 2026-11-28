import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { simulate, simulateSteps, settings, settle } from '../src/simulator.ts';
import type { RunResult } from '../src/simulator.ts';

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

test('pnpm dev が .env を読み、未指定値を補い、不正値を拒否する', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'konten-env-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  writeFileSync(join(cwd, 'package.json'), readFileSync('package.json'));
  symlinkSync(resolve('src'), join(cwd, 'src'), 'junction');
  const envPath = join(cwd, '.env');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SIM_')));
  const dev = () => JSON.parse(execFileSync('pnpm', ['--silent', 'dev'], {cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}));
  const fixture = 'SIM_PLAYERS=7\nSIM_FORMAT=3-east\nSIM_REPETITIONS=1\nSIM_SEED=18446744073709551615\n';
  writeFileSync(envPath, `${fixture}SIM_K=4\n`);
  const result = dev();
  assert.deepEqual(result, simulate(settings({players: 7, format: '3-east', repetitions: 1, seed: '18446744073709551615', k: 4})));
  writeFileSync(envPath, `${fixture}SIM_K=0x4\n`);
  assert.throws(dev, /Invalid SIM_K/);
});

test('中断した反復を .env なしで再開すると連続実行と一致する', {skip: process.platform === 'win32', timeout: 8000}, async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'konten-checkpoint-'));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  writeFileSync(join(cwd, 'package.json'), readFileSync('package.json'));
  symlinkSync(resolve('src'), join(cwd, 'src'), 'junction');
  const config = {players: 240, k: 4096, repetitions: 6, seed: '9876', noise: 75};
  const child = spawn('pnpm', ['--silent', 'simulate', '--checkpoint', 'state.json', JSON.stringify(config)],
    {cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe']});
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
  let stdout = '', stderr = '', interrupted = false;
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => {
    stderr += chunk;
    if (!interrupted && stderr.includes('Interrupt to save:')) {
      interrupted = true;
      process.kill(-child.pid!, 'SIGINT');
    }
  });
  const [code, signal] = await once(child, 'close');
  assert.ok(code === 130 || signal === 'SIGINT', stderr);
  assert.equal(stdout, '');
  const checkpoint = JSON.parse(readFileSync(join(cwd, 'state.json'), 'utf8'));
  assert.ok(checkpoint.active.round > 0 && checkpoint.active.round < config.k * 2, stderr);
  const resumed = execFileSync('pnpm', ['--silent', 'dev', '--resume', 'state.json'], {cwd, encoding: 'utf8'});
  assert.deepEqual(JSON.parse(resumed), simulate(settings(config)));
});

test('完了済み反復を保持し、次の反復の乱数列も再開後に一致する', () => {
  const config = settings({players: 12, k: 64, repetitions: 3, seed: '14'});
  const runs: RunResult[] = [];
  const steps = simulateSteps(config, runs);
  steps.next();
  steps.next();
  const step = steps.next();
  if (step.done) assert.fail('Expected a checkpoint');
  assert.equal(runs.length, 1);
  const state = JSON.parse(JSON.stringify(step.value()));
  const resumed = simulateSteps(config, runs, state);
  for (let result = resumed.next(); ; result = resumed.next()) {
    if (result.done) {
      assert.deepEqual(result.value, simulate(config));
      break;
    }
  }
});
