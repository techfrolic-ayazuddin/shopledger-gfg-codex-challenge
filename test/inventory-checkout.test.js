var assert = require('node:assert/strict');
var http = require('node:http');
var test = require('node:test');
var express = require('express');
var seededDb = require('../data/db.json');
var store = require('../lib/store');
var orderRoutes = require('../routes/orders');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('POST /orders rejects negative reserved stock before persisting an order', async function () {
  var db = clone(seededDb);
  var product = db.products.find(function (entry) { return entry.id === 6; });
  product.stock = 1;
  product.reserved = -1;
  var stockBefore = product.stock;
  var reservedBefore = product.reserved;
  var orderCountBefore = db.orders.length;
  var auditBefore = clone(db.auditLog);
  var writes = 0;
  var audits = 0;
  var originalRead = store.read;
  var originalWrite = store.write;
  var originalAppendAudit = store.appendAudit;
  var app = express();
  app.use(express.json());
  app.use('/api', orderRoutes);

  store.read = function () { return db; };
  store.write = function () { writes++; };
  store.appendAudit = function () { audits++; };

  var server;
  try {
    server = await new Promise(function (resolve, reject) {
      var listener = app.listen(0, '127.0.0.1', function () { resolve(listener); });
      listener.once('error', reject);
    });

    var address = server.address();
    var response = await fetch('http://127.0.0.1:' + address.port + '/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: [{ id: product.id, qty: 2 }] })
    });

    assert.notEqual(response.status, 201);
    assert.equal(response.status, 409);
    assert.equal(db.orders.length, orderCountBefore);
    assert.equal(product.stock, stockBefore);
    assert.equal(product.reserved, reservedBefore);
    assert.deepEqual(db.auditLog, auditBefore);
    assert.equal(audits, 0);
    assert.equal(writes, 0);
  } finally {
    if (server) {
      await new Promise(function (resolve) { server.close(resolve); });
    }
    store.read = originalRead;
    store.write = originalWrite;
    store.appendAudit = originalAppendAudit;
  }
});
