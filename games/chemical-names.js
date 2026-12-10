import groups from './chemical-vocabulary.json' with { type: 'json' };

// Group the current and former Korean names of each substance.
export const chemicalNames = new Map(groups.flatMap(group => group.map(name => [name, group[0]])));
export const chemicalsByInitial = new Map();
for (const name of chemicalNames.keys()) {
  const initial = name[0];
  if (!chemicalsByInitial.has(initial)) chemicalsByInitial.set(initial, []);
  chemicalsByInitial.get(initial).push(name);
}

