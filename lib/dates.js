// Date utilities for ShopLedger (Indian DD/MM/YYYY format)

function pad2(n) {
  return ('0' + n).slice(-2);
}

exports.today = function () {
  var d = new Date();
  return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
};

// Parses stored DD/MM/YYYY dates and browser YYYY-MM-DD dates without using
// local-time Date parsing, which can shift calendar days across time zones.
exports.parseDate = function (str) {
  if (typeof str !== 'string') return null;
  var s = str.trim();
  var day;
  var month;
  var year;
  var match;

  if ((match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s))) {
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  } else if ((match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    return null;
  }

  if (year < 1 || month < 1 || month > 12) return null;
  var daysInMonth = [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day < 1 || day > daysInMonth[month - 1]) return null;

  return {
    year: year,
    month: month,
    day: day,
    key: year * 10000 + month * 100 + day
  };
};

// Date-picker filtering accepts either supported format and returns the
// existing stored format for callers that need a normalized display value.
exports.normalizeDateKey = function (str) {
  var parsed = exports.parseDate(str);
  if (!parsed) return '';
  return pad2(parsed.day) + '/' + pad2(parsed.month) + '/' + ('0000' + parsed.year).slice(-4);
};

exports.getFiscalYear = function (dateStr) {
  var parsed = exports.parseDate(dateStr);
  if (!parsed) return 'FY21-22';
  var month = parsed.month;
  var year = parsed.year;
  if (month >= 4) {
    return 'FY' + String(year).slice(-2) + '-' + String(year + 1).slice(-2);
  }
  return 'FY' + String(year - 1).slice(-2) + '-' + String(year).slice(-2);
};
