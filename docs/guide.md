# Using Agent Wrapped

## Use the website

[Open Agent Wrapped](https://mihir-s-05.github.io/agent-wrapped/) in a recent browser. **Play demo** uses fictional sessions. **Exit demo** returns to the start.

### Find your agents automatically

1. Select **Make my recap → Find my agents**. Check the year and time zone. The default is the current calendar year on your device.
2. Download [companion.mjs](https://mihir-s-05.github.io/agent-wrapped/companion.mjs). In a terminal in the download folder, run `node companion.mjs`. Keep the terminal open. The companion needs [Node.js](https://nodejs.org/) 22.16 or newer. If you already have the latest local app running, you can use it instead.
3. Go back to the website and click **Open companion**. Only **This computer** starts checked. Choose **Scan this computer** to find supported agents without a T3 account.
4. To include more computers, select **Find linked devices** before scanning. **Select all linked** checks the T3 Code environments with an available SSH route. You can select other Tailscale devices separately. Each computer needs Node.js and SSH access with a verified host key. The scanner checks native agent histories on every selected computer.
5. Review the agents and counts by computer. The website receives results only when you select **Send to recap**. Devices with errors are skipped. The recap uses labels such as **Remote device 1**. Press Ctrl+C in the terminal when you finish.

The companion uses the T3 links you already have on this computer. It never asks for a T3 login. If a device appears without a route, choose an alias under **SSH settings**, or [make an offline scan](#open-an-offline-scan). T3 access on its own doesn’t let the scanner read the other computer’s logs.

If no window opens, allow pop-ups for the site. If the companion can’t connect, check its terminal. The default port is 4317. To use a different one, set `PORT` before starting the companion and change **Port** on the website to match. Both windows must be in the same browser on the computer running the companion.

The default scan includes the selected year in your time zone. Check **Include other calendar years** to switch years or time zones later without rescanning. A new scan replaces the previous device scans. Files and manual entries remain in the tab.

### Choose files yourself

Choose **Make my recap** to open files or a session folder. Your browser may call this an upload. Agent Wrapped reads the files in the tab and makes no network requests with their contents. Reloading the page clears the recap, including manual entries.

The folders below are inside your home folder. Press **Command + Shift + .** in the macOS file picker to show hidden folders. On Windows and Linux, turn on hidden files in the picker.

| Agent              | Location                                         |
| ------------------ | ------------------------------------------------ |
| Codex              | `.codex/sessions` and `.codex/archived_sessions` |
| Claude Code        | `.claude/projects`                               |
| GitHub Copilot CLI | `.copilot/session-state`                         |
| T3 Code            | `.t3/userdata/statev2.sqlite`                    |

**Files** lets you add more sources and switch them on or off. The Sources chapter groups files opened together. One computer can contribute several groups. The app matches duplicate requests across groups before counting tokens.

For a log the site doesn’t recognize, use **Add agent**, choose the agent and select the file format. For custom JSON, see [Add a missing agent](#add-a-missing-agent) below. Choose only session folders. A raw database may miss recent writes or custom T3 client names. For a running app, a database over 256 MB or a large history, use a scan instead.

### Open an offline scan

1. In **Files → Scan a computer offline**, download [scanner.mjs](https://mihir-s-05.github.io/agent-wrapped/scanner.mjs).
2. On each computer with session logs, run `node scanner.mjs --save` in the download folder with Node.js 22.16 or newer. The scanner writes `agent-wrapped.awr` there. Move or rename an older export first.
3. Open the `.awr` files together on the website. Keep them private. They contain timestamps, turn durations, model names, counts, task outcomes and hashed IDs.

You can also open these files in the [local app](https://mihir-s-05.github.io/agent-wrapped/Agent-Wrapped.zip).

## Pick a year and your computers

- Click the year sticker or the date in the footer. Dates start at midnight on January 1 in the selected time zone and end just before the next January 1. The default is your browser’s time zone. Changing the zone recalculates the entire recap, including your streak, from individual timestamps.
- In the local app, **All environments** opens the machine picker. It lists the local machine and your T3 Code links. The app uses `t3 environment list --json` or read-only link metadata from the T3 database. On a Tailscale network it matches linked environment names to computers and SSH aliases. It verifies the T3 environment ID before scanning a matched host. Use **Scan details** to change the SSH host or OS.
- **Tailscale** lists computers even if they have no T3 link. The app uses the installed Tailscale CLI. Set `AW_TAILSCALE_BIN` to its path if the app can’t find it. For WSL, configure a distinct SSH alias with the correct port in your SSH config. The SSH user needs access to the session folders and a recent Node.js on that machine. The scanner uses existing SSH keys and verified host keys, with no password prompts. T3’s authorization to read threads does not grant SSH access.
- **Import** works without SSH. Download the scanner from the site, copy it to the computer and run `node scanner.mjs --save`. Import the resulting `agent-wrapped.awr` file on the first computer. The scanner will not overwrite a previous export. Keep this file private. The tab reads the import in memory. Reloading discards it.
- **Refresh all** rereads the logs, including folders you added in this tab. Large compressed archives can take a couple of minutes. You can play with any subset of available computers while another machine loads.

## Add a missing agent

Open **Agents** and search by name. The search includes apps with no recorded sessions. Pick one and choose **Add sessions**. For a tool outside the catalog, choose **Add agent → Other agent** or click **Add** beside an empty search result.

- **Session files** reads a single file or a folder. Choose the agent’s own format or a JSON usage export. In the local app, **Browse** lists folders and candidate filenames under your home directory. For another drive, paste a full path. For a linked computer, pick it first and enter its path. A leading `~/` refers to the home directory on the selected computer.
- **Enter by hand** adds one session in the recap’s time zone. Model and token count are optional. If the clock moved back that day, choose which occurrence of the time you meant. If you later import that session’s log, remove the manual entry to avoid counting it twice.
- **Added by you** lists your entries on the agent’s detail page. Use the trash icon and confirm **Remove** to take one out of the recap. Your original files stay untouched. If a scan only found sessions in a different year, click **Show** next to that year.

For a custom agent, use a JSON array or a JSONL file with one record per line. Include the UTC offset with each timestamp. Use the same `sessionId` for calls in a single conversation and a distinct `requestId` for each call.

```json
{
  "timestamp": "2025-11-15T22:30:00+01:00",
  "startedAt": "2025-11-15T22:29:40+01:00",
  "completedAt": "2025-11-15T22:30:00+01:00",
  "sessionId": "chat-1",
  "requestId": "call-1",
  "parentModel": "planner",
  "model": "example",
  "inputTokens": 120,
  "outputTokens": 40
}
```

You can use `totalTokens` in place of the input and output fields. With just a timestamp and session ID the session counts toward active days and streaks.

The timing and handoff fields are optional. Provide `startedAt` and `completedAt` together for a measured turn. Include `parentModel` only when it delegated the request to `model`. Each handoff needs a unique `requestId`. In this example the planner sent one task to the example model, which ran for 20 seconds.

## Play your recap

Click **Play my recap** to start. Each chapter stays up for ten seconds. Use the arrows, the progress bar or a swipe to jump ahead or go back. Press Space to pause or resume when focus is outside the controls. Opening a picker or switching tabs pauses the recap. The final card stays on screen until you choose **Replay** or return home.

- Open **Agents** at the top. **Your year** shows what the selected computers recorded. **Supported** lists the readers, including clients that need T3 Code. Search by app or model and open an entry to see which computers ran it. Choose **View recap** for that agent alone. Choose **Back to all agents** to clear the filter.
- On the record, switch between tokens and sessions. Tap the disc to go to the next agent. Try picking a month, clicking a calendar date or dragging the clock.
- **Concurrency** shows the first moment when the most sessions overlapped. Pick a bar or a session number for its duration. Use the magnifier to switch between the peak and the full turns.
- **Agent-hours** ranks days by total agent time. Choose a day to see how many sessions contributed. **Full year** also shows how much time passed if you count each overlap just once.
- **Handoffs** connects the model that sent each task to the one it selected. Choose a connection or use the menu to see a pair’s count and how many tasks finished successfully, where recorded.
- **Personality** gives you a title and the reason behind it. Your title can change when you pick a different year, time zone, computer or agent.
- **Keepsake** lets you preview a light or dark card. **Save card** downloads a 1440 × 1800 PNG. **Copy image** puts it on the clipboard in browsers that support image copying. The card shows the time zone and omits computer names, file paths and session IDs. To record the whole recap, check **Hide device names in the recap** in the environment picker.

The timing and handoff chapters need [specific records](sources.md#agent-time-and-handoffs). Older scans still open. Run the latest scanner or companion to pick up details missing from an old scan. When opening native Codex logs in the browser, select parent and child files together. **Play demo** lets you try all the chapters with sample data.

## Privacy

The local server listens on IPv4 loopback. The site bundles its fonts and logos. Reading T3 links and Tailscale status uses their installed clients. Remote collection sends the scanner over SSH and returns timestamps, opaque identifiers, model names, task outcomes and counts. It leaves session files alone and installs nothing remotely. The scanner uses T3 settings to look up the client ID for custom ACP instances. It does not export settings, credentials, prompts, replies, file contents or tool arguments.

The companion keeps results in memory. The two windows verify each other’s origin, then use a private browser channel. The companion sends the approved activity times, counts, agent and model names, task outcomes and hashed identifiers directly to the recap tab. The tab clears its data when you reload. GitHub receives no scan results.

The local app keeps each recap in its own tab. The server holds data only while answering a request. Imported scans and manual entries stay in the browser. **Environments → Clear recap → Clear now** discards the results, added paths, imports, manual entries and your device selections. Closing the tab has the same effect. Reloading starts a fresh scan with the current year and device time zone.

**Older versions** wrote files under `~/.agent-wrapped/sessions`. The current app ignores that folder. If you used an older version, stop it before removing its cache files. Those files may contain your only copy of manual entries and custom paths. The current app removes its old time zone and SSH preferences when you open it at the same local address in the same browser.

Cards and `.awr` scans you choose to export stay on disk until you delete them. Keep scan exports private.

[Supported agents and counting rules](sources.md) · [Back to the README](../README.md)
