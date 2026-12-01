import authgear, { SessionState } from '@authgear/web';

export type AuthOptions = {
  /** `PUBLIC_AUTHGEAR_ENDPOINT` of the app; absent when the app is not configured. */
  endpoint: string | undefined;
  /** `PUBLIC_AUTHGEAR_CLIENT_ID` of the app. */
  clientId: string | undefined;
  /** Runs when a sign-in finishes, before the session is read: forget what an earlier person left. */
  onSignedIn?: () => void;
  /** Runs when a sign-out begins: forget what belongs to this person. */
  onSignedOut?: () => void;
};

// Trailing slash is deliberate, not cosmetic: Cloudflare Pages 308-redirects any extensionless
// path to add one. If an app requested the no-slash form, the browser would still end up at the
// slash form before the page's JS ever runs, and finishAuthentication() reconstructs the token
// exchange's redirect_uri from that window.location - which then no longer exact-matches a
// no-slash Authorized Redirect URI. Requesting the slash form from the start keeps every step
// consistent.
const REDIRECT_PATH = '/auth/redirect/';

/** The sign-in functions of one app, over the page-load-scoped Authgear container. */
export function createAuth(options: AuthOptions) {
  const { endpoint, clientId } = options;
  let configured: Promise<void> | null = null;

  // Memoized so a page importing this more than once doesn't configure() twice.
  function ensureConfigured(): Promise<void> {
    if (!endpoint || !clientId) {
      throw new Error(
        'Authgear is not configured - set PUBLIC_AUTHGEAR_ENDPOINT and PUBLIC_AUTHGEAR_CLIENT_ID.',
      );
    }
    if (!configured) {
      configured = authgear.configure({
        endpoint,
        clientID: clientId,
        sessionType: 'refresh_token',
      });
    }
    return configured;
  }

  return {
    isAuthConfigured(): boolean {
      return Boolean(endpoint && clientId);
    },

    async login(): Promise<void> {
      await ensureConfigured();
      // No `prompt` - let Authgear silently continue an existing SSO session rather than
      // forcing re-authentication every time.
      await authgear.startAuthentication({
        redirectURI: `${window.location.origin}${REDIRECT_PATH}`,
      });
    },

    /** Called from the /auth/redirect page once Authgear sends the browser back with a code. */
    async completeLogin(): Promise<void> {
      await ensureConfigured();
      options.onSignedIn?.();
      await authgear.finishAuthentication();
    },

    /**
     * A refresh-token session is revoked and cleared, but the SDK doesn't redirect afterwards: it
     * insists on a redirectURI and then ignores it. A page that just logged out would go on
     * showing the signed-in view, so this hides it and goes home itself. `force` clears the
     * session even if revoking it fails.
     */
    async logout(): Promise<void> {
      await ensureConfigured();
      options.onSignedOut?.();
      window.dispatchEvent(new Event('lorenzo:sign-out'));
      document.querySelector('[data-page]')?.setAttribute('hidden', '');
      await authgear.logout({ redirectURI: window.location.origin, force: true });
      window.location.assign('/');
    },

    async isAuthenticated(): Promise<boolean> {
      await ensureConfigured();
      return authgear.sessionState === SessionState.Authenticated;
    },

    async getAccessToken(): Promise<string | undefined> {
      await ensureConfigured();
      await authgear.refreshAccessTokenIfNeeded();
      return authgear.accessToken;
    },

    async getUserInfo() {
      await ensureConfigured();
      return authgear.fetchUserInfo();
    },
  };
}

export {
  currentTenant,
  forgetTenant,
  getLastTenant,
  LAST_TENANT_EVENT,
  LAST_TENANT_KEY,
  rememberTenant,
} from './lastTenant';
export { createPageApi } from './pageApi';
export { type StartPageOptions, startPage } from './startPage';
