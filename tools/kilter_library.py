"""Build a personal Kilter hold library for FingerLab (stays on your computer, never in the repo).

    python3 tools/kilter_library.py personal/export-<user>.json personal/kilter_splits.sqlite personal/kilter-library.json [hold-types.json]
    python3 tools/kilter_library.py --catalog personal/kilter_splits.sqlite personal/kilter-catalog.json [max_y]

Inputs:  your Aurora data export (ascents, attempts, climbs you set) and a Kilter climb database
         (BoardLib / Hugging Face SQLite with tables kilter_* , placements, holes).
Output:  JSON that FingerLab imports next to the logbook (Kilter → Import): for every climb in your
         logbook, its lit holds (x, y in board inches, role), the grade at each angle, quality and setter,
         plus the board's hole grid for drawing. Only your own climbs, so the file stays small.
Catalog:  every climb of the database that fits your board (holds up to max_y inches, default 156 = the 16x12
         with kicker) and has at least one ascent, packed small, so the 3D viewer can search and show any of them.
Optional: CruxCoach's hold-type labels (androidApp/src/main/assets/hold_types/kilter.json in
         https://github.com/CruxCoach/CruxCoach, CC BY 4.0) add each hold's type, direction and size,
         which the viewer draws as generic shapes and uses for style suggestions.
"""
import json
import re
import sqlite3
import sys

ROLE = {12: 's', 13: 'h', 14: 'f', 15: 'p'}            # start, hand, finish, foot (Kilter Original)
ROLE_WORD = {'start': 's', 'middle': 'h', 'finish': 'f', 'foot': 'p'}
GRADES = ['4a', '4b', '4c', '5a', '5b', '5c', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '7b', '7b+', '7c', '7c+', '8a', '8a+', '8b', '8b+', '8c', '8c+']


def gidx(g):
    g = (g or '').split('/')[0].lower()
    return GRADES.index(g) if g in GRADES else None


def hold_types(path):
    """placement id -> [type, direction, width_in, height_in, foot_only, confidence] for the Original layout."""
    d = json.load(open(path, encoding='utf-8'))
    out = {}
    for h in d.get('holds', []):
        if h.get('layoutId') != 1 or not h.get('type'):
            continue
        w, ht = (h.get('footprintCm') or [None, None])[:2]
        out[str(h['placement'])] = [h['type'], h.get('direction') or 'all_round', round(w / 2.54, 1) if w else None,
                                   round(ht / 2.54, 1) if ht else None, bool(h.get('footOnly')), (h.get('confidence') or {}).get('type')]
    return out


