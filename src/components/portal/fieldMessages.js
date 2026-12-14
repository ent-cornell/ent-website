// The API names a field's problem in a few fixed words (portal-api/lib/validate.js), such as
// "required" or "must be an http(s) link". The forms show a sentence instead.
const SENTENCES = [
  [/^required$/, () => "This can't be empty."],
  [/^must be an http\(s\) (link|url)$/i, () => "Use a link that starts with https://."],
  [/^not a valid email$/, () => "Use an email like name@example.com."],
  [/^must be a year from (\d+) to (\d+)$/, ([, from, to]) => `Use a year from ${from} to ${to}.`],
  [/^use a date like (.+)$/, ([, date]) => `Use a date like ${date}.`],
  [/^not one of the options$/, () => "Pick one of the options."],
  [/^too long \(max (\d+) characters\)$/, ([, max]) => `Too long: ${max} characters at most.`],
  [/^too short \(min (\d+) characters\)$/, ([, min]) => `Too short: ${min} characters at least.`],
  [/^too many \(max (\d+)\)$/, ([, max]) => `Too many: ${max} at most.`],
];

/** A sentence for what the API said is wrong with a field. */
export function fieldMessage(problem) {
  if (typeof problem !== "string" || !problem) return problem;
  for (const [pattern, say] of SENTENCES) {
    const found = problem.match(pattern);
    if (found) return say(found);
  }
  const sentence = problem[0].toUpperCase() + problem.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}
