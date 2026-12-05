var assert = require('node:assert/strict');
var test = require('node:test');
var inventory = require('../lib/inventory');

function makeProduct(id, stock, reserved, sku) {
  return { id: id, name: sku || 'Product ' + id, sku: sku || '', stock: stock, reserved: reserved };
}

test('check allows selling the last sellable unit of DRY-001 and SPC-001', function () {
  var products = [
    makeProduct(6, 1, 0, 'DRY-001'),
    makeProduct(11, 4, 3, 'SPC-001')
  ];

  assert.deepEqual(inventory.check(products, [{ id: 6, qty: 1 }]), { ok: true });
  assert.deepEqual(inventory.check(products, [{ id: 11, qty: '1' }]), { ok: true });
});

test('check rejects quantities exceeding sellable stock, including duplicate lines', function () {
  var products = [makeProduct(6, 1, 0, 'DRY-001')];

  assert.equal(inventory.check(products, [{ id: 6, qty: 2 }]).ok, false);
  assert.equal(inventory.check(products, [{ id: 6, qty: 1 }, { id: 6, qty: 1 }]).ok, false);
});

test('check and sellable stock reject invalid inventory levels', function () {
  var invalidProducts = [
    makeProduct(1, 1, -1),
    makeProduct(2, -1, 0),
    makeProduct(3, NaN, 0),
    makeProduct(4, 1, Infinity),
    makeProduct(5, undefined, 0),
    makeProduct(6, 1, undefined),
    makeProduct(7, 'not-a-number', 0),
    makeProduct(8, 1, '')
  ];

  invalidProducts.forEach(function (product) {
    assert.equal(inventory.getSellableStock(product), 0);
    assert.equal(inventory.check([product], [{ id: product.id, qty: 1 }]).ok, false);
    var before = JSON.stringify(product);
    assert.equal(inventory.reserve([product], [{ id: product.id, qty: 1 }]).ok, false);
    assert.equal(JSON.stringify(product), before);
  });
});

test('valid zero and positive reservations produce correct sellable stock', function () {
  var zeroReserved = makeProduct(1, 2, 0);
  var oneReserved = makeProduct(2, 3, 1);

  assert.equal(inventory.getSellableStock(zeroReserved), 2);
  assert.equal(inventory.getSellableStock(oneReserved), 2);
  assert.deepEqual(inventory.check([zeroReserved], [{ id: 1, qty: 2 }]), { ok: true });
  assert.deepEqual(inventory.check([oneReserved], [{ id: 2, qty: 2 }]), { ok: true });
  assert.equal(inventory.check([oneReserved], [{ id: 2, qty: 3 }]).ok, false);
});

test('check preserves unknown-product handling and rejects invalid quantities', function () {
  var products = [makeProduct(6, 2, 0)];

  assert.match(inventory.check(products, [{ id: 99, qty: 1 }]).msg, /Unknown product/);
  ['', 'abc', 0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1].forEach(function (qty) {
    assert.equal(inventory.check(products, [{ id: 6, qty: qty }]).ok, false);
  });
});

test('reserve deducts physical stock and leaves reserved stock unchanged', function () {
  var products = [makeProduct(6, 3, 1)];

  assert.deepEqual(inventory.reserve(products, [{ id: 6, qty: '2' }]), { ok: true });
  assert.equal(products[0].stock, 1);
  assert.equal(products[0].reserved, 1);
});

test('reserve validates all items before changing any stock', function () {
  var products = [makeProduct(6, 3, 0), makeProduct(11, 1, 0)];
  var before = JSON.stringify(products);

  var result = inventory.reserve(products, [
    { id: 6, qty: 1 },
    { id: 11, qty: 2 }
  ]);

  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(products), before);
});

test('release restores physical stock for id and historical productId items', function () {
  var products = [makeProduct(6, 1, 0), makeProduct(4, 22, 4), makeProduct(9, 10, 2)];
  var unrelatedBefore = Object.assign({}, products[2]);

  assert.deepEqual(inventory.release(products, [
    { id: 6, qty: 2 },
    { productId: 4, qty: 2 }
  ]), { ok: true });
  assert.equal(products[0].stock, 3);
  assert.equal(products[1].stock, 24);
  assert.equal(products[0].reserved, 0);
  assert.equal(products[1].reserved, 4);
  assert.deepEqual(products[2], unrelatedBefore);
});

test('release rejects invalid items without partially restoring stock', function () {
  var products = [makeProduct(6, 1, 0), makeProduct(4, 22, 4)];
  var before = JSON.stringify(products);

  var result = inventory.release(products, [
    { id: 6, qty: 2 },
    { id: 999, qty: 1 }
  ]);

  assert.equal(result.ok, false);
  assert.equal(JSON.stringify(products), before);

  ['', 'abc', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1].forEach(function (qty) {
    assert.equal(inventory.release(products, [{ id: 6, qty: qty }]).ok, false);
    assert.equal(JSON.stringify(products), before);
  });
});
