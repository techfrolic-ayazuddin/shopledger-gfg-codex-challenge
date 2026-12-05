var assert = require('node:assert/strict');
var test = require('node:test');
var db = require('../data/db.json');
var invoice = require('../lib/invoice');

function getOrder(id) {
  return db.orders.find(function (order) { return order.id === id; });
}

test('invoice applies the checkout discount and GST for order 1002', function () {
  var figures = invoice.computeInvoiceFigures(getOrder(1002));

  assert.equal(figures.discount, 102);
  assert.equal(figures.tax, 45.9);
  assert.equal(figures.total, 963.9);
});

test('invoice respects the SAVE10 cap for order 1004', function () {
  var figures = invoice.computeInvoiceFigures(getOrder(1004));

  assert.equal(figures.discount, 150);
  assert.equal(figures.tax, 104.5);
  assert.equal(figures.total, 2194.5);
});

test('invoice uses the HSN slab rates for orders 1001 and 1007', function () {
  var order1001 = invoice.computeInvoiceFigures(getOrder(1001));
  var order1007 = invoice.computeInvoiceFigures(getOrder(1007));

  assert.deepEqual(order1001.rows.map(function (row) { return row.gstPercent; }), [18, 5]);
  assert.equal(order1001.tax, 66.9);
  assert.equal(order1001.total, 676.9);
  assert.deepEqual(order1007.rows.map(function (row) { return row.gstPercent; }), [12, 5]);
  assert.equal(order1007.tax, 127);
  assert.equal(order1007.total, 1407);
});

test('invoice keeps order 1008 unchanged', function () {
  var figures = invoice.computeInvoiceFigures(getOrder(1008));

  assert.equal(figures.discount, 0);
  assert.equal(figures.tax, 90);
  assert.equal(figures.total, 590);
});
