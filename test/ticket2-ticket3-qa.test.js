var assert = require('node:assert/strict');
var test = require('node:test');
var spawnSync = require('node:child_process').spawnSync;
var seed = require('../data/db.json');
var dates = require('../lib/dates');
var inventory = require('../lib/inventory');
var ledger = require('../lib/ledger');
var orders = require('../lib/orders');
var invoice = require('../lib/invoice');
var store = require('../lib/store');
var app = require('../server');

function clone(value) {
  return structuredClone(value);
}

// Exercise the real Express app, replacing only disk persistence with snapshots.
async function withApp(db, callback) {
  var originalRead = store.read;
  var originalWrite = store.write;
  var saved = [];
  var server;
  store.read = function () { return db; };
  store.write = function (value) { saved.push(clone(value)); };
  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise(function (resolve, reject) {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    var base = 'http://127.0.0.1:' + server.address().port;
    await callback(async function (path, body) {
      var options = body === undefined ? {} : {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body)
      };
      var response = await fetch(base + path, options);
      var text = await response.text();
      var result;
      try { result = JSON.parse(text); } catch (err) { result = text; }
      return { status: response.status, body: result };
    }, saved);
  } finally {
    if (server) await new Promise(function (resolve) { server.close(resolve); });
    store.read = originalRead;
    store.write = originalWrite;
  }
}

function ids(list) {
  return list.map(function (order) { return order.id; });
}

test('QA: seeded dates and chronological history are correct through HTTP', async function () {
  var db = clone(seed);
  var before = clone(db);
  await withApp(db, async function (request, saved) {
    var response = await request('/api/orders');
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.map(function (order) { return [order.id, order.date]; }), [
      [1008, '15/03/2022'], [1007, '04/03/2022'], [1006, '18/02/2022'],
      [1005, '02/02/2022'], [1004, '30/01/2022'], [1003, '14/01/2022'],
      [1002, '05/01/2022'], [1001, '28/12/2021']
    ]);
    assert.equal(saved.length, 0);
  });
  assert.deepEqual(db, before);
});

test('QA: HTTP date filters include boundaries, preserve search/status, and reject malformed filters', async function () {
  await withApp(clone(seed), async function (request, saved) {
    var cases = [
      ['?from=2022-01-30&to=2022-03-04', [1007, 1006, 1005, 1004]],
      ['?from=2022-03-15', [1008]], ['?to=2021-12-28', [1001]],
      ['?from=2022-03-04&to=2022-03-04', [1007]],
      ['?from=&to=', [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001]],
      ['?from=2022-02-30', []], ['?to=bad', []], ['?from=%20', []],
      ['?from=2022-03-15&to=2022-01-01', []],
      ['?from[]=2022-03-15', []], ['?from[toString]=bad', []],
      ['?status=pending&search=1007', [1007]], ['?search=SAVE10', [1004, 1002]],
      ['?search[toString]=bad', []], ['?search[]=SAVE10', []]
    ];
    for (var entry of cases) {
      var response = await request('/api/orders' + entry[0]);
      assert.equal(response.status, 200, entry[0]);
      assert.deepEqual(ids(response.body), entry[1], entry[0]);
    }
    assert.equal(saved.length, 0);
  });
});

test('QA: equal dates stay stable and malformed stored values cannot disrupt history', function () {
  var db = { orders: [
    { id: 1, date: ['2022-03-15'] }, { id: 2, date: '15/03/2022' },
    { id: 3, date: '2022-03-15' }, { id: 4, date: '31/02/2022' },
    { id: 5, date: Object.create(null) }, { id: 6, date: '28/12/2021' }
  ] };
  assert.deepEqual(ids(orders.list(db)), [2, 3, 6, 1, 4, 5]);
  assert.deepEqual(ids(orders.list(db, { from: '2022-03-15' })), [2, 3]);
});

