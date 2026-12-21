import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasKitchenOrder } from './journalBadges.ts';

test('hasKitchenOrder: метка «Есть заказ» только при позиции кухни', () => {
  assert.equal(hasKitchenOrder({ services: [] }), false);
  assert.equal(hasKitchenOrder({ services: [{ kind: 'rental' }] }), false);
  assert.equal(hasKitchenOrder({ services: [{ kind: 'rental' }, { kind: 'kitchen' }] }), true);
});
