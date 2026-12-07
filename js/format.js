// Formatació i utilitats de dates. Sense dependències.
const Fmt = (() => {
  const eurF = new Intl.NumberFormat('ca-ES', { style: 'currency', currency: 'EUR' });
  const eur0F = new Intl.NumberFormat('ca-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  const eurC = new Intl.NumberFormat('ca-ES', { style: 'currency', currency: 'EUR', notation: 'compact', maximumFractionDigits: 1 });
  const pctF = new Intl.NumberFormat('ca-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const llarg = new Intl.DateTimeFormat('ca-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const mesAny = new Intl.DateTimeFormat('ca-ES', { month: 'long', year: 'numeric' });
  const MESOS = ['gen', 'febr', 'març', 'abr', 'maig', 'juny', 'jul', 'ag', 'set', 'oct', 'nov', 'des'];

  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const asDate = s => new Date(s + 'T12:00:00');

  return {
    r2,
    eur: n => eurF.format(Math.abs(n) < 0.005 ? 0 : n),
    eur0: n => eur0F.format(Math.round(n) || 0), // sense cèntims, per a les xifres que es miren d'un cop d'ull
    eurCompact: n => eurC.format(n),
    pct: n => (Number.isFinite(n) ? pctF.format(n) : '0,0') + ' %',
    today() {
      const d = new Date();
      return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    },
    year: s => +s.slice(0, 4),
    month: s => +s.slice(5, 7),
    quarter: s => Math.floor((+s.slice(5, 7) - 1) / 3) + 1,
    monthKey: s => s.slice(0, 7),
    monthLabel: k => MESOS[+k.slice(5, 7) - 1] + ' ' + k.slice(2, 4),
    monthName: k => mesAny.format(asDate(k + '-15')),
    date: s => s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4),
    dateLong: s => llarg.format(asDate(s)),
    // Les n claus de mes (AAAA-MM) que acaben a `key`, en ordre cronològic.
    lastMonths(n, key) {
      let y = +key.slice(0, 4), m = +key.slice(5, 7);
      const out = [];
      for (let i = 0; i < n; i++) {
        out.unshift(`${y}-${String(m).padStart(2, '0')}`);
        if (--m === 0) { m = 12; y--; }
      }
      return out;
    },
    num(v) {
      const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
      return Number.isFinite(n) ? n : 0;
    },
    esc: s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  };
})();

if (typeof module !== 'undefined') module.exports = Fmt;
