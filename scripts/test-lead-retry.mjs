// Offline regression: no Google, Sheets, or email service is contacted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { createContext, runInContext } from 'node:vm';

const originalService = readFileSync(new URL('../src/services/sheetsService.ts', import.meta.url), 'utf8');
const client = stripTypeScriptTypes(originalService
  .replace(/^import .*;$/gm, '')
  .replace(/^export /gm, ''));
const receiver = readFileSync(new URL('../google-apps-script.js', import.meta.url), 'utf8');
const rows = [['Timestamp', 'Type', 'Name', 'Email', 'Agency', 'Plan', 'Message', 'WantsDemo']];
const notifications = [];
const deliveredIds = [];
const storage = new Map();
let locked = false;
let loseResponses = 0;
let failWrite = false;
let failMail = false;
let onNextFetch;
const sheet = {
  getLastRow: () => rows.length,
  getLastColumn: () => Math.max(...rows.map(r => r.length)),
  getRange(row, column, height = 1, width = 1) {
    const api = {
      getValues: () => [Array.from({ length: width }, (_, i) => rows[row - 1]?.[column - 1 + i] ?? '')],
      setValue: value => {
        assert(locked);
        rows[row - 1][column - 1] = value;
        return api;
      },
      setFontWeight: () => api,
      setBackground: () => api,
      createTextFinder: value => ({
        matchEntireCell: exact => ({
          findNext: () => {
            assert(locked && exact && column === 9 && width === 1);
            return rows.slice(row - 1, row - 1 + height).find(r => r[column - 1] === value) ?? null;
          },
        }),
      }),
    };
    return api;
  },
  appendRow(row) {
    assert(locked);
    if (failWrite) throw new Error('Simulated Sheet write error');
    rows.push(row);
  },
};
let configuredRecipient = null;
const mailLogs = [];
const server = createContext({
  sheet,
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => configuredRecipient }) },
  SpreadsheetApp: { flush: () => assert(locked) },
  LockService: {
    getScriptLock: () => ({
      waitLock() { assert(!locked); locked = true; },
      releaseLock() { assert(locked); locked = false; },
    }),
  },
  MailApp: { sendEmail(...args) { assert(!locked); notifications.push(args); if (failMail) throw new Error('Simulated mail error'); } },
  Logger: { log(message) { mailLogs.push(message); } },
});
const save = runInContext(receiver + '\ngetOrCreateSheet = () => sheet; addLead;', server);
const browser = createContext({
  GOOGLE_SCRIPT_URL: 'https://dummy.test',
  IS_TRAVELIQ_STAGING: false,
  crypto,
  TextEncoder,
  setTimeout: fn => fn(),
  localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  fetch: async (_url, options) => {
    const { action, payload } = JSON.parse(options.body);
    assert.equal(action, 'addLead');
    deliveredIds.push(payload.lead.submissionId);
    const result = save(payload.lead);
    if (onNextFetch) {
      const run = onNextFetch;
      onNextFetch = undefined;
      run();
    }
    if (loseResponses > 0) {
      loseResponses--;
      throw new Error('Simulated lost acknowledgement after save');
    }
    return { ok: true, json: async () => result };
  },
});
const { postToSheet, addPendingLead, flushPendingLeads, getPendingLeads } =
  runInContext(client + '\n({ postToSheet, addPendingLead, flushPendingLeads, getPendingLeads });', browser);
const base = { timestamp: '2026-12-21T12:00:00.000Z', email: 'qa@example.com', type: 'Demo Request' };
const one = { ...base, submissionId: crypto.randomUUID() };
loseResponses = 1;
assert.equal(await postToSheet('addLead', { lead: one }), true);
assert.deepEqual(deliveredIds, [one.submissionId, one.submissionId]);
assert.equal(rows.length, 2);
assert.equal(notifications.length, 1);
assert.equal(notifications[0][0], 'hey@traveliq.biz');

configuredRecipient = '  isolated-qa@example.com  ';
const two = { ...base, message: 'TEST ONLY: TIQ-QA-OVERRIDE', submissionId: crypto.randomUUID() };
loseResponses = 3;
assert.equal(await postToSheet('addLead', { lead: two }), false);
addPendingLead(two);
addPendingLead(two);
assert.equal(getPendingLeads().length, 1);
const three = { ...base, submissionId: crypto.randomUUID() };
onNextFetch = () => addPendingLead(three);
assert.equal(await flushPendingLeads(), 1);
assert.equal(getPendingLeads().length, 1);
assert.equal(getPendingLeads()[0].submissionId, three.submissionId);
assert.equal(rows.length, 3);
assert.equal(notifications.length, 2);
assert.equal(notifications[1][0], 'isolated-qa@example.com');
assert.match(notifications[1][2], /TIQ-QA-OVERRIDE/);
configuredRecipient = '  ';
assert.equal(rows[1][0], rows[2][0]); // Same timestamp but distinct submissions.
assert.equal(await flushPendingLeads(), 1);
assert.equal(rows.length, 4);
assert.equal(notifications[2][0], 'hey@traveliq.biz');

