import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORIES, applyCategoryConfig, getCategory, allCategories, newCategoryId, guessCategory, isKnownCategory,
} from '../js/categories.js';
import { parseSpokenExpense } from '../js/parser.js';

test('lastne kategorije: preimenovanje, skrivanje, vrstni red, nova', () => {
  const id = newCategoryId('Ljubljenčki');
  assert.equal(id, 'c_ljubljencki');
  applyCategoryConfig([
    { id: 'kava', label: 'Kafič', icon: 'cup' },
    { id, label: 'Ljubljenčki', icon: 'paw', custom: true },
    { id: 'gorivo', hidden: true },
    { id: 'drugo', hidden: true },
  ]);
  assert.equal(CATEGORIES[0].id, 'kava');
  assert.equal(CATEGORIES[0].label, 'Kafič');
  assert.equal(CATEGORIES[1].id, id);
  assert.ok(!CATEGORIES.some((c) => c.id === 'gorivo'));
  assert.ok(CATEGORIES.some((c) => c.id === 'drugo'), 'drugo ne more biti skrita');
  assert.equal(getCategory('gorivo').label, 'Gorivo', 'skrita obdrži ime');
  assert.ok(isKnownCategory(id));
  assert.equal(getCategory('neobstojeca').id, 'drugo');
  assert.equal(allCategories().length, 11);
  assert.equal(guessCategory('hrana za ljubljencka').id, id); // enako ujemanje: zmaga višja v vrstnem redu
  assert.equal(guessCategory('ljubljencki veterina').id, id);
  // skrita kategorija se pri govoru ne predlaga
  assert.notEqual(parseSpokenExpense('bencin 50 evrov', new Date(2026, 11, 20)).category, 'gorivo');
  applyCategoryConfig([]);
  assert.equal(CATEGORIES.length, 10);
  assert.equal(CATEGORIES[0].id, 'hrana');
});
