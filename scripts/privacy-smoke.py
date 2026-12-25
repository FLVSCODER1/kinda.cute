"""Optional local UI regression test. Requires Playwright Python and Chromium."""
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import json
import os
from shutil import which
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        self.do_GET()

    def do_GET(self):
        if not self.path.startswith('/api/'):
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.end_headers()
        prefs = dict(globalPrivacy=False, muteAll=False, quietHours=dict(start=1320, end=420),
                     categories=dict(matches=True, messages=True, checkins=True))
        action = None
        if self.command == 'POST' and self.path == '/api/privacy':
            payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            prefs = payload.get('preferences', prefs)
            action = payload.get('action')
        self.wfile.write(json.dumps({
            '/api/session': dict(idToken='sample', role='student', email='sample@student.allenisd.org'),
            '/api/profile': dict(profile=dict(displayName='Sample', interests=[], age=16, photo='')),
            '/api/verification': dict(verification=dict(status='approved')),
            '/api/enrollment': dict(status='available'),
            '/api/daily-seven': dict(availability='pilot_closed', profiles=[]),
            '/api/privacy': dict(history=[dict(version='1',at=1800000000000)] if action == 'acknowledge' else [],
                                 sessions=[dict(current=True, started=1800000000000, until=1800003600000)],
                                 pausedUntil=4102444800000 if action == 'pause-changes' else None, status={'erase': 'deleted', 'signout-all': 'revoked'}.get(action, 'open'),
                                 account={'email': 'sample@example.invalid'}, withdrawn=0, preferences=prefs, requests=[
                dict(kind='privacy', state='open', created=1800000000000)]),
        }.get(self.path, {})).encode())


def serve(directory):
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Fixture, directory=directory))
    Thread(target=server.serve_forever, daemon=True).start()
    return 'http://127.0.0.1:' + str(server.server_port)


