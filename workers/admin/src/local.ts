import { createAdmin } from './app';

// Only wrangler.local.json points to this entry. The production entry always verifies Access.
export default createAdmin(async (request) => new URL(request.url).hostname === '127.0.0.1');
