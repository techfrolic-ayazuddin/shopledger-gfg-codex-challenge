var dates = require('./dates');
var inventory = require('./inventory');
var ledger = require('./ledger');

exports.add = function (db, orderData) {
  var order = {
    id: db.nextOrderId++,
    date: orderData.date || dates.today(),
    customer: orderData.customer || 'Walk-in',
    customerId: orderData.customerId || null,
    paymentMode: orderData.paymentMode || 'cash',
    status: orderData.status || 'completed',
    items: orderData.items || [],
    coupon: orderData.coupon || '',
    subtotal: orderData.subtotal,
    discount: orderData.discount,
    tax: orderData.tax,
    total: orderData.total
  };

  db.orders.push(order);
  return order;
};

exports.get = function (db, id) {
  for (var i = 0; i < db.orders.length; i++) {
    if (db.orders[i].id == id) return db.orders[i];
  }
  return null;
};

// Added Aug 2021 (Rohit): cancel an order and release its inventory
exports.cancel = function (db, id, reason) {
  var order = exports.get(db, id);
  if (!order) return { ok: false, error: 'Order not found' };
  if (order.status === 'cancelled') {
    return { ok: false, error: 'Order #' + order.id + ' is already cancelled' };
  }

  // A Khata cancellation must be able to reverse its debit before stock changes.
  if (order.paymentMode === 'khata') {
    var reversal = ledger.prepareOrderDebitReversal(db, order.customerId, order.total);
    if (!reversal.ok) return { ok: false, error: reversal.error };
  }

  // Return items to stock before changing the order or customer ledger.
  var releaseResult = inventory.release(db.products, order.items);
  if (!releaseResult || !releaseResult.ok) {
    return {
      ok: false,
      error: (releaseResult && releaseResult.msg) || 'Unable to restore order inventory'
    };
  }

  order.status = 'cancelled';
  order.cancelledAt = dates.today();
  order.cancelReason = reason || 'Cancelled by operator';

  // If billed to customer khata, reverse the debit on their credit account
  if (order.paymentMode === 'khata') {
    ledger.reverseOrderDebit(db, order.customerId, order.total);
  }

  return { ok: true, order: order };
};

// Lists orders with optional search, status, and date range filters (newest first)
exports.list = function (db, filters) {
  var opts = filters || {};
  var list = db.orders.slice();
  var hasFrom = opts.from !== undefined && opts.from !== null && opts.from !== '';
  var hasTo = opts.to !== undefined && opts.to !== null && opts.to !== '';

  if (opts.status && opts.status !== 'all') {
    list = list.filter(function (o) {
      return (o.status || 'completed') === opts.status;
    });
  }

  if (opts.search) {
    if (typeof opts.search !== 'string' && typeof opts.search !== 'number') return [];
    var q = String(opts.search).toLowerCase().trim();
    list = list.filter(function (o) {
      var idMatch = String(o.id).indexOf(q) !== -1;
      var custMatch = String(o.customer || 'Walk-in').toLowerCase().indexOf(q) !== -1;
      var couponMatch = String(o.coupon || '').toLowerCase().indexOf(q) !== -1;
      return idMatch || custMatch || couponMatch;
    });
  }

  if (hasFrom) {
    var fromDate = dates.parseDate(opts.from);
    if (!fromDate) return [];
  }

  if (hasTo) {
    var toDate = dates.parseDate(opts.to);
    if (!toDate) return [];
  }

  var hasDateFilter = hasFrom || hasTo;
  var datedList = list.map(function (order, index) {
    return { order: order, index: index, date: dates.parseDate(order.date) };
  });

  if (hasDateFilter) {
    datedList = datedList.filter(function (entry) {
      if (!entry.date) return false;
      if (hasFrom && entry.date.key < fromDate.key) return false;
      if (hasTo && entry.date.key > toDate.key) return false;
      return true;
    });
  }

  // Sort valid dates newest first; keep original order for equal or invalid dates.
  datedList.sort(function (a, b) {
    if (a.date && b.date && a.date.key !== b.date.key) {
      return b.date.key - a.date.key;
    }
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return a.index - b.index;
  });

  return datedList.map(function (entry) { return entry.order; });
};
