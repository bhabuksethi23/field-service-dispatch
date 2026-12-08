// Minimal CSV writer — this app has one export, so a dependency felt like
// overkill for "wrap the field in quotes if it has a comma in it."
function toCsv(rows, columns) {
  const escape = (value) => {
    const s = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => escape(c.label)).join(',');
  const lines = rows.map((row) => columns.map((c) => escape(c.get(row))).join(','));
  return [header, ...lines].join('\n');
}

module.exports = { toCsv };
