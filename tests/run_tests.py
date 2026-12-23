"""FingerLab test suite. Run from the repo:  python3 tests/run_tests.py [--update]

1. Snapshots: every screen, in all 8 languages, with the fixture data and a fixed clock. The visible text is
   compared with tests/snapshots.json, so a refactor that should change nothing can be proved to change nothing.
   After an intended visible change, review the diff and run with --update to accept it.
2. Flows: the key behaviours in Demo mode (level popup, Both hands, Stop & discard and delete confirmations, forms).
Any JavaScript error on the page fails the run.
"""
import json
import sys
from datetime import datetime
from zoneinfo import ZoneInfo

from helpers import App, LANGS, ROOT, VIEWS, load_fixture

FIXED = datetime(2026, 12, 5, 12, 0, tzinfo=ZoneInfo('Europe/Madrid'))
SNAP_FILE = ROOT / 'tests' / 'snapshots.json'
failures = []


def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond:
        failures.append(msg)


def no_errors(page, what):
    check(not page.errors, f'{what}: no JavaScript errors' + (f' ({page.errors[:2]})' if page.errors else ''))


# ---------------- snapshots ----------------
def take_snapshots(app):
    snap = {}
    data = load_fixture()
    for lang in LANGS:
        page = app.open(data, lang, FIXED)
        for v in VIEWS:
            page.evaluate('v => switchView(v)', v)
            page.wait_for_timeout(250)
            snap[f'{lang}/{v}'] = page.evaluate("v => document.querySelector('#view-' + v).innerText", v)
        snap[f'{lang}/header'] = page.evaluate("() => document.querySelector('header') ? document.querySelector('header').innerText : ''")
        no_errors(page, f'snapshot {lang}')
        page.close()
    for lang in ('en', 'es'):  # first run: welcome screen
        page = app.open(None, lang, FIXED)
        snap[f'{lang}/welcome'] = page.evaluate('() => document.body.innerText')
        no_errors(page, f'welcome {lang}')
        page.close()
    return snap


def compare_snapshots(snap, update):
    if update or not SNAP_FILE.exists():
        SNAP_FILE.write_text(json.dumps(snap, ensure_ascii=False, indent=1), encoding='utf-8')
        print(f'  snapshots written ({len(snap)} screens)')
        return
    old = json.loads(SNAP_FILE.read_text(encoding='utf-8'))
    for k in sorted(set(old) | set(snap)):
        a, b = old.get(k), snap.get(k)
        if a == b:
            continue
        la, lb = (a or '').splitlines(), (b or '').splitlines()
        i = next((j for j in range(max(len(la), len(lb))) if (la[j:j + 1] or [None]) != (lb[j:j + 1] or [None])), 0)
        check(False, f'snapshot {k} changed at line {i + 1}: {la[i:i + 1]} -> {lb[i:i + 1]}')
    check(set(old) == set(snap), f'snapshots: {len(snap)} screens compared')


# ---------------- flows ----------------
FAST = {'bw': 80, 'prep': 2, 'sound': False, 'test': 'max', 'hand': 'B', 'params': {'max': {'attempts': 1, 'work': 2, 'rest': 2}}}


def empty(settings=None, **extra):
    d = {'settings': dict(settings or FAST), 'sessions': [], 'injuries': [], 'weights': [], 'climbs': [], 'outdoor': [], 'missions': []}
    d.update(extra)
    return d


def run_until(page, cond, skip_labeled_rest=True, steps=200):
    for _ in range(steps):
        page.wait_for_timeout(250)
        if skip_labeled_rest and page.evaluate("() => T && T.plan[T.idx].kind === 'rest' && !!T.plan[T.idx].label"):
            page.evaluate('() => nextPhase()')
        if page.evaluate(cond):
            return True
    return False


def flow_level_popup(app):
    print('flow: level popup only on a real level-up')
    data = empty({'bw': 80}, weights=[{'date': '2026-11-%02d' % d, 'kg': 90 - d / 10, 'id': 'w%d' % d} for d in range(1, 29)])
    page = app.open(data)
    seen = []
    for _ in range(3):
        page.goto('http://fingerlab.test/')
        page.wait_for_timeout(1200)
        seen.append(page.evaluate("() => document.querySelectorAll('.celebrate').length"))
        page.evaluate("() => document.querySelectorAll('.celebrate').forEach(e => e.remove())")
    check(seen == [0, 0, 0], f'no popup on reopening (seen {seen})')
    page.evaluate("() => { for (let d = 2; d <= 60; d++) DB.weights.push({ date: new Date(Date.UTC(2026, 8, d)).toISOString().slice(0, 10), kg: 92, id: 'x' + d }); save(); }")
    page.wait_for_timeout(1500)
    check(page.evaluate("() => [...document.querySelectorAll('.celebrate')].some(e => /LEVEL UP/.test(e.innerText))"), 'LEVEL UP shown after a real level-up')
    no_errors(page, 'level popup')
    page.close()


