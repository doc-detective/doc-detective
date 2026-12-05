// The runCode language table (ADR 01259): pure, so every platform's shape is
// checked here without a toolchain.
import assert from "node:assert/strict";
import {
  BUILT_IN_LANGUAGES,
  resolveLanguage,
  expandCommand,
  prepareSource,
  majorVersion,
} from "../dist/core/tests/runCodeLanguages.js";

describe("runCode languages", function () {
  it("lists every built-in", function () {
    assert.deepEqual([...BUILT_IN_LANGUAGES].sort(), [
      "bash", "c", "cpp", "csharp", "go", "java", "javascript", "kotlin",
      "php", "powershell", "python", "ruby", "rust", "typescript",
    ]);
  });

  for (const [short, name] of [
    ["py", "python"], ["js", "javascript"], ["ts", "typescript"], ["cs", "csharp"],
    ["rb", "ruby"], ["rs", "rust"], ["pwsh", "powershell"], ["kt", "kotlin"], ["c++", "cpp"],
  ]) {
    it(`resolves the short name ${short} to ${name}`, function () {
      assert.equal(resolveLanguage(short, {}, "linux").name, name);
    });
  }

  it("returns null for an unknown language", function () {
    assert.equal(resolveLanguage("kotln", {}, "linux"), null);
  });

  it("compiles the compiled languages", function () {
    for (const name of ["go", "java", "csharp", "rust", "kotlin", "c", "cpp"]) {
      assert.ok(resolveLanguage(name, {}, "linux").compile, name);
    }
    for (const name of ["python", "javascript", "typescript", "bash", "ruby", "php", "powershell"]) {
      assert.equal(resolveLanguage(name, {}, "linux").compile, undefined, name);
    }
  });

  it("runs built-ins natively, and bash through bash", function () {
    assert.equal(resolveLanguage("go", {}, "win32").shell, "native");
    assert.equal(resolveLanguage("bash", {}, "win32").shell, "bash");
  });

  it("probes the platform's PowerShell names", function () {
    assert.deepEqual(resolveLanguage("pwsh", {}, "win32").tools.pwsh, ["pwsh", "powershell"]);
    assert.deepEqual(resolveLanguage("pwsh", {}, "darwin").tools.pwsh, ["pwsh"]);
  });

  it("falls back from python to python3", function () {
    assert.deepEqual(resolveLanguage("python", {}, "darwin").tools.python, ["python", "python3"]);
  });

  it("adds a language from codeLanguages, run through bash with no probe", function () {
    const lua = resolveLanguage("lua", { lua: { file: "main.lua", run: "lua {file}" } }, "win32");
    assert.deepEqual(
      { name: lua.name, file: lua.file, run: lua.run, compile: lua.compile, shell: lua.shell, tools: lua.tools },
      { name: "lua", file: "main.lua", run: "lua {file}", compile: undefined, shell: "bash", tools: {} }
    );
  });

  it("replaces a built-in's run, and its compile with it", function () {
    const go = resolveLanguage("go", { go: { run: "go run {file}" } }, "linux");
    assert.equal(go.run, "go run {file}");
    assert.equal(go.compile, undefined);
    assert.equal(go.file, "main.go");
    assert.equal(go.shell, "bash");
    assert.deepEqual(go.tools, {});
  });

  it("reaches a built-in's override through its short name", function () {
    assert.equal(resolveLanguage("ts", { typescript: { run: "npx tsx {file}" } }, "linux").run, "npx tsx {file}");
  });

  it("keeps a built-in's commands when only its file changes", function () {
    const go = resolveLanguage("go", { go: { file: "app.go" } }, "linux");
    assert.equal(go.file, "app.go");
    assert.ok(go.compile);
    assert.equal(go.shell, "native");
  });

  describe("expandCommand", function () {
    const values = { file: "/tmp/a b/main.go", dir: "/tmp/a b", output: "/tmp/a b/main", go: "go" };

    it("fills placeholders and quotes paths with spaces", function () {
      assert.equal(
        expandCommand("{go} build -o {output} {file}", values, "linux"),
        'go build -o "/tmp/a b/main" "/tmp/a b/main.go"'
      );
    });

    it("uses forward slashes on Windows", function () {
      assert.equal(
        expandCommand("{output}", { output: "C:\\Temp\\x\\main.exe" }, "win32"),
        "C:/Temp/x/main.exe"
      );
    });

    it("leaves unknown braces alone", function () {
      assert.equal(expandCommand("echo {nope} {}", {}, "linux"), "echo {nope} {}");
    });
  });

  describe("majorVersion", function () {
    it("reads the major version from a version command's output", function () {
      assert.equal(majorVersion("10.0.100\n"), 10);
      assert.equal(majorVersion("openjdk 21.0.5 2024-10-15 LTS\nOpenJDK Runtime Environment"), 21);
      assert.equal(majorVersion("java 25 2025-09-16 LTS"), 25);
      assert.ok(Number.isNaN(majorVersion("")));
    });
  });

  it("keeps every path a whole placeholder, so quoting a path with spaces holds", function () {
    for (const name of BUILT_IN_LANGUAGES) {
      const { compile = "", run } = resolveLanguage(name, {}, "win32");
      assert.doesNotMatch(`${compile} ${run}`, /\}[/\\]/, name);
    }
  });

  it("needs .NET 10 for C#", function () {
    assert.deepEqual(resolveLanguage("csharp", {}, "linux").minVersion, { dotnet: 10 });
  });

  it("resolves a custom language named like an Object property", function () {
    assert.equal(resolveLanguage("constructor", {}, "linux"), null);
    assert.equal(resolveLanguage("constructor", { constructor: { file: "m.js", run: "node {file}" } }, "linux").name, "constructor");
  });

  describe("prepareSource", function () {
    it("names a Java file after its public class, ignoring comments", function () {
      const code = "// public class Wrong {}\n/* public class AlsoWrong */\npublic final class Hello { }";
      assert.equal(prepareSource(resolveLanguage("java", {}, "linux"), code).file, "Hello.java");
    });

    it("ignores a public class inside an unclosed comment, quickly", function () {
      this.timeout(2000);
      const code = "public class Real {}\n/*" + "a/*".repeat(50000) + " public class Hidden {}";
      assert.equal(prepareSource(resolveLanguage("java", {}, "linux"), code).file, "Real.java");
    });

    it("runs the Java class that declares main, with its package", function () {
      const java = resolveLanguage("java", {}, "linux");
      const code = "package com.example;\nclass Helper {}\npublic class App {\n  public static void main(String[] args) {}\n}";
      assert.deepEqual(prepareSource(java, code), { file: "App.java", code, main: "com.example.App" });
      assert.equal(prepareSource(java, "class Only {}").main, "Main");
      const nested = "public class App {\n  static class Helper {}\n  public static void main(String[] args) {}\n}";
      assert.equal(prepareSource(java, nested).main, "App");
      assert.equal(prepareSource(java, "class Helper {}\nclass App { void main() {} }").main, "App");
      assert.equal(prepareSource(java, "void main() { IO.println(1); }").main, "Main");
      const quoted = 'class Helper { String note = "void main( { /* //"; char c = \'{\'; }\npublic class App { void main() {} }';
      assert.deepEqual(prepareSource(java, quoted), { file: "App.java", code: quoted, main: "App" });
    });

    it("reads quotes inside Java comments as comment text", function () {
      const java = resolveLanguage("java", {}, "linux");
      for (const code of [
        '/* " */ public class App { String value = "x"; void main() {} }',
        "/* it's */ public class App { void main() {} }",
        "// it's\npublic class App { void main() {} }",
        'class Url { String u = "http://x"; }\npublic class App { void main() {} }',
      ]) {
        assert.deepEqual(prepareSource(java, code), { file: "App.java", code, main: "App" }, code);
      }
    });

    it("scans unclosed Java quotes quickly", function () {
      this.timeout(2000);
      const code = '"' + '\\"'.repeat(50000) + "\npublic class App { void main() {} }";
      assert.equal(prepareSource(resolveLanguage("java", {}, "linux"), code).main, "App");
    });

    it("names a Java file Main.java without a public class", function () {
      assert.equal(prepareSource(resolveLanguage("java", {}, "linux"), "class X {}").file, "Main.java");
    });

    it("keeps a codeLanguages file name for Java", function () {
      assert.equal(prepareSource(resolveLanguage("java", { java: { file: "App.java" } }, "linux"), "public class Hello {}").file, "App.java");
    });

    it("adds an opening tag to PHP that has none", function () {
      const php = resolveLanguage("php", {}, "linux");
      assert.equal(prepareSource(php, "echo 1;").code, "<?php echo 1;");
      assert.equal(prepareSource(php, "<?php echo 1;").code, "<?php echo 1;");
      assert.equal(prepareSource(php, "<html><?= 1 ?>").code, "<html><?= 1 ?>");
      assert.equal(prepareSource(php, 'echo "<?= 42 ?>"; exit(7);').code, '<?php echo "<?= 42 ?>"; exit(7);');
    });

    it("starts PowerShell files with a BOM", function () {
      assert.equal(prepareSource(resolveLanguage("pwsh", {}, "win32"), "1").code, "\uFEFF1");
    });

    it("leaves other code as written", function () {
      assert.deepEqual(prepareSource(resolveLanguage("go", {}, "linux"), "package main"), { file: "main.go", code: "package main" });
    });
  });
});

