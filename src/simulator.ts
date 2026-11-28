// Format order: four-player east/south, then three-player east/south.
const formats = ['4-east', '4-south', '3-east', '3-south'] as const;
export type Settings = {
  players: number; format: typeof formats[number]; skill: 'equal' | 'mixed';
  noise: number; upperPercent: number; k: number; repetitions: number;
  seed: string; saint3Initial: number;
};
const defaults: Settings = {players:240, format:'4-south', skill:'equal', noise:50,
  upperPercent:75, k:4096, repetitions:64, seed:'0', saint3Initial:4500};
export function settings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Expected a JSON settings object');
  for (const key of Object.keys(raw)) if (!Object.hasOwn(defaults, key)) throw new Error(`Unknown setting: ${key}`);
  const s = {...defaults, ...raw};
  if (!formats.includes(s.format) || !['equal','mixed'].includes(s.skill)) throw new Error('Invalid format or skill');
  for (const [key, min, max] of [
    ['players', Number(s.format[0]), 0x7fffffff], ['noise', 0, 1_000_000],
    ['upperPercent', 0, 100], ['k', 4, 0x3fffffff], ['repetitions', 1, 0x7fffffff],
  ] as const) {
    if (!Number.isSafeInteger(s[key]) || s[key] < min || s[key] > max) throw new Error(`Invalid ${key}`);
  }
  if (s.k % 4 || !Number.isSafeInteger(s.players * 2 * s.k) || ![4000, 4500].includes(s.saint3Initial)) throw new Error('Invalid k, population-round product, or saint3Initial');
  if (typeof s.seed !== 'string' || !/^\d{1,20}$/.test(s.seed) || BigInt(s.seed) > 0xffffffffffffffffn) throw new Error('Invalid seed');
  return s;
}

// Rank indices: 0–14 are beginner through Saint, 15–34 are Konten Lv1–20.
const initial = [0,0,0,300,400,500,600,700,1000,1400,1600,1800,2000,3000];
const promotion = [20,80,200,600,800,1000,1200,1400,2000,2800,3200,3600,4000,6000,9000];
const bonuses = [
  [[25,10,-5],[35,15,-5],[55,25,-5],[70,35,-5],[75,35,-5]],
  [[35,15,-5],[55,25,-5],[95,45,-5],[125,60,-5],[135,65,-5]],
  [[30,0],[45,0],[70,0],[90,0],[135,0]],
  [[45,0],[75,0],[120,0],[175,0],[255,0]],
];
const last = [
  [15,15,15,25,35,45,55,65,75,95,105,115,125,135,145],
  [15,15,15,35,55,75,95,115,135,180,195,210,225,240,255],
  [15,15,15,25,35,45,55,65,75,95,110,125,140,155,175],
  [15,15,15,35,55,75,95,115,135,180,205,230,255,280,305],
];
const orbs = [[3,1,-1,-3],[5,2,-2,-5],[3,0,-3],[5,0,-5]];
const roomNames = ['bronze','silver','gold','jade','throne'];
const rankNames = [...['初心','雀士','雀傑','雀豪','雀聖'].flatMap(name => [1,2,3].map(n => `${name}★${n}`)),
  ...Array.from({length:20}, (_, i) => `魂天Lv${i+1}`)];

function nextRank(rank: number, value: number): number {
  if (value < 0 && rank >= 4) return rank - 1;
  if (rank < 34 && value >= (rank < 15 ? promotion[rank] * 1000 : 200)) return rank + 1;
  return rank;
}
function nextValue(rank: number, next: number, value: number, saint3: number): number {
  if (next !== rank) return next >= 15 ? 100 : (next === 14 ? saint3 : initial[next]) * 1000;
  return rank < 4 ? Math.max(0, value) : rank === 34 ? Math.min(200, value) : value;
}
export function settle(rank: number, value: number, saint3: number): [number, number] {
  const next = nextRank(rank, value);
  return [next, nextValue(rank, next, value, saint3)];
}

