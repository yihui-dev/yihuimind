import type { Server } from 'node:http';
export function localRequestAllowed(input: {
  remoteAddress?: string;
  host?: string;
  origin?: string;
  method: string;
  port: string | number;
  fetchSite?: string;
  bearer?: boolean;
  path?: string;
  bookmarksHeader?: string;
  preflightMethod?: string;
  preflightHeaders?: string;
}): boolean;
export function localUpgradeAllowed(input: {
  remoteAddress?: string;
  host?: string;
  origin?: string;
  port: string | number;
}): boolean;
export function createLoopbackProxy(input: {
  port: string | number;
  upstreamPort: string | number;
  secret: string;
}): Server;