def main(export_path, db_path, out_path, types_path=None):
    exp = json.load(open(export_path, encoding='utf-8'))
    db = sqlite3.connect(db_path)
    hole = {pid: (x, y, s) for pid, x, y, s in db.execute(
        'select p.id, h.x, h.y, p.set_id from placements p join holes h on h.id = p.hole_id where p.layout_id = 1')}
    tables = [t for (t,) in db.execute("select name from sqlite_master where type = 'table' and name like 'kilter%'")]
    by_name = {}
    for t in tables:
        for uuid, angle, name, grade, n, q, frames, setter in db.execute(
                f'select uuid, angle, name, boulder_grade, ascensionist_count, quality_average, frames, setter_username from {t}'):
            by_name.setdefault(name.strip().lower(), {}).setdefault(uuid, []).append((int(angle), grade, n or 0, q, frames, setter))

    logged = {}  # name -> [(angle, grade)]
    for a in exp.get('ascents', []):
        logged.setdefault(a['climb'], []).append((a.get('angle'), a.get('grade')))
    for a in exp.get('attempts', []):
        logged.setdefault(a['climb'], []).append((a.get('angle'), None))

    climbs, missing = {}, []
    for name, uses in logged.items():
        cands = by_name.get(name.strip().lower())
        if not cands:
            missing.append(name)
            continue

        def score(item):  # same angle and the logged grade first, then the most climbed
            uuid, rows = item
            s = 0
            for ang, g in uses:
                r = next((r for r in rows if r[0] == ang), None)
                if r:
                    s += 10
                    if g and gidx(r[1]) is not None and gidx(g) is not None:
                        s -= abs(gidx(r[1]) - gidx(g))
            return (s, max(r[2] for r in rows))
        uuid, rows = max(cands.items(), key=score)
        frames = rows[0][4]
        holds = [[hole[int(p)][0], hole[int(p)][1], ROLE.get(int(r), 'h')] for p, r in re.findall(r'p(\d+)r(\d+)', frames) if int(p) in hole]
        climbs[name] = {'u': uuid, 'h': holds, 'g': {str(r[0]): r[1].split('/')[0] for r in sorted(rows)},
                        'q': round(max((r[3] or 0) for r in rows), 2), 'by': rows[0][5]}

    for c in exp.get('climbs', []):  # climbs you set yourself carry their own holds
        climbs.setdefault(c['name'], {'h': [[h['x'], h['y'], ROLE_WORD.get(h['role'], 'h')] for h in c.get('holds', [])], 'g': {}, 'by': 'you'})
        if c['name'] in missing:
            missing.remove(c['name'])

    board = sorted([x, y, s, pid] for pid, (x, y, s) in hole.items())  # placement id last: it keys the hold types
    out = {'kind': 'fingerlab-kilter-library', 'layout': 'Kilter Board Original', 'holes': board, 'climbs': climbs}
    if types_path:
        out['types'] = hold_types(types_path)
        out['typesCredit'] = 'Hold types by CruxCoach (https://github.com/CruxCoach/CruxCoach), CC BY 4.0'
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(climbs)} climbs with holds, {len(missing)} not found: {missing}')


def b36(n):
    """A placement id as 3 base-36 characters."""
    s = ''
    for _ in range(3):
        n, d = divmod(n, 36)
        s = '0123456789abcdefghijklmnopqrstuvwxyz'[d] + s
    return s


def catalog(db_path, out_path, max_y=156):
    """All climbs that fit the board: [name, setter, holds, grades, ascents]. holds = 4 characters per hold
    (placement id in base 36, 3 characters, then the role s/h/f/p); grades = 'angle:grade' joined by commas."""
    db = sqlite3.connect(db_path)
    hole = {pid: (x, y) for pid, x, y in db.execute(
        'select p.id, h.x, h.y from placements p join holes h on h.id = p.hole_id where p.layout_id = 1')}
    tables = [t for (t,) in db.execute("select name from sqlite_master where type = 'table' and name like 'kilter%'")]
    by_uuid = {}
    for t in tables:
        for uuid, angle, name, grade, n, frames, setter in db.execute(
                f'select uuid, angle, name, boulder_grade, ascensionist_count, frames, setter_username from {t}'):
            c = by_uuid.setdefault(uuid, {'name': (name or '').strip(), 'by': setter or '', 'frames': frames, 'g': {}, 'n': 0})
            if grade:
                c['g'][int(angle)] = grade.split('/')[0]
            c['n'] += int(n or 0)
    out = []
    for c in by_uuid.values():
        hs = [(int(p), int(r)) for p, r in re.findall(r'p(\d+)r(\d+)', c['frames'] or '')]
        if not c['name'] or not hs or c['n'] < 1 or any(p not in hole or hole[p][1] > max_y for p, _ in hs):
            continue
        out.append([c['name'], c['by'], ''.join(b36(p) + ROLE.get(r, 'h') for p, r in hs), ','.join(f'{a}:{g}' for a, g in sorted(c['g'].items())), c['n']])
    out.sort(key=lambda r: -r[4])
    json.dump({'kind': 'fingerlab-kilter-catalog', 'layout': 'Kilter Board Original', 'maxY': max_y, 'climbs': out},
              open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{len(out)} climbs in the catalog')


if __name__ == '__main__':
    if sys.argv[1] == '--catalog':
        catalog(sys.argv[2], sys.argv[3], float(sys.argv[4]) if len(sys.argv) > 4 else 156)
    else:
        main(*sys.argv[1:5])
