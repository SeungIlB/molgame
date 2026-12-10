import groups from './chemical-vocabulary.json' with { type: 'json' };

// Group the current and former Korean names of each substance.
export const chemicalNames = new Map<string, string>(groups.flatMap(group => group.map(name => [name, group[0]])));
export const chemicalsByInitial = new Map<string, string[]>();
for (const name of chemicalNames.keys()) {
  const initial = name[0];
  const names = chemicalsByInitial.get(initial) ?? [];
  names.push(name);
  chemicalsByInitial.set(initial, names);
}
