'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');

globalThis.window = {};
const rules = require('./rules.js');
const browserExport = globalThis.window.SpeedRules;
delete globalThis.window;

const {
  DEFAULT_CONFIG, normalizeEmail, normalizePhone, classifyLead, inServiceArea, localHour,
  isOfficeOpen, isQuietHours, slaStatus, isDuplicate, autoReply, processInbound, summarize,
} = rules;

const businessHours = '2026-01-05T15:00:00Z'; // 10:00 local
const quietHours = '2026-01-06T03:00:00Z'; // 22:00 local on the previous day
const opening = '2026-01-06T12:00:00Z'; // 07:00 local

test('exports the same API through CommonJS and window.SpeedRules', () => {
  assert.equal(browserExport, rules);
  assert.equal(DEFAULT_CONFIG.utcOffsetHours, -5);
});

test('normalizes and validates email addresses', () => {
  assert.equal(normalizeEmail('  Alex+HVAC@Example.COM  '), 'alex+hvac@example.com');
  for (const input of [undefined, 123, '', 'alex@example', 'alex@@example.com', 'alex..b@example.com']) {
    assert.equal(normalizeEmail(input), '');
  }
});

test('normalizes US phone formats and rejects invalid numbers', () => {
  assert.equal(normalizePhone(' +1 (614) 555-0130 '), '6145550130');
  assert.equal(normalizePhone('614.555.0130'), '6145550130');
  assert.equal(normalizePhone(6145550130), '6145550130');
  for (const input of [undefined, '', '555-0130', '26145550130', '614-555-0130 ext 2']) {
    assert.equal(normalizePhone(input), '');
  }
});

test('classifies emergency repair language as hot even without a budget', () => {
  for (const message of [
    'We have no heat', 'We have no cooling', 'No A/C', 'AC not working in a heat wave',
    'The air conditioner is not working in extreme heat', 'Water leak', 'Water is leaking',
    'Burning smell', 'Emergency', 'Please come today', 'ASAP',
  ]) {
    const classification = classifyLead({ message });
    assert.equal(classification.urgency, 'emergency', message);
    assert.equal(classification.tier, 'hot', message);
  }
  assert.equal(classifyLead({ message: 'We have no heat' }).jobType, 'repair');
});

test('classifies near-term language as soon', () => {
  for (const timeline of ['this week', '2-3 days', 'within 2 days']) {
    const classification = classifyLead({ message: 'Repair request', budget: 600, timeline });
    assert.equal(classification.urgency, 'soon');
    assert.equal(classification.tier, 'warm');
  }
});

test('classifies an AC that stopped cooling with a same-day request as a hot repair', () => {
  const message = 'Our AC stopped cooling this morning. It is 95 degrees and we have a baby at home. Need someone today.';
  const classification = classifyLead({ message });
  assert.equal(classification.jobType, 'repair');
  assert.equal(classification.urgency, 'emergency');
  assert.equal(classification.tier, 'hot');
});

test('classifies a rattling heat pump needed this week as a warm repair without a budget', () => {
  const message = 'Heat pump is making a loud rattling noise. Want someone to look at it this week.';
  const classification = classifyLead({ message, timeline: 'this week' });
  assert.equal(classification.jobType, 'repair');
  assert.equal(classification.urgency, 'soon');
  assert.equal(classification.tier, 'warm');
});

test('recognizes repair symptoms without an explicit repair request', () => {
  const symptoms = [
    'stopped cooling', 'not cooling', 'blowing warm', "won't turn on", 'won’t turn on',
    'no heat', 'loud noise', 'rattling noise', 'banging noise', 'grinding noise', 'leaking',
    'frozen coil', 'thermostat not working', 'short cycling',
  ];
  for (const message of symptoms) {
    assert.equal(classifyLead({ message }).jobType, 'repair', message);
  }
});

