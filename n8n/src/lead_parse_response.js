// Code node "Parse qualification" (Mode: Run Once for All Items)
return $input.all().map((item, i) => {
  const lead = buildItem('Build qualification request', i).lead || {};
  const { qualification } = readQualification(item.json.response ?? item.json);
  const q = qualification ?? {
    tier: 'warm', score: 0, summary: 'AI qualification failed; review by hand.',
    intent: '', reply_subject: '', reply_body: '', next_step: 'manual review',
  };
  return {
    json: {
      received_at: new Date().toISOString(),
      name: lead.name, email: lead.email, phone: lead.phone, zip: lead.zip,
      budget: lead.budget, timeline: lead.timeline, message: lead.message,
      tier: q.tier, score: q.score, summary: q.summary, intent: q.intent,
      next_step: q.next_step, reply_subject: q.reply_subject, reply_body: q.reply_body,
    },
    pairedItem: i,
  };
});
