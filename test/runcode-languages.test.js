// The runCode language table (ADR 01259): pure, so every platform's shape is
// checked here without a toolchain.
import assert from "node:assert/strict";
import {
  BUILT_IN_LANGUAGES,
  resolveLanguage,
  expandCommand,
  prepareSource,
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

  describe("prepareSource", function () {
    it("names a Java file after its public class, ignoring comments", function () {
      const code = "// public class Wrong {}\n/* public class AlsoWrong */\npublic final class Hello { }";
      assert.equal(prepareSource(resolveLanguage("java", {}, "linux"), code).file, "Hello.java");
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
    });

    it("starts PowerShell files with a BOM", function () {
      assert.equal(prepareSource(resolveLanguage("pwsh", {}, "win32"), "1").code, "\uFEFF1");
    });

    it("leaves other code as written", function () {
      assert.deepEqual(prepareSource(resolveLanguage("go", {}, "linux"), "package main"), { file: "main.go", code: "package main" });
    });
  });
});
