#!/usr/bin/env python3
"""Apply a reviewed, private note-to-place/list mapping to a stopped TREK DB.

Dry-run by default. Preserve dates and source text, verify every destination,
and then remove the original note within the same transaction. Back up first.
"""
import argparse
import datetime as dt
import json
import os
from pathlib import Path
import sqlite3


def move_notes(db, plan):
    trip_id = plan['trip_id']
    moved = {'places': 0, 'lists': 0, 'already_moved': 0}
    seen = set()
    for entry in plan['notes']:
        note_id = entry['note_id']
        if note_id in seen:
            raise ValueError('Duplicate source note in mapping')
        seen.add(note_id)
        source = db.execute('SELECT * FROM day_notes WHERE id=? AND trip_id=?',
                            (note_id, trip_id)).fetchone()
        block = f"### {entry['title']}\n\n{entry['body']}"
        if entry.get('place_id') is not None:
            place = db.execute('SELECT * FROM places WHERE id=? AND trip_id=?',
                               (entry['place_id'], trip_id)).fetchone()
            if not place:
                raise ValueError('Target place must belong to the same trip')
            preserved = block in (place['notes'] or '')
        else:
            if not entry.get('category'):
                raise ValueError('A list destination needs a category')
            tasks = db.execute('SELECT * FROM todo_items WHERE trip_id=? AND name=? AND category=?',
                               (trip_id, entry['title'], entry['category'])).fetchall()
            if len(tasks) > 1 or (tasks and tasks[0]['description'] != entry['body']):
                raise ValueError('Conflicting list destination; refusing to overwrite')
            preserved = bool(tasks)
        if not source:
            if not preserved:
                raise ValueError('Source is missing and destination cannot be verified')
            moved['already_moved'] += 1
            continue
        if entry['source'].get('trip_id') != trip_id or any(
                source[key] != value for key, value in entry['source'].items()):
            raise ValueError('Source note changed since review; rebuild the mapping')
        if entry['body'] != (source['time'] or ''):
            raise ValueError('Mapping must preserve the full source body')
        if entry.get('place_id') is not None:
            if not preserved:
                combined = '\n\n'.join(filter(None, [place['notes'], block]))
                if len(combined) > 2000:
                    raise ValueError('Target place notes exceed the API limit; split the mapping')
                db.execute('UPDATE places SET notes=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND trip_id=?',
                           (combined, place['id'], trip_id))
            if block not in db.execute('SELECT notes FROM places WHERE id=?', (place['id'],)).fetchone()[0]:
                raise ValueError('Destination content failed verification')
            moved['places'] += 1
        else:
            if not preserved:
                order = db.execute('SELECT coalesce(max(sort_order),-1)+1 FROM todo_items WHERE trip_id=?',
                                   (trip_id,)).fetchone()[0]
                db.execute('''INSERT INTO todo_items
                    (trip_id,name,description,category,checked,priority,sort_order,created_at)
                    VALUES (?,?,?,?,0,0,?,?)''',
                    (trip_id, entry['title'], entry['body'], entry['category'], order, source['created_at']))
            moved['lists'] += 1
        db.execute('DELETE FROM day_notes WHERE id=? AND trip_id=?', (note_id, trip_id))
    if db.execute('PRAGMA foreign_key_check').fetchone():
        raise ValueError('Foreign key check failed')
    return moved


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    parser.add_argument('plan', type=Path)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    path = args.database.resolve(strict=True)
    plan = json.loads(args.plan.read_text())
    db = sqlite3.connect(f'file:{path}?mode={"rw" if args.apply else "ro"}', uri=True)
    db.row_factory = sqlite3.Row
    db.execute('PRAGMA foreign_keys=ON')
    if args.apply:
        if not args.backup_dir:
            parser.error('--apply requires --backup-dir')
        args.backup_dir.mkdir(parents=True, exist_ok=True, mode=0o700)
        stamp = dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
        backup_path = args.backup_dir / f'before-day-note-move-{stamp}.db'
        with sqlite3.connect(backup_path) as backup:
            db.backup(backup)
        os.chmod(backup_path, 0o600)
        db.execute('BEGIN IMMEDIATE')
        try:
            report = move_notes(db, plan)
            db.commit()
        except BaseException:
            db.rollback()
            raise
        report['backup'] = str(backup_path)
    else:
        # A real SQLite copy exercises destination limits, conflicts and all
        # transaction logic without writing even a temporary row to the source.
        preview = sqlite3.connect(':memory:')
        preview.row_factory = sqlite3.Row
        db.backup(preview)
        preview.execute('PRAGMA foreign_keys=ON')
        report = move_notes(preview, plan)
        preview.close()
    report['mode'] = 'apply' if args.apply else 'dry-run'
    print(json.dumps(report, ensure_ascii=False))
    db.close()


if __name__ == '__main__':
    main()
