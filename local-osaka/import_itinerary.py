#!/usr/bin/env python3
"""Copy the Osaka plan into a separate TREK instance via its authenticated API.

The source application is read-only. A journal makes retries resumable; source
changes require a new import rather than silently overwriting a traveller's edits.
"""
import argparse
import datetime as dt
import hashlib
import getpass
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT.parent.parent / 'travel'
BASE = 'http://localhost:4180'
JOURNAL = ROOT / 'state/import-journal.json'
DATES = ['2027-05-25', '2027-05-26', '2027-05-27', '2027-05-28', '2027-05-29']


def write_json(path, value):
    temporary = path.with_suffix(path.suffix + '.tmp')
    with temporary.open('w') as stream:
        json.dump(value, stream, ensure_ascii=False, indent=2)
    os.chmod(temporary, 0o600)
    temporary.replace(path)


def read_json(path):
    return json.loads(path.read_text())


def identity(item):
    query = item.get('query') or item['name'] + ' 大阪 日本'
    place_id = item.get('googlePlaceId') if (
        item.get('googlePlaceName') == item['name'] and item.get('googlePlaceQuery') == query
    ) else ''
    return json.dumps([item.get('catalogId') or item.get('key') or item.get('id'),
                       item['name'], query, place_id], ensure_ascii=False)


def is_product(item):
    return item.get('area') == '購物清單'


def load_source():
    seed = read_json(SOURCE / 'web/data.json')
    saved_path = SOURCE / '.local-state/plan.json'
    saved = read_json(saved_path) if saved_path.exists() else {'revision': 0, 'state': None}
    state = saved.get('state') or seed['initial']
    images = read_json(SOURCE / 'web/representative-images.json')
    assert len(state['days']) == len(DATES), 'Expected the existing five-day trip'
    catalog = []
    extras = state.get('reserve', [])
    for item in seed['catalog']:
        catalog.append(next((x for x in extras if x.get('catalogId') == item.get('catalogId')), item))
    catalog.extend(x for x in extras if not any(c.get('catalogId') == x.get('catalogId') for c in seed['catalog']))
    items = {}
    for item in catalog + [p for day in state['days'] for p in day['stops']]:
        key = identity(item)
        if key not in items:
            items[key] = dict(item)
        elif items[key].get('lat') is None and item.get('lat') is not None:
            items[key].update({k: item[k] for k in ('lat', 'lng', 'locationLabel', 'locationSource') if k in item})
    payload = {'seed': seed, 'saved': saved, 'state': state, 'images': images}
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    return payload, items, digest, saved_path if saved.get('state') else SOURCE / 'web/data.json'


