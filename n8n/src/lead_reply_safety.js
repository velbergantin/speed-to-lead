// Code node "Reply safety check" (Mode: Run Once for All Items)
const { business_name: company, service_zips: serviceZips } = $('Demo config').first().json;
const gasSafetyLine = 'If you smell gas, leave the home immediately and call your gas utility from a safe location.';
const gasSmell = /\b(?:gas (?:smell|odou?r|leak)|smell(?:s|ing)? (?:of |like )?(?:natural )?gas)\b/i;
const guarantee = /\bguarantee(?:d|s|ing)?\b/i;
const price = /\$\s*\d|\bUSD\s*\d|\b\d[\d,.]*\s*(?:dollars?|USD|bucks?)\b|\b(?:cost|charge|pay|priced at)\s+(?:you\s+)?(?:only\s+)?\d|\b(?:price|cost|fee|rate)\s+(?:is|will be)\b|\b(?:free of charge|at no cost)\b/i;
const timing = /\b(?:arriv\w*|reach you|be (?:there|on[ -]site)|show up)\s+(?:by|at|before|within)\b|\b(?:within|in)\s+(?:\d+(?:\.\d+)?|[a-z-]+)\s+(?:minutes?|hours?|mins?|hrs?)\b|\b(?:\d{1,2}:\d{2}|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)|noon|midnight)\b/i;

return $input.all().map((item, i) => {
  const lead = item.json;
  const outsideArea = !serviceZips.includes(lead.zip);
  let body = typeof lead.reply_body === 'string' ? lead.reply_body.trim() : '';
  let subject = typeof lead.reply_subject === 'string'
    ? lead.reply_subject.replace(/[\r\n]+/g, ' ').trim()
    : '';

  if (body) {
    const draft = `${subject}\n${body}`;
    if (outsideArea) {
      subject = `Service area update from ${company}`;
      body = `Thanks for contacting ${company}.\n\nThe ZIP code you provided is outside our service area, so we are unable to take this request. A local HVAC company may be able to help.\n\n${company}`;
    } else if (guarantee.test(draft) || price.test(draft) || timing.test(draft)) {
      subject = '';
      body = `Thanks for contacting ${company}. We received your request, and a member of our team will follow up about next steps.\n\n${company}`;
    }
    if (gasSmell.test(lead.message) && !body.startsWith(gasSafetyLine)) {
      body = `${gasSafetyLine}\n\n${body}`;
    }
    subject ||= `We received your request at ${company}`;
  }

  return {
    json: {
      ...lead,
      tier: outsideArea ? 'cold' : lead.tier,
      reply_subject: body ? subject : '',
      reply_body: body,
      replied: body ? 'drafted' : 'no',
    },
    pairedItem: i,
  };
});
