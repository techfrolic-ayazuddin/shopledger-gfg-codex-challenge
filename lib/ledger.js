var dates = require('./dates');

function round2(n) {
  return Math.round((Number(n) + 1e-9) * 100) / 100;
}

function findCustomer(db, id) {
  if (!id || !db.customers) return null;
  for (var i = 0; i < db.customers.length; i++) {
    if (db.customers[i].id == id) return db.customers[i];
  }
  return null;
}

exports.findCustomer = findCustomer;

function parseAmount(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && value.trim() === '')) return null;
  var amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function getCustomerTotals(customer) {
  var totals = {};
  var fields = ['openingBalance', 'totalBilled', 'totalSettled'];
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i];
    var raw = customer[field];
    totals[field] = parseAmount(raw === undefined || raw === null ? 0 : raw);
    if (totals[field] === null) return null;
  }
  return totals;
}

exports.listCustomers = function (db) {
  return (db.customers || []).map(function (c) {
    var openingBalance = Number(c.openingBalance || 0);
    var totalBilled = Number(c.totalBilled || 0);
    var totalSettled = Number(c.totalSettled || 0);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      type: c.type || 'Retail',
      gstin: c.gstin || '',
      creditLimit: c.creditLimit || 5000,
      openingBalance: openingBalance,
      totalBilled: totalBilled,
      totalSettled: totalSettled,
      balance: round2(openingBalance + totalBilled - totalSettled)
    };
  });
};

// Called when an order is placed with paymentMode === 'khata'
exports.chargeOrderToKhata = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer account not found for Khata billing' };

  var totals = getCustomerTotals(c);
  var amount = parseAmount(orderTotal);
  if (!totals || amount === null || amount < 0) {
    return { ok: false, error: 'Invalid Khata amount or customer totals' };
  }
  var nextTotalBilled = round2(totals.totalBilled + amount);
  var projected = round2(totals.openingBalance + nextTotalBilled - totals.totalSettled);
  if (!Number.isFinite(nextTotalBilled) || !Number.isFinite(projected)) {
    return { ok: false, error: 'Invalid Khata amount or customer totals' };
  }

  if (c.creditLimit && projected > c.creditLimit) {
    return {
      ok: false,
      error: 'Khata credit limit exceeded for ' + c.name + ' (Limit: ₹' + c.creditLimit + ', Projected: ₹' + projected.toFixed(2) + ')'
    };
  }

  c.totalBilled = nextTotalBilled;
  c.balance = projected;
  return { ok: true, customer: c };
};

// Validate and calculate a reversal without changing inventory or ledger data.
exports.prepareOrderDebitReversal = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer account not found for Khata reversal' };
  var totals = getCustomerTotals(c);
  var amount = parseAmount(orderTotal);
  if (!totals || amount === null || amount < 0) {
    return { ok: false, error: 'Invalid Khata amount or customer totals' };
  }
  var remainingBilled = round2(totals.totalBilled - amount);
  if (!Number.isFinite(remainingBilled)) {
    return { ok: false, error: 'Invalid Khata amount or customer totals' };
  }
  var totalBilled = Math.max(0, remainingBilled);
  var balance = round2(totals.openingBalance + totalBilled - totals.totalSettled);
  if (!Number.isFinite(totalBilled) || !Number.isFinite(balance)) {
    return { ok: false, error: 'Invalid Khata amount or customer totals' };
  }
  return { ok: true, customer: c, totalBilled: totalBilled, balance: balance };
};

exports.reverseOrderDebit = function (db, customerId, orderTotal) {
  var result = exports.prepareOrderDebitReversal(db, customerId, orderTotal);
  if (!result.ok) return result;
  result.customer.totalBilled = result.totalBilled;
  result.customer.balance = result.balance;
  return { ok: true, customer: result.customer };
};

// Records a customer payment settling their outstanding Khata balance
exports.recordSettlement = function (db, customerId, amount, mode, note) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer not found' };

  if ((mode !== undefined && mode !== null && typeof mode !== 'string') ||
      (note !== undefined && note !== null && typeof note !== 'string')) {
    return { ok: false, error: 'Settlement mode and note must be text' };
  }

  if (typeof amount !== 'number' && typeof amount !== 'string') {
    return { ok: false, error: 'Settlement amount must be greater than zero' };
  }
  if (typeof amount === 'string' && amount.trim() === '') {
    return { ok: false, error: 'Settlement amount must be greater than zero' };
  }

  var normalizedAmount = Number(amount);
  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
    return { ok: false, error: 'Settlement amount must be greater than zero' };
  }
  normalizedAmount = round2(normalizedAmount);
  if (!Number.isFinite(normalizedAmount) || normalizedAmount <= 0) {
    return { ok: false, error: 'Settlement amount must be greater than zero' };
  }

  var totals = getCustomerTotals(c);
  if (!totals) return { ok: false, error: 'Invalid customer ledger totals' };
  var nextTotalSettled = round2(totals.totalSettled + normalizedAmount);
  var nextBalance = round2(totals.openingBalance + totals.totalBilled - nextTotalSettled);
  if (!Number.isFinite(nextTotalSettled) || !Number.isFinite(nextBalance)) {
    return { ok: false, error: 'Settlement amount must be a finite number' };
  }

  // Update customer ledger totals only after all calculations are valid.
  c.totalSettled = nextTotalSettled;
  c.balance = nextBalance;

  var entry = {
    id: db.nextSettlementId++,
    customerId: c.id,
    customerName: c.name,
    date: dates.today(),
    amount: normalizedAmount,
    mode: mode || 'upi',
    note: note || 'Khata settlement'
  };

  if (!db.settlements) db.settlements = [];
  db.settlements.unshift(entry);

  return {
    ok: true,
    settlement: entry,
    customer: c
  };
};
