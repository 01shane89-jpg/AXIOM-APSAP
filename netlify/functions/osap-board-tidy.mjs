// Once a day: community board messages posted 12 months ago are deleted, as the Privacy Policy says (tools/board.mjs). It runs whether or
// not anyone visits the board, and does nothing when there is nothing that old. Logs hold a count only.
import { getStore } from "@netlify/blobs";
import { tidy } from "../../tools/board.mjs";

export default async () => { console.log("osap board tidy", await tidy(getStore({ name: "osap-board", consistency: "strong" }))); };
export const config = { schedule: "40 15 * * *" };