def flow_both_hands(app, injured, stop_after_first=False):
    label = ('injured' if injured else 'no injury') + (', stopped after first hand' if stop_after_first else '')
    print(f'flow: Both hands ({label})')
    data = empty()
    if injured:
        data['injuries'] = [{'id': 'i1', 'hand': 'R', 'finger': 'Middle', 'struct': 'A2 pulley', 'grade': 'I', 'date': '2026-11-01', 'limit': None, 'notes': '', 'healed': None}]
        data['settings']['activeInjury'] = 'i1'
        data['settings']['rehabMaxOff'] = True
    page = app.open(data)
    page.evaluate("() => { switchView('train'); $('#hand').value = 'B'; renderTestPicker(); startDemo(); }")
    page.wait_for_timeout(1000)
    page.evaluate('() => { startTest(); if (!T) startTest(); }')
    first = 'R' if injured else 'L'
    check(page.evaluate('() => T && T.hand') == first, f'starts with the {"injured right" if injured else "left"} hand')
    page.wait_for_timeout(600)
    word = 'RIGHT' if injured else 'LEFT'
    check(page.evaluate("() => $('#phaseLabel').textContent").startswith(word + ' · '), f'screen says {word} during the first hand')
    if stop_after_first:
        page.wait_for_timeout(3000)
        page.evaluate('() => finishTest(true)')
        page.wait_for_timeout(400)
        check(page.evaluate("() => $('#hand').value") == ('L' if injured else 'R'), 'other hand left selected after stopping')
        check(page.evaluate("() => DB.sessions.length") == 1, 'one result saved')
    else:
        ok = run_until(page, "() => !T && DB.sessions.filter(s => s.type === 'max').length === 2")
        check(ok, 'both hands run and saved')
        check(page.evaluate("() => DB.sessions.map(s => s.hand).join('')") == ('RL' if injured else 'LR'), 'one result per hand, in order')
        check(page.evaluate("() => testDone(todayStr(), { type: 'max', hands: 'B' })"), 'Test day mission counts as done')
    no_errors(page, 'Both hands')
    page.close()


def flow_both_at_once_and_edit(app):
    print('flow: Both at once, and fixing the hand of a saved result')
    page = app.open(empty(dict(FAST, bw=70)))
    page.evaluate("() => { switchView('train'); $('#hand').value = 'B'; DB.settings.test = 'max'; renderTestPicker(); }")
    check(page.evaluate("() => !$('#bothMode').classList.contains('hidden')"), 'Both shows the one-after-the-other / at-once choice')
    page.evaluate("() => { DB.settings.modules = { profile: false }; applyModules(); }")
    check(page.evaluate("() => getComputedStyle($('[data-view=profile]')).display === 'none'"), 'Profile can be switched off in What to show')
    page.evaluate("() => { DB.settings.modules = {}; applyModules(); }")
    page.select_option('#bothMode', 'once')
    page.evaluate("() => startDemo()")
    page.wait_for_timeout(1000)
    page.evaluate('() => { startTest(); if (!T) startTest(); }')
    check(page.evaluate('() => T && T.hand') == 'B', 'Both at once runs as one test')
    ok = run_until(page, "() => !T && DB.sessions.length === 1")
    check(ok and page.evaluate('() => DB.sessions[0].hand') == 'B', 'saved once, as Both')
    check(page.evaluate('() => DB.sessions[0].bwGuess === true && DB.sessions[0].bw === 70'), 'before any bodyweight is entered, the result is marked as using the 70 kg placeholder')
    page.evaluate("() => switchView('profile')")
    page.fill('#sBw', '58'); page.dispatch_event('#sBw', 'change')
    check(page.evaluate('() => DB.sessions[0].bw === 58 && !DB.sessions[0].bwGuess && Math.abs(DB.sessions[0].metrics.pctBW - DB.sessions[0].metrics.peak / 58 * 100) < 0.1'), 'entering your bodyweight fixes those results and their % BW')
    page.evaluate("() => switchView('train')")
    page.select_option('#resultHand', 'R')
    check(page.evaluate('() => DB.sessions[0].hand') == 'R', 'the hand of a saved result can be changed')
    page.evaluate("() => { switchView('history'); showSession(DB.sessions[0], 'detail'); }")
    page.select_option('#detailHand', 'L')
    check(page.evaluate('() => DB.sessions[0].hand') == 'L', 'also from History')
    page.fill('#detailNotes', 'stopped at set 4, tired'); page.dispatch_event('#detailNotes', 'change'); page.wait_for_timeout(500)
    page.reload(); page.wait_for_timeout(900)
    page.evaluate("() => { switchView('history'); showSession(DB.sessions[0], 'detail'); }")
    check(page.input_value('#detailNotes') == 'stopped at set 4, tired', 'notes added to a finished session are kept after reload')
    page.evaluate("() => { DB.settings.heightCm = 187; DB.settings.spanCm = 190; DB.settings.scan = { muscle: 47, fatPct: 5.4 }; switchView('profile'); }")
    page.wait_for_timeout(300)
    check('190' in page.evaluate("() => $('#profStats').innerText"), 'profile shows the body numbers')
    no_errors(page, 'Both at once and edit')
    page.close()


