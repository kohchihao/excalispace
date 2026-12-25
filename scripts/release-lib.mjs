// The parts of release.mjs that only work on values, so they can be tested.

// Same rule as .github/workflows/release.yml.
const TAG = /^v(\d+\.\d+\.\d+)(-[0-9A-Za-z.-]+)?$/;

/** Reads the command line: one version tag, and optionally --notes. */
export function parseArgs(args) {
  const flags = args.filter((a) => a.startsWith("-"));
  const [tag, ...extra] = args.filter((a) => !a.startsWith("-"));
  const unknown = flags.find((f) => f !== "--notes");
  if (unknown) throw new Error(`Unknown option ${unknown}`);
  if (!tag) throw new Error("Which version? For example: npm run release -- v0.1.0-alpha.3");
  if (extra.length) throw new Error(`Expected one version tag, got: ${[tag, ...extra].join(" ")}`);
  if (!TAG.test(tag)) throw new Error(`"${tag}" isn't a version tag like v0.1.0-alpha.3`);
  return { tag, notesOnly: flags.includes("--notes"), prerelease: tag.includes("-") };
}

/**
 * The app's own version, once the three files that hold it agree with each
 * other and with the tag. v0.1.0-alpha.3 fits both 0.1.0 and 0.1.0-alpha.3.
 */
export function appVersion(tag, versions) {
  const found = [...new Set(Object.values(versions))];
  if (found.length !== 1) {
    const list = Object.entries(versions).map(([file, v]) => `  ${file}: ${v}`);
    throw new Error(`The version differs between files:\n${list.join("\n")}`);
  }
  const [version] = found;
  if (version !== tag.slice(1) && version !== TAG.exec(tag)[1]) {
    throw new Error(`The app's version is ${version}, which doesn't fit ${tag}. Bump ${Object.keys(versions).join(", ")} first.`);
  }
  return version;
}

/** The tag of the newest published release: the notes list what changed since. */
export function previousTag(releases) {
  const published = releases.filter((r) => !r.draft);
  published.sort((a, b) => b.published_at.localeCompare(a.published_at));
  return published[0]?.tag_name;
}

/** Puts the generated list of changes between the fixed text's intro and its first heading. */
export function combineNotes(fixed, generated) {
  const at = fixed.search(/^## /m);
  const parts = at < 0 ? [fixed, generated] : [fixed.slice(0, at), generated, fixed.slice(at)];
  return `${parts.map((p) => p.trim()).filter(Boolean).join("\n\n")}\n`;
}
