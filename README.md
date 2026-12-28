# ![Agent Wrapped](docs/banner.png)

Find your most-used coding agent, longest streak and busiest hour. Agent Wrapped turns a calendar year of session history into an interactive recap and a shareable card.

The app runs locally on macOS, Windows and Linux. It reads agent logs directly, including sessions outside T3 Code. You can combine computers through T3 Code links, Tailscale or offline imports.

**Unofficial project.** Agent Wrapped is independent of T3 Code, OpenAI, Anthropic and the other providers. [Credits and product marks](docs/credits.md)

## Run it

Install [Node.js](https://nodejs.org/) 22.16 or newer.

**From source**, run these commands in the project folder.

```sh
npm ci
npm start
```

**From the portable ZIP**, extract the folder and open the launcher for your operating system. You can also run `node server/index.js --open` in the extracted folder. The ZIP includes the built app and scanner.

Open [Agent Wrapped](http://127.0.0.1:4317). Keep the terminal open while you use the site. Press Ctrl+C to stop it. If the port is busy, set `PORT` before starting.

## Make a recap

1. Click the year sticker to choose a calendar year and time zone.
2. Open **All environments** to choose computers. Remote scans need SSH access. You can also [import an offline scan](docs/guide.md#pick-a-year-and-your-computers).
3. Open **Agents** to explore a single agent. If one is missing, [add session files or enter a session by hand](docs/guide.md#add-a-missing-agent).
4. Select **Play my recap**. Use the arrows or swipe to change chapters. Choose **Save card** in the last chapter to download a PNG.

[User guide](docs/guide.md) · [Supported agents and counting rules](docs/sources.md)

## Privacy

The server listens on the local computer. The scanner returns counts, timestamps, model names and opaque identifiers. Prompts and replies stay on the computer that recorded them.

The app stores scans, paths you add and manual entries in `~/.agent-wrapped/sessions`. Keep `.awr` files private. The [privacy guide](docs/guide.md#privacy) explains what gets saved and how to clear it.

## Development

Run `npm ci` first. The React interface lives in `src/`. The local API and scanner live in `server/`, with log readers in `server/readers/`.

| Command           | Purpose                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------ |
| `npm run dev`     | Run Vite and the local API. Restart after editing the scanner.                             |
| `npm test`        | Test the readers, calendar and counting rules.                                             |
| `npm run check`   | Check formatting, run unit tests, build the ZIP and test it in a temporary home directory. |
| `npm run test:ui` | Test the interface with synthetic histories and an empty account.                          |
| `npm run package` | Build `release/Agent-Wrapped.zip` for all three platforms.                                 |
| `npm run banner`  | Render the README banner from the mascot and bundled font using Playwright Chromium.       |

Run `npx playwright install chromium` for the UI tests or to rebuild the banner. To run the tests in WebKit or Firefox, install the corresponding Playwright browser and set `AW_BROWSER` to `webkit` or `firefox`.

Keep personal cards, recordings and local data in the ignored `exports/` folder. Use synthetic examples in tests.