class Api:
    def __init__(self):
        env = dict(line.split('=', 1) for line in (ROOT / '.env.local').read_text().splitlines() if '=' in line)
        self.token = None
        body = {'email': env['ADMIN_EMAIL'], 'password': env['ADMIN_PASSWORD'], 'remember_me': True}
        try:
            result = self.call('POST', '/api/auth/login', body)
        except RuntimeError as error:
            if 'HTTP 401' not in str(error):
                raise
            if not sys.stdin.isatty():
                raise SystemExit('Initial password is no longer valid. Run interactively to enter the current password, or use --verify-local for read-only verification.')
            body['password'] = getpass.getpass('請輸入 TREK 目前密碼（不儲存、不顯示）：')
            result = self.call('POST', '/api/auth/login', body)
        self.token = result['token']

    def call(self, method, path, body=None):
        headers = {'Content-Type': 'application/json', 'Origin': BASE}
        if self.token:
            headers['Authorization'] = 'Bearer ' + self.token
        request = urllib.request.Request(BASE + path, method=method, headers=headers,
            data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise RuntimeError(f'{method} {path}: HTTP {error.code}: {error.read().decode()[:800]}') from None


class LocalReadModel:
    """Independent, read-only SQLite snapshot for verification after password setup."""
    def __init__(self):
        path = (ROOT / 'state/data/travel.db').resolve()
        self.db = sqlite3.connect('file:' + str(path) + '?mode=ro', uri=True)
        self.db.row_factory = sqlite3.Row
        self.db.execute('BEGIN')

    def call(self, method, path, body=None):
        if method != 'GET':
            raise ValueError('Verification never writes to SQLite')
        match = re.fullmatch(r'/api/trips/(\d+)/(days|places|packing|todo|accommodations)', path)
        if match:
            trip_id, resource = match.groups()
            table, key, order = {
                'days': ('days', 'days', 'day_number'),
                'places': ('places', 'places', 'id'),
                'packing': ('packing_items', 'items', 'id'),
                'todo': ('todo_items', 'items', 'id'),
                'accommodations': ('day_accommodations', 'accommodations', 'id'),
            }[resource]
            rows = self.db.execute(f'SELECT * FROM {table} WHERE trip_id=? ORDER BY {order}', (trip_id,))
            return {key: [dict(row) for row in rows]}
        match = re.fullmatch(r'/api/trips/(\d+)/days/(\d+)/assignments', path)
        if match:
            trip_id, day_id = match.groups()
            rows = self.db.execute('SELECT a.* FROM day_assignments a JOIN days d ON d.id=a.day_id WHERE a.day_id=? AND d.trip_id=? ORDER BY a.order_index,a.id', (day_id, trip_id))
            return {'assignments': [dict(row) for row in rows]}
        raise ValueError('Unsupported verification path: ' + path)


def notes_for(item, images):
    lines = [item.get('note', '')]
    if item.get('query'):
        lines.append('原搜尋名稱：' + item['query'])
    if item.get('locationLabel'):
        lines.append('定位說明：' + item['locationLabel'])
    if item.get('locationSource'):
        lines.append('定位來源：' + str(item['locationSource']))
    image = images.get(item.get('catalogId'))
    if image and image.get('catalogName') == item['name']:
        lines.append('代表圖片，未保證為選定分店照片。')
        for key in ('sourceUrl', 'sourceTitle', 'credit', 'license', 'attribution'):
            if image.get(key):
                lines.append(str(image[key]))
    value = '\n'.join(filter(None, lines))
    if len(value) > 2000:
        raise ValueError('Place notes exceed TREK limit; preserve them in separate notes before importing')
    return value


def migrate_reference(url):
    if url.startswith('/') and not url.startswith('//'):
        source = (SOURCE / 'web' / url.lstrip('/')).resolve()
        if not source.is_relative_to((SOURCE / 'web').resolve()) or not source.is_file():
            raise ValueError(f'Missing local reference: {url}')
        target = ROOT / 'state/uploads/places/osaka-reference' / url.lstrip('/')
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)
        return '/uploads/places/osaka-reference/' + urllib.parse.quote(url.lstrip('/'))
    return url


