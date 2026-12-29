# Session sources and counting rules

## What counts

The scanner runs on each selected computer. It looks for dated records inside the session files, including sessions that ran outside T3 Code. It ignores filesystem modification dates when deciding which year an entry belongs to. An app, configuration directory or installed plugin by itself adds nothing.

For large histories, the companion, local app and offline scanner read up to six session files at once, starting with the largest archives. Each computer sets its own limit based on its CPU, memory and history size. On machines with enough resources, the scanner can read a large T3 database while it looks for session files.

The file count shows how many files the scanner has finished, including any it couldn’t read after a second try. A large archive can take longer than hundreds of small files. During a remote scan, the device sends batches of usage records back to your computer over SSH while it reads the next files. The scanner keeps no cache between scans.

An agent is the app that ran a session. The model is what answered a request. For example, a GLM request in OpenCode appears under OpenCode in **Agents** and GLM in **Models**. The GLM Agent has its own reader too.

- A session counts once for each calendar year in which the scanner finds activity. A dated reply or chat summary can establish an active day even when the app saved no token counts. These entries can extend a streak. A dash in a token ranking means no recorded count. Older VS Code chats can have dated session endpoints with no per-message timestamps. Only their dated endpoints count. Undated entries stay off the calendar.
- The total includes new input, cache reads, cache writes and output. Each reader follows its log format. For example, Codex includes cached tokens in its input and reasoning in its output. The scanner uses the last request count when a running total disagrees. If the input and output add up but the cache split is impossible, the input appears under **Input (cache unknown)**.
- Stable request and session IDs take priority when merging exports and machine scans. Logs without stable request IDs use the available timestamp and session metadata. Copilot can give its JSONL stream and SQLite mirror different request IDs. The scanner pairs matching session, model and token counts within two seconds, one call at a time. A shutdown summary only fills in for missing calls. Copilot’s detail page separates its CLI and VS Code totals.
- The scanner uses recorded T3 turn usage when it cannot find token counts for the linked native session. It ignores daily T3 token rollups and context-window sizes. For unlinked turns it skips the fallback when that provider already has direct token records. Missing logs, incomplete histories and unlinked sessions can leave gaps. Use your provider’s billing page for charges.
- **Activity** counts human messages, threads and completed actions in T3 Code. Scheduled messages, replies from agents and imported messages without a T3 run are excluded. File edits count operations. For a single agent or a computer with no T3 activity, you’ll see the busiest weekdays instead. If the whole selection lacks token counts, the clock uses the first recorded activity of each session that year.

## Agent time and handoffs

The scanner uses recorded turn boundaries or an end time with a duration. T3 Code, Codex, Claude Code, GitHub Copilot, OpenCode, Kilo, Grok and custom exports can supply timing data. Coverage varies by log format and version. A gap between two messages tells us nothing about how long the agent ran.

- **Concurrency** counts distinct sessions with a turn open at the same instant, across all selected computers. Two sessions of the same app count separately. The timeline combines overlapping turns in one session. A turn ending exactly when another starts adds no overlap. Turns can include time waiting for tools or approval.
- **Agent-hours** adds the time for each session. Two agents running together for 30 minutes add one agent-hour and 30 minutes of elapsed time. Turns over three hours can include a computer left asleep. They appear in the overlap chart and stay out of the hour totals. The scanner checks the original duration before clipping to the selected year. It splits overnight work at local midnight and accounts for daylight saving changes.
- **Handoffs** counts tasks sent between different models. T3 records link each subagent to its parent run. The scanner uses the executed model when available, otherwise the assigned model. Completed, interrupted, failed and cancelled tasks count as assignments. Only successful completions contribute to the completed count. Unfinished tasks and switches within a conversation don’t count.
- A native **Codex** handoff needs a child session with an explicit parent link, a single timed parent turn at the moment of delegation and a model for both turns. The first closed child turn supplies the outcome. A matching T3 native task counts once. A custom export can also identify a handoff. The date comes from the task’s end, or the request timestamp for an export without an end time. Filtering by agent uses the sending app.

The title uses your own recap. For example, eight or more simultaneous sessions earn **Air Traffic Controller**. No comparison with other users is required.

## Where the scanner looks

