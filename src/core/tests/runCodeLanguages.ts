// How runCode runs each language (ADR 01259). Pure data and string work, so
// it's tested on every platform without a toolchain.
//
// A command template uses `{file}`, `{dir}`, `{output}`, and one placeholder
// per tool. Each tool lists the commands to try, first found wins.

type Language = {
  name: string;
  file: string;
  compile?: string;
  run: string;
  // Placeholder -> commands to try. Empty for a codeLanguages definition,
  // which isn't probed: the shell reports a missing command.
  tools: Record<string, string[]>;
  // `native` is cmd on Windows and bash elsewhere, so a Git-less Windows host
  // never installs Git Bash for a language that doesn't need it.
  shell: "native" | "bash";
  // Placeholder -> minimum major version, checked with `<tool> --version`.
  minVersion?: Record<string, number>;
  // codeLanguages `tools`: mise tools, as `name@version`, put first on PATH.
  miseTools?: string[];
};

const SHORT_NAMES: Record<string, string> = {
  py: "python", js: "javascript", ts: "typescript", cs: "csharp", rb: "ruby",
  rs: "rust", pwsh: "powershell", kt: "kotlin", "c++": "cpp",
};

function builtIns(platform: string): Record<string, Omit<Language, "name">> {
  const native = "native" as const;
  return {
    bash: { file: "main.sh", run: "bash {file}", tools: {}, shell: "bash" },
    python: { file: "main.py", run: "{python} {file}", tools: { python: ["python", "python3"] }, shell: native },
    javascript: { file: "main.js", run: "{node} {file}", tools: { node: ["node"] }, shell: native },
    // The Node running Doc Detective strips types; runCode fills in `{node}`.
    typescript: { file: "main.ts", run: "{node} --disable-warning=ExperimentalWarning {file}", tools: {}, shell: native },
    go: { file: "main.go", compile: "{go} build -o {output} {file}", run: "{output}", tools: { go: ["go"] }, shell: native },
    // `{main}` is the class that declares main, so a helper class may come first.
    java: {
      file: "Main.java",
      compile: "{javac} -d {dir} {file}",
      run: "{java} -cp {dir} {main}",
      tools: { javac: ["javac"], java: ["java"] },
      shell: native,
    },
    csharp: {
      file: "main.cs",
      compile: "{dotnet} build {file} -o {dir} -p:PublishAot=false --nologo -v q",
      run: "{output}",
      tools: { dotnet: ["dotnet"] },
      shell: native,
      minVersion: { dotnet: 10 },
    },
    ruby: { file: "main.rb", run: "{ruby} {file}", tools: { ruby: ["ruby"] }, shell: native },
    php: { file: "main.php", run: "{php} {file}", tools: { php: ["php"] }, shell: native },
    rust: { file: "main.rs", compile: "{rustc} --edition 2021 -o {output} {file}", run: "{output}", tools: { rustc: ["rustc"] }, shell: native },
    powershell: {
      file: "main.ps1",
      run: "{pwsh} -NoProfile -NonInteractive -ExecutionPolicy Bypass -File {file}",
      tools: { pwsh: platform === "win32" ? ["pwsh", "powershell"] : ["pwsh"] },
      shell: native,
    },
    kotlin: {
      file: "main.kt",
      compile: "{kotlinc} {file} -include-runtime -d {jar}",
      run: "{java} -jar {jar}",
      tools: { kotlinc: ["kotlinc"], java: ["java"] },
      shell: native,
    },
    c: { file: "main.c", compile: "{cc} {file} -o {output}", run: "{output}", tools: { cc: ["cc", "gcc", "clang"] }, shell: native },
    cpp: { file: "main.cpp", compile: "{cxx} {file} -o {output}", run: "{output}", tools: { cxx: ["c++", "g++", "clang++"] }, shell: native },
  };
}

const BUILT_IN_LANGUAGES = Object.keys(builtIns("linux")).sort();

// What to tell someone to install, by placeholder.
const TOOL_NAMES: Record<string, string> = {
  python: "Python", node: "Node.js", go: "Go", javac: "a JDK", java: "Java",
  dotnet: "the .NET SDK", ruby: "Ruby", php: "PHP", rustc: "Rust",
  pwsh: "PowerShell", kotlinc: "the Kotlin compiler", cc: "a C compiler", cxx: "a C++ compiler",
};

// Arguments that make a command print its version and exit 0.
const PROBE_ARGS: Record<string, string[]> = {
  go: ["version"],
  kotlinc: ["-version"],
  powershell: ["-NoProfile", "-Command", "exit 0"],
};

