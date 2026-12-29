# ![Agent Wrapped](docs/banner.png)

How many agents did you have running at once? Agent Wrapped turns a calendar year of coding sessions into an interactive recap. Zoom in on your busiest moment, see which models passed work to each other and find out how many agent-hours fit into a day.

**[Open Agent Wrapped](https://mihir-s-05.github.io/agent-wrapped/)** · [Download the local app](https://mihir-s-05.github.io/agent-wrapped/Agent-Wrapped.zip)

Choose **Make my recap → Find my agents** to scan this computer for [supported agents](docs/sources.md), including Claude Code, Codex, GitHub Copilot and Cursor. You can also choose files in the browser or try **Play demo**.

The last two chapters give you a title based on your own activity and a card you can save in light or dark mode. The timeline, agent-hours and handoffs appear when your logs support them. If you have an older `.awr` file, rescan with the latest companion or scanner for the new details.

**Use T3 Code?** The companion lists all the environments linked to this computer. Pick the ones you want to scan over SSH. Each scan checks the agents’ own session folders, including sessions you started outside T3. You can also pick Tailscale computers. A single computer needs no T3 account.

**Unofficial project.** Agent Wrapped is independent of T3 Code, OpenAI, Anthropic and the other providers. [Credits and product marks](docs/credits.md)

## Use the website

1. [Open the site](https://mihir-s-05.github.io/agent-wrapped/) and choose **Make my recap → Find my agents**. Check the calendar year and time zone.
2. Download [companion.mjs](https://mihir-s-05.github.io/agent-wrapped/companion.mjs) and run `node companion.mjs` from the download folder. It works on macOS, Windows and Linux with [Node.js](https://nodejs.org/) 22.16 or newer. Skip this step if the latest local app is running.
3. Click **Open companion**. Choose **Scan this computer** or **Find linked devices**. Remote scans need SSH access and Node.js on each computer.
4. Review the results and choose **Send to recap**. Click **Play my recap** in the original tab. Choose **Save card** on the last chapter for a PNG.

**Without the companion**, use **Choose files** or **Open folder** in the browser. You can combine [offline scans](docs/guide.md#open-an-offline-scan), open logs from different agents, or use **Add agent** for a missing session.

[Connection help and file locations](docs/guide.md#use-the-website)

## Run the local app

Install [Node.js](https://nodejs.org/) 22.16 or newer.

**From source**, run these commands in the project folder.

```sh
npm ci
npm start
```

**From the portable ZIP**, extract the folder and open the launcher for your operating system. You can also run `node server/index.js --open` in the extracted folder. The ZIP includes the built app and scanner.

Open [Agent Wrapped](http://127.0.0.1:4317). Keep the terminal open while you use the site. Press Ctrl+C to stop it. If the port is busy, set `PORT` before starting.

### Make a local recap

1. Click the year sticker to choose a calendar year and time zone.
2. Open **All environments** to choose computers. Remote scans need SSH access. You can also [import an offline scan](docs/guide.md#pick-a-year-and-your-computers).
3. Open **Agents** to explore a single agent. If one is missing, [add session files or enter a session by hand](docs/guide.md#add-a-missing-agent).
4. Select **Play my recap**. Use the arrows or swipe to change chapters. Choose **Save card** in the last chapter to download a PNG.

[User guide](docs/guide.md) · [Supported agents and counting rules](docs/sources.md)

## Privacy

The website builds your recap in the browser. GitHub serves the page and downloads. It receives no session logs or usage data. Use **Files → Clear all** or reload to start over.

The companion sends a copy of the usage data to the original tab only when you choose **Send to recap**. By default it includes just the selected calendar year. Machine names, paths and T3 credentials stay out of the recap. Press Ctrl+C to stop the companion.

The local app keeps your recap in the open tab. **Environments → Clear recap** discards the results, imports, added paths and manual entries. Closing the tab does the same. Reloading starts a fresh scan with your device’s time zone.

Remote scans use SSH. Prompts and replies stay on the computer that recorded them. Files you explicitly export with **Save card** or `node scanner.mjs --save` remain on disk. The [privacy guide](docs/guide.md#privacy) covers older versions and their local cache.

## Development

Run `npm ci` first. The React interface lives in `src/`. The local API and scanner live in `server/`, with log readers in `server/readers/`.

| Command                | Purpose                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`          | Run Vite and the local API. Restart after editing the scanner.                             |
| `npm test`             | Test the readers, calendar and counting rules.                                             |
| `npm run check`        | Check formatting, run unit tests, build the ZIP and test it in a temporary home directory. |
| `npm run test:ui`      | Test the interface with synthetic histories and an empty account.                          |
| `npm run package`      | Build `release/Agent-Wrapped.zip` for all three platforms.                                 |
| `npm run build:pages`  | Build the website in `site/` with the companion, offline scanner and ZIP.                  |
| `npm run test:pages`   | Test the companion on a separate origin, then run the file and recap tests offline.        |
| `npm run deploy:pages` | Build the website and push just its public files to the `gh-pages` branch of `origin`.     |
| `npm run banner`       | Render the README banner from the mascot and bundled font using Playwright Chromium.       |

Run `npx playwright install chromium` for the UI tests or to rebuild the banner. To run the tests in WebKit or Firefox, install the corresponding Playwright browser and set `AW_BROWSER` to `webkit` or `firefox`.

To publish a fork, set `homepage` in `package.json` to your HTTPS site URL. The companion accepts requests from that origin alone. For local testing, set `AW_SITE_URL` to the URL of a loopback site when starting the companion.

Run `npm run deploy:pages` and choose **Settings → Pages → Deploy from a branch → `gh-pages` → `/ (root)`** on GitHub. Run the command again to publish updates. The build uses relative URLs, so it also works under a different repository name.

Keep personal cards, recordings and local data in the ignored `exports/` folder. Use synthetic examples in tests.
