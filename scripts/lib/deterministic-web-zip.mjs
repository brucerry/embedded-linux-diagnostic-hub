// ZIP uses a local wall clock, so set the DOS timestamp explicitly.
export function deterministicWebZip(contents, zipSync) {
    const order = Object.keys(contents).sort();
    const sorted = Object.create(null);
    for (const key of order) sorted[key] = contents[key];
    return zipSync(sorted, { mtime: new Date(2000, 0, 1, 12, 0, 0) });
}
