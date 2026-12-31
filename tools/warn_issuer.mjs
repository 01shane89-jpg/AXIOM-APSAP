// Who issued a warning. Croatia's weather service publishes today's and tomorrow's warnings as two feeds, listed as "DHMZ ... (today)"
// and "DHMZ ... (tomorrow)". That tells the feeds apart, but it is one agency: the daily summary named it as two.
export const issuer = (agency) => String(agency || "").replace(/ \((?:today|tomorrow)\)$/, "");