// The language a step names, with any codeLanguages entry applied, or null.
function resolveLanguage(language: string, codeLanguages: Record<string, any> = {}, platform: string = process.platform): Language | null {
  const name = Object.hasOwn(SHORT_NAMES, language) ? SHORT_NAMES[language] : language;
  const table = builtIns(platform);
  const builtIn = Object.hasOwn(table, name) ? table[name] : undefined;
  const custom = Object.hasOwn(codeLanguages, name) ? codeLanguages[name] : undefined;
  if (!custom) return builtIn ? { name, ...builtIn } : null;
  const miseTools = custom.tools?.length ? { miseTools: custom.tools } : {};
  if (!builtIn) return { name, file: custom.file, compile: custom.compile, run: custom.run, tools: {}, shell: "bash", ...miseTools };
  // A built-in changed by config. A new `run` replaces the built-in's commands.
  if (custom.run === undefined) return { name, ...builtIn, file: custom.file ?? builtIn.file, ...miseTools };
  return { name, file: custom.file ?? builtIn.file, compile: custom.compile, run: custom.run, tools: {}, shell: "bash", ...miseTools };
}

// Fill `{name}` placeholders. Paths use forward slashes on Windows, which cmd
// and bash both accept, and are quoted when they hold spaces.
function expandCommand(template: string, values: Record<string, string>, platform: string = process.platform): string {
  return template.replace(/\{([A-Za-z]+)\}/g, (match, key) => {
    if (!Object.hasOwn(values, key)) return match;
    let value = values[key];
    if (platform === "win32") value = value.replace(/\\/g, "/");
    return /\s/.test(value) && !value.startsWith('"') ? `"${value}"` : value;
  });
}

// Java code without comments, and with each "string" and 'c' literal as "",
// so their text can't pass for code. One linear pass, reading left to right
// as javac does: whichever of a comment or a quote opens first wins. An
// unclosed comment runs to the end; an unclosed quote, to the end of its line.
// Text blocks aren't handled.
function stripJava(code: string): string {
  let out = "";
  let i = 0;
  while (i < code.length) {
    const two = code.slice(i, i + 2);
    if (two === "//" || two === "/*") {
      const end = two === "//" ? code.indexOf("\n", i) : code.indexOf("*/", i + 2);
      if (end === -1) break;
      i = two === "//" ? end : end + 2;
      out += " ";
    } else if (code[i] === '"' || code[i] === "'") {
      let j = i + 1;
      while (j < code.length && code[j] !== code[i] && code[j] !== "\n") j += code[j] === "\\" ? 2 : 1;
      out += '""';
      i = code[j] === code[i] ? j + 1 : j;
    } else {
      out += code[i++];
    }
  }
  return out;
}

// Java's top-level type declarations and where their bodies end, by brace
// depth. Braces inside strings can throw it off; then the class falls back to Main.
function topLevelTypes(code: string): { name: string; start: number; end: number }[] {
  const types: { name: string; start: number; end: number }[] = [];
  const declaration = /\b(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/y;
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    if (depth === 0) {
      declaration.lastIndex = i;
      const match = declaration.exec(code);
      if (match) {
        types.push({ name: match[1], start: i, end: code.length });
        i += match[0].length - 1;
        continue;
      }
    }
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0 && types.length > 0) types[types.length - 1].end = i;
  }
  return types;
}

// The major version in a `--version` output, such as 21 in "openjdk 21.0.5".
function majorVersion(text: string): number {
  const match = /(\d+)\.\d+/.exec(text) ?? /(\d+)/.exec(text);
  return match ? Number(match[1]) : NaN;
}

// The file name and contents to write for a step's code.
// For Java, also the class to run: the one that declares `main`, with its package.
function prepareSource(language: Language, code: string): { file: string; code: string; main?: string } {
  let file = language.file;
  let main: string | undefined;
  if (language.name === "java") {
    const bare = stripJava(code);
    const publicClass = bare.match(/\bpublic\s+(?:(?:final|abstract|static|sealed|non-sealed)\s+)*(?:class|interface|enum|record)\s+([A-Za-z_$][\w$]*)/);
    if (publicClass && file === "Main.java") file = `${publicClass[1]}.java`;
    // The top-level class whose body holds `main`, static or instance (Java
    // 25). Code with no class runs as the file's implicit class, Main.
    const mainAt = bare.search(/\bvoid\s+main\s*\(/);
    const owner = mainAt === -1 ? undefined : topLevelTypes(bare).find((t) => t.start < mainAt && mainAt < t.end)?.name;
    const pkg = bare.match(/^\s*package\s+([\w.]+)\s*;/m);
    main = `${pkg ? `${pkg[1]}.` : ""}${owner ?? "Main"}`;
  }
  // PHP prints code with no opening tag instead of running it, and passes.
  // Code that starts with markup is a template, and stays as written.
  if (language.name === "php" && !code.trimStart().startsWith("<")) code = `<?php ${code}`;
  // Windows PowerShell 5.1 reads a file without a BOM as ANSI.
  if (language.name === "powershell") code = `﻿${code}`;
  return main ? { file, code, main } : { file, code };
}

export { BUILT_IN_LANGUAGES, TOOL_NAMES, PROBE_ARGS, resolveLanguage, expandCommand, prepareSource, majorVersion };
export type { Language };
