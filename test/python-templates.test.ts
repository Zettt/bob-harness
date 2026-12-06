import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const TEMPLATES_DIR = join(process.cwd(), "templates", "python");

describe("Python Verification Templates", () => {
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "bob-py-templates-"));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("contains zero hardcoded legacy project module names in export_arch_graph.py", () => {
    const scriptSource = readFileSync(join(TEMPLATES_DIR, "export_arch_graph.py"), "utf-8");
    for (const legacyToken of ["save_instagram", ".enrich", ".gemini", ".sidecars", ".scraper", ".translator"]) {
      expect(scriptSource).not.toContain(legacyToken);
    }
  });

  it("exports architecture graph and valid meta.output on a generic Python package using stdlib AST", () => {
    const pkgDir = join(workDir, "billing_app");
    mkdirSync(join(pkgDir, "domain"), { recursive: true });
    mkdirSync(join(pkgDir, "usecases"), { recursive: true });
    mkdirSync(join(pkgDir, "adapters"), { recursive: true });

    writeFileSync(join(pkgDir, "__init__.py"), "");
    writeFileSync(join(pkgDir, "domain", "__init__.py"), "");
    writeFileSync(join(pkgDir, "usecases", "__init__.py"), "");
    writeFileSync(join(pkgDir, "adapters", "__init__.py"), "");

    writeFileSync(join(pkgDir, "adapters", "stripe_gateway.py"), "class StripeGateway:\n    pass\n");
    writeFileSync(
      join(pkgDir, "domain", "invoice.py"),
      "from billing_app.adapters.stripe_gateway import StripeGateway\n\nclass Invoice:\n    pass\n"
    );
    writeFileSync(
      join(pkgDir, "usecases", "pay_invoice.py"),
      "from billing_app.domain.invoice import Invoice\n\ndef pay():\n    return Invoice()\n"
    );

    const outDir = join(workDir, "out");
    const res = spawnSync(
      "python3",
      [
        join(TEMPLATES_DIR, "export_arch_graph.py"),
        "--package",
        "billing_app",
        "--root-dir",
        workDir,
        "--story",
        "s1",
        "--output-dir",
        outDir,
      ],
      { encoding: "utf-8" }
    );

    expect(res.status).toBe(0);
    const graphPath = join(outDir, "architecture-graph.json");
    const archifyPath = join(outDir, "architecture.json");
    expect(existsSync(graphPath)).toBe(true);
    expect(existsSync(archifyPath)).toBe(true);

    const graphData = JSON.parse(readFileSync(graphPath, "utf-8"));
    expect(graphData.passed).toBe(false);
    expect(graphData.violations.length).toBe(1);
    expect(graphData.violations[0].from).toBe("billing_app.domain.invoice");
    expect(graphData.violations[0].to).toBe("billing_app.adapters.stripe_gateway");

    const archifyData = JSON.parse(readFileSync(archifyPath, "utf-8"));
    expect(archifyData.meta.output).toBe("architecture.html");
  });

  it("supports custom layer overrides via --rules JSON in export_arch_graph.py", () => {
    const pkgDir = join(workDir, "shop_pkg");
    mkdirSync(join(pkgDir, "core"), { recursive: true });
    mkdirSync(join(pkgDir, "persistence"), { recursive: true });
    writeFileSync(join(pkgDir, "__init__.py"), "");
    writeFileSync(join(pkgDir, "core", "__init__.py"), "");
    writeFileSync(join(pkgDir, "persistence", "__init__.py"), "");
    writeFileSync(join(pkgDir, "persistence", "repo.py"), "X = 1\n");
    writeFileSync(join(pkgDir, "core", "entity.py"), "import shop_pkg.persistence.repo\n");

    const rulesPath = join(workDir, "rules.json");
    writeFileSync(
      rulesPath,
      JSON.stringify({
        layers: {
          domain: [".core"],
          adapters: [".persistence"],
        },
      })
    );

    const outDir = join(workDir, "out-custom");
    const res = spawnSync(
      "python3",
      [
        join(TEMPLATES_DIR, "export_arch_graph.py"),
        "--package",
        "shop_pkg",
        "--root-dir",
        workDir,
        "--rules",
        rulesPath,
        "--output-dir",
        outDir,
      ],
      { encoding: "utf-8" }
    );

    expect(res.status).toBe(0);
    const graphData = JSON.parse(readFileSync(join(outDir, "architecture-graph.json"), "utf-8"));
    expect(graphData.passed).toBe(false);
    expect(graphData.violations.length).toBe(1);
  });

  it("computes Python CRAP score via stdlib AST fallback and coverage JSON", () => {
    const pyFile = join(workDir, "calc.py");
    writeFileSync(
      pyFile,
      [
        "def classify(x, y):",
        "    if x > 0 and y > 0:",
        "        return 'both'",
        "    elif x > 0:",
        "        return 'x'",
        "    return 'none'",
        "",
      ].join("\n")
    );

    const covFile = join(workDir, "cov.json");
    writeFileSync(
      covFile,
      JSON.stringify({
        files: {
          [pyFile]: {
            executed_lines: [1],
            missing_lines: [2, 3, 4, 5, 6],
          },
        },
      })
    );

    const res = spawnSync(
      "python3",
      [join(TEMPLATES_DIR, "check_crap.py"), "--file", pyFile, "--cov-file", covFile, "--json"],
      { encoding: "utf-8" }
    );

    expect(res.status).toBe(1);
    const report = JSON.parse(res.stdout);
    expect(report.passed).toBe(false);
    expect(report.functions.length).toBe(1);
    expect(report.functions[0].complexity).toBe(4);
    expect(report.functions[0].crap).toBeGreaterThan(8);
  });

  it("executes Python mutation engine with custom unittest command", () => {
    const srcFile = join(workDir, "discount.py");
    const testFile = join(workDir, "test_discount.py");
    writeFileSync(
      srcFile,
      "def eligible(age):\n    if age >= 18:\n        return True\n    return False\n"
    );
    writeFileSync(
      testFile,
      [
        "import unittest",
        "from discount import eligible",
        "class DiscountTest(unittest.TestCase):",
        "    def test_adult(self):",
        "        self.assertTrue(eligible(18))",
        "        self.assertFalse(eligible(17))",
        "if __name__ == '__main__':",
        "    unittest.main()",
        "",
      ].join("\n")
    );

    const res = spawnSync(
      "python3",
      [
        join(TEMPLATES_DIR, "run_mutation.py"),
        "--file",
        srcFile,
        "--test-cmd",
        `python3 ${testFile}`,
        "--json",
      ],
      { cwd: workDir, encoding: "utf-8" }
    );

    expect(res.status).toBe(0);
    const lines = res.stdout.trim().split("\n");
    const jsonStart = lines.findIndex((l) => l.trim().startsWith("{"));
    const report = JSON.parse(lines.slice(jsonStart).join("\n"));
    expect(report.passed).toBe(true);
    expect(report.total_mutants).toBeGreaterThanOrEqual(2);
    expect(report.survived_mutants).toBe(0);
  });

  it("supports allowedImports + path patterns in export_arch_graph.py and treats files absent from --cov-file as 0% coverage", () => {
    const pkgDir = join(workDir, "svc");
    mkdirSync(join(pkgDir, "domain"), { recursive: true });
    mkdirSync(join(pkgDir, "adapters"), { recursive: true });
    writeFileSync(join(pkgDir, "__init__.py"), "");
    writeFileSync(join(pkgDir, "domain", "__init__.py"), "");
    writeFileSync(join(pkgDir, "adapters", "__init__.py"), "");
    writeFileSync(join(pkgDir, "adapters", "repo.py"), "DATA = 1\n");
    writeFileSync(join(pkgDir, "domain", "core.py"), "from svc.adapters.repo import DATA\n");

    const rulesFile = join(workDir, "architecture_rules.json");
    writeFileSync(
      rulesFile,
      JSON.stringify({
        layers: { domain: ["/domain/"], adapters: ["/adapters/"] },
        allowedImports: { domain: ["domain"], adapters: ["domain", "adapters"] },
      })
    );

    const outDir = join(workDir, "arch-out");
    const archRes = spawnSync(
      "python3",
      [
        join(TEMPLATES_DIR, "export_arch_graph.py"),
        "--package",
        "svc",
        "--root-dir",
        workDir,
        "--rules",
        rulesFile,
        "--output-dir",
        outDir,
      ],
      { encoding: "utf-8" }
    );
    expect(archRes.status).toBe(0);
    const graph = JSON.parse(readFileSync(join(outDir, "architecture-graph.json"), "utf-8"));
    expect(graph.passed).toBe(false);
    expect(graph.violations.length).toBe(1);

    const pyFile = join(workDir, "unloaded.py");
    writeFileSync(pyFile, "def branchy(x):\n    if x > 1:\n        return 1\n    if x < 0:\n        return -1\n    return 0\n");
    const emptyCovFile = join(workDir, "cov.json");
    writeFileSync(emptyCovFile, JSON.stringify({ files: {} }));

    const crapRes = spawnSync(
      "python3",
      [join(TEMPLATES_DIR, "check_crap.py"), "--file", pyFile, "--cov-file", emptyCovFile, "--json"],
      { encoding: "utf-8" }
    );
    expect(crapRes.status).toBe(1);
    const crapReport = JSON.parse(crapRes.stdout);
    expect(crapReport.functions[0].coverage).toBe(0);
    expect(crapReport.functions[0].crap).toBe(12);
  });
});
