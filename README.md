# LineView

A live monitoring console for a (simulated) carton plant: 24 machines, linked charts, and a 100,000-row event log. React and TypeScript on the front, Go and Postgres behind it.

**[Live demo](https://bakshish123.github.io/lineview/)** | **[Component library](https://bakshish123.github.io/lineview/storybook/)**

![Floor view: one strip per machine on a shared time axis](docs/floor.png)

The charts, data grid, combobox and dialog are written from scratch, with no UI kit or charting library. The only runtime dependencies are React and a font.

## What to try

- Move the pointer across the floor view. Every strip and the axis follow the same instant.
- Open a machine and drag across a chart to zoom. All three charts zoom together, and the link updates, so you can share it.
- Do that again without a mouse: Tab to a chart, then arrow keys, `+`, `-`, `Escape`.
- Open the event log, press `Ctrl+End`, and you're at row 100,000.
- Press `Shift+P` to see what drawing costs on your own machine.

## How it stays fast

| Problem | Approach |
| --- | --- |
| Data arrives 4 times a second for 72 series | Live data lives outside React in typed-array ring buffers. Canvases read them directly; React re-renders once a second for the text. |
| Ring buffers wrap, which complicates every scan | Each sample is written twice, at `i` and `i + capacity`. The visible window is always one contiguous slice ([`telemetryBuffer.ts`](web/src/data/telemetryBuffer.ts)). |
| 9,000 samples on a 900 px chart | Largest-Triangle-Three-Buckets downsampling keeps the peaks that skipping samples would lose ([`lttb.ts`](web/src/charts/lttb.ts)). |
| 25 canvases redrawing at different moments | One shared `requestAnimationFrame` loop batches invalidations, and off-screen canvases are skipped ([`frame.ts`](web/src/lib/frame.ts)). |
| 30 minutes of history is 130,000 numbers | The server sends a binary layout the browser can view as typed arrays, with no parsing ([`snapshot.ts`](web/src/data/snapshot.ts)). |
| 100,000 events | The grid keeps about 50 rows in the DOM and fetches blocks of 100, cancelling requests you scroll past ([`DataGrid.tsx`](web/src/ui/DataGrid.tsx)). |

Measured on a 2-core Linux VM without a GPU, Chrome, 1440 px wide, 30-minute range:

| | |
| --- | --- |
| Drawing all 25 canvases (135,000 points held) | 2.4 ms median, 3.3 ms 95th percentile |
| Scrolling the 100,000-row grid | 16.7 ms median frame, 20.7 ms 95th percentile |
| Lighthouse, desktop | 99 performance, 100 accessibility |
| Lighthouse, simulated slow phone | 81 performance, 100 accessibility |

## Accessibility

- State is never color alone: each has its own swatch shape, a word, and faults are hatched in the charts.
- A canvas is invisible to a screen reader, so each chart is also a slider over time. Arrow keys announce "14:03:10, 9,912 sheets/h".
- The grid follows the ARIA grid pattern. It keeps the active row in the DOM even when it's scrolled away, so `aria-activedescendant` always resolves.
- Every page is scanned with axe in both themes, on desktop and phone, in CI.

## Architecture

```
web/src
  data/       ring buffer, wire format, the two data sources, the live client
  charts/     canvas charts, downsampling, shared drawing code
  ui/         combobox, data grid, dialog, segmented control (with stories)
  features/   pages
server/       Go: simulator, event log (Postgres or memory), SSE hub, HTTP API
```

The UI depends on one interface, [`DataSource`](web/src/data/types.ts), with two implementations: the Go server, and a simulation running in a Web Worker. Free hosting puts idle servers to sleep, so the public demo starts on the worker at once and offers to switch when the server wakes.

### Decisions worth explaining

**Server-Sent Events, not WebSockets.** Data only flows one way. `EventSource` reconnects by itself and sends `Last-Event-ID`, so the server can replay exactly the log events a client missed.

**Slow clients are dropped, not buffered.** `Broadcast` never blocks. A client 64 messages behind is disconnected and recovers through the same replay path.

**Queries are pinned.** The log grows while you read it, so each query carries the newest id it may include. Rows never shift under you; a button offers the newer ones.

**Acknowledging is optimistic, with one winner.** The fault disappears at once and comes back with a reason if someone else got there first. The race is settled inside a single conditional `UPDATE`, and a test fires 20 at the same time.

### Known limits

- Deep pages use `OFFSET`, which is fine at 100,000 rows. At tens of millions I'd switch to keyset pagination and give up jumping to an arbitrary row.
- The simulator runs inside the server process, so this runs as one instance. Several instances would need shared fan-out, such as Postgres `LISTEN/NOTIFY`.
- There are no accounts. Anyone can acknowledge a fault under any name.

## Run it

With Docker, including Postgres:

```sh
docker compose up --build   # http://localhost:8080
```

For development, in two terminals:

```sh
cd server && go run .
cd web && npm install && npm run dev
```

The server uses memory unless `DATABASE_URL` is set. Without the server, the page falls back to the in-browser simulation.

## Tests

```sh
cd server && go test -race ./...           # add TEST_DATABASE_URL to include Postgres
cd web && npm test                         # units and components
cd web && npm run build && npm run e2e     # add SERVER_BIN to include the Go server
```

The store tests run the same cases against memory and Postgres, and the browser tests run against both data sources, so the pairs can't drift apart.

The plant, its machines and its fault codes are invented. No real production data is used.
