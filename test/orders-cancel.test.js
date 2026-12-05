var assert = require('node:assert/strict');
var test = require('node:test');
var seededDb = require('../data/db.json');
var orders = require('../lib/orders');

function copySeededDb() {
  return JSON.parse(JSON.stringify(seededDb));
}

function findProduct(db, id) {
  return db.products.find(function (product) { return product.id === id; });
}

function findCustomer(db, id) {
  return db.customers.find(function (customer) { return customer.id === id; });
}

test('cancelling order 1007 restores its products and reverses Khata once', function () {
  var db = copySeededDb();
  var order = db.orders.find(function (entry) { return entry.id === 1007; });
  var ghee = findProduct(db, 6);
  var oil = findProduct(db, 4);
  var unrelated = findProduct(db, 11);
  var customer = findCustomer(db, order.customerId);
  var gheeStock = ghee.stock;
  var oilStock = oil.stock;
  var gheeReserved = ghee.reserved;
  var oilReserved = oil.reserved;
  var unrelatedBefore = Object.assign({}, unrelated);
  var billedBefore = customer.totalBilled;
  var balanceBefore = customer.balance;

  var result = orders.cancel(db, 1007, 'Regression test');

  assert.equal(result.ok, true);
  assert.equal(order.status, 'cancelled');
  assert.equal(ghee.stock, gheeStock + 2);
  assert.equal(oil.stock, oilStock + 2);
  assert.equal(ghee.reserved, gheeReserved);
  assert.equal(oil.reserved, oilReserved);
  assert.deepEqual(unrelated, unrelatedBefore);
  assert.equal(customer.totalBilled, Math.max(0, billedBefore - order.total));
  assert.notEqual(customer.balance, balanceBefore);

  var stockAfterFirstCancel = [ghee.stock, oil.stock];
  var secondResult = orders.cancel(db, 1007, 'Repeated cancellation');
  assert.equal(secondResult.ok, false);
  assert.deepEqual([ghee.stock, oil.stock], stockAfterFirstCancel);
});

test('failed inventory release leaves order, products, and Khata unchanged', function () {
  var db = copySeededDb();
  var order = db.orders.find(function (entry) { return entry.id === 1007; });
  var customer = findCustomer(db, order.customerId);
  order.items[1].id = 999999;
  var beforeProducts = JSON.stringify(db.products);
  var beforeCustomer = JSON.stringify(customer);
  var beforeStatus = order.status;

  var result = orders.cancel(db, 1007, 'Should fail safely');

  assert.equal(result.ok, false);
  assert.match(result.error, /Unknown product/);
  assert.equal(JSON.stringify(db.products), beforeProducts);
  assert.equal(JSON.stringify(customer), beforeCustomer);
  assert.equal(order.status, beforeStatus);
  assert.equal(order.cancelledAt, undefined);
});
