(function (createRules) {
  const rules = createRules();
  if (typeof module === 'object' && module.exports) module.exports = rules;
  if (typeof window !== 'undefined') window.SpeedRules = rules;
})(function () {
  'use strict';

  const DEFAULT_CONFIG = {
    company: 'Ridgeline Heating & Air',
    utcOffsetHours: -5,
    serviceZips: ['43004', '43017', '43026', '43054', '43081', '43085', '43201', '43202', '43212', '43215'],
    openHour: 7,
    closeHour: 19,
    quietStart: 21,
    quietEnd: 7,
    slaMinutes: { emergency: 5, soon: 15, planned: 60 },
    escalateAfterMinutes: { emergency: 5, soon: 20, planned: 90 },
    duplicateWindowHours: 72,
  };

  const HOUR_MS = 3_600_000;
  const GAS_SAFETY_LINE = 'If you smell gas, leave the home immediately and call your gas utility from a safe location.';
  const GAS_SMELL = /\b(?:gas (?:smell|odou?r|leak)|smell(?:s|ing)? (?:of |like )?(?:natural )?gas)\b/i;
  const NO_COOLING = /\bno (?:cooling|a\/?c|air conditioning)\b/i;
  const COOLING_FAILURE = /\b(?:(?:a\/?c|air condition(?:er|ing)|cooling) (?:is )?(?:not working|out|broken|stopped working)|(?:not|stopped) cooling|blow(?:s|ing)? warm)\b/i;
  const HEATING_FAILURE = /\b(?:no heat(?:ing)?|(?:heat|furnace|heater) (?:is )?(?:not working|out|broken|stopped working)|not heating)\b/i;
  const HAZARD = /\b(?:water (?:is )?(?:leaks?|leaking)|burning smell|smell(?:s|ing)? (?:of |like )?(?:something )?burning)\b/i;
  const REPAIR_TERMS = /\b(?:repair(?:s|ed|ing)?|fix(?:es|ed|ing)?|broken|not working|leak(?:s|ing)?)\b/i;
  const REPAIR_SYMPTOMS = /\b(?:(?:won['’]t|will not) turn on|(?:loud|rattling|banging|grinding) noises?|frozen coils?|short[ -]cycling)\b/i;

  function normalizeEmail(value) {
    if (typeof value !== 'string') return '';
    const email = value.trim().toLowerCase();
    const emailPattern = /^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
    return emailPattern.test(email) ? email : '';
  }

  function normalizePhone(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    const phone = String(value).trim();
    if (!/^\+?[\d\s().-]+$/.test(phone)) return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length === 10) return digits;
    return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : '';
  }

  function parseBudget(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
    if (typeof value !== 'string') return 0;

    const match = value.trim().match(/^\$?\s*(\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)\s*(k)?$/i);
    if (!match) return 0;
    const budget = Number(match[1].replace(/,/g, '')) * (match[2] ? 1000 : 1);
    return Number.isFinite(budget) ? budget : 0;
  }

  function parseTimeline(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
    if (typeof value !== 'string') return null;
    const timeline = value.trim();
    if (/^\d+(?:\.\d+)?$/.test(timeline)) return parseTimeline(Number(timeline));
    if (/\b(?:today|asap)\b/i.test(timeline)) return 0;
    if (/\btomorrow\b/i.test(timeline)) return 1;
    if (/\bthis week\b/i.test(timeline)) return 7;
    if (/\bnext week\b/i.test(timeline)) return 14;
    if (/\bnext month\b/i.test(timeline)) return 30;

    const match = timeline.match(/(?:^|[^\w.\-])(?:\d+(?:\.\d+)?\s*(?:[-–—]|to)\s*)?(\d+(?:\.\d+)?)\s*(day|week|month)s?\b/i);
    if (!match) return null;
    const daysPerUnit = { day: 1, week: 7, month: 30 };
    return parseTimeline(Number(match[1]) * daysPerUnit[match[2].toLowerCase()]);
  }

  function classifyLead(lead) {
    const message = typeof lead?.message === 'string' ? lead.message : '';
    const timeline = typeof lead?.timeline === 'string' ? lead.timeline : '';
    const details = `${message} ${timeline}`;
    const days = parseTimeline(lead?.timeline) ?? parseTimeline(message);
    const budget = parseBudget(lead?.budget);
    const safety = GAS_SMELL.test(details);
    const noCooling = NO_COOLING.test(details);
    const coolingFailure = noCooling || COOLING_FAILURE.test(details);
    const heatingFailure = HEATING_FAILURE.test(details);
    const hazard = HAZARD.test(details);

    let jobType = 'unknown';
    if (/\b(?:replac(?:e|es|ed|ing|ement|ements)|new (?:unit|system|furnace|a\/?c|hvac|heat pump))\b/i.test(message)) {
      jobType = 'replacement';
    } else if (/\binstall(?:s|ed|ing|ation|ations)?\b/i.test(message)) {
      jobType = 'install';
    } else if (safety || coolingFailure || heatingFailure || hazard || REPAIR_TERMS.test(message) || REPAIR_SYMPTOMS.test(message)) {
      jobType = 'repair';
    } else if (/\b(?:maintenance|tune[ -]?ups?|servicing|seasonal service)\b/i.test(message)) {
      jobType = 'maintenance';
    }

    let urgency = 'planned';
    const dangerousHeat = coolingFailure && /\b(?:heat[ -]?wave|extreme heat)\b/i.test(details);
    if (safety || heatingFailure || hazard || noCooling || dangerousHeat || /\b(?:emergency|today|asap)\b/i.test(details)) {
      urgency = 'emergency';
    } else if (days !== null && days <= 7) {
      urgency = 'soon';
    }

    const plannedJob = days !== null || /\b(?:quote|estimate|remodel(?:ing|ling)?)\b/i.test(details);
    if (jobType === 'unknown' && urgency === 'planned' && !plannedJob && budget === 0) {
      return { tier: 'cold', score: 0, jobType, urgency, reasons: ['Not enough information'] };
    }

    let score = 0;
    const reasons = [];
    function addPoints(points, reason) {
      score += points;
      reasons.push(`${reason} (+${points})`);
    }

    const jobPoints = { repair: 20, replacement: 25, install: 25, maintenance: 10 };
    if (jobType !== 'unknown') addPoints(jobPoints[jobType], `Requested ${jobType}`);
    if (urgency === 'emergency') addPoints(50, 'Emergency request');
    if (urgency === 'soon') addPoints(25, 'Service requested this week');
    if (urgency === 'planned' && plannedJob) addPoints(5, 'Planning future work');
    if (budget >= 4000) addPoints(15, 'Budget is at least $4,000');
    else if (budget > 0) addPoints(5, 'Budget provided');
    if (days !== null && days <= 14) addPoints(10, 'Timeline is 14 days or less');
    if (safety) reasons.push('Tell the customer to leave the home immediately and call their gas utility from a safe location.');

    const nearTermProject = (jobType === 'replacement' || jobType === 'install') && budget >= 4000 && days !== null && days <= 14;
    const soonRepair = jobType === 'repair' && urgency === 'soon';
    let tier = 'warm';
    if (urgency === 'emergency' || nearTermProject) tier = 'hot';
    else if (jobType === 'maintenance' || (budget === 0 && !soonRepair) || (urgency === 'planned' && days !== null && days > 60)) tier = 'cold';

    const classification = { tier, score, jobType, urgency, reasons };
    if (safety) classification.safety = true;
    return classification;
  }

  function inServiceArea(zip, config = DEFAULT_CONFIG) {
    if (typeof zip !== 'string' && typeof zip !== 'number') return false;
    const normalized = String(zip).trim();
    return /^\d{5}$/.test(normalized) && (config.serviceZips ?? DEFAULT_CONFIG.serviceZips).includes(normalized);
  }

  function timestamp(date) {
    if (typeof date === 'string') return Date.parse(date);
    if (typeof date === 'number' || date instanceof Date) return new Date(date).getTime();
    return NaN;
  }

  function offsetMs(config) {
    return (config.utcOffsetHours ?? DEFAULT_CONFIG.utcOffsetHours) * HOUR_MS;
  }

  function localHour(date, config = DEFAULT_CONFIG) {
    return new Date(timestamp(date) + offsetMs(config)).getUTCHours();
  }

  function hourInWindow(hour, start, end) {
    if (start <= end) return hour >= start && hour < end;
    return hour >= start || hour < end;
  }

  function isOfficeOpen(date, config = DEFAULT_CONFIG) {
    return hourInWindow(localHour(date, config), config.openHour ?? DEFAULT_CONFIG.openHour, config.closeHour ?? DEFAULT_CONFIG.closeHour);
  }

  function isQuietHours(date, config = DEFAULT_CONFIG) {
    return hourInWindow(localHour(date, config), config.quietStart ?? DEFAULT_CONFIG.quietStart, config.quietEnd ?? DEFAULT_CONFIG.quietEnd);
  }

  function nextOfficeOpening(received, config) {
    const openingHour = config.openHour ?? DEFAULT_CONFIG.openHour;
    const offset = offsetMs(config);
    const local = new Date(received + offset);
    if (local.getUTCHours() >= openingHour) local.setUTCDate(local.getUTCDate() + 1);
    return local.setUTCHours(openingHour, 0, 0, 0) - offset;
  }

  function slaStatus(lead, now = new Date(), config = DEFAULT_CONFIG) {
    const requestedUrgency = lead?.urgency;
    const urgency = requestedUrgency === 'emergency' || requestedUrgency === 'soon' ? requestedUrgency : 'planned';
    const targetSec = (config.slaMinutes?.[urgency] ?? DEFAULT_CONFIG.slaMinutes[urgency]) * 60;
    const escalateSec = (config.escalateAfterMinutes?.[urgency] ?? DEFAULT_CONFIG.escalateAfterMinutes[urgency]) * 60;
    const received = timestamp(lead?.receivedAt);
    let start = received;
    if (Number.isFinite(received) && urgency !== 'emergency' && !isOfficeOpen(received, config)) {
      start = nextOfficeOpening(received, config);
    }

    const reply = timestamp(lead?.firstHumanReplyAt);
    const replied = Number.isFinite(reply);
    const end = replied ? reply : timestamp(now);
    const elapsedSec = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, (end - start) / 1000) : 0;
    let state = 'ok';
    if (replied) state = 'replied';
    else if (elapsedSec > targetSec) state = 'breach';
    else if (elapsedSec >= targetSec * 0.8) state = 'warn';
    return { state, elapsedSec, targetSec, escalate: !replied && elapsedSec > escalateSec };
  }

  function isDuplicate(lead, existingLeads, now = new Date(), config = DEFAULT_CONFIG) {
    const noMatch = { duplicate: false, matchId: null };
    const email = normalizeEmail(lead?.email);
    const phone = normalizePhone(lead?.phone);
    const end = timestamp(now);
    if ((!email && !phone) || !Array.isArray(existingLeads) || !Number.isFinite(end)) return noMatch;

    const cutoff = end - (config.duplicateWindowHours ?? DEFAULT_CONFIG.duplicateWindowHours) * HOUR_MS;
    let original;
    let earliest = Infinity;
    for (const candidate of existingLeads) {
      const received = timestamp(candidate?.receivedAt);
      if (!Number.isFinite(received) || received < cutoff || received > end || received >= earliest) continue;
      if ((email && email === normalizeEmail(candidate.email)) || (phone && phone === normalizePhone(candidate.phone))) {
        original = candidate;
        earliest = received;
      }
    }
    return original ? { duplicate: true, matchId: original.id ?? null } : noMatch;
  }

  function composeReply(classification, now, config, outsideArea) {
    const company = config.company ?? DEFAULT_CONFIG.company;
    const sendNow = classification.urgency === 'emergency' || !isQuietHours(now, config);
    const subject = outsideArea ? `Service area update from ${company}` : `We received your request at ${company}`;
    const paragraphs = [];
    if (classification.safety) paragraphs.push(GAS_SAFETY_LINE);
    paragraphs.push(`Thanks for contacting ${company}.`);
    if (outsideArea) {
      paragraphs.push('The ZIP code you provided is outside our service area, so we are unable to take this request. A local HVAC company may be able to help.');
    } else {
      const requests = { repair: 'an HVAC repair', replacement: 'an HVAC replacement', install: 'an HVAC installation', maintenance: 'HVAC maintenance' };
      const request = requests[classification.jobType] ?? 'HVAC service';
      paragraphs.push(`We understand you are asking about ${request}. Our team will review your request and follow up about next steps.`);
    }
    if (!sendNow) paragraphs.push('This reply is scheduled for delivery after quiet hours.');
    return { channel: 'email', subject, body: paragraphs.join('\n\n'), sendNow, holdReason: sendNow ? null : 'quiet hours' };
  }

  function autoReply(lead, classification = classifyLead(lead), now = new Date(), config = DEFAULT_CONFIG) {
    return composeReply(classification, now, config, false);
  }

  function processInbound(lead, existing, now = new Date(), config = DEFAULT_CONFIG) {
    const duplicate = isDuplicate(lead, existing, now, config);
    const classification = classifyLead(lead);
    if (duplicate.duplicate) {
      const original = duplicate.matchId === null ? 'the original lead' : `lead ${duplicate.matchId}`;
      const notes = [`Duplicate of ${original}.`];
      if (classification.safety) {
        notes.push('Treat this new message as an emergency despite the duplicate.');
        return { action: 'duplicate', classification, reply: autoReply(lead, classification, now, config), sla: null, notes };
      }
      return { action: 'duplicate', classification: null, reply: null, sla: null, notes };
    }

    if (!inServiceArea(lead?.zip, config)) {
      classification.tier = 'cold';
      return {
        action: 'out_of_area',
        classification,
        reply: composeReply(classification, now, config, true),
        sla: null,
        notes: ['ZIP code is outside the service area.'],
      };
    }

    return {
      action: 'process',
      classification,
      reply: autoReply(lead, classification, now, config),
      sla: slaStatus({ ...lead, receivedAt: lead.receivedAt ?? now, urgency: classification.urgency }, now, config),
      notes: [],
    };
  }

  function summarize(leads, now = new Date(), config = DEFAULT_CONFIG) {
    const records = Array.isArray(leads) ? leads : [];
    const byTier = { hot: 0, warm: 0, cold: 0 };
    const replyTimes = [];
    let replied = 0;
    let breaches = 0;
    let escalations = 0;

    for (const lead of records) {
      const classification = lead?.classification ?? classifyLead(lead);
      const tier = lead?.tier ?? classification.tier;
      byTier[tier === 'hot' || tier === 'warm' ? tier : 'cold'] += 1;
      const sla = slaStatus({ ...lead, urgency: lead?.urgency ?? classification.urgency }, now, config);
      if (sla.state === 'replied') {
        replied += 1;
        const received = timestamp(lead.receivedAt);
        if (Number.isFinite(received)) {
          replyTimes.push(Math.max(0, (timestamp(lead.firstHumanReplyAt) - received) / 1000));
        }
      }
      if (sla.state === 'breach') breaches += 1;
      if (sla.escalate) escalations += 1;
    }

    replyTimes.sort((a, b) => a - b);
    let medianFirstReplySec = null;
    if (replyTimes.length) {
      const middle = Math.floor(replyTimes.length / 2);
      medianFirstReplySec = replyTimes.length % 2 ? replyTimes[middle] : (replyTimes[middle - 1] + replyTimes[middle]) / 2;
    }
    return { total: records.length, byTier, replied, breaches, escalations, medianFirstReplySec };
  }

  return {
    DEFAULT_CONFIG, normalizeEmail, normalizePhone, classifyLead, inServiceArea, localHour,
    isOfficeOpen, isQuietHours, slaStatus, isDuplicate, autoReply, processInbound, summarize,
  };
});
