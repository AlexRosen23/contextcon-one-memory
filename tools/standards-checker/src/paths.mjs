// Path predicates over project-relative, forward-slash paths.
const segments = (p) => p.split('/').slice(0, -1);

export const basename = (p) => p.slice(p.lastIndexOf('/') + 1);
export const inSrc = (p) => segments(p).includes('src');
export const isTs = (p) => /\.(ts|tsx|mts|cts)$/.test(p);
export const isSql = (p) => p.endsWith('.sql');
export const srcTs = (p) => isTs(p) && inSrc(p);
export const isMigration = (p) => isSql(p) && segments(p).includes('migrations');
export const underTests = (p) => segments(p).includes('__tests__');
export const isTestFile = (p) => /\.(test|spec)\.(ts|tsx|mts|cts)$/.test(p) || (isTs(p) && underTests(p));
// SQL that defines columns: migrations, or .sql kept under src/.
export const columnSql = (p) => isMigration(p) || (isSql(p) && inSrc(p));
