var assert = require('node:assert/strict');
var test = require('node:test');
var dates = require('../lib/dates');
var orders = require('../lib/orders');

function makeDb(orderDates) {
  return {
    orders: orderDates.map(function (date, index) {
      return { id: 1001 + index, date: date, customer: 'Customer ' + index, status: 'completed' };
    })
  };
}

test('orders are sorted chronologically newest first across months and years', function () {
  var db = makeDb(['28/12/2021', '15/03/2022', '30/01/2022', '04/03/2022']);

  assert.deepEqual(orders.list(db).map(function (order) { return order.id; }), [1002, 1004, 1003, 1001]);
});

test('orders with the same valid date retain their original order', function () {
  var db = makeDb(['15/03/2022', '14/03/2022', '2022-03-15', '15/03/2022']);

  assert.deepEqual(orders.list(db).map(function (order) { return order.id; }), [1001, 1003, 1004, 1002]);
});

test('search and status filters remain available with chronological ordering', function () {
  var db = makeDb(['01/02/2022', '03/02/2022', '02/02/2022']);
  db.orders[0].coupon = 'SAVE10';
  db.orders[1].status = 'pending';

  assert.deepEqual(orders.list(db, { status: 'pending' }).map(function (order) { return order.id; }), [1002]);
  assert.deepEqual(orders.list(db, { search: 'save10' }).map(function (order) { return order.id; }), [1001]);
  assert.deepEqual(orders.list(db, { search: 'customer 2' }).map(function (order) { return order.id; }), [1003]);
});

test('date filters accept browser input and include both boundary dates', function () {
  var db = makeDb(['14/03/2022', '15/03/2022', '16/03/2022', '15/02/2022']);

  assert.deepEqual(
    orders.list(db, { from: '2022-03-15', to: '2022-03-15' }).map(function (order) { return order.id; }),
    [1002]
  );
  assert.deepEqual(
    orders.list(db, { from: '2022-03-14', to: '16/03/2022' }).map(function (order) { return order.id; }),
    [1003, 1002, 1001]
  );
});

test('missing date filters add no date boundary and invalid supplied filters match nothing', function () {
  var db = makeDb(['2022-03-15', 'not-a-date', '14/03/2022']);

  assert.deepEqual(orders.list(db, {}).map(function (order) { return order.id; }), [1001, 1003, 1002]);
  assert.deepEqual(orders.list(db, { from: '2022-02-30' }), []);
  assert.deepEqual(orders.list(db, { to: 'bad' }), []);
  assert.deepEqual(orders.list(db, { from: 0 }), []);
});

test('malformed stored dates sort after valid dates and are excluded by date filters', function () {
  var db = makeDb(['31/02/2022', '01/01/2022', 'invalid']);

  assert.deepEqual(orders.list(db).map(function (order) { return order.id; }), [1002, 1001, 1003]);
  assert.deepEqual(orders.list(db, { from: '2022-01-01' }).map(function (order) { return order.id; }), [1002]);
});

test('date parsing validates calendar boundaries and leap years without timezone conversion', function () {
  assert.equal(dates.parseDate('29/02/2020').key, dates.parseDate('2020-02-29').key);
  assert.equal(dates.parseDate('29/02/2000').key, 20000229);
  assert.equal(dates.parseDate('29/02/1900'), null);
  assert.equal(dates.parseDate('31/04/2022'), null);
  assert.equal(dates.parseDate('2022-13-01'), null);
  assert.equal(dates.normalizeDateKey('2022-03-15'), '15/03/2022');
  assert.equal(dates.normalizeDateKey('2022-02-30'), '');
  assert.match(dates.today(), /^\d{2}\/\d{2}\/\d{4}$/);
});

test('invalid fiscal-year dates retain the existing fallback', function () {
  assert.equal(dates.getFiscalYear('31/02/2022'), 'FY21-22');
  assert.equal(dates.getFiscalYear('2022-03-15'), 'FY21-22');
  assert.equal(dates.getFiscalYear('2022-04-01'), 'FY22-23');
});