def verify(api, journal, payload, items):
    trip_id = journal['trip_id']
    prefix = f'/api/trips/{trip_id}'
    days = api.call('GET', prefix + '/days')['days']
    places = api.call('GET', prefix + '/places')['places']
    product_storage = journal.get('product_storage', 'packing')
    packing = api.call('GET', prefix + '/' + product_storage)['items']
    stays = api.call('GET', prefix + '/accommodations')['accommodations']
    by_id = {p['id']: p for p in places}
    products = {p['id']: p for p in packing}
    assert len(days) == len(DATES)
    assert [d['date'] for d in days] == DATES
    expected_place_ids = set(journal['places'].values())
    assert expected_place_ids == set(by_id), 'Unexpected or missing imported places'
    assert set(products) == set(journal['products'].values()), 'Unexpected or missing shopping items'
    for key, item in items.items():
        if is_product(item):
            assert products[journal['products'][key]]['name'] == item['name']
            if product_storage == 'todo':
                assert products[journal['products'][key]]['description'] == notes_for(item, payload['images'])
        else:
            actual = by_id[journal['places'][key]]
            assert actual['name'] == item['name']
            assert actual.get('lat') == item.get('lat')
            assert actual.get('lng') == item.get('lng')
            assert actual.get('notes') == notes_for(item, payload['images'])
    total_assignments = 0
    for index, (day, source) in enumerate(zip(days, payload['state']['days'])):
        assert day['title'] == source['title']
        assignments = api.call('GET', prefix + f"/days/{day['id']}/assignments")['assignments']
        expected = journal['assignments'][str(index)]
        original = [a for a in assignments if a['id'] in expected]
        assert [a['id'] for a in original] == expected, f'Day {index + 1} order differs'
        assert len(original) == len(source['stops'])
        for actual, stop in zip(original, source['stops']):
            assert actual['place_id'] == journal['places'][identity(stop)]
            assert (actual.get('notes') or '') == stop.get('note', '')
            if re.fullmatch(r'\d{2}:\d{2}', stop.get('time', '')):
                assert actual['assignment_time'] == stop['time']
        total_assignments += len(original)
    assert len(stays) == len(journal.get('stays', {}))
    for span, stay_id in journal.get('stays', {}).items():
        first, end = map(int, span.split(':'))
        stay = next(x for x in stays if x['id'] == stay_id)
        assert stay['start_day_id'] == days[first]['id']
        assert stay['end_day_id'] == days[end]['id']
    report = {
        'verified_at': dt.datetime.now(dt.timezone.utc).isoformat(),
        'trek_version': '5.0.1', 'url': BASE + f'/trips/{trip_id}',
        'source': str(journal['source_path']), 'source_revision': payload['saved']['revision'],
        'source_sha256': journal['source_sha256'], 'live_hosted_source_verified': False,
        'days': len(days), 'original_stops': total_assignments, 'places': len(places),
        'shopping_items': len(journal['products']), 'stays': len(stays),
        'checks': ['dates', 'names', 'coordinates and unresolved locations', 'place notes',
                   'per-day original order', 'per-stop notes', 'fixed times', 'shopping names', 'stay count'],
        'verification_method': 'read-only SQLite snapshot' if isinstance(api, LocalReadModel) else 'authenticated HTTP API',
        'limitations': ['Uses the latest locally saved plan, not a verified export of hosted R2.',
                        'Google API credentials are managed separately from itinerary imports.',
                        'Remote representative images depend on their original hosts.',
                        'Custom reference-date route optimisation is not ported.'],
    }
    write_json(ROOT / 'import-report.json', report)
    print(json.dumps(report, ensure_ascii=False, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--verify', action='store_true')
    parser.add_argument('--verify-local', action='store_true')
    parser.add_argument('--prepare-only', action='store_true')
    args = parser.parse_args()
    payload, items, digest, source_path = load_source()
    if args.prepare_only:
        print(json.dumps({'source': str(source_path), 'revision': payload['saved']['revision'],
            'days': len(payload['state']['days']),
            'stops': sum(len(d['stops']) for d in payload['state']['days']),
            'places': sum(not is_product(x) for x in items.values()),
            'products': sum(is_product(x) for x in items.values())}, ensure_ascii=False))
        return
    journal = read_json(JOURNAL) if JOURNAL.exists() else {
        'source_sha256': digest, 'source_path': str(source_path),
        'product_storage': 'todo',
        'places': {}, 'products': {}, 'assignments': {}, 'operations': {}, 'stays': {},
    }
    if digest != journal['source_sha256']:
        raise SystemExit('Source changed since the first import; refusing to overwrite the new site. Create a new import explicitly.')
    if not (args.verify or args.verify_local) and journal.get('product_storage') != 'todo':
        raise SystemExit('Legacy import journal: do not replay it. Use move_shopping_to_lists.py to migrate existing products safely.')
    if (args.verify or args.verify_local) and not journal.get('trip_id'):
        raise SystemExit('No imported trip to verify')
    snapshot = ROOT / 'snapshots' / (digest + '.json')
    if not snapshot.exists():
        write_json(snapshot, payload)
    write_json(JOURNAL, journal)
    api = LocalReadModel() if args.verify_local else Api()
    if args.verify or args.verify_local:
        verify(api, journal, payload, items)
        return

    def once(key, method, path, body):
        if key not in journal['operations']:
            journal['operations'][key] = api.call(method, path, body)
            write_json(JOURNAL, journal)
        return journal['operations'][key]

    for key, value in {'language': 'zh-TW', 'map_provider': 'leaflet', 'currency': 'JPY'}.items():
        once('setting:' + key, 'PUT', '/api/settings', {'key': key, 'value': value})
    if 'trip_id' not in journal:
        trip = once('trip', 'POST', '/api/trips', {
            'title': '大阪・滋賀五日旅行', 'start_date': DATES[0], 'end_date': DATES[-1],
            'currency': 'JPY', 'reminder_days': 0,
            'description': '2027/5/25–5/29｜大阪、環球影城與滋賀。從原行程網站的本機儲存版建立獨立副本。',
        })['trip']
        journal['trip_id'] = trip['id']
        write_json(JOURNAL, journal)
    prefix = f"/api/trips/{journal['trip_id']}"
    days = api.call('GET', prefix + '/days')['days']
    assert len(days) == len(DATES)
    categories = {c['name']: c['id'] for c in api.call('GET', '/api/categories')['categories']}
    for name, color, icon in [('吃飯', '#e28547', 'Utensils'), ('景點', '#528975', 'MapPin'),
                               ('住宿', '#687db5', 'Hotel'), ('交通', '#8c78ab', 'Train'),
                               ('購物', '#c87391', 'ShoppingBag')]:
        if name not in categories:
            categories[name] = once('category:' + name, 'POST', '/api/categories',
                {'name': name, 'color': color, 'icon': icon})['category']['id']
    for key, item in items.items():
        if is_product(item):
            result = once('product:' + key, 'POST', prefix + '/todo', {
                'name': item['name'], 'category': '大阪購物清單',
                'description': notes_for(item, payload['images']),
            })
            journal['products'][key] = result['item']['id']
        else:
            image = payload['images'].get(item.get('catalogId'), {})
            body = {'name': item['name'], 'description': item.get('area', ''),
                'lat': item.get('lat'), 'lng': item.get('lng'),
                'notes': notes_for(item, payload['images']), 'currency': 'JPY',
                'category_id': categories.get(item.get('type'), categories['景點']),
                'duration_minutes': item.get('durationMinutes', 0 if item.get('type') in ('住宿', '交通') else 60)}
            if item.get('url', '').startswith(('https://', 'http://')):
                body['website'] = item['url']
            if image.get('catalogName') == item['name'] and image.get('url', '').startswith('https://'):
                body['image_url'] = image['url']
            if item.get('googlePlaceName') == item['name'] and item.get('googlePlaceQuery') == item.get('query'):
                body['google_place_id'] = item.get('googlePlaceId')
            result = once('place:' + key, 'POST', prefix + '/places', body)
            journal['places'][key] = result['place']['id']
        write_json(JOURNAL, journal)
    for index, (day, source) in enumerate(zip(days, payload['state']['days'])):
        day_path = prefix + f"/days/{day['id']}"
        once(f'day:{index}', 'PUT', day_path, {'title': source['title'], 'notes': source.get('subtitle', '')})
        note_number = 0

        def add_note(title, text):
            nonlocal note_number
            # Split on the contract's limit; never discard a note tail.
            for part in range(0, max(1, len(text)), 1900):
                once(f'note:{index}:{note_number}', 'POST', day_path + '/notes',
                     {'text': title, 'time': text[part:part + 1900], 'icon': 'NotebookPen'})
                note_number += 1

        for fact in source.get('facts', []):
            add_note(fact['title'], fact['text'])
        for ref in source.get('refs', []):
            url = migrate_reference(ref['url'])
            add_note(ref['label'], f"[{ref['label']}]({url})")
        assignments = []
        for position, stop in enumerate(source['stops']):
            assignment = once(f'assignment:{index}:{position}', 'POST', day_path + '/assignments', {
                'place_id': journal['places'][identity(stop)], 'notes': stop.get('note', ''),
            })['assignment']
            assignments.append(assignment['id'])
            assignment_path = prefix + f"/assignments/{assignment['id']}"
            if re.fullmatch(r'\d{2}:\d{2}', stop.get('time', '')):
                once(f'time:{index}:{position}', 'PUT', assignment_path + '/time', {'place_time': stop['time']})
            if position + 1 < len(source['stops']):
                next_stop = source['stops'][position + 1]
                mode = source.get('modes', {}).get(stop['id'] + '|' + next_stop['id'])
                if mode in ('walking', 'driving', 'transit'):
                    once(f'mode:{index}:{position}', 'PUT', assignment_path + '/transport', {'transport_mode': mode})
        journal['assignments'][str(index)] = assignments
        # Setting fixed times can sort rows. Restore the source's explicit order.
        once(f'order:{index}', 'PUT', day_path + '/assignments/reorder', {'orderedIds': assignments})
        write_json(JOURNAL, journal)
    # A night's hotel is the last accommodation that day; hotel-change mornings
    # are not another night's booking. No check-in time is invented.
    nights = []
    for day in payload['state']['days'][:-1]:
        hotels = [x for x in day['stops'] if x.get('type') == '住宿']
        nights.append(identity(hotels[-1]) if hotels else None)
    first = 0
    while first < len(nights):
        hotel = nights[first]
        end = first + 1
        while end < len(nights) and nights[end] == hotel:
            end += 1
        if hotel:
            stay = once(f'stay:{first}:{end}', 'POST', prefix + '/accommodations', {
                'place_id': journal['places'][hotel], 'start_day_id': days[first]['id'],
                'end_day_id': days[end]['id'], 'notes': '依原行程過夜飯店整理；入住與退房時間尚未另外確認。',
            })['accommodation']
            journal['stays'][f'{first}:{end}'] = stay['id']
        first = end
    write_json(JOURNAL, journal)
    verify(api, journal, payload, items)


if __name__ == '__main__':
    main()
