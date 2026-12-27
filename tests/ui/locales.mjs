import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { SUPPORTED_LOCALES } from '../../config/plugin-options.js';

const localeFiles = (await readdir(new URL('../../locale/', import.meta.url)))
  .filter((name) => name.endsWith('.json'))
  .map((name) => name.slice(0, -5))
  .sort();
assert.deepEqual(localeFiles, [...SUPPORTED_LOCALES].sort(), 'supported locales must match locale/*.json');

const documents = {};
for (const language of SUPPORTED_LOCALES) {
  const file = new URL(`../../locale/${language}.json`, import.meta.url);
  documents[language] = JSON.parse(await readFile(file, 'utf8'));
}
const expectedKeys = Object.keys(documents.en.messages).sort();

for (const language of SUPPORTED_LOCALES) {
  const document = documents[language];
  const dictionary = document.messages;
  assert.equal(typeof document.meta?.title, 'string', `${language} locale title is required`);
  assert.equal(typeof document.meta?.description, 'string', `${language} locale description is required`);
  assert.ok(document.meta.title.length > 0, `${language} locale title must not be empty`);
  assert.ok(document.meta.description.length > 0, `${language} locale description must not be empty`);
  assert.equal(typeof dictionary, 'object', `${language} locale messages are required`);
  assert.equal(Array.isArray(dictionary), false, `${language} locale messages must be an object`);
  assert.deepEqual(Object.keys(dictionary).sort(), expectedKeys, `${language} keys must match English`);
  for (const [key, value] of Object.entries(dictionary)) {
    assert.equal(typeof value, 'string', `${language}.${key} must be a string`);
    assert.ok(value.length > 0, `${language}.${key} must not be empty`);
  }
  assert.match(dictionary.animationFallback, /\{n\}/, `${language} must keep the clip placeholder`);
}

const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));
assert.equal(
  pkg.description,
  documents.en.meta.description,
  'package description must match the English locale metadata',
);

console.log('Localization verified:', {
  languages: SUPPORTED_LOCALES,
  keys: expectedKeys.length,
});
