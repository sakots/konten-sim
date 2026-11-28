import { constants, accessSync, existsSync, linkSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { comparisons, settings, simulateSteps } from './simulator.ts';
import type { RoundCheckpoint, RunResult, Settings, SimulationResult } from './simulator.ts';

const version = 1;
type Checkpoint = {
  version: number;
  base: Settings;
  compare: boolean;
  completed: SimulationResult[];
  runs: RunResult[];
  active?: RoundCheckpoint;
};

function load(path: string): Checkpoint {
  const checkpoint: Checkpoint = JSON.parse(readFileSync(path, 'utf8'));
  if (checkpoint?.version !== version) throw new Error(`Unsupported checkpoint version: ${path}`);
  if (typeof checkpoint.compare !== 'boolean' || !Array.isArray(checkpoint.completed) || !Array.isArray(checkpoint.runs) || !checkpoint.active) {
    throw new Error(`Invalid checkpoint: ${path}`);
  }
  checkpoint.base = settings(checkpoint.base);
  return checkpoint;
}

function save(path: string, checkpoint: Checkpoint, replace: boolean) {
  const temporary = mkdtempSync(join(dirname(path), '.konten-'));
  const file = join(temporary, 'checkpoint.json');
  try {
    writeFileSync(file, JSON.stringify(checkpoint), {mode: 0o600});
    // Publish only the complete file. A fresh run must not replace another run's checkpoint.
    if (replace) renameSync(file, path);
    else linkSync(file, path);
  } finally {
    rmSync(temporary, {recursive: true, force: true});
  }
}

export async function runCheckpointed(path: string, base?: Settings, compare = false) {
  const resume = base === undefined;
  if (!resume && existsSync(path)) throw new Error(`Checkpoint already exists: ${path}`);
  accessSync(dirname(path), constants.W_OK);
  const job: Checkpoint = base ? {version, base, compare, completed: [], runs: []} : load(path);
  const scenarios = job.compare ? comparisons(job.base) : [job.base];
  const current = scenarios[job.completed.length];
  if (!current || job.runs.length >= current.repetitions || (job.active && (
    !Number.isInteger(job.active.round) || job.active.round < 1 || job.active.round > 2 * current.k ||
    job.active.random?.length !== 4 ||
    [job.active.ranks, job.active.values, job.active.lateGames, job.active.reached, job.active.played]
      .some(values => !Array.isArray(values) || values.length !== current.players)
  ))) throw new Error(`Invalid checkpoint progress: ${path}`);

  let exitCode = 0;
  const interrupt = () => { exitCode ||= 130; };
  const terminate = () => { exitCode ||= 143; };
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    console.error(`Interrupt to save: ${path}`);
    while (job.completed.length < scenarios.length) {
      const steps = simulateSteps(scenarios[job.completed.length], job.runs, job.active);
      let step = steps.next();
      while (!step.done) {
        // Let Node dispatch signals between chunks, never within a round.
        await setImmediate();
        if (exitCode) {
          job.active = step.value();
          save(path, job, resume);
          console.error(`Checkpoint saved: ${path} (scenario ${job.completed.length + 1}, repetition ${job.runs.length + 1}, round ${job.active.round})`);
          process.exitCode = exitCode;
          return;
        }
        step = steps.next();
      }
      job.completed.push(step.value);
      job.runs = [];
      job.active = undefined;
    }
    return job.compare ? job.completed : job.completed[0];
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}
