import { createAdmin, type AdminEnv } from './app';
import { purgeExpired } from './data';

const app = createAdmin();
export default {
  fetch: app.fetch,
  scheduled(_controller: unknown, env: AdminEnv) {
    return purgeExpired(env.DB);
  },
};
