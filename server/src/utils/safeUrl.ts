import { env } from '../config/env.js';
import { ForbiddenError } from './errors.js';

export function assertAllowedChatwootOrigin(
  rawUrl: string,
  allowedBaseUrl: string = env.CHATWOOT_BASE_URL,
): URL {
  let targetUrl: URL;
  let baseUrl: URL;

  try {
    targetUrl = new URL(rawUrl);
  } catch {
    throw new ForbiddenError('Invalid media attachment URL');
  }

  try {
    baseUrl = new URL(allowedBaseUrl);
  } catch {
    throw new ForbiddenError('Invalid configured CHATWOOT_BASE_URL');
  }

  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    throw new ForbiddenError('Disallowed URL protocol for attachment download');
  }

  if (targetUrl.origin !== baseUrl.origin) {
    throw new ForbiddenError('Attachment URL origin does not match allowed Chatwoot origin', {
      receivedOrigin: targetUrl.origin,
      allowedOrigin: baseUrl.origin,
    });
  }

  return targetUrl;
}