test('classifies quote, estimate, next month, and remodel as planned', () => {
  for (const message of ['Quote please', 'Can I get an estimate?', 'Next month', 'We are planning a remodel']) {
    assert.equal(classifyLead({ message }).urgency, 'planned');
  }
});

test('flags gas smells and puts the gas safety line first in the reply', () => {
  const lead = { message: 'It smells like gas near the furnace.' };
  const classification = classifyLead(lead);
  assert.equal(classification.urgency, 'emergency');
  assert.equal(classification.safety, true);
  assert.ok(classification.reasons.some((reason) => /leave the home.*call.*gas utility/i.test(reason)));
  const reply = autoReply(lead, classification, quietHours);
  assert.match(reply.body.split('\n')[0], /leave the home.*call.*gas utility/i);
  assert.equal(reply.sendNow, true);
});

test('uses inclusive budget and timeline boundaries for a hot project', () => {
  const replacement = classifyLead({ message: 'Replace furnace', budget: '$4,000', timeline: '2 weeks' });
  const install = classifyLead({ message: 'Install a heat pump', budget: '4k', timeline: 14 });
  assert.equal(replacement.jobType, 'replacement');
  assert.equal(install.jobType, 'install');
  assert.equal(replacement.tier, 'hot');
  assert.equal(install.tier, 'hot');
  assert.equal(classifyLead({ message: 'Replace furnace', budget: 3999, timeline: 14 }).tier, 'warm');
  assert.equal(classifyLead({ message: 'Replace furnace', budget: 4000, timeline: 15 }).tier, 'warm');
});

test('makes maintenance, planned repairs without a budget, and plans beyond 60 days cold', () => {
  const maintenance = classifyLead({ message: 'Seasonal tune-up', budget: 500, timeline: 3 });
  assert.equal(maintenance.jobType, 'maintenance');
  assert.equal(maintenance.tier, 'cold');
  assert.equal(classifyLead({ message: 'Repair furnace', timeline: 'this week' }).tier, 'warm');
  assert.equal(classifyLead({ message: 'Repair furnace', timeline: 'next month' }).tier, 'cold');
  assert.equal(classifyLead({ message: 'Install heat pump', budget: 5000, timeline: 61 }).tier, 'cold');
  assert.equal(classifyLead({ message: 'Install heat pump', budget: 5000, timeline: 60 }).tier, 'warm');
});

test('handles missing and garbage classification input', () => {
  const fallback = { tier: 'cold', score: 0, jobType: 'unknown', urgency: 'planned', reasons: ['Not enough information'] };
  for (const input of [undefined, null, true, 'garbage', {}, { message: 'xyzzy', timeline: 'banana', budget: {} }]) {
    assert.deepEqual(classifyLead(input), fallback);
  }
});

test('explains every awarded point and keeps the score in range', () => {
  const lead = { message: 'Replace furnace ASAP', budget: '$6,000', timeline: 'today' };
  const classification = classifyLead(lead);
  const points = classification.reasons.map((reason) => Number(reason.match(/\(\+(\d+)\)$/)?.[1]));
  assert.ok(points.length > 1);
  assert.ok(points.every((point) => point > 0));
  assert.equal(points.reduce((sum, point) => sum + point, 0), classification.score);
  assert.ok(classification.score > 0 && classification.score <= 100);
});

test('matches only a five-digit ZIP in the configured service area', () => {
  assert.equal(inServiceArea(' 43004 '), true);
  assert.equal(inServiceArea(43215), true);
  assert.equal(inServiceArea('43004-1234'), false);
  assert.equal(inServiceArea('99999'), false);
  assert.equal(inServiceArea(null), false);
  assert.equal(inServiceArea('99999', { serviceZips: ['99999'] }), true);
});

test('uses the fixed offset year-round and accepts a configured offset', () => {
  assert.equal(localHour(quietHours), 22);
  assert.equal(localHour('2026-07-05T12:00:00Z'), 7);
  assert.equal(localHour('2026-07-05T12:00:00Z', { utcOffsetHours: 5.5 }), 17);
});