The app checks 36 local history sources. Some only supply dates. For a client marked **T3 Code only**, the app can read saved T3 turns and any usage the client passed to T3. The catalog also has a catch-all for other ACP clients. A custom T3 provider label is resolved using its registry ID when available.

| App                                       | Local history                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Copilot                            | `.copilot/session-state` events, CLI SQLite store, desktop session totals and local telemetry exports. VS Code and Insiders chat sessions include both JSON and JSONL edit history. |
| VS Code                                   | Chat requests with a different, explicit model provider.                                                                                                                            |
| Codex                                     | Active and archived sessions, Zstandard archives and T3 response samples. Repeated counters and forked history are reconciled against the request ledger.                           |
| Claude Code                               | Project logs, alternate profiles, subagents and advisor calls.                                                                                                                      |
| Cursor                                    | CLI chat databases, desktop conversation records, dated transcripts and T3’s saved account usage records.                                                                           |
| Grok Bot and Grok Build                   | Grok Bot’s local desktop message index. Grok Build’s per-call logs, turn updates and agent-host summaries, in that order.                                                           |
| Muse Code                                 | Model completions and automated reviews in session event logs.                                                                                                                      |
| Pi, Oh My Pi, Kimchi and OpenClaw         | Session messages, compactions and supported subagent files. Includes legacy Clawdbot folders.                                                                                       |
| OpenCode and Kilo Code                    | SQLite message stores and legacy assistant records. Kilo also has an editor reader.                                                                                                 |
| Amp                                       | Thread usage ledgers, local message history and saved thread exports.                                                                                                               |
| DeepSeek Harness, Kimi Code and GLM Agent | DSH session generations and compressed logs, Kimi CLI and Kimi Code wire events, GLM Agent saved sessions.                                                                          |
| Gemini CLI and Qwen Code                  | Saved chat sessions under Gemini temporary folders and Qwen projects.                                                                                                               |
| Antigravity                               | SQLite generation metadata under Gemini and T3 profiles, dated CLI history and IDE trajectory summaries. Legacy .pb files are skipped.                                              |
| Windsurf and Zed Agent                    | Dated Cascade index entries and built-in Zed threads. Unindexed .pb archives do not supply a date or a token count.                                                                 |
| Cline and Roo Code                        | Editor task history and Cline CLI records.                                                                                                                                          |
| Kiro, Factory Droid and Mistral Vibe      | Session histories, saved usage records and session totals when available.                                                                                                           |
| Hermes and Goose                          | Session databases and model or request usage ledgers.                                                                                                                               |
| Auggie CLI, Junie and Devin               | Augment exchanges, Junie response metadata and Devin CLI node logs.                                                                                                                 |
| Qoder CLI, CodeBuddy Code and fx          | Project logs, fx model calls and saved usage snapshots.                                                                                                                             |

Some clients only store a cumulative total. The scanner uses the saved session or summary timestamp in those cases. **Scan details** reports this, along with skipped files, undated entries, and incomplete or inconsistent records. Usage can be incomplete for clients with cloud-only history or for older and newer log formats.

The scanner checks standard user folders and respects settings including CODEX_HOME, CLAUDE_CONFIG_DIR, COPILOT_HOME, T3CODE_HOME, XDG_DATA_HOME, CURSOR_CONFIG_DIR, PI_CODING_AGENT_DIR, OMP_AGENT_DIR, DSH_HOME, ACP_GLM_SESSION_DIR and OPENCODE_DB. Remote shells need access to the same settings if you keep history elsewhere.

## References

The readers use the installed T3 Code build and these references.

- [T3 Code’s ACP documentation](https://github.com/pingdotgg/t3code/blob/main/docs/user/providers-acp.md)
- [GitHub Copilot usage events](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/usage-and-billing)
- [ACP registry](https://agentclientprotocol.com/get-started/registry)
- [Tokscale’s format readers](https://github.com/junhoyeo/tokscale/tree/main/crates/tokscale-core/src/sessions)
- [Antigravity’s editor index schema](https://github.com/ag-donald/Antigravity-Database-Manager/blob/main/docs/schema.proto)

[Add a missing agent](guide.md#add-a-missing-agent) · [Back to the README](../README.md)
