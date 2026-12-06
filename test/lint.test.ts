import { describe, it, expect } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { lintRepository } from "../scripts/lint";

describe("Repository Lint Script", () => {
  it("detects banned suppression comments, .bak files, and passes clean TypeScript files", () => {
    const dir = mkdtempSync(join(tmpdir(), "bob-test-lint-"));
    try {
      writeFileSync(join(dir, "clean.ts"), "export const ok = 1;\n");
      expect(lintRepository(dir)).toEqual([]);

      const tag = "@" + "ts-ignore";
      writeFileSync(join(dir, "legacy.ts.bak"), "old\n");
      writeFileSync(join(dir, "bad.ts"), `// ${tag}\nexport const x = 1;\n`);
      const issues = lintRepository(dir);
      expect(issues.some((i) => i.includes("leftover backup file"))).toBe(true);
      expect(issues.some((i) => i.includes(tag))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