student = serve(root / 'dist')
moderator = serve(root / 'moderator/dist')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=which('chromium'),args=['--disable-dev-shm-usage'])
    for width in [360,1280]:
        page=browser.new_page(viewport={'width':width,'height':780},service_workers='block')
        page.set_default_timeout(15000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog', lambda d:d.accept())
        page.goto(student)
        page.click('footer [data-privacy]')
        page.locator('#privacy-notice[open]').wait_for()
        page.keyboard.press('Escape')
        assert not page.is_visible('#privacy-notice')
        page.click('#account-mode')
        assert not page.locator('#privacy-ack').evaluate('(field) => field.checkValidity()')
        page.check('#privacy-ack')
        page.click('#account-mode')
        assert not page.is_checked('#privacy-ack')
        page.context.set_offline(True)
        page.locator('#offline-banner').wait_for()
        page.context.set_offline(False)
        page.locator('#offline-banner').wait_for(state='hidden')
        page.fill('#account-email','sample@example.invalid')
        page.click('#recover-password')
        page.locator('#email-guidance').wait_for()
        assert page.evaluate("document.activeElement.id === 'account-email'")
        page.fill('#account-email','sample@student.allenisd.org')
        assert not page.is_visible('#email-guidance')
        page.fill('#account-password','mock-test-only')
        page.click('#toggle-password')
        assert page.get_attribute('#account-password','type') == 'text'
        held = []
        page.route('**/api/session', lambda route: held.append(route), times=1)
        with page.expect_request('**/api/session'):
            page.click('#recover-password')
        assert page.is_disabled('#auth-submit') and page.is_disabled('#account-mode')
        assert page.is_disabled('#account-email') and page.is_disabled('#recover-password')
        assert held[0].request.post_data_json == {'action':'recover', 'email':'sample@student.allenisd.org'}
        held[0].fulfill(status=202, json={'status':'received'})
        page.get_by_text('If your school email is registered', exact=False).wait_for()
        assert page.input_value('#account-password') == ''
        page.fill('#account-password','mock-test-only')
        assert page.get_attribute('#account-password','type') == 'password'
        page.click('#auth-submit')
        page.locator('#app-sessions p').wait_for(state='attached')
        assert page.is_enabled('button[data-view=me]')
        assert not page.is_visible('#account-form')
        page.route('**/api/privacy', lambda route: route.fulfill(status=503, json={'status':'unavailable'}), times=1)
        page.click('button[data-view=settings]')
        with page.expect_request('**/api/privacy') as retry:
            page.get_by_text('Retry loading settings', exact=True).click()
        assert retry.value.method == 'GET'
        page.locator('#app-sessions p').wait_for(state='attached')
        assert page.input_value('#account-password') == ''
        if os.environ.get('SETTINGS_SCREENSHOTS'):
            page.locator('#daily-seven-panel').screenshot(path=f'/workspace/settings-{width}.png')
        page.click('#display-settings summary')
        page.select_option('#theme-mode','dark')
        page.check('#reduce-motion')
        assert page.locator('html.dark.reduce-motion').count() == 1
        page.click('#display-settings summary')
        if os.environ.get('SETTINGS_SCREENSHOTS'):
            page.locator('#daily-seven-panel').screenshot(path=f'/workspace/dark-{width}.png')
        page.click('#security-settings summary')
        page.get_by_text('This session · started',exact=False).wait_for()
        page.click('#record-notice')
        page.get_by_text('Acknowledgment saved.',exact=True).wait_for()
        assert not page.is_visible('#record-notice')
        page.click('#pause-changes')
        page.locator('#resume-changes').wait_for()
        page.click('#resume-changes')
        page.get_by_text('Changes resumed.', exact=True).wait_for()
        with page.expect_download() as private_file:
            page.click('#export-account')
        assert json.loads(private_file.value.path().read_text()) == {'email': 'sample@example.invalid'}
        private_file.value.delete()
        page.click('#verification-settings summary')
        page.locator('#enrollment-screenshot').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.click('#withdraw')
        page.get_by_text('No pending reviews found.', exact=True).wait_for()
        page.click('#notifications-settings summary')
        page.check("[name=muteAll]")
        page.click("#alert-settings button")
        page.get_by_text("Notification preferences saved.").wait_for()
        assert page.is_checked("[name=muteAll]")
        page.click('#support-settings summary')
        page.select_option('#help-kind','safety')
        page.select_option('#help-topic','Threat or immediate danger')
        assert page.is_visible('#help-urgent')
        page.select_option('#help-kind','privacy')
        assert not page.is_visible('#help-urgent')
        page.click('#send-help')
        page.get_by_text('Request status',exact=False).wait_for()
        page.click('#check-help')
        page.locator('#help-list li').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.click('#deletion-settings summary')
        page.click('#request-deletion')
        page.locator('#deletion-status').get_by_text('Request status', exact=False).wait_for()
        page.fill('#erase-confirm', 'DELETE')
        page.locator('#erase-account:enabled').wait_for()
        page.click('#security-settings summary')
        assert page.input_value('#erase-confirm') == ''
        page.click('#revoke-sessions')
        page.get_by_text('Sessions revoked.', exact=False).wait_for()
        assert not page.locator('#privacy-panel').is_visible()
        assert page.locator('#help-list').inner_text()==''
        page.route('**/api/profile', lambda route: route.fulfill(json={'profile': None}))
        page.fill('#account-email','second@student.allenisd.org')
        page.fill('#account-password','mock-test-only')
        page.click('#auth-submit')
        page.locator('#setup-settings #privacy-panel').wait_for()
        assert not page.is_visible('#verification-settings')
        assert not page.locator('#deletion-status').inner_text()
        page.click('#deletion-settings summary')
        assert not page.is_enabled('#erase-account')
        page.fill('#erase-confirm','DELETE')
        page.click('#erase-account')
        page.get_by_text('Your account and primary records were deleted.').wait_for()
        page.add_init_script("Object.defineProperty(window, 'localStorage', {get() {throw new Error('blocked')}})")
        page.reload()
        page.fill('#account-email','second@student.allenisd.org')
        page.fill('#account-password','mock-test-only')
        page.click('#auth-submit')
        page.click('#display-settings summary')
        page.select_option('#theme-mode','dark')
        page.get_by_text('Storage is blocked.', exact=False).wait_for()
        page.clock.install()
        page.click('#security-settings summary')
        page.select_option('#idle-minutes','5')
        page.clock.fast_forward(245000)
        page.locator('#idle-warning[open]').wait_for()
        page.click('#stay-active')
        page.clock.fast_forward(301000)
        page.get_by_text('Signed out after inactivity.').wait_for()
        page.goto(moderator)
        page.click('[data-type=privacy]')
        page.select_option('[aria-label="Priority"]', '3')
        page.get_by_text('0 of 1 in this batch').wait_for()
        page.get_by_text('Clear filters',exact=True).click()
        assert page.evaluate("document.activeElement.getAttribute('aria-label') === 'Category'")
        assert page.input_value('[aria-label="Priority"]') == ''
        page.select_option('[aria-label="Category"]', 'safety')
        page.get_by_text('0 of 1 in this batch').wait_for()
        page.select_option('[aria-label="Category"]', 'privacy')
        page.click('.case-list button')
        page.get_by_text('Assign to me for 30 minutes',exact=True).click()
        page.select_option('[aria-label="Case status"]', 'mine')
        page.click('.case-list button')
        page.get_by_text('Release assignment',exact=True).click()
        page.click('.case-list button')
        page.get_by_text('Escalate',exact=True).click()
        page.click('.case-list button')
        page.select_option('select[aria-label="Response when marking reviewed"]', 'followup')
        page.get_by_text('Mark reviewed',exact=True).click()
        page.get_by_text('No pending requests.',exact=False).wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.click('[data-type=resolved]')
        page.click('.case-list button')
        page.get_by_text('Case activity', exact=True).wait_for()
        assert not page.is_visible('button:has-text("Mark reviewed")')
        page.click('[data-type=history]')
        page.get_by_text('Recent review activity').wait_for()
        page.get_by_text('Staff ID · sample-reviewer').wait_for()
        page.fill('[aria-label="Search recent events"]','missing')
        page.get_by_text('0 of 1 recent events').wait_for()
        assert page.get_by_text('Export visible audit events', exact=True).is_disabled()
        page.fill('[aria-label="Search recent events"]','reviewer')
        page.get_by_text('1 of 1 recent events').wait_for()
        with page.expect_download() as audit_file:
            page.get_by_text('Export visible audit events', exact=True).click()
        audit = json.loads(audit_file.value.path().read_text())
        assert len(audit) == 1 and set(audit[0]) == {'action','actor','at'}
        audit_file.value.delete()
        page.keyboard.press('Escape')
        assert not page.is_visible('.audit-log')
        page.click("[data-type=maintenance]")
        page.get_by_text("3 expired records identified. No records removed.").wait_for()
        assert not errors,errors
        print(width,'OK')
        page.close()
    # An unrelated case in the middle of a batch must stay out of filtered navigation.
    page = browser.new_page(viewport={'width':320,'height':700})
    client = (root / 'moderator/dist/client.mjs').read_text()
    client += '''
for (const [kind, topic] of [['support','Technical issue'],['privacy','Stored evidence']]) {
      cases.privacy.push({...cases.privacy[0], kind, topic, id:topic})
    }'''
    page.route('**/client.mjs', lambda route: route.fulfill(body=client,content_type='text/javascript'))
    page.goto(moderator)
    page.click('[data-type=privacy]')
    page.select_option('[aria-label="Category"]','privacy')
    page.get_by_text('2 of 3 in this batch').wait_for()
    page.get_by_text('Data correction',exact=True).click()
    page.get_by_text('Next request',exact=True).click()
    page.get_by_text('Topic · Stored evidence',exact=True).wait_for()
    page.get_by_text('Back to list',exact=True).click()
    assert page.input_value('[aria-label="Category"]') == 'privacy'
    assert page.locator('.case-list button:focus b').inner_text() == 'Stored evidence'
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.close()
    print('Filtered keyboard navigation OK')
    # Exercise the real installed worker separately from the mocked UI flows.
    page = browser.new_page(service_workers='allow')
    page.goto(student)
    page.wait_for_function('!!navigator.serviceWorker.controller')
    page.evaluate('''async () => {
        await fetch('/app.css?fixture=private')
        await fetch('/api/profile')
        await fetch('/app.css', {headers:{Authorization:'Bearer fixture'}})
    }''')
    keys = page.evaluate('''async () => (await Promise.all((await caches.keys()).map(async name =>
        (await (await caches.open(name)).keys()).map(r => [r.url, r.headers.has('Authorization')])
    ))).flat()''')
    assert keys and all('?' not in url and '/api/' not in url and not auth for url, auth in keys)
    page.context.set_offline(True)
    page.reload()
    page.locator('#offline-banner').wait_for()
    page.click('footer [data-privacy]')
    page.locator('#privacy-notice[open]').wait_for()
    print('Offline reload and cache privacy OK')
    browser.close()
