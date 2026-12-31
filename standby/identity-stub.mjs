// Stands in for @netlify/identity in the standby's bundle (standby/wrangler.jsonc "alias"). There is no account service here, so
// every write is refused: the standby can read a plan and change nothing.
const no = async () => { throw new Error("read-only standby"); };
export const admin = { getUser: no, updateUser: no, listUsers: no, deleteUser: no };
