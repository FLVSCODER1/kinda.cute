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
        if self.command == 'POST' and self.path == '/api/privacy':
            prefs = json.loads(self.rfile.read(int(self.headers['Content-Length']))).get('preferences', prefs)
        self.wfile.write(json.dumps({
            '/api/session': dict(idToken='sample', role='student', email='sample@student.allenisd.org'),
            '/api/profile': dict(profile=dict(displayName='Sample', interests=[], age=16, photo='')),
            '/api/verification': dict(verification=dict(status='approved')),
            '/api/enrollment': dict(status='available'),
            '/api/daily-seven': dict(availability='pilot_closed', profiles=[]),
            '/api/privacy': dict(status='open', withdrawn=0, preferences=prefs, requests=[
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
        page.set_default_timeout(8000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('dialog', lambda d:d.accept())
        page.goto(student)
        page.fill('#account-email','sample@student.allenisd.org')
        page.fill('#account-password','mock-test-only')
        page.click('#auth-submit')
        page.click('[data-view=settings]')
        if os.environ.get('SETTINGS_SCREENSHOTS'):
            page.locator('#daily-seven-panel').screenshot(path=f'/workspace/settings-{width}.png')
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
        page.select_option('#help-kind','privacy')
        page.click('#send-help')
        page.get_by_text('Request status',exact=False).wait_for()
        page.click('#check-help')
        page.locator('#help-list li').wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.click('#deletion-settings summary')
        page.click('#request-deletion')
        page.locator('#deletion-status').get_by_text('Request status', exact=False).wait_for()
        page.click('#daily-sign-out')
        assert not page.locator('#privacy-panel').is_visible()
        assert page.locator('#help-list').inner_text()==''
        page.route('**/api/profile', lambda route: route.fulfill(json={'profile': None}))
        page.fill('#account-email','second@student.allenisd.org')
        page.fill('#account-password','mock-test-only')
        page.click('#auth-submit')
        page.locator('#setup-settings #privacy-panel').wait_for()
        assert not page.is_visible('#verification-settings')
        assert not page.locator('#deletion-status').inner_text()
        page.click('#sign-out')
        page.goto(moderator)
        page.click('[data-type=privacy]')
        page.get_by_text('Escalate',exact=True).click()
        page.get_by_text('Mark reviewed',exact=True).click()
        page.get_by_text('No pending requests.',exact=False).wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not errors,errors
        print(width,'OK')
        page.close()
    browser.close()
