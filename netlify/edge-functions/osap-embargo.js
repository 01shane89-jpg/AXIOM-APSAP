// The app page is refused in places under U.S. embargo (tools/embargo.mjs), so the sign-in screen never loads there.
// Only the page addresses run this, not every file, to keep edge calls low; data, account and checkout check on their own.
// terms.html stays open so the refusal can link to it.
import { embargoed, embargoResponse } from "../../tools/embargo.mjs";

export default async (req, context) => {
  const hit = embargoed(context && context.geo);
  if (hit) return embargoResponse(hit, "page");
};

// a fault here lets the page through (onError bypass): the data gate still refuses every file, so nothing is served
export const config = { path: ["/", "/index.html"], onError: "bypass" };
