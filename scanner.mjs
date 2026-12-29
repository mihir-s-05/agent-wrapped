import { readFile, readFile as readFile$1, readdir, readdir as readdir$1, realpath, stat, writeFile } from "node:fs/promises";
import { basename, basename as basename$1, dirname, dirname as dirname$1, isAbsolute, join, join as join$1, parse as parse$1, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { pipeline } from "node:stream/promises";
import { constants, createZstdCompress, createZstdDecompress, gzipSync, zstdDecompressSync } from "node:zlib";
import { closeSync, createReadStream, existsSync, openSync, readFileSync, readSync } from "node:fs";
import { availableParallelism, homedir, totalmem } from "node:os";
import { setTimeout } from "node:timers/promises";
import { Buffer as Buffer$1 } from "node:buffer";
import { hash as hash$1 } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
// server/catalog.js
const format = 5;
const registry = {
	autohand: "Autohand Code",
	bob: "Bob",
	"cortex-code": "Cortex Code",
	"corust-agent": "Corust Agent",
	"crow-cli": "crow-cli",
	deepagents: "DeepAgents",
	dimcode: "DimCode",
	dirac: "Dirac",
	"fast-agent": "fast-agent",
	"gitlab-duo": "GitLab Duo",
	harn: "Harn",
	"minimax-code": "MiniMax Code",
	"minion-code": "Minion Code",
	nova: "Nova",
	poolside: "Poolside",
	sigit: "siGit Code",
	stakpak: "Stakpak",
	vtcode: "VT Code"
};
const harnesses = {
	copilot: [
		"GitHub Copilot",
		"CLI events and SQLite, VS Code and Insiders chat history",
		"svg"
	],
	cursor: [
		"Cursor",
		"CLI chat databases, IDE conversations and dated transcripts",
		"svg"
	],
	grokbot: [
		"Grok Bot",
		"Dated messages in the desktop app’s local history",
		"png"
	],
	grok: [
		"Grok Build",
		"Inference logs, updates and agent-host usage",
		"svg"
	],
	muse: [
		"Muse Code",
		"Session event logs, including automated reviews",
		"svg"
	],
	pi: [
		"Pi",
		"Coding agent sessions and compactions",
		"svg"
	],
	omp: [
		"Oh My Pi",
		"Agent sessions and subagents",
		"svg"
	],
	amp: [
		"Amp",
		"Local thread files and saved thread exports",
		"svg"
	],
	opencode: [
		"OpenCode",
		"SQLite and legacy assistant message files",
		"png"
	],
	deepseek: [
		"DeepSeek Harness",
		"DSH sessions, including versioned Zstandard archives",
		"ico"
	],
	kimi: [
		"Kimi Code",
		"Kimi CLI and Kimi Code wire logs",
		"png"
	],
	glm: [
		"GLM Agent",
		"Persisted GLM Agent sessions and T3 Code turns",
		"svg"
	],
	codex: [
		"Codex",
		"Active and archived sessions and T3 response samples",
		"svg"
	],
	claude: [
		"Claude Code",
		"Projects, alternate profiles, subagents and advisor calls",
		"svg"
	],
	gemini: [
		"Gemini CLI",
		"Chat logs in the Gemini temporary directory",
		"png"
	],
	antigravity: [
		"Antigravity",
		"CLI history, IDE summaries and conversation databases",
		"svg"
	],
	kiro: [
		"Kiro",
		"CLI and IDE sessions with reported usage",
		"svg"
	],
	qwen: [
		"Qwen Code",
		"Project chat logs",
		"svg"
	],
	droid: [
		"Factory Droid",
		"Local session logs and settings",
		"svg"
	],
	openclaw: [
		"OpenClaw",
		"Agent sessions, including legacy Clawdbot logs",
		"svg"
	],
	hermes: [
		"Hermes",
		"Model and session totals from the local database",
		"png"
	],
	kilo: [
		"Kilo Code",
		"CLI databases and VS Code task history",
		"svg"
	],
	cline: [
		"Cline",
		"VS Code task history and CLI sessions",
		"svg"
	],
	roo: [
		"Roo Code",
		"VS Code task history",
		"png"
	],
	goose: [
		"Goose",
		"Session database and usage ledger",
		"svg"
	],
	vibe: [
		"Mistral Vibe",
		"Session statistics and dated model calls",
		"svg"
	],
	vscode: [
		"VS Code",
		"Chat requests routed to other model providers",
		"png"
	],
	auggie: [
		"Auggie CLI",
		"Augment CLI exchanges and their final usage records",
		"svg"
	],
	junie: [
		"Junie",
		"JetBrains Junie response metadata",
		"svg"
	],
	kimchi: [
		"Kimchi",
		"Kimchi harness sessions and compactions",
		"svg"
	],
	devin: [
		"Devin",
		"Devin CLI session logs and T3 Code turns",
		"svg"
	],
	qoder: [
		"Qoder CLI",
		"Qoder and Qoder CN project logs",
		"svg"
	],
	"codebuddy-code": [
		"Codebuddy Code",
		"CodeBuddy Code project logs",
		"svg"
	],
	fx: [
		"fx",
		"Model calls, usage snapshots and T3 Code turns",
		"svg"
	],
	zed: [
		"Zed Agent",
		"Built-in agent threads in the local Zed database",
		"png"
	],
	windsurf: [
		"Windsurf",
		"Dated sessions in the Cascade metadata index",
		"svg"
	],
	...Object.fromEntries(Object.entries(registry).map(([id, label]) => [id, [
		label,
		"Completed turns and recorded usage from T3 Code",
		"svg"
	]])),
	acp: [
		"Other ACP agents",
		"Additional agent clients with completed turns in T3 Code",
		"png"
	]
};
const nameForm = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._+'()-]{0,31}$/u;
function customProvider(name) {
	const clean = typeof name === "string" ? name.normalize("NFC").trim().replace(/ +/g, " ") : "";
	if (!nameForm.test(clean)) return null;
	const lower = clean.toLowerCase();
	return Object.keys(harnesses).find((id) => id === lower || harnesses[id][0].toLowerCase() === lower) || "custom:" + clean;
}
const isCustom = (id) => typeof id === "string" && id.startsWith("custom:") && customProvider(id.slice(7)) === id;
const knownProvider = (id) => typeof id === "string" && (Object.hasOwn(harnesses, id) || isCustom(id));
const t3Only = (id) => Object.hasOwn(registry, id) || id === "acp";
const recordsOnly = (id) => t3Only(id) || isCustom(id);
// server/formats.js
const database = /\.(?:vscdb|db|sqlite3?)$/i;
const json = /\.(?:json|(?:jsonl|ndjson)(?:\.zstd?)?)$/i;
const excluded = /* @__PURE__ */ new Set([
	"node_modules",
	".git",
	".ssh",
	".gnupg",
	".agent-wrapped",
	"attachments",
	"tool-results"
]);
const skipFiles = /^(?:auth|credentials|secrets?|settings|package(?:-lock)?|config|tsconfig)\.json$/i;
const fileType = (name) => !skipFiles.test(name) && (database.test(name) || json.test(name) || name.endsWith(".blob"));
function validLocation(item) {
	return !!item && knownProvider(item.provider) && typeof item.path === "string" && item.path.length > 0 && item.path.length <= 4096 && !/[\0-\x1f]/.test(item.path) && (item.mode === "records" || item.mode === "native" && !recordsOnly(item.provider));
}
const stores = {
	opencode: "db:opencode",
	kilo: "db:opencode",
	windsurf: "db:windsurf",
	zed: "db:zed",
	hermes: "db:hermes",
	goose: "db:goose",
	kiro: "db:kiro"
};
function sourceFor({ provider, mode }, path) {
	const name = path.split(/[\\/]/).at(-1).toLowerCase();
	if (!fileType(name)) return;
	if (mode === "records") return json.test(name) ? "records" : null;
	if (database.test(name)) {
		if (provider === "copilot") return name === "data.db" ? "copilot:desktop" : "copilot:db";
		if (provider === "cursor") return name.endsWith(".vscdb") ? "db:cursor" : "db:cursor-cli";
		if (provider === "antigravity") return name.endsWith(".vscdb") ? "editor:ag-index" : "antigravity";
		return stores[provider];
	}
	if (provider === "grokbot") return name.endsWith(".blob") ? "editor:grokbot" : null;
	if (!json.test(name)) return;
	switch (provider) {
		case "copilot":
			if (/(^|[\\/])otel([\\/]|$)/i.test(path)) return "copilot:otel";
			return name.endsWith(".json") || /[\\/](?:emptyWindowChatSessions|chatSessions)[\\/]/i.test(path) ? "editor:vscode" : "copilot:cli";
		case "vscode": return "editor:vscode";
		case "cursor": return name.includes("account-cache") ? "editor:cursor-cache" : "editor:cursor";
		case "antigravity": return "editor:ag-cli";
		case "grok": return name === "usage.json" ? "grok:host" : name.includes("update") ? "grok:updates" : "grok:inference";
		case "pi":
		case "omp":
		case "kimchi":
		case "openclaw": return "pi";
		case "kilo":
			if (name === "ui_messages.json") return "editor:tasks";
			return "opencode:legacy";
		case "opencode": return "opencode:legacy";
		case "kimi": return /[\\/]\.kimi[\\/]/.test(path) ? "kimi:legacy" : "kimi:code";
		case "droid": return name.endsWith(".settings.json") ? "droid:settings" : "droid:events";
		case "cline": return name === "ui_messages.json" ? "editor:tasks" : "editor:cline";
		case "roo": return "editor:tasks";
		case "fx": return name === "usage-v2.json" ? "fx:snapshot" : "fx:frames";
		case "goose":
		case "zed":
		case "windsurf":
		case "hermes": return;
		default: return provider;
	}
}
// server/locations.mjs
const home$1 = homedir();
function absolute(input) {
	return /^~(?:[\\/]|$)/.test(input) ? resolve(home$1, input.slice(2)) : input;
}
async function includeLocations(entries, locations) {
	const status = {};
	if (!locations.length) return status;
	const canonicalHome = await realpath(home$1);
	const pathKey = (p) => {
		const rel = relative(home$1, p);
		const absolutePath = isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep) ? resolve(p) : resolve(canonicalHome, rel);
		return process.platform === "win32" ? absolutePath.toLowerCase() : absolutePath;
	};
	const seen = new Set([...entries.keys()].map(pathKey));
	for (const item of locations) {
		if (!validLocation(item) || !/^[a-f0-9]{24}$/.test(item.key)) throw Error("Invalid location");
		const key = item.key;
		const root = absolute(item.path);
		if (!isAbsolute(root) || process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(root)) {
			status[key] = "path";
			continue;
		}
		let added = 0, duplicate = false, failed = false;
		const add = (path) => {
			const source = sourceFor(item, path);
			if (!source) return;
			const id = pathKey(path);
			if (seen.has(id)) {
				duplicate = true;
				return;
			}
			seen.add(id);
			entries.set(path, {
				provider: item.provider,
				source,
				location: key
			});
			added++;
		};
		async function walk(directory, depth) {
			let items;
			try {
				items = await readdir$1(directory, { withFileTypes: true });
			} catch {
				failed = true;
				return;
			}
			for (const d of items) if (d.isDirectory() && depth > 0 && !excluded.has(d.name)) await walk(join$1(directory, d.name), depth - 1);
			else if (d.isFile()) add(join$1(directory, d.name));
		}
		try {
			const path = await realpath(root);
			if (path === parse$1(path).root || pathKey(path) === pathKey(canonicalHome)) {
				status[key] = "broad";
				continue;
			}
			const kind = await stat(path);
			if (kind.isDirectory()) await walk(path, 16);
			else if (kind.isFile()) add(path);
		} catch {
			failed = true;
		}
		status[key] = added ? "read" : duplicate ? "duplicate" : failed ? "missing" : "empty";
	}
	return status;
}
// server/inventory.mjs
const home = homedir(), env = process.env;
const state = join$1(env.T3CODE_HOME || join$1(home, ".t3"), "userdata");
const data = env.XDG_DATA_HOME || join$1(home, ".local", "share");
const config = env.XDG_CONFIG_HOME || join$1(home, ".config");
const app = process.platform === "win32" ? env.APPDATA || join$1(home, "AppData", "Roaming") : process.platform === "darwin" ? join$1(home, "Library", "Application Support") : config;
const local = process.platform === "win32" ? env.LOCALAPPDATA || join$1(home, "AppData", "Local") : data;
const ignores = /* @__PURE__ */ new Set([
	".git",
	"node_modules",
	"plugins",
	"artifacts",
	"file-history",
	"tool-results",
	"logs",
	"brain",
	"cache",
	"screenshots",
	"python-runtime",
	"antigravity-browser-profile",
	"sandbox",
	"skills",
	"extensions",
	"attachments",
	"checkpoints",
	"venv",
	"__pycache__"
]);
const jsonl = (n) => /\.jsonl(\.zstd?)?$/i.test(n);
const chats = (n, dir) => basename$1(dir) === "chats" && /\.jsonl?$/i.test(n);
const matches = (...names) => (n) => names.includes(n);
async function inventory(locations = []) {
	const entries = /* @__PURE__ */ new Map();
	let unreadable = 0, legacy = 0, cascadeArchives = 0;
	async function list(p) {
		try {
			return await readdir$1(p, { withFileTypes: true });
		} catch (err) {
			if (!["ENOENT", "ENOTDIR"].includes(err.code)) unreadable++;
			return [];
		}
	}
	function add(path, provider, source = provider) {
		if (path && existsSync(path)) entries.set(path, {
			provider,
			source
		});
	}
	async function walk(dir, provider, accept, source = provider, depth = 16) {
		if (!dir) return;
		for (const item of await list(dir)) {
			const path = join$1(dir, item.name);
			if (item.isDirectory() && depth > 0 && !ignores.has(item.name)) await walk(path, provider, accept, source, depth - 1);
			else if (item.isFile() && accept(item.name, dir)) entries.set(path, {
				provider,
				source
			});
		}
	}
	const folders = await list(home);
	function profiles(prefix, setting) {
		return new Set([
			env[setting],
			join$1(home, "." + prefix),
			...folders.filter((d) => d.isDirectory() && new RegExp("^\\." + prefix + "[-_.]").test(d.name)).map((d) => join$1(home, d.name))
		].filter(Boolean));
	}
	for (const root of profiles("codex", "CODEX_HOME")) for (const folder of ["sessions", "archived_sessions"]) await walk(join$1(root, folder), "codex", jsonl);
	for (const root of profiles("claude", "CLAUDE_CONFIG_DIR")) await walk(join$1(root, "projects"), "claude", jsonl);
	await walk(join$1(state, "usage", "codex-samples"), "codex", jsonl, "t3-samples");
	for (const root of [join$1(home, ".gemini"), join$1(state, "providers", "antigravity")]) await walk(root, "antigravity", (n, dir) => {
		if (basename$1(dir) !== "conversations") return false;
		if (n.endsWith(".pb")) legacy++;
		return n.endsWith(".db");
	}, "antigravity", 8);
	add(join$1(home, ".gemini", "antigravity-cli", "history.jsonl"), "antigravity", "editor:ag-cli");
	for (const product of [
		"Antigravity",
		"Antigravity - Insiders",
		"Windsurf",
		"Windsurf - Next"
	]) {
		const root = join$1(app, product, "User");
		const isGoogle = product.startsWith("Antigravity");
		const provider = isGoogle ? "antigravity" : "windsurf";
		const source = isGoogle ? "editor:ag-index" : "db:windsurf";
		add(join$1(root, "globalStorage", "state.vscdb"), provider, source);
		if (!isGoogle) {
			for (const workspace of await list(join$1(root, "workspaceStorage"))) if (workspace.isDirectory()) add(join$1(root, "workspaceStorage", workspace.name, "state.vscdb"), provider, source);
		}
	}
	for (const folder of ["windsurf", "windsurf-next"]) {
		const logs = await list(join$1(home, ".codeium", folder, "cascade"));
		cascadeArchives += logs.filter((e) => e.isFile() && e.name.endsWith(".pb")).length;
	}
	for (const root of new Set([join$1(home, ".gemini"), env.GEMINI_CLI_HOME && join$1(env.GEMINI_CLI_HOME, ".gemini")].filter(Boolean))) await walk(join$1(root, "tmp"), "gemini", chats);
	for (const root of profiles("copilot", "COPILOT_HOME")) {
		await walk(join$1(root, "session-state"), "copilot", matches("events.jsonl", "events.jsonl.zst"), "copilot:cli");
		add(join$1(root, "session-store.db"), "copilot", "copilot:db");
		add(join$1(root, "data.db"), "copilot", "copilot:desktop");
		await walk(join$1(root, "otel"), "copilot", jsonl, "copilot:otel");
	}
	add(env.COPILOT_OTEL_FILE_EXPORTER_PATH, "copilot", "copilot:otel");
	const editorRoots = new Set([
		"Code",
		"Code - Insiders",
		"VSCodium",
		"Cursor",
		"Windsurf",
		"Kiro",
		"Antigravity"
	].map((n) => join$1(app, n, "User")));
	for (const n of [
		".vscode-server",
		".vscode-server-insiders",
		".cursor-server"
	]) editorRoots.add(join$1(home, n, "data", "User"));
	for (const root of editorRoots) {
		if (!existsSync(root)) continue;
		const globals = join$1(root, "globalStorage");
		const w = join$1(root, "workspaceStorage");
		const copilotChat = (p) => walk(p, "copilot", (n) => /\.jsonl?$/.test(n), "editor:vscode", 0);
		await copilotChat(join$1(globals, "emptyWindowChatSessions"));
		await copilotChat(join$1(root, "emptyWindowChatSessions"));
		for (const item of await list(w)) if (item.isDirectory()) await copilotChat(join$1(w, item.name, "chatSessions"));
		add(join$1(globals, "github.copilot-chat", "session-store.db"), "copilot", "copilot:db");
		for (const [dir, agent] of [
			["saoudrizwan.claude-dev", "cline"],
			["rooveterinaryinc.roo-cline", "roo"],
			["kilocode.kilo-code", "kilo"],
			["Kilo-Org.kilocode", "kilo"]
		]) await walk(join$1(globals, dir, "tasks"), agent, matches("ui_messages.json"), "editor:tasks", 3);
		if (basename$1(dirname$1(root)) === "Cursor") add(join$1(globals, "state.vscdb"), "cursor", "db:cursor");
	}
	add(join$1(state, "usage-cursor-account-cache-v2.json"), "cursor", "editor:cursor-cache");
	const cursor = env.CURSOR_CONFIG_DIR || join$1(home, ".cursor");
	await walk(join$1(cursor, "chats"), "cursor", matches("store.db"), "db:cursor-cli");
	await walk(join$1(cursor, "projects"), "cursor", (n, d) => d.split(/[\\/]/).includes("agent-transcripts") && jsonl(n), "editor:cursor");
	for (const root of [app, local]) await walk(join$1(root, "Grok Bot", "sand-client-persistence"), "grokbot", (n) => n.endsWith(".blob"), "editor:grokbot", 3);
	const grok = env.GROK_HOME || join$1(home, ".grok");
	await walk(join$1(grok, "sessions"), "grok", matches("updates.jsonl"), "grok:updates");
	await walk(join$1(grok, "agent-host", "sessions"), "grok", matches("usage.json"), "grok:host");
	await walk(join$1(grok, "logs"), "grok", (n) => /^unified(?:[.-][\d-]+)?\.jsonl(?:\.\d+)?$/.test(n), "grok:inference", 0);
	for (const root of new Set([
		env.MUSE_HOME,
		join$1(data, "muse"),
		join$1(home, ".muse"),
		join$1(app, "Muse")
	].filter(Boolean))) await walk(join$1(root, "sessions"), "muse", (n) => /^session\.jsonl(\.zst)?$/.test(n));
	for (const [name, folder, variable] of [[
		"pi",
		".pi",
		"PI_CODING_AGENT_DIR"
	], [
		"omp",
		".omp",
		"OMP_AGENT_DIR"
	]]) for (const root of new Set([env[variable], join$1(home, folder, "agent")].filter(Boolean))) await walk(join$1(root, "sessions"), name, jsonl, "pi");
	for (const root of [
		env.OPENCLAW_STATE_DIR,
		join$1(home, ".openclaw"),
		join$1(home, ".clawdbot"),
		join$1(home, ".moltbot")
	].filter(Boolean)) await walk(join$1(root, "agents"), "openclaw", (n, d) => basename$1(d) === "sessions" && /\.jsonl(?:\.(?:deleted|reset)\..+)?$/.test(n), "pi");
	for (const root of new Set([
		join$1(data, "amp", "threads"),
		join$1(home, ".amp", "threads"),
		join$1(config, "amp", "threads"),
		join$1(config, "tokscale", "amp-cache", "threads"),
		join$1(app, "amp", "threads"),
		env.AMP_DATA_HOME && join$1(env.AMP_DATA_HOME, "threads")
	].filter(Boolean))) await walk(root, "amp", (n) => /\.jsonl?$/.test(n));
	for (const [base, key] of [[env.KIMI_SHARE_DIR || join$1(home, ".kimi"), "kimi:legacy"], [env.KIMI_CODE_HOME || join$1(home, ".kimi-code"), "kimi:code"]]) await walk(join$1(base, "sessions"), "kimi", matches("wire.jsonl"), key);
	await walk(env.ACP_GLM_SESSION_DIR || join$1(env.XDG_STATE_HOME || join$1(home, ".local", "state"), "glm-acp-agent", "sessions"), "glm", (n) => n.endsWith(".json"));
	await walk(join$1(env.DSH_HOME || join$1(home, ".dsh"), "sessions"), "deepseek", (n) => /^session(?:\.v\d+)?\.jsonl(?:\.zstd?)?$/.test(n));
	for (const [provider, base] of [["opencode", join$1(data, "opencode")], ["kilo", join$1(data, "kilo")]]) {
		if (provider === "opencode" && env.OPENCODE_DB && env.OPENCODE_DB !== ":memory:") add(resolve(base, env.OPENCODE_DB), provider, "db:opencode");
		await walk(base, provider, (n) => /^(?:opencode|kilo)(?:[-.][\w-]+)?\.db$/.test(n), "db:opencode", 0);
		await walk(join$1(base, "storage", "message"), provider, (n) => n.endsWith(".json"), "opencode:legacy");
	}
	await walk(join$1(home, ".qwen", "projects"), "qwen", chats);
	await walk(join$1(env.FACTORY_HOME || join$1(home, ".factory"), "sessions"), "droid", (n) => n.endsWith(".settings.json") || jsonl(n));
	for (const [p, row] of entries) if (row.provider === "droid") row.source = p.endsWith(".settings.json") ? "droid:settings" : "droid:events";
	await walk(env.CLINE_SESSION_DATA_DIR || join$1(env.CLINE_DATA_DIR || join$1(env.CLINE_DIR || join$1(home, ".cline"), "data"), "sessions"), "cline", (n) => n === "messages.json" || n.endsWith(".messages.json"), "editor:cline");
	const kiro = env.KIRO_HOME || join$1(home, ".kiro");
	await walk(join$1(kiro, "sessions"), "kiro", (n, d) => basename$1(d) === "cli" ? /\.jsonl?$/.test(n) : n === "messages.jsonl");
	for (const root of /* @__PURE__ */ new Set([
		app,
		local,
		data
	])) {
		add(join$1(root, "kiro-cli", "data.sqlite3"), "kiro", "db:kiro");
		for (const folder of ["goose", "Block/goose"]) add(join$1(root, folder, "sessions", "sessions.db"), "goose", "db:goose");
	}
	if (env.GOOSE_PATH_ROOT) add(join$1(env.GOOSE_PATH_ROOT, "data", "sessions", "sessions.db"), "goose", "db:goose");
	const hermes = env.HERMES_HOME || join$1(home, ".hermes");
	add(join$1(hermes, "state.db"), "hermes", "db:hermes");
	await walk(join$1(hermes, "profiles"), "hermes", matches("state.db"), "db:hermes", 1);
	await walk(join$1(env.VIBE_HOME || join$1(home, ".vibe"), "logs", "session"), "vibe", (n) => n === "meta.json" || /^session_.*\.json$/.test(n));
	for (const dir of /* @__PURE__ */ new Set([
		join$1(data, "zed"),
		join$1(app, "Zed"),
		...local === data ? [] : [join$1(local, "Zed")]
	])) add(join$1(dir, "threads", "threads.db"), "zed", "db:zed");
	await walk(join$1(home, ".augment", "sessions"), "auggie", (n) => n.endsWith(".json"), "auggie", 1);
	await walk(join$1(home, ".junie", "sessions"), "junie", matches("events.jsonl"));
	await walk(join$1(env.KIMCHI_CODING_AGENT_DIR || join$1(config, "kimchi", "harness"), "sessions"), "kimchi", jsonl, "pi");
	for (const base of [env.QODER_CONFIG_DIR || join$1(home, ".qoder"), env.QODERCN_CONFIG_DIR || join$1(home, ".qoder-cn")]) await walk(join$1(base, "projects"), "qoder", jsonl);
	await walk(join$1(home, ".codebuddy", "projects"), "codebuddy-code", jsonl);
	for (const root of /* @__PURE__ */ new Set([
		join$1(data, "devin", "cli"),
		join$1(app, "devin", "cli"),
		join$1(local, "devin", "cli")
	])) await walk(join$1(root, "sessions"), "devin", matches("log.jsonl"));
	await walk(join$1(home, ".fx", "sessions"), "fx", matches("log.jsonl", "usage-v2.json"));
	for (const [p, row] of entries) if (row.provider === "fx") row.source = p.endsWith("log.jsonl") ? "fx:frames" : "fx:snapshot";
	const locationStatus = await includeLocations(entries, locations);
	const highest = /* @__PURE__ */ new Map();
	for (const [p, entry] of entries) {
		if (entry.provider !== "deepseek" || entry.source === "records" || !/^session(?:\.v\d+)?\.jsonl/.test(basename$1(p))) continue;
		const v = Number(basename$1(p).match(/\.v(\d+)\./)?.[1] || 0), old = highest.get(dirname$1(p));
		if (old && v <= old.v) entries.delete(p);
		else {
			if (old) entries.delete(old.p);
			highest.set(dirname$1(p), {
				p,
				v
			});
		}
	}
	return {
		entries,
		unreadable,
		legacy,
		cascadeArchives,
		locationStatus
	};
}
// server/readers/io.mjs
const hash = (value) => hash$1("sha256", value, "base64url").slice(0, 20);
function smallLog(path, size, compressed) {
	const bytes = Buffer.allocUnsafe(size + 1);
	const fd = openSync(path, "r");
	try {
		if (readSync(fd, bytes) !== size) return;
	} finally {
		closeSync(fd);
	}
	const data = bytes.subarray(0, size);
	if (!compressed) return data;
	try {
		return zstdDecompressSync(data, {
			chunkSize: 262144,
			maxOutputLength: 16777216
		});
	} catch (err) {
		if (err.code !== "ERR_BUFFER_TOO_LARGE") throw err;
	}
}
async function* chunks(path, size) {
	const compressed = /\.zstd?$/i.test(path);
	if (!isMainThread && size <= 2097152) {
		const data = smallLog(path, size, compressed);
		if (data) {
			yield data;
			return;
		}
	}
	const chunkSize = 524288;
	const stream = createReadStream(path, { highWaterMark: chunkSize });
	const input = compressed ? stream.pipe(createZstdDecompress({ chunkSize })) : stream;
	const forward = (err) => input.destroy(err);
	if (input !== stream) stream.on("error", forward);
	try {
		yield* input;
	} finally {
		stream.destroy();
		input.destroy();
	}
}
function withDatabase(path, read) {
	const db = new DatabaseSync(path, {
		readOnly: true,
		allowExtension: false
	});
	try {
		db.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=1000; BEGIN");
		return read(db);
	} finally {
		db.close();
	}
}
// server/readers/common.mjs
const count = (n) => Number.isSafeInteger(n) && n >= 0;
const nameOf = (s) => typeof s === "string" && s.trim() && s.length <= 180 ? s.trim() : "unknown";
function numericTime(value) {
	const n = typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
	if (typeof n !== "number") return typeof n === "string" ? Date.parse(n) : NaN;
	return Math.trunc(n < 1e11 ? n * 1e3 : n >= 1e14 ? n / 1e3 : n);
}
const goodTime = (t) => Number.isSafeInteger(t) && t >= 9466848e5 && t < 41024448e5;
function record(file, time, session, identity, model, parts) {
	if (!goodTime(time) || !parts?.every(count)) {
		file.invalid++;
		return;
	}
	if (!parts.some(Boolean)) return;
	const prefix = file.provider + "/";
	const sid = hash(prefix + (session || file.key));
	file.events.push([
		time,
		sid,
		hash(prefix + identity),
		nameOf(model),
		...parts
	]);
}
function recordSpan(file, session, turn, start, end) {
	if (!goodTime(start) || !goodTime(end) || start >= end) return;
	const sid = hash(file.provider + "/" + (session || file.key));
	const key = hash(sid + "/" + (turn ?? [start, end].join("/")));
	(file.spans ??= []).push([
		start,
		end,
		sid,
		key
	]);
}
function recordHandoff(file, time, task, parent, child, status) {
	const from = nameOf(parent);
	const to = nameOf(child);
	if (!goodTime(time) || !task || from === "unknown" || to === "unknown" || from === to || /[\0-\x1f]/.test(from + to)) return;
	const row = [
		time,
		hash(file.provider + "/task/" + task),
		from,
		to
	];
	if (status != null) row.push(status === "completed" ? 1 : 0);
	(file.handoffs ??= []).push(row);
}
const codexBody = /^\{(?:"timestamp":"[\dT:.Z+-]+",)?(?:"ordinal":\d+,)?"type":"(?:response_item|compacted|event_msg","payload":\{"type":"(?:item_completed|item_started|exec_command_end|agent_message|user_message|agent_reasoning|mcp_tool_call_end|patch_apply_end))"/;
const codexMetadata = /"(?:session_meta|turn_context|token_usage_record|task_started|task_complete|turn_aborted|token_count)"/;
const tokenCount = Buffer$1.from("\"token_count\"");
const usage = Buffer$1.from("\"usage\"");
const turnDuration = Buffer$1.from("\"turn_duration\"");
async function* logRecords(path, file, sizeHint) {
	const codex = file.source !== "records" && file.provider === "codex";
	const claude = file.source !== "records" && file.provider === "claude";
	let pending = [], size = 0, skip = false;
	function decode(buf) {
		if (!buf.length || buf.length === 1 && buf[0] === 13) return;
		if (codex) {
			const head = buf.toString("latin1", 0, 200);
			if (codexBody.test(head) || !codexMetadata.test(head) && !buf.includes(tokenCount)) return;
		} else if (claude && !buf.includes(usage) && !buf.subarray(0, 250).includes(turnDuration)) return;
		try {
			return JSON.parse(buf.toString("utf8"));
		} catch {
			file.invalid++;
		}
	}
	for await (const chunk of chunks(path, sizeHint)) {
		let offset = 0, end;
		if (skip) {
			end = chunk.indexOf(10);
			if (end < 0) continue;
			offset = end + 1;
			skip = false;
		}
		while ((end = chunk.indexOf(10, offset)) !== -1) {
			let line = chunk.subarray(offset, end);
			if (size) {
				if (size <= 67108864) line = Buffer$1.concat([...pending, line]);
				else {
					file.invalid++;
					line = Buffer$1.alloc(0);
				}
				pending = [];
				size = 0;
			}
			const obj = decode(line);
			if (obj) yield obj;
			offset = end + 1;
		}
		if (offset < chunk.length) {
			if (!size && codex && codexBody.test(chunk.toString("latin1", offset, offset + 200))) {
				skip = true;
				continue;
			}
			size += chunk.length - offset;
			if (size <= 67108864) pending.push(chunk.subarray(offset));
		}
	}
	if (size && size <= 67108864) {
		const obj = decode(Buffer$1.concat(pending));
		if (obj) yield obj;
	}
}
const parse = (value) => {
	try {
		return JSON.parse(value);
	} catch {
		return null;
	}
};
function observe(file, time, session, model) {
	if (!goodTime(time)) {
		file.undated = (file.undated || 0) + 1;
		return;
	}
	const id = hash(file.provider + "/" + (session || file.key));
	(file.observations ??= []).push([
		time,
		id,
		nameOf(model)
	]);
}
function inputParts(input, output, read = 0, write = 0) {
	if (!count(input) || !count(output)) return null;
	if (!count(read) || !count(write) || read + write > input) return [
		0,
		0,
		0,
		output,
		input
	];
	return [
		input - read - write,
		read,
		write,
		output
	];
}
function saveUsage(file, time, session, identity, model, parts) {
	if (!goodTime(time)) {
		file.undated = (file.undated || 0) + 1;
		return;
	}
	if (!parts?.some(Boolean)) {
		observe(file, time, session, model);
		return;
	}
	record(file, time, session, identity || [
		session,
		time,
		model,
		parts
	].join("/"), model, parts);
}
function blankFile(key, provider, source, compressed = false) {
	return {
		key,
		provider,
		source,
		compressed,
		events: [],
		invalid: 0,
		inconsistent: 0,
		approximate: 0
	};
}
function tables(db) {
	return new Set(db.prepare("select name from sqlite_master where type='table'").all().map((r) => r.name));
}
function columns(db, name) {
	return new Set(db.prepare("SELECT name FROM pragma_table_info(?)").all(name).map((r) => r.name));
}
// server/readers/copilot.mjs
const metrics = (u) => inputParts(u.inputTokens ?? u.input_tokens, u.outputTokens ?? u.output_tokens, u.cacheReadTokens ?? u.cache_read_tokens, u.cacheWriteTokens ?? u.cache_write_tokens);
async function copilotEvents(records, file, session) {
	let model, lastSummary;
	const starts = /* @__PURE__ */ new Map();
	const calls = [], live = [], messages = [];
	for await (const row of records) {
		const d = row.data || {}, at = numericTime(row.timestamp);
		switch (row.type) {
			case "session.start":
				session = d.sessionId || session;
				model = d.model || d.selectedModel;
				break;
			case "session.model_change":
				model = d.newModel || model;
				break;
			case "session.auto_mode_resolved":
				model = d.chosenModel || model;
				break;
			case "user.message":
				messages.push([at, model]);
				break;
			case "assistant.turn_start":
				if (d.turnId != null) starts.set(d.turnId, at);
				break;
			case "assistant.turn_end":
				recordSpan(file, session, d.turnId, starts.get(d.turnId), at);
				starts.delete(d.turnId);
				break;
			case "session.usage_record":
			case "assistant.usage": {
				const u = d.usage || d;
				if (!u) break;
				const event = [
					at,
					u.accounting?.sourceSessionId || session,
					u.accounting?.usageId || d.apiCallId || row.id,
					u.model || model,
					metrics(u)
				];
				if (row.type === "session.usage_record") calls.push(event);
				else live.push(event);
				break;
			}
			case "session.shutdown": if (d.modelMetrics) lastSummary = {
				at,
				models: d.modelMetrics
			};
		}
	}
	for (const [at, m] of messages) observe(file, at, session, m === "auto" ? null : m);
	for (const event of calls.length ? calls : live) saveUsage(file, ...event);
	if (!calls.length && !live.length && lastSummary) for (const [name, row] of Object.entries(lastSummary.models)) {
		const parts = metrics(row.usage || row);
		if (!parts?.some(Boolean)) continue;
		saveUsage(file, lastSummary.at, session, session + "/shutdown/" + name, name, parts);
		file.approximate++;
	}
}
function cliDatabase(db, file) {
	const cols = columns(db, "assistant_usage_events");
	const field = (k) => cols.has(k) ? k : "NULL AS " + k;
	const projection = [
		"id",
		"event_id",
		"model",
		"copilot_usage_model",
		"cache_read_tokens",
		"cache_write_tokens"
	].map(field).join(",");
	for (const row of db.prepare("SELECT session_id,created_at,input_tokens,output_tokens," + projection + " FROM assistant_usage_events").iterate()) {
		const at = numericTime(row.created_at);
		const id = row.event_id || row.id;
		saveUsage(file, at, row.session_id, id != null ? row.session_id + "/db/" + id : null, row.model || row.copilot_usage_model, metrics(row));
	}
}
function span(file, row) {
	const raw = row.attributes || row.Attributes;
	if (!raw) return;
	const attrs = Array.isArray(raw) ? Object.fromEntries(raw.map(({ key, value }) => [key, value?.stringValue ?? value?.intValue ?? value?.doubleValue ?? value])) : raw;
	const get = (name) => attrs["gen_ai." + name];
	if (get("operation.name") !== "chat" && attrs["event.name"] !== "gen_ai.client.inference.operation.details") return;
	const num = (name, alt) => Number(get("usage." + name) ?? get("usage." + alt) ?? 0);
	const input = num("input_tokens"), output = num("output_tokens");
	const sid = get("conversation.id") || attrs["session.id"] || row.traceId || row.trace_id;
	const id = get("response.id") || attrs["github.copilot.service_request_id"] || row.spanId || row.span_id;
	const ns = row.endTimeUnixNano || row.timeUnixNano || row.startTimeUnixNano;
	const time = ns ? Math.trunc(Number(ns) / 1e6) : numericTime(row.timestamp || row.endTime || row.startTime);
	recordSpan(file, sid, id, row.startTimeUnixNano ? Math.trunc(Number(row.startTimeUnixNano) / 1e6) : numericTime(row.startTime), row.endTimeUnixNano ? Math.trunc(Number(row.endTimeUnixNano) / 1e6) : numericTime(row.endTime));
	if (!count(input) || !count(output) || !input && !output) return;
	saveUsage(file, time, sid, id, get("response.model") || get("request.model"), inputParts(input, output, num("cache_read.input_tokens", "cache_read_input_tokens"), num("cache_write.input_tokens", "cache_creation.input_tokens")));
}
async function copilot(path, file) {
	if (file.source === "copilot:cli") return copilotEvents(logRecords(path, file), file, basename(dirname(path)));
	if (file.source === "copilot:otel") {
		for await (const r of logRecords(path, file)) if (r.resourceSpans) for (const res of r.resourceSpans) for (const group of res.scopeSpans || []) for (const s of group.spans || []) span(file, s);
		else span(file, r);
		return;
	}
	withDatabase(path, (db) => {
		const available = tables(db);
		if (available.has("assistant_usage_events")) cliDatabase(db, file);
		else if (file.source === "copilot:desktop") desktop(db, file, available);
	});
}
function desktop(db, file, available) {
	if (!available.has("sessions")) return;
	const fields = columns(db, "sessions");
	if (!fields.has("total_input_tokens") || !fields.has("total_output_tokens")) return;
	const cached = fields.has("total_cached_tokens") ? "total_cached_tokens" : "NULL";
	for (const row of db.prepare("SELECT id,model,created_at,total_input_tokens,total_output_tokens," + cached + " AS cached FROM sessions").iterate()) {
		const parts = inputParts(row.total_input_tokens, row.total_output_tokens, row.cached ?? 0);
		if (!parts?.some(Boolean)) continue;
		saveUsage(file, numericTime(row.created_at), row.id, "desktop/" + row.id, row.model, parts);
		file.approximate++;
	}
}
// server/readers/editors.mjs
const stem$1 = (p) => basename(p).replace(/\.jsonl?$/i, "");
const modelName = (m) => typeof m === "string" ? m.replace(/^copilot\//i, "") : m?.id;
const usageFromResult = (r) => {
	const a = r?.usage, b = r?.metadata;
	if (count(a?.promptTokens) && count(a?.completionTokens)) return a;
	if (count(b?.promptTokens) && count(b?.outputTokens)) return b;
	return null;
};
function request(r) {
	if (!r || typeof r !== "object") return {};
	return {
		requestId: r.requestId,
		responseId: r.responseId,
		timestamp: r.timestamp,
		modelId: r.modelId,
		agent: r.agent?.id,
		providerRequestId: r.providerRequestId,
		promptTokens: r.promptTokens,
		completionTokens: r.completionTokens,
		result: usageFromResult(r.result),
		resolved: r.result?.metadata?.resolvedModel,
		hasError: !!r.result?.errorDetails,
		answered: !!(r.responseId || r.result || r.response?.length),
		canceled: r.isCanceled
	};
}
async function vscode(records, file, session) {
	let requests = [], imported = false, createdAt, lastAt, provider;
	for await (const row of records) {
		const { kind, k, v } = row;
		if (kind === 0 || kind === void 0) {
			const state = kind === 0 ? v : row;
			if (!state || !Array.isArray(state.requests)) continue;
			session = state.sessionId || session;
			imported = state.isImported;
			provider = state.providerId;
			createdAt = numericTime(state.creationDate);
			lastAt = numericTime(state.lastMessageDate);
			requests = state.requests.map(request);
			continue;
		}
		if (k?.length === 1 && k[0] === "lastMessageDate") lastAt = numericTime(v);
		if (k?.length === 1 && k[0] === "creationDate") createdAt = numericTime(v);
		if (k?.[0] !== "requests") continue;
		if (k.length === 1) {
			if (kind === 2 && Number.isSafeInteger(row.i) && row.i >= 0) requests.length = Math.min(requests.length, row.i);
			if (kind !== 2) requests = [];
			if (Array.isArray(v)) for (const r of v) requests.push(request(r));
			continue;
		}
		const index = k[1];
		if (!Number.isSafeInteger(index) || index < 0 || index >= requests.length) continue;
		if (k.length === 2) {
			requests[index] = request(v);
			continue;
		}
		const r = requests[index], field = k[2];
		if (field === "result") {
			if (k.length === 3) {
				r.result = usageFromResult(v);
				r.resolved = v?.metadata?.resolvedModel;
				r.hasError = !!v?.errorDetails;
				r.answered = !!v;
			} else if (k[3] === "usage" || k[3] === "metadata") {
				if (k.length === 4) {
					r.result = usageFromResult({ [k[3]]: v }) ?? r.result;
					r.resolved = v?.resolvedModel || r.resolved;
				} else if ([
					"promptTokens",
					"completionTokens",
					"outputTokens",
					"cachedTokens"
				].includes(k[4])) (r.result ??= {})[k[4]] = v;
			}
		} else if (k.length === 3 && [
			"timestamp",
			"modelId",
			"requestId",
			"responseId",
			"providerRequestId",
			"promptTokens",
			"completionTokens"
		].includes(field)) r[field] = v;
		else if (field === "response" && v?.length) r.answered = true;
	}
	if (imported) return;
	const missing = /* @__PURE__ */ new Map();
	for (const [i, r] of requests.entries()) {
		const u = r.result, model = modelName(r.resolved) || modelName(r.modelId);
		const p = r.modelId || provider || "";
		const out = typeof p === "string" && p.includes("/") && !/^copilot\//i.test(p) ? file.extra ??= blankFile(hash("vscode/" + file.key), "vscode", "editor:other") : file;
		const time = numericTime(r.timestamp);
		const parts = inputParts(u?.promptTokens ?? r.promptTokens, u?.completionTokens ?? u?.outputTokens ?? r.completionTokens, u?.cachedTokens ?? u?.cachedInputTokens ?? 0);
		if (!parts && (r.canceled || r.hasError || !r.answered)) continue;
		const id = r.providerRequestId || r.requestId || r.responseId || [
			session,
			time,
			i
		].join("/");
		if (!goodTime(time)) missing.set(out, model === "auto" ? null : model);
		saveUsage(out, time, session, "vscode/" + id, model === "auto" ? null : model, parts);
	}
	for (const [out, model] of missing) {
		if (out.events.length || out.observations?.length) continue;
		if (goodTime(createdAt)) observe(out, createdAt, session, model);
		if (goodTime(lastAt) && (!goodTime(createdAt) || lastAt > createdAt)) observe(out, lastAt, session, model);
	}
}
function standard(u) {
	if (!u) return null;
	return inputParts(u.inputTokens ?? u.input_tokens ?? u.prompt_tokens, u.outputTokens ?? u.output_tokens ?? u.completion_tokens, u.cachedInputTokens ?? u.cache_read_tokens ?? u.cached_tokens ?? 0, u.cacheWriteTokens ?? u.cache_write_tokens ?? 0);
}
async function editors(path, file) {
	const source = file.source;
	if (source === "editor:vscode") return vscode(path.endsWith(".jsonl") ? logRecords(path, file) : [JSON.parse(await readFile(path, "utf8"))], file, stem$1(path));
	if (source === "editor:cursor") {
		for await (const row of logRecords(path, file)) {
			if (row.role !== "assistant") continue;
			saveUsage(file, numericTime(row.timestamp ?? row.timestampMs ?? row.createdAt ?? row.message?.timestamp), row.sessionId ?? stem$1(path), row.id ?? row.message?.id, row.model || row.message?.model, standard(row.usage || row.message?.usage));
		}
		return;
	}
	const doc = JSON.parse(await readFile(path, "utf8"));
	if (source === "editor:cursor-cache") {
		if (doc?.version !== 2 || !Array.isArray(doc.strings)) return;
		for (const account of Object.values(doc.accounts || {})) for (const r of account.records || []) {
			if (!Array.isArray(r)) continue;
			const [at, m, s, a, b, c, d, , id] = r;
			saveUsage(file, at, doc.strings[s], id, doc.strings[m], [
				a,
				b,
				c,
				d
			]);
		}
		return;
	}
	if (source === "editor:grokbot") {
		const rows = doc.value?.entries;
		if (!Array.isArray(rows)) return;
		const session = doc.value.conversationId ?? doc.value.threadId ?? basename(path);
		for (const row of rows) {
			const time = numericTime(row.timestampMs);
			if (row.kind === "message" && row.role === "user") observe(file, time, session);
			if (row.kind !== "message" && row.kind !== "send-message" && row.kind !== "event") continue;
			const u = row.usage || row.message?.usage;
			if (row.role !== "assistant" && !u) continue;
			saveUsage(file, time, session, row.id, row.model ?? row.message?.model ?? u?.model, standard(u));
		}
		return;
	}
	if (source === "editor:tasks") {
		if (!Array.isArray(doc)) return;
		const sid = basename(dirname(path));
		for (const row of doc) {
			if (row?.type !== "say" || row.say !== "api_req_started") continue;
			const d = parse(row.text);
			if (!d) continue;
			const a = d.tokensIn, b = d.tokensOut, read = d.cacheReads ?? 0, write = d.cacheWrites ?? 0;
			const parts = file.provider === "cline" || a < read + write ? [
				a,
				read,
				write,
				b
			] : inputParts(a, b, read, write);
			saveUsage(file, numericTime(row.ts), sid, row.id, d.modelId || d.model, count(a) && count(b) ? parts : null);
		}
		return;
	}
	if (source === "editor:cline") for (const row of doc.messages || []) {
		if (!row?.metrics) continue;
		const time = numericTime(row.ts);
		if (!goodTime(time)) {
			file.undated = (file.undated || 0) + 1;
			continue;
		}
		const m = row.metrics;
		saveUsage(file, time, doc.sessionId ?? stem$1(path), row.id, row.modelInfo?.id, inputParts(m.inputTokens, m.outputTokens, m.cacheReadTokens, m.cacheWriteTokens));
	}
}
// server/readers/additional.mjs
const num$1 = (...args) => args.find(count) ?? 0;
function cacheParts(usage) {
	const u = usage;
	const output = num$1(u.output_tokens, u.outputTokens, u.completion_tokens);
	const read = num$1(u.cache_read_input_tokens, u.cacheReadInputTokens, u.cacheReadTokens, u.cache_read_tokens, u.cacheTokens, u.prompt_cache_hit_tokens, u.cached_tokens, u.prompt_tokens_details?.cached_tokens);
	const write = num$1(u.cache_creation_input_tokens, u.cacheCreationInputTokens, u.cacheWriteTokens, u.cache_write_tokens, u.cachedWriteTokens, u.prompt_cache_write_tokens);
	const miss = u.cachedMissTokens ?? u.cacheMissTokens;
	if (count(miss)) return [
		miss,
		read,
		write,
		output
	];
	const input = num$1(u.input_tokens, u.inputTokens, u.prompt_tokens);
	const total = u.total_tokens ?? u.totalTokens;
	if (total === input + output || u.prompt_tokens != null && total !== input + output + read + write) return inputParts(input, output, read, write);
	return [
		input,
		read,
		write,
		output
	];
}
function buddy(file, r, ctx) {
	const m = r.message ?? r;
	const d = r.providerData ?? m.providerData;
	if ((m.role ?? r.role ?? r.type) !== "assistant") return;
	const u = m.usage ?? d?.usage ?? d?.rawUsage ?? r.usage ?? m.usageMetadata;
	const at = numericTime(r.timestamp ?? m.timestamp);
	const sid = r.sessionId ?? r.session_id ?? ctx.id;
	const model = m.model ?? d?.model ?? d?.requestModelId ?? r.model;
	const id = d?.messageId ?? m.id ?? r.id ?? r.uuid ?? d?.traceId;
	let parts = null;
	if (u?.promptTokenCount != null) {
		const prompt = u.promptTokenCount, out = u.candidatesTokenCount ?? 0;
		parts = inputParts(prompt, out + (u.totalTokenCount === prompt + out ? 0 : u.thoughtsTokenCount ?? 0), u.cachedContentTokenCount ?? 0);
	} else if (u) parts = cacheParts(u);
	saveUsage(file, at, sid, id, model, parts);
}
function augment(file, r, ctx) {
	const sid = r.sessionId ?? ctx.id;
	for (const turn of r.chatHistory ?? []) {
		if (turn.completed === false || !turn.exchange) continue;
		const e = turn.exchange;
		const node = e.response_nodes?.findLast((n) => n.token_usage && cacheParts(n.token_usage).some(Boolean));
		const model = e.model_id ?? r.agentState?.modelId;
		const at = numericTime(turn.finishedAt);
		if (!node && !turn.completed) continue;
		saveUsage(file, at, sid, e.request_id ?? (turn.sequenceId != null ? sid + "/" + turn.sequenceId : null), model, node ? cacheParts(node.token_usage) : null);
	}
}
function junie(file, r, ctx) {
	const event = r.event?.agentEvent;
	if (event?.kind !== "LlmResponseMetadataEvent" || !Array.isArray(event.modelUsage)) return;
	const at = numericTime(r.timestampMs);
	for (const [i, u] of event.modelUsage.entries()) {
		const parts = [
			num$1(u.inputTokens, u.input),
			num$1(u.cacheInputTokens, u.cacheReadInputTokens, u.cacheRead),
			num$1(u.cacheCreateTokens, u.cacheCreationInputTokens, u.cacheWrite),
			num$1(u.outputTokens, u.output) + num$1(u.reasoningTokens, u.reasoningOutputTokens, u.thinkingTokens)
		];
		saveUsage(file, at, ctx.id, [
			ctx.id,
			r.id ?? at,
			u.model,
			i
		].join("/"), u.model, parts);
	}
}
function devin(file, r, ctx) {
	if (r.kind !== "node") return;
	const m = r.node?.message;
	if (m?.role !== "assistant") return;
	const meta = m.metadata, u = meta?.metrics;
	const parts = u ? [
		num$1(u.input_tokens),
		num$1(u.cache_read_tokens),
		num$1(u.cache_creation_tokens),
		num$1(u.output_tokens)
	] : null;
	saveUsage(file, numericTime(meta?.created_at ?? r.at), ctx.id, meta?.request_id ?? ctx.id + "/" + r.node.id, meta?.generation_model, parts);
}
const counters = (s) => [
	s.input_tokens ?? 0,
	s.output_tokens ?? 0,
	s.cache_read_tokens ?? 0,
	s.cache_write_tokens ?? 0
];
function difference(now, before) {
	const values = counters(now), previous = counters(before ?? {});
	return values.map((n, i) => Math.max(0, n - previous[i]));
}
async function fx(path, file) {
	const sid = basename(dirname(path));
	if (path.endsWith("usage-v2.json")) {
		const r = JSON.parse(await readFile(path, "utf8"));
		const meta = parse(await readFile(join(dirname(path), "session.json"), "utf8").catch(() => ""));
		const at = numericTime(meta?.created_at_ms ?? meta?.updated_at_ms);
		const total = r.snapshot;
		if (!total) return;
		for (const usage of total.models?.length ? total.models : [total]) {
			saveUsage(file, at, sid, [sid, usage.model].join("/"), usage.model, inputParts(...counters(usage)));
			if (goodTime(at)) file.approximate++;
		}
		return;
	}
	let index = -1, fork = 0, last, pending = [];
	const flush = () => {
		for (const call of pending) saveUsage(file, call.time, sid, sid + "/" + call.seq, call.model, inputParts(...call.counts));
		pending = [];
	};
	for await (const f of logRecords(path, file)) {
		if (f.v !== 1 || !count(f.seq) || f.seq <= index) continue;
		index = f.seq;
		if (f.kind === "session_created") {
			fork = f.forked_from?.seq ?? 0;
			continue;
		}
		if (f.kind === "item" && f.type === "model_call" && f.data) {
			const d = f.data;
			const match = pending.find((c) => c.model == null && d.input_tokens === c.counts[0] && d.output_tokens === c.counts[1]);
			if (match) {
				match.model = d.served_model ?? d.routed_model ?? d.model;
				if (goodTime(numericTime(d.at_ms))) match.time = numericTime(d.at_ms);
			}
			continue;
		}
		const next = f.kind === "snapshot" ? f.state?.usage : f.kind === "set" && f.key === "usage" ? f.value : null;
		if (!next) continue;
		const counts = difference(next, last);
		last = next;
		if (f.seq > fork && counts.some(Boolean)) pending.push({
			time: numericTime(f.ts),
			seq: f.seq,
			counts
		});
	}
	flush();
}
// server/readers/desktop.mjs
function windsurf(db, file, available) {
	if (!available.has("ItemTable")) return;
	const row = db.prepare("SELECT value FROM ItemTable WHERE key='windsurf.acp.metadataCache'").get();
	const cache = parse(row?.value);
	if (!cache?.sessions) return;
	for (const [id, session] of Object.entries(cache.sessions)) {
		if (!session || typeof session !== "object") continue;
		const sid = session.sessionId ?? session.id ?? (!Array.isArray(cache.sessions) && id);
		if (!sid) continue;
		const at = numericTime(session.createdAt ?? session.createdAtMs ?? session.created_at ?? session.startTime);
		const model = session.modelId ?? session.model;
		const stats = cache.turnStatsBySession?.[sid];
		const events = Array.isArray(stats) ? stats : Object.values(stats || {});
		if (goodTime(at) || !events.length) observe(file, at, sid, model);
		for (const t of events) {
			if (!t || typeof t !== "object") continue;
			const u = t.usage ?? t;
			saveUsage(file, numericTime(t.completedAt ?? t.timestamp ?? t.timestampMs), sid, t.requestId ?? t.turnId, t.modelId ?? model, inputParts(u.inputTokens, u.outputTokens, u.cachedInputTokens, u.cacheCreationTokens));
		}
	}
}
const parts$1 = (u) => [
	u?.input_tokens ?? 0,
	u?.cache_read_input_tokens ?? 0,
	u?.cache_creation_input_tokens ?? 0,
	u?.output_tokens ?? 0
];
const dbTime = (s) => numericTime(typeof s === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)?$/.test(s) ? s.replace(" ", "T") + "Z" : s);
function zed(db, file, available) {
	if (!available.has("threads")) return;
	const created = columns(db, "threads").has("created_at") ? "created_at" : "NULL AS created_at";
	const projection = db.prepare("SELECT id,data_type,data,updated_at," + created + " FROM threads");
	for (const row of projection.iterate()) try {
		let content = Buffer$1.from(row.data);
		if (row.data_type === "zstd") content = zstdDecompressSync(content, { maxOutputLength: 33554432 });
		else if (row.data_type !== "json") continue;
		const thread = JSON.parse(content.toString());
		if (thread.imported || !["zed.dev", "openai-subscribed"].includes(thread.model?.provider)) continue;
		const model = thread.model.model;
		const time = dbTime(row.created_at ?? thread.created_at ?? row.updated_at);
		const totals = parts$1(thread.cumulative_token_usage);
		const perCall = Object.entries(thread.request_token_usage ?? {}).filter(([, u]) => parts$1(u).some(Boolean));
		if (totals.some(Boolean) && (thread.model.provider === "openai-subscribed" || !perCall.length)) {
			saveUsage(file, time, row.id, row.id, model, totals);
			file.approximate++;
		} else for (const [id, usage] of perCall) {
			const exact = dbTime(usage.timestamp ?? usage.created_at);
			if (!goodTime(exact)) file.approximate++;
			saveUsage(file, goodTime(exact) ? exact : time, row.id, row.id + "/" + id, model, parts$1(usage));
		}
	} catch {
		file.invalid++;
	}
}
// server/readers/databases.mjs
function select(db, table, keys) {
	const available = columns(db, table);
	return db.prepare("SELECT " + keys.map((k) => available.has(k) ? "\"" + k + "\"" : "NULL AS \"" + k + "\"").join(",") + " FROM \"" + table + "\"").iterate();
}
function openMessage(file, m) {
	const u = m.tokens;
	if (m.role !== "assistant") return;
	const model = m.modelID ?? m.model?.id ?? m.modelId ?? (typeof m.model === "string" ? m.model : null);
	const session = m.sessionID ?? m.session_id ?? m.sessionId;
	recordSpan(file, session, m.id, numericTime(m.time?.created ?? m.time_created), numericTime(m.time?.completed ?? m.end));
	if (!u) return;
	saveUsage(file, numericTime(m.time?.created ?? m.time_created ?? m.time?.completed), session, m.id, model, [
		u.input ?? 0,
		u.cache?.read ?? 0,
		u.cache?.write ?? 0,
		(u.output ?? 0) + (u.reasoning ?? 0)
	]);
}
function opencode(db, file, available) {
	for (const name of ["session_message", "message"]) {
		if (!available.has(name)) continue;
		const cols = columns(db, name);
		if (!cols.has("data")) continue;
		const kind = cols.has("type") ? "type" : "json_extract(data,'$.role')";
		const time = cols.has("time_created") ? "time_created" : "NULL";
		const rows = db.prepare(`SELECT id, session_id,${time} as time_created,
   COALESCE(json_extract(data,'$.modelID'),json_extract(data,'$.model.id'),json_extract(data,'$.modelId')) AS model,
   json_extract(data,'$.time.created') AS start,json_extract(data,'$.time.completed') AS end,
   json_extract(data,'$.tokens') AS usage
   FROM ${name} WHERE json_valid(data) AND ${kind}='assistant'`);
		for (const r of rows.iterate()) {
			const at = numericTime(r.start ?? r.time_created);
			if (!r.usage) {
				observe(file, at, r.session_id, r.model);
				recordSpan(file, r.session_id, r.id, at, numericTime(r.end));
				continue;
			}
			openMessage(file, {
				...r,
				role: "assistant",
				modelID: r.model,
				time_created: at,
				tokens: parse(r.usage)
			});
		}
	}
}
function cursorCli(db, file, path, available) {
	if (!available.has("meta")) return;
	const row = db.prepare("SELECT value FROM meta LIMIT 1").get();
	if (!row) return;
	const raw = typeof row.value === "string" ? row.value : Buffer$1.from(row.value).toString();
	const m = parse(raw) ?? parse(Buffer$1.from(raw, "hex").toString());
	if (!m || !available.has("blobs")) return;
	if (!db.prepare(`SELECT 1 FROM blobs WHERE
  CASE WHEN json_valid(CAST(data AS TEXT)) THEN json_extract(CAST(data AS TEXT),'$.role') IN ('user','assistant') ELSE 0 END LIMIT 1`).get()) return;
	const sid = m.agentId || basename(dirname(path)), model = m.lastUsedModel?.id || m.lastUsedModel;
	observe(file, numericTime(m.createdAt), sid, model);
}
function cursorIde(db, file, available) {
	if (!available.has("cursorDiskKV")) return;
	const models = /* @__PURE__ */ new Map();
	for (const { key, value } of db.prepare("SELECT key,value FROM cursorDiskKV WHERE key LIKE 'composerData:%'").iterate()) {
		const d = parse(value);
		if (!d) continue;
		const sid = d.composerId || key.split(":")[1];
		const model = d.modelConfig?.modelName || d.modelName;
		models.set(sid, model);
		if (!d.fullConversationHeadersOnly?.length && !d.conversation?.length) continue;
		observe(file, numericTime(d.createdAt), sid, model);
		for (const m of d.conversation ?? []) cursorBubble(m, sid, model, file);
	}
	for (const { key, value } of db.prepare("SELECT key,value FROM cursorDiskKV WHERE key LIKE 'bubbleId:%'").iterate()) {
		const sid = key.split(":")[1], m = parse(value);
		if (m) cursorBubble(m, sid, models.get(sid), file);
	}
}
function cursorBubble(m, sid, fallbackModel, file) {
	if (![
		1,
		2,
		"user",
		"assistant"
	].includes(m.type ?? m.role)) return;
	const at = numericTime(m.createdAt || m.timestamp);
	if (!at) return;
	const model = m.modelInfo?.modelName || m.modelName || fallbackModel;
	const u = m.usageData || m.usage;
	const parts = inputParts(u?.inputTokens ?? u?.input_tokens, u?.outputTokens ?? u?.output_tokens, u?.cachedInputTokens ?? 0, u?.cacheWriteTokens ?? 0);
	saveUsage(file, at, sid, m.bubbleId || m.id, model, parts);
}
function goose(db, file, available) {
	const seen = /* @__PURE__ */ new Set();
	if (available.has("usage_ledger")) for (const r of select(db, "usage_ledger", [
		"id",
		"session_id",
		"created_timestamp",
		"model",
		"input_tokens",
		"output_tokens",
		"cost_source"
	])) {
		if (!r.created_timestamp || !r.session_id || !(r.input_tokens || r.output_tokens)) continue;
		seen.add(r.session_id);
		saveUsage(file, numericTime(r.created_timestamp), r.session_id, r.id == null ? null : r.session_id + "/" + r.id, r.model, [
			r.input_tokens ?? 0,
			0,
			0,
			r.output_tokens ?? 0
		]);
	}
	if (!available.has("sessions")) return;
	for (const r of select(db, "sessions", [
		"id",
		"created_at",
		"model_config_json",
		"input_tokens",
		"output_tokens",
		"accumulated_input_tokens",
		"accumulated_output_tokens"
	])) {
		if (seen.has(r.id)) continue;
		const model = parse(r.model_config_json)?.model_name;
		const parts = [
			r.accumulated_input_tokens || r.input_tokens || 0,
			0,
			0,
			r.accumulated_output_tokens || r.output_tokens || 0
		];
		if (!parts.some(Boolean)) continue;
		saveUsage(file, numericTime(r.created_at), r.id, r.id, model, parts);
		file.approximate++;
	}
}
function hermes(db, file, available) {
	if (!available.has("sessions")) return;
	const fields = [
		"model",
		"input_tokens",
		"output_tokens",
		"cache_read_tokens",
		"cache_write_tokens"
	];
	const sessions = /* @__PURE__ */ new Map();
	for (const row of select(db, "sessions", [
		"id",
		"started_at",
		"message_count",
		...fields
	])) sessions.set(row.id, row);
	const seen = /* @__PURE__ */ new Set();
	function append(r, sid, at, key) {
		const parts = [
			r.input_tokens ?? 0,
			r.cache_read_tokens ?? 0,
			r.cache_write_tokens ?? 0,
			r.output_tokens ?? 0
		];
		if (!parts.some(Boolean)) return;
		seen.add(sid);
		saveUsage(file, numericTime(at), sid, key, r.model, parts);
		file.approximate++;
	}
	if (available.has("session_model_usage")) for (const r of select(db, "session_model_usage", [
		"session_id",
		"first_seen",
		"provider",
		...fields
	])) append(r, r.session_id, r.first_seen ?? sessions.get(r.session_id)?.started_at, [
		r.session_id,
		r.provider,
		r.model
	].join("/"));
	for (const [id, row] of sessions) if (!seen.has(id)) append(row, id, row.started_at, id);
}
function kiroHistory(file, data, session) {
	for (const row of data?.history || data?.messages || [data]) {
		const m = row?.request_metadata || row?.metadata || row;
		const u = m?.token_usage || m?.usage || m;
		if (!u) continue;
		const parts = [
			u.input_tokens ?? u.uncached_input_tokens ?? u.inputTokenCount ?? u.inputTokens ?? 0,
			u.cache_read_input_tokens ?? u.cacheReadInputTokens ?? 0,
			u.cache_write_input_tokens ?? u.cache_creation_input_tokens ?? u.cacheWriteInputTokens ?? 0,
			u.output_tokens ?? u.outputTokens ?? 0
		];
		if (!parts.some(Boolean)) continue;
		saveUsage(file, numericTime(m.request_start_timestamp_ms ?? row.timestamp ?? m.timestamp ?? row.createdAt), data.conversation_id || data.sessionId || session, m.request_id ?? row.id, m.model_id ?? m.model ?? row.modelId ?? data.model, parts);
	}
}
function databases(path, file) {
	return withDatabase(path, (db) => {
		const available = tables(db);
		switch (file.source) {
			case "db:windsurf": return windsurf(db, file, available);
			case "db:zed": return zed(db, file, available);
			case "db:opencode": return opencode(db, file, available);
			case "db:cursor-cli": return cursorCli(db, file, path, available);
			case "db:cursor": return cursorIde(db, file, available);
			case "db:hermes": return hermes(db, file, available);
			case "db:goose": return goose(db, file, available);
			case "db:kiro": if (available.has("conversations_v2")) for (const row of db.prepare("SELECT conversation_id,value FROM conversations_v2").iterate()) {
				const data = parse(row.value);
				if (data) kiroHistory(file, data, row.conversation_id);
			}
		}
	});
}
// server/readers/transcripts.mjs
const stem = (p) => basename(p).replace(/(?:\.settings)?\.jsonl?(?:\..*)?$/i, "");
const netParts = (u) => [
	u.input ?? u.inputTokens ?? 0,
	u.cacheRead ?? u.cacheReadTokens ?? u.cacheReadInputTokens ?? 0,
	u.cacheWrite ?? u.cacheWriteTokens ?? u.cacheCreationTokens ?? u.cacheCreationInputTokens ?? 0,
	u.output ?? u.outputTokens ?? 0
];
const grossParts = (u) => inputParts(u.inputTokens ?? u.input_tokens, u.outputTokens ?? u.output_tokens, u.cachedReadTokens ?? u.cacheReadTokens ?? u.cached_input_tokens ?? u.cache_read_tokens ?? u.cached_tokens ?? 0, u.cachedWriteTokens ?? u.cacheWriteTokens ?? u.cache_write_tokens ?? 0);
function pi(file, r, ctx) {
	if (r.type === "session") {
		ctx.id = r.id || ctx.id;
		return;
	}
	if (r.type === "model_change") {
		ctx.model = r.modelId || r.model;
		return;
	}
	const m = r.message;
	if (!["compaction", "branch_summary"].includes(r.type) && m?.role !== "assistant") return;
	const u = m?.usage ?? r.usage ?? r.details?.usage;
	const model = m?.model ?? r.model ?? ctx.model;
	const time = numericTime(r.timestamp ?? m?.timestamp);
	if (!u) {
		if (m) observe(file, time, ctx.id, model);
		return;
	}
	const parts = netParts(u);
	if (u.totalTokens === parts[0] + parts[3] && parts[0] >= parts[1] + parts[2]) parts[0] -= parts[1] + parts[2];
	const id = m?.responseId || r.responseId || (r.id ? ctx.id + "/" + r.id : null);
	saveUsage(file, time, ctx.id, id, model, parts);
}
function muse(file, r) {
	const e = r.payload?.event;
	if (!["model_completed", "automated_review_completed"].includes(e?.kind) || !e.usage || r.stream?.kind !== "session") return;
	saveUsage(file, numericTime(r.recorded_at), r.stream.id, r.payload.source_run_record_id || r.id, e.model?.model_id || e.model, grossParts(e.usage));
}
function dsh(file, r, ctx) {
	const d = r.data;
	if (r.type === "session") {
		ctx.id = r.id || ctx.id;
		ctx.seed = r.seedLength || 0;
		return;
	}
	if (r.type === "request/header") {
		ctx.model = d?.header?.config?.model;
		return;
	}
	if (!d || r.seq < ctx.seed || ![
		"assistant/message",
		"compaction/summary",
		"assistant/error",
		"assistant/aborted"
	].includes(r.type)) return;
	const source = d.message?.source;
	const model = source?.replayState?.response?.responseModel || source?.model || ctx.model;
	const stream = d.stream || d.message?.stream;
	const u = d.usage ?? (Array.isArray(stream) && stream.findLast((x) => x.type === "chunk" && x.chunk?.type === "usage")?.chunk?.usage);
	if (!u) return;
	saveUsage(file, numericTime(r.time), ctx.id, [
		ctx.id,
		r.type,
		d.message?.id ?? d.compactionId ?? r.seq ?? r.time
	].join("/"), model, netParts(u));
}
function kimi(file, r, ctx) {
	const m = r.message, p = m?.payload;
	let usage, key, type;
	if (m?.type === "StatusUpdate" && p?.token_usage) {
		usage = p.token_usage;
		key = p.message_id;
		type = "legacy";
	} else if (r.type === "usage.record" && r.usageScope === "turn") {
		usage = r.usage;
		key = r.id;
		type = "turn";
	} else if (r.type === "context.append_loop_event" && r.event?.type === "step.end") {
		usage = r.event.usage;
		key = r.event.messageId;
		type = "step";
	} else if (r.type === "llm.request" || r.type === "metadata") {
		ctx.model = r.model || ctx.model;
		return;
	}
	if (!usage) return;
	const model = r.model || p?.model || ctx.model;
	const at = numericTime(r.time ?? r.timestamp);
	const parts = [
		usage.inputOther ?? usage.input_other ?? 0,
		usage.inputCacheRead ?? usage.input_cache_read ?? 0,
		usage.inputCacheCreation ?? usage.input_cache_creation ?? 0,
		usage.output ?? 0
	];
	const id = [
		ctx.id,
		ctx.agent,
		key ?? at,
		r.turnStep ?? ""
	].join("/");
	const record = [
		at,
		ctx.id,
		id,
		model,
		parts
	];
	if (type === "legacy") saveUsage(file, ...record);
	else (ctx[type] ??= []).push(record);
}
function gemini(file, r, ctx) {
	if (r.sessionId) ctx.id = r.sessionId;
	for (const m of r.messages ?? [r]) {
		if (m.type !== "gemini" && m.type !== "assistant") continue;
		const g = m.usageMetadata, u = m.tokens;
		if (!g && !u) continue;
		const input = g?.promptTokenCount ?? u?.input ?? 0, read = g?.cachedContentTokenCount ?? u?.cached ?? 0;
		const out = g?.candidatesTokenCount ?? u?.output ?? 0, thought = g?.thoughtsTokenCount ?? u?.thoughts ?? 0;
		const total = g?.totalTokenCount ?? u?.total;
		const output = total === input + out ? out : out + thought;
		const parts = total === input + read + output ? [
			input,
			read,
			0,
			output
		] : inputParts(input, output, read);
		saveUsage(file, numericTime(m.timestamp ?? m.time), ctx.id, m.id ?? m.uuid ?? m.messageId, m.model, parts);
	}
}
function amp(file, thread, ctx) {
	const id = thread.id ?? thread.threadId ?? ctx.id;
	const ledger = thread.usageLedger?.events?.filter((r) => r?.tokens && netParts(r.tokens).some(Boolean)) || [];
	const rows = ledger.length ? ledger : (thread.messages ?? [thread]).filter((r) => r?.usage && r.role === "assistant");
	for (const [index, r] of rows.entries()) {
		const u = r.tokens ?? r.usage;
		const at = numericTime(r.timestamp ?? u.timestamp ?? r.created);
		const estimated = !goodTime(at);
		const when = estimated ? numericTime(thread.created ?? thread.createdAt) : at;
		if (estimated && goodTime(when)) file.approximate++;
		const key = r.id ?? r.messageId ?? r.toMessageId ?? index;
		saveUsage(file, when, id, [
			id,
			r.operationType ?? "",
			key,
			r.timestamp ?? ""
		].join("/"), r.model ?? u.model, netParts(u));
	}
}
function grokUsage(file, usage, time, sid, id, model) {
	const parts = grossParts(usage);
	const list = Object.entries(usage.modelUsage || {}).filter(([, v]) => v && grossParts(v));
	const sum = (p) => p.reduce((a, b) => a + b, 0);
	if (list.length && (!parts || list.reduce((a, [, u]) => a + sum(grossParts(u)), 0) === sum(parts))) for (const [key, u] of list) saveUsage(file, time, sid, [
		sid,
		id,
		key
	].join("/"), key, grossParts(u));
	else saveUsage(file, time, sid, [sid, id].join("/"), model || usage.modelId || usage.model, parts);
}
function grok(file, r, ctx) {
	if (file.source === "grok:inference") {
		if (!r.sid || !r.ctx) return;
		const c = r.ctx;
		if (c.effective_model) ctx.models.set(r.sid, c.effective_model);
		if (r.msg !== "shell.turn.inference_done") return;
		const parts = inputParts(c.prompt_tokens, c.completion_tokens, c.cached_prompt_tokens ?? 0);
		if (parts) saveUsage(file, numericTime(r.ts), r.sid, c.request_id ?? [
			r.sid,
			r.ts,
			r.pid,
			c.loop_index
		].join("/"), c.effective_model ?? c.model ?? ctx.models.get(r.sid), parts);
	} else if (file.source === "grok:updates") {
		const p = r.params, upd = p?.update;
		if (!upd) return;
		if (upd._meta?.modelId) ctx.model = upd._meta.modelId;
		const t = numericTime(p._meta?.agentTimestampMs ?? r.timestamp);
		if (upd.sessionUpdate === "turn_completed") grokUsage(file, upd.usage ?? {}, t, p.sessionId ?? ctx.id, p._meta?.eventId ?? t, ctx.model);
	} else {
		const id = r.sessionId || ctx.id;
		const turns = (r.turns || []).filter((t) => t?.endedAt || t?.startedAt);
		if (turns.length) for (const t of turns) {
			recordSpan(file, id, t.turnId ?? t.turnNumber, numericTime(t.startedAt), numericTime(t.endedAt));
			grokUsage(file, t.usage ?? t, numericTime(t.endedAt ?? t.startedAt), id, t.turnId ?? t.turnNumber ?? t.endedAt, t.modelId);
		}
		else if (r.session) {
			grokUsage(file, r.session, numericTime(r.updatedAt ?? r.session.updatedAt), id, "snapshot", r.modelId);
			file.approximate++;
		}
	}
}
function droid(file, r, ctx) {
	if (r.type === "session_start" || r.type === "session") ctx.id = r.id ?? r.sessionId ?? ctx.id;
	if (r.tokenUsage) {
		saveUsage(file, numericTime(r.updatedAt ?? r.providerLockTimestamp ?? r.timestamp), ctx.id, "settings/" + ctx.id, r.effectiveFactoryRouterModel?.modelId ?? r.model, netParts(r.tokenUsage));
		file.approximate++;
	} else if (r.message?.role === "assistant" || r.role === "assistant") {
		const m = r.message || r, u = m.usage;
		const parts = u?.input_tokens != null ? [
			u.input_tokens,
			u.cache_read_input_tokens ?? 0,
			u.cache_creation_input_tokens ?? 0,
			u.output_tokens ?? 0
		] : u ? netParts(u) : null;
		saveUsage(file, numericTime(r.timestamp ?? m.timestamp), ctx.id, m.id ?? r.id, m.model ?? r.model, parts);
	}
}
async function vibe(path, file, r, ctx) {
	const m = r.metadata ?? r, stats = m.stats;
	const model = m.config?.active_model ?? m.active_model ?? m.model;
	const sid = m.session_id || basename(dirname(path));
	if (stats) {
		const parts = inputParts(stats.session_prompt_tokens, stats.session_completion_tokens, stats.session_cached_tokens ?? 0, stats.session_cache_write_tokens ?? 0);
		if (parts?.some(Boolean)) {
			saveUsage(file, numericTime(m.start_time), sid, sid, model, parts);
			file.approximate++;
		}
		return;
	}
	const journal = join(dirname(path), "journal");
	const names = await readdir(journal).catch(() => []);
	for (const name of names.filter((n) => /^\d+\.jsonl$/.test(n))) for await (const row of logRecords(join(journal, name), file)) {
		const res = row.payload?.result?.result;
		if (!res?.usage) continue;
		saveUsage(file, numericTime(row.timestamp ?? row.time ?? row.created_at), sid, row.id ?? row.sequence, res.model ?? model, grossParts(res.usage));
	}
}
async function transcripts(path, file) {
	const { provider, source } = file;
	if (provider === "fx") return fx(path, file);
	const ctx = {
		id: stem(path),
		seed: 0,
		models: /* @__PURE__ */ new Map()
	};
	if ([
		"deepseek",
		"grok",
		"kimi",
		"devin",
		"junie"
	].includes(provider)) ctx.id = basename(dirname(path));
	if (source === "kimi:code" && basename(dirname(dirname(path))) === "agents") {
		ctx.agent = ctx.id;
		ctx.id = basename(dirname(dirname(dirname(path))));
	}
	const rows = path.endsWith(".json") ? [JSON.parse(await readFile(path, "utf8"))] : logRecords(path, file);
	for await (const r of rows) {
		if (!r || typeof r !== "object") continue;
		if (source === "pi") pi(file, r, ctx);
		else if (source === "opencode:legacy") openMessage(file, r);
		else if (provider === "glm" && r.sessionId && Array.isArray(r.messages)) {
			const history = r.messages.filter((m) => m.role === "assistant" && m.usage && m.timestamp);
			for (const m of history) saveUsage(file, numericTime(m.timestamp), r.sessionId, m.id, m.model ?? r.model, inputParts(m.usage.prompt_tokens, m.usage.completion_tokens, m.usage.prompt_tokens_details?.cached_tokens ?? 0));
			if (!history.length && r.messages.some((m) => m.role === "assistant")) observe(file, numericTime(r.updatedAt), r.sessionId, r.model);
		} else if (provider === "auggie") augment(file, r, ctx);
		else if (provider === "junie") junie(file, r, ctx);
		else if (provider === "devin") devin(file, r, ctx);
		else if (provider === "qoder" || provider === "codebuddy-code") buddy(file, r, ctx);
		else if (provider === "muse") muse(file, r);
		else if (provider === "deepseek") dsh(file, r, ctx);
		else if (provider === "kimi") kimi(file, r, ctx);
		else if (provider === "gemini" || provider === "qwen") gemini(file, r, ctx);
		else if (provider === "amp") amp(file, r, ctx);
		else if (provider === "grok") grok(file, r, ctx);
		else if (provider === "droid") droid(file, r, ctx);
		else if (provider === "kiro") kiroHistory(file, r, ctx.id);
		else if (provider === "vibe") await vibe(path, file, r, ctx);
	}
	for (const record of ctx.turn ?? ctx.step ?? []) saveUsage(file, ...record);
}
// server/readers/records.mjs
function parts(u) {
	if (!u || typeof u !== "object") return null;
	const input = u.input_tokens ?? u.inputTokens ?? u.prompt_tokens ?? u.input;
	const output = u.output_tokens ?? u.outputTokens ?? u.completion_tokens ?? u.output;
	const read = u.cached_input_tokens ?? u.cachedInputTokens ?? u.input_tokens_details?.cached_tokens ?? u.prompt_tokens_details?.cached_tokens ?? u.cache_read_input_tokens ?? 0;
	const write = u.cache_creation_input_tokens ?? u.cacheCreationTokens ?? 0;
	if (count(input) && count(output)) {
		if ((u.cache_read_input_tokens != null || u.cache_creation_input_tokens != null) && count(read) && count(write)) return [
			input,
			read,
			write,
			output
		];
		return inputParts(input, output, read, write);
	}
	const total = u.total_tokens ?? u.totalTokens ?? u.tokens;
	if (count(total)) return [
		0,
		0,
		0,
		0,
		0,
		total
	];
	return null;
}
async function records(path, file) {
	const rows = /\.json$/i.test(path) ? [JSON.parse(await readFile(path, "utf8"))] : logRecords(path, file);
	const fallback = basename(path).replace(/\.(jsonl?|ndjson)(\.zstd?)?$/i, "");
	for await (const record of rows) {
		const entries = Array.isArray(record) ? record : Array.isArray(record?.records) ? record.records : [record];
		for (const row of entries) {
			if (!row || typeof row !== "object") continue;
			const session = row.sessionId ?? row.session_id ?? row.conversation_id;
			const start = numericTime(row.startedAt ?? row.started_at);
			const end = numericTime(row.completedAt ?? row.completed_at ?? row.endedAt);
			const time = numericTime(row.timestamp ?? row.created_at ?? row.createdAt ?? row.created ?? row.time ?? end);
			const usage = parts(row.usage ?? row);
			if (!usage && !session) continue;
			if (!goodTime(time)) {
				file.undated = (file.undated ?? 0) + 1;
				continue;
			}
			const request = row.requestId ?? row.request_id ?? row.response_id ?? row.id;
			const model = row.model ?? row.modelId;
			recordSpan(file, session || fallback, request, start, end);
			if (row.parentModel && request) recordHandoff(file, goodTime(end) ? end : time, request, row.parentModel, model);
			saveUsage(file, time, session || fallback, request, model, usage);
		}
	}
}
// server/readers/session.mjs
const zero = [
	0,
	0,
	0,
	0
];
function codexTokens(u) {
	if (!u) return null;
	const { input_tokens: input, output_tokens: out, cached_input_tokens: read = 0, cache_write_input_tokens: write = 0 } = u;
	const parts = [
		input - read - write,
		read,
		write,
		out
	];
	if (!count(input) || !count(out)) return null;
	if (parts.every(count)) return parts;
	if (count(u.total_tokens) && u.total_tokens === input + out) return [
		0,
		0,
		0,
		out,
		input
	];
	return null;
}
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => b[i] === v);
const plus = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
const delta = (a, b) => a.map((v, i) => v - (b[i] ?? 0));
function linkCodexSpawns(links) {
	const sessions = /* @__PURE__ */ new Map(), owners = /* @__PURE__ */ new Map();
	const ordered = [...links].sort(([, a], [, b]) => (a.spawned || 0) - (b.spawned || 0));
	for (const [file, { session, turns, spawned, ancestor }] of ordered) {
		if (!sessions.has(session)) sessions.set(session, /* @__PURE__ */ new Map());
		const index = sessions.get(session);
		const copies = /* @__PURE__ */ new Set();
		for (const turn of turns) {
			const owner = owners.get(turn.id);
			if (spawned && owner && owner !== session && (owner === ancestor || /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(turn.id))) {
				copies.add(turn.span);
				continue;
			}
			owners.set(turn.id, session);
			index.set(turn.id, turn);
		}
		if (copies.size) file.spans = file.spans.filter((row) => !copies.has(row));
	}
	for (const [file, { parent, session, spawned }] of links) {
		if (!parent || !sessions.has(parent) || parent === session) continue;
		const sending = [...sessions.get(parent).values()].filter((t) => t.start <= spawned && spawned < t.end);
		if (sending.length !== 1) continue;
		const first = [...sessions.get(session).values()].sort((a, b) => a.start - b.start)[0];
		if (!first || first.start < spawned) continue;
		recordHandoff(file, first.end, "spawn/" + session, sending[0].model, first.model, first.status);
	}
}
function codexInterval(began, payload, loggedEnd, forkedAt) {
	const recordedStart = numericTime(payload.started_at ?? began?.started);
	const recordedEnd = numericTime(payload.completed_at);
	const precise = (recorded, logged) => !goodTime(recorded) || goodTime(logged) && Math.abs(recorded - logged) < 1e3 ? logged : recorded;
	let start = precise(recordedStart, began?.at);
	let end = precise(recordedEnd, loggedEnd);
	const duration = count(payload.duration_ms) && payload.duration_ms > 0 ? payload.duration_ms : 0;
	if (forkedAt) {
		const second = Math.floor(forkedAt / 1e3) * 1e3;
		if (recordedStart < second || recordedEnd < second) return;
	}
	if (duration) {
		if (goodTime(recordedStart) && !goodTime(recordedEnd) && (!goodTime(end) || Math.abs(end - start - duration) >= 1e3)) end = start + duration;
		else start = end - duration;
	}
	if (forkedAt && start < forkedAt) {
		if (!goodTime(recordedStart) || start < forkedAt - 1e3) return;
		start = forkedAt;
		if (duration) end = start + duration;
	}
	if (goodTime(start) && goodTime(end) && start < end) return [start, end];
}
async function codex(records, file, links) {
	const starts = /* @__PURE__ */ new Map();
	const models = /* @__PURE__ */ new Map(), turns = [];
	let session, parent, ancestor, model, forkedAt, previous, priorSignature, ledger = false, anchor = null, pending = [];
	const emit = (t, p, id) => record(file, t, session, id ? "response/" + id : [
		session,
		t,
		p
	].join("/"), model, p);
	function flushSamples() {
		for (const [time, parts] of pending) {
			emit(time, parts);
			previous = plus(previous || zero, parts);
		}
		pending = [];
	}
	for await (const obj of records) {
		const p = obj?.payload, t = numericTime(obj?.timestamp);
		if (!p) continue;
		if (obj.type === "session_meta" && !session) {
			session = p.id || p.session_id;
			parent = p.source?.subagent?.thread_spawn?.parent_thread_id;
			ancestor = p.forked_from_id || parent;
			if (ancestor) {
				anchor = t;
				const created = numericTime(p.timestamp);
				forkedAt = goodTime(created) ? created : t;
			}
		}
		if (obj.type === "event_msg" && p.type === "task_started" && p.turn_id) starts.set(p.turn_id, {
			at: t,
			started: p.started_at
		});
		if (obj.type === "event_msg" && ["task_complete", "turn_aborted"].includes(p.type)) {
			const interval = codexInterval(starts.get(p.turn_id), p, t, forkedAt);
			starts.delete(p.turn_id);
			if (interval) {
				const [start, end] = interval;
				recordSpan(file, session, p.turn_id, start, end);
				if (links && p.turn_id) turns.push({
					id: p.turn_id,
					start,
					end,
					span: file.spans.at(-1),
					model: models.get(p.turn_id),
					status: p.type === "task_complete" && !p.error ? "completed" : "interrupted"
				});
			}
			models.delete(p.turn_id);
		}
		if (obj.type === "turn_context") {
			flushSamples();
			if (links && p.turn_id && p.model) models.set(p.turn_id, p.model);
			model = p.model || model;
			ledger = false;
		}
		const sample = obj.type === "token_usage_record";
		if (!sample && !(obj.type === "event_msg" && p.type === "token_count" && p.info)) continue;
		const total = codexTokens(p.info?.total_token_usage);
		const last = codexTokens(sample ? p.usage : p.info.last_token_usage);
		if (anchor !== null && t - anchor < 1e3) {
			anchor = t;
			if (total) previous = total;
			continue;
		}
		anchor = null;
		if (sample) {
			if (!last) {
				file.invalid++;
				continue;
			}
			if (!p.response_id) {
				pending.push([t, last]);
				continue;
			}
			flushSamples();
			ledger = true;
			emit(t, last, p.response_id);
			previous = plus(previous || zero, last);
			continue;
		}
		const before = previous;
		if (total) previous = total;
		if (ledger || same(before, total)) {
			pending = [];
			continue;
		}
		if (!last || p.info.total_token_usage && !total) {
			file.invalid++;
			continue;
		}
		const signature = last.join("/");
		if (!total && priorSignature === signature) continue;
		priorSignature = signature;
		if (!last.some(Boolean)) continue;
		if (total && before && !same(last, total) && last.length === 4 && before.length === 4 && total.length === 4) {
			const growth = delta(total, before);
			if (!same(growth, last) && growth.every(count)) {
				if (pending.length && same(pending.reduce((a, [, v]) => plus(a, v), zero), growth)) {
					for (const [time, parts] of pending) emit(time, parts);
					pending = [];
					continue;
				}
				file.inconsistent++;
			}
		}
		const time = pending.length === 1 && same(pending[0][1], last) ? pending[0][0] : t;
		pending = [];
		if (!total) previous = plus(before || zero, last);
		emit(time, last);
	}
	flushSamples();
	if (links && session && turns.length) links.set(file, {
		session,
		parent,
		ancestor,
		spawned: forkedAt,
		turns
	});
}
function claudeParts(u) {
	return [
		u.input_tokens ?? 0,
		u.cache_read_input_tokens ?? 0,
		u.cache_creation_input_tokens ?? 0,
		u.output_tokens ?? 0
	];
}
async function claude(records, file) {
	const requests = /* @__PURE__ */ new Map();
	for await (const r of records) {
		if (r?.type === "system" && r.subtype === "turn_duration" && count(r.durationMs)) {
			const end = numericTime(r.timestamp);
			recordSpan(file, r.sessionId, r.uuid, end - r.durationMs, end);
			continue;
		}
		const m = r?.message, u = m?.usage;
		if (r?.type !== "assistant" || !u || m.model === "<synthetic>") continue;
		const id = m.id || r.requestId ? [m.id, r.requestId].join(":") : r.uuid || [
			r.sessionId,
			r.timestamp,
			m.model
		].join("/");
		const t = numericTime(r.timestamp);
		function track(key, model, usage) {
			const parts = claudeParts(usage);
			const old = requests.get(key);
			if (!old || old.parts[3] <= parts[3]) requests.set(key, {
				time: old?.time ?? t,
				session: r.sessionId,
				model,
				parts
			});
		}
		track(id, m.model, u);
		if (Array.isArray(u.iterations)) u.iterations.forEach((item, i) => {
			if (item.type === "advisor_message" && item.model) track(id + "/advisor/" + i, item.model, item);
		});
	}
	for (const [id, r] of requests) record(file, r.time, r.session, id, r.model, r.parts);
}
function fields(bytes) {
	const result = /* @__PURE__ */ new Map();
	if (!bytes) return result;
	let offset = 0;
	function varint() {
		let value = 0;
		for (let i = 0; i < 10 && offset < bytes.length; i++) {
			const b = bytes[offset++];
			value += (b & 127) * 2 ** (7 * i);
			if (b < 128) return value;
		}
		throw Error("Invalid varint");
	}
	while (offset < bytes.length) {
		const tag = varint(), id = Math.floor(tag / 8), wire = tag % 8;
		let v;
		if (wire === 0) v = varint();
		else if (wire === 2) {
			const size = varint();
			if (size > bytes.length - offset) throw Error("Invalid length");
			v = bytes.subarray(offset, offset + size);
			offset += size;
		} else if (wire === 1 || wire === 5) {
			offset += wire === 1 ? 8 : 4;
			continue;
		} else throw Error("Invalid metadata");
		if (!result.has(id)) result.set(id, []);
		result.get(id).push(v);
	}
	return result;
}
const first = (map, id) => map.get(id)?.[0];
const num = (map, id) => count(first(map, id)) ? first(map, id) : 0;
const sub = (map, id) => fields(first(map, id));
const text = (map, id) => first(map, id) instanceof Uint8Array ? Buffer$1.from(first(map, id)).toString().trim() : "";
const timestamp = (map) => num(map, 1) * 1e3 + Math.floor(num(map, 2) / 1e6);
function antigravityIndex(path, file) {
	withDatabase(path, (db) => {
		const rows = db.prepare("SELECT value FROM ItemTable WHERE key IN ('unifiedStateSync.trajectorySummaries','antigravityUnifiedStateSync.trajectorySummaries')");
		for (const { value } of rows.iterate()) {
			const index = fields(Buffer$1.from(value, "base64"));
			for (const bytes of index.get(1) || []) try {
				const entry = fields(bytes);
				const sid = text(entry, 1);
				const payload = fields(Buffer$1.from(text(sub(entry, 2), 1), "base64"));
				if (!sid || !num(payload, 2)) continue;
				const created = timestamp(sub(payload, 3)), lastStep = timestamp(sub(sub(payload, 15), 7));
				if (goodTime(created)) observe(file, created, sid);
				if (goodTime(lastStep) && lastStep > created) observe(file, lastStep, sid);
			} catch {
				file.invalid++;
			}
		}
	});
}
function antigravity(path, file) {
	const session = basename(path, ".db");
	withDatabase(path, (db) => {
		const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
		const seen = /* @__PURE__ */ new Map(), models = /* @__PURE__ */ new Map();
		let origin;
		if (tables.has("trajectory_metadata_blob")) {
			const row = db.prepare("SELECT data FROM trajectory_metadata_blob LIMIT 1").get();
			if (row) origin = timestamp(sub(fields(row.data), 2));
		}
		for (const [table, column] of [["gen_metadata", "data"], ["steps", "metadata"]]) {
			if (!tables.has(table)) continue;
			const step = table === "steps";
			for (const { idx, bytes } of db.prepare(`SELECT idx,${column} AS bytes FROM ${table} WHERE ${column} IS NOT NULL`).iterate()) try {
				const outer = fields(bytes);
				const meta = step ? outer : sub(outer, 1);
				const info = step ? sub(meta, 24) : meta;
				const time = step ? timestamp(sub(meta, 8)) || timestamp(sub(meta, 1)) : timestamp(sub(sub(meta, 9), 4));
				const names = [text(info, step ? 12 : 19), text(info, step ? 8 : 21)].map((s) => s.toLowerCase().replace(/\s*\(([^)]*)\)\s*$/, "-$1").replace(/\s+/g, "-"));
				const model = names.find((s) => /^(gemini-\d|claude-|gpt-)/.test(s)) || names.find((s) => s && !s.startsWith("model_"));
				const usages = [first(meta, step ? 9 : 4), ...(meta.get(step ? 28 : 17) || []).map((b) => first(fields(b), 2))];
				const modelId = num(info, step ? 1 : 3);
				if (model && modelId) models.set(modelId, model);
				for (const [i, raw] of usages.entries()) {
					if (!raw) continue;
					const u = fields(raw);
					const parts = [
						num(u, 2),
						num(u, 5),
						num(u, 4),
						Math.max(num(u, 3), num(u, 9) + num(u, 10))
					];
					if (!parts.some(Boolean)) continue;
					const id = text(u, 11) || text(u, 12) || text(u, 7) || [
						session,
						idx,
						i,
						parts
					].join("/");
					const prev = seen.get(id);
					seen.set(id, {
						time: time || prev?.time,
						model: model || prev?.model,
						mid: num(u, 1) || modelId,
						parts
					});
				}
			} catch {
				file.invalid++;
			}
		}
		for (const [id, r] of seen) {
			if (!r.time && origin) file.approximate++;
			record(file, r.time || origin, session, id, r.model || models.get(r.mid), r.parts);
		}
	});
}
async function readSession(path, { key, provider, source, location, size }, links) {
	const file = blankFile(key, provider, source, /\.zstd?$/i.test(path));
	if (location) file.location = location;
	if (source === "records") await records(path, file);
	else if (provider === "claude") await claude(logRecords(path, file, size), file);
	else if (provider === "codex") await codex(logRecords(path, file, size), file, links);
	else if (source === "editor:ag-index") antigravityIndex(path, file);
	else if (source === "editor:ag-cli") {
		for await (const row of logRecords(path, file)) if (row.conversationId) observe(file, numericTime(row.timestamp), row.conversationId);
	} else if (provider === "antigravity") antigravity(path, file);
	else if (source.startsWith("copilot")) await copilot(path, file);
	else if (source.startsWith("db:")) databases(path, file);
	else if (source.startsWith("editor:")) await editors(path, file);
	else await transcripts(path, file);
	if (file.extra) {
		const { extra } = file;
		delete file.extra;
		if (location) extra.location = location;
		if (extra.events.length || extra.observations?.length) return [extra, file];
	}
	return [file];
}
// server/readers/t3.mjs
const aliases = {
	claudeagent: "claude",
	claudeacp: "claude",
	codexacp: "codex",
	githubcopilot: "copilot",
	githubcopilotcli: "copilot",
	copilotcli: "copilot",
	ampacp: "amp",
	grokbuild: "grok",
	piacp: "pi",
	musecode: "muse",
	kimicode: "kimi",
	glmacpagent: "glm",
	zai: "glm",
	deepseekharness: "deepseek",
	dsh: "deepseek",
	opencodev2: "opencode",
	qwencode: "qwen",
	factorydroid: "droid",
	mistralvibe: "vibe",
	antigravityacp: "antigravity",
	kilocode: "kilo",
	roocode: "roo",
	geminicli: "gemini",
	ohmypi: "omp"
};
const slug = (v) => String(v ?? "").replace(/_\d+$/, "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^acpregistry(?:custom)?/, "");
const clientIds = new Map(Object.entries(harnesses).flatMap(([id, [label]]) => [[slug(id), id], [slug(label), id]]));
function t3Provider(driver, instance, registryId) {
	for (const v of [
		driver,
		registryId,
		instance
	]) {
		const id = slug(v);
		if (!id || id === "acp") continue;
		if (Object.hasOwn(aliases, id)) return aliases[id];
		if (knownProvider(id)) return id;
		if (clientIds.has(id)) return clientIds.get(id);
	}
	return "acp";
}
function t3Instances(path) {
	const instances = /* @__PURE__ */ new Map();
	try {
		const config = JSON.parse(readFileSync(join(dirname(path), "settings.json"), "utf8"));
		for (const [id, entry] of Object.entries(config.providerInstances ?? {})) if (entry?.driver === "acpRegistry" && typeof entry.config?.agentId === "string") instances.set(id, entry.config.agentId);
	} catch {}
	return instances;
}
function t3Turns(path, instances = t3Instances(path)) {
	return withDatabase(path, (db) => {
		const files = /* @__PURE__ */ new Map();
		const hasThreads = columns(db, "orchestration_v2_projection_threads").has("deleted_at") && columns(db, "orchestration_v2_projection_provider_turns").has("thread_id");
		const rows = db.prepare(`SELECT p.provider_turn_id id, p.provider_thread_id thread,
    p.started_at started, p.completed_at ended,p.status, t.driver,t.provider_instance_id instance,
    json_extract(t.payload_json,'$.nativeThreadRef.nativeId') native,
    json_extract(p.payload_json,'$.nativeTurnRef.nativeId') nativeTurn,
    ${hasThreads ? "app.deleted_at" : "NULL"} deleted,
    json_extract(p.payload_json,'$.model') model,
    json_extract(p.payload_json,'$.turnTokenUsage') usage
    FROM orchestration_v2_projection_provider_turns p
    JOIN orchestration_v2_projection_provider_threads t USING(provider_thread_id)
    ${hasThreads ? "LEFT JOIN orchestration_v2_projection_threads app ON app.thread_id=p.thread_id" : ""}
    WHERE p.status IN ('completed','interrupted','failed','cancelled')`);
		for (const r of rows.iterate()) {
			const provider = t3Provider(r.driver, r.instance, instances.get(r.instance));
			const sid = r.native || r.thread;
			const source = r.native ? "t3:turns" : "t3:unlinked";
			const key = provider + "/" + source;
			if (!files.has(key)) files.set(key, blankFile(hash(key), provider, source));
			const file = files.get(key);
			const u = parse(r.usage);
			const time = numericTime(r.ended || r.started);
			const model = r.model || u?.models?.[0];
			if (!r.deleted && !u?.localCommand) recordSpan(file, sid, r.nativeTurn || "t3/" + r.id, numericTime(r.started), numericTime(r.ended));
			const parts = u && ["complete", "partial"].includes(u.usageStatus) ? inputParts(u.inputTokens, u.outputTokens, u.cachedInputTokens ?? 0, u.cacheCreationTokens ?? 0) : null;
			if (parts?.some(Boolean)) record(file, time, sid, "t3/" + r.id, model, parts);
			else if (r.status === "completed") observe(file, time, sid, model);
		}
		return [...files.values()].filter((f) => f.events.length || f.observations?.length || f.spans?.length);
	});
}
function delegations(path, instances) {
	return withDatabase(path, (db) => {
		const files = /* @__PURE__ */ new Map();
		const runs = columns(db, "orchestration_v2_projection_runs");
		const tasks = columns(db, "orchestration_v2_projection_subagents");
		const childThreads = tasks.has("origin") && tasks.has("driver") && tasks.has("child_thread_id") && columns(db, "orchestration_v2_projection_threads").has("active_provider_thread_id") && columns(db, "orchestration_v2_projection_provider_threads").has("payload_json");
		const rows = db.prepare(`SELECT s.subagent_id id, s.completed_at ended, s.status, r.provider driver,
      ${runs.has("provider_instance_id") ? "r.provider_instance_id" : "NULL"} instance,
      ${childThreads ? "CASE WHEN s.origin='provider_native' AND s.driver='codex' THEN json_extract(p.payload_json,'$.nativeThreadRef.nativeId') END" : "NULL"} spawn,
      json_extract(r.payload_json,'$.modelSelection.model') parent,
      COALESCE(NULLIF(json_extract(s.payload_json,'$.executedModel'),''),
        json_extract(s.payload_json,'$.model'), json_extract(s.payload_json,'$.modelSelection.model')) child
      FROM orchestration_v2_projection_subagents s
      JOIN orchestration_v2_projection_runs r ON r.run_id=s.run_id
      ${childThreads ? `LEFT JOIN orchestration_v2_projection_threads t ON t.thread_id=s.child_thread_id
      LEFT JOIN orchestration_v2_projection_provider_threads p ON p.provider_thread_id=t.active_provider_thread_id` : ""}
      WHERE s.status IN ('completed','failed','cancelled','interrupted') AND s.completed_at IS NOT NULL`);
		for (const r of rows.iterate()) {
			const provider = t3Provider(r.driver, r.instance, instances.get(r.instance));
			if (!files.has(provider)) files.set(provider, blankFile(hash("tasks/" + provider), provider, "t3:tasks"));
			const task = r.spawn && provider === "codex" ? "spawn/" + r.spawn : r.id;
			recordHandoff(files.get(provider), numericTime(r.ended), task, r.parent, r.child, r.status);
		}
		return [...files.values()].filter((f) => f.handoffs?.length);
	});
}
function actions(path) {
	const kinds = [
		"command_execution",
		"file_change",
		"web_search",
		"subagent"
	];
	return withDatabase(path, (db) => {
		const rows = db.prepare(`SELECT updated_at, thread_id, turn_item_id, type
      FROM orchestration_v2_projection_turn_items
      WHERE status='completed' AND type IN (?,?,?,?)`);
		return Array.from(rows.iterate(...kinds), (r) => [
			Date.parse(r.updated_at),
			hash(r.thread_id + "/" + r.turn_item_id),
			kinds.indexOf(r.type)
		]).filter((r) => goodTime(r[0]));
	});
}
function activity(path) {
	return withDatabase(path, (db) => {
		const rows = db.prepare(`SELECT m.created_at, m.message_id, m.thread_id
      FROM orchestration_v2_projection_messages m
      JOIN orchestration_v2_projection_threads t ON t.thread_id=m.thread_id
      LEFT JOIN orchestration_v2_projection_runs r ON r.run_id=m.run_id
      WHERE m.role='user' AND json_extract(m.payload_json,'$.createdBy')='user'
      AND json_extract(m.payload_json,'$.scheduledTaskId') IS NULL
      AND (r.run_id IS NOT NULL OR (m.thread_id NOT LIKE 'import:%' AND m.thread_id NOT LIKE 'thread:import:%'))`);
		return Array.from(rows.iterate(), (r) => [
			Date.parse(r.created_at),
			hash(r.message_id),
			hash(r.thread_id)
		]).filter((r) => goodTime(r[0]));
	});
}
function readT3(report, path) {
	const instances = t3Instances(path);
	try {
		report.activity = activity(path);
	} catch {}
	try {
		report.actions = actions(path);
	} catch {}
	try {
		report.turnFiles = t3Turns(path, instances);
	} catch {}
	try {
		const tasks = delegations(path, instances);
		if (tasks.length) (report.turnFiles ??= []).push(...tasks);
	} catch {}
}
// server/read-files.mjs
const mb = 1048576;
const reader = "agent-wrapped-reader";
const historyReader = "agent-wrapped-history";
function workerBudget(cores = availableParallelism(), memory = Math.min(totalmem(), process.constrainedMemory() || 1e400)) {
	return Math.min(6, cores - 1, Math.floor(memory / (1536 * mb)));
}
function readerCount(files, bytes, cores, memory) {
	const count = Math.min(workerBudget(cores, memory), files, Math.ceil(bytes / (192 * mb)));
	return count >= 2 ? count : 0;
}
async function describe(job) {
	const { path, provider, source, location } = job;
	const s = await stat(path);
	job.key = hash([
		5,
		provider,
		source,
		path,
		s.size,
		s.mtimeMs,
		s.ctimeMs,
		...location ? [location] : []
	].join("/"));
	job.size = s.size;
	job.weight = s.size * (/\.zstd?$/i.test(path) ? 4 : 1);
}
async function read(job) {
	try {
		const links = /* @__PURE__ */ new Map();
		return {
			files: await readSession(job.path, job, links),
			links
		};
	} catch {
		return null;
	}
}
if (parentPort && workerData === reader) parentPort.on("message", async (job) => {
	if (!job) return parentPort.close();
	parentPort.postMessage(await read(job));
});
if (parentPort && workerData?.type === historyReader) {
	const history = {};
	readT3(history, workerData.path);
	parentPort.postMessage(history);
}
async function startHistory(path) {
	try {
		if (workerBudget() < 3 || (await stat(path)).size < 64 * mb) return null;
		const worker = new Worker(new URL(import.meta.url), {
			workerData: {
				type: historyReader,
				path
			},
			execArgv: []
		});
		return new Promise((resolve) => {
			worker.once("message", resolve);
			worker.once("error", () => resolve(null));
			worker.once("exit", () => resolve(null));
		});
	} catch {
		return null;
	}
}
function startReader(queue, accept) {
	const worker = new Worker(new URL(import.meta.url), {
		workerData: reader,
		execArgv: [],
		resourceLimits: { maxYoungGenerationSizeMb: 8 }
	});
	return new Promise((resolve) => {
		let current;
		function next() {
			current = queue.pop();
			worker.postMessage(current);
		}
		worker.on("message", (result) => {
			accept(current, result);
			next();
		});
		worker.once("error", () => {});
		worker.once("exit", () => {
			if (current) queue.push(current);
			resolve();
		});
		next();
	});
}
async function drain(queue, limit, run) {
	const take = async () => {
		while (queue.length) await run(queue.pop());
	};
	await Promise.all(Array.from({ length: Math.min(queue.length, limit) }, take));
}
async function readFiles(entries, report, readHistory, { chooseReaders = readerCount, onFile, progress } = {}) {
	const jobs = [...entries].map(([path, meta], index) => ({
		path,
		...meta,
		index
	}));
	const results = new Array(jobs.length);
	const retry = [];
	const queue = [];
	const total = jobs.length;
	let done = 0;
	progress?.(0, total);
	let weight = 0;
	await drain(jobs, 12, async (job) => {
		try {
			await describe(job);
			weight += job.weight;
			queue.push(job);
		} catch {
			retry.push(job);
		}
	});
	function finish(job, result) {
		if (!result) report.unreadable++;
		else {
			results[job.index] = result;
			if (onFile) for (const file of result.files) onFile(file);
		}
		done++;
		progress?.(done, total);
	}
	function accept(job, result) {
		if (result) finish(job, result);
		else retry.push(job);
	}
	const count = chooseReaders(queue.length, weight);
	const workers = [];
	if (count) {
		queue.sort((a, b) => a.weight - b.weight);
		for (let i = 0; i < count; i++) try {
			workers.push(startReader(queue, accept));
		} catch {
			break;
		}
	}
	async function readLogs() {
		await Promise.all(workers);
		await drain(queue, 3, async (job) => accept(job, await read(job)));
	}
	await Promise.all([readLogs(), readHistory()]);
	if (retry.length) {
		await setTimeout(350);
		await drain(retry, 3, async (job) => {
			try {
				await describe(job);
			} catch {
				return finish(job, null);
			}
			finish(job, await read(job));
		});
	}
	const links = /* @__PURE__ */ new Map();
	for (const result of results) {
		if (!result) continue;
		report.files.push(...result.files);
		for (const [file, link] of result.links) links.set(file, link);
	}
	linkCodexSpawns(links);
}
// server/scanner.mjs
async function scan({ expected, locations = [] } = {}, sink) {
	const id = await readFile$1(join$1(state, "environment-id"), "utf8").then((s) => s.trim()).catch(() => null);
	if (expected !== void 0 && expected !== id) throw Error("Environment mismatch");
	const report = {
		format: 5,
		id,
		files: [],
		unchanged: [],
		activity: null,
		actions: null,
		readAt: (/* @__PURE__ */ new Date()).toISOString()
	};
	const database = join$1(state, "statev2.sqlite");
	const history = startHistory(database);
	const { entries, unreadable, legacy, cascadeArchives, locationStatus } = await inventory(locations);
	if (locations.length) report.locationStatus = locationStatus;
	report.cascadeArchives = cascadeArchives;
	report.unreadable = unreadable;
	report.legacy = legacy;
	await readFiles(entries, report, async () => {
		const rows = await history;
		if (rows) Object.assign(report, rows);
		else readT3(report, database);
	}, sink);
	return report;
}
async function sendScan(options, notify, output = process.stdout) {
	const stream = createZstdCompress({ params: { [constants.ZSTD_c_compressionLevel]: 1 } });
	const sending = pipeline(stream.setEncoding("base64"), output, { end: false });
	async function encode() {
		let index = 0;
		stream.write("[");
		let last = 0;
		const report = await scan(options, {
			progress(done, total) {
				if (!notify || total < 2) return;
				const now = performance.now();
				if (done && done !== total && now - last < 300) return;
				last = now;
				notify(done, total);
			},
			onFile(file) {
				if (file.events.length < 32) return;
				stream.write(JSON.stringify(file.events) + ",");
				file.events = index++;
			}
		});
		stream.end(JSON.stringify(report) + "]");
	}
	try {
		await Promise.all([encode(), sending]);
	} finally {
		stream.destroy();
	}
}
async function printScan(options) {
	const snapshot = await scan(options);
	const data = gzipSync(JSON.stringify(snapshot), { level: 2 }).toString("base64") + "\n";
	if (process.argv.includes("--save")) {
		await writeFile("agent-wrapped.awr", data, {
			mode: 384,
			flag: "wx"
		});
		console.log("Saved agent-wrapped.awr");
	} else process.stdout.write(data);
}
if (isMainThread && process.argv[1] && process.argv[1] !== "-" && import.meta.url === pathToFileURL(process.argv[1]).href) await printScan();
export { claude, codex, codexTokens, format, printScan, scan, sendScan };