def flow_discard(app):
    print('flow: Stop & discard and delete confirmations')
    page = app.open(empty())
    page.evaluate("() => { switchView('train'); $('#hand').value = 'B'; renderTestPicker(); startDemo(); }")
    page.wait_for_timeout(1000)
    page.evaluate('() => { startTest(); if (!T) startTest(); }')
    page.wait_for_timeout(1500)
    page.click('#btnDiscard')
    page.wait_for_timeout(200)
    check(page.evaluate('() => !!T') and page.evaluate("() => $('#btnDiscard').textContent") == 'Discard this test?', 'one tap only asks to confirm')
    page.click('#btnDiscard')
    page.wait_for_timeout(300)
    check(page.evaluate('() => !T && DB.sessions.length === 0'), 'second tap discards, nothing saved')
    check(page.evaluate("() => $('#hand').value") == 'B', 'Both still selected after discarding the first hand')
    page.evaluate('() => startTest()')
    ok = run_until(page, "() => T && T.hand === 'R' && T.plan[T.idx].kind === 'work'")
    check(ok and page.evaluate('() => DB.sessions.length') == 1, 'left hand saved, right hand running')
    page.click('#btnDiscard'); page.click('#btnDiscard')
    page.wait_for_timeout(300)
    check(page.evaluate("() => !T && DB.sessions.length === 1 && $('#hand').value === 'R'"), 'discarding the right hand keeps the left result and leaves Right selected')
    page.evaluate("() => showSession(DB.sessions[0], 'result')")
    page.click('#btnDeleteResult')
    page.wait_for_timeout(200)
    check(page.evaluate('() => DB.sessions.length') == 1, 'Delete this result asks before deleting')
    page.click('#btnDeleteResult')
    page.wait_for_timeout(200)
    check(page.evaluate('() => DB.sessions.length') == 0, 'second tap deletes it')
    no_errors(page, 'discard')
    page.close()


def flow_forms(app):
    print('flow: weight and Kilter forms')
    page = app.open(empty({'bw': 80}))
    page.evaluate("() => { switchView('weight'); $('#wKg').value = 88.8; $('#btnSaveWeight').click(); }")
    page.wait_for_timeout(300)
    check(page.evaluate('() => DB.weights.length') == 1, 'weight saved')
    page.evaluate("() => { switchView('skills'); $('#kName').value = 'Test boulder'; $('#kGrade').selectedIndex = 5; $('#btnSaveClimb').click(); }")
    page.wait_for_timeout(300)
    check(page.evaluate('() => DB.climbs.length') == 1, 'Kilter climb saved')
    page.goto('http://fingerlab.test/')
    page.wait_for_timeout(900)
    check(page.evaluate('() => DB.weights.length === 1 && DB.climbs.length === 1'), 'data still there after reload')
    no_errors(page, 'forms')
    page.close()