test('includes opening and quiet-start hours and excludes their end hours', () => {
  assert.equal(isOfficeOpen('2026-01-06T11:59:59Z'), false);
  assert.equal(isOfficeOpen(opening), true);
  assert.equal(isOfficeOpen('2026-01-06T23:59:59Z'), true);
  assert.equal(isOfficeOpen('2026-01-07T00:00:00Z'), false);
  assert.equal(isQuietHours('2026-01-06T01:59:59Z'), false);
  assert.equal(isQuietHours('2026-01-06T02:00:00Z'), true);
  assert.equal(isQuietHours('2026-01-06T11:59:59Z'), true);
  assert.equal(isQuietHours(opening), false);
});

test('starts emergency SLA at receipt after hours and reports ok before 80 percent', () => {
  const lead = { receivedAt: quietHours, urgency: 'emergency' };
  assert.deepEqual(slaStatus(lead, '2026-01-06T03:03:59Z'), { state: 'ok', elapsedSec: 239, targetSec: 300, escalate: false });
});

test('warns at 80 percent and through the exact SLA target', () => {
  const lead = { receivedAt: businessHours, urgency: 'soon' };
  assert.deepEqual(slaStatus(lead, '2026-01-05T15:12:00Z'), { state: 'warn', elapsedSec: 720, targetSec: 900, escalate: false });
  assert.deepEqual(slaStatus(lead, '2026-01-05T15:15:00Z'), { state: 'warn', elapsedSec: 900, targetSec: 900, escalate: false });
});

test('breaches after target and escalates only after the escalation threshold', () => {
  const lead = { receivedAt: businessHours, urgency: 'soon' };
  assert.deepEqual(slaStatus(lead, '2026-01-05T15:15:01Z'), { state: 'breach', elapsedSec: 901, targetSec: 900, escalate: false });
  assert.equal(slaStatus(lead, '2026-01-05T15:20:00Z').escalate, false);
  assert.equal(slaStatus(lead, '2026-01-05T15:20:01Z').escalate, true);
});

test('stops SLA timing and escalation at the first human reply', () => {
  const lead = { receivedAt: businessHours, urgency: 'emergency', firstHumanReplyAt: '2026-01-05T15:06:00Z' };
  assert.deepEqual(slaStatus(lead, opening), { state: 'replied', elapsedSec: 360, targetSec: 300, escalate: false });
});

test('starts a 22:00 non-emergency receipt at 07:00 the next day', () => {
  const lead = { receivedAt: quietHours, urgency: 'planned' };
  for (const now of ['2026-01-06T11:59:59Z', opening]) {
    assert.deepEqual(slaStatus(lead, now), { state: 'ok', elapsedSec: 0, targetSec: 3600, escalate: false });
  }
  assert.equal(slaStatus(lead, '2026-01-06T12:01:01Z').elapsedSec, 61);
});

test('starts a pre-opening receipt that same day and allows an earlier human reply', () => {
  const lead = { receivedAt: '2026-01-06T10:00:00Z', urgency: 'soon' };
  assert.equal(slaStatus(lead, '2026-01-06T12:08:00Z').elapsedSec, 480);
  assert.deepEqual(slaStatus({ ...lead, firstHumanReplyAt: '2026-01-06T10:10:00Z' }, opening), {
    state: 'replied', elapsedSec: 0, targetSec: 900, escalate: false,
  });
});

test('honors custom SLA and escalation thresholds', () => {
  const lead = { receivedAt: businessHours, urgency: 'emergency' };
  const config = { slaMinutes: { emergency: 2 }, escalateAfterMinutes: { emergency: 3 } };
  assert.deepEqual(slaStatus(lead, '2026-01-05T15:03:01Z', config), { state: 'breach', elapsedSec: 181, targetSec: 120, escalate: true });
});

test('finds an email duplicate despite whitespace and case differences', () => {
  const existing = [{ id: 'original', email: 'casey@example.com', receivedAt: businessHours }];
  assert.deepEqual(isDuplicate({ email: ' CASEY@example.com ' }, existing, quietHours), { duplicate: true, matchId: 'original' });
});

