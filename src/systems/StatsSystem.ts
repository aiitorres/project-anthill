import type { SimState, System } from '../sim/SimState.ts';
import type { StatSample } from '../stats/StatsRecorder.ts';

export function takeSample(s: SimState): StatSample {
  const castes: Record<string, number> = {};
  const activity: Record<string, number> = {};
  let carrying = 0;
  for (const a of s.ants) {
    castes[a.caste] = (castes[a.caste] ?? 0) + 1;
    activity[a.state] = (activity[a.state] ?? 0) + 1;
    carrying += a.carrying;
  }
  return {
    tick: s.tick,
    population: s.ants.length,
    castes,
    activity,
    foodStored: s.colony.foodStored,
    worldFood: s.world.totalFood(),
    foodDelivered: s.colony.foodDelivered,
    births: s.colony.births,
    deaths: s.colony.totalDeaths(),
    carrying,
  };
}

export class StatsSystem implements System {
  readonly name = 'stats';

  update(s: SimState): void {
    if (s.stats.shouldSample(s.tick)) s.stats.record(takeSample(s));
  }
}