const u64 = (x: bigint) => BigInt.asUintN(64, x);
function splitMix(seed: bigint) {
  return () => {
    seed = u64(seed + 0x9e3779b97f4a7c15n);
    let z = u64((seed ^ (seed >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = u64((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  };
}
type RandomState = [number, number, number, number];
type Random = {draw: (bound: number) => number; state: () => RandomState};

function random([a, b, c, d]: RandomState): Random {
  const draw = (bound: number) => {
    const limit = 0x100000000 - (0x100000000 % bound);
    for (;;) {
      const x = Math.imul(b, 5);
      const result = Math.imul((x << 7) | (x >>> 25), 9) >>> 0;
      const t = b << 9;
      c ^= a; d ^= b; b ^= c; a ^= d; c ^= t;
      d = (d << 11) | (d >>> 21);
      if (result < limit) return result % bound;
    }
  };
  return {draw, state: (): RandomState => [a, b, c, d]};
}

type Snapshot = {round: number; ranks: number[]; konten: number};
type RoomStats = {name: string; tables: number; skipped: number};
export type RoundCheckpoint = {
  round: number; random: RandomState;
  ranks: number[]; values: number[]; lateGames: number[]; reached: number[]; played: number[];
  rankCounts: number[]; rooms: RoomStats[]; snapshots: Snapshot[];
  konten: number; ever: number; firstMajority: number | null; stalledAt: number | null;
  early: number; lateFirst: number; lateSecond: number;
};

export type RunResult = {
  snapshots: Snapshot[]; ever: number; firstMajority: number | null; stalledAt: number | null;
  rooms: RoomStats[]; lateGames: {min: number; median: number; max: number; zero: number};
  averages: {early: number; lateFirst: number; lateSecond: number; late: number};
};
export type SimulationResult = {
  settings: Settings; rulesVersion: string; rounds: number; rankNames: string[]; runs: RunResult[];
  summary: {
    mean: number; interval95: [number, number]; decision: 'above' | 'not-above' | 'inconclusive';
    stable: boolean; differences: {horizon: number; late: number}; inactiveRuns: number; allPlayersActive: boolean;
  };
};

function* run(s: Settings, rng: Random, saved?: RoundCheckpoint): Generator<() => RoundCheckpoint, RunResult> {
  const {players:n, k, upperPercent, noise, saint3Initial} = s;
  const mode = formats.indexOf(s.format), m = mode < 2 ? 4 : 3;
  const ranks = saved ? Uint8Array.from(saved.ranks) : new Uint8Array(n);
  const values = saved ? Float64Array.from(saved.values) : new Float64Array(n);
  const lateGames = saved ? Uint32Array.from(saved.lateGames) : new Uint32Array(n);
  const reached = saved ? Uint8Array.from(saved.reached) : new Uint8Array(n);
  const played = saved ? Uint32Array.from(saved.played) : new Uint32Array(n);
  const skill = Int8Array.from(ranks, (_, id) => s.skill === 'mixed' ? (id % 3 - 1) * 25 : 0);
  const rankCounts = saved?.rankCounts ?? Array<number>(35).fill(0);
  if (!saved) rankCounts[0] = n;
  const rooms = saved?.rooms ?? roomNames.map(name => ({name, tables:0, skipped:0}));
  const queues = rooms.map(() => new Uint32Array(n));
  const counts = new Uint32Array(5), possible = new Uint32Array(5), performance = new Int32Array(m);
  const snapshots: Snapshot[] = saved?.snapshots ?? [];
  let {konten = 0, ever = 0, firstMajority = null, stalledAt = null,
    early = 0, lateFirst = 0, lateSecond = 0} = saved ?? {};
  const {draw} = rng;
  for (let round = (saved?.round ?? 0) + 1; round <= 2*k; round++) {
    if (stalledAt === null) {
      counts.fill(0); possible.fill(0);
      for (let id = 0; id < n; id++) {
        const rank = ranks[id];
        let room = rank >= 15 ? 4 : Math.max(0, Math.floor(rank / 3) - 1);
        if (rank >= 3 && rank < 15) {
          if (upperPercent < 100) possible[room]++;
          if (upperPercent > 0) possible[room+1]++;
          if (draw(100) < upperPercent) room++;
        } else possible[room]++;
        queues[room][counts[room]++] = id;
      }
      if (!possible.some(size => size >= m)) stalledAt = round;
      for (let room = 0; room < 5; room++) {
        const queue = queues[room];
        for (let i = counts[room]-1; i > 0; i--) {
          const j = draw(i+1), id = queue[i]; queue[i] = queue[j]; queue[j] = id;
        }
      }
      for (let room = 0; room < 5; room++) {
        const queue = queues[room], count = counts[room];
        const end = count - count % m;
        rooms[room].tables += end / m;
        rooms[room].skipped += count - end;
        for (let start = 0; start < end; start += m) {
          let sum = 0, allKonten = true;
          for (let i = 0; i < m; i++) {
            const id = queue[start+i];
            performance[i] = skill[id] + draw(2*noise+1) - noise;
            sum += performance[i];
            if (ranks[id] < 15) allKonten = false;
          }
          for (let i = 0; i < m; i++) {
            const id = queue[start+i], rank = ranks[id], x = performance[i];
            let place = 0;
            for (let j = 0; j < m; j++) if (performance[j] > x || (performance[j] === x && j < i)) place++;
            const delta = rank >= 15 ? orbs[mode][place] * (allKonten ? 2 : 1) :
              1000 * (place === m-1 ? -last[mode][rank] : bonuses[mode][room][place]) + 100 * (m*x - sum);
            const value = values[id] + delta, next = nextRank(rank, value);
            values[id] = nextValue(rank, next, value, saint3Initial);
            played[id]++;
            if (round > k) lateGames[id]++;
            if (next === rank) continue;
            ranks[id] = next;
            rankCounts[rank]--; rankCounts[next]++;
            if (rank === 14 && next === 15) {
              konten++;
              if (!reached[id]) { reached[id] = 1; ever++; }
            } else if (rank === 15 && next === 14) konten--;
          }
        }
      }
      // The current unmatchable round has already been counted above.
      if (stalledAt !== null) for (let room = 0; room < 5; room++) rooms[room].skipped += counts[room] * (2*k-round);
    }
    if (firstMajority === null && konten * 2 > n) firstMajority = round;
    if (round > 1.5*k) lateSecond += konten;
    else if (round > k) lateFirst += konten;
    else if (round > k/2) early += konten;
    if (round % (k/2) === 0) snapshots.push({round, ranks:rankCounts.slice(), konten:konten/n});
    if (round % 64 === 0 || round === 2*k) {
      // Copy large arrays only if the caller actually requests a checkpoint.
      yield (): RoundCheckpoint => ({
        round, random: rng.state(), ranks: Array.from(ranks), values: Array.from(values),
        lateGames: Array.from(lateGames), reached: Array.from(reached), played: Array.from(played),
        rankCounts, rooms, snapshots, konten, ever, firstMajority, stalledAt, early, lateFirst, lateSecond,
      });
    }
  }
  lateGames.sort();
  let zero = 0;
  while (zero < n && lateGames[zero] === 0) zero++;
  const half = n * (k/2);
  return {snapshots, ever, firstMajority, stalledAt, rooms,
    lateGames:{min:lateGames[0], median:(lateGames[(n-1) >>> 1] + lateGames[n >>> 1])/2, max:lateGames[n-1], zero},
    averages:{early:early/half, lateFirst:lateFirst/half, lateSecond:lateSecond/half, late:(lateFirst+lateSecond)/(2*half)}};
}

export function* simulateSteps(s: Settings, runs: RunResult[] = [], saved?: RoundCheckpoint): Generator<() => RoundCheckpoint, SimulationResult> {
  const seed = splitMix(BigInt(s.seed));
  for (let i = 0; i < runs.length; i++) {
    seed(); seed();
  }
  while (runs.length < s.repetitions) {
    const first = seed(), second = seed();
    const rng = random(saved?.random ?? [
      Number(first & 0xffffffffn), Number(first >> 32n),
      Number(second & 0xffffffffn), Number(second >> 32n),
    ]);
    runs.push(yield* run(s, rng, saved));
    saved = undefined;
  }
  const average = (key: keyof typeof runs[number]['averages']) => runs.reduce((sum, r) => sum + r.averages[key], 0) / runs.length;
  const mean = average('late');
  const radius = Math.sqrt(Math.log(40)/(2*runs.length));
  const lower = Math.max(0, mean-radius), upper = Math.min(1, mean+radius);
  const differences = {horizon:Math.abs(mean-average('early')), late:Math.abs(average('lateFirst')-average('lateSecond'))};
  const inactiveRuns = runs.filter(r => r.lateGames.zero > 0).length;
  return {settings:s, rulesVersion:'ranked-match-rules-v1', rounds:2*s.k, rankNames, runs,
    summary:{mean, interval95:[lower, upper], decision:lower > .5 ? 'above' : upper <= .5 ? 'not-above' : 'inconclusive',
      stable:Math.max(differences.horizon, differences.late) <= .01, differences, inactiveRuns, allPlayersActive:inactiveRuns === 0}};
}

export function simulate(s: Settings) {
  const steps = simulateSteps(s);
  for (let step = steps.next(); ; step = steps.next()) {
    if (step.done) return step.value;
  }
}

export function comparisons(base: Settings): Settings[] {
  const variants: Partial<Settings>[] = [
    ...[60,960].filter(players => players !== base.players).map(players => ({players})),
    ...formats.filter(format => format !== base.format && Number(format[0]) <= base.players).map(format => ({format})),
    {skill:base.skill === 'equal' ? 'mixed' : 'equal'},
    ...[25,75].filter(noise => noise !== base.noise).map(noise => ({noise})),
    ...[50,95].filter(upperPercent => upperPercent !== base.upperPercent).map(upperPercent => ({upperPercent})),
    {saint3Initial:base.saint3Initial === 4500 ? 4000 : 4500},
  ];
  return [base, ...variants.map(overrides => settings({...base, ...overrides}))];
}