test('QA: date utilities reject nonstrings and validate leap years and round trips', function () {
  [undefined, null, 0, true, [], ['2022-03-15'], {}, Object.create(null)].forEach(function (value) {
    assert.equal(dates.parseDate(value), null);
    assert.equal(dates.normalizeDateKey(value), '');
  });
  ['29/02/1900', '29/02/2100', '31/04/2022', '2022-00-01', '2022-01-00',
    '2022-13-01', '0000-01-01', '1/1/2022', '2022-03-15T00:00:00Z'].forEach(function (value) {
    assert.equal(dates.parseDate(value), null, value);
  });
  ['29/02/2000', '2024-02-29', '2022-12-31', '2023-01-01', '0001-01-01'].forEach(function (value) {
    assert.ok(dates.parseDate(value), value);
    assert.equal(dates.parseDate(dates.normalizeDateKey(value)).key, dates.parseDate(value).key);
  });
  assert.match(dates.today(), /^\d{2}\/\d{2}\/\d{4}$/);
});

test('QA: calendar comparisons do not change with time zones or DST', function () {
  var code = "var dates=require('./lib/dates');var orders=require('./lib/orders');" +
    "console.log(JSON.stringify({keys:['2022-03-13','2022-11-06','29/02/2024'].map(function(d){return dates.parseDate(d).key;})," +
    "ids:orders.list({orders:[{id:1,date:'31/12/2021'},{id:2,date:'01/01/2022'}]}).map(function(o){return o.id;})}));";
  ['UTC', 'America/Los_Angeles', 'Asia/Kolkata'].forEach(function (zone) {
    var result = spawnSync(process.execPath, ['-e', code], {
      cwd: require('node:path').join(__dirname, '..'),
      env: Object.assign({}, process.env, { TZ: zone }), encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { keys: [20220313, 20221106, 20240229], ids: [2, 1] });
  });
});

test('QA: HTTP numeric and form-string settlements update Meera, persisted data, and reports', async function () {
  for (var amount of [500, '500']) {
    var db = clone(seed);
    await withApp(db, async function (request, saved) {
      var initial = (await request('/api/customers')).body.customers.find(function (c) { return c.id === 1; });
      assert.equal(initial.balance, 1232.01);
      assert.equal(initial.totalSettled, 1200);
      var initialReport = (await request('/api/reports/dashboard')).body.summary;
      var response = await request('/api/customers/1/settle', { amount: amount, mode: 'upi', note: 'QA' });
      assert.equal(response.status, 201);
      assert.equal(response.body.settlement.amount, 500);
      assert.equal(response.body.customer.totalSettled, 1700);
      assert.equal(response.body.customer.balance, 732.01);
      var listed = (await request('/api/customers')).body.customers.find(function (c) { return c.id === 1; });
      assert.equal(listed.totalSettled, 1700);
      assert.equal(listed.balance, 732.01);
      assert.equal(saved.length, 1);
      assert.equal(saved[0].customers[0].totalSettled, 1700);
      assert.equal(saved[0].settlements[0].amount, 500);
      assert.equal(saved[0].auditLog[0].action, 'KHATA_SETTLEMENT');
      var finalReport = (await request('/api/reports/dashboard')).body.summary;
      assert.equal(finalReport.totalKhataReceivable, Math.round((initialReport.totalKhataReceivable - 500) * 100) / 100);
    });
  }
});

test('QA: HTTP decimal settlement uses the rounded amount in ledger, entry, and audit', async function () {
  await withApp(clone(seed), async function (request, saved) {
    var response = await request('/api/customers/1/settle', { amount: '10.105' });
    assert.equal(response.status, 201);
    assert.equal(response.body.settlement.amount, 10.11);
    assert.equal(response.body.customer.totalSettled, 1210.11);
    assert.equal(response.body.customer.balance, 1221.9);
    assert.match(saved[0].auditLog[0].details, /10\.11 via UPI/);
  });
});

test('QA: actual settlement HTTP 400s leave all data, records, audit, and persistence untouched', async function () {
  var db = clone(seed);
  var before = clone(db);
  await withApp(db, async function (request, saved) {
    var amounts = [undefined, null, '', ' ', 'bad', 'NaN', 'Infinity', '-Infinity',
      '1e309', '1e308', 0, -1, '0', '-0.01', 0.004, true, [], [500], {}];
    for (var amount of amounts) {
      var response = await request('/api/customers/1/settle', { amount: amount });
      assert.equal(response.status, 400, 'amount ' + String(amount));
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    }
    var missing = await request('/api/customers/9999/settle', { amount: 500 });
    assert.equal(missing.status, 400);
    assert.deepEqual(db, before);
    assert.equal(saved.length, 0);
  });
});

test('QA: settlement metadata cannot cause an HTTP 500 or partial ledger mutation', async function () {
  for (var metadata of [{ mode: 123 }, { mode: {} }, { mode: [] }, { note: {} }, { note: false }]) {
    var db = clone(seed);
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/customers/1/settle', Object.assign({ amount: '500' }, metadata));
      assert.equal(response.status, 400, JSON.stringify(metadata));
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});

test('QA: HTTP overpayments remain allowed and show a credit balance', async function () {
  await withApp(clone(seed), async function (request) {
    var response = await request('/api/customers/1/settle', { amount: '1500', mode: 'cash' });
    assert.equal(response.status, 201);
    assert.equal(response.body.customer.balance, -267.99);
  });
});

test('QA: Khata charge and reversal handle numeric-string totals without concatenation', function () {
  var db = clone(seed);
  var customer = db.customers[0];
  ['openingBalance', 'totalBilled', 'totalSettled'].forEach(function (key) { customer[key] = String(customer[key]); });
  assert.equal(ledger.chargeOrderToKhata(db, 1, '100').ok, true);
  assert.equal(customer.totalBilled, 2082.01);
  assert.equal(customer.balance, 1332.01);
  ledger.reverseOrderDebit(db, 1, '100');
  assert.equal(customer.totalBilled, 1982.01);
  assert.equal(customer.balance, 1232.01);
});

test('QA: invalid Khata charges and reversals cannot corrupt customer totals', function () {
  [NaN, Infinity, 1e308, -1, 'bad', true, [1], undefined].forEach(function (amount) {
    ['chargeOrderToKhata', 'reverseOrderDebit'].forEach(function (method) {
      var db = clone(seed);
      var before = clone(db);
      var result = ledger[method](db, 1, amount);
      assert.equal(result && result.ok, false, method + ': ' + String(amount));
      assert.deepEqual(db, before);
    });
  });
});

test('QA: inventory rejects boolean and array quantities without reserve or release mutations', function () {
  [true, false, [1], [], {}, null, undefined, '', ' ', 0, -1, 1.5, NaN, Infinity].forEach(function (qty) {
    ['check', 'reserve', 'release'].forEach(function (method) {
      var products = [{ id: 1, name: 'QA', stock: 2, reserved: 0 }];
      var before = clone(products);
      assert.equal(inventory[method](products, [{ id: 1, qty: qty }]).ok, false, method + ': ' + String(qty));
      assert.deepEqual(products, before);
    });
  });
});

test('QA: inventory rejects malformed product IDs while preserving numeric-string IDs', function () {
  var products = [{ id: 1, name: 'QA', stock: 2, reserved: 0 }];
  [true, [1], {}, null, undefined, ''].forEach(function (id) {
    assert.equal(inventory.check(products, [{ id: id, qty: 1 }]).ok, false);
    assert.equal(inventory.release(products, [{ id: id, qty: 1 }]).ok, false);
  });
  assert.equal(inventory.check(products, [{ id: '1', qty: '2' }]).ok, true);
});

test('QA: stock too large for reliable unit accounting is rejected atomically', function () {
  ['check', 'reserve', 'release'].forEach(function (method) {
    var products = [{ id: 1, name: 'First', stock: 2, reserved: 0 },
      { id: 2, name: 'Unsafe', stock: 1e20, reserved: 0 }];
    var before = clone(products);
    assert.equal(inventory[method](products, [{ id: 1, qty: 1 }, { id: 2, qty: 1 }]).ok, false);
    assert.deepEqual(products, before);
  });
  var products = [{ id: 1, name: 'First', stock: 2, reserved: 0 },
    { id: 2, name: 'Overflow', stock: Number.MAX_SAFE_INTEGER, reserved: 0 }];
  var before = clone(products);
  assert.equal(inventory.release(products, [{ id: 1, qty: 1 }, { id: 2, qty: 1 }]).ok, false);
  assert.deepEqual(products, before);
});

test('QA: duplicate lines reserve and release their combined quantity exactly once', function () {
  var products = [{ id: 1, name: 'QA', stock: '5', reserved: '2' }];
  var items = [{ id: 1, qty: 1 }, { id: '1', qty: '2' }];
  assert.equal(inventory.reserve(products, items).ok, true);
  assert.equal(products[0].stock, 2);
  assert.equal(products[0].reserved, '2');
  assert.equal(inventory.release(products, [{ productId: '1', qty: 1 }, { id: 1, qty: 2 }]).ok, true);
  assert.equal(products[0].stock, 5);
  assert.equal(products[0].reserved, '2');
});

test('QA: actual checkout sells the last DRY-001 and SPC-001 units and matches invoices', async function () {
  var db = clone(seed);
  await withApp(db, async function (request, saved) {
    var response = await request('/api/orders', { items: [{ id: '6', qty: '1' }, { id: 11, qty: 1 }] });
    assert.equal(response.status, 201);
    assert.equal(db.products.find(function (p) { return p.id === 6; }).stock, 0);
    assert.equal(db.products.find(function (p) { return p.id === 11; }).stock, 3);
    assert.equal(db.products.find(function (p) { return p.id === 11; }).reserved, 3);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].auditLog[0].action, 'ORDER_CREATED');
    var figures = invoice.computeInvoiceFigures(response.body);
    assert.equal(figures.total, response.body.total);
    assert.equal(figures.tax, response.body.tax);
    assert.equal((await request('/orders/' + response.body.id + '/invoice')).status, 200);
  });
});

