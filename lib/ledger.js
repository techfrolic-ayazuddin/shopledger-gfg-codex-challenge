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

  var currentBalance = round2((c.openingBalance || 0) + (c.totalBilled || 0) - (c.totalSettled || 0));
  var projected = round2(currentBalance + Number(orderTotal));

  if (c.creditLimit && projected > c.creditLimit) {
    return {
      ok: false,
      error: 'Khata credit limit exceeded for ' + c.name + ' (Limit: ₹' + c.creditLimit + ', Projected: ₹' + projected.toFixed(2) + ')'
    };
  }

  c.totalBilled = round2((c.totalBilled || 0) + Number(orderTotal));
  c.balance = round2((c.openingBalance || 0) + c.totalBilled - (c.totalSettled || 0));
  return { ok: true, customer: c };
};

exports.reverseOrderDebit = function (db, customerId, orderTotal) {
  var c = findCustomer(db, customerId);
  if (!c) return;
  c.totalBilled = Math.max(0, round2((c.totalBilled || 0) - Number(orderTotal)));
  c.balance = round2((c.openingBalance || 0) + c.totalBilled - (c.totalSettled || 0));
};

// Records a customer payment settling their outstanding Khata balance
exports.recordSettlement = function (db, customerId, amount, mode, note) {
  var c = findCustomer(db, customerId);
  if (!c) return { ok: false, error: 'Customer not found' };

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

  var nextTotalSettled = round2(Number(c.totalSettled || 0) + normalizedAmount);
  var nextBalance = round2(Number(c.openingBalance || 0) + Number(c.totalBilled || 0) - nextTotalSettled);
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
