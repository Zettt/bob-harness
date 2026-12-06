import { describe, it, expect } from "bun:test";
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const SKILLS_ROOT = join(process.cwd(), "skills");
const HARNESS_SKILL_DIR = join(SKILLS_ROOT, "bob-harness");

function collectMarkdownFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectMarkdownFiles(full, acc);
    } else if (entry.endsWith(".md")) {
      acc.push(full);
    }
  }
  return acc;
}

describe("Consolidated Bob Harness Skill Pack Contract", () => {
  it("ships bob-harness as the single skill directory and retires the 5 legacy stage skills", () => {
    const dirs = readdirSync(SKILLS_ROOT).filter((entry) => statSync(join(SKILLS_ROOT, entry)).isDirectory());
    expect(dirs).toEqual(["bob-harness"]);
  });

  it("sets disable-model-invocation: true in bob-harness SKILL.md frontmatter", () => {
    const skillMd = readFileSync(join(HARNESS_SKILL_DIR, "SKILL.md"), "utf-8");
    expect(skillMd).toMatch(/^---\n[\s\S]*?name:\s*bob-harness[\s\S]*?disable-model-invocation:\s*true[\s\S]*?---/);
  });

  it("resolves every disclosed reference link in SKILL.md to a non-empty file", () => {
    const skillMd = readFileSync(join(HARNESS_SKILL_DIR, "SKILL.md"), "utf-8");
    const linkMatches = [...skillMd.matchAll(/\]\((references\/[a-z0-9-]+\.md)\)/g)].map((m) => m[1]);
    const expectedRefs = [
      "references/audit.md",
      "references/specifier.md",
      "references/coder.md",
      "references/cleaner.md",
      "references/hardener.md",
      "references/qa.md",
      "references/tools.md",
    ];

    for (const ref of expectedRefs) {
      expect(linkMatches).toContain(ref);
      const absRef = join(HARNESS_SKILL_DIR, ref);
      expect(existsSync(absRef)).toBe(true);
      expect(readFileSync(absRef, "utf-8").trim().length).toBeGreaterThan(80);
    }
  });

  it("enforces zero mandatory git commit/add commands, zero external tdd skill assumptions, and single CLI command source of truth", () => {
    const allDocs = collectMarkdownFiles(HARNESS_SKILL_DIR);
    for (const docPath of allDocs) {
      const content = readFileSync(docPath, "utf-8");
      expect(content).not.toMatch(/\bgit\s+commit\b/);
      expect(content).not.toMatch(/\bgit\s+add\b/);
      expect(content.toLowerCase()).not.toContain("call the skill tool with \"tdd\"");
      if (!docPath.endsWith("references/tools.md")) {
        expect(content).not.toContain("check-mutation --file");
      }
    }

    const toolsRef = readFileSync(join(HARNESS_SKILL_DIR, "references", "tools.md"), "utf-8");
    expect(toolsRef).toContain("check-arch");
    expect(toolsRef).toContain("check-crap");
    expect(toolsRef).toContain("check-mutation");
    expect(toolsRef).toContain("Archify");
  });
});
