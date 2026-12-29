// Pure Node stdlib smoke test validating manifest, packaging, license, docs, and open-source hygiene.

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

const ROOT = new URL("../", import.meta.url).pathname;

function readJson(rel) {
	return JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
}

function collectRepoFiles(dir, out = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".ralph") continue;
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			collectRepoFiles(full, out);
		} else if (
			entry.isFile() &&
			!entry.name.endsWith(".lock") &&
			entry.name !== "package-lock.json" &&
			/\.(ts|tsx|mjs|js|json|md|css)$/i.test(entry.name)
		) {
			out.push(full);
		}
	}
	return out;
}

describe("pi-roam-bots starter hygiene", () => {
	it("ships valid plugin.json matching package.json version and schema rules", () => {
		const pkg = readJson("package.json");
		const manifest = readJson("plugin.json");

		assert.equal(pkg.type, "module");
		assert.deepEqual(pkg.exports, { "./contract": "./contract.ts" });
		assert.equal(manifest.name, "roambots");
		assert.equal(manifest.version, pkg.version);
		assert.match(manifest.name, /^(?!pi$)(?!mcp(\.|$))[a-z][a-z0-9]*(-[a-z0-9]+)*(\.[a-z][a-z0-9]*(-[a-z0-9]+)*)*$/);
		assert.equal(manifest.icon, "smart_toy");
		assert.ok(Array.isArray(manifest.requires));
		assert.ok(manifest.requires.includes("pi.sessions"));
		assert.ok(manifest.requires.includes("pi.transcript"));
		assert.equal(pkg.peerDependencies?.["@earendil-works/pi-roam"], "^1.11.0");
		assert.equal(pkg.dependencies, undefined);
	});

	it("includes MIT LICENSE, README H1 matching plugin title, CHANGELOG 0.1.0, and concise AGENTS.md (<= 50 lines)", () => {
		for (const file of ["LICENSE", "README.md", "CHANGELOG.md", "SPEC.md", "PROMPT.md", "AGENTS.md"]) {
			assert.ok(existsSync(join(ROOT, file)), `missing ${file}`);
		}
		assert.match(readFileSync(join(ROOT, "LICENSE"), "utf8"), /MIT License/);
		const manifest = readJson("plugin.json");
		const readme = readFileSync(join(ROOT, "README.md"), "utf8");
		const firstLine = readme.split("\n")[0]?.trim();
		assert.equal(firstLine, `# ${manifest.title}`);
		assert.match(readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"), /^## \[0\.1\.0\]/m);
		const agentsLines = readFileSync(join(ROOT, "AGENTS.md"), "utf8").trimEnd().split("\n").length;
		assert.ok(agentsLines >= 1 && agentsLines <= 50, `AGENTS.md has ${agentsLines} lines`);
	});

	it("contains no private home paths, internal hostnames, or token literals across repo files", () => {
		const banned = [
			/\/(?:home|Users)\/[a-z0-9_-]+\//i,
			/\.ts\.net\b/i,
			/\b100\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/,
			/sk-(?:live|test)-[A-Za-z0-9_-]{8,}/,
		];
		for (const full of collectRepoFiles(ROOT)) {
			const content = readFileSync(full, "utf8");
			for (const rx of banned) {
				assert.equal(rx.test(content), false, `banned pattern ${rx} matched in ${full}`);
			}
		}
	});

	it("stays strictly inside the Pi Roam third-party plugin boundary with zero escape hatches", () => {
		const sourceFiles = collectRepoFiles(ROOT).filter((f) => /\.(ts|tsx)$/i.test(f));
		assert.ok(sourceFiles.length >= 10, "expected full plugin source tree");
		for (const full of sourceFiles) {
			const content = readFileSync(full, "utf8");
			assert.equal(/@earendil-works\/chord\b/.test(content), false, `forbidden chord import in ${full}`);
			assert.equal(
				/@earendil-works\/elanor-react\b/.test(content),
				false,
				`forbidden elanor-react import in ${full}`,
			);
			assert.equal(/@ts-ignore|@ts-nocheck/.test(content), false, `TS suppression in ${full}`);
			assert.equal(/dangerouslySetInnerHTML/.test(content), false, `unescaped HTML sink in ${full}`);
			assert.equal(/\b(?:it|test)\.skip\s*\(/.test(content), false, `skipped test in ${full}`);
		}
	});
});
