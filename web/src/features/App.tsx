import { useEffect, useRef } from 'react';
import type { PlantClient } from '../data/plantClient';
import { DEFAULT_FILTERS, formatRoute, route as routeSignal, type Route } from '../lib/route';
import { setTheme, theme as themeSignal } from '../lib/theme';
import { useSignal } from '../lib/useSignal';
import { Toasts } from '../ui/toasts';
import { EventsPage } from './EventsPage';
import { FloorPage } from './FloorPage';
import { MachinePage } from './MachinePage';
import { PerfMeter } from './PerfMeter';
import { usePlant, type Plant } from './usePlant';

export function App() {
  const plant = usePlant();
  const route = useSignal(routeSignal);
  const main = useRef<HTMLElement>(null);
  const place = route.page === 'machine' ? `machine/${route.id}` : route.page;
  const previous = useRef(place);

  useEffect(() => {
    const name = plant.client && route.page === 'machine' ? plant.client.machineName(route.id) : null;
    document.title = `${name ?? (route.page === 'events' ? 'Event log' : 'Floor')} | LineView`;
    // Only on a page change: move focus so keyboard and screen reader users land on the new page.
    if (previous.current === place) return;
    previous.current = place;
    main.current?.focus({ preventScroll: true });
    scrollTo(0, 0);
  }, [place, route, plant.client]);

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), main.current?.focus())}>
        Skip to content
      </a>
      <Header plant={plant} route={route} />
      <main ref={main} id="main" tabIndex={-1}>
        {plant.client ? (
          <>
            <HistoryProblem client={plant.client} />
            <Page client={plant.client} route={route} />
          </>
        ) : plant.error ? (
          <div className="problem" role="alert">
            <h1>The plant data didn't load</h1>
            <p>{plant.error}</p>
            <button type="button" className="button" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        ) : (
          <p className="loading" role="status">
            Loading the plant
          </p>
        )}
      </main>
      {plant.client && <PerfMeter client={plant.client} />}
      <Toasts />
    </>
  );
}

function HistoryProblem({ client }: { client: PlantClient }) {
  const error = useSignal(client.historyError);
  return error && <p role="alert">Live data is on, but the last 30 minutes didn't load. {error}. Reload to try again.</p>;
}

function Page({ client, route }: { client: PlantClient; route: Route }) {
  // Keys reset page state when the data source is swapped.
  if (route.page === 'machine') return <MachinePage key={`${client.kind}-${route.id}`} client={client} route={route} />;
  if (route.page === 'events') return <EventsPage key={client.kind} client={client} route={route} />;
  return <FloorPage key={client.kind} client={client} range={route.range} />;
}

function Header({ plant, route }: { plant: Plant; route: Route }) {
  const theme = useSignal(themeSignal);
  const link = (to: Route, label: string) => (
    <a href={formatRoute(to)} aria-current={route.page === to.page ? 'page' : undefined}>
      {label}
    </a>
  );
  return (
    <header>
      <a className="brand" href="#/">
        LineView
      </a>
      <nav aria-label="Main">
        {link({ page: 'floor', range: 15 }, 'Floor')}
        {link({ page: 'events', ...DEFAULT_FILTERS }, 'Event log')}
      </nav>
      <div className="header-end">
        {plant.serverReady ? (
          <button type="button" className="button" onClick={plant.connect}>
            Server is awake. Connect
          </button>
        ) : (
          plant.client && <Connection client={plant.client} />
        )}
        <button type="button" className="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
    </header>
  );
}

function Connection({ client }: { client: PlantClient }) {
  const status = useSignal(client.status);
  const text =
    client.kind === 'demo'
      ? 'Simulated in your browser'
      : status === 'live'
        ? 'Live from server'
        : status === 'connecting'
          ? 'Connecting'
          : 'Connection lost, retrying';
  return (
    <p className="connection" role="status" data-status={status}>
      {text}
    </p>
  );
}
