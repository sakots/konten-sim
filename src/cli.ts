import { comparisons, settings, simulate } from './simulator.ts';

try {
  const args = process.argv.slice(2);
  const compare = args[0] === '--compare';
  if (compare) args.shift();
  if (args.length > 1) throw new Error('Usage: pnpm simulate [--compare] [settings JSON]');
  const config = settings(args.length ? JSON.parse(args[0]) : {});
  const result = compare ? comparisons(config).map(simulate) : simulate(config);
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