test('finds a phone duplicate despite different formats', () => {
  const existing = [{ id: 'phone', phone: '(614) 555-0130', receivedAt: businessHours }];
  assert.deepEqual(isDuplicate({ phone: '+1-614-555-0130' }, existing, quietHours), { duplicate: true, matchId: 'phone' });
});

test('does not match different people or empty and invalid contact fields', () => {
  const existing = [
    { id: 'different', email: 'other@example.com', phone: '6145550131', receivedAt: businessHours },
    { id: 'empty', email: '', phone: '', receivedAt: businessHours },
    { id: 'invalid', email: 'invalid', phone: '123', receivedAt: businessHours },
  ];
  for (const lead of [{ email: 'casey@example.com', phone: '6145550130' }, {}, { email: 'invalid', phone: '123' }]) {
    assert.deepEqual(isDuplicate(lead, existing, quietHours), { duplicate: false, matchId: null });
  }
});

test('includes the 72-hour boundary and ignores future and older records', () => {
  const lead = { email: 'casey@example.com' };
  const older = { ...lead, id: 'old', receivedAt: '2026-01-02T14:59:59Z' };
  const future = { ...lead, id: 'future', receivedAt: '2026-01-05T15:00:01Z' };
  const boundary = { ...lead, id: 'boundary', receivedAt: '2026-01-02T15:00:00Z' };
  const newer = { ...lead, id: 'newer', receivedAt: '2026-01-05T14:00:00Z' };
  assert.deepEqual(isDuplicate(lead, [older, future], businessHours), { duplicate: false, matchId: null });
  assert.deepEqual(isDuplicate(lead, [older, future, newer, boundary], businessHours), { duplicate: true, matchId: 'boundary' });
});

test('holds non-emergency email with a scheduling note during quiet hours', () => {
  const lead = { message: 'Maintenance request' };
  const classification = classifyLead(lead);
  const held = autoReply(lead, classification, quietHours);
  assert.equal(held.channel, 'email');
  assert.equal(held.sendNow, false);
  assert.equal(held.holdReason, 'quiet hours');
  assert.match(held.body, /scheduled for delivery after quiet hours/i);
  assert.equal(autoReply(lead, classification, opening).sendNow, true);
});

test('sends an emergency email during quiet hours', () => {
  const lead = { message: 'No heat' };
  const reply = autoReply(lead, classifyLead(lead), quietHours);
  assert.equal(reply.sendNow, true);
  assert.equal(reply.holdReason, null);
  assert.match(reply.body, /Ridgeline Heating & Air/);
});

test('replies summarize the work without guarantees, prices, or arrival promises', () => {
  const messages = ['Repair furnace', 'Replace furnace', 'Install a heat pump', 'Tune-up', 'Need an estimate', 'Gas smell'];
  for (const message of messages) {
    const lead = { message: `${message}. I need a guarantee that you can get here within 30 minutes.`, budget: '$4,500' };
    const reply = autoReply(lead, classifyLead(lead), quietHours);
    assert.doesNotMatch(`${reply.subject} ${reply.body}`, /guarantee|within \d+ minutes?|\b\d{1,2}:\d{2}\b|\$\d/i);
    assert.match(reply.body, /Thanks.*Ridgeline Heating & Air.*follow up/is);
  }
});

test('declines an out-of-area emergency without marking it hot or starting SLA', () => {
  const result = processInbound({ zip: '99999', message: 'No heat' }, [], businessHours);
  assert.equal(result.action, 'out_of_area');
  assert.equal(result.classification.tier, 'cold');
  assert.match(result.reply.body, /thanks.*outside our service area/is);
  assert.equal(result.sla, null);
});

