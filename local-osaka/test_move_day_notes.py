import sqlite3
import unittest

from move_day_notes import move_notes


class NoteMigrationTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
            CREATE TABLE day_notes (id INTEGER PRIMARY KEY, trip_id INTEGER, day_id INTEGER,
                text TEXT, time TEXT, created_at TEXT);
            CREATE TABLE places (id INTEGER PRIMARY KEY, trip_id INTEGER, notes TEXT, updated_at TEXT);
            CREATE TABLE todo_items (id INTEGER PRIMARY KEY, trip_id INTEGER, name TEXT,
                description TEXT, category TEXT, checked INTEGER, priority INTEGER,
                sort_order INTEGER, created_at TEXT);
            INSERT INTO places VALUES (10,1,'Existing notes',NULL);
            INSERT INTO places VALUES (20,2,'Other trip',NULL);
            INSERT INTO day_notes VALUES (1,1,1,'Walk','[Map](/uploads/map.png)','2026-01-01');
            INSERT INTO day_notes VALUES (2,1,1,'Reminder','Choose a restaurant','2026-01-01');
            INSERT INTO todo_items VALUES (1,1,'Shopping','Keep me','Shopping',1,0,0,'2026-01-01');
        ''')
        self.plan = {'trip_id': 1, 'notes': [
            {'note_id': 1, 'source': {'trip_id': 1, 'text': 'Walk', 'time': '[Map](/uploads/map.png)'},
             'title': '2027-05-25｜Walk', 'body': '[Map](/uploads/map.png)', 'place_id': 10},
            {'note_id': 2, 'source': {'trip_id': 1, 'text': 'Reminder', 'time': 'Choose a restaurant'},
             'title': '2027-05-25｜Reminder', 'body': 'Choose a restaurant', 'category': 'Trip reminders'},
        ]}

    def tearDown(self):
        self.db.close()

    def test_content_links_unrelated_items_and_repeat(self):
        with self.db:
            self.assertEqual(move_notes(self.db, self.plan), {'places': 1, 'lists': 1, 'already_moved': 0})
        text = self.db.execute('SELECT notes FROM places WHERE id=10').fetchone()[0]
        self.assertEqual(text, 'Existing notes\n\n### 2027-05-25｜Walk\n\n[Map](/uploads/map.png)')
        task = self.db.execute('SELECT * FROM todo_items WHERE id=2').fetchone()
        self.assertEqual((task['name'], task['description']), ('2027-05-25｜Reminder', 'Choose a restaurant'))
        self.assertEqual(self.db.execute('SELECT checked FROM todo_items WHERE id=1').fetchone()[0], 1)
        self.assertEqual(self.db.execute('SELECT notes FROM places WHERE id=20').fetchone()[0], 'Other trip')
        self.assertEqual(move_notes(self.db, self.plan)['already_moved'], 2)
        self.assertEqual(self.db.execute('SELECT count(*) FROM todo_items').fetchone()[0], 2)

    def test_conflict_after_first_move_rolls_back_all_changes(self):
        self.db.execute("UPDATE day_notes SET time='User edited' WHERE id=2")
        self.db.commit()
        with self.assertRaises(ValueError), self.db:
            move_notes(self.db, self.plan)
        self.assertEqual(self.db.execute('SELECT count(*) FROM day_notes').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT notes FROM places WHERE id=10').fetchone()[0], 'Existing notes')

    def test_other_trip_destination_rejected(self):
        self.plan['notes'][0]['place_id'] = 20
        with self.assertRaises(ValueError), self.db:
            move_notes(self.db, self.plan)

    def test_place_limit_rejected_without_losing_note(self):
        self.db.execute('UPDATE places SET notes=? WHERE id=10', ('x' * 2000,))
        self.db.commit()
        with self.assertRaises(ValueError), self.db:
            move_notes(self.db, self.plan)
        self.assertEqual(self.db.execute('SELECT count(*) FROM day_notes').fetchone()[0], 2)

    def test_missing_source_requires_verified_destination(self):
        self.db.execute('DELETE FROM day_notes WHERE id=1')
        self.db.commit()
        with self.assertRaises(ValueError), self.db:
            move_notes(self.db, self.plan)

    def test_body_cannot_drop_source_text(self):
        self.plan['notes'][0]['body'] = 'Shortened'
        with self.assertRaises(ValueError), self.db:
            move_notes(self.db, self.plan)


if __name__ == '__main__':
    unittest.main()
