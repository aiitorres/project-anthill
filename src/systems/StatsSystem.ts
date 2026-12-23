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
  const stages = { egg: 0, larva: 0, pupa: 0 };
  for (const b of s.brood) stages[b.stage]++;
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
    brood: s.brood.length,
    eggs: stages.egg,
    larvae: stages.larva,
    pupae: stages.pupa,
    eggsLaid: s.colony.eggsLaid,
    broodDeaths: s.colony.totalBroodDeaths(),
    queenAlive: s.colony.queenId !== null ? 1 : 0,
    storageCapacity: s.nestStatus.storageCapacity,
    chambers: s.underground.chambers.filter((c) => c.complete).length,
    dugCells: s.colony.soilExcavated,
    corpses: s.corpses.length,
    underground: s.ants.filter((a) => a.layer === 'underground').length,
    airTemp: s.environment.airTemp,
    soilTemp: s.environment.soilTemp,
    rain: s.environment.rain,
    light: s.environment.light,
    flooded: s.world.floodedCells(),
    predators: s.predators.length,
    threat: s.colony.threat,
    soldiers: castes.soldier ?? 0,
    rivalPopulation: s.rivals.reduce((n, r) => n + r.ants.length, 0),
    rivalFood: s.rivals.reduce((n, r) => n + r.food, 0),
    violentDeaths: s.colony.deaths.predation + s.colony.deaths.combat,
  };
}

export class StatsSystem implements System {
  readonly name = 'stats';

  update(s: SimState): void {
    if (s.stats.shouldSample(s.tick)) s.stats.record(takeSample(s));
  }
}
