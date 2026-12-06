import assert from 'node:assert/strict';
/** Strict CSV parser supports quoted CR/LF and escaped quotes; never splits physical lines as rows. */
export function parseOriginalResultsCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [],
        field = '',
        quoted = false,
        afterQuote = false,
        atStart = true;
    for (let index = 0; index < text.length; index++) {
        const c = text[index];
        if (quoted) {
            if (c === '"') {
                if (text[index + 1] === '"') {
                    field += '"';
                    index++;
                } else {
                    quoted = false;
                    afterQuote = true;
                }
            } else field += c;
            continue;
        }
        if (c === '"') {
            assert.ok(atStart && !afterQuote, 'Unexpected CSV quote.');
            quoted = true;
            atStart = false;
            continue;
        }
        if (c === ',' || c === '\r' || c === '\n') {
            row.push(field);
            field = '';
            atStart = true;
            afterQuote = false;
            if (c !== ',') {
                if (c === '\r') {
                    assert.equal(text[index + 1], '\n', 'Bare CSV CR.');
                    index++;
                }
                rows.push(row);
                row = [];
            }
        } else {
            assert.ok(!afterQuote, 'Text after closing CSV quote.');
            field += c;
            atStart = false;
        }
    }
    assert.equal(quoted, false, 'Truncated quoted CSV field.');
    if (field || row.length || !atStart || afterQuote) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}
