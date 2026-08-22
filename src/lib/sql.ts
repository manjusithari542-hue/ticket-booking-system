/**
 * Split a multi-statement SQL file into individual statements, honouring
 * `$$ ... $$` dollar-quoted blocks (which legitimately contain semicolons).
 * Prisma's extended query protocol rejects multiple statements per call, so raw
 * SQL files must be executed one statement at a time.
 */
export function splitSql(input: string): string[] {
  const noComments = input
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("--");
      return idx >= 0 ? line.slice(0, idx) : line;
    })
    .join("\n");

  const statements: string[] = [];
  let buf = "";
  let inDollar = false;
  for (let i = 0; i < noComments.length; i++) {
    if (noComments.slice(i, i + 2) === "$$") {
      inDollar = !inDollar;
      buf += "$$";
      i++;
      continue;
    }
    const ch = noComments[i]!;
    if (ch === ";" && !inDollar) {
      if (buf.trim()) statements.push(buf.trim());
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) statements.push(buf.trim());
  return statements;
}
