package main

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"time"

	"github.com/jackc/pgx/v5"
)

// The SQL files are compiled into the binary, so the image needs nothing else.
//
//go:embed migrations/*.sql
var migrations embed.FS

// migrate applies migrations/*.sql in name order, once each.
func migrate(ctx context.Context, dsn string) error {
	// A new container may not reach the database for its first moments (the network is still being set
	// up for it, or the database is restarting): try for half a minute before giving up.
	var conn *pgx.Conn
	var err error
	for end := time.Now().Add(30 * time.Second); ; time.Sleep(time.Second) {
		if conn, err = pgx.Connect(ctx, dsn); err == nil || time.Now().After(end) {
			break
		}
	}
	if err != nil {
		return err
	}
	defer conn.Close(ctx)

	// Only one deploy migrates at a time.
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_lock(727274)"); err != nil {
		return err
	}
	if _, err := conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		name       text PRIMARY KEY,
		applied_at timestamptz NOT NULL DEFAULT now()
	)`); err != nil {
		return err
	}

	names, err := fs.Glob(migrations, "migrations/*.sql")
	if err != nil {
		return err
	}
	sort.Strings(names)
	for _, name := range names {
		var done bool
		if err := conn.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE name = $1)", path.Base(name)).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		sql, err := migrations.ReadFile(name)
		if err != nil {
			return err
		}
		err = pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, string(sql)); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, "INSERT INTO schema_migrations (name) VALUES ($1)", path.Base(name))
			return err
		})
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		fmt.Println("applied", path.Base(name))
	}
	fmt.Println("migrations up to date")
	return nil
}
