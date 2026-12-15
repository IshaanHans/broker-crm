/**
 * The API client, used when the app is built with VITE_API_URL (see .env.api).
 * Types come straight from the server's router, so a renamed procedure or a changed
 * input is a compile error here rather than a runtime surprise.
 */
import { createTRPCClient, httpLink } from '@trpc/client';
import type { AppRouter } from '../../server/router';

export type Api = ReturnType<typeof createApi>;

export function createApi(url: string) {
  return createTRPCClient<AppRouter>({ links: [httpLink({ url })] });
}