// A legacy queued record can be replayed concurrently or lose every response.
const old = { ...base, timestamp: '2026-12-20T12:00:00.000Z' };
addPendingLead(old);
loseResponses = 3;
assert.equal(await flushPendingLeads(), 0);
assert.equal(getPendingLeads().length, 1);
const legacyId = deliveredIds.at(-1);
assert.match(legacyId, /^legacy-[a-f0-9]{64}$/);
await Promise.all([flushPendingLeads(), flushPendingLeads()]);
assert.equal(getPendingLeads().length, 0);
assert.equal(deliveredIds.at(-1), legacyId);
assert.equal(rows.length, 5);
assert.equal(notifications.length, 4);

const four = { ...base, submissionId: crypto.randomUUID() };
failWrite = true;
assert.equal(await postToSheet('addLead', { lead: four }), false);
assert.equal(notifications.length, 4);
assert.equal(locked, false);
failWrite = false;

failMail = true;
loseResponses = 1;
assert.equal(await postToSheet('addLead', { lead: four }), true);
assert.equal(rows.length, 6);
assert.equal(notifications.length, 5);
assert(mailLogs.some(message => message.includes('Email notification failed: Error: Simulated mail error')));
assert.equal(save({ ...base, submissionId: 'bad-id' }).success, false);
assert.equal(rows.length, 6);
console.log('Passed: lost response, full queue replay, distinct IDs, concurrent legacy replay, failed write, failed mail, and default/overridden notification recipients.');

// Simulate a Cloudflare branch alias serving successive builds on one origin.
const previewStorage = new Map();
const previewCalls = [];
const legacyKey = 'traveliq_pending_leads';
const oldPreviewLead = { ...base, message: 'Pre-fix preview attempt' };
previewStorage.set(legacyKey, JSON.stringify([oldPreviewLead]));
function previewClient(endpoint, staging = true) {
  const context = createContext({
    GOOGLE_SCRIPT_URL: endpoint,
    IS_TRAVELIQ_STAGING: staging,
    crypto, TextEncoder,
    setTimeout: fn => fn(),
    localStorage: {
      getItem: key => previewStorage.get(key),
      setItem: (key, value) => previewStorage.set(key, value),
    },
    fetch: async (url, options) => {
      previewCalls.push({ url, lead: JSON.parse(options.body).payload.lead });
      return { ok: true, json: async () => ({ success: true }) };
    },
  });
  return runInContext(client + '\n({ postToSheet, addPendingLead, flushPendingLeads, getPendingLeads });', context);
}
const disabled = previewClient('');
const disabledLead = { ...base, message: 'Disabled-preview attempt' };
assert.equal(await disabled.postToSheet('addLead', { lead: disabledLead }), false);
disabled.addPendingLead(disabledLead);
assert.equal(disabled.getPendingLeads().length, 0);
assert.equal(await disabled.flushPendingLeads(), 0);
assert.equal(previewStorage.size, 1);
assert.equal(previewStorage.get(legacyKey), JSON.stringify([oldPreviewLead]));
assert.equal(previewCalls.length, 0);

const first = previewClient('https://dummy.test/first');
assert.equal(await first.flushPendingLeads(), 0);
assert.equal(previewCalls.length, 0);
const testLead = { ...base, submissionId: crypto.randomUUID(), message: 'TEST ONLY' };
first.addPendingLead(testLead);
assert.equal(first.getPendingLeads().length, 1);
assert.equal(await previewClient('https://dummy.test/second').flushPendingLeads(), 0);
assert.equal(await previewClient('').flushPendingLeads(), 0);
assert.equal(previewCalls.length, 0);
assert.equal(await previewClient('https://dummy.test/first').flushPendingLeads(), 1);
assert.equal(previewCalls.length, 1);
assert.equal(previewCalls[0].lead.submissionId, testLead.submissionId);
assert.equal(previewCalls[0].url, 'https://dummy.test/first');
assert.equal(previewStorage.get(legacyKey), JSON.stringify([oldPreviewLead]));
// Production's established queue is unaffected in its own browser origin.
assert.equal(await previewClient('https://dummy.test/prod', false).flushPendingLeads(), 1);
assert.equal(previewCalls.length, 2);
assert.equal(previewCalls[1].lead.message, oldPreviewLead.message);
console.log('Passed: disabled preview does not queue, legacy preview data is not imported, test receivers are isolated, and production replay is preserved.');
