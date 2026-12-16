/**
 * The API client, used when the app is built with VITE_API_URL (see .env.api).
 * Types come straight from the server's router, so a renamed procedure or a changed
 * input is a compile error here rather than a runtime surprise.
 */
import { createTRPCClient, httpLink } from '@trpc/client';
import type { AppRouter } from '../../server/router';

export type Api = ReturnType<typeof createApi>;

/**
 * `getToken` returns the signed-in user's access token (or null when signed out); it is sent
 * as `Authorization: Bearer …` with every request.
 */
export function createApi(url: string, getToken?: () => Promise<string | null>) {
  return createTRPCClient<AppRouter>({
    links: [
      httpLink({
        url,
        headers: async () => {
          const token = await getToken?.();
          return token ? { Authorization: `Bearer ${token}` } : {};
        },
      }),
    ],
  });
}
