// How the command tree parses, spawned through the real bin. These pin behavior
// commander only gives with specific settings, such as positional options.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "chai";
import { buildProgram } from "../dist/cliProgram.js";

const CLI = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../bin/doc-detective.js"
);

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    env: { ...process.env, DOC_DETECTIVE_SKIP_AUTO_UPDATE: "1" },
  });
}

describe("CLI parser", function () {
  this.timeout(20000);

  it("rejects a run flag on a subcommand that doesn't take it", function () {
    const r = runCli(["install", "browsers", "--reporters", "json", "--dry-run"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("unknown option '--reporters'");
  });

  it("gives a flag to the subcommand it follows, not to the root", function () {
    const r = runCli(["install", "agents", "--scope", "global", "--agent", "claude", "--yes", "--dry-run"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(r.stdout).to.include("scope: global");
  });

  it("keeps a `--no-` flag given after a subcommand, over the root's default for it", async function () {
    const parse = async (...args) => {
      let argv;
      await buildProgram({ runTests: async (a) => (argv = a) }).parseAsync(args, { from: "user" });
      return [argv.envFile, argv["env-file"], argv.logLevel];
    };
    expect(await parse("run")).to.deep.equal([true, true, undefined]);
    expect(await parse("run", "--no-env-file")).to.deep.equal([false, false, undefined]);
    expect(await parse("--no-env-file", "run")).to.deep.equal([false, false, undefined]);
    // Given twice, the one nearest the command's inputs wins.
    expect((await parse("--log-level", "debug", "run", "--log-level", "error"))[2]).to.equal("error");
  });

  it("explains a nested command through `help`", function () {
    const r = runCli(["help", "install", "browsers"]);
    expect(r.status, r.stderr).to.equal(0);
    expect(r.stdout).to.include("doc-detective install browsers");
  });

  it("rejects `help` for a command that doesn't exist", function () {
    const r = runCli(["help", "nope"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("unknown command 'nope'");
  });

  it("keeps bare words free for subcommands", function () {
    const r = runCli(["docs"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("unknown command 'docs'");
  });

  it("suggests the nearest flag for a typo", function () {
    const r = runCli(["--inptu", "x"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("Did you mean --input?");
  });

  it("requires a value for a valued flag", function () {
    const r = runCli(["--input"]);
    expect(r.status).to.equal(2);
    expect(r.stderr).to.include("argument missing");
  });

  it("prints a bare version on stdout, for scripts that read it", function () {
    const r = runCli(["--version"]);
    expect(r.status).to.equal(0);
    expect(r.stdout.trim()).to.match(/^\d+\.\d+\.\d+/);
  });

  // Every command, including ones added later, gets the same treatment.
  describe("every command", function () {
    const commands = [];
    const walk = (command, path = []) => {
      for (const child of command.commands) {
        commands.push({ path: [...path, child.name()], command: child });
        walk(child, [...path, child.name()]);
      }
    };
    walk(buildProgram({ runTests: () => {} }));

    for (const { path: commandPath, command } of commands) {
      const name = commandPath.join(" ");
      it(`\`${name}\` has help, and exits 0 from it`, function () {
        const r = runCli([...commandPath, "--help"]);
        expect(r.status, r.stderr).to.equal(0);
        expect(r.stdout).to.include("Usage: doc-detective");
      });
      it(`\`${name}\` rejects an unknown flag with exit 2`, function () {
        const r = runCli([...commandPath, "--definitely-not-a-flag"]);
        expect(r.status).to.equal(2);
        expect(r.stderr).to.include("unknown option");
      });
      if (!["lsp", "runner", "help"].includes(name)) {
        it(`\`${name}\` declares --json`, function () {
          expect(command.options.some((option) => option.long === "--json")).to.equal(true);
        });
      }
    }

    // A flag a command accepts says what's true of it (ADR 01193). Neither
    // `lsp` nor `runner` prints a result or a log the global flags could shape.
    for (const name of ["lsp", "runner"]) {
      for (const flag of [["--json"], ["-q"], ["-d"], ["-l", "debug"], ["--no-color"], ["--no-input"]]) {
        it(`\`${name}\` rejects ${flag[0]} with exit 2`, function () {
          const r = runCli([name, ...flag]);
          expect(r.status).to.equal(2);
          expect(r.stderr).to.equal(`error: unknown option '${flag[0]}'\n(add --help for usage)\n`);
          expect(r.stdout).to.equal("");
        });
      }
    }

    it("still accepts `lsp --stdio`", function () {
      const lsp = buildProgram({ runTests: () => {} }).commands.find((command) => command.name() === "lsp");
      expect(lsp.options.map((option) => option.long)).to.deep.equal(["--stdio", "--version"]);
    });

    it("leaves `coverage` free for the coverage command", function () {
      expect(commands.map((c) => c.path[0])).to.not.include("coverage");
      const program = buildProgram({ runTests: () => {} });
      let ran = false;
      program.command("coverage").action(() => {
        ran = true;
      });
      return program.parseAsync(["coverage"], { from: "user" }).then(() => {
        expect(ran).to.equal(true);
      });
    });
  });

  it("accepts both spellings of the log level", function () {
    const parse = (args) => {
      let seen;
      return buildProgram({ runTests: (a) => { seen = a; } })
        .parseAsync(args, { from: "user" })
        .then(() => seen);
    };
    return Promise.all([
      parse(["--logLevel", "debug"]),
      parse(["--log-level", "debug"]),
      parse(["runTests", "-l", "debug"]),
    ]).then((results) => {
      for (const args of results) expect(args.logLevel).to.equal("debug");
    });
  });
});
