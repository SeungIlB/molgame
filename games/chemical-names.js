// Selected Korean Chemical Society names. The first spelling identifies the
// substance for duplicate detection, independent of the spelling played.
const groups = [
  ['나트륨', '소듐'],
  ['칼륨', '포타슘'],
  ['질산나트륨', '질산소듐'],
  ['질산칼륨', '질산포타슘'],
  ['질산바륨'],
  ['질산아연'],
  ['질산암모늄'],
  ['질산은'],
  ['염화나트륨', '염화소듐'],
  ['탄산나트륨', '탄산소듐'],
  ['탄산수소나트륨', '탄산수소소듐'],
  ['탄산칼슘'],
  ['탄산구리'],
  ['이산화탄소'],
  ['탄화규소', '탄소화규소'],
  ['탄화칼슘', '탄소화칼슘', '칼슘카바이드'],
];

export const chemicalNames = new Map(groups.flatMap(group => group.map(name => [name, group[0]])));
export const chemicalsByInitial = new Map();
for (const name of chemicalNames.keys()) {
  const initial = name[0];
  if (!chemicalsByInitial.has(initial)) chemicalsByInitial.set(initial, []);
  chemicalsByInitial.get(initial).push(name);
}

