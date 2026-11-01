#!/usr/bin/env python3
"""Move legacy imported product notes/packing rows to descriptive to-do lists.

Dry-run by default. Stop TREK before --apply. The SQLite backup is made before
the transaction; ambiguous matches or richer packing metadata abort the move.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import sqlite3

PREFIX = '購物商品｜'
CATEGORY = '大阪購物清單'


def plan(db, trip_id):
    notes = db.execute(
        'SELECT * FROM day_notes WHERE trip_id=? AND substr(text,1,?)=? ORDER BY sort_order,id',
        (trip_id, len(PREFIX), PREFIX)).fetchall()
    moves = []
    for note in notes:
        name = note['text'][len(PREFIX):]
        rows = db.execute('SELECT * FROM packing_items WHERE trip_id=? AND category=? AND name=?',
                          (trip_id, CATEGORY, name)).fetchall()
        if len(rows) != 1 or any(move[1]['id'] == rows[0]['id'] for move in moves):
            raise ValueError('Each imported note must match exactly one distinct shopping item')
        item = rows[0]
        # Do not silently discard baggage allocation, quantities or privacy.
        if (item['quantity'] != 1 or item['is_private'] or item['bag_id'] is not None
                or item['weight_grams'] is not None or item['packed_quantity'] not in (None, 0)):
            raise ValueError('Packing metadata needs manual reconciliation before moving')
        for table in ('packing_item_contributors', 'packing_item_recipients'):
            if db.execute(f'SELECT 1 FROM {table} WHERE item_id=?', (item['id'],)).fetchone():
                raise ValueError('Packing participants need manual reconciliation before moving')
        if db.execute('SELECT 1 FROM todo_items WHERE trip_id=? AND category=? AND name=?',
                      (trip_id, CATEGORY, name)).fetchone():
            raise ValueError('An existing shopping task needs reconciliation; refusing duplicates')
        moves.append((note, item))
    return moves


def migrate(db, trip_id):
    """Call inside a transaction. Re-running after success changes zero rows."""
    moves = plan(db, trip_id)
    for note, item in moves:
        task_id = db.execute('''INSERT INTO todo_items
            (trip_id,name,checked,category,sort_order,description,priority,created_at)
            VALUES (?,?,?,?,?,?,0,?)''',
            (trip_id, item['name'], item['checked'], CATEGORY, item['sort_order'],
             note['time'], item['created_at'])).lastrowid
        saved = db.execute('SELECT * FROM todo_items WHERE id=?', (task_id,)).fetchone()
        if (saved['name'], saved['description'], saved['checked']) != (
                item['name'], note['time'], item['checked']):
            raise ValueError('Saved shopping content failed verification')
        db.execute('DELETE FROM day_notes WHERE id=? AND trip_id=?', (note['id'], trip_id))
        db.execute('DELETE FROM packing_items WHERE id=? AND trip_id=?', (item['id'], trip_id))
    if plan(db, trip_id):
        raise ValueError('Imported product notes remain')
    if db.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('Foreign key check failed; rolling back')
    return len(moves)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('--trip-id', required=True, type=int)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    path = args.database.resolve(strict=True)
    db = sqlite3.connect(f'file:{path}?mode={"rw" if args.apply else "ro"}', uri=True)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    moves = plan(db, args.trip_id)
    report = {'mode': 'apply' if args.apply else 'dry-run', 'trip_id': args.trip_id,
              'products': len(moves)}
    if args.apply and moves:
        if not args.backup_dir:
            parser.error('--apply requires --backup-dir')
        args.backup_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
        backup_path = args.backup_dir / f'before-shopping-lists-{stamp}.db'
        with sqlite3.connect(backup_path) as backup:
            db.backup(backup)
        os.chmod(backup_path, 0o600)
        report['backup'] = str(backup_path)
        db.execute('BEGIN IMMEDIATE')
        try:
            report['moved'] = migrate(db, args.trip_id)
            db.commit()
        except BaseException:
            db.rollback()
            raise
    print(json.dumps(report, ensure_ascii=False))
    db.close()


if __name__ == '__main__':
    main()
