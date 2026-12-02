import fs from 'node:fs';
import path from 'node:path';

export function splitSqlStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let inBlockComment = false;
  let compoundDepth = 0;

  const isIdentChar = (ch: string | undefined) => Boolean(ch && /[A-Za-z0-9_]/.test(ch));

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    if (inBlockComment) {
      if (ch === '*' && sql[i + 1] === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (!inSingle && !inDouble && ch === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }
    if (!inSingle && !inDouble && ch === '/' && sql[i + 1] === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) {
      if (sql[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      cur += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
      continue;
    }

    if (!inSingle && !inDouble) {
      if (isIdentChar(ch) && !isIdentChar(sql[i - 1])) {
        let j = i;
        while (j < sql.length && isIdentChar(sql[j])) j++;
        const word = sql.slice(i, j).toUpperCase();
        if (word === 'BEGIN') {
          const rest = sql.slice(j).trimStart().toUpperCase();
          const isStandaloneTxn =
            rest.startsWith(';') ||
            rest.startsWith('TRANSACTION') ||
            rest.startsWith('DEFERRED') ||
            rest.startsWith('IMMEDIATE') ||
            rest.startsWith('EXCLUSIVE');
          if (!isStandaloneTxn) {
            compoundDepth++;
          }
        } else if (word === 'CASE') {
          compoundDepth++;
        } else if (word === 'END' && compoundDepth > 0) {
          compoundDepth--;
        }
        cur += sql.slice(i, j);
        i = j - 1;
        continue;
      }

      if (ch === ';' && compoundDepth === 0) {
        const trimmed = cur.trim();
        if (trimmed) out.push(trimmed);
        cur = '';
        continue;
      }
    }

    cur += ch;
  }

  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

export async function applyMigrationsToD1(db: D1Database, migDir: string): Promise<void> {
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migDir, file), 'utf8');
    for (const stmt of splitSqlStatements(sql)) {
      await db.prepare(stmt).run();
    }
  }
}