test('QA: checkout rejects the negative-reserved reproduction and every invalid inventory state', async function () {
  var cases = [{ stock: 1, reserved: -1 }, { stock: -1, reserved: 0 },
    { stock: NaN, reserved: 0 }, { stock: 1, reserved: Infinity },
    { reserved: 0 }, { stock: 1 }, { stock: 'bad', reserved: 0 },
    { stock: null, reserved: 0 }, { stock: true, reserved: 0 },
    { stock: 1, reserved: 'bad' }, { stock: 1e20, reserved: 0 }];
  for (var levels of cases) {
    var db = clone(seed);
    var product = db.products.find(function (p) { return p.id === 6; });
    delete product.stock;
    delete product.reserved;
    Object.assign(product, levels);
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/orders', { items: [{ id: 6, qty: 2 }] });
      assert.equal(response.status, 409, JSON.stringify(levels));
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});

test('QA: checkout rejects excess duplicates and unknown products without partial writes', async function () {
  for (var items of [[{ id: 6, qty: 2 }], [{ id: 6, qty: 1 }, { id: '6', qty: 1 }],
    [{ id: 4, qty: 1 }, { id: 999999, qty: 1 }]]) {
    var db = clone(seed);
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/orders', { items: items });
      assert.ok(response.status === 400 || response.status === 409);
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});

test('QA: actual checkout must reject invalid raw quantities rather than silently selling one unit', async function () {
  var quantities = [0, -1, 1.5, 'bad', true, [1], '', null, undefined, NaN, Infinity,
    '2abc', '1.5', ' ', '\t\n', false, [], {}, -Infinity, 'NaN', 'Infinity',
    '0', '-1', '1.0', '1e0', '0x1', Number.MAX_SAFE_INTEGER + 1, '9007199254740992'];
  var outcomes = [];
  for (var qty of quantities) {
    var db = clone(seed);
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      // A valid first line must not be charged or reserved when a later line is invalid.
      var response = await request('/api/orders', {
        items: [{ id: 4, qty: 1 }, { id: 6, qty: qty }],
        paymentMode: 'khata', customerId: 1
      });
      outcomes.push({ quantity: qty, status: response.status,
        error: typeof response.body.error,
        unchanged: require('node:util').isDeepStrictEqual(db, before), writes: saved.length });
    });
  }
  assert.deepEqual(outcomes, quantities.map(function (qty) {
    return { quantity: qty, status: 400, error: 'string', unchanged: true, writes: 0 };
  }));
});

