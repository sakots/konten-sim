import { loadEnvFile } from 'node:process';
import { runCheckpointed } from './checkpoint.ts';
import { comparisons, settings, simulate } from './simulator.ts';

const envKeys = {
  SIM_PLAYERS: 'players',
  SIM_FORMAT: 'format',
  SIM_SKILL: 'skill',
  SIM_NOISE: 'noise',
  SIM_UPPER_PERCENT: 'upperPercent',
  SIM_K: 'k',
  SIM_REPETITIONS: 'repetitions',
  SIM_SEED: 'seed',
  SIM_SAINT3_INITIAL: 'saint3Initial',
} as const;

function envSettings() {
  const config: Record<string, string | number> = {};
  for (const [variable, key] of Object.entries(envKeys)) {
    const value = process.env[variable];
    if (value === undefined) continue;
    if (key === 'format' || key === 'skill' || key === 'seed') {
      config[key] = value;
    } else {
      if (!/^\d+$/.test(value)) throw new Error(`Invalid ${variable}: expected a decimal integer`);
      config[key] = Number(value);
    }
  }
  return config;
}

try {
  const args = process.argv.slice(2);
  const useEnv = args[0] === '--env';
  if (useEnv) args.shift();
  const compare = args[0] === '--compare';
  if (compare) args.shift();
  const mode = args[0] === '--checkpoint' || args[0] === '--resume' ? args.shift() : undefined;
  const path = mode ? args.shift() : undefined;
  if ((mode && !path) || (mode === '--resume' && (compare || args.length)) || args.length > (useEnv ? 0 : 1)) {
    throw new Error('Usage: pnpm dev [--compare] [--checkpoint FILE] | pnpm dev --resume FILE (simulate also accepts settings JSON)');
  }
  let result;
  if (mode === '--resume' && path) {
    result = await runCheckpointed(path);
  } else {
    if (useEnv) loadEnvFile('.env');
    const config = settings(useEnv ? envSettings() : args.length ? JSON.parse(args[0]) : {});
    result = path ? await runCheckpointed(path, config, compare) : compare ? comparisons(config).map(simulate) : simulate(config);
  }
  if (result !== undefined) console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
