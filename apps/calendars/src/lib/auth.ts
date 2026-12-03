import { createAuth } from '@lorenzo/web-auth';
import { AUTHGEAR_CLIENT_ID, AUTHGEAR_ENDPOINT } from './config';
import { forgetTenant } from './lastTenant';
import { calendarReads } from './read-cache';

// Sign-in, sign-out and the token are shared (@lorenzo/web-auth); what this app forgets with a person is here.
export const {
  isAuthConfigured,
  login,
  completeLogin,
  logout,
  isAuthenticated,
  getAccessToken,
  getUserInfo,
} = createAuth({
  endpoint: AUTHGEAR_ENDPOINT,
  clientId: AUTHGEAR_CLIENT_ID,
  onSignedIn: () => {
    calendarReads.clear();
  },
  onSignedOut: () => {
    forgetTenant();
    calendarReads.clear();
  },
});
