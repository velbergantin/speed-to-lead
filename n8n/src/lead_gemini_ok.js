// Code node "Gemini OK?" (Mode: Run Once for All Items)
return $input.all().map((item, i) => {
  const { error } = readQualification(item.json);
  const { groq_body } = buildItem('Build qualification request', i);
  return {
    json: {
      use_fallback: Boolean(error && groq_body),
      gemini_error: error || '',
      response: item.json,
      groq_body: groq_body || null,
    },
    pairedItem: i,
  };
});