describe("runCode runner", function () {
  this.timeout(60000);
  const config = { logLevel: "silent" };
  const run = (runCode, extra = {}) =>
    import("../dist/core/tests/runCode.js").then((m) =>
      m.runCode({ config: { ...config, ...extra }, step: { runCode } })
    );
  const find = (assertions, token) => (assertions || []).find((a) => a.statement.includes(token));

  it("fails an unknown language at run time", async function () {
    const result = await run({ language: "kotln", code: "x" });
    assert.equal(result.status, "FAIL");
    assert.match(result.description, /^Couldn't run `kotln` code\. Use a built-in language \(`bash`, `c`, .*\) or define `kotln` in `codeLanguages`\.$/);
  });

  it("runs TypeScript on the running Node", async function () {
    const result = await run({ language: "ts", code: "const n: number = 2;\nconsole.log(`two ${n}`);", stdio: "two 2" });
    assert.equal(result.status, "PASS", result.description);
  });

  it("runs a codeLanguages language", async function () {
    const result = await run(
      { language: "echoer", code: "hi from file", args: ["x"], stdio: "hi from file x" },
      { codeLanguages: { echoer: { file: "in.txt", run: "echo \"$(cat {file})\"" } } }
    );
    assert.equal(result.status, "PASS", result.description);
  });

  it("compiles, then runs, and asserts the compile first", async function () {
    const result = await run(
      { language: "built", code: "x", stdio: "ran" },
      { codeLanguages: { built: { file: "a.txt", compile: "cp {file} {dir}/b.txt", run: "test -f {dir}/b.txt && echo ran" } } }
    );
    assert.equal(result.status, "PASS", result.description);
    assert.equal(result.outputs.compiled, true);
    assert.equal(result.assertions[0].statement, "$$outputs.compiled == true");
    assert.equal(result.assertions[0].result, "PASS");
    assert.ok(find(result.assertions, "exitCode"));
  });

  it("fails a compile error whatever exitCodes says, and doesn't run", async function () {
    const result = await run(
      { language: "broken", code: "x", exitCodes: [4], stdio: "ran" },
      { codeLanguages: { broken: { file: "a.txt", compile: "echo nope >&2; exit 4", run: "echo ran" } } }
    );
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't compile the `broken` code. `echo nope >&2; exit 4` returned exit code 4. Its output is in `outputs.stdio`.");
    assert.equal(result.outputs.compiled, false);
    assert.equal(result.outputs.exitCode, 4);
    assert.match(result.outputs.stdio.stderr, /nope/);
    assert.equal(result.assertions[0].result, "FAIL");
    assert.ok(result.assertions.slice(1).every((a) => a.result === "SKIPPED"));
  });

  it("fails a compile that runs past timeout", async function () {
    const result = await run(
      { language: "slow", code: "x", timeout: 300 },
      { codeLanguages: { slow: { file: "a.txt", compile: "sleep 5", run: "echo ran" } } }
    );
    assert.equal(result.status, "FAIL");
    assert.equal(result.description, "Couldn't compile the `slow` code within 300 ms. To allow more time, raise `timeout`.");
  });

  it("fails a missing toolchain with an environment message", async function () {
    const saved = process.env.PATH;
    process.env.PATH = "";
    try {
      const result = await run({ language: "go", code: "package main" });
      assert.equal(result.status, "FAIL");
      assert.equal(result.description, "Couldn't find `go`, which `go` code needs. Install Go and add it to your PATH.");
    } finally {
      process.env.PATH = saved;
    }
  });

  it("gives each step its own temp folder and removes it", async function () {
    const result = await run(
      { language: "where", code: "x" },
      { codeLanguages: { where: { file: "a.txt", run: "cd {dir} && pwd -W 2>/dev/null || pwd" } } }
    );
    assert.equal(result.status, "PASS", result.description);
    const dir = result.outputs.stdio.stdout.trim();
    assert.match(dir, /doc-detective-/);
    const fs = await import("node:fs");
    assert.equal(fs.existsSync(dir), false);
  });
});
