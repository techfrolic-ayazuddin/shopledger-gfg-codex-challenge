var assert = require('node:assert/strict');
var test = require('node:test');
var config = require('../config');
var store = require('../lib/store');
var app = require('../server');
var seededDb = require('../data/db.json');

function readConfigWithEnvironment(value) {
  var configPath = require.resolve('../config');
  var originalModule = require.cache[configPath];
  var originalValue = process.env.ADMIN_API_KEY;

  try {
    if (value === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = value;
    delete require.cache[configPath];
    return require('../config');
  } finally {
    require.cache[configPath] = originalModule;
    if (originalValue === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = originalValue;
  }
}

async function withExportServer(environmentValue, verify) {
  var originalKey = config.adminKey;
  var originalRead = store.read;
  var originalWrite = store.write;
  var originalAppendAudit = store.appendAudit;
  var db = JSON.parse(JSON.stringify(seededDb));
  var before = JSON.stringify(db);
  var reads = 0;
  var server;

  config.adminKey = readConfigWithEnvironment(environmentValue).adminKey;
  store.read = function () { reads++; return db; };
  store.write = function () { assert.fail('Export must not write the database'); };
  store.appendAudit = function () { assert.fail('Export must not mutate audit data'); };

  try {
    server = await new Promise(function (resolve, reject) {
      var listener = app.listen(0, '127.0.0.1', function () { resolve(listener); });
      listener.once('error', reject);
    });
    var url = 'http://127.0.0.1:' + server.address().port + '/api/admin/export';
    await verify(url, db, function () { return reads; });
    assert.equal(JSON.stringify(db), before);
  } finally {
    if (server) {
      await new Promise(function (resolve) { server.close(resolve); });
    }
    config.adminKey = originalKey;
    store.read = originalRead;
    store.write = originalWrite;
    store.appendAudit = originalAppendAudit;
  }
}

test('admin configuration uses ADMIN_API_KEY without a fallback', function () {
  assert.equal(readConfigWithEnvironment(undefined).adminKey, undefined);
  assert.equal(readConfigWithEnvironment('').adminKey, '');
  assert.equal(readConfigWithEnvironment('test-export-secret').adminKey, 'test-export-secret');
});

test('admin export rejects all requests when ADMIN_API_KEY is unset', async function () {
  await withExportServer(undefined, async function (url, db, reads) {
    for (var suffix of ['', '?key=', '?key=undefined', '?key=anything']) {
      var response = await fetch(url + suffix);
      assert.equal(response.status, 403);
      assert.equal(await response.text(), 'Forbidden');
    }
    assert.equal(reads(), 0);
  });
});

test('admin export rejects empty or whitespace-only configured keys', async function () {
  for (var key of ['', '   ']) {
    await withExportServer(key, async function (url, db, reads) {
      var response = await fetch(url + '?key=' + encodeURIComponent(key));
      assert.equal(response.status, 403);
      assert.equal(await response.text(), 'Forbidden');
      assert.equal(reads(), 0);
    });
  }
});

test('admin export rejects missing credentials when a key is configured', async function () {
  await withExportServer('test-export-secret', async function (url, db, reads) {
    var response = await fetch(url);
    assert.equal(response.status, 403);
    assert.equal(await response.text(), 'Forbidden');
    assert.equal(reads(), 0);
  });
});

test('admin export rejects invalid and non-string credentials', async function () {
  await withExportServer('test-export-secret', async function (url, db, reads) {
    var suffixes = [
      '?key=',
      '?key=wrong-secret',
      '?key=TEST-EXPORT-SECRET',
      '?key[]=test-export-secret',
      '?key=value&key=test-export-secret',
      '?key[toString]=test-export-secret'
    ];
    for (var suffix of suffixes) {
      var response = await fetch(url + suffix);
      assert.equal(response.status, 403);
      assert.equal(await response.text(), 'Forbidden');
    }
    assert.equal(reads(), 0);
  });
});

test('admin export returns the complete cloned database for correct credentials', async function () {
  await withExportServer('test-export-secret', async function (url, db, reads) {
    var response = await fetch(url + '?key=test-export-secret');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await response.json(), db);
    assert.equal(reads(), 1);
  });
});