test('QA: checkout rejects overflowing JSON numbers without changing data', async function () {
  // JSON.stringify converts NaN/Infinity to null; raw JSON overflow exercises a parsed Infinity.
  for (var rawQty of ['1e309', '-1e309']) {
    var db = clone(seed);
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/orders',
        '{"items":[{"id":4,"qty":1},{"id":6,"qty":' + rawQty + '}]}');
      assert.equal(response.status, 400, rawQty);
      assert.equal(typeof response.body.error, 'string');
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});

test('QA: checkout accepts positive integer numbers and form strings with correct stock deductions', async function () {
  for (var qty of [1, 2, '1', '2']) {
    var db = clone(seed);
    var before = clone(db);
    var expectedProducts = clone(db.products);
    expectedProducts.find(function (p) { return p.id === 4; }).stock -= Number(qty);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/orders', { items: [{ id: 4, qty: qty }] });
      assert.equal(response.status, 201, typeof qty + ': ' + qty);
      assert.equal(response.body.items[0].qty, Number(qty));
      assert.equal(db.orders.length, before.orders.length + 1);
      assert.deepEqual(orders.get(db, response.body.id), response.body);
      assert.deepEqual(db.products, expectedProducts);
      assert.deepEqual(db.customers, before.customers);
      assert.equal(db.auditLog.length, before.auditLog.length + 1);
      assert.equal(db.auditLog[0].action, 'ORDER_CREATED');
      assert.equal(saved.length, 1);
      assert.deepEqual(saved[0], db);
    });
  }
});