def flow_kilter_import(app):
    """Synthetic Aurora export + hold library (never real data): import, 3D viewer, styles, badge ladder."""
    print('flow: Kilter import, 3D viewer and grade badges')
    tmp = ROOT / 'tests' / '.tmp'
    tmp.mkdir(exist_ok=True)
    holes = [[x, y, 1, 1000 + i] for i, (x, y) in enumerate((x, y) for x in range(0, 160, 8) for y in range(4, 160, 8))]
    pid = {(h[0], h[1]): h[3] for h in holes}
    lib = {'kind': 'fingerlab-kilter-library', 'layout': 'test', 'holes': holes,
           'types': {str(pid[(56, 92)]): ['jug', 'up', 4, 3, False, 0.5], str(pid[(40, 12)]): ['edge', 'up', 4, 3, False, 0.4]},
           'climbs': {'Dyno Test': {'h': [[40, 60, 's'], [48, 60, 's'], [56, 92, 'h'], [64, 124, 'f'], [32, 4, 'p'], [48, 20, 'p']], 'g': {'40': '7a', '30': '6c'}, 'by': 'setter'},
                      'Project Test': {'h': [[40, 12, 's'], [60, 40, 'h'], [80, 80, 'f']], 'g': {'40': '7b'}, 'by': 'you'}}}
    export = {'ascents': [{'climb': 'Dyno Test', 'angle': 40, 'count': 1, 'stars': 3, 'climbed_at': '2026-11-02 18:00:00', 'grade': '7a'},
                          {'climb': 'Dyno Test', 'angle': 40, 'count': 1, 'stars': 3, 'climbed_at': '2026-11-20 18:00:00', 'grade': '7a'}],
              'attempts': [{'climb': 'Dyno Test', 'angle': 40, 'count': 2, 'climbed_at': '2026-11-01 18:00:00'},
                           {'climb': 'Project Test', 'angle': 40, 'count': 3, 'climbed_at': '2026-11-03 18:00:00'}]}
    (tmp / 'lib.json').write_text(json.dumps(lib), encoding='utf-8')
    (tmp / 'export.json').write_text(json.dumps(export), encoding='utf-8')
    page = app.open(empty({'bw': 80}))
    page.evaluate("() => switchView('skills')")
    px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    (tmp / 'photo.json').write_text(json.dumps({'kind': 'fingerlab-board-photo', 'name': 'test board', 'size': [1, 1], 'H': [0.005, 0, 0, 0, 0.005, 0, 0, 0, 1], 'area': [0, 0, 160, 160], 'image': px}), encoding='utf-8')
    page.set_input_files('#fileKilter', [str(tmp / 'export.json'), str(tmp / 'lib.json'), str(tmp / 'photo.json')])
    page.wait_for_timeout(800)
    rows = page.evaluate("() => DB.climbs.map(c => c.name + '|' + c.result + '|' + c.tries).sort()")
    check(rows == ['Dyno Test|send|1', 'Dyno Test|send|3', 'Project Test|project|3'], f'Aurora export: tries from attempts, repeat is a send, project graded from the library ({rows})')
    check(page.evaluate("() => kv.list.length") == 2, '3D viewer lists the climbs with holds')
    check(page.evaluate("() => !!DB.boardPhoto && !$('#kPhoto').classList.contains('hidden')"), 'a board photo shows the Photo button')
    page.evaluate("() => document.querySelectorAll('.celebrate').forEach(e => e.remove())")
    page.query_selector('#kBoard').scroll_into_view_if_needed()
    box = page.query_selector('#kBoard').bounding_box()
    yaw = page.evaluate('() => kv.yaw')
    page.mouse.move(box['x'] + 200, box['y'] + 200); page.mouse.down(); page.mouse.move(box['x'] + 300, box['y'] + 220, steps=4); page.mouse.up()
    check(page.evaluate('() => kv.yaw') != yaw, 'dragging turns the board')
    page.click('#kNext')
    check(page.evaluate('() => kv.i') == 1, 'next climb')
    page.click('#kPrev')
    page.evaluate("() => { $('#kAng').value = 30; $('#kAng').dispatchEvent(new Event('input')); }")
    check('6c' in page.evaluate("() => $('#kInfo').innerText"), 'angle slider shows the grade at that angle')
    check('power' in page.evaluate('() => kv.sug'), 'a long move and a dyno name suggest Power')
    page.click('#kAutoAll')
    check(page.evaluate("() => DB.climbs.filter(c => c.name === 'Dyno Test').every(c => c.autoStyles && c.styles.includes('power'))"), 'auto-tag marks the suggestion as auto')
    page.evaluate("() => { kv.sel = new Set(['crimps']); $('#kSaveStyles').click(); }")
    check(page.evaluate("() => DB.climbs.filter(c => c.name === 'Dyno Test').every(c => !c.autoStyles && c.styles.join() === 'crimps')"), 'saving styles applies to every log of the climb')
    page.set_input_files('#fileKilter', [str(tmp / 'export.json')])
    page.wait_for_timeout(600)
    check(page.evaluate('() => DB.climbs.length') == 3, 'importing the same export again adds nothing')
    page.goto('http://fingerlab.test/')
    page.wait_for_timeout(900)
    check(page.evaluate("() => Object.keys(kLib().climbs).length") == 2, 'hold library still there after reload')
    page.evaluate("() => { DB.settings.heightCm = 187; DB.settings.spanCm = 190; switchView('skills'); refreshBoard(); showClimb(kv.list.findIndex(x => x.name === 'Dyno Test')); document.querySelectorAll('.celebrate').forEach(e => e.remove()); }")
    beta = page.evaluate("() => kv.beta && kv.beta.states ? kv.beta.moves.length : (kv.beta || {}).error")
    check(isinstance(beta, int) and beta >= 2, f'beta found for a 187 cm climber ({beta} moves)')
    check(page.evaluate("() => $('#kBeta').querySelectorAll('li').length") == beta + 1, 'beta listed move by move')
    check(not page.is_visible('#kPlay'), 'Play beta hidden while the climber is off')
    page.evaluate('() => playBeta()'); page.wait_for_timeout(700)
    check(page.evaluate('() => kv.t') > 0, 'the beta plays')
    page.click('[data-cam=side]'); page.wait_for_timeout(800)
    check(abs(page.evaluate('() => kv.yaw') + 1.45) < 0.01, 'side camera')
    page.query_selector('#kBoard').scroll_into_view_if_needed()
    box = page.query_selector('#kBoard').bounding_box()
    page.click('[data-cam=front]'); page.wait_for_timeout(800)
    h = page.evaluate("() => kv.hit.find(x => x[2] === %d)" % pid[(40, 12)])
    page.mouse.click(box['x'] + h[0], box['y'] + h[1]); page.wait_for_timeout(200)
    check(page.evaluate('() => kv.hold') == pid[(40, 12)], 'tapping a hold selects it')
    page.select_option('#kHoldType', 'sloper'); page.wait_for_timeout(200)
    check(page.evaluate("() => DB.settings.holdFix[%d]" % pid[(40, 12)]) == 'sloper', 'a corrected hold type is saved')
    # catalog: a climb found by name is shown in 3D and, once logged, keeps its holds
    pids = {(h[0], h[1]): h[3] for h in holes}
    b36 = lambda n: ''.join('0123456789abcdefghijklmnopqrstuvwxyz'[n // 36 ** k % 36] for k in (2, 1, 0))
    hs = ''.join(b36(pids[(x, y)]) + r for x, y, r in [(40, 60, 's'), (56, 92, 'h'), (64, 124, 'f'), (48, 20, 'p')])
    (tmp / 'catalog.json').write_text(json.dumps({'kind': 'fingerlab-kilter-catalog', 'climbs': [['Catalog Test', 'someone', hs, '40:6b,45:6c', 12]]}), encoding='utf-8')
    page.evaluate("() => switchView('skills')")
    page.set_input_files('#fileKilter', [str(tmp / 'catalog.json')])
    page.wait_for_timeout(800)
    page.evaluate("() => document.querySelectorAll('.celebrate').forEach(e => e.remove())")
    page.fill('#kSearch', 'catalog')
    check(page.evaluate("() => [...$('#kSearchList').options].map(o => o.value).join()") == 'Catalog Test · someone', 'the catalog is searchable by name')
    check(page.evaluate("() => [gradeAt('Dyno Test', 40), gradeAt('Dyno Test', 25), gradeAt('Catalog Test', 40) != null, gradeAt('Nowhere', 40)]") == ['7a', '6c', True, None],
          'a tried climb gets its grade from the library, the catalog or the nearest angle')
    page.fill('#kSearch', 'Catalog Test · someone'); page.dispatch_event('#kSearch', 'input'); page.wait_for_timeout(300)
    check(page.evaluate("() => kv.list[kv.i].name") == 'Catalog Test' and page.evaluate('() => kv.beta && kv.beta.moves && kv.beta.moves.length > 0'), 'a found climb shows in 3D with its beta')
    page.click('#kLogIt'); page.click('#btnSaveClimb'); page.wait_for_timeout(300)
    check(page.evaluate("() => DB.climbs.some(c => c.name === 'Catalog Test' && c.angle === 40) && !!DB.kilterLib.climbs['Catalog Test']"), 'logging it saves the climb and keeps its holds')
    ids = page.evaluate("() => GRADE_BADGES.map(b => b[0])")
    check(ids[0] == 'grade-6a' and 'grade-7a' in ids and ids[-1] == 'grade-8c', f'all-round badges run from 6a to 8c ({ids})')
    no_errors(page, 'Kilter import')
    page.close()
    for f in tmp.iterdir():
        f.unlink()
    tmp.rmdir()


def flow_warmup_resume(app):
    print('flow: warm-up stop and continue')
    data = empty(dict(FAST, test='warmup', hand='L', wuMax={'L|Half crimp': 40}, params={'warmup': {'general': 0, 'mobility': 0, 'restTest': 0}}))
    page = app.open(data)
    page.evaluate("() => { switchView('train'); $('#hand').value = 'L'; $('#grip').value = 'Half crimp'; renderTestPicker(); startDemo(); }")
    page.wait_for_timeout(1000)
    page.evaluate('() => startTest()')
    page.wait_for_timeout(9000)
    page.evaluate('() => finishTest(true)')
    page.wait_for_timeout(500)
    s = page.evaluate('() => DB.sessions.length && DB.sessions[0].remaining ? DB.sessions[0].remaining.length : 0')
    check(s > 0, 'stopped warm-up keeps the remaining steps')
    no_errors(page, 'warm-up')
    page.close()


def flow_push_goal(app):
    print('flow: push goal (road, push-ups only, paused)')
    page = app.open(empty({'bw': 80}))
    page.evaluate("() => { DB.mstate = { rung: 2, ex: {}, swap: {} }; DB.settings.restDays = []; DB.settings.restHist = [{ from: '2000-01-01', days: [] }]; switchView('train'); renderMissions(true); }")
    days = "Array.from({ length: 21 }, (_, i) => addDays(todayStr(), i))"
    check(page.evaluate("() => %s.some(d => ['pike', 'epike', 'walls'].includes(missionFor(d).ex))" % days), 'on the road, pike work comes up')
    page.select_option('#missionTrain [data-pushgoal]', 'pushup'); page.wait_for_timeout(200)
    check(page.evaluate("() => DB.settings.pushGoal === 'pushup' && !%s.some(d => ['pike', 'epike', 'hshold', 'hsneg', 'hspu', 'walls'].includes(missionFor(d).ex))" % days), 'push-ups only: nothing overhead for 3 weeks')
    page.evaluate("() => { switchView('settings'); }"); page.select_option('#pushGoalSet [data-pushgoal]', 'paused'); page.evaluate("() => switchView('train')"); page.wait_for_timeout(200)
    check(page.evaluate("() => missionFor(todayStr()).paused === true && /paused/i.test($('#missionTrain').innerText)"), 'paused: no push mission today, the card says so')
    check(page.evaluate("() => !questList(gameState()).some(q => /mission/i.test(q.name))"), 'paused: no mission in the quests')
    page.evaluate("() => { DB.weights = [{ date: todayStr(), kg: 80 }]; }")
    check(page.evaluate("() => perfectDays().includes(todayStr())"), 'paused: a weigh-in alone keeps the perfect day')
    check(page.evaluate("() => DB.mstate.rung") == 2, 'the road keeps its place')
    page.evaluate("() => { switchView('settings'); }"); page.select_option('#pushGoalSet [data-pushgoal]', 'hspu'); page.evaluate("() => switchView('train')"); page.wait_for_timeout(200)
    check(page.evaluate("() => !missionFor(todayStr()).paused && !DB.settings.pushPausedFrom"), 'back on the road')
    no_errors(page, 'push goal')
    page.close()


def flow_rehab_step_back(app):
    print('flow: rehab steps back after two sessions that could not hold the load')
    page = app.open(empty({'bw': 80}))
    r = page.evaluate("""() => {
      const mk = (id, date, done, stopped) => ({ id, type: 'program', hand: 'L', date, stopped, pain: { during: 1 },
        params: { program: 'strength', pct: 75 }, metrics: { repsDone: done, repsPlanned: 12, inZone: 80 }, adjustments: [] });
      const a = mk('a', '2026-12-19T19:00:00Z', 4, true), b = mk('b', '2026-12-22T22:00:00Z', 2, true);
      DB.sessions = [b, a];
      return { first: computeRec(a), second: computeRec(b) };
    }""")
    check(r['first']['pct'] == 75, 'one failed session: repeat the load')
    check(r['second']['pct'] == 70, 'two failed sessions in a row at 75%: step back to 70%')
    no_errors(page, 'rehab step back')
    page.close()


def flow_effort_and_load(app):
    print('flow: reps in reserve, force-loss limit and training load')
    page = app.open(empty({'bw': 80}))
    r = page.evaluate("""() => {
      const mk = (id, rir) => ({ id, type: 'program', hand: 'L', date: '2026-12-20T18:00:00Z', stopped: false, pain: { during: 1 }, rir,
        params: { program: 'strength', pct: 65 }, metrics: { repsDone: 12, repsPlanned: 12, inZone: 85 }, adjustments: [] });
      const out = {};
      [0, 1, 2, 3].forEach(n => { DB.sessions = [mk('s' + n, n)]; out['r' + n] = computeRec(DB.sessions[0]).pct; });
      return out;
    }""")
    check(r['r0'] == 60, '0 reps in reserve: step back')
    check(r['r1'] == 65 and r['r2'] == 65, '1-2 reps in reserve: right effort, same load')
    check(r['r3'] == 70, '3 reps in reserve: step up')
    f = page.evaluate("""() => {
      const pts = (kg) => Array.from({ length: 40 }, (_, i) => [i * 0.1, kg]);
      T = { type: 'program', t0: 0, p: { program: 'strength', target: 30, tol: 10 }, adjustments: [], bands: [], reps: [],
        plan: [{ kind: 'work', rep: 1, set: 1 }, { kind: 'rest' }, { kind: 'work', rep: 2, set: 1 }, { kind: 'rest' }, { kind: 'work', rep: 3, set: 1 }, { kind: 'rest', setBreak: true }, { kind: 'work', rep: 4, set: 2 }], idx: 0 };
      T.reps[0] = { rep: 1, samples: pts(25), target: 30 }; closeRep(T.plan[0]);
      const afterFirst = T.p.target, loss1 = T.reps[0].loss;
      T.idx = 2; T.reps[1] = { rep: 2, samples: pts(21), target: T.p.target }; closeRep(T.plan[2]);
      const res = { afterFirst, loss1, skip: !!T.skipSet, msgs: T.adjustments.length }; T = null; return res;
    }""")
    check(abs(f['loss1'] - 16.7) < 0.5 and f['afterFirst'] == 25, 'force 17% under target (limit 10%): load set to what was held, 25 kg')
    check(f['skip'] and f['msgs'] == 2, 'past the limit again in the same set: the set ends early')
    page.evaluate("""() => { DB.sessions = [{ id: 'p1', type: 'program', hand: 'L', date: new Date().toISOString(), params: { program: 'strength', pct: 65 },
      metrics: { repsDone: 12, repsPlanned: 12, mean: 20 }, reps: [], trace: [[0, 0], [840, 0]], pain: {} }]; save(); switchView('history'); showSession(DB.sessions[0], 'detail'); }""")
    page.select_option('#detailPain [data-k="rpe"]', '7'); page.wait_for_timeout(200)
    check(page.evaluate('() => sessLoad(DB.sessions[0])') == 98, 'session RPE 7 × 14 min = 98 UA')
    page.fill('#actMins', '45'); page.select_option('#actRpe', '6'); page.select_option('#actKind', 'run'); page.fill('#actNotes', 'Polar run')
    page.click('#btnAddAct'); page.wait_for_timeout(200)
    check(page.evaluate('() => DB.activities.length === 1 && DB.activities[0].rpe * DB.activities[0].mins === 270'), 'a 45 min run at RPE 6 is logged: 270 UA')
    check('368 UA' in page.inner_text('#loadSummary'), 'this week adds both: 368 UA')
    page.reload(); page.wait_for_timeout(900)
    check(page.evaluate('() => DB.activities.length === 1 && DB.sessions[0].rpe === 7'), 'the load is kept after reload')
    no_errors(page, 'effort and load')
    page.close()


def flow_training_repeaters(app):
    print('flow: repeaters training program for a healthy hand')
    page = app.open(empty({'bw': 80}))
    r = page.evaluate("""() => {
      const st = progState('R'); st.max = 74.6; st.maxDate = '2026-12-19T10:00:00Z'; st.program = 'repeaters';
      const mk = (id, day, rir) => ({ id, type: 'program', hand: 'R', date: '2026-12-' + day + 'T18:00:00Z', stopped: false, rir,
        params: { program: 'repeaters', pct: 50 }, metrics: { repsDone: 42, repsPlanned: 42, inZone: 85 }, adjustments: [] });
      DB.sessions = [mk('a', 21, 3)];
      const first = computeRec(DB.sessions[0]);
      DB.sessions = Array.from({ length: 10 }, (_, i) => mk('b' + i, 20 + i, 2));
      const last = computeRec(DB.sessions[9]);
      const pp = progPlanParams('R');
      return { first, last, pp };
    }""")
    check(r['first']['pct'] == 52.5, 'no pain rating needed on a healthy hand: 3 reps in reserve steps up 2.5%')
    check('re-test your max' in r['last']['why'], 'after 10 sessions the block asks for a new max pull')
    check(r['pp']['work'] == 7 and r['pp']['rest'] == 3 and r['pp']['reps'] == 7 and r['pp']['sets'] == 6, 'the session is 6 series of 7 × 7:3')
    page.evaluate("() => { switchView('train'); DB.settings.test = 'program'; $('#hand').value = 'R'; renderTestPicker(); renderProgram(); }")
    txt = page.inner_text('#progPanel')
    check('Repeaters 7:3' in txt and 'Block:' in txt, 'the program card and the block counter show')
    no_errors(page, 'training repeaters')
    page.close()


def flow_healthy_reference(app):
    print('flow: healthy hand reference = best of the last 6 weeks')
    page = app.open(empty({'bw': 80}))
    r = page.evaluate("""() => {
      const ago = n => new Date(Date.now() - n * 864e5).toISOString(), g = curGrip();
      const mx = (id, hand, n, kg) => ({ id, type: 'max', hand, grip: g, date: ago(n), metrics: { peak: kg }, reps: [] });
      DB.injuries = [{ id: 'i1', hand: 'L', finger: 'middle', structure: 'A2 pulley', grade: 'I', date: ago(60).slice(0, 10) }]; DB.settings.activeInjury = 'i1';
      DB.sessions = [mx('r0', 'R', 80, 80), mx('r1', 'R', 20, 74), mx('r2', 'R', 2, 70), mx('l1', 'L', 1, 55)];
      const d1 = fingerDeficit(), b1 = healthyBestMax('R', g);
      DB.sessions = [mx('r0', 'R', 80, 80), mx('r1', 'R', 60, 74), mx('r2', 'R', 2, 70), mx('l1', 'L', 1, 55)];
      const b2 = healthyBestMax('R', g);
      DB.sessions = [mx('r0', 'R', 80, 80), mx('l1', 'L', 1, 55)];
      const b3 = healthyBestMax('R', g);
      return { d1, b1, b2, b3, badge: allTimeBestMax('R', g) };
    }""")
    check(r['b1'] == 74 and r['d1']['ok'] == 74 and r['d1']['inj'] == 55, 'an off day (70) does not lower the reference: best of 6 weeks, 74 kg')
    check(r['b2'] == 70, 'a peak older than 6 weeks does not count: 70 kg')
    check(r['b3'] == 80, 'nothing in 6 weeks: the latest one, 80 kg')
    check(r['badge'] == 80, 'badges still use the best ever')
    no_errors(page, 'healthy reference')
    page.close()


def main():
    update = '--update' in sys.argv
    with App() as app:
        print('snapshots:')
        compare_snapshots(take_snapshots(app), update)
        flow_level_popup(app)
        flow_both_hands(app, injured=False)
        flow_both_hands(app, injured=True)
        flow_both_hands(app, injured=False, stop_after_first=True)
        flow_both_at_once_and_edit(app)
        flow_discard(app)
        flow_forms(app)
        flow_kilter_import(app)
        flow_warmup_resume(app)
        flow_push_goal(app)
        flow_rehab_step_back(app)
        flow_effort_and_load(app)
        flow_training_repeaters(app)
        flow_healthy_reference(app)
    print(f'\n{"ALL PASSED" if not failures else str(len(failures)) + " FAILED"}')
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
