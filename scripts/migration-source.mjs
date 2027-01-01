import {createHash} from 'node:crypto';

// Git may check out SQL with CRLF on Windows. The reviewed repository and
// production ledger use LF. Do not normalize any other whitespace or content.
export const migrationSource = source => source.replace(/\r\n/g, '\n');
const sha = source => createHash('sha256').update(source, 'utf8').digest('hex');
export const migrationDigest = source => sha(migrationSource(source));
// Earlier local installations may have recorded a Windows CRLF checksum.
// Production always requires the canonical LF digest.
export function matchesLocalMigrationDigest(source, digest) {
  const lf = migrationSource(source);
  return sha(lf) === digest || sha(lf.replace(/\n/g, '\r\n')) === digest;
}
