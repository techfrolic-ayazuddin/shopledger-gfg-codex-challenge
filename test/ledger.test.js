var assert = require('node:assert/strict');
var test = require('node:test');
var seededDb = require('../data/db.json');
var ledger = require('../lib/ledger');
var store = require('../lib/store');
var customerRouter = require('../routes/customers');

function copySeededDb() {
  return JSON.parse(JSON.stringify(seededDb));
}

function findMeera(db) {
  return db.customers.find(function (customer) { return customer.name === 'Meera Joshi'; });
}

test('Meera Joshi seeded Khata balance is ₹1,232.01', function () {
  var db = copySeededDb();
  var meera = findMeera(db);
  var listed = ledger.listCustomers(db).find(function (customer) { return customer.id === meera.id; });

  assert.equal(meera.openingBalance, 450);
  assert.equal(meera.totalBilled, 1982.01);
  assert.equal(meera.totalSettled, 1200);
  assert.equal(listed.balance, 1232.01);
});

test('₹500 numeric-string settlement updates Meera totals and entry consistently', function () {
  var db = copySeededDb();
  var meera = findMeera(db);
  var result = ledger.recordSettlement(db, String(meera.id), '500', 'upi', 'Regression test');
  var listed = ledger.listCustomers(db).find(function (customer) { return customer.id === meera.id; });

  assert.equal(result.ok, true);
  assert.equal(meera.totalSettled, 1700);
  assert.equal(meera.balance, 732.01);
  assert.equal(result.settlement.amount, 500);
  assert.equal(db.settlements[0].amount, 500);
  assert.equal(listed.totalSettled, 1700);
  assert.equal(listed.balance, 732.01);
});

test('settlement calculations round customer totals and entry to two decimals', function () {
  var db = {
    customers: [{ id: 1, name: 'Decimal Customer', openingBalance: 0, totalBilled: 100, totalSettled: 0 }],
    settlements: [],
    nextSettlementId: 1
  };
  var result = ledger.recordSettlement(db, 1, '10.105', 'cash');

  assert.equal(result.ok, true);
  assert.equal(result.settlement.amount, 10.11);
  assert.equal(db.customers[0].totalSettled, 10.11);
  assert.equal(db.customers[0].balance, 89.89);
});

test('settlements may still exceed the current balance', function () {
  var db = {
    customers: [{ id: 1, name: 'Overpayment Customer', openingBalance: 0, totalBilled: 10, totalSettled: 0 }],
    settlements: [],
    nextSettlementId: 1
  };
  var result = ledger.recordSettlement(db, 1, '20', 'cash');

  assert.equal(result.ok, true);
  assert.equal(db.customers[0].balance, -10);
  assert.equal(db.customers[0].totalSettled, 20);
});

test('invalid settlement amounts do not mutate customer or settlement data', function () {
  var invalidAmounts = ['', '   ', 'abc', 'NaN', 'Infinity', '1e309', '1e308', '0', '0.004', '-1', 0, -1, NaN, Infinity, null, undefined, true];

  invalidAmounts.forEach(function (amount) {
    var db = copySeededDb();
    var before = JSON.stringify(db);
    var result = ledger.recordSettlement(db, 1, amount, 'upi');
    assert.equal(result.ok, false, 'expected rejection for ' + String(amount));
    assert.equal(JSON.stringify(db), before, 'database changed for ' + String(amount));
  });
});

test('customer settlement route returns HTTP 400 without audit or persistence on invalid input', function () {
  var route = customerRouter.stack.find(function (layer) {
    return layer.route && layer.route.path === '/customers/:id/settle';
  });
  var handler = route.route.stack[0].handle;
  var originalRead = store.read;
  var originalWrite = store.write;
  var originalAppendAudit = store.appendAudit;
  var db = copySeededDb();
  var writeCalled = false;
  var auditCalled = false;
  var statusCode;
  var responseBody;

  store.read = function () { return db; };
  store.write = function () { writeCalled = true; };
  store.appendAudit = function () { auditCalled = true; };

  try {
    handler(
      { params: { id: '1' }, body: { amount: 'not-a-number' } },
      {
        status: function (code) { statusCode = code; return this; },
        json: function (body) { responseBody = body; return this; }
      }
    );
  } finally {
    store.read = originalRead;
    store.write = originalWrite;
    store.appendAudit = originalAppendAudit;
  }

  assert.equal(statusCode, 400);
  assert.match(responseBody.error, /Settlement amount/);
  assert.equal(writeCalled, false);
  assert.equal(auditCalled, false);
  assert.equal(findMeera(db).totalSettled, 1200);
  assert.equal(db.settlements.length, 4);
});

