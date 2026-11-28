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
  if (useEnv && args.length) throw new Error('Usage: pnpm dev [--compare]');
  if (args.length > 1) throw new Error('Usage: pnpm simulate [--compare] [settings JSON]');
  const config = settings(useEnv ? envSettings() : args.length ? JSON.parse(args[0]) : {});
  const result = compare ? comparisons(config).map(simulate) : simulate(config);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
