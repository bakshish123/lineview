package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/lib/pq"
)

const schema = `
CREATE TABLE IF NOT EXISTS events (
	id         BIGSERIAL PRIMARY KEY,
	t          BIGINT   NOT NULL,
	machine_id TEXT     NOT NULL,
	severity   SMALLINT NOT NULL, -- index into severities, so sorting by it is meaningful
	code       TEXT     NOT NULL,
	message    TEXT     NOT NULL,
	ack_by     TEXT,
	ack_note   TEXT,
	ack_t      BIGINT
);
CREATE INDEX IF NOT EXISTS events_machine ON events (machine_id, id DESC);
CREATE INDEX IF NOT EXISTS events_severity ON events (severity, id DESC);
CREATE INDEX IF NOT EXISTS events_open_faults ON events (id DESC) WHERE severity = 2 AND ack_by IS NULL;
`

const eventColumns = `id, t, machine_id, severity, code, message, ack_by, ack_note, ack_t`

// PostgresStore keeps the log in Postgres so it survives restarts.
type PostgresStore struct{ db *sql.DB }

func openPostgres(ctx context.Context, url string) (*PostgresStore, error) {
	db, err := sql.Open("postgres", url)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	if _, err := db.ExecContext(ctx, schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("create schema: %w", err)
	}
	return &PostgresStore{db}, nil
}

func severityIndex(s string) int {
	for i, v := range severities {
		if v == s {
			return i
		}
	}
	return 0
}

type scanner interface{ Scan(...any) error }

func scanEvent(row scanner) (Event, error) {
	var e Event
	var severity int
	var by, note sql.NullString
	var ackT sql.NullInt64
	err := row.Scan(&e.ID, &e.T, &e.MachineID, &severity, &e.Code, &e.Message, &by, &note, &ackT)
	if err != nil {
		return e, err
	}
	e.Severity = severities[severity]
	if by.Valid {
		e.Ack = &Ack{By: by.String, Note: note.String, T: ackT.Int64}
	}
	return e, nil
}

func (s *PostgresStore) list(ctx context.Context, query string, args ...any) ([]Event, error) {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	events := []Event{}
	for rows.Next() {
		e, err := scanEvent(rows)
		if err != nil {
			return nil, err
		}
		events = append(events, e)
	}
	return events, rows.Err()
}

func (s *PostgresStore) Append(ctx context.Context, e Event) (Event, error) {
	err := s.db.QueryRowContext(ctx,
		`INSERT INTO events (t, machine_id, severity, code, message) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		e.T, e.MachineID, severityIndex(e.Severity), e.Code, e.Message).Scan(&e.ID)
	return e, err
}

func (s *PostgresStore) Seed(ctx context.Context, events []Event) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// Locked so two instances starting together don't both seed.
	if _, err := tx.ExecContext(ctx, `LOCK TABLE events IN EXCLUSIVE MODE`); err != nil {
		return err
	}
	var exists bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM events)`).Scan(&exists); err != nil || exists {
		return err
	}
	stmt, err := tx.PrepareContext(ctx, pq.CopyIn("events", "t", "machine_id", "severity", "code", "message", "ack_by", "ack_note", "ack_t"))
	if err != nil {
		return err
	}
	for _, e := range events {
		var by, note, ackT any
		if e.Ack != nil {
			by, note, ackT = e.Ack.By, e.Ack.Note, e.Ack.T
		}
		if _, err := stmt.ExecContext(ctx, e.T, e.MachineID, severityIndex(e.Severity), e.Code, e.Message, by, note, ackT); err != nil {
			return err
		}
	}
	if _, err := stmt.ExecContext(ctx); err != nil {
		return err
	}
	if err := stmt.Close(); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *PostgresStore) Query(ctx context.Context, q Query) (int, []Event, error) {
	var where []string
	var args []any
	arg := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	if q.MaxID > 0 {
		where = append(where, "id <= "+arg(q.MaxID))
	}
	if len(q.Machines) > 0 {
		where = append(where, "machine_id = ANY("+arg(pq.Array(q.Machines))+")")
	}
	if len(q.Severities) > 0 {
		indexes := make([]int64, len(q.Severities))
		for i, v := range q.Severities {
			indexes[i] = int64(severityIndex(v))
		}
		where = append(where, "severity = ANY("+arg(pq.Array(indexes))+")")
	}
	if q.Text != "" {
		escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q.Text)
		p := arg("%" + escaped + "%")
		where = append(where, "(message ILIKE "+p+" OR code ILIKE "+p+")")
	}
	filter := ""
	if len(where) > 0 {
		filter = " WHERE " + strings.Join(where, " AND ")
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT count(*) FROM events`+filter, args...).Scan(&total); err != nil {
		return 0, nil, err
	}
	direction := " DESC"
	if q.Asc {
		direction = " ASC"
	}
	order := map[string]string{
		"time":     "id" + direction,
		"machine":  "machine_id" + direction + ", id DESC",
		"severity": "severity" + direction + ", id DESC",
	}[q.Sort]
	rows, err := s.list(ctx, `SELECT `+eventColumns+` FROM events`+filter+
		` ORDER BY `+order+` LIMIT `+arg(q.Limit)+` OFFSET `+arg(q.Offset), args...)
	return total, rows, err
}

func (s *PostgresStore) Since(ctx context.Context, id int64, limit int) ([]Event, error) {
	return s.list(ctx, `SELECT * FROM (SELECT `+eventColumns+` FROM events WHERE id > $1 ORDER BY id DESC LIMIT $2) recent ORDER BY id`, id, limit)
}

func (s *PostgresStore) Acknowledge(ctx context.Context, id int64, ack Ack) (Event, error) {
	// The condition is in the UPDATE, so of two people clicking at once exactly one wins.
	e, err := scanEvent(s.db.QueryRowContext(ctx,
		`UPDATE events SET ack_by = $2, ack_note = $3, ack_t = $4
		 WHERE id = $1 AND severity = 2 AND ack_by IS NULL RETURNING `+eventColumns, id, ack.By, ack.Note, ack.T))
	if !errors.Is(err, sql.ErrNoRows) {
		return e, err
	}
	e, err = scanEvent(s.db.QueryRowContext(ctx, `SELECT `+eventColumns+` FROM events WHERE id = $1`, id))
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return Event{}, ErrNotFound
	case err != nil:
		return Event{}, err
	case e.Severity != severityFault:
		return Event{}, ErrNotFault
	}
	return Event{}, ErrAlreadyAcked
}

func (s *PostgresStore) OpenFaults(ctx context.Context, machineID string) ([]Event, error) {
	return s.list(ctx, `SELECT `+eventColumns+` FROM events
		WHERE severity = 2 AND ack_by IS NULL AND ($1 = '' OR machine_id = $1) ORDER BY id DESC`, machineID)
}

func (s *PostgresStore) LastID(ctx context.Context) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx, `SELECT coalesce(max(id), 0) FROM events`).Scan(&id)
	return id, err
}