test('QA: HTTP cancellation of 1007 restores both products, reverses Khata, and rejects repeats', async function () {
  var db = clone(seed);
  var before = clone(db);
  await withApp(db, async function (request, saved) {
    var originalSummary = (await request('/api/reports/dashboard')).body.summary;
    var response = await request('/api/orders/1007/cancel', { reason: 'Independent QA' });
    assert.equal(response.status, 200);
    assert.equal(response.body.status, 'cancelled');
    assert.equal(response.body.cancelReason, 'Independent QA');
    assert.match(response.body.cancelledAt, /^\d{2}\/\d{2}\/\d{4}$/);
    db.products.forEach(function (product, index) {
      var original = before.products[index];
      assert.equal(product.stock, original.stock + ([6, 4].includes(product.id) ? 2 : 0));
      assert.equal(product.reserved, original.reserved);
      if (![6, 4].includes(product.id)) assert.deepEqual(product, original);
    });
    assert.equal(db.customers.find(function (c) { return c.id === 4; }).totalBilled, 0);
    assert.equal(db.customers.find(function (c) { return c.id === 4; }).balance, 200);
    var report = (await request('/api/reports/dashboard')).body.summary;
    assert.equal(report.totalKhataReceivable, Math.round((originalSummary.totalKhataReceivable - 1407) * 100) / 100);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].auditLog[0].action, 'ORDER_CANCELLED');
    var after = clone(db);
    assert.equal((await request('/api/orders/1007/cancel', {})).status, 400);
    assert.deepEqual(db, after);
    assert.equal(saved.length, 1);
  });
});

