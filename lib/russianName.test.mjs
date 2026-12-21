import assert from 'node:assert/strict';
import test from 'node:test';
import { fromName, genitiveFirstName } from './russianName.ts';

test('genitive of Russian first names', () => {
  const cases = { Олег: 'Олега', Василий: 'Василия', Иван: 'Ивана', Мария: 'Марии', Ольга: 'Ольги', Никита: 'Никиты', Игорь: 'Игоря', ivan2: 'ivan2', Наталья: 'Натальи', Павел: 'Павла', Лев: 'Льва', Любовь: 'Любови' };
  for (const [name, expected] of Object.entries(cases)) assert.equal(genitiveFirstName(name), expected, name);
});

test('only the first word of the name is declined', () => {
  assert.equal(fromName('Олег Петров'), 'Олега Петров');
  assert.equal(fromName('Иван'), 'Ивана');
});