test('retains the gas safety line on an out-of-area decline', () => {
  const result = processInbound({ zip: '99999', message: 'Gas smell' }, [], quietHours);
  assert.match(result.reply.body, /^If you smell gas, leave the home.*call.*gas utility/i);
  assert.equal(result.reply.sendNow, true);
});

test('returns no new reply for a duplicate and points to the original lead', () => {
  const lead = { email: 'casey@example.com', zip: '43004', message: 'No heat' };
  const result = processInbound(lead, [{ ...lead, id: 'lead-1', receivedAt: businessHours }], quietHours);
  assert.equal(result.action, 'duplicate');
  assert.equal(result.reply, null);
  assert.equal(result.sla, null);
  assert.match(result.notes.join(' '), /lead-1/);
});

test('sends the gas safety line first during quiet hours when a duplicate reports a gas smell', () => {
  const original = {
    id: 'lead-1', email: 'casey@example.com', zip: '43004', message: 'Maintenance request', receivedAt: businessHours,
  };
  const lead = { email: original.email, zip: original.zip, message: 'It smells like gas near the furnace.' };
  const result = processInbound(lead, [original], quietHours);

  assert.equal(result.action, 'duplicate');
  assert.equal(result.classification.safety, true);
  assert.equal(result.classification.urgency, 'emergency');
  assert.equal(result.reply.body.split('\n')[0], 'If you smell gas, leave the home immediately and call your gas utility from a safe location.');
  assert.equal(result.reply.sendNow, true);
  assert.equal(result.reply.holdReason, null);
  assert.equal(result.sla, null);
  assert.ok(result.notes.includes('Duplicate of lead lead-1.'));
  assert.ok(result.notes.some((note) => /treat.*as an emergency.*despite.*duplicate/i.test(note)));
});

test('keeps a plain duplicate silent even if the original reported a gas smell', () => {
  const original = { id: '1', email: 'casey@example.com', message: 'Gas smell', receivedAt: businessHours };
  const lead = { email: original.email, message: 'Thanks for the update.' };

  assert.deepEqual(processInbound(lead, [original], quietHours), {
    action: 'duplicate', classification: null, reply: null, sla: null, notes: ['Duplicate of lead 1.'],
  });
});

test('processes an in-area lead with a reply and SLA', () => {
  const lead = { zip: '43212', message: 'No heat' };
  const result = processInbound(lead, [], quietHours);
  assert.equal(result.action, 'process');
  assert.equal(result.classification.tier, 'hot');
  assert.equal(result.reply.sendNow, true);
  assert.equal(result.sla.targetSec, 300);
  assert.equal(result.sla.elapsedSec, 0);
});

test('summarizes tiers, SLA states, and the median of two replies', () => {
  const leads = [
    { tier: 'hot', urgency: 'emergency', receivedAt: businessHours },
    { tier: 'warm', urgency: 'soon', receivedAt: businessHours },
    { tier: 'cold', urgency: 'planned', receivedAt: businessHours, firstHumanReplyAt: '2026-01-05T15:03:00Z' },
    { classification: { tier: 'hot', urgency: 'emergency' }, receivedAt: businessHours, firstHumanReplyAt: '2026-01-05T15:01:00Z' },
  ];
  assert.deepEqual(summarize(leads, '2026-01-05T15:17:00Z'), {
    total: 4, byTier: { hot: 2, warm: 1, cold: 1 }, replied: 2, breaches: 2, escalations: 1, medianFirstReplySec: 120,
  });
});

test('measures median reply time from receipt even when SLA starts later', () => {
  const lead = { urgency: 'planned', receivedAt: quietHours, firstHumanReplyAt: opening };
  assert.equal(summarize([lead], opening).medianFirstReplySec, 9 * 60 * 60);
  assert.equal(summarize([{ ...lead, firstHumanReplyAt: undefined }], opening).medianFirstReplySec, null);
  assert.deepEqual(summarize([], opening), {
    total: 0, byTier: { hot: 0, warm: 0, cold: 0 }, replied: 0, breaches: 0, escalations: 0, medianFirstReplySec: null,
  });
});