test('QA: failed HTTP cancellations preserve stock, order, ledger, audit, and persisted data', async function () {
  var changes = [
    function (db, o) { delete o.items[1].id; },
    function (db, o) { o.items[1].id = 999999; },
    function (db, o) { o.items[1].qty = true; },
    function (db, o) { o.items[1].qty = 0; },
    function (db, o) { o.items[1].qty = 1.5; },
    function (db) { db.products.find(function (p) { return p.id === 4; }).reserved = -1; },
    function (db, o) { o.customerId = 999999; },
    function (db, o) { o.customerId = null; },
    function (db, o) { o.total = 'bad'; },
    function (db) { db.customers.find(function (c) { return c.id === 4; }).totalBilled = 'bad'; }
  ];
  for (var change of changes) {
    var db = clone(seed);
    change(db, orders.get(db, 1007));
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      var response = await request('/api/orders/1007/cancel', { reason: 'Must fail' });
      assert.equal(response.status, 400);
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});

test('QA: historical productId cancellation and cash cancellation remain supported', function () {
  var db = clone(seed);
  var order = orders.get(db, 1007);
  order.items.forEach(function (item) { item.productId = String(item.id); delete item.id; });
  order.paymentMode = 'cash';
  var customers = clone(db.customers);
  assert.equal(orders.cancel(db, 1007).ok, true);
  assert.deepEqual(db.customers, customers);
});

test('QA: both inventory fields reject missing, nonfinite, and nonnumeric values consistently', function () {
  ['stock', 'reserved'].forEach(function (field) {
    [undefined, null, '', ' ', 'bad', NaN, Infinity, -Infinity, -1, true, [], [1], {}].forEach(function (value) {
      ['check', 'reserve', 'release'].forEach(function (method) {
        var product = { id: 1, name: 'QA', stock: 2, reserved: 0 };
        if (value === undefined) delete product[field];
        else product[field] = value;
        var before = clone(product);
        assert.equal(inventory.getSellableStock(product), 0);
        assert.equal(inventory[method]([product], [{ id: 1, qty: 1 }]).ok, false, field + ': ' + String(value));
        assert.deepEqual(product, before);
      });
    });
  });
});

test('QA: multi-product reserve and release preflight every reference and quantity', function () {
  ['reserve', 'release'].forEach(function (method) {
    [null, {}, { id: 999, qty: 1 }, { id: 2, qty: true }, { id: 2, qty: -1 },
      { id: 2, qty: 'bad' }, { id: 2, qty: 1.5 }].forEach(function (invalid) {
      var products = [{ id: 1, name: 'First', stock: 3, reserved: 0 },
        { id: 2, name: 'Second', stock: 3, reserved: 0 }];
      var before = clone(products);
      assert.equal(inventory[method](products, [{ id: 1, qty: 1 }, invalid]).ok, false);
      assert.deepEqual(products, before);
    });
  });
});

test('QA: checkout aggregates valid duplicate lines and cancellation restores that quantity', async function () {
  var db = clone(seed);
  var before = clone(db.products);
  await withApp(db, async function (request, saved) {
    var response = await request('/api/orders', { items: [{ id: 4, qty: 7 }, { id: '4', qty: '11' }] });
    assert.equal(response.status, 201);
    assert.equal(db.products.find(function (p) { return p.id === 4; }).stock, 4);
    assert.equal(db.products.find(function (p) { return p.id === 4; }).reserved, 4);
    assert.equal((await request('/api/orders/' + response.body.id + '/cancel', {})).status, 200);
    assert.deepEqual(db.products, before);
    assert.equal(saved.length, 2);
  });
});

test('QA: HTTP Khata checkout and cancellation remain consistent with numeric-string customer totals', async function () {
  var db = clone(seed);
  var meera = db.customers[0];
  ['openingBalance', 'totalBilled', 'totalSettled'].forEach(function (field) { meera[field] = String(meera[field]); });
  var products = clone(db.products);
  await withApp(db, async function (request) {
    var response = await request('/api/orders', {
      items: [{ id: 11, qty: 1 }], customerId: '1', paymentMode: 'khata'
    });
    assert.equal(response.status, 201);
    assert.equal(meera.totalBilled, Math.round((1982.01 + response.body.total) * 100) / 100);
    assert.equal(meera.balance, Math.round((1232.01 + response.body.total) * 100) / 100);
    assert.equal((await request('/api/orders/' + response.body.id + '/cancel', {})).status, 200);
    assert.equal(meera.totalBilled, 1982.01);
    assert.equal(meera.balance, 1232.01);
    assert.deepEqual(db.products, products);
  });
});

test('QA: invalid existing customer totals reject settlement before any mutation', async function () {
  for (var field of ['openingBalance', 'totalBilled', 'totalSettled']) {
    var db = clone(seed);
    db.customers[0][field] = 'bad';
    var before = clone(db);
    await withApp(db, async function (request, saved) {
      assert.equal((await request('/api/customers/1/settle', { amount: 500 })).status, 400);
      assert.deepEqual(db, before);
      assert.equal(saved.length, 0);
    });
  }
});
