// Command server simulates a carton plant and serves its live data to the LineView console.
package main

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

const logSize = 100_000

func main() {
	if err := run(); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var store Store = newMemoryStore()
	if url := os.Getenv("DATABASE_URL"); url != "" {
		pg, err := openPostgres(ctx, url)
		if err != nil {
			return err
		}
		defer pg.db.Close()
		store = pg
	}
	app, err := newApp(ctx, store, uint64(time.Now().UnixNano()), time.Now(), logSize)
	if err != nil {
		return err
	}
	go app.Run(ctx)

	origins := strings.FieldsFunc(os.Getenv("ALLOWED_ORIGINS"), func(c rune) bool { return c == ',' || c == ' ' })
	server := &http.Server{
		Addr:              ":" + cmp.Or(os.Getenv("PORT"), "8080"),
		Handler:           app.Handler(os.Getenv("STATIC_DIR"), origins),
		ReadHeaderTimeout: 5 * time.Second,
		// Ends open streams when the process is told to stop, so Shutdown doesn't wait on them.
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("listening", "addr", server.Addr, "postgres", os.Getenv("DATABASE_URL") != "")

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdown); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	return nil
}
