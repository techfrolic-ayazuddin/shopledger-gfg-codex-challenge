var config = require('../config');

function find(products, id) {
  if ((typeof id !== 'number' && typeof id !== 'string') ||
      (typeof id === 'string' && id.trim() === '')) return null;
  for (var i = 0; i < products.length; i++) {
    if (products[i].id == id) return products[i];
  }
  return null;
}

exports.find = find;

function getInventoryLevels(product) {
  if (!product || typeof product !== 'object') return null;
  if (!Object.prototype.hasOwnProperty.call(product, 'stock') ||
      !Object.prototype.hasOwnProperty.call(product, 'reserved')) {
    return null;
  }

  var rawStock = product.stock;
  var rawReserved = product.reserved;
  if ((typeof rawStock !== 'number' && typeof rawStock !== 'string') ||
      (typeof rawReserved !== 'number' && typeof rawReserved !== 'string') ||
      (typeof rawStock === 'string' && rawStock.trim() === '') ||
      (typeof rawReserved === 'string' && rawReserved.trim() === '')) {
    return null;
  }

  var stock = Number(rawStock);
  var reserved = Number(rawReserved);
  if (!Number.isFinite(stock) || stock < 0 || stock > Number.MAX_SAFE_INTEGER ||
      !Number.isFinite(reserved) || reserved < 0 || reserved > Number.MAX_SAFE_INTEGER) {
    return null;
  }

  return { stock: stock, reserved: reserved };
}

// Vikram (2021-06): sellable stock excludes units held for wholesale quotes
function getSellableStock(product) {
  if (!product) return 0;
  var levels = getInventoryLevels(product);
  if (!levels) return 0;
  return Math.max(0, levels.stock - levels.reserved);
}

exports.getSellableStock = getSellableStock;

function parseQuantity(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') ||
      (typeof value === 'string' && value.trim() === '')) return null;
  var qty = Number(value);
  return Number.isSafeInteger(qty) && qty > 0 ? qty : null;
}

// returns {ok: true} or {ok: false, msg: '...'}
exports.check = function (products, items) {
  if (!Array.isArray(items)) {
    return { ok: false, msg: 'Invalid order items' };
  }

  var requestedByProduct = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, msg: 'Invalid order item' };
    }

    var p = find(products, item.id);
    if (!p) return { ok: false, msg: 'Unknown product ' + items[i].id };

    var qty = parseQuantity(item.qty);
    if (qty === null) {
      return { ok: false, msg: 'Invalid quantity for ' + p.name };
    }

    var requested = null;
    for (var j = 0; j < requestedByProduct.length; j++) {
      if (requestedByProduct[j].product === p) {
        requested = requestedByProduct[j];
        break;
      }
    }

    if (requested) {
      requested.qty += qty;
    } else {
      requestedByProduct.push({ product: p, qty: qty });
    }
    if (!Number.isSafeInteger(requested ? requested.qty : qty)) {
      return { ok: false, msg: 'Invalid quantity for ' + p.name };
    }
  }

  for (var k = 0; k < requestedByProduct.length; k++) {
    var requestedItem = requestedByProduct[k];
    var p = requestedItem.product;
    var levels = getInventoryLevels(p);
    if (!levels) {
      return { ok: false, msg: 'Invalid inventory quantities for ' + p.name };
    }
    var sellable = getSellableStock(p);
    if (!Number.isFinite(sellable) || requestedItem.qty > sellable) {
      return {
        ok: false,
        msg: p.name + ' is out of stock (' + sellable + ' sellable available)'
      };
    }
  }
  return { ok: true };
};

// Deducts committed order quantities from physical stock
exports.reserve = function (products, items) {
  var result = exports.check(products, items);
  if (!result.ok) return result;

  var quantities = [];
  for (var i = 0; i < items.length; i++) {
    var p = find(products, items[i].id);
    var entry = null;
    for (var j = 0; j < quantities.length; j++) {
      if (quantities[j].product === p) {
        entry = quantities[j];
        break;
      }
    }
    if (entry) entry.qty += Number(items[i].qty);
    else quantities.push({ product: p, qty: Number(items[i].qty) });
  }

  for (var k = 0; k < quantities.length; k++) {
    var levels = getInventoryLevels(quantities[k].product);
    if (!levels || levels.stock < quantities[k].qty) {
      return { ok: false, msg: 'Invalid stock quantity for ' + quantities[k].product.name };
    }
  }

  for (var n = 0; n < quantities.length; n++) {
    var levels = getInventoryLevels(quantities[n].product);
    quantities[n].product.stock = levels.stock - quantities[n].qty;
  }
  return { ok: true };
};

// Restores committed order quantities to physical stock
exports.release = function (products, items) {
  if (!Array.isArray(items)) {
    return { ok: false, msg: 'Invalid order items' };
  }

  var quantities = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, msg: 'Invalid order item' };
    }

    var productId = item.id !== undefined && item.id !== null ? item.id : item.productId;
    var p = find(products, productId);
    if (!p) return { ok: false, msg: 'Unknown product ' + productId };

    var qty = parseQuantity(item.qty);
    if (qty === null) {
      return { ok: false, msg: 'Invalid quantity for ' + p.name };
    }

    var entry = null;
    for (var j = 0; j < quantities.length; j++) {
      if (quantities[j].product === p) {
        entry = quantities[j];
        break;
      }
    }
    if (entry) entry.qty += qty;
    else quantities.push({ product: p, qty: qty });
    if (!Number.isSafeInteger(entry ? entry.qty : qty)) {
      return { ok: false, msg: 'Invalid quantity for ' + p.name };
    }
  }

  for (var k = 0; k < quantities.length; k++) {
    var levels = getInventoryLevels(quantities[k].product);
    if (!levels || levels.stock + quantities[k].qty > Number.MAX_SAFE_INTEGER) {
      return { ok: false, msg: 'Invalid stock quantity for ' + quantities[k].product.name };
    }
  }

  for (var n = 0; n < quantities.length; n++) {
    var quantity = quantities[n];
    var levels = getInventoryLevels(quantity.product);
    quantity.product.stock = levels.stock + quantity.qty;
  }
  return { ok: true };
};

exports.summarize = function (products) {
  var totalSkus = products.length;
  var outOfStockCount = 0;
  var lowStockCount = 0;
  var totalValuation = 0;

  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var sellable = getSellableStock(p);
    var reorder = p.reorderLevel || config.inventory.defaultReorderLevel;

    totalValuation += Number(p.stock || 0) * Number(p.price || 0);
    if (sellable === 0) {
      outOfStockCount++;
    } else if (sellable <= reorder) {
      lowStockCount++;
    }
  }

  return {
    totalSkus: totalSkus,
    outOfStockCount: outOfStockCount,
    lowStockCount: lowStockCount,
    totalValuation: Math.round(totalValuation * 100) / 100
  };
};
