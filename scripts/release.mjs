// Builds a release on this Mac and puts it on GitHub.
//
//   npm run release -- v0.1.0-alpha.3           build, upload a draft, ask, publish
//   npm run release -- v0.1.0-alpha.3 --notes   only print the release notes
//
// Does the same as .github/workflows/release.yml: tests, then both .dmg files,
// ad-hoc signed. Nothing reaches GitHub until the build is done, and nothing is
// public until you answer "y" at the end.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { appVersion, combineNotes, parseArgs, previousTag } from "./release-lib.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tauriDir = join(root, "src-tauri");
const TARGETS = [
  { triple: "aarch64-apple-darwin", arch: "aarch64" }, // Apple silicon
  { triple: "x86_64-apple-darwin", arch: "x64" }, // Intel
];

function check(cmd, args, result) {
  if (result.error?.code === "ENOENT") throw new Error(`${cmd} isn't installed`);
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Failed: ${cmd} ${args.join(" ")}${result.stderr ? `\n${result.stderr.trim()}` : ""}`);
  }
}

/** Runs a command and returns what it printed. */
function read(cmd, ...args) {
  const result = spawnSync(cmd, args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  check(cmd, args, result);
  return result.stdout.trim();
}

/** Runs a command with its output on screen. */
function run(cmd, args, { cwd = root, env } = {}) {
  console.log(`\n> ${cmd} ${args.join(" ")}`);
  check(cmd, args, spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } }));
}

const readText = (path) => readFileSync(join(root, path), "utf8");

function releaseNotes(tag, commit, releases) {
  const previous = previousTag(releases);
  const args = ["-f", `tag_name=${tag}`, "-f", `target_commitish=${commit}`];
  if (previous) args.push("-f", `previous_tag_name=${previous}`);
  const generated = read("gh", "api", "repos/{owner}/{repo}/releases/generate-notes", ...args, "--jq", ".body");
  return combineNotes(readText(".github/release-notes.md"), generated);
}

/** Stops unless this is a clean checkout of the newest main. */
function checkCheckout(commit) {
  if (read("git", "status", "--porcelain")) throw new Error("There are uncommitted changes. Commit or stash them first.");
  if (read("git", "rev-parse", "HEAD") !== commit) {
    throw new Error("This isn't the latest main. Run: git checkout main && git pull");
  }
}

function checkUnused(tag, releases) {
  const existing = releases.find((r) => r.tag_name === tag);
  if (existing?.draft) {
    throw new Error(
      `There is already a draft release for ${tag}. Either\n` +
        `  publish it:  gh release edit ${tag} --draft=false\n` +
        `  or drop it:  gh release delete ${tag}`,
    );
  }
  if (existing || read("git", "ls-remote", "--tags", "origin", `refs/tags/${tag}`)) {
    throw new Error(`${tag} is already released. Pick the next version.`);
  }
}

/** Tests, builds both Macs and returns the paths of the .dmg files. */
function build(version) {
  const dmgs = TARGETS.map(({ triple, arch }) =>
    join(tauriDir, "target", triple, "release/bundle/dmg", `Excalispace_${version}_${arch}.dmg`),
  );
  // So that a file left from an earlier build can never be uploaded.
  for (const dmg of dmgs) rmSync(dmg, { force: true });

  run("rustup", ["target", "add", ...TARGETS.map((t) => t.triple)]);
  run("npm", ["ci"]);
  run("npm", ["test"]);
  run("npm", ["run", "build"]); // the Rust side embeds dist/, so build it first
  run("cargo", ["test"], { cwd: tauriDir });
  for (const { triple } of TARGETS) {
    run("npm", ["run", "tauri", "--", "build", "--target", triple, "--bundles", "app,dmg"], {
      // "-" is an ad-hoc signature. CI=true skips the step where Finder opens
      // and arranges the .dmg window, as on GitHub's runners.
      env: { APPLE_SIGNING_IDENTITY: "-", CI: "true" },
    });
  }

  const missing = dmgs.filter((dmg) => !existsSync(dmg));
  if (missing.length) throw new Error(`The build finished without making:\n  ${missing.join("\n  ")}`);
  return dmgs;
}

async function confirm(question) {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await prompt.question(`${question} [y/N] `);
  prompt.close();
  return /^y(es)?$/i.test(answer.trim());
}

async function main() {
  const { tag, notesOnly, prerelease } = parseArgs(process.argv.slice(2));
  read("git", "fetch", "origin", "main");
  const commit = read("git", "rev-parse", "FETCH_HEAD");
  const releases = JSON.parse(read("gh", "api", "repos/{owner}/{repo}/releases?per_page=100"));

  if (notesOnly) {
    process.stdout.write(releaseNotes(tag, commit, releases));
    return;
  }

  if (process.platform !== "darwin") throw new Error("The Mac app can only be built on a Mac.");
  const version = appVersion(tag, {
    "package.json": JSON.parse(readText("package.json")).version,
    "src-tauri/tauri.conf.json": JSON.parse(readText("src-tauri/tauri.conf.json")).version,
    "src-tauri/Cargo.toml": /^version = "(.+)"/m.exec(readText("src-tauri/Cargo.toml"))?.[1],
  });
  checkCheckout(commit);
  checkUnused(tag, releases);
  const notes = releaseNotes(tag, commit, releases);

  const dmgs = build(version);

  const notesFile = join(tauriDir, "target", `release-notes-${tag}.md`);
  mkdirSync(dirname(notesFile), { recursive: true });
  writeFileSync(notesFile, notes);
  run("gh", [
    "release", "create", tag, ...dmgs,
    "--draft",
    ...(prerelease ? ["--prerelease"] : []),
    "--target", commit,
    "--title", `Excalispace ${tag.slice(1)}`,
    "--notes-file", notesFile,
  ]);

  console.log("\nThe draft is on GitHub. You can still edit its notes there before publishing.");
  if (await confirm(`Publish ${tag} now?`)) {
    run("gh", ["release", "edit", tag, "--draft=false"]);
  } else {
    console.log(`Left as a draft. To publish it later: gh release edit ${tag} --draft=false`);
  }
}

main().catch((error) => {
  console.error(`\n${error.message}`);
  process.exit(1);
});
