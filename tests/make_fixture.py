"""Build tests/fixture.json: a realistic data set made by driving the app itself in Demo mode.

Run once (or when the data format changes):  python3 tests/make_fixture.py
The snapshots use this file, so regenerating it means regenerating the snapshots too.
"""
import json

from helpers import App, ROOT

BASE_DATA = {'settings': {'bw': 80, 'prep': 2, 'sound': False}, 'sessions': [], 'injuries': [], 'weights': [],
             'climbs': [], 'outdoor': [], 'missions': []}


def run_test(page, test, hand, params):
    page.evaluate("""([t, h, p]) => { DB.settings.test = t; DB.settings.params[t] = Object.assign({}, DB.settings.params[t], p);
        $('#hand').value = h; DB.settings.hand = h; renderTestPicker(); startTest(); if (!T) startTest(); }""", [test, hand, params])
    n0 = page.evaluate('() => DB.sessions.length')
    want = n0 + (2 if hand == 'B' else 1) if test != 'warmup' else n0 + 1
    for _ in range(240):
        page.wait_for_timeout(250)
        if page.evaluate("() => T && T.plan[T.idx].kind === 'rest' && T.plan[T.idx].label"):
            page.evaluate('() => nextPhase()')
        if page.evaluate('([w]) => !T && DB.sessions.length >= w', [want]):
            break
    page.wait_for_timeout(2000)


def main():
    with App() as app:
        page = app.open(BASE_DATA)
        page.evaluate("() => { switchView('train'); startDemo(); }")
        page.wait_for_timeout(1200)
        run_test(page, 'max', 'B', {'attempts': 2, 'work': 3, 'rest': 2})
        run_test(page, 'repeaters', 'L', {'reps': 3, 'work': 3, 'rest': 2})
        run_test(page, 'endurance', 'R', {'target': 10, 'fail': 80, 'max': 4})
        # injury, then a second Max pull pair so the deficit and rehab views have data
        page.evaluate("""() => { switchView('settings'); $('#iHand').value = 'L'; $('#iFinger').value = 'Middle'; $('#iStruct').value = 'A2 pulley';
            $('#iGrade').value = 'I'; $('#iDate').value = '2026-11-20'; $('#btnAddInj').click(); switchView('train'); }""")
        page.evaluate("() => { DB.settings.rehabMaxOff = true; save(); }")
        run_test(page, 'max', 'B', {'attempts': 1, 'work': 3, 'rest': 2})
        # weight log
        for d, kg in [('2026-11-28', 90.4), ('2026-11-30', 90.1), ('2026-12-01', 89.8), ('2026-12-03', 89.9), ('2026-12-04', 89.5)]:
            page.evaluate("""([d, kg]) => { switchView('weight'); $('#wDate').value = d; $('#wDate').dispatchEvent(new Event('change'));
                $('#wKg').value = kg; $('#btnSaveWeight').click(); }""", [d, kg])
            page.wait_for_timeout(150)
        # Kilter log
        for i, (d, name, gi, tries, res) in enumerate([('2026-11-24', 'Penguin feeds Bear', 3, 1, 'flash'), ('2026-11-24', 'Evan Williams', 6, 3, 'send'),
                                                     ('2026-11-27', 'Watermelon Gummies', 4, 2, 'send'), ('2026-12-01', 'Big project', 10, 6, 'project'),
                                                     ('2026-12-03', 'Slab study', 5, 4, 'send')]):
            page.evaluate("""([d, n, gi, t, r]) => { switchView('skills'); $('#kDate').value = d; $('#kName').value = n; $('#kGrade').selectedIndex = gi;
                $('#kTries').value = t; $('#kResult').value = r; $('#btnSaveClimb').click(); }""", [d, name, gi, tries, res])
            page.wait_for_timeout(150)
        # outdoor log
        for d, typ, name, crag, gi in [('2026-10-10', 'boulder', 'El techo', 'Albarracín', 8), ('2026-10-18', 'sport', 'Vía larga', 'Margalef', 6)]:
            page.evaluate("""([d, typ, n, c, gi]) => { switchView('skills'); $('#oType').value = typ; $('#oType').dispatchEvent(new Event('change'));
                $('#oDate').value = d; $('#oName').value = n; $('#oCrag').value = c; $('#oGrade').selectedIndex = gi; $('#oResult').selectedIndex = 0;
                $('#oTries').value = 2; $('#btnSaveOutdoor').click(); }""", [d, typ, name, crag, gi])
            page.wait_for_timeout(150)
        db = json.loads(page.evaluate('() => JSON.stringify(DB)'))
        print('errors:', page.errors)

    # fixed dates, so snapshots taken with a fixed clock are stable
    days = ['2026-11-21T18:00:00.000Z', '2026-11-21T18:10:00.000Z', '2026-11-23T18:00:00.000Z', '2026-11-25T18:00:00.000Z',
            '2026-12-02T18:00:00.000Z', '2026-12-02T18:10:00.000Z']
    for s, d in zip(db['sessions'], days):
        s['date'] = d
    for w in db['weights']:
        w['ts'] = w['date'] + 'T07:30:00.000Z'
    db['missions'] = []
    db.pop('game', None)
    out = ROOT / 'tests' / 'fixture.json'
    out.write_text(json.dumps(db, ensure_ascii=False, indent=1), encoding='utf-8')
    print('wrote', out, {k: len(v) for k, v in db.items() if isinstance(v, list)})


if __name__ == '__main__':
    main()
